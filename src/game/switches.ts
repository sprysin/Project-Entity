import { cardRegistry } from '../cards/CardRegistry';
import { GameState, Position } from '../types';

/** Collect reveals and face-up battle position changes from committed board updates. */
export function queuePositionReactions(before: GameState, after: GameState): GameState {
    if (before === after) return after;
    const pending = [...(after.pendingReactions ?? [])];
    const previous = before.players.flatMap(player => player.pawnZones);
    after.players.forEach((player, playerIndex) => player.pawnZones.forEach(zone => {
        if (!zone || zone.position === Position.HIDDEN) return;
        const prior = previous.find(old => old?.card.instanceId === zone.card.instanceId);
        if (!prior || prior.position === zone.position) return;
        const effect = cardRegistry.getEffect(zone.card.id);
        const trigger = prior.position === Position.HIDDEN ? 'switch' : 'position_changed';
        if (!(trigger === 'switch' ? effect?.onSwitch : effect?.onPositionChanged)) return;
        if (trigger === 'switch' && pending.some(entry => entry.trigger === trigger && entry.card.instanceId === zone.card.instanceId)) return;
        pending.push({ card: zone.card, playerIndex, trigger });
    }));
    return pending.length === (after.pendingReactions?.length ?? 0) ? after : { ...after, pendingReactions: pending };
}
