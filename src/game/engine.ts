import { activeLand, fieldEntries, hasLand, isLand, sourceZone } from './field';
import { handSummonCandidates, handSummonSource, notifyPawnSummoned } from './summonReactions';
import { canTributeForSummon, isBomb, isReservePawn, canPawnAttack, canAttackDirectly, canTargetForAttack, spendCancelledAttack, isMandatoryReaction } from './cardHelpers';
import { Card, CardContext, CardTarget, CardType, EffectTrigger, GameState, Phase, Player, Position } from '../types';
import { cardRegistry } from '../cards/CardRegistry';
import { addChainLink, autoPass, effectChoices, fieldActivations, handActivations, openResponse, passPriority, queueEventResponses, resolveChainStep, runEffect, startPendingTriggers } from './chains';
import { destroyOrphanedAttachments, notifyAttachedActivation } from './attachments';
import { formatSummonLog } from './effectLog';
import { applyAttackDeclaration, combatAttacker, resolveCombat } from './combat';
import { advancePhaseState, END_TURN_HAND_LIMIT, isDrawingForTurn, launchComplete, launchStep, stepDraw, stepLaunchEffects } from './phases';
import { sendToOwnerPile } from './cardOwnership';
import { prepareVoidReturn } from './voidReturns';
import { isAwaitingDecision } from './decisions';
import { readyEvolution, resolveEvolution } from './evolutionSummons';
import { mergeMaterialSets } from './mergeSummons';
import { emptyDuelStats, recordDuelAction } from './duelReport';
import { runWithDestructionChoices } from './destructionChoices';
import '../cards/pawns';
import '../cards/actions';
import '../cards/conditions';

export type GameCommand =
    | { type: 'chooseTurnOrder'; order: 'first' | 'second' }
    | { type: 'resolveHandLimit'; cardIds: string[] }
    | { type: 'voidSelection'; sourceId: string; cardId: string }
    | { type: 'placeVoidReturn'; cardId: string; slot: number }
    | { type: 'summon'; cardId: string; hidden: boolean; slot: number; tributes?: number[] }
    | { type: 'mergeSummon'; cardId: string; materialIds: string[]; slot: number; position: Position }
    | { type: 'play'; cardId: string; set: boolean; slot: number }
    | { type: 'position'; index: number }
    | { type: 'activate'; context: CardContext; trigger: EffectTrigger }
    | { type: 'cancelEffect'; cardId: string }
    | { type: 'chooseEvolution'; cardId: string | null }
    | { type: 'destructionSubstitute'; cardId: string | null }
    | { type: 'chainTargets'; targets: CardTarget[]; context?: CardContext }
    | { type: 'attack'; attackerIndex: number; targetIndex: number | 'direct' }
    | { type: 'attackReplay'; retry: boolean }
    | { type: 'confirmHandSummon'; sourceId: string; cardId: string; slot: number; position: Position }
    | { type: 'declineHandSummon'; sourceId: string }
    | { type: 'phase' | 'end' | 'pass' };

/** Host commands advance automatic rules; players cannot submit them as game commands. */
export type SystemCommand = { type: 'draw' | 'completeDeferred' | 'prepareStrike' | 'landCoin' | 'launchEffects' };
export type GameEvent = { type: 'destroyed'; playerIndex: number; index: number; card: Card };
export interface Transition { state: GameState; events: GameEvent[] }

export function createGame(players: [
    { id: string; name: string; deck: Card[]; reserve?: Card[]; deckName?: string; lp?: number },
    { id: string; name: string; deck: Card[]; reserve?: Card[]; deckName?: string; lp?: number }
], coinWinner?: 0 | 1): GameState {
    const makePlayer = (input: typeof players[number]): Player => ({
        ...structuredClone(input), lp: input.lp ?? 800, initialDeck: structuredClone(input.deck),
        deck: structuredClone(input.deck.slice(5)), hand: structuredClone(input.deck.slice(0, 5)),
        reserve: structuredClone(input.reserve ?? []),
        discard: [], void: [], pawnZones: Array(5).fill(null), actionZones: Array(5).fill(null),
        normalSummonUsed: false, hiddenSummonUsed: false, activatedHardOncePerTurns: [],
    });
    return {
        duelId: crypto.randomUUID(), duelStats: [emptyDuelStats(), emptyDuelStats()], players: [makePlayer(players[0]), makePlayer(players[1])], activePlayerIndex: 0,
        ...(coinWinner === undefined ? {} : { openingCoin: { winnerIndex: coinWinner, stage: 'flipping' as const } }),
        currentPhase: Phase.LAUNCH, turnNumber: 1, winner: null, pendingEffects: [], landStack: [],
        log: ['Turn 1', `Duel initialized. ${players[0].name}: ${players[0].deckName ?? 'Random test deck'}; ${players[1].name}: ${players[1].deckName ?? 'Random test deck'}.`]
    };
}

const isMain = (state: GameState, actor: number) => !state.drawnBombs?.length && !state.pendingActivation && !state.openingCoin && !state.winner && !state.response && !state.pendingVoidReturns?.length && !state.pendingVoidSelections?.length && !state.pendingReactions?.length && !state.pendingHandSummons?.length
    && actor === state.activePlayerIndex && [Phase.MAIN1, Phase.MAIN2].includes(state.currentPhase);
const validSlot = (slot: number) => Number.isInteger(slot) && slot >= 0 && slot < 5;

export function canMergeSummon(state: GameState, actor: number, card: Card): boolean {
    return !!state.players[actor] && isMain(state, actor)
        && state.players[actor].reserve.some(value => value.instanceId === card.instanceId)
        && mergeMaterialSets(state.players[actor], card).length > 0;
}

export function canChangePosition(state: GameState, actor: number, index: number): boolean {
    const zone = state.players[actor]?.pawnZones[index];
    return isMain(state, actor) && !!zone && !zone.hasAttacked && !zone.hasChangedPosition && zone.summonedTurn !== state.turnNumber
        && !fieldEntries(state).some(({ zone: source }) => source.position !== Position.HIDDEN
            && cardRegistry.getEffect(source.card.id)?.preventsManualPositionChanges)
        && (cardRegistry.getEffect(zone.card.id)?.canManuallyChangePosition?.(state, { card: zone.card, playerIndex: actor }, zone) ?? true);
}

export function canAttack(state: GameState, actor: number, index: number): boolean {
    const zone = state.players[actor]?.pawnZones[index];
    return !state.pendingActivation && !state.openingCoin && !state.winner && !state.response && !state.pendingVoidReturns?.length && !state.pendingVoidSelections?.length && !state.pendingReactions?.length && !state.pendingHandSummons?.length && state.activePlayerIndex === actor && state.currentPhase === Phase.BATTLE
        && state.turnNumber > 1 && !!zone && zone.position === Position.ATTACK
        && (!state.attackReplay || state.attackReplay.choosingTarget && state.attackReplay.attackerId === zone.card.instanceId)
        && (zone.attacksRemaining !== undefined ? zone.attacksRemaining > 0 : !zone.hasAttacked) && canPawnAttack(state, actor, zone);
}

export function canPlayCard(state: GameState, card: Card): boolean {
    const actor = state.activePlayerIndex, player = state.players[actor];
    if (!isMain(state, actor) || !player.hand.some(c => c.instanceId === card.instanceId)) return false;
    if (isReservePawn(card) || isBomb(card)) return false;
    if (isLand(card)) return !hasLand(state, card);
    if (card.type === CardType.PAWN) return card.level <= 4
        ? player.pawnZones.includes(null) && (!player.normalSummonUsed || !player.hiddenSummonUsed)
        : player.pawnZones.filter(z => z && canTributeForSummon(z.card, card)).length >= (card.level <= 7 ? 1 : 2);
    const effect = cardRegistry.getEffect(card.id);
    return player.actionZones.includes(null) && (card.type === CardType.CONDITION || !effect?.canActivate || effect.canActivate(state, { card, playerIndex: actor }));
}

export const previewEffect = (state: GameState, context: CardContext, trigger: EffectTrigger) => runEffect(state,
    cardRegistry.getEffect(context.card.id)?.targetsAtResolution && context.execution !== 'resolve'
        ? { ...context, target: undefined, targets: undefined, execution: 'reserve' } : context, trigger);

function reduceCommand(state: GameState, actor: number, command: GameCommand): GameState {
    if (state.winner || state.drawnBombs?.length || !state.players[actor]) return state;
    if (command.type === 'chooseTurnOrder') {
        if (state.openingCoin?.stage !== 'choosing' || state.openingCoin.winnerIndex !== actor
            || !['first', 'second'].includes(command.order)) return state;
        const first = command.order === 'first' ? actor : 1 - actor;
        return {
            ...state, openingCoin: undefined, activePlayerIndex: first,
            log: [`${state.players[actor].name} won the coin flip and chose to go ${command.order}. ${state.players[first].name} starts.`, ...state.log]
        };
    }
    if (state.openingCoin) return state;
    if (state.pendingVoidReturns?.length && command.type !== 'placeVoidReturn') return state;
    if (state.attackReplay && !['attackReplay', 'attack'].includes(command.type)) return state;
    if (state.pendingVoidSelections?.length && command.type !== 'voidSelection') return state;
    if (state.pendingHandSummons?.length && !['confirmHandSummon', 'declineHandSummon', 'activate', 'pass', 'cancelEffect', 'voidSelection'].includes(command.type)) return state;
    if (state.pendingHandLimit && command.type !== 'resolveHandLimit') return state;
    const player = state.players[actor];
    switch (command.type) {
        case 'resolveHandLimit': {
            if (!state.pendingHandLimit || actor !== state.activePlayerIndex || state.currentPhase !== Phase.END) return state;
            const selected = new Set(command.cardIds);
            const cards = player.hand.filter(card => selected.has(card.instanceId));
            if (selected.size !== command.cardIds.length || selected.size !== player.hand.length - END_TURN_HAND_LIMIT
                || cards.length !== selected.size) return state;
            const next = structuredClone(state);
            next.pendingHandLimit = undefined;
            next.players[actor].hand = next.players[actor].hand.filter(card => !selected.has(card.instanceId));
            for (const card of cards) sendToOwnerPile(next, card, 'void');
            next.log = [`${player.name} sends ${cards.map(card => card.name).join(', ')} to the Void.`, ...next.log].slice(0, 50);
            return advancePhaseState(next);
        }
        case 'placeVoidReturn': {
            const entry = state.pendingVoidReturns?.[0];
            if (!entry || actor !== entry.playerIndex || command.cardId !== entry.cardId
                || !validSlot(command.slot) || player.pawnZones[command.slot]) return state;
            const index = player.void.findIndex(card => card.instanceId === entry.cardId);
            if (index < 0) return state;
            const next = structuredClone(state);
            const [card] = next.players[actor].void.splice(index, 1);
            next.players[actor].pawnZones[command.slot] = {
                card, position: entry.position,
                hasAttacked: false, hasChangedPosition: false, summonedTurn: state.turnNumber, isSetTurn: false
            };
            next.pendingVoidReturns!.shift();
            next.log = [`"${card.name}" returned from the Void.`, ...next.log].slice(0, 50);
            prepareVoidReturn(next);
            return next;
        }
        case 'voidSelection': {
            const pending = state.pendingVoidSelections?.[0];
            if (!pending || pending.playerIndex !== actor || pending.source.instanceId !== command.sourceId) return state;
            const index = state.players[pending.pilePlayerIndex].discard.findIndex(card => card.instanceId === command.cardId);
            if (index < 0) return state;
            const next = structuredClone(state);
            const [card] = next.players[pending.pilePlayerIndex].discard.splice(index, 1);
            sendToOwnerPile(next, card, 'void');
            next.pendingVoidSelections = next.pendingVoidSelections!.slice(1)
                .filter(request => next.players[request.pilePlayerIndex].discard.length);
            next.log = [`"${pending.source.name}" sends "${card.name}" from the Discard Pile to the Void.`, ...next.log].slice(0, 50);
            return startPendingTriggers(autoPass(notifyAttachedActivation(state, next, pending.source)));
        }
        case 'declineHandSummon': {
            const pending = state.pendingHandSummons?.[0];
            if (!pending || state.response || state.resolvingChain || pending.playerIndex !== actor || pending.sourceId !== command.sourceId) return state;
            if (pending.mandatory && handSummonCandidates(state, pending).length) return state;
            return { ...state, pendingHandSummons: state.pendingHandSummons!.slice(1) };
        }
        case 'confirmHandSummon': {
            const pending = state.pendingHandSummons?.[0];
            if (!pending || state.response || state.resolvingChain || pending.playerIndex !== actor || pending.sourceId !== command.sourceId
                || !validSlot(command.slot) || player.pawnZones[command.slot]
                || ![Position.ATTACK, Position.DEFENSE].includes(command.position)) return state;
            const source = handSummonSource(state, pending);
            const card = player.hand.find(candidate => candidate.instanceId === command.cardId);
            if (!source || !card || !handSummonCandidates(state, pending).some(candidate => candidate.instanceId === card.instanceId)) return state;
            const next = structuredClone(state), own = next.players[actor];
            own.hand = own.hand.filter(candidate => candidate.instanceId !== card.instanceId);
            own.pawnZones[command.slot] = {
                card: { ...card }, position: command.position, specialSummoned: true,
                hasAttacked: false, hasChangedPosition: false, summonedTurn: state.turnNumber, isSetTurn: false
            };
            next.pendingHandSummons = next.pendingHandSummons!.slice(1);
            next.log = [`"${card.name}" was special summoned by "${source.card.name}".`, ...next.log].slice(0, 50);
            return notifyAttachedActivation(state, next, source.card);
        }
        case 'mergeSummon': {
            const card = player.reserve.find(value => value.instanceId === command.cardId);
            if (!card || !canMergeSummon(state, actor, card) || !validSlot(command.slot)
                || ![Position.ATTACK, Position.DEFENSE].includes(command.position)) return state;
            const ids = command.materialIds;
            if (new Set(ids).size !== ids.length || !mergeMaterialSets(player, card).some(set => set.length === ids.length && set.every(id => ids.includes(id)))
                || player.pawnZones[command.slot] && !ids.includes(player.pawnZones[command.slot]!.card.instanceId)) return state;
            const next = structuredClone(state), own = next.players[actor];
            const materials = own.pawnZones.flatMap(zone => zone && ids.includes(zone.card.instanceId) ? [zone.card] : []);
            own.pawnZones.forEach((zone, index) => {
                if (zone && ids.includes(zone.card.instanceId)) {
                    sendToOwnerPile(next, zone.card, 'discard');
                    own.pawnZones[index] = null;
                }
            });
            own.reserve = own.reserve.filter(value => value.instanceId !== card.instanceId);
            own.pawnZones[command.slot] = {
                card: { ...card }, position: command.position, specialSummoned: true,
                summonOrigin: { type: 'merge', materialIds: [...ids] },
                hasAttacked: false, hasChangedPosition: false, summonedTurn: state.turnNumber, isSetTurn: false
            };
            next.log = [`${own.name} Merge summons "${card.name}"; sends ${materials.map(value => `"${value.name}"`).join(' + ')} to the Discard.`, ...next.log].slice(0, 50);
            recordDuelAction(next, actor, 'mergeSummons');
            return destroyOrphanedAttachments(next);
        }
        case 'summon': {
            if (!isMain(state, actor) || !validSlot(command.slot)) return state;
            const card = player.hand.find(c => c.instanceId === command.cardId);
            if (!card || card.type !== CardType.PAWN || isReservePawn(card)) return state;
            const tributes = command.tributes ?? [];
            const required = card.level <= 4 ? 0 : card.level <= 7 ? 1 : 2;
            if (tributes.length !== required || new Set(tributes).size !== required || tributes.some(i => !validSlot(i) || !player.pawnZones[i] || !canTributeForSummon(player.pawnZones[i]!.card, card))) return state;
            if (!required && (command.hidden ? player.hiddenSummonUsed : player.normalSummonUsed)) return state;
            if (player.pawnZones[command.slot] && !tributes.includes(command.slot)) return state;
            const next = structuredClone(state), p = next.players[actor];
            tributes.forEach(index => {
                const material = p.pawnZones[index]!.card;
                const handler = cardRegistry.getEffect(material.id)?.onTributedByPawn;
                sendToOwnerPile(next, material, 'discard'); p.pawnZones[index] = null;
                if (handler) handler(next, { card: material, playerIndex: actor, tributingCard: card });
            });
            p.pawnZones[command.slot] = {
                card: { ...card }, position: command.hidden ? Position.HIDDEN : Position.ATTACK,
                hasAttacked: false, hasChangedPosition: false, summonedTurn: state.turnNumber, isSetTurn: command.hidden
            };
            p.hand = p.hand.filter(c => c.instanceId !== card.instanceId);
            if (required) recordDuelAction(next, actor, 'tributeSummons');
            if (!required) { if (command.hidden) p.hiddenSummonUsed = true; else p.normalSummonUsed = true; }
            if (!command.hidden) next.log = [formatSummonLog(card), ...next.log].slice(0, 50);
            if (command.hidden) next.pendingResponse = { timing: 'minor_action', reason: 'A Pawn was set' };
            else if (cardRegistry.getEffect(card.id)?.onSummon) next.pendingReactions = [...(next.pendingReactions ?? []), { card, playerIndex: actor, trigger: 'summon' }];
            return destroyOrphanedAttachments(command.hidden ? next : notifyPawnSummoned(next, card, actor, required));
        }
        case 'play': {
            if (!isMain(state, actor)) return state;
            const card = player.hand.find(c => c.instanceId === command.cardId);
            if (!card || isBomb(card) || card.type === CardType.PAWN || !command.set && card.type === CardType.CONDITION) return state;
            if (isLand(card)) {
                if (command.set || hasLand(state, card)) return state;
                const next = structuredClone(state);
                next.landStack = [...(next.landStack ?? []), {
                    card: { ...card }, position: Position.FACE_UP,
                    hasAttacked: false, hasChangedPosition: false, summonedTurn: state.turnNumber, isSetTurn: false
                }];
                next.players[actor].hand = next.players[actor].hand.filter(value => value.instanceId !== card.instanceId);
                next.pendingResponse = { timing: 'activation', reason: `${card.name} entered the Land Zone` };
                next.log = [`"${card.name}" became the active Land.`, ...next.log].slice(0, 50);
                return next;
            }
            if (!validSlot(command.slot) || player.actionZones[command.slot]) return state;
            const effect = cardRegistry.getEffect(card.id);
            if (!command.set && effect?.canActivate && !effect.canActivate(state, { card, playerIndex: actor })) return state;
            const next = structuredClone(state), p = next.players[actor];
            p.actionZones[command.slot] = {
                card: { ...card }, position: command.set ? Position.HIDDEN : Position.FACE_UP,
                hasAttacked: false, hasChangedPosition: false, summonedTurn: state.turnNumber, isSetTurn: command.set
            };
            p.hand = p.hand.filter(c => c.instanceId !== card.instanceId);
            if (command.set) next.pendingResponse = { timing: 'minor_action', reason: 'A card was set' };
            else if (!effect?.onActivate) next.pendingResponse = { timing: 'activation', reason: `${card.name} activated` };
            return next;
        }
        case 'position': {
            if (!canChangePosition(state, actor, command.index)) return state;
            const next = structuredClone(state), zone = next.players[actor].pawnZones[command.index]!;
            zone.position = zone.position === Position.ATTACK ? Position.DEFENSE : Position.ATTACK;
            zone.hasChangedPosition = true;
            return { ...next, pendingResponse: { timing: 'minor_action', reason: 'A Pawn changed position' } };
        }
        case 'activate': {
            if (command.context.playerIndex !== actor) return state;
            if (command.trigger === 'hand_activate') {
                const activation = handActivations(state, actor).find(entry => entry.card.instanceId === command.context.card.instanceId);
                return activation ? addChainLink(state, { ...command.context, card: activation.card }, command.trigger) : state;
            }
            const source = isLand(command.context.card) ? activeLand(state) : sourceZone(state, command.context);
            if (source && source.card.instanceId !== command.context.card.instanceId) return state;
            if (source && !isLand(source.card) && ![...player.pawnZones, ...player.actionZones].includes(source)) return state;
            const pendingReaction = state.pendingReactions?.find(entry => entry.card.instanceId === command.context.card.instanceId && entry.playerIndex === actor && entry.trigger === command.trigger);
            if (!source && !pendingReaction) return state;
            const context = { ...command.context, card: source?.card ?? pendingReaction!.card };
            if (['switch', 'position_changed', 'battle_destroy', 'battle_destroyed', 'destroyed', 'attack_completed', 'sent_discard', 'hand_return', 'effect_damage'].includes(command.trigger)) {
                if (!pendingReaction) return state;
            } else if (command.trigger === 'summon') {
                if (state.response || !pendingReaction && actor !== state.activePlayerIndex
                    || !source || source.position === Position.HIDDEN || source.summonedTurn !== state.turnNumber) return state;
            } else if (!fieldActivations(state, actor, !!state.response).some(a => a.card.instanceId === source.card.instanceId && a.trigger === command.trigger)) {
                // A newly played Action may have no onActivate (e.g. a Lingering Action).
                if (!(command.trigger === 'activate' && isMain(state, actor) && source.card.type === CardType.ACTION
                    && !isLand(source.card) && source.position !== Position.HIDDEN && source.summonedTurn === state.turnNumber)) return state;
            }
            return addChainLink(state, context, command.trigger);
        }
        case 'cancelEffect': {
            if (state.response) return state;
            const reaction = state.pendingReactions?.find(entry => entry.card.instanceId === command.cardId && entry.playerIndex === actor);
            if (!reaction || isMandatoryReaction(reaction.card, reaction.trigger)
                && effectChoices(state, reaction.card, reaction.trigger, 1).length) return state;
            return { ...state, pendingReactions: state.pendingReactions!.filter(entry => entry !== reaction) };
        }
        case 'attackReplay': {
            if (!state.attackReplay || actor !== state.activePlayerIndex) return state;
            if (command.retry) return { ...state, attackReplay: { ...state.attackReplay, choosingTarget: true } };
            const next = structuredClone(state);
            const attacker = next.players[actor].pawnZones.find(zone => zone?.card.instanceId === state.attackReplay!.attackerId);
            if (attacker) spendCancelledAttack(attacker);
            next.attackReplay = undefined;
            return next;
        }
        case 'attack': {
            if (!canAttack(state, actor, command.attackerIndex)) return state;
            const attacker = player.pawnZones[command.attackerIndex]!;
            const opponent = state.players[1 - actor];
            const targetId = command.targetIndex === 'direct' ? 'direct' : opponent.pawnZones[command.targetIndex]?.card.instanceId;
            if (!targetId || targetId === 'direct' && !canAttackDirectly(state, actor, attacker.card)) return state;
            if (command.targetIndex !== 'direct' && !canTargetForAttack(state, actor, opponent.pawnZones[command.targetIndex]!)) return state;
            state = applyAttackDeclaration(state, command.attackerIndex);
            if (state.winner) return state;
            return openResponse({ ...state, attackReplay: undefined, attacksThisTurn: [...(state.attacksThisTurn ?? []).filter(event => event.turn === state.turnNumber), { turn: state.turnNumber, card: { ...attacker.card }, playerIndex: actor }] }, { kind: 'attack', attackerId: attacker.card.instanceId, targetId }, `${attacker.card.name} declares an attack`);
        }
        case 'pass': return state.response?.priority === actor ? passPriority(state) : state;
        case 'phase':
        case 'end': {
            if (actor !== state.activePlayerIndex || state.response || state.pendingReactions?.length || command.type === 'end' && state.currentPhase === Phase.END) return state;
            if (state.currentPhase === Phase.LAUNCH) {
                if (command.type !== 'phase' || launchStep(state)?.type !== 'phase') return state;
                return advancePhaseState(state);
            }
            const turnEnd = state.currentPhase === Phase.END;
            if (turnEnd && (state.pendingTriggers?.length || state.pendingResponse)) return state;
            return openResponse(state, { kind: command.type }, turnEnd ? 'End of turn' : `Leave ${state.currentPhase}`, turnEnd ? 'turn_end' : 'phase_exit');
        }
    }
}

/** Rules-only state transition. Rejected commands retain the original state identity. */
export function applyCommand(state: GameState, actor: number, command: GameCommand): Transition {
    if (command.type === 'destructionSubstitute') {
        const choice = state.pendingDestructionSubstitute;
        const resolution = state.destructionResolution;
        if (!choice || !resolution || actor !== choice.playerIndex ||
            command.cardId !== null && !choice.candidates.some(card => card.instanceId === command.cardId)) return { state, events: [] };
        const resume = { ...state, pendingDestructionSubstitute: undefined, destructionResolution: {
            ...resolution, choices: [...resolution.choices, command.cardId]
        } };
        const operation = resolution.operation;
        if (operation.kind === 'system') return applySystemCommand(resume, operation.command);
        if (operation.kind === 'command') return applyCommand(resume, operation.actor, operation.command);
        return { state: resolveChainStep(resume, operation.selection), events: [] };
    }
    return runWithDestructionChoices(state, { kind: 'command', actor, command }, before => applyPlayerCommand(before, actor, command));
}

function applyPlayerCommand(state: GameState, actor: number, command: GameCommand): Transition {
    if (command.type === 'chooseEvolution' || readyEvolution(state)) {
        const next = command.type === 'chooseEvolution' ? resolveEvolution(state, actor, command.cardId) : state;
        return { state: next === state ? state : startPendingTriggers(queueEventResponses(state, next)), events: [] };
    }
    if (state.pendingChainTarget || command.type === 'chainTargets') {
        const link = state.chain?.at(-1);
        return {
            state: state.pendingChainTarget && link?.context.playerIndex === actor && command.type === 'chainTargets'
                ? resolveChainStep(state, command.context ? { ...command.context, card: link.context.card,
                    playerIndex: link.context.playerIndex, sequenceStep: link.context.sequenceStep } : command.targets) : state, events: []
        };
    }
    if (state.pendingActivation) {
        const pending = state.pendingActivation;
        const cardId = command.type === 'activate' ? command.context.card.instanceId
            : command.type === 'cancelEffect' && pending.awaitingConsent ? command.cardId : undefined;
        if (actor !== pending.playerIndex || cardId !== pending.cardId) return { state, events: [] };
        const unlocked = { ...state, pendingActivation: undefined };
        const next = reduceCommand(unlocked, actor, command);
        return { state: next === unlocked ? state : startPendingTriggers(queueEventResponses(unlocked, next)), events: [] };
    }
    const next = reduceCommand(state, actor, command);
    return { state: next === state ? state : startPendingTriggers(queueEventResponses(state, next)), events: [] };
}

/** A local adapter or server drives these steps; animation delay is entirely its choice. */
export function applySystemCommand(state: GameState, command: SystemCommand): Transition {
    return runWithDestructionChoices(state, { kind: 'system', command }, before => completeSystemCommand(before, command));
}

function completeSystemCommand(state: GameState, command: SystemCommand): Transition {
    if (command.type === 'landCoin') return {
        state: state.openingCoin?.stage === 'flipping'
            ? { ...state, openingCoin: { ...state.openingCoin, stage: 'choosing' } } : state, events: []
    };
    if (state.openingCoin) return { state, events: [] };
    if (state.winner || isAwaitingDecision(state, command.type === 'draw')) return { state, events: [] };
    if (command.type === 'launchEffects') {
        return { state: startPendingTriggers(queueEventResponses(state, stepLaunchEffects(state))), events: [] };
    }
    if (command.type === 'draw') {
        const next = queueEventResponses(state, stepDraw(state));
        if (next !== state && !next.winner && !isDrawingForTurn(next) && !launchComplete(next)) {
            next.pendingResponse ??= { timing: 'draw', reason: 'Finished drawing for turn' };
        }
        return { state: startPendingTriggers(next), events: [] };
    }
    if (!state.response?.ready || !state.deferredAction) return { state, events: [] };
    const action = state.deferredAction;
    if (command.type === 'prepareStrike' && (action.kind !== 'attack' || action.strike)) return { state, events: [] };
    let next: GameState = { ...state, response: undefined, deferredAction: undefined, pendingResponse: undefined };
    if (action.kind === 'phase' || action.kind === 'end') {
        if (state.currentPhase === Phase.END && (next.pendingTriggers?.length || isAwaitingDecision(next))) {
            return { state: startPendingTriggers(next), events: [] };
        }
        next = advancePhaseState(next, action.kind === 'end' ? Phase.END : undefined);
    } else if (action.kind === 'attack') {
        let pending = state;
        if (!action.battleStep) {
            pending = openResponse(next, { ...action, battleStep: true }, 'Before battle damage', 'battle_step');
            if (!pending.response?.ready) return { state: pending, events: [] };
        }
        const actor = state.activePlayerIndex;
        const attacker = state.players[actor].pawnZones.findIndex(z => z?.card.instanceId === action.attackerId);
        const target = action.targetId === 'direct'
            ? attacker >= 0 && canAttackDirectly(next, actor, next.players[actor].pawnZones[attacker]!.card) ? 'direct' : -1
            : state.players[1 - actor].pawnZones.findIndex(z => z?.card.instanceId === action.targetId);
        const legalTarget = target === 'direct' || target >= 0 && canTargetForAttack(next, actor, next.players[1 - actor].pawnZones[target]!);
        if (attacker >= 0 && canAttack(next, actor, attacker) && !legalTarget) next.attackReplay = { attackerId: action.attackerId };
        if (legalTarget && command.type === 'prepareStrike' && combatAttacker(next, attacker)) return {
            state: { ...pending, deferredAction: { ...action, battleStep: true, strike: true } }, events: []
        };
        if (attacker >= 0 && legalTarget) next = resolveCombat(next, attacker, target);
    }
    const events: GameEvent[] = [];
    const destroyed = new Set(next.destroyedCardIds?.slice(state.destroyedCardIds?.length ?? 0));
    if (action.kind === 'attack') state.players.forEach((p, playerIndex) => p.pawnZones.forEach((zone, index) => {
        if (zone && next.players[playerIndex].pawnZones[index]?.card.instanceId !== zone.card.instanceId
            && destroyed.has(zone.card.instanceId)) {
            events.push({ type: 'destroyed', playerIndex, index, card: zone.card });
        }
    }));
    if (action.kind === 'attack' && !next.winner && !next.attackReplay) {
        const damage = (next.damageEvents?.length ?? 0) > (state.damageEvents?.length ?? 0) ? next.damageEvents!.at(-1) : undefined;
        const attacker = state.players[state.activePlayerIndex].pawnZones.find(zone => zone?.card.instanceId === action.attackerId)?.card;
        next.pendingResponse = {
            timing: 'battle_step', reason: 'Battle finished',
            blocksConditions: action.blocksConditions,
            battleDamage: damage && attacker ? { amount: damage.amount, playerIndex: 1 - damage.playerIndex, attacker: { ...attacker } } : undefined
        };
    }
    return { state: startPendingTriggers(queueEventResponses(state, next)), events };
}
