import { canAttack, canPlayCard, type GameEvent } from '../game/engine';
import { effectChoices, fieldActivations, handActivations } from '../game/chains';
import { decisionPlayer } from '../game/decisions';
import { canAttackDirectly, canTargetForAttack, displayPawnStats } from '../game/cardHelpers';
import { battleReveal } from '../game/combat';
import { CardType, Position, type Card, type GameState, type PlacedCard, type Player } from '../types';
import type { DuelView, EffectChoiceView, Seat } from './protocol';

export function winnerSeat(state: GameState): Seat | null {
    if (!state.winner || state.isDraw) return null;
    return state.winner === state.players[0].name ? 0 : 1;
}

function cardBack(player: Player, location: string, index: number, type = CardType.PAWN): Card {
    return {
        instanceId: `back:${player.id}:${location}:${index}`,
        id: 'hidden', name: 'Face-down card', ownerId: player.id, type,
        rarity: 'Common', level: 0, atk: 0, def: 0, effectText: '',
    };
}

/** Allowlist the board frame and share only logs generated for online play. */
export function duelView(
    state: GameState, names: [string, string], viewer: Seat, waiting: boolean, choice?: EffectChoiceView, events: GameEvent[] = [], previous?: GameState,
    choicePlayerIndex?: number,
): DuelView {
    const exposed = new Set<string>();
    const fieldAliases = new Map<string, string>();
    const defender = battleReveal(state);
    const projectPlayer = (player: Player, index: number): Player => {
        const mine = index === viewer;
        const zone = (placement: PlacedCard | null, slot: number, type: CardType): PlacedCard | null => {
            if (!placement) return null;
            if (placement === defender) placement = { ...placement, position: Position.DEFENSE };
            if (mine || placement.position !== Position.HIDDEN) {
                if (placement.position !== Position.HIDDEN) exposed.add(placement.card.instanceId);
                return { ...placement, attachmentStatBonuses: undefined };
            }
            const back = cardBack(player, type, slot, type);
            fieldAliases.set(placement.card.instanceId, back.instanceId);
            return { card: back, position: Position.HIDDEN, hasAttacked: false, hasChangedPosition: false, summonedTurn: 0, isSetTurn: false };
        };
        [...player.discard, ...player.void].forEach(card => exposed.add(card.instanceId));
        return {
            id: player.id, name: names[index], lp: player.lp,
            deckName: mine ? player.deckName : undefined,
            initialDeck: mine ? [...player.initialDeck].sort((a, b) => a.id.localeCompare(b.id)).map((card, index) => ({
                ...card, instanceId: `deck-list:${index}`,
            })) : [],
            deck: player.deck.map((_, slot) => cardBack(player, 'deck', slot)),
            hand: mine ? player.hand : player.hand.map((_, slot) => cardBack(player, 'hand', slot)),
            reserve: mine ? player.reserve : player.reserve.map((_, slot) => cardBack(player, 'reserve', slot)),
            discard: player.discard, void: player.void,
            pawnZones: player.pawnZones.map((placement, slot) => zone(placement, slot, CardType.PAWN)),
            actionZones: player.actionZones.map((placement, slot) => zone(placement, slot, CardType.ACTION)),
            normalSummonUsed: mine && player.normalSummonUsed, hiddenSummonUsed: mine && player.hiddenSummonUsed,
            activatedHardOncePerTurns: mine ? player.activatedHardOncePerTurns : [],
        };
    };
    const players = [projectPlayer(state.players[0], 0), projectPlayer(state.players[1], 1)] as [Player, Player];
    state.landStack?.forEach(zone => exposed.add(zone.card.instanceId));
    state.chain?.forEach(link => exposed.add(link.context.card.instanceId));
    state.drawnBombs?.forEach(event => exposed.add(event.card.instanceId));
    for (const player of players) for (const zone of [...player.pawnZones, ...player.actionZones]) {
        if (zone?.attachedToInstanceIds) zone.attachedToInstanceIds = zone.attachedToInstanceIds.flatMap(id => fieldAliases.get(id) ?? (exposed.has(id) ? [id] : []));
    }
    // Match moves and flips on the server, then send only rendered zone keys and projected destination IDs.
    const motionSources: Record<string, string> = {};
    if (previous && previous !== state && previous.duelId === state.duelId) {
        const locations = (board: GameState | { players: Player[]; landStack?: GameState['landStack'] }) => {
            const cards = new Map<string, string>();
            board.players.forEach((player, index) => {
                player.hand.forEach((card, slot) => cards.set(`${index}-hand-${slot}`, card.instanceId));
                for (const pile of ['reserve', 'deck', 'discard', 'void'] as const) {
                    player[pile].forEach((card, slot) => cards.set(`${pile}-${index}:${slot}`, card.instanceId));
                }
                player.pawnZones.forEach((zone, slot) => { if (zone) cards.set(`${index}-pawn-${slot}`, zone.card.instanceId); });
                player.actionZones.forEach((zone, slot) => { if (zone) cards.set(`${index}-action-${slot}`, zone.card.instanceId); });
            });
            board.landStack?.forEach((zone, slot) => cards.set(`land:${slot}`, zone.card.instanceId));
            return cards;
        };
        const before = new Map([...locations(previous)].map(([key, id]) => [id, key]));
        const hiddenFieldIds = new Set(previous.players[1 - viewer].pawnZones.concat(previous.players[1 - viewer].actionZones)
            .flatMap(zone => zone?.position === Position.HIDDEN ? [zone.card.instanceId] : []));
        const visible = locations({ players, landStack: state.landStack });
        const zoneKey = (key: string) => key.split(':')[0];
        const group = (key: string) => zoneKey(key).replace(/-hand-\d+$/, '-hand');
        const deckArrivals: [string[], string[]] = [[], []];
        for (const [destination, id] of locations(state)) {
            const source = before.get(id);
            const projectedId = visible.get(destination);
            const aliasChanged = hiddenFieldIds.has(id) !== fieldAliases.has(id);
            if (!source || !projectedId || group(source) === group(destination) && !aliasChanged) continue;
            if (destination.startsWith('deck-')) deckArrivals[Number(destination[5])].push(zoneKey(source));
            else motionSources[projectedId] = zoneKey(source);
        }
        // Cards fly to a shared pile. Its placeholders need no link to the shuffled slots.
        deckArrivals.forEach((sources, index) => sources.sort().forEach((source, slot) => {
            motionSources[players[index].deck[slot].instanceId] = source;
        }));
    }
    const winner = winnerSeat(state);
    const mine = state.players[viewer];
    const reaction = state.pendingReactions?.[0];
    const attackTargets = mine.pawnZones.map((_, index) => canAttack(state, viewer, index)
        ? state.players[1 - viewer].pawnZones.flatMap((zone, target) => zone && canTargetForAttack(state, viewer, zone) ? [target] : []) : []);
    const response = state.response ? {
        priority: state.response.priority, passes: state.response.passes, ready: state.response.ready, timing: state.response.timing,
        battleDamage: state.response.battleDamage,
        reason: state.response.timing === 'destruction' ? 'Cards destroyed' : state.deferredAction?.kind === 'phase' ? `Leave ${state.currentPhase}` : 'Response window',
    } : undefined;
    const peekEvents = state.peekEvents?.filter(event => event.kind === 'deck' || event.viewerPlayerIndex === viewer).map(event => {
        if (event.kind === 'deck') return { ...event, card: event.viewerPlayerIndex === viewer
            ? { ...event.card, instanceId: 'revealed-deck-card' } : cardBack(players[event.ownerPlayerIndex], 'deck-peek', 0) };
        const owner = players[event.ownerPlayerIndex];
        const originalIndex = state.players[event.ownerPlayerIndex].hand.findIndex(card => card.instanceId === event.card.instanceId);
        const instanceId = owner.hand[originalIndex]?.instanceId ?? 'revealed-card';
        return { ...event, card: { ...event.card, instanceId } };
    });
    const game: GameState = {
        players, duelId: state.duelId, activePlayerIndex: state.activePlayerIndex, currentPhase: state.currentPhase, turnNumber: state.turnNumber,
        winner: winner === null ? state.winner : names[winner], isDraw: state.isDraw, resultReason: state.resultReason,
        openingCoin: state.openingCoin, drawProgress: state.drawProgress, pendingEffects: [], landStack: state.landStack,
        response, resolvingChain: state.resolvingChain, targetEvents: state.targetEvents,
        chain: state.chain?.map(link => ({ trigger: link.trigger, context: { card: link.context.card, playerIndex: link.context.playerIndex } })),
        deferredAction: state.deferredAction?.kind === 'attack'
            ? { ...state.deferredAction, targetId: fieldAliases.get(state.deferredAction.targetId) ?? state.deferredAction.targetId } : state.deferredAction,
        attackReplay: state.activePlayerIndex === viewer ? state.attackReplay : undefined,
        drawnBombs: state.drawnBombs, peekEvents, deckShuffleAnimations: state.deckShuffleAnimations,
        bombInsertions: state.bombInsertions?.map(({ sourceId, playerIndex, cards }, eventIndex) => ({
            sourceId: exposed.has(sourceId) ? sourceId : fieldAliases.get(sourceId) ?? '', playerIndex,
            cards: cards.map((card, cardIndex) => ({ ...card, instanceId: `bomb-insertion:${eventIndex}:${cardIndex}` })),
        })),
        pendingDestructionSubstitute: state.pendingDestructionSubstitute?.playerIndex === viewer ? state.pendingDestructionSubstitute : undefined,
        pendingVoidReturns: state.pendingVoidReturns?.[0]?.playerIndex === viewer ? state.pendingVoidReturns.slice(0, 1) : undefined,
        pendingHandLimit: state.activePlayerIndex === viewer && state.pendingHandLimit,
        pendingVoidSelections: state.pendingVoidSelections?.[0]?.playerIndex === viewer ? state.pendingVoidSelections.slice(0, 1) : undefined,
        pendingHandSummons: state.pendingHandSummons?.[0]?.playerIndex === viewer ? state.pendingHandSummons.slice(0, 1) : undefined,
        pendingReactions: reaction?.playerIndex === viewer && effectChoices(state, reaction.card, reaction.trigger, 1).length
            ? [{ card: reaction.card, playerIndex: viewer, trigger: reaction.trigger }] : undefined,
        damageEvents: state.damageEvents?.map(({ card, playerIndex, amount, kind }, index) => ({
            card: exposed.has(card.instanceId) ? card : cardBack(state.players[1 - playerIndex], 'damage', index), playerIndex, amount, kind,
        })),
        duelStats: state.winner ? state.duelStats : undefined,
        lpGainEvents: state.winner ? state.lpGainEvents : undefined,
        effectDamageTaken: state.winner ? state.effectDamageTaken : undefined,
        log: state.online ? state.log.map(entry => entry.replace(/\bplayer([12])\b/g, (_, seat) => names[Number(seat) - 1]))
            : [`Turn ${state.turnNumber}`, state.currentPhase],
    };
    return {
        game, winnerSeat: winner, priorityPlayerIndex: choicePlayerIndex ?? decisionPlayer(state), waiting, choice, motionSources,
        field: fieldActivations(state, viewer), responses: state.response?.priority === viewer && !state.response.ready
            ? fieldActivations(state, viewer, true) : [],
        hand: handActivations(state, viewer).map(entry => entry.card),
        plays: mine.hand.filter(card => state.activePlayerIndex === viewer && canPlayCard(state, card)).map(card => card.instanceId),
        directAttacks: mine.pawnZones.flatMap((zone, index) => zone && canAttack(state, viewer, index) && canAttackDirectly(state, viewer, zone.card) ? [index] : []),
        attackTargets,
        pawnStats: state.players.map((player, index) => player.pawnZones.map(zone => zone === defender && zone
            ? displayPawnStats(state, { ...zone, position: Position.DEFENSE })
            : zone && (zone.position !== Position.HIDDEN || index === viewer) ? displayPawnStats(state, zone) : null)),
        events: events.flatMap(event => exposed.has(event.card.instanceId) ? [event] : []),
    };
}
