import { neighbors, type Floor } from './floor';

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
    // Dead ends and undiscovered mystery spaces end the move, so what a mystery hides can never be passed by.
    const stops = neighbors(floor, next).length === 1 || (floor.mystery.has(next) && !move.visited.has(next));
    const remaining = stops ? 0 : move.remaining - 1;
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
