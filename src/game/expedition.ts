import { npcDecks } from '../data/NPC decks';
import type { CardDefinition } from '../cards/CardRegistry';
import { openPack } from '../shop/PackLogic';
import { PACKS, type Pack } from '../shop/packs';
import { CARD_RARITY_TIERS } from '../types';

// Tuning values for the open economy decisions. Adjust after playtesting.
export const MAX_LP = 800;
export const PACK_PRICE = 150;
const GLINT_PER_SCORE = 1 / 20;
const PACK_REWARD_CHANCE = 0.15;
// Junctions per floor. Floors grow with depth up to this cap.
const MAX_NODES = { columns: 8, rows: 6 };

// Dice items use the Trader's die tones; services follow them on the shelf.
export const TRADER_ITEMS = {
    controlled: { label: 'Controlled roll', price: 80, tone: 'var(--ui-gold)' },
    reroll: { label: 'Reroll', price: 40, tone: 'var(--ui-silver)' },
    boost: { label: 'Movement +1', price: 30, tone: 'var(--ui-text)' },
    map: { label: 'Floor map', price: 60, tone: '' },
    extraction: { label: 'Card extraction', price: 250, tone: '' },
} as const;
export type TraderItem = keyof typeof TRADER_ITEMS;
export const DICE_ITEMS = ['controlled', 'reroll', 'boost'] as const;
export const cardPrice = (card: CardDefinition) => 60 + 40 * CARD_RARITY_TIERS[card.rarity];
/** Floors repeat this cadence of Exfil Zones; the final exit always completes the run. */
export const EXFIL_EVERY = 3;

/** Each themed pack is one Expedition and its reward pool. */
export const EXPEDITIONS = PACKS.filter(pack => pack.rotationWeight > 0).map((pack, index) => ({ pack, floors: 4 + index }));
export type Expedition = (typeof EXPEDITIONS)[number];

const expeditionNpcIds = ['frosted-horrors', 'ember-brigade', 'forest-hunters'];
const floorNpcIds: Partial<Record<number, readonly string[]>> = {
    1: ['frosted-horrors', 'forest-hunters'],
    2: ['ember-brigade', 'forest-hunters'],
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
    return {
        width, height, cells: cells.join(''), start,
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
/** A won duel awards one card, or occasionally a full pack. */
export function duelReward(pack: Pack, random = Math.random) {
    const cards = openPack(pack, random);
    return (random() < PACK_REWARD_CHANCE ? cards : cards.slice(0, 1)).map(card => card.id);
}
