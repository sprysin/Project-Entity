import { cardRegistry } from '../cards/CardRegistry';
import { createRuntimeDeck, createRuntimeReserve, type SavedDeck } from '../decks';
import { autoPass, effectChoices, effectOption, fieldActivations, handActivations, resolveChainStep, startPendingResponse, startPendingTriggers, type EffectOption } from '../game/chains';
import { isMandatoryReaction } from '../game/cardHelpers';
import { isAwaitingDecision } from '../game/decisions';
import { applyCommand, applySystemCommand, createGame, type Transition } from '../game/engine';
import { isLand } from '../game/field';
import { Phase, type CardContext, type EffectTrigger, type GameState } from '../types';
import type { EffectChoiceView, OnlineCommand, Seat } from './protocol';

export interface DuelChoice {
    context: CardContext;
    trigger: EffectTrigger;
    option: EffectOption;
    kind: 'voluntary' | 'reaction' | 'required' | 'chain';
    depth: number;
    previous?: DuelChoice;
}

const still = (state: GameState): Transition => ({ state, events: [] });
export const createOnlineDuel = (decks: [SavedDeck, SavedDeck], coinWinner: Seat) =>
    createGame(decks.map((deck, index) => {
        const id = `player${index + 1}`;
        return { id, name: id, deck: createRuntimeDeck(deck, id), reserve: createRuntimeReserve(deck, id), deckName: deck.name };
    }) as Parameters<typeof createGame>[0], coinWinner);

export const choiceSeat = (choice: DuelChoice) => choice.option.chooser ?? choice.context.playerIndex;
export const canCancelChoice = (choice: DuelChoice) => choiceSeat(choice) === choice.context.playerIndex
    && (!choice.previous || canCancelChoice(choice.previous))
    && (choice.kind === 'voluntary' || choice.kind === 'reaction');
export const canGoBack = (choice: DuelChoice) => !!choice.previous && choiceSeat(choice.previous) === choiceSeat(choice);

export function choiceView(choice: DuelChoice | undefined, seat: Seat): EffectChoiceView | undefined {
    if (!choice || choiceSeat(choice) !== seat) return;
    const { label, labels, min, max, cards, placements, fieldTargets, materialGroups, confirmLabel } = choice.option;
    return { card: choice.context.card, step: choice.depth, label, labels, min, max, cards, placements, fieldTargets, materialGroups, confirmLabel, canCancel: canCancelChoice(choice), canGoBack: canGoBack(choice) };
}

type EffectDecision = { transition: Transition; choice?: DuelChoice };
function decide(state: GameState, context: CardContext, trigger: EffectTrigger, kind: DuelChoice['kind'], depth = 0): EffectDecision {
    const option = depth < 12 ? effectOption(state, context, trigger, true) : 'invalid';
    if (option === 'ready') return {
        transition: applyCommand(state, context.playerIndex, kind === 'chain'
            ? { type: 'chainTargets', targets: context.targets ?? [], context } : { type: 'activate', context, trigger })
    };
    if (option === 'invalid' || option.labels.length < option.min) return { transition: still(state) };
    return { transition: still(state), choice: { context, trigger, option, kind, depth } };
}

export function selectEffectOption(state: GameState, choice: DuelChoice, indices: number[]): EffectDecision {
    const { option, kind, trigger, depth } = choice;
    if (indices.length < option.min || indices.length > option.max || new Set(indices).size !== indices.length
        || indices.some(index => !Number.isInteger(index) || index < 0 || index >= option.labels.length)) return { transition: still(state) };
    const next = decide(state, option.select(indices), trigger, kind, depth + 1);
    if (next.choice) next.choice.previous = choice;
    return next;
}

export const mandatoryReaction = (reaction: NonNullable<GameState['pendingReactions']>[number]) =>
    isMandatoryReaction(reaction.card, reaction.trigger) || reaction.trigger === 'switch' && !!reaction.card.switchMandatory;

export function beginEffect(state: GameState, seat: Seat, cardId: string): EffectDecision {
    if (state.winner || state.openingCoin || state.resolvingChain || state.pendingChainTarget || state.pendingVoidReturns?.length
        || state.pendingVoidSelections?.length || state.drawnBombs?.length || state.peekEvents?.length || state.response?.ready) {
        return { transition: still(state) };
    }
    if (state.response && state.response.priority !== seat) return { transition: still(state) };
    const reaction = !state.response ? state.pendingReactions?.[0] : undefined;
    if (reaction) return reaction.playerIndex === seat && reaction.card.instanceId === cardId
        ? decide(state, { card: reaction.card, playerIndex: seat, battleAttacker: reaction.battleAttacker }, reaction.trigger,
            mandatoryReaction(reaction) ? 'required' : 'reaction')
        : { transition: still(state) };
    if (state.pendingHandSummons?.length || (!state.response && state.pendingResponse) || state.attackReplay) return { transition: still(state) };
    const source = [...fieldActivations(state, seat, !!state.response), ...handActivations(state, seat)].find(entry => entry.card.instanceId === cardId);
    return source ? decide(state, { card: source.card, playerIndex: seat }, source.trigger, 'voluntary') : { transition: still(state) };
}

export function playCommand(state: GameState, seat: Seat, command: OnlineCommand): EffectDecision {
    if ((command.type === 'phase' || command.type === 'end') && [Phase.DRAW, Phase.STANDBY, Phase.END].includes(state.currentPhase)
        || state.peekEvents?.length || state.pendingChainTarget || state.resolvingChain || state.response?.ready
        || state.pendingResponse && !state.response && !state.pendingReactions?.length && !state.pendingHandSummons?.length
            && !state.pendingVoidReturns?.length && !state.pendingVoidSelections?.length
        || !state.response && state.pendingReactions?.length && (command.type !== 'cancelEffect'
            || state.pendingReactions[0].playerIndex !== seat || state.pendingReactions[0].card.instanceId !== command.cardId
            || mandatoryReaction(state.pendingReactions[0]))
        || state.attackReplay && command.type !== 'attackReplay' && command.type !== 'attack'
        || command.type === 'attack' && state.attackReplay && !state.attackReplay.choosingTarget) return { transition: still(state) };
    const transition = applyCommand(state, seat, command);
    if (transition.state === state || command.type !== 'play' || command.set) return { transition };
    const card = state.players[seat].hand.find(candidate => candidate.instanceId === command.cardId);
    if (!card || isLand(card) || !cardRegistry.getEffect(card.id)?.onActivate) return { transition };
    const afterPlay = decide(transition.state, { card, playerIndex: seat }, 'activate', 'required');
    return { transition: afterPlay.transition.state === transition.state ? transition : afterPlay.transition, choice: afterPlay.choice };
}

/** Server-owned steps preserve the decision boundaries and the board's presentation pauses. */
export function nextDuelStep(state: GameState): { delay: number; run: () => EffectDecision } | undefined {
    const step = (delay: number, run: () => GameState) => ({ delay, run: () => ({ transition: still(run()) }) });
    if (state.winner) return;
    if (state.openingCoin) return state.openingCoin.stage === 'flipping'
        ? { delay: 2400, run: () => ({ transition: applySystemCommand(state, { type: 'landCoin' }) }) } : undefined;
    if (state.drawnBombs?.length) return step(3200, () => ({ ...state, drawnBombs: state.drawnBombs!.slice(1) }));
    if (state.peekEvents?.length) return step(4200, () => ({ ...state, peekEvents: state.peekEvents!.slice(1) }));
    if (state.pendingVoidReturns?.length || state.pendingVoidSelections?.length || state.attackReplay) return;
    if (state.pendingChainTarget) {
        const link = state.chain?.at(-1);
        if (!link) return;
        return { delay: 80, run: () => {
            const next = decide(state, { ...link.context, execution: 'resolve' }, link.trigger, 'chain');
            if (next.choice || next.transition.state !== state) return next;
            return { transition: still(resolveChainStep({ ...state, pendingChainTarget: undefined })) };
        } };
    }
    if (state.resolvingChain) return step(450, () => resolveChainStep(state));
    if (state.response) {
        if (state.response.ready && state.deferredAction) return {
            delay: state.deferredAction.kind === 'attack' && !state.deferredAction.battleStep ? 1500 : 80,
            run: () => ({ transition: applySystemCommand(state, { type: 'completeDeferred' }) }),
        };
        if (!state.response.ready && !fieldActivations(state, state.response.priority, true).length) return step(80, () => autoPass(state));
        return;
    }
    const reaction = state.pendingReactions?.[0];
    if (reaction) {
        if (!effectChoices(state, reaction.card, reaction.trigger, 1).length) {
            return step(80, () => startPendingTriggers({ ...state, pendingReactions: state.pendingReactions!.slice(1) }));
        }
        if (mandatoryReaction(reaction)) return { delay: 80, run: () => beginEffect(state, reaction.playerIndex as Seat, reaction.card.instanceId) };
        return;
    }
    if (isAwaitingDecision(state)) return;
    if (state.pendingTriggers?.length) return step(80, () => startPendingTriggers(state));
    if (state.pendingResponse) return step(380, () => startPendingResponse(state));
    if (state.currentPhase === Phase.DRAW && (state.drawProgress?.turn !== state.turnNumber || state.drawProgress.remaining > 0)) {
        return { delay: 300, run: () => ({ transition: applySystemCommand(state, { type: 'draw' }) }) };
    }
    if ([Phase.DRAW, Phase.STANDBY, Phase.END].includes(state.currentPhase)) {
        return { delay: state.currentPhase === Phase.DRAW ? 500 : 900,
            run: () => ({ transition: applyCommand(state, state.activePlayerIndex, { type: 'phase' }) }) };
    }
}
