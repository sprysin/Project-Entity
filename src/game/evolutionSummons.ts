import { Card, CardType, GameState, PawnSubtype, Position } from '../types';
import { destroyOrphanedAttachments } from './attachments';
import { sendToOwnerPile } from './cardOwnership';
import { fieldEntries } from './field';

const evolutionCandidates = (reserve: Card[], source: Card) => reserve.filter(card =>
    card.type === CardType.PAWN && card.pawnSubtype === PawnSubtype.FLINTLOCK && card.evolutionMaterial === source.name);

export function offerDirectAttackEvolution(state: GameState, playerIndex: number, source: Card) {
    if (source.evolutionTrigger === 'direct_attack' && evolutionCandidates(state.players[playerIndex].reserve, source).length) {
        state.pendingEvolution = { sourceId: source.instanceId, playerIndex };
    }
}

export function readyEvolution(state: GameState) {
    const offer = state.pendingEvolution;
    if (!offer || state.winner || state.response || state.pendingResponse || state.chain?.length || state.pendingReactions?.length
        || state.pendingActivation || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length) return;
    const player = state.players[offer.playerIndex];
    const source = player.pawnZones.find(zone => zone?.card.instanceId === offer.sourceId);
    if (!source || source.position === Position.HIDDEN) return;
    const cards = evolutionCandidates(player.reserve, source.card);
    if (cards.length) return { ...offer, cards };
}

export function resolveEvolution(state: GameState, actor: number, cardId: string | null): GameState {
    const decision = readyEvolution(state);
    if (!decision || decision.playerIndex !== actor) return state;
    const next = { ...state, pendingEvolution: undefined };
    if (cardId === null) return next;
    if (!decision.cards.some(card => card.instanceId === cardId)) return state;
    const summoned = structuredClone(next);
    const player = summoned.players[actor];
    const slot = player.pawnZones.findIndex(zone => zone?.card.instanceId === decision.sourceId);
    const material = player.pawnZones[slot];
    const index = player.reserve.findIndex(card => card.instanceId === cardId);
    if (!material || index < 0) return state;
    const [card] = player.reserve.splice(index, 1);
    sendToOwnerPile(summoned, material.card, 'discard');
    for (const { zone } of fieldEntries(summoned)) {
        if (!zone.attachedToInstanceIds?.includes(material.card.instanceId)) continue;
        zone.attachedToInstanceIds = zone.attachedToInstanceIds.map(id =>
            id === material.card.instanceId ? card.instanceId : id);
    }
    for (const bonus of material.attachmentStatBonuses ?? []) {
        card.atk = Math.max(0, card.atk + bonus.atk);
        card.def = Math.max(0, card.def + bonus.def);
    }
    player.pawnZones[slot] = {
        card, position: material.position, hasAttacked: material.hasAttacked,
        attacksRemaining: material.attacksRemaining, hasChangedPosition: material.hasChangedPosition,
        attachmentStatBonuses: material.attachmentStatBonuses,
        summonedTurn: summoned.turnNumber, isSetTurn: false, specialSummoned: true,
        summonOrigin: { type: 'evolution', materialId: material.card.instanceId },
    };
    summoned.log = [`${player.name} Flintlock summons "${card.name}".`, ...summoned.log].slice(0, 50);
    return destroyOrphanedAttachments(summoned);
}
