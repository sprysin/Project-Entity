import type { SavedDeck } from '../../decks';

const files = import.meta.glob<SavedDeck>('./*.json', { eager: true, import: 'default' });

export const npcDecks: ReadonlyMap<string, SavedDeck> = new Map(
    Object.values(files).map(deck => [deck.id, deck]),
);
