import { npcDecks } from '../data/NPC decks';
import { cardRegistry, type CardDefinition } from '../cards/CardRegistry';
import { parseDeck, type SavedDeck } from '../decks';
import { openPack } from '../shop/PackLogic';
import { PACKS } from '../shop/packs';
import { CARD_RARITY_TIERS } from '../types';

// Tuning values for the open economy decisions. Adjust after playtesting.
export const MAX_LP = 800;
export const PACK_PRICE = 150;
const GLINT_PER_SCORE = 1 / 20;
const DUEL_CARD_CHANCE = 0.5;
const DOUBLE_CARD_CHANCE = 0.25;
/** Share of ??? spaces that hide a card find. */
const MYSTERY_CARD_SHARE = 0.3;
// Junctions per floor. Floors grow with depth up to this cap.
const MAX_NODES = { columns: 8, rows: 6 };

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
/** Sides of each die thrown by a roll. */
const DICE = { d6: [6], double: [6, 6], micro: [3] } as const;
export type DieKind = keyof typeof DICE;
export const rollFaces = (kind: DieKind, random = Math.random) => DICE[kind].map(sides => 1 + Math.floor(random() * sides));
export const cardPrice = (card: CardDefinition) => 60 + 40 * CARD_RARITY_TIERS[card.rarity];
/** Floors repeat this cadence of Exfil Zones; the final exit always completes the run. */
export const EXFIL_EVERY = 3;

/** Every card can drop, with the Collector Pack's rarity odds. */
const REWARD_POOL = PACKS.find(pack => pack.id === 'master')!;
export type Expedition = { id: string; name: string; floors: number };
export const EXPEDITIONS: readonly Expedition[] = [
    { id: 'black-market', name: 'Underground Black-Market', floors: 6 },
];

const expeditionNpcs = new Map([
    ['frosted-horrors', 'Computer Lackey'],
    ['sparks-of-mischief', 'Scrambling Grunt'],
    ['huntsman-of-the-forest', 'Augmented Marksman'],
]);
export const expeditionOpponentName = (deck: SavedDeck) => expeditionNpcs.get(deck.id) ?? deck.name;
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

function shuffle<T>(items: T[], random: () => number) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}
const pick = <T>(items: readonly T[], random: () => number) => items[Math.floor(random() * items.length)];

export function floorNodes(depth: number, random = Math.random) {
    const jitter = () => Math.floor(random() * 2);
    return {
        columns: Math.min(MAX_NODES.columns, 3 + depth + jitter()),
        rows: Math.min(MAX_NODES.rows, 2 + Math.ceil(depth / 2) + jitter()),
    };
}

type Grid = { width: number; cells: ArrayLike<string> };
export function neighbors(floor: Grid, id: number) {
    const column = id % floor.width;
    return [id - floor.width, column ? id - 1 : -1, column < floor.width - 1 ? id + 1 : -1, id + floor.width]
        .filter(next => floor.cells[next] && floor.cells[next] !== ' ');
}

/**
 * Junctions sit on even cells and passages fill the cell between them, so parallel
 * corridors never touch. A spanning maze keeps every space reachable.
 */
export function generateFloor(depth: number, random = Math.random) {
    const { columns, rows } = floorNodes(depth, random);
    const width = columns * 2 - 1;
    const height = rows * 2 - 1;
    const cells = Array<string>(width * height).fill(' ');
    const grid = { width, cells };
    const nodes = Array.from({ length: columns * rows }, (_, index) => (Math.floor(index / columns) * width + index % columns) * 2);
    const adjacent = (id: number) => [id - 2 * width, id % width ? id - 2 : -1, id % width < width - 1 ? id + 2 : -1, id + 2 * width]
        .filter(next => next >= 0 && next < cells.length);

    const stack = [pick(nodes, random)];
    cells[stack[0]] = '.';
    while (stack.length) {
        const current = stack[stack.length - 1];
        const unvisited = adjacent(current).filter(next => cells[next] === ' ');
        if (!unvisited.length) { stack.pop(); continue; }
        const next = pick(unvisited, random);
        cells[next] = cells[(current + next) / 2] = '.';
        stack.push(next);
    }
    // A few extra passages add loops while keeping most dead ends.
    for (const id of nodes) for (const next of adjacent(id)) {
        if (next > id && cells[(id + next) / 2] === ' ' && random() < 0.1) cells[(id + next) / 2] = '.';
    }

    const start = pick(nodes, random);
    const distance = new Map([[start, 0]]);
    for (const [id, steps] of distance) for (const next of neighbors(grid, id)) if (!distance.has(next)) distance.set(next, steps + 1);
    const deadEnds = nodes.filter(id => id !== start && neighbors(grid, id).length === 1);
    const candidates = deadEnds.length ? deadEnds : nodes.filter(id => id !== start);
    const farthest = Math.max(...candidates.map(id => distance.get(id)!));
    const exit = pick(candidates.filter(id => distance.get(id)! >= farthest * 0.75), random);

    const rest = shuffle(nodes.filter(id => id !== start && id !== exit), random);
    const plan = 'T'.repeat(1 + Number(rest.length > 30)) + 'H'.repeat(1 + Number(rest.length > 24))
        + 'E'.repeat(Math.max(1, Math.round(rest.length * 0.08))) + 'D'.repeat(Math.round(rest.length * 0.3));
    [...plan].forEach((kind, index) => { if (index < rest.length) cells[rest[index]] = kind; });
    cells[start] = 'S';
    cells[exit] = 'X';
    // Mystery spaces keep their type hidden until the player enters them; some empty ones hide a card (C).
    const mystery = rest.filter(id => 'DET'.includes(cells[id]) && random() < 0.25);
    const finds = rest.filter(id => cells[id] === '.')
        .slice(0, Math.round(mystery.length * MYSTERY_CARD_SHARE / (1 - MYSTERY_CARD_SHARE)) || Number(random() < MYSTERY_CARD_SHARE));
    finds.forEach(id => { cells[id] = 'C'; });
    return {
        width, height, cells: cells.join(''), start,
        mystery: new Set([...mystery, ...finds]),
        spaces: cells.flatMap((kind, id) => kind === ' ' ? [] : [{ kind, id }]),
    };
}
export type Floor = ReturnType<typeof generateFloor>;

function discover(floor: Floor, position: number, known: ReadonlySet<number>) {
    let frontier = [position];
    const revealed = new Set(frontier);
    for (let distance = 0; distance < 3; distance++) {
        frontier = [...new Set(frontier.flatMap(id => neighbors(floor, id)))].filter(next => !revealed.has(next));
        frontier.forEach(next => revealed.add(next));
    }
    const nextKnown = new Set([...known, ...revealed]);
    return {
        known: nextKnown,
        fog: new Set(frontier.flatMap(id => neighbors(floor, id)).filter(next => !nextKnown.has(next))),
    };
}

export const connectionKey = (from: number, to: number) => `${Math.min(from, to)}:${Math.max(from, to)}`;

export function initialMovement(floor: Floor) {
    return {
        position: floor.start,
        previous: -1,
        remaining: 0,
        roll: 0,
        ...discover(floor, floor.start, new Set()),
        visited: new Set([floor.start]),
        crossed: new Set<string>(),
    };
}
export type Movement = ReturnType<typeof initialMovement>;

export const revealFloor = (floor: Floor, move: Movement): Movement =>
    ({ ...move, known: new Set(floor.spaces.map(space => space.id)), fog: new Set() });

export function directions(floor: Floor, move: Movement) {
    return move.remaining ? neighbors(floor, move.position).filter(id => id !== move.previous) : [];
}

export function step(floor: Floor, move: Movement, next: number): Movement {
    if (!directions(floor, move).includes(next)) return move;
    const remaining = neighbors(floor, next).length === 1 ? 0 : move.remaining - 1;
    return {
        ...move,
        position: next,
        previous: remaining ? move.position : -1,
        remaining,
        ...discover(floor, next, move.known),
        visited: new Set(move.visited).add(next),
        crossed: new Set(move.crossed).add(connectionKey(move.position, next)),
    };
}

export const duelGlint = (score: number) => Math.floor(score * GLINT_PER_SCORE);
const rewardCards = (count: number, random = Math.random) => openPack(REWARD_POOL, random).slice(0, count).map(card => card.id);
/** A won duel sometimes awards a card, occasionally two. */
export const duelReward = (random = Math.random) =>
    random() < DUEL_CARD_CHANCE ? rewardCards(random() < DOUBLE_CARD_CHANCE ? 2 : 1, random) : [];
export const cardFind = (random = Math.random) => rewardCards(1, random);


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
        eventResult: null as { choice: { label: string; outcome: string; healing: number }; restored: number } | null,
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
            floor: { ...floor, spaces: floor.cells.split('').flatMap((kind, id) => kind === ' ' ? [] : [{ kind, id }]) },
        };
    } catch { return null; }
}
