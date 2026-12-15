import { isDeckPlayable, type CardPool, type SavedDeck } from '../../decks';
import { draftPool } from '../draftDuel';
import type { Run } from './index';
import { revealFloor } from './movement';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { CARD_RARITY_TIERS } from '../../types';

// Dice items use the Trader's die tones; services follow them on the shelf.
export const TRADER_ITEMS = {
    controlled: { label: 'Controlled roll', price: 80, tone: 'var(--ui-gold)' },
    reroll: { label: 'Reroll', price: 40, tone: 'var(--ui-silver)' },
    boost: { label: 'Movement +1', price: 30, tone: 'var(--ui-text)' },
    double: { label: 'Double dice', price: 60, tone: '#d0694f' },
    micro: { label: 'Micro dice', price: 40, tone: '#6fa3c9' },
    map: { label: 'Floor map', price: 60, tone: '' },
    extraction: { label: 'Card extraction', price: 250, tone: '' },
} as const;
export type TraderItem = keyof typeof TRADER_ITEMS;
export const DICE_ITEMS = ['controlled', 'reroll', 'boost', 'double', 'micro'] as const;
export const cardPrice = (card: CardDefinition) => 60 + 40 * CARD_RARITY_TIERS[card.rarity];

export function runPool({ startDeck, found }: Run) {
    return draftPool({ cards: startDeck.cards, reserve: startDeck.reserve ?? [] }, [found.map(id => ({ id }))]);
}

/** An extracted card leaves the run's pool, so drop any copies the deck can no longer use. */
function fitDeck(deck: SavedDeck, pool: CardPool): SavedDeck {
    const fit = (entries: SavedDeck['cards'] = []) => entries
        .map(entry => ({ ...entry, quantity: Math.min(entry.quantity, pool[entry.cardId] ?? 0) })).filter(entry => entry.quantity);
    return { ...deck, cards: fit(deck.cards), reserve: fit(deck.reserve) };
}

/** Only Glint earned on this run can be spent. */
export function buyCard(run: Run, index: number): Run {
    const card = cardRegistry.getCard(run.stock[index])!;
    const price = cardPrice(card);
    const key = `card-${index}`;
    if (run.sold.has(key) || run.glint < price) return run;
    return { ...run, glint: run.glint - price, found: [...run.found, card.id], sold: new Set(run.sold).add(key) };
}

export function buyItem(run: Run, item: TraderItem): Run {
    const { price } = TRADER_ITEMS[item];
    if (run.sold.has(item) || run.glint < price) return run;
    if (item === 'extraction') return { ...run, popup: 'extract' };
    return {
        ...run, glint: run.glint - price, sold: new Set(run.sold).add(item),
        move: item === 'map' ? revealFloor(run.floor, run.move) : run.move,
        items: item === 'map' ? run.items : { ...run.items, [item]: run.items[item] + 1 },
    };
}

export function extractionPreview(run: Run, id: string) {
    const index = run.found.indexOf(id);
    if (run.extracted || index < 0) return;
    const found = run.found.filter((_, i) => i !== index);
    const deck = fitDeck(run.deck, runPool({ ...run, found }));
    if (isDeckPlayable(deck)) return { found, deck };
}

/** The card leaves the run now and is collected even if the expedition fails. */
export function extract(run: Run, id: string): Run {
    const { price } = TRADER_ITEMS.extraction;
    const preview = extractionPreview(run, id);
    if (!preview || run.glint < price) return run;
    return {
        ...run, ...preview, extracted: true, popup: 'T', glint: run.glint - price,
        extractedCards: [...run.extractedCards, id], sold: new Set(run.sold).add('extraction'),
    };
}
