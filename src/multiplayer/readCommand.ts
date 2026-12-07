import { Position } from '../types';
import type { OnlineCommand } from './protocol';

export const record = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
export const shortId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200;
export const indices = (value: unknown, maximum: number): value is number[] => Array.isArray(value) && value.length <= maximum
    && value.every(index => Number.isSafeInteger(index) && index >= 0 && index < 200);
const slot = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 5;
const position = (value: unknown): value is Position => value === Position.ATTACK || value === Position.DEFENSE;

/** Only player decisions with bounded fields can cross the wire. */
export function readCommand(value: unknown): OnlineCommand | undefined {
    const command = record(value);
    if (!command) return;
    const { type, order, slot: destination, index, cardId, sourceId, hidden, tributes, set, materialIds, retry, attackerIndex, targetIndex } = command;
    switch (type) {
        case 'phase':
        case 'end':
        case 'pass': return { type };
        case 'chooseTurnOrder': return order === 'first' || order === 'second' ? { type, order } : undefined;
        case 'attackReplay': return typeof retry === 'boolean' ? { type, retry } : undefined;
        case 'attack': return slot(attackerIndex) && (slot(targetIndex) || targetIndex === 'direct') ? { type, attackerIndex, targetIndex } : undefined;
        case 'position': return slot(index) ? { type, index } : undefined;
        case 'cancelEffect': return shortId(cardId) ? { type, cardId } : undefined;
        case 'destructionSubstitute': return cardId === null ? { type, cardId: null } : shortId(cardId) ? { type, cardId } : undefined;
        case 'placeVoidReturn': return shortId(cardId) && slot(destination) ? { type, cardId, slot: destination } : undefined;
        case 'resolveHandLimit': {
            const { cardIds } = command;
            return Array.isArray(cardIds) && cardIds.length <= 200 && cardIds.every(shortId) ? { type, cardIds } : undefined;
        }
        case 'voidSelection': return shortId(cardId) && shortId(sourceId) ? { type, cardId, sourceId } : undefined;
        case 'declineHandSummon': return shortId(sourceId) ? { type, sourceId } : undefined;
        case 'confirmHandSummon': return shortId(cardId) && shortId(sourceId) && slot(destination) && position(command.position)
            ? { type, cardId, sourceId, slot: destination, position: command.position } : undefined;
        case 'summon': return shortId(cardId) && slot(destination) && typeof hidden === 'boolean'
            && (tributes === undefined || indices(tributes, 2) && tributes.every(slot))
            ? { type, cardId, slot: destination, hidden, tributes: tributes as number[] | undefined } : undefined;
        case 'play': return shortId(cardId) && slot(destination) && typeof set === 'boolean' ? { type, cardId, slot: destination, set } : undefined;
        case 'mergeSummon': return shortId(cardId) && slot(destination) && position(command.position)
            && Array.isArray(materialIds) && materialIds.length <= 5 && materialIds.every(shortId)
            ? { type, cardId, slot: destination, materialIds, position: command.position } : undefined;
    }
}
