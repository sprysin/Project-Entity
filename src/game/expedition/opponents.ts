import { npcDecks } from '../../data/NPC decks';
import type { SavedDeck } from '../../decks';

export type Expedition = {
    id: string;
    name: string;
    floors: number;
    opponents: Readonly<Record<string, { name?: string; level: number }>>;
};

export const EXPEDITIONS: readonly Expedition[] = [
    {
        id: 'black-market', name: 'Underground Black-Market', floors: 6,
        opponents: {
            'frosted-horrors': { name: 'Computer Lackey', level: 25 },
            'sparks-of-mischief': { name: 'Scrambling Grunt', level: 15 },
            'huntsman-of-the-forest': { name: 'Augmented Marksman', level: 15 },
            'men-on-the-frontline': { level: 10 },
            'answers-from-above': { level: 12 },
        },
    },
];

/** Kept out of EXPEDITIONS so its run can never be restored from a save. */
export const DEBUG_EXPEDITION: Expedition = {
    id: 'debug', name: 'Debug Expedition', floors: 3, opponents: EXPEDITIONS[0].opponents,
};

export function expeditionOpponent(expedition: Expedition, deck: SavedDeck) {
    const opponent = Object.hasOwn(expedition.opponents, deck.id) ? expedition.opponents[deck.id] : undefined;
    return { name: opponent?.name ?? deck.name, level: opponent?.level ?? 0 };
}

export function createDuelPools({ floors, opponents }: Expedition): readonly (readonly SavedDeck[])[] {
    const entries = Object.entries(opponents).flatMap(([id, { level }]) => {
        const deck = npcDecks.get(id);
        return deck ? [{ deck, level }] : [];
    });
    const levels = entries.map(({ level }) => level);
    const minLevel = Math.min(...levels);
    const maxLevel = Math.max(...levels);
    if (!entries.length || minLevel === maxLevel) {
        const decks = entries.map(({ deck }) => deck);
        return Array.from({ length: floors }, () => decks);
    }

    const floorSteps = floors - 1;
    const linger = Math.ceil(floorSteps / (entries.length - 1));
    const windows = entries.map(({ deck, level }) => {
        const start = 1 + Math.round((level - minLevel) / (maxLevel - minLevel) * floorSteps);
        return { deck, start, end: Math.min(floors, start + linger) };
    });
    const adjusted = windows.map(window => ({ ...window }));

    // Fill thin pools using the nearest original windows. Equal distances keep equal eligibility.
    // Extend whole windows so a deck never drops out and then reappears.
    for (let floor = 1; floor <= floors; floor++) {
        const distances = windows.map(({ start, end }) => Math.max(start - floor, floor - end, 0));
        const cutoff = [...distances].sort((a, b) => a - b)[1];
        adjusted.forEach((window, index) => {
            if (distances[index] <= cutoff) {
                window.start = Math.min(window.start, floor);
                window.end = Math.max(window.end, floor);
            }
        });
    }

    return Array.from({ length: floors }, (_, index) => adjusted
        .filter(({ start, end }) => index + 1 >= start && index + 1 <= end)
        .map(({ deck }) => deck));
}

export function rollDuelDeck(pools: ReturnType<typeof createDuelPools>, floor: number, roll: number) {
    const pool = pools[floor - 1];
    return pool?.[Math.floor(roll * pool.length)];
}
