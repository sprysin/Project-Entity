import starterDeck from '../data/starter-deck.json';
import { MAX_COPIES, MAX_RESERVE_SIZE, parseDeck, type SavedDeck } from '../decks';
import { openPack } from '../shop/PackLogic';
import { PACKS, type Pack } from '../shop/packs';
import { isReservePawn } from './cardHelpers';

// Tuning values for the open economy decisions. Adjust after playtesting.
export const MAX_LP = 800;
export const PACK_PRICE = 150;
const GLINT_PER_SCORE = 1 / 20;
const PACK_REWARD_CHANCE = 0.15;
// Junctions per floor. Floors grow with depth up to this cap.
const MAX_NODES = { columns: 8, rows: 6 };

export const TRADER_ITEMS = {
    map: { label: 'Floor map', price: 60 },
    reroll: { label: 'Reroll', price: 40 },
    controlled: { label: 'Controlled roll', price: 80 },
    extraction: { label: 'Card extraction', price: 250 },
} as const;
export type TraderItem = keyof typeof TRADER_ITEMS;

/** Each themed pack is one Expedition and its reward pool. */
export const EXPEDITIONS = PACKS.filter(pack => pack.rotationWeight > 0).map((pack, index) => ({ pack, floors: 4 + index }));
export type Expedition = (typeof EXPEDITIONS)[number];
/** Checkpoints are exit opportunities only. The final exit always completes the run. */
export const isCheckpoint = (expedition: Expedition, depth: number) => depth % 3 === 0 && depth < expedition.floors;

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
    const stock: Record<number, TraderItem[]> = {};
    for (const id of rest) if (cells[id] === 'T') {
        stock[id] = [...shuffle<TraderItem>(['map', 'reroll', 'controlled'], random).slice(0, 2), 'extraction'];
    }
    return {
        width, height, cells: cells.join(''), start, stock,
        // Mystery spaces keep their type hidden until the player enters them.
        mystery: new Set(rest.filter(id => 'DET'.includes(cells[id]) && random() < 0.25)),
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

export function initialMovement(floor: Floor) {
    return {
        position: floor.start,
        previous: -1,
        remaining: 0,
        roll: 0,
        ...discover(floor, floor.start, new Set()),
        visited: new Set([floor.start]),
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
    };
}

/** Deeper floors swap more starter copies for the Expedition's themed cards. */
export function opponentDeck(pack: Pack, depth: number, random = Math.random): SavedDeck {
    const main = shuffle(parseDeck(starterDeck).cards.flatMap(entry => Array<string>(entry.quantity).fill(entry.cardId)), random);
    const reserve: string[] = [];
    const count = (pile: string[], id: string) => pile.filter(value => value === id).length;
    const target = Math.min(24, depth * 4);
    let swapped = 0;
    for (let attempt = 0; attempt < 10 && swapped < target; attempt++) for (const card of openPack(pack, random)) {
        if (isReservePawn(card)) {
            if (reserve.length < MAX_RESERVE_SIZE && count(reserve, card.id) < MAX_COPIES) reserve.push(card.id);
        } else if (swapped < target && count(main, card.id) < MAX_COPIES) main[swapped++] = card.id;
    }
    const entries = (ids: string[]) => [...new Set(ids)].map(cardId => ({ cardId, quantity: count(ids, cardId) }));
    return parseDeck({ version: 1, id: `expedition-${pack.id}`, name: pack.name, cards: entries(main), reserve: entries(reserve) });
}

export const duelGlint = (score: number) => Math.floor(score * GLINT_PER_SCORE);
/** A won duel awards one card, or occasionally a full pack. */
export function duelReward(pack: Pack, random = Math.random) {
    const cards = openPack(pack, random);
    return (random() < PACK_REWARD_CHANCE ? cards : cards.slice(0, 1)).map(card => card.id);
}
