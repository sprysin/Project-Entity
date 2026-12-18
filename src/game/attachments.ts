import { fieldEntries, removeFieldIdentity } from './field';
import { Card, CardType, GameState, Position } from '../types';
import { recordDuelAction } from './duelReport';
import { cardRegistry } from '../cards/CardRegistry';
import { sendToOwnerPile } from './cardOwnership';
import { notifyFieldEvent } from './fieldEvents';
import { isGeneratedCard, refreshFieldProperties } from './cardHelpers';
import { destructionSubstitute } from './destructionChoices';

function substituteAttachedDestruction(state: GameState, card: Card, controllerIndex: number): boolean {
    for (const { zone, target } of fieldEntries(state)) {
        if (zone.position === Position.HIDDEN || zone.destructionSubstituteUsedTurn === state.turnNumber
            || !zone.attachedToInstanceIds?.includes(card.instanceId)
            || !cardRegistry.getEffect(zone.card.id)?.attachedDestructionSubstitute) continue;
        const playerIndex = target.playerIndex;
        const candidates = state.players[playerIndex].pawnZones.flatMap(pawn =>
            pawn && pawn.card.instanceId !== card.instanceId && !pawn.voidOnLeave && !isGeneratedCard(pawn.card) ? [pawn.card] : []);
        const substitute = destructionSubstitute({ source: zone.card, protectedCard: card, controllerIndex, playerIndex, candidates });
        if (!substitute) continue;
        zone.destructionSubstituteUsedTurn = state.turnNumber;
        sendToOwnerPile(state, substitute, 'discard');
        removeFieldIdentity(state, substitute.instanceId);
        destroyOrphanedAttachments(state);
        return true;
    }
    return false;
}

/** Destroy a field identity and notify its face-up attachments before orphan cleanup. */
export function destroyFieldCard(state: GameState, instanceId: string, cause: 'battle' | 'effect' | 'cost' | 'rule' = 'effect', destroyingPlayerIndex = state.activePlayerIndex): boolean {
    for (const { zone, target } of fieldEntries(state)) {
        if (zone.card.instanceId !== instanceId) continue;
        const protection = cardRegistry.getEffect(zone.card.id)?.destructionProtection;
        const used = zone.destructionPreventionsUsed ?? 0;
        if (zone.position !== Position.HIDDEN && protection?.causes.some(value => value === cause)
            && (protection.uses === undefined || used < protection.uses)) {
            if (protection.uses !== undefined) zone.destructionPreventionsUsed = used + 1;
            return false;
        }
        const card = zone.card;
        const controllerIndex = target.type === 'land'
            ? state.players.findIndex(player => player.id === card.ownerId) : target.playerIndex;
        if (card.type === CardType.PAWN && (cause === 'battle' || cause === 'effect')
            && substituteAttachedDestruction(state, card, controllerIndex)) return false;
        if ((cause === 'battle' || cause === 'effect') && controllerIndex >= 0 && controllerIndex !== destroyingPlayerIndex) {
            recordDuelAction(state, destroyingPlayerIndex, card.type !== CardType.PAWN
                ? 'actionDestructions' : cause === 'battle' ? 'battleDestructions' : 'effectDestructions');
        }
        state.fieldDestructionEvents = [...(state.fieldDestructionEvents ?? []), { card: { ...card }, controllerIndex }];
        state.destroyedCardIds = [...(state.destroyedCardIds ?? []), instanceId];
        const destination = card.type === CardType.PAWN && fieldEntries(state).some(({ zone: source }) =>
            source.position !== Position.HIDDEN && cardRegistry.getEffect(source.card.id)?.destroyedPawnDestination === 'hand')
            ? 'hand' : 'discard';
        sendToOwnerPile(state, card, destination);
        removeFieldIdentity(state, instanceId);
        const players = state.players;
        const observed = notifyFieldEvent(state, 'onFieldCardDestroyed', {
            destroyedCard: { ...card }, controllerIndex: target.playerIndex, destroyingPlayerIndex, position: zone.position, cause
        });
        players.forEach((player, index) => Object.assign(player, observed.players[index]));
        Object.assign(state, observed, { players });
        if (cardRegistry.getEffect(card.id)?.onDestroyed) {
            const playerIndex = state.players.findIndex(candidate => candidate.id === card.ownerId);
            const owner = state.players[playerIndex];
            const piles = destination === 'hand' && owner ? [...owner.hand, ...owner.reserve] : owner?.discard;
            const destinationCard = piles?.find(value => value.instanceId === card.instanceId);
            if (destinationCard) state.pendingReactions = [...(state.pendingReactions ?? []), {
                card: destination === 'hand' ? destinationCard : card, playerIndex, trigger: 'destroyed'
            }];
        }
        const observers = state.players.flatMap((controller, playerIndex) => controller.actionZones.flatMap(attachment =>
            attachment && attachment.position !== Position.HIDDEN && attachment.attachedToInstanceIds?.includes(instanceId)
                ? [{ attachment, playerIndex, attachedInstanceIds: [...attachment.attachedToInstanceIds] }] : []));
        for (const { attachment, playerIndex, attachedInstanceIds } of observers) {
            if (!state.players[playerIndex].actionZones.some(zone => zone?.card.instanceId === attachment.card.instanceId)) continue;
            cardRegistry.getEffect(attachment.card.id)?.onAttachedDestroyed?.(state, {
                card: attachment.card, playerIndex, destroyedCard: card, attachedInstanceIds
            });
        }
        destroyOrphanedAttachments(state);
        return true;
    }
    return false;
}

/** Use the announcement snapshot so later attachments cannot catch an earlier activation. */
export function notifyAttachedActivation(before: GameState, after: GameState, activatedCard: Card): GameState {
    let next = after;
    before.players.forEach((player, playerIndex) => player.actionZones.forEach(zone => {
        if (!zone || zone.position === Position.HIDDEN || !zone.attachedToInstanceIds?.includes(activatedCard.instanceId)) return;
        const result = cardRegistry.getEffect(zone.card.id)?.onAttachedActivation?.(next, { card: zone.card, playerIndex, activatedCard });
        if (result && !result.halted) next = result.newState;
    }));
    return next;
}

/** Clean up broken attachments and their dependent field cards. */
export function destroyOrphanedAttachments(state: GameState): GameState {
    const field = () => new Map(fieldEntries(state).map(({ zone }) => [zone.card.instanceId, zone] as const));

    let destroyed = true;
    while (destroyed) {
        destroyed = false;
        const fieldCards = field();
        for (const player of state.players) {
            player.actionZones.forEach(zone => {
                if (!zone?.attachedToInstanceIds?.length) return;
                if (zone.attachedToInstanceIds.every(id => {
                    const target = fieldCards.get(id);
                    return target && (target.position !== Position.HIDDEN || zone.card.survivesTargetFlip);
                })) return;
                destroyFieldCard(state, zone.card.instanceId, 'rule');
                destroyed = true;
            });
        }
        const remaining = field();
        for (const zone of remaining.values()) {
            if (zone.destroyWhenAttachmentsLeave?.some(id => !remaining.has(id))) {
                destroyed = destroyFieldCard(state, zone.card.instanceId, 'rule') || destroyed;
            }
        }
    }

    const activeAttachments = new Set(state.players.flatMap(player => player.actionZones.flatMap(zone =>
        zone?.attachedToInstanceIds?.length ? [zone.card.instanceId] : [])));
    for (const player of state.players) for (const zone of [...player.pawnZones, ...player.actionZones]) {
        if (!zone?.attachmentStatBonuses) continue;
        for (const bonus of zone.attachmentStatBonuses.filter(b => !activeAttachments.has(b.sourceInstanceId))) {
            zone.card.atk = Math.max(0, zone.card.atk - bonus.atk);
            zone.card.def = Math.max(0, zone.card.def - bonus.def);
        }
        zone.attachmentStatBonuses = zone.attachmentStatBonuses.filter(b => activeAttachments.has(b.sourceInstanceId));
    }

    refreshFieldProperties(state);
    return state;
}
