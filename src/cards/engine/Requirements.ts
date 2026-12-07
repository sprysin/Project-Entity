import { fieldEntries, sourceZone, targetZone } from '../../game/field';
import { activationCost, ConditionStep, EffectStep } from './Builder';
import { Dynamic, resolveDynamic } from './Dynamic';
import { Card, PlacedCard, Position, TargetSelectScope } from '../../types';
import { getEffectTarget } from './Targets';
import { canTargetWithEffect } from '../../game/cardHelpers';

const rowMatchesFilter = (row: 'pawnZones' | 'actionZones', scope: 'active' | 'opponent' | 'both', filter: (zone: PlacedCard) => boolean): ConditionStep =>
    (state, context) => state.players.some((player, index) => {
        if (scope === 'active' && index !== context.playerIndex) return false;
        if (scope === 'opponent' && index !== (context.playerIndex + 1) % 2) return false;
        return player[row].some(zone => zone !== null && filter(zone));
    });

export const Require = {
    TargetInPawnColumn: (): EffectStep => (state, context) => {
        const field = fieldEntries(state);
        const source = field.find(({ zone, target }) => target.type === 'pawn' && zone.card.instanceId === context.card.instanceId);
        if (!source) return { halt: true };
        const ids = new Set(field.filter(({ target }) => target.type !== 'land' && target.index === source.target.index)
            .map(({ zone }) => zone.card.instanceId));
        return Require.Target('any', 'both', 'both', 0, card => ids.has(card.instanceId))(state, context);
    },

    /** Request distinct field targets through the same target selector. */
    Targets: (count: Dynamic<number>, type: 'pawn' | 'action' | 'any' = 'pawn', scope: TargetSelectScope = 'both', startIndex = 0, filter?: (card: Card) => boolean): EffectStep => (state, context) => {
        const total = resolveDynamic(count, state, context);
        if (!Number.isSafeInteger(total) || total < 0) return { halt: true };
        for (let index = startIndex; index < startIndex + total; index++) {
            const ids = (context.targets ?? []).slice(startIndex, index).flatMap(target => targetZone(state, target)?.card.instanceId ?? []);
            const result = Require.Target(type, 'faceup', scope, index, card => !ids.includes(card.instanceId) && (!filter || filter(card)))(state, context);
            if (result) return result;
        }
    },
    /** Prompts the player to select a target on the field. */
    Target: (
        type: 'pawn' | 'action' | 'any' = 'pawn',
        set: 'hidden' | 'faceup' | 'both' = 'both',
        scope: TargetSelectScope = 'both',
        targetIndex = 0,
        filter?: (card: Card) => boolean
    ): EffectStep => (draftState, context) => {
        const target = getEffectTarget(context, targetIndex);
        if (!target) return { requireTarget: type, requireTargetPosition: set, requireTargetScope: scope, requireTargetIndex: targetIndex, requireTargetFilter: filter };
        if (type !== 'any' && (target.type === 'land' ? 'action' : target.type) !== type) return { halt: true };
        const isOpponent = target.playerIndex !== context.playerIndex;
        if (scope === 'active' && isOpponent || scope === 'opponent' && !isOpponent) return { halt: true };
        const zone = targetZone(draftState, target);
        if (!zone || !canTargetWithEffect(zone.card) || filter && !filter(zone.card) || set === 'hidden' && zone.position !== Position.HIDDEN || set === 'faceup' && zone.position === Position.HIDDEN) return { halt: true };
    },

    /** Verifies the provided target matches a position state. */
    TargetMatchesPosition: (position: Position, invert = false): EffectStep => (draftState, context) => {
        const target = getEffectTarget(context);
        if (target) {
            const t = targetZone(draftState, target);
            if (!t) return { halt: true };

            const matches = t.position === position;
            if ((matches && invert) || (!matches && !invert)) {
                return { halt: true };
            }
        }
    },

    /** Generically checks if a numerical evaluation matches the required threshold, halting if it fails. */
    CompareValue: (valueFn: Dynamic<number>, operator: '>=' | '<=' | '==' | '>' | '<', compareTo: Dynamic<number>): EffectStep => {
        const condition = Condition.CompareValue(valueFn, operator, compareTo);
        return activationCost((state, context) => {
            if (!condition(state, context)) return { halt: true };
        });
    }
};

export const Condition = {
    OnceWhileOnField: (): ConditionStep => (state, context) => {
        const zone = sourceZone(state, context);
        return !!zone && !zone.hasUsedWhileOnField;
    },
    /** Generically checks if a numerical evaluation matches the required threshold. */
    CompareValue: (valueFn: Dynamic<number>, operator: '>=' | '<=' | '==' | '>' | '<', compareTo: Dynamic<number>): ConditionStep => (state, context) => {
        const val1 = resolveDynamic(valueFn, state, context);
        const val2 = resolveDynamic(compareTo, state, context);
        if (operator === '>=') return val1 >= val2;
        if (operator === '<=') return val1 <= val2;
        if (operator === '>') return val1 > val2;
        if (operator === '<') return val1 < val2;
        return val1 === val2;
    },

    /** Checks if a specific attribute exists on any valid Pawn on the provided player scope field. */
    PawnMatchesFilter: (scope: 'active' | 'opponent' | 'both', filter: (zone: PlacedCard) => boolean): ConditionStep =>
        rowMatchesFilter('pawnZones', scope, filter),

    /** Verifies a specific item exists in a specific player's discard. */
    DiscardMatchesFilter: (scope: 'active' | 'opponent', filter: (card: Card) => boolean): ConditionStep => (state, context) => {
        const pIdx = scope === 'active' ? context.playerIndex : (context.playerIndex + 1) % 2;
        return state.players[pIdx].discard.some(filter);
    },

    /** Checks if a specific Action/Condition is on the board. */
    ActionMatchesFilter: (scope: 'active' | 'opponent' | 'both', filter: (zone: PlacedCard) => boolean): ConditionStep =>
        rowMatchesFilter('actionZones', scope, filter),

    /** Checks if this specific card instance has activated its effect this turn. */
    SoftOncePerTurn: (effectId?: string, cooldownTurns = 0): ConditionStep => (state, context) => {
        const selfZone = sourceZone(state, context);
        if (!selfZone) return true;
        const used = effectId ? selfZone.effectUsedTurn?.[effectId] : undefined;
        return effectId ? used === undefined || state.turnNumber > used + cooldownTurns : !selfZone.hasActivatedEffect;
    },

    /** Checks if any card with this ID has activated its effect this turn globally. */
    HardOncePerTurn: (cardId: string): ConditionStep => (state, context) => {
        return !state.players[context.playerIndex].activatedHardOncePerTurns?.includes(cardId);
    }
};
