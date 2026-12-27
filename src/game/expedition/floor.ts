/** Share of ??? spaces that hide a card find. */
const MYSTERY_CARD_SHARE = 0.3;
// Junctions per floor. Floors grow with depth up to this cap.
const MAX_NODES = { columns: 8, rows: 6 };

export function floorSpaces(cells: string[]) {
    return cells.flatMap((kind, id) => kind === ' ' ? [] : [{ kind, id }]);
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
        spaces: floorSpaces(cells),
    };
}
export type Floor = ReturnType<typeof generateFloor>;

/** One straight corridor holding every kind of space. */
export function debugFloor(): Floor {
    const cells = 'S.D.H.E.T.C.X';
    return { width: cells.length, height: 1, cells, start: 0, mystery: new Set([cells.indexOf('C')]), spaces: floorSpaces([...cells]) };
}
