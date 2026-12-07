import { fieldEntries, targetZone } from './field';
import { fieldStats } from './cardHelpers';
import { isToken } from './cardHelpers';
import { Card, CardContext, EffectTrigger, GameState, PlacedCard, Position } from '../types';

type LocatedCard = { playerIndex: number; zone: 'pawn' | 'action' | 'land'; placed: PlacedCard };

const quote = (value: string) => `"${value}"`;

function fieldCards(state: GameState): Map<string, LocatedCard> {
    const cards = new Map<string, LocatedCard>();
    fieldEntries(state).forEach(({ zone, target }) => cards.set(zone.card.instanceId, { playerIndex: target.playerIndex, zone: target.type, placed: zone }));
    return cards;
}

function selectedCard(state: GameState, context: CardContext): Card | undefined {
    const player = state.players[context.playerIndex];
    if (context.handIndex !== undefined) return player.hand[context.handIndex];
    if (context.discardIndex !== undefined) return player.discard[context.discardIndex];
    if (context.deckIndex !== undefined) return player.deck[context.deckIndex];
    if (context.reserveIndex !== undefined) return player.reserve[context.reserveIndex];
}

/** Builds one successful effect log entry from state changes instead of card-authored prose. */
export function formatEffectLog(
    before: GameState,
    after: GameState,
    card: Card,
    context: CardContext,
    trigger: EffectTrigger,
    tributes: Card[] = []
): string {
    const details: string[] = [];
    const beforeField = fieldCards(before);
    const afterField = fieldCards(after);
    const publicIds = new Set<string>();
    if (before.online) {
        for (const field of [beforeField, afterField]) for (const { placed } of field.values()) {
            if (placed.position !== Position.HIDDEN) publicIds.add(placed.card.instanceId);
        }
        for (const player of [...before.players, ...after.players]) {
            for (const card of [...player.discard, ...player.void]) publicIds.add(card.instanceId);
        }
    }
    const visible = (card: Card) => !before.online || publicIds.has(card.instanceId);
    const name = (card: Card) => visible(card) ? quote(card.name) : 'a face-down card';
    const names = (cards: Card[]) => cards.map(name).join(', ');
    const destroyed = new Set((after.destroyedCardIds ?? []).slice(before.destroyedCardIds?.length ?? 0));
    const selectedTargets = context.targets ?? (context.target ? [context.target] : []);
    const targets = selectedTargets.flatMap(target => {
        const zone = targetZone(before, target);
        return zone ? [zone.card] : [];
    });

    if (targets.length) details.push(`targets ${names(targets)}`);
    if (tributes.length) details.push(`tributes ${names(tributes)}`);

    for (const insertion of (after.bombInsertions ?? []).slice(before.bombInsertions?.length ?? 0)) {
        const names = new Map<string, number>();
        for (const bomb of insertion.cards) names.set(bomb.name, (names.get(bomb.name) ?? 0) + 1);
        for (const [name, count] of names) {
            details.push(`shuffles ${count} ${quote(name)} ${count === 1 ? 'Bomb' : 'Bombs'} into ${quote(after.players[insertion.playerIndex].name)}'s deck`);
        }
    }

    const selected = selectedCard(before, context);
    if (selected && context.handIndex !== undefined && after.players.some(player => player.discard.some(card => card.instanceId === selected.instanceId))) {
        details.push(`discards ${name(selected)}`);
    }
    if (selected && context.deckIndex !== undefined && after.players[context.playerIndex].hand.some(c => c.instanceId === selected.instanceId)) {
        details.push(`adds ${visible(selected) ? name(selected) : 'a card'} to hand`);
    }

    before.players.forEach((player, playerIndex) => {
        const handIds = new Set(after.players[playerIndex].hand.map(c => c.instanceId));
        const drawn = player.deck.filter(c => c.instanceId !== selected?.instanceId || context.deckIndex === undefined)
            .filter(c => handIds.has(c.instanceId)).length;
        if (drawn) details.push(`${quote(player.name)} draws ${drawn} ${drawn === 1 ? 'card' : 'cards'}`);
    });

    const previousPeeks = new Set((before.peekEvents ?? []).map(event => event.id));
    (after.peekEvents ?? []).filter(event => !before.online && !previousPeeks.has(event.id)).forEach(event => {
        details.push(`reveals ${quote(event.card.name)} from ${quote(before.players[event.ownerPlayerIndex].name)}'s hand`);
    });

    before.players.forEach((player, playerIndex) => {
        const delta = after.players[playerIndex].lp - player.lp;
        if (delta) details.push(`${quote(player.name)} ${delta > 0 ? '+' : ''}${delta} LP`);
    });

    for (const [instanceId, located] of beforeField) {
        const changed = afterField.get(instanceId);
        if (!changed) {
            const wasBanished = after.players.some(player => player.void.some(c => c.instanceId === instanceId));
            if (destroyed.has(instanceId)) details.push(`destroys ${name(located.placed.card)}`);
            else if (isToken(located.placed.card)) details.push(`removes ${name(located.placed.card)} from the game`);
            else if (wasBanished) details.push(`sends ${name(located.placed.card)} to the Void`);
            else if (!tributes.some(tribute => tribute.instanceId === instanceId) && after.players.some(player => player.discard.some(c => c.instanceId === instanceId))) details.push(`sends ${name(located.placed.card)} to the Discard`);
            continue;
        }
        if (!visible(changed.placed.card)) continue;
        const atkDelta = fieldStats(after, changed.placed).atk - fieldStats(before, located.placed).atk;
        for (const name of new Set([...Object.keys(located.placed.counters ?? {}), ...Object.keys(changed.placed.counters ?? {})])) {
            const delta = (changed.placed.counters?.[name] ?? 0) - (located.placed.counters?.[name] ?? 0);
            if (delta) details.push(`${quote(changed.placed.card.name)} ${delta > 0 ? '+' : ''}${delta} ${name}`);
        }
        const defDelta = changed.placed.card.def - located.placed.card.def;
        if (atkDelta) details.push(`${quote(changed.placed.card.name)} ${atkDelta > 0 ? '+' : ''}${atkDelta} ATK`);
        if (defDelta) details.push(`${quote(changed.placed.card.name)} ${defDelta > 0 ? '+' : ''}${defDelta} DEF`);
        if (changed.placed.card.attribute !== located.placed.card.attribute && changed.placed.position !== Position.HIDDEN) {
            details.push(`${quote(changed.placed.card.name)} becomes ${changed.placed.card.attribute}`);
        }
        if (changed.placed.position !== located.placed.position) details.push(
            changed.zone === 'action' && changed.placed.position === Position.FACE_UP
                ? `${quote(changed.placed.card.name)} turns face-up`
                : `${quote(changed.placed.card.name)} to ${changed.placed.position}`
        );
    }

    for (const [instanceId, located] of afterField) {
        if (beforeField.has(instanceId) || instanceId === card.instanceId) continue;
        if (located.zone === 'land') { details.push(`${quote(located.placed.card.name)} becomes the active Land`); continue; }
        details.push(`${before.players[located.playerIndex].reserve.some(value => value.instanceId === instanceId) && visible(located.placed.card) ? `${located.placed.card.pawnSubtype} summons` : 'special summons'} ${name(located.placed.card)}`);
    }

    if (selected && context.discardIndex !== undefined && after.players[context.playerIndex].hand.some(c => c.instanceId === selected.instanceId)) {
        details.push(`returns ${name(selected)} to hand`);
    }

    const verb = card.type === 'PAWN' || trigger === 'summon' || trigger === 'phase' ? 'effect activated' : 'activated';
    return `${name(card)} ${verb}${details.length ? `, ${details.join('; ')}` : ''}.`;
}

/** Builds the field-entry log independently from any on-summon effect. */
export function formatSummonLog(card: Card): string {
    return `${quote(card.name)} ${card.level >= 5 ? 'tribute summoned' : 'summoned'}.`;
}
