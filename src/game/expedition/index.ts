import type { EventChoice } from './events';
import { npcDecks } from '../../data/NPC decks';
import { cardRegistry } from '../../cards/CardRegistry';
import { parseDeck, type SavedDeck } from '../../decks';
import { floorSpaces, generateFloor } from './floor';
import { initialMovement } from './movement';
import { rewardCards } from './rewards';

export * from './floor';
export * from './movement';
export * from './trader';
export { duelGlint, duelReward, cardFind } from './rewards';

// Tuning values for the open economy decisions. Adjust after playtesting.
export const MAX_LP = 800;
/** Sides of each die thrown by a roll. */
const DICE = { d6: [6], double: [6, 6], micro: [3] } as const;
export type DieKind = keyof typeof DICE;
export const rollFaces = (kind: DieKind, random = Math.random) => DICE[kind].map(sides => 1 + Math.floor(random() * sides));
/** Floors repeat this cadence of Exfil Zones; the final exit always completes the run. */
export const EXFIL_EVERY = 3;

export type Expedition = { id: string; name: string; floors: number };
export const EXPEDITIONS: readonly Expedition[] = [
    { id: 'black-market', name: 'Underground Black-Market', floors: 6 },
];

const expeditionNpcs = new Map([
    ['frosted-horrors', { name: 'Computer Lackey', level: 25 }],
    ['sparks-of-mischief', { name: 'Scrambling Grunt', level: 15 }],
    ['huntsman-of-the-forest', { name: 'Augmented Marksman', level: 15 }],
]);
export const expeditionOpponent = (deck: SavedDeck) => expeditionNpcs.get(deck.id) ?? { name: deck.name, level: 0 };
const expeditionNpcIds = [...expeditionNpcs.keys()];
const floorNpcIds: Partial<Record<number, readonly string[]>> = {
    1: ['frosted-horrors', 'huntsman-of-the-forest'],
    2: ['sparks-of-mischief', 'huntsman-of-the-forest'],
};

export function rollDuelDeck(floor: number, roll: number) {
    const allowed = floorNpcIds[floor] ?? expeditionNpcIds;
    const pool = expeditionNpcIds.filter(id => allowed.includes(id) && npcDecks.has(id));
    return npcDecks.get(pool[Math.floor(roll * pool.length)]);
}

type FloorStats = { lp: number; cards: number; duels: number; rolls: number; glint: number };
export const floorStart = (state: { lp: number; found: string[]; duels: number; turns: number; earned: number }): FloorStats =>
    ({ lp: state.lp, cards: state.found.length, duels: state.duels, rolls: state.turns, glint: state.earned });

export function newFloor(depth: number, random = Math.random) {
    const floor = generateFloor(depth, random);
    return {
        depth, floor, move: initialMovement(floor), cleared: new Set<number>(), popup: '', extracted: false,
        stock: rewardCards(3, random), sold: new Set<string>(),
    };
}

/** A run may only use the deck it started with and what it finds (its Stash). */
export function initialRun(expedition: string, deck: SavedDeck) {
    const run = {
        ...newFloor(1), expedition, duels: 0, startDeck: deck, deck, lp: MAX_LP, encounter: 'E', recovered: null as number | null,
        duelDeck: undefined as SavedDeck | undefined, dueling: false, floors: [] as { known: number; total: number }[],
        eventResult: null as { choice: EventChoice; restored: number } | null,
        turns: 0, rolling: 0, faces: [] as number[], die: 'd6' as DieKind,
        glint: 0, earned: 0, found: [] as string[], extractedCards: [] as string[],
        items: { controlled: 0, reroll: 0, boost: 0, double: 0, micro: 0 },
        reward: null as { glint: number; cards: string[] } | null,
    };
    return { ...run, floorStart: floorStart(run) };
}
export type Run = ReturnType<typeof initialRun>;

/** The save keeps the run as it was on arrival at a space, so closing mid-encounter replays it. */
export const isCheckpoint = (run: Run) =>
    !run.dueling && !run.rolling && !run.move.remaining && ['', 'D', 'R', 'Z', 'reward', 'event-arrival'].includes(run.popup);

export const serializeRun = (run: Run): unknown =>
    JSON.parse(JSON.stringify(run, (_, value) => value instanceof Set ? { set: [...value] } : value));

function sameShape(template: unknown, value: unknown): boolean {
    if (template === null || template === undefined) return true;
    if (template instanceof Set) return value instanceof Set;
    if (Array.isArray(template)) return Array.isArray(value);
    if (typeof template !== 'object') return typeof template === typeof value;
    return !!value && typeof value === 'object' && Object.entries(template).every(([key, inner]) =>
        sameShape(inner, (value as Record<string, unknown>)[key]));
}

/** Returns null for a missing or damaged run save, so it never breaks the Campaign. */
export function parseSavedRun(raw: unknown): Run | null {
    if (!raw) return null;
    try {
        const run = JSON.parse(JSON.stringify(raw), (_, value) =>
            value && typeof value === 'object' && Array.isArray(value.set) && Object.keys(value).length === 1 ? new Set(value.set) : value) as Run;
        const startDeck = parseDeck(run.startDeck);
        if (!sameShape(initialRun('', startDeck), run) || !EXPEDITIONS.some(entry => entry.id === run.expedition)) return null;
        const { floor, move } = run;
        const ids = [...run.found, ...run.extractedCards, ...run.stock, ...run.reward?.cards ?? []];
        const cell = (id: unknown) => Number.isSafeInteger(id) && floor.cells[id as number] !== undefined && floor.cells[id as number] !== ' ';
        const counts = [run.depth, run.lp, run.glint, run.earned, run.duels, run.turns, ...Object.values(run.items)];
        if (floor.cells.length !== floor.width * floor.height || !cell(move.position) || !cell(floor.start) ||
            ![floor.mystery, run.cleared, move.known, move.fog, move.visited].every(set => [...set].every(cell)) ||
            !counts.every(value => Number.isSafeInteger(value) && value >= 0) || run.depth < 1 || run.lp > MAX_LP ||
            !isCheckpoint(run) || ids.some(id => typeof id !== 'string' || !cardRegistry.getCard(id))) return null;
        return {
            ...run, startDeck, deck: parseDeck(run.deck), duelDeck: run.duelDeck && parseDeck(run.duelDeck, false),
            floor: { ...floor, spaces: floorSpaces(floor.cells.split('')) },
        };
    } catch { return null; }
}
