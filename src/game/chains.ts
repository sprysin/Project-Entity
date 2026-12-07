import { activeLand, fieldEntries, isLand, sourceZone, targetZone, targetZones } from './field';
import { Card, CardContext, CardTarget, CardType, ChainLink, EffectResult, EffectTrigger, GameState, Phase, Position, ResponseTiming } from '../types';
import { cardRegistry } from '../cards/CardRegistry';
import { finishEffect, checkVictory } from './finishEffect';
import { formatEffectLog } from './effectLog';
import { canTargetWithEffect, refreshFieldProperties } from './cardHelpers';
import { runWithDestructionChoices, withoutDestructionChoices } from './destructionChoices';
import { notifyAttachedActivation } from './attachments';
import { isDrawingForTurn } from './phases';
import { notifyFieldEvent } from './fieldEvents';
import { levelTributeCandidates, levelTributeChoices } from './levelTributes';
import { needsChoice } from '../cards/engine/Builder';
import { multiSelectionCards } from '../cards/engine/Selections';
import { notifyPawnSummoned } from './summonReactions';
import { queuePositionReactions } from './switches';

export function runEffect(state: GameState, context: CardContext, trigger: EffectTrigger): EffectResult {
    const result = withoutDestructionChoices(() => executeEffect(state, context, trigger));
    // Commit the current choice before prompting from the next sequence stage.
    if (state.pendingChainTarget && context.sequenceStep !== undefined
        && (result.sequenceContext?.sequenceStep ?? 0) > context.sequenceStep) return { newState: result.newState };
    return result;
}

function executeEffect(state: GameState, context: CardContext, trigger: EffectTrigger): EffectResult {
    context = { ...context, battleDamage: context.battleDamage ?? state.response?.battleDamage, lpGain: context.lpGain ?? state.response?.lpGain, fieldDestructions: context.fieldDestructions ?? state.response?.fieldDestructions };
    if (isLand(context.card) && ['activate', 'field_activate', 'phase'].includes(trigger)
        && activeLand(state)?.card.instanceId !== context.card.instanceId) return { newState: state, halted: true };
    if (context.execution !== 'costs' && (context.targets ?? (context.target ? [context.target] : [])).some(target => {
        const zone = targetZone(state, target);
        return zone && !canTargetWithEffect(zone.card);
    })) return { newState: state, halted: true };
    // Activating a set Action/Condition reveals it before targets and requirements are checked.
    if (context.card.type !== CardType.PAWN && (!context.execution || context.execution === 'reserve')) {
        state = structuredClone(state);
        const source = state.players[context.playerIndex].actionZones.find(z => z?.card.instanceId === context.card.instanceId);
        if (source) source.position = Position.FACE_UP;
    }
    const effect = cardRegistry.getEffect(context.card.id);
    context = { ...context, battleAttacker: context.battleAttacker ?? state.pendingReactions?.find(entry => entry.card.instanceId === context.card.instanceId && entry.trigger === trigger)?.battleAttacker };
    if (trigger === 'battle_destroy') {
        const destroyedCard = state.pendingReactions?.find(entry => entry.card.instanceId === context.card.instanceId
            && entry.playerIndex === context.playerIndex && entry.trigger === trigger)?.destroyedCard ?? context.destroyedCard;
        if (!destroyedCard || context.execution === 'costs' || context.execution === 'reserve') return { newState: state };
        return effect?.onBattleDestroy?.(state, { ...context, destroyedCard }) ?? { newState: state };
    }
    const fn = trigger === 'hand_activate' ? effect?.onHandActivate
        : trigger === 'hand_return' ? effect?.onHandReturn
        : trigger === 'summon' ? effect?.onSummon
        : trigger === 'switch' ? effect?.onSwitch
        : trigger === 'position_changed' ? effect?.onPositionChanged
        : trigger === 'destroyed' ? effect?.onDestroyed
        : trigger === 'battle_destroyed' ? effect?.onBattleDestroyed
        : trigger === 'attack_completed' ? effect?.onAttackCompleted
        : trigger === 'sent_discard' ? effect?.onSentToDiscard
        : trigger === 'effect_damage' ? effect?.onOpponentEffectDamage
        : trigger === 'phase' ? effect?.onPhaseChange
        : trigger === 'discard' ? effect?.onDiscard
        : trigger === 'tribute' ? effect?.onTribute
        : trigger === 'field_activate' ? effect?.onFieldActivate : effect?.onActivate;
    // Legacy/custom handlers are resolution-only; the builder explicitly exposes cost staging.
    if ((context.execution === 'costs' || context.execution === 'reserve') && fn && !('staged' in fn)) return { newState: state };
    return fn?.(state, context) ?? { newState: state };
}

export function combinations<T>(values: T[], count: number): T[][] {
    if (!count) return [[]];
    return values.flatMap((value, i) => combinations(values.slice(i + 1), count - 1).map(rest => [value, ...rest]));
}

export interface EffectOption {
    label: string;
    chooser?: number;
    select: (indices: number[]) => CardContext;
    labels: string[];
    cards?: (Card | null)[];
    placements?: { slot: number; position: Position }[];
    placementPlayerIndex?: number;
    fieldTargets?: CardTarget[];
    materialGroups?: number[][];
    confirmLabel?: string;
    min: number;
    max: number;
}

/** Expose one decision at a time so a remote player never needs the full rules state. */
export function effectOption(state: GameState, context: CardContext, trigger: EffectTrigger, online = false): EffectOption | 'ready' | 'invalid' {
    const result = runEffect(state, context, trigger);
    if (result.halted) return 'invalid';
    const { playerIndex } = context;
    const choose = <T,>(label: string, values: T[], describe: (value: T) => string, select: (value: T) => CardContext): EffectOption => ({
        label, labels: values.map(describe), min: 1, max: 1, select: ([index]) => select(values[index])
    });
    const multi = <T,>(label: string, values: T[], describe: (value: T) => string, min: number, max: number, select: (values: T[]) => CardContext): EffectOption => ({
        label, labels: values.map(describe), min, max, select: indices => select(indices.map(index => values[index]))
    });
    const describeField = (zone: ReturnType<typeof fieldEntries>[number]['zone'], target: CardTarget, viewer = playerIndex) => {
        const who = target.playerIndex === viewer ? 'Your' : 'Opponent';
        const slot = target.type === 'land' ? 'Land' : `${target.type === 'pawn' ? 'Pawn' : 'Action / Condition'} ${target.index + 1}`;
        return `${who} ${slot} · ${target.playerIndex !== viewer && zone.position === Position.HIDDEN ? 'Face-down card' : zone.card.name}`;
    };
    const targetIndex = result.requireTargetIndex ?? 0;
    const selectedTarget = context.targets?.[targetIndex] ?? (targetIndex === 0 ? context.target : undefined);
    if (result.requireEffectChoice && !context.effectId) {
        return choose('Choose an effect', result.requireEffectChoice.filter(choice => !choice.disabled), choice => choice.label,
            choice => ({ ...context, effectId: choice.id }));
    }
    if (result.requirePawnPlacement) {
        const request = result.requirePawnPlacement;
        const placements = result.newState.players[request.playerIndex].pawnZones.flatMap((zone, slot) =>
            (request.slots ? request.slots.includes(slot) : !zone)
                ? (request.position ? [request.position] : [Position.ATTACK, Position.DEFENSE]).map(position => ({ slot, position })) : []);
        return { placements, placementPlayerIndex: request.playerIndex, ...choose('Choose a Pawn slot', placements, placement => `Slot ${placement.slot + 1} · ${placement.position}`, placement => {
            if (request.placementIndex === undefined) return { ...context, pawnPlacement: placement };
            const pawnPlacements = [...(context.pawnPlacements ?? [])];
            pawnPlacements[request.placementIndex] = placement;
            return { ...context, pawnPlacements };
        }) };
    }
    if (result.requireTarget && !selectedTarget) {
        const targets = fieldEntries(state).filter(({ zone, target }) => {
            const type = target.type === 'land' ? 'action' : target.type;
            return (result.requireTarget === 'any' || result.requireTarget === type)
                && (result.requireTargetScope !== 'active' || target.playerIndex === playerIndex)
                && (result.requireTargetScope !== 'opponent' || target.playerIndex !== playerIndex)
                && canTargetWithEffect(zone.card)
                && (result.requireTargetPosition !== 'hidden' || zone.position === Position.HIDDEN)
                && (result.requireTargetPosition !== 'faceup' || zone.position !== Position.HIDDEN)
                && (!result.requireTargetFilter || result.requireTargetFilter(zone.card));
        });
        return { ...choose('Choose a target', targets, ({ zone, target }) => describeField(zone, target), ({ target }) => {
            const selected = [...(context.targets ?? [])];
            selected[targetIndex] = target;
            return { ...context, targets: selected, target: selected[0] };
        }), fieldTargets: targets.map(({ target }) => target) };
    }
    if (result.requireHandSelection && context.handIndex === undefined) {
        const req = result.requireHandSelection;
        const hand = result.newState.players[req.playerIndex].hand;
        const changed = hand.map(card => card.instanceId).join('|') !== state.players[req.playerIndex].hand.map(card => card.instanceId).join('|');
        const candidates = hand.map((card, index) => ({ card, index })).filter(({ card }) => !req.filter || req.filter(card));
        return {
            ...choose(req.prompt ?? 'Choose a card from hand', candidates,
                ({ card, index }) => req.playerIndex === playerIndex ? card.name : `Face-down card ${index + 1}`,
                ({ card, index }) => ({ ...context, handIndex: index, ...(changed ? { handSelectionId: card.instanceId } : {}) })),
            cards: candidates.map(({ card }) => req.playerIndex === playerIndex ? card : null),
            confirmLabel: req.purpose === 'summon' ? 'Choose Pawn' : 'Confirm discard',
        };
    }
    if (result.requirePeekSelection && context.peekIndex === undefined) {
        const req = result.requirePeekSelection;
        const cards = (req.cards ?? state.players[req.playerIndex].hand).map((card, index) => ({ card, index }));
        const field = fieldEntries(state);
        return { ...choose(req.cards ? 'Choose a card' : 'Choose a card from your hand to reveal', cards, ({ card, index }) => {
            const entry = req.cards?.length ? field.find(({ zone }) => zone.card.instanceId === card.instanceId) : undefined;
            return entry ? describeField(entry.zone, entry.target, req.playerIndex) : req.cards ? `Card ${index + 1}` : card.name;
        }, ({ index }) => ({ ...context, peekIndex: index })), chooser: req.playerIndex,
            cards: cards.map(({ card }) => {
                if (!req.cards) return card;
                const entry = field.find(({ zone }) => zone.card.instanceId === card.instanceId);
                return entry && (entry.target.playerIndex === req.playerIndex || entry.zone.position !== Position.HIDDEN) ? card : null;
            }), confirmLabel: req.cards ? 'Select this card' : 'Show this card' };
    }
    if (result.requireShuffleSelection && !context.shuffleCardIds) {
        const req = result.requireShuffleSelection;
        const field = fieldEntries(state);
        const candidates = multiSelectionCards(state, req);
        return { ...multi(req.purpose === 'summon' && req.count === 1 ? 'Choose Pawn' : 'Choose cards', candidates, card => {
            const entry = field.find(({ zone }) => zone.card.instanceId === card.instanceId);
            return entry ? describeField(entry.zone, entry.target) : req.playerIndex === playerIndex || req.location === 'discard' ? card.name : 'Face-down card';
        }, req.upTo ? 0 : req.count, Math.min(req.count, candidates.length),
        cards => ({ ...context, shuffleCardIds: cards.map(card => card.instanceId) })),
            cards: candidates.map(card => {
                const entry = field.find(({ zone }) => zone.card.instanceId === card.instanceId);
                return (entry ? entry.target.playerIndex === playerIndex || entry.zone.position !== Position.HIDDEN
                    : req.playerIndex === playerIndex || req.location === 'discard') ? card : null;
            }), confirmLabel: req.purpose === 'summon' ? 'Confirm selection' : undefined };
    }
    if (result.requireLevelTribute && !context.materialIds) {
        const req = result.requireLevelTribute;
        const zones = state.players[req.playerIndex].pawnZones;
        const groups = levelTributeChoices(state, req);
        const option = choose('Choose tribute materials', groups,
            ids => ids.map(id => {
                const index = zones.findIndex(zone => zone?.card.instanceId === id);
                return index < 0 ? '' : describeField(zones[index]!, { playerIndex: req.playerIndex, type: 'pawn', index });
            }).join(' + '),
            materialIds => ({ ...context, materialIds }));
        if (!online) return option;
        const ids = [...new Set(groups.flat())];
        const player = state.players[req.playerIndex];
        return {
            ...option, label: `Choose Pawns with levels totaling ${req.totalLevel}.`, confirmLabel: 'Confirm materials',
            cards: ids.map(id => {
                const zone = zones.find(entry => entry?.card.instanceId === id);
                return req.playerIndex === playerIndex
                    ? zone?.card ?? player.hand.find(card => card.instanceId === id) ?? null
                    : zone && zone.position !== Position.HIDDEN ? zone.card : null;
            }),
            materialGroups: groups.map(group => group.map(id => ids.indexOf(id))),
        };
    }
    if (result.requireReserveSelection && context.reserveIndex === undefined) {
        const req = result.requireReserveSelection;
        const candidates = state.players[req.playerIndex].reserve.map((card, index) => ({ card, index })).filter(({ card }) => req.filter(card));
        return { ...choose('Choose a Reserve card', candidates,
            ({ card }) => req.playerIndex === playerIndex ? card.name : 'Face-down card',
            ({ index }) => ({ ...context, reserveIndex: index })), cards: candidates.map(({ card }) => req.playerIndex === playerIndex ? card : null), confirmLabel: 'Choose Pawn' };
    }
    if (result.requireEffectTribute && !context.tributeIndices) {
        const req = result.requireEffectTribute;
        const zones = state.players[req.playerIndex].pawnZones.flatMap((zone, index) => zone && (!req.filter || req.filter(zone.card)) ? [{ zone, index }] : []);
        return { ...multi('Choose tribute materials', zones, ({ zone, index }) => describeField(zone, { playerIndex: req.playerIndex, type: 'pawn', index }),
            req.count, req.count, values => ({ ...context, tributeIndices: values.map(({ index }) => index) })),
            fieldTargets: zones.map(({ index }) => ({ playerIndex: req.playerIndex, type: 'pawn', index })), confirmLabel: 'Sacrifice' };
    }
    if (result.requireDiscardSelection) {
        const req = result.requireDiscardSelection;
        const candidates = (req.cards ?? result.newState.players[req.playerIndex].discard).map((card, index) => ({ card, index })).filter(({ card }) => req.filter(card));
        return { ...choose('Choose a card from Discard', candidates,
            ({ card }) => card.name, ({ card, index }) => {
                if (req.selectionIndex === undefined) return { ...context, discardIndex: index };
                const discardCardIds = [...(context.discardCardIds ?? [])];
                discardCardIds[req.selectionIndex] = card.instanceId;
                return { ...context, discardCardIds };
            }), cards: candidates.map(({ card }) => card) };
    }
    if (result.requireDeckSelection && context.deckIndex === undefined) {
        const req = result.requireDeckSelection;
        const cards = state.players[req.playerIndex].deck.map((card, index) => ({ card, index })).filter(({ card }) => req.filter(card));
        if (online && req.playerIndex === playerIndex) cards.sort((a, b) => a.card.name.localeCompare(b.card.name));
        return { ...choose('Choose a card from the deck', cards, ({ card }) => req.playerIndex === playerIndex ? card.name : 'Face-down card',
            ({ index }) => ({ ...context, deckIndex: index })), cards: cards.map(({ card }, index) => req.playerIndex === playerIndex ? { ...card, instanceId: `deck-choice:${index}` } : null) };
    }
    return needsChoice(result) ? 'invalid' : 'ready';
}

/** Enumerate legal choices through the effect's own requirements, never card-name recipes. */
export function effectChoices(state: GameState, card: Card, trigger: EffectTrigger, limit = 160, resolutionContext?: CardContext): CardContext[] {
    const controllerIndex = state.players.findIndex(p => p.pawnZones.some(z => z?.card.instanceId === card.instanceId)
        || p.actionZones.some(z => z?.card.instanceId === card.instanceId)
        || state.pendingReactions?.some(entry => entry.card.instanceId === card.instanceId && entry.playerIndex === state.players.indexOf(p)));
    const reactionIndex = state.pendingReactions?.find(entry => entry.card.instanceId === card.instanceId && entry.trigger === trigger)?.playerIndex;
    const playerIndex = resolutionContext?.playerIndex ?? reactionIndex ?? (isLand(card) ? state.activePlayerIndex : undefined) ?? (controllerIndex >= 0 ? controllerIndex : state.players.findIndex(p => p.id === card.ownerId));
    if (playerIndex < 0) return [];
    const effect = cardRegistry.getEffect(card.id);
    const eligibility = trigger === 'hand_activate' ? effect?.canActivateFromHand : trigger === 'hand_return' ? undefined : effect?.canActivate;
    if (trigger !== 'phase' && trigger !== 'battle_destroy' && !resolutionContext && eligibility && !eligibility(state, { card, playerIndex })) return [];
    const choices: CardContext[] = [];
    let visited = 0;
    const visit = (context: CardContext, depth: number) => {
        if (depth > 12 || choices.length >= limit || visited++ > 2500) return;
        const option = effectOption(state, context, trigger);
        if (option === 'ready') { choices.push(context); return; }
        if (option === 'invalid') return;
        const pick = (indices: number[], next: number, count: number) => {
            if (choices.length >= limit || visited > 2500) return;
            if (!count) { visit(option.select(indices), depth + 1); return; }
            for (let i = next; i <= option.labels.length - count; i++) {
                pick([...indices, i], i + 1, count - 1);
                if (choices.length >= limit || visited > 2500) break;
            }
        };
        for (let count = option.min; count <= option.max; count++) pick([], 0, count);
    };
    visit(resolutionContext ? { ...resolutionContext, execution: 'resolve' } : { card, playerIndex, battleAttacker: state.pendingReactions?.find(entry => entry.card.instanceId === card.instanceId && entry.trigger === trigger)?.battleAttacker }, 0);
    return choices;
}

export interface Activation { card: Card; trigger: EffectTrigger; slot: CardTarget }

export function handActivations(state: GameState, playerIndex: number): { card: Card; trigger: 'hand_activate' }[] {
    if (state.winner || state.openingCoin || state.pendingActivation || state.pendingDestructionSubstitute || state.response || state.chain?.length
        || state.resolvingChain || state.pendingReactions?.length || state.pendingTriggers?.length
        || state.pendingHandSummons?.length || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length
        || state.attackReplay || state.activePlayerIndex !== playerIndex
        || ![Phase.MAIN1, Phase.MAIN2].includes(state.currentPhase)) return [];
    return state.players[playerIndex].hand.flatMap(card => card.type === CardType.PAWN
        && cardRegistry.getEffect(card.id)?.onHandActivate && effectChoices(state, card, 'hand_activate', 1).length
        ? [{ card, trigger: 'hand_activate' as const }] : []);
}

export function fieldActivations(state: GameState, playerIndex: number, responding = false): Activation[] {
    if (isDrawingForTurn(state)) return [];
    if (state.pendingActivation || state.pendingDestructionSubstitute) return [];
    if (state.winner || state.pendingHandLimit || state.attackReplay || state.resolvingChain || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return [];
    const main = state.activePlayerIndex === playerIndex && [Phase.MAIN1, Phase.MAIN2].includes(state.currentPhase);
    const pending = new Set(state.chain?.map(link => link.context.card.instanceId));
    return fieldEntries(state).filter(entry => entry.target.type === 'land' || entry.target.playerIndex === playerIndex).flatMap(({ zone, target: { type, index } }) => {
        if (!zone || pending.has(zone.card.instanceId)) return [];
        if (zone.card.type === CardType.CONDITION && (state.response?.blocksConditions
            || state.deferredAction?.kind === 'attack' && state.deferredAction.blocksConditions)) return [];
        const effect = cardRegistry.getEffect(zone.card.id);
        if (type === 'pawn' && (zone.position === Position.HIDDEN || (responding ? effect?.timing !== 'quick' : !main && effect?.timing !== 'quick'))) return [];
        if (zone.card.type === CardType.ACTION && (responding || !main) && effect?.timing !== 'quick') return [];
        // A Condition's onActivate effect is the one-time flip activation. Lingering
        // Conditions remain face-up after resolving, but that does not make their
        // original activation reusable on every subsequent priority window.
        if (zone.card.type === CardType.CONDITION && (state.turnNumber <= zone.summonedTurn || zone.position !== Position.HIDDEN)) return [];
        // Lingering Actions use their field effect whether they were played face-up or
        // set first. Otherwise a set lingering card can never be flipped: it usually
        // has no onActivate handler, so it gets filtered out below.
        const trigger: EffectTrigger = zone.card.type === CardType.ACTION && (zone.position !== Position.HIDDEN || zone.card.isLingering)
            ? 'field_activate'
            : 'activate';
        if (!(trigger === 'field_activate' ? effect?.onFieldActivate : effect?.onActivate)) return [];
        if (!effectChoices(state, zone.card, trigger, 1).length) return [];
        return [{ card: zone.card, trigger, slot: { playerIndex, type, index } }];
    });
}

/** Reserve usage and selections at announcement. Costs wait for this link to resolve. */
export function addChainLink(state: GameState, context: CardContext, trigger: EffectTrigger): GameState {
    return appendChainLink(state, context, trigger, false);
}

function appendChainLink(state: GameState, context: CardContext, trigger: EffectTrigger, buildingTriggers: boolean): GameState {
    context = { ...context, battleDamage: state.response?.battleDamage, lpGain: state.response?.lpGain, fieldDestructions: state.response?.fieldDestructions };
    if (isDrawingForTurn(state)) return state;
    if (isLand(context.card) && trigger === 'field_activate'
        && (context.playerIndex !== state.activePlayerIndex || ![Phase.MAIN1, Phase.MAIN2].includes(state.currentPhase))) return state;
    if (state.pendingActivation || state.pendingDestructionSubstitute) return state;
    if (state.winner || state.resolvingChain || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length || state.chain?.some(link => link.context.card.instanceId === context.card.instanceId)) return state;
    if (trigger === 'summon' && !cardRegistry.getEffect(context.card.id)?.onSummon) return state;
    if (trigger === 'hand_activate' && !handActivations(state, context.playerIndex).some(entry => entry.card.instanceId === context.card.instanceId)) return state;
    const reaction = state.pendingReactions?.find(entry => entry.card.instanceId === context.card.instanceId
        && entry.playerIndex === context.playerIndex && entry.trigger === trigger);
    if (!reaction && (['switch', 'position_changed', 'battle_destroyed', 'destroyed', 'attack_completed', 'sent_discard', 'hand_return', 'effect_damage'].includes(trigger)
        || trigger === 'battle_destroy' && !buildingTriggers)) return state;
    if (trigger === 'battle_destroy' && reaction) context = { ...context, destroyedCard: reaction.destroyedCard };
    if (!buildingTriggers && state.response && state.response.priority !== context.playerIndex) return state;
    if (!buildingTriggers && state.response && !fieldActivations(state, context.playerIndex, true).some(a => a.card.instanceId === context.card.instanceId && a.trigger === trigger)) return state;
    const effect = cardRegistry.getEffect(context.card.id);
    const eligibility = trigger === 'hand_activate' ? effect?.canActivateFromHand : trigger === 'hand_return' ? undefined : effect?.canActivate;
    if (trigger !== 'phase' && trigger !== 'battle_destroy' && eligibility && !eligibility(state, context)) return state;
    if (effect?.targetsAtResolution) {
        if (!effectChoices(state, context.card, trigger, 1).length) return state;
        context = { ...context, target: undefined, targets: undefined, shuffleCardIds: undefined, pawnPlacements: undefined };
    }
    const peek = runEffect(state, effect?.targetsAtResolution ? { ...context, execution: 'reserve' } : context, trigger);
    if (peek.halted || needsChoice(peek)) return state;
    const reserved = runEffect(state, { ...context, execution: 'reserve' }, trigger);
    if (reserved.halted || needsChoice(reserved)) return state;
    let next = structuredClone(reserved.newState);
    const p = next.players[context.playerIndex];
    if (reaction) next.pendingReactions!.splice(state.pendingReactions!.indexOf(reaction), 1);
    if (trigger === 'hand_activate') {
        next.peekEvents = [...(next.peekEvents ?? []), { id: `${context.card.instanceId}:activation:${state.turnNumber}`,
            card: { ...context.card }, ownerPlayerIndex: context.playerIndex,
            viewerPlayerIndex: 1 - context.playerIndex, kind: 'hand_activation' }];
        next.log = [`${p.name} revealed "${context.card.name}" and activated its effect from hand.`, ...next.log].slice(0, 50);
    }
    const handler = trigger === 'field_activate' ? effect?.onFieldActivate : effect?.onActivate;
    const tributeCards = handler && 'sendsMaterials' in handler && handler.sendsMaterials ? [] : context.materialIds
        ? levelTributeCandidates(state, context.playerIndex).filter(entry => context.materialIds!.includes(entry.card.instanceId)).map(entry => entry.card)
        : context.tributeIndices?.flatMap(i => state.players[context.playerIndex].pawnZones[i]?.card ?? []) ?? [];
    const source = sourceZone(next, context);
    if (source && context.card.type !== CardType.PAWN) source.position = Position.FACE_UP;
    const targets = context.targets ?? (context.target ? [context.target] : []);
    const target = targets[0];
    const peekRequest = context.peekIndex === undefined ? undefined : runEffect(state, { ...context, peekIndex: undefined }, trigger).requirePeekSelection;
    const link: ChainLink = {
        sourceHandId: trigger === 'hand_activate' ? context.card.instanceId : undefined,
        tributeIds: tributeCards.map(card => card.instanceId),
        handId: context.handSelectionId ? p.hand.find(card => card.instanceId === context.handSelectionId)?.instanceId
            : context.handIndex !== undefined ? state.players[context.playerIndex].hand[context.handIndex]?.instanceId : undefined,
        context: { ...context, target, targets, tributeCards }, trigger,
        targetId: target ? targetZone(state, target)?.card.instanceId : undefined,
        targetIds: targets.map(selected => selected
            ? targetZone(state, selected)?.card.instanceId
            : undefined),
        discardId: context.discardIndex === undefined ? undefined : state.players[context.playerIndex].discard[context.discardIndex]?.instanceId,
        deckId: context.deckIndex === undefined ? undefined : state.players[context.playerIndex].deck[context.deckIndex]?.instanceId,
        reserveId: context.reserveIndex === undefined ? undefined : state.players[context.playerIndex].reserve[context.reserveIndex]?.instanceId,
        peekCardId: context.peekIndex === undefined ? undefined : (peekRequest?.cards ?? state.players[1 - context.playerIndex].hand)[context.peekIndex]?.instanceId,
        peekFieldSelection: !!peekRequest?.cards,
    };
    next.targetEvents = [...(next.targetEvents ?? []), ...targets];
    next.chain = [...(state.chain ?? []), link];
    // An accepted activation interrupts the End Phase request; the turn player can reconsider.
    if (state.deferredAction?.kind === 'end') next.deferredAction = undefined;
    next.pendingResponse = undefined;
    next.response = { priority: 1 - context.playerIndex, passes: 0, reason: `${context.card.name} activated`, timing: 'activation', battleDamage: state.response?.battleDamage, lpGain: state.response?.lpGain, fieldDestructions: state.response?.fieldDestructions };
    if (state.response?.blocksConditions || state.pendingResponse?.blocksConditions) next.response.blocksConditions = true;
    next = notifyFieldEvent(next, 'onEffectActivated', { activatedCard: context.card, activatingPlayerIndex: context.playerIndex });
    next = checkVictory(notifyAttachedActivation(state, next, context.card));
    return buildingTriggers ? next : autoPass(next);
}

export interface SimultaneousTrigger {
    context: CardContext;
    trigger: Extract<EffectTrigger, 'summon' | 'phase' | 'discard' | 'tribute' | 'battle_destroy'>;
    mandatory: boolean;
    /** Optional effects are included only after their controller accepts them. */
    accepted?: boolean;
}

/** Submit one event's eligible triggers with completed choices. Never resolve between groups. */
export function addSimultaneousTriggers(state: GameState, triggers: SimultaneousTrigger[]): GameState {
    if (state.winner || state.chain?.length || state.response) return state;
    const rank = (entry: SimultaneousTrigger) => (entry.mandatory ? 0 : 2)
        + (entry.context.playerIndex === state.activePlayerIndex ? 0 : 1);
    // Stable ordering preserves the caller's ordering within each group.
    const ordered = triggers.filter(entry => entry.mandatory || entry.accepted)
        .sort((a, b) => rank(a) - rank(b));
    let next = state;
    for (const entry of ordered) {
        next = appendChainLink(next, entry.context, entry.trigger, true);
        if (next.winner) break;
    }
    return autoPass(next);
}

export function resolveChain(state: GameState, chooseTargets?: (state: GameState, link: ChainLink) => CardTarget[] | CardContext): GameState {
    if (state.pendingActivation) return state;
    let next = state;
    while (next.chain?.length && !next.winner && !next.pendingVoidReturns?.length && !next.pendingVoidSelections?.length) {
        const before = next;
        next = next.pendingChainTarget && chooseTargets
            ? resolveChainStep(next, chooseTargets(next, next.chain.at(-1)!)) : resolveChainStep(next);
        if (next === before || next.pendingChainTarget && !chooseTargets) break;
    }
    if (next.pendingVoidReturns?.length || next.pendingVoidSelections?.length) return next;
    return next.winner ? { ...next, chain: [], resolvingChain: undefined, response: undefined } : next;
}

/** Automatic triggers form a new chain; they never interrupt cost payment or combat. */
export function startPendingTriggers(state: GameState): GameState {
    if (isDrawingForTurn(state) || state.drawnBombs?.length) return state;
    if (state.pendingActivation || state.pendingDestructionSubstitute) return state;
    if (!state.pendingTriggers?.length || state.pendingReactions?.length || state.chain?.length || state.response || state.deferredAction
        || state.winner || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return state;
    return addSimultaneousTriggers({ ...state, pendingTriggers: [] },
        state.pendingTriggers.map(entry => ({ ...entry, mandatory: true })));
}

/** Resolve one link so the host can display each resulting board state. */
export function resolveChainStep(state: GameState, selection?: CardTarget[] | CardContext): GameState {
    return runWithDestructionChoices(state, { kind: 'chain', selection }, before => ({
        state: completeChainStep(before, selection), events: []
    })).state;
}

function completeChainStep(state: GameState, selection?: CardTarget[] | CardContext): GameState {
    const selectedTargets = Array.isArray(selection) ? selection : selection?.targets;
    if (state.pendingActivation || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return state;
    if (state.pendingChainTarget && !selection) return state;
    const link = state.chain?.at(-1);
    if (!link) return state;
    let next = selection ? { ...state, pendingChainTarget: undefined } : state;
    if (!next.winner) {
        const resuming = link.context.sequenceStep !== undefined;
        const context = { ...link.context, ...(!resuming ? { handIndex: undefined } : {}),
            ...(!Array.isArray(selection) ? selection : {}), execution: 'resolve' as const };
        const effect = cardRegistry.getEffect(context.card.id);
        if (effect?.targetsAtResolution) {
            if (selection && (!Array.isArray(selection) || selection.length)) {
                if (selectedTargets?.length) {
                    context.targets = selectedTargets;
                    context.target = selectedTargets[0];
                }
                const preview = runEffect(next, context, link.trigger);
                if (preview.halted || needsChoice(preview)) return state;
                if (selectedTargets?.length) next = { ...next, targetEvents: [...(next.targetEvents ?? []), ...selectedTargets] };
            } else if (!selectedTargets && effectChoices(next, context.card, link.trigger, 1, context).length) {
                return { ...next, pendingChainTarget: true };
            }
        }
        const p = next.players[context.playerIndex];
        let invalid = false;
        if (link.sourceHandId) invalid ||= !p.hand.some(card => card.instanceId === link.sourceHandId);
        if (link.handId) { context.handIndex = p.hand.findIndex(card => card.instanceId === link.handId); invalid ||= context.handIndex < 0; }
        if (link.tributeIds?.length) context.tributeIndices = link.tributeIds.map(id => p.pawnZones.findIndex(zone => zone?.card.instanceId === id));
        const targets = context.targets ?? (context.target ? [context.target] : []);
        if (targets.length && !effect?.targetsAtResolution) {
            context.targets = targets.map((target, targetIndex) => {
                const id = link.targetIds?.[targetIndex] ?? (targetIndex === 0 ? link.targetId : undefined);
                const index = targetZones(next, target).findIndex(z => z?.card.instanceId === id);
                if (index < 0) invalid = true;
                return { ...target, index };
            });
            context.target = context.targets[0];
        }
        if (link.discardId) { context.discardIndex = p.discard.findIndex(c => c.instanceId === link.discardId); invalid ||= context.discardIndex < 0; }
        if (link.deckId) { context.deckIndex = p.deck.findIndex(c => c.instanceId === link.deckId); invalid ||= context.deckIndex < 0; }
        if (link.reserveId) { context.reserveIndex = p.reserve.findIndex(c => c.instanceId === link.reserveId); invalid ||= context.reserveIndex < 0; }
        if (link.peekCardId) {
            const candidates = link.peekFieldSelection
                ? runEffect(next, { ...context, peekIndex: undefined }, link.trigger).requirePeekSelection?.cards ?? []
                : next.players[1 - context.playerIndex].hand;
            context.peekIndex = candidates.findIndex(c => c.instanceId === link.peekCardId);
            invalid ||= context.peekIndex < 0;
        }
        const before = next;
        const paid = resuming ? { newState: next } : executeEffect(next, { ...context, execution: 'costs' }, link.trigger);
        const costFailed = paid.halted || needsChoice(paid);
        if (!costFailed) next = paid.newState;
        const result = costFailed || invalid && !effect?.allowMissingTargets ? undefined : executeEffect(next, context, link.trigger);
        if (result?.sequenceContext) return {
            ...queueEventResponses(state, result.newState), pendingChainTarget: true,
            chain: [...next.chain!.slice(0, -1), { context: result.sequenceContext, trigger: link.trigger }]
        };
        const fizzled = !result || result.halted || needsChoice(result);
        next = finishEffect(fizzled ? next : result.newState, context.card,
            costFailed ? `"${context.card.name}" resolved without effect: its cost can no longer be paid.`
                : formatEffectLog(before, fizzled ? next : result.newState, context.card, context, link.trigger, context.tributeCards)
                    + (fizzled ? ' Resolved without effect: its selection is no longer valid.' : ''));
    }
    const remaining = state.chain!.slice(0, -1);
    next = queueEventResponses(state, next);
    if (!remaining.length && !next.winner && !next.pendingResponse) next = { ...next, pendingResponse: { timing: 'chain_resolved', reason: 'Chain resolved' } };
    if (next.pendingResponse && state.response?.blocksConditions) {
        next = { ...next, pendingResponse: { ...next.pendingResponse, blocksConditions: true } };
    }
    const finished = { ...next, chain: remaining, resolvingChain: remaining.length && !next.winner
        ? { total: state.resolvingChain?.total ?? state.chain!.length, current: (state.resolvingChain?.current ?? 0) + 1, cardName: remaining.at(-1)!.context.card.name }
        : undefined, response: remaining.length && !next.winner ? state.response
        : next.deferredAction && !next.winner ? { ...next.pendingResponse!, priority: next.activePlayerIndex, passes: 0 } : undefined };
    return startPendingTriggers(next.deferredAction && !remaining.length ? autoPass({ ...finished, pendingResponse: undefined }) : finished);
}

function beginChainResolution(state: GameState): GameState {
    if (!state.chain?.length) return { ...state, response: state.deferredAction ? { ...state.response!, ready: true } : undefined };
    return { ...state, resolvingChain: { total: state.chain.length, current: 1, cardName: state.chain.at(-1)!.context.card.name } };
}

export function passPriority(state: GameState): GameState {
    if (state.pendingActivation) return state;
    if (!state.response || state.response.ready || state.winner || state.resolvingChain || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return state;
    const response = { ...state.response, passes: state.response.passes + 1, priority: 1 - state.response.priority };
    return response.passes >= 2 ? beginChainResolution({ ...state, response }) : autoPass({ ...state, response });
}

/** Empty windows never create a popup. Two consecutive passes close the chain. */
export function autoPass(state: GameState): GameState {
    if (state.pendingActivation) return state;
    if (state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return state;
    let next = state;
    for (let i = 0; i < 2 && next.response && !next.response.ready && !next.winner && !next.resolvingChain; i++) {
        if (fieldActivations(next, next.response.priority, true).length) break;
        const response = { ...next.response, passes: next.response.passes + 1, priority: 1 - next.response.priority };
        next = response.passes >= 2 ? beginChainResolution({ ...next, response }) : { ...next, response };
    }
    return next;
}

export function openResponse(state: GameState, action: NonNullable<GameState['deferredAction']>, reason: string,
    timing: ResponseTiming = action.kind === 'attack' ? 'attack' : state.currentPhase === Phase.END ? 'turn_end' : 'phase_exit'): GameState {
    if (isDrawingForTurn(state) || state.response || state.winner || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return state;
    if (action.kind === 'attack' && !action.battleStep) {
        const { attackerId } = action;
        const attacker = state.players[state.activePlayerIndex].pawnZones.find(zone => zone?.card.instanceId === attackerId);
        if (attacker && cardRegistry.getEffect(attacker.card.id)?.preventsConditionsDuringAttack) {
            action = { ...action, blocksConditions: true };
        }
    }
    return autoPass({ ...state, pendingResponse: undefined, deferredAction: action, chain: [], response: { priority: 1 - state.activePlayerIndex, passes: 0, reason, timing } });
}

/** Detect events from committed board changes, including summons performed by any card. */
export function queueEventResponses(before: GameState, after: GameState): GameState {
    if (before === after || after.winner || after.pendingHandLimit) return after;
    if (after.players.some(player => player.lp <= 0)) return checkVictory(after);
    refreshFieldProperties(after);
    const destructions = after.fieldDestructionEvents?.slice(before.fieldDestructionEvents?.length ?? 0);
    if (destructions?.length) after = { ...after, pendingResponse: {
        ...after.pendingResponse, timing: 'destruction',
        reason: after.pendingResponse?.reason ?? 'Cards destroyed', fieldDestructions: destructions
    } };
    if ((after.lpGainEvents?.length ?? 0) > (before.lpGainEvents?.length ?? 0)) {
        after = { ...after, pendingResponse: { fieldDestructions: after.pendingResponse?.fieldDestructions, timing: 'activation', reason: 'Life points gained', lpGain: after.lpGainEvents!.at(-1) } };
    }
    // End Phase maintenance also catches counters earned after phase entry.
    if (after.currentPhase === Phase.END) {
        const pending = [...(after.pendingTriggers ?? [])];
        for (const { zone, target: { playerIndex } } of fieldEntries(after)) {
            if (!zone || zone.position === Position.HIDDEN
                || pending.some(entry => entry.trigger === 'phase' && entry.context.card.instanceId === zone.card.instanceId)
                || after.chain?.some(entry => entry.trigger === 'phase' && entry.context.card.instanceId === zone.card.instanceId)) continue;
            const handler = cardRegistry.getEffect(zone.card.id)?.onPhaseChange;
            const context = { card: zone.card, playerIndex };
            if (handler && !runEffect(after, context, 'phase').halted) pending.push({ context, trigger: 'phase' });
        }
        if (pending.length) after = { ...after, pendingTriggers: pending };
    }
    const fieldIds = new Set(before.players.flatMap(player => player.pawnZones.flatMap(zone => zone ? [zone.card.instanceId] : [])));
    const summoned = after.players.flatMap((player, playerIndex) => player.pawnZones.flatMap(zone =>
        zone && zone.position !== Position.HIDDEN && !fieldIds.has(zone.card.instanceId) ? [{ card: zone.card, playerIndex }] : []));
    if (summoned.length) {
        for (const { card, playerIndex } of summoned) {
            const zone = after.players[playerIndex].pawnZones.find(value => value?.card.instanceId === card.instanceId);
            const handler = zone?.specialSummoned && cardRegistry.getEffect(card.id)?.onSpecialSummon;
            if (handler) after = handler(after, { card, playerIndex }).newState;
            if (zone?.specialSummoned) after = notifyPawnSummoned(after, card, playerIndex, 0);
            const effect = cardRegistry.getEffect(card.id);
            if (zone?.specialSummoned && effect?.onSummon && !effect.normalSummonOnly) {
                after.pendingReactions = [...(after.pendingReactions ?? []), { card, playerIndex, trigger: 'summon' }];
            }
        }
        return { ...queuePositionReactions(before, after), pendingResponse: { fieldDestructions: after.pendingResponse?.fieldDestructions, timing: 'summon', reason: summoned.map(entry => entry.card.name).join(', ') + ' summoned' } };
    }
    if (before.currentPhase !== after.currentPhase || before.turnNumber !== after.turnNumber) {
        if (after.currentPhase === Phase.LAUNCH) return { ...after, pendingResponse: undefined };
        return { ...queuePositionReactions(before, after), pendingResponse: { fieldDestructions: after.pendingResponse?.fieldDestructions, timing: 'phase_entry', reason: `Entered ${after.currentPhase}` } };
    }
    return queuePositionReactions(before, after);
}

/** Trigger decisions and full chain resolution always precede optional quick effects. */
export function startPendingResponse(state: GameState): GameState {
    if (isDrawingForTurn(state) || state.drawnBombs?.length) return state;
    if (!state.pendingResponse || state.response || state.chain?.length || state.deferredAction || state.pendingActivation || state.pendingDestructionSubstitute
        || state.resolvingChain || state.pendingReactions?.length || state.pendingTriggers?.length || state.pendingHandSummons?.length
        || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length || state.attackReplay || state.openingCoin || state.winner) return state;
    return autoPass({ ...state, pendingResponse: undefined, chain: [], response: {
        ...state.pendingResponse, priority: state.activePlayerIndex, passes: 0,
    } });
}
