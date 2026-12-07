import { npcDecks } from '../../data/NPC decks';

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

// Each nonblank cell is one space. Only shared edges connect spaces.
const layout = [
    '  H   ..D..',
    '  .   .   .',
    '..D..T.   .',
    '.   D .   D',
    'E   S ..E..',
    'D   .   .  ',
    '..DE..D.D.X',
    '    .      ',
    '    H      ',
];

export const width = layout[0].length;
export const height = layout.length;
const cells = layout.join('');
export const kindAt = (id: number) => cells[id];
// These spaces keep their type hidden until the player enters them.
export const mysterySpaces = new Set([24, 27, 52, 59, 92]);
export const start = cells.indexOf('S');
export const spaces = Array.from(cells, (kind, id) => ({ kind, id })).filter(space => space.kind !== ' ');

export const connectionKey = (from: number, to: number) => `${Math.min(from, to)}:${Math.max(from, to)}`;

export function neighbors(id: number) {
    const column = id % width;
    return [id - width, column ? id - 1 : -1, column < width - 1 ? id + 1 : -1, id + width]
        .filter(next => cells[next] && cells[next] !== ' ');
}

function discover(position: number, known: ReadonlySet<number>) {
    let frontier = [position];
    const revealed = new Set(frontier);
    for (let distance = 0; distance < 3; distance++) {
        frontier = [...new Set(frontier.flatMap(neighbors))].filter(next => !revealed.has(next));
        frontier.forEach(next => revealed.add(next));
    }
    const nextKnown = new Set([...known, ...revealed]);
    return {
        known: nextKnown,
        fog: new Set(frontier.flatMap(neighbors).filter(next => !nextKnown.has(next))),
    };
}

export function initialMovement() {
    return {
        position: start,
        previous: -1,
        remaining: 0,
        roll: 0,
        ...discover(start, new Set()),
        visited: new Set([start]),
        crossed: new Set<string>(),
    };
}

type Movement = ReturnType<typeof initialMovement>;

export function directions(move: Movement) {
    return move.remaining ? neighbors(move.position).filter(id => id !== move.previous) : [];
}

export function step(move: Movement, next: number): Movement {
    if (!directions(move).includes(next)) return move;
    const remaining = neighbors(next).length === 1 ? 0 : move.remaining - 1;
    return {
        ...move,
        position: next,
        previous: remaining ? move.position : -1,
        remaining,
        ...discover(next, move.known),
        visited: new Set(move.visited).add(next),
        crossed: new Set(move.crossed).add(connectionKey(move.position, next)),
    };
}
