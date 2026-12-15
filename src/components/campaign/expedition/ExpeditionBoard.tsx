import pinFrames from '../../../assets/expedition-player-pin.png';
import { connectionKey, neighbors, type Run } from '../../../game/expedition';
import { labels } from './labels';

const spaceIcons: Partial<Record<string, string>> = {
    D: 'fa-solid fa-skull-crossbones',
    H: 'expedition__aid-icon',
    E: 'fa-solid fa-circle-question',
    T: 'fa-solid fa-store',
};

export function ExpeditionBoard({ run, choices, automatic, advance }: {
    run: Run; choices: number[]; automatic?: number; advance: (id: number) => void;
}) {
    const { floor, move, cleared } = run;
    const { width, height, spaces } = floor;
    const mapPosition = (id: number) => ({ column: id % width + 0.5, row: Math.floor(id / width) + 0.5 });
    const player = mapPosition(move.position);
    const playerX = player.column * 100 / width;
    const playerY = player.row * 100 / height;
    return <div className="expedition__map" style={{
        gridTemplateColumns: `repeat(${width}, var(--exp-column))`,
        gridTemplateRows: `repeat(${height}, var(--exp-row))`,
        transform: `translate(${-playerX}%, calc(${-playerY}% + 18px))`,
    }}>
        <span className="expedition__marker" aria-hidden="true" style={{
            left: `${playerX}%`,
            top: `${playerY}%`,
        }}>
            <span className="expedition__pin-hover">
                <img className="expedition__pin-frames" src={pinFrames} alt="" draggable={false} />
            </span>
        </span>
        {spaces.filter(space => move.known.has(space.id) || move.fog.has(space.id)).map(({ id, kind }) => {
            const here = id === move.position;
            const fogged = move.fog.has(id);
            const adjacent = neighbors(floor, id);
            const links = adjacent.filter(next => move.known.has(next) || move.fog.has(next));
            const visibleKind = floor.mystery.has(id) && !move.visited.has(id) ? '?' : kind;
            const isCleared = cleared.has(id);
            const label = isCleared ? (kind === 'H' ? 'Used' : 'Cleared') : labels[visibleKind];
            const icon = !isCleared && spaceIcons[visibleKind];
            const spaceName = visibleKind === '?' ? 'Mystery space' : label ?? 'Empty space';
            const route = (next: number) => (here && choices.includes(next)) || (next === move.position && choices.includes(id));
            return <div key={id} className={`expedition__cell${links.includes(id + 1) ? ' east' : ''}${links.includes(id + width) ? ' south' : ''}`}
                data-east-active={route(id + 1) || undefined} data-south-active={route(id + width) || undefined}
                data-east-crossed={move.crossed.has(connectionKey(id, id + 1)) || undefined}
                data-south-crossed={move.crossed.has(connectionKey(id, id + width)) || undefined}
                data-east-fog={fogged || move.fog.has(id + 1) || undefined}
                data-south-fog={fogged || move.fog.has(id + width) || undefined}
                aria-hidden={fogged || undefined}
                style={{ gridColumn: id % width + 1, gridRow: Math.floor(id / width) + 1 }}>
                {fogged && adjacent.filter(next => !links.includes(next)).map(next => {
                    const direction = next === id - width ? 'north' : next === id + width ? 'south' : next < id ? 'west' : 'east';
                    return <span key={next} className="expedition__unexplored-path" data-direction={direction} />;
                })}
                <div className="expedition__space"
                    data-fog={fogged || undefined} data-kind={fogged || isCleared ? undefined : visibleKind}
                    aria-current={here ? 'location' : undefined} title={fogged ? undefined : spaceName}>
                    <span className="expedition__tile-face">{!fogged && (icon ? <>
                        <i className={icon} aria-hidden="true" />
                        <span className={visibleKind === 'T' ? undefined : 'sr-only'}>{label}</span>
                    </> : label)}</span>
                </div>
            </div>;
        })}
        {choices.map(id => {
            const from = mapPosition(move.position);
            const to = mapPosition(id);
            const angle = Math.atan2(to.row - from.row, to.column - from.column) * 180 / Math.PI;
            const direction = id === move.position - width ? 'up' : id === move.position + width ? 'down' : id < move.position ? 'left' : 'right';
            const style = {
                left: `${(from.column + to.column) * 50 / width}%`,
                top: `${(from.row + to.row) * 50 / height}%`,
            };
            const arrow = <span className="expedition__tile-face">
                <i className="fa-solid fa-arrow-right" aria-hidden="true" style={{ transform: `rotate(${angle}deg)` }} />
            </span>;
            return automatic === undefined
                ? <button key={id} type="button" className="expedition__arrow" style={style}
                    aria-label={`Move ${direction}`} data-sound="select-small" onClick={() => advance(id)}>{arrow}</button>
                : <span key={id} className="expedition__arrow" style={style} aria-hidden="true">{arrow}</span>;
        })}
    </div>;
}
