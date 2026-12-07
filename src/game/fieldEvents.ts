import { fieldEntries } from './field';
import { CardContext, EffectResult, GameState, IEffect, Position } from '../types';
import { cardRegistry } from '../cards/CardRegistry';
import { formatEffectLog } from './effectLog';

/** Observe an event once using the face-up sources present when it happened. */
export function notifyFieldEvent<K extends 'onEffectActivated' | 'onEffectDamage' | 'onCardSentToHand' | 'onFieldCardDestroyed'>(
    state: GameState, event: K, details: Omit<Parameters<NonNullable<IEffect[K]>>[1], 'card' | 'playerIndex'>
): GameState {
    let next = state;
    const observers = fieldEntries(state).flatMap(({ zone, target }) =>
        zone.position !== Position.HIDDEN ? [{ card: zone.card, playerIndex: target.playerIndex }] : []);
    for (const context of observers) {
        const handler = cardRegistry.getEffect(context.card.id)?.[event] as
            ((state: GameState, context: Parameters<NonNullable<IEffect[K]>>[1]) => EffectResult) | undefined;
        if (!handler) continue;
        const result = handler(next, { ...context, ...details } as Parameters<typeof handler>[1]);
        if (!result.halted) {
            const log = formatEffectLog(next, result.newState, context.card, context, 'activate');
            next = { ...result.newState, log: [log, ...result.newState.log].slice(0, 50) };
        }
    }
    return next;
}

export function dealEffectDamage(state: GameState, context: CardContext, recipient: number, amount: number): void {
    if (amount <= 0) return;

    if (recipient !== context.playerIndex) {
        state.damageEvents = [...(state.damageEvents ?? []), {
            card: { ...context.card }, playerIndex: context.playerIndex,
            amount, kind: 'effect'
        }];
    }
    state.effectDamageTaken = [...(state.effectDamageTaken ?? [])];
    state.effectDamageTaken[recipient] = (state.effectDamageTaken[recipient] ?? 0) + amount;
    state.players[recipient].lp -= amount;
    for (const { zone, target } of fieldEntries(state)) {
        if (target.playerIndex === recipient || zone.position === Position.HIDDEN
            || !cardRegistry.getEffect(zone.card.id)?.onOpponentEffectDamage
            || state.pendingReactions?.some(entry => entry.trigger === 'effect_damage' && entry.card.instanceId === zone.card.instanceId)
            || state.chain?.some(link => link.trigger === 'effect_damage' && link.context.card.instanceId === zone.card.instanceId)) continue;
        state.pendingReactions = [...(state.pendingReactions ?? []), { card: zone.card, playerIndex: target.playerIndex, trigger: 'effect_damage' }];
    }
    const players = state.players;
    const observed = notifyFieldEvent(state, 'onEffectDamage', {
        damageCard: context.card, damageEffectId: context.effectId,
        damagedPlayerIndex: recipient, amount
    });
    players.forEach((player, index) => Object.assign(player, observed.players[index]));
    Object.assign(state, observed, { players });
}
