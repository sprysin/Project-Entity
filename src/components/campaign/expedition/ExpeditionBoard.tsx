import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { connectionKey, neighbors, type Run } from '../../../game/expedition';
import { ExpeditionIcon } from '../../icons/ExpeditionIcon';
import { ExpeditionPawn } from './ExpeditionPawn';
import { labels } from './labels';

const bubble = 'M9 3L57 7L54 42L28 41L6 57L14 40Z';

export function ExpeditionBoard({ run, zoomedOut, choices, automatic, advance }: {
    run: Pick<Run, 'floor' | 'move' | 'cleared'>; zoomedOut: boolean; choices: number[]; automatic?: number; advance: (id: number) => void;
}) {
    const { floor, move, cleared } = run;
    const { width, height, spaces } = floor;
    const mapPosition = (id: number) => ({ column: id % width + 0.5, row: Math.floor(id / width) + 0.5 });
    const player = mapPosition(move.position);
    const playerX = player.column * 100 / width;
    const playerY = player.row * 100 / height;
    // Display only: every unknown space beside a known one, so paths left behind still show that they continue.
    const fog = new Set([...move.known].flatMap(id => neighbors(floor, id)).filter(id => !move.known.has(id)));
    const marker = useRef<HTMLSpanElement>(null);
    const last = useRef({ floor, position: move.position });
    // Played from here, not from CSS, so the hop never repeats when a hidden board comes back.
    // The marker slides from 60 to 340ms and the game waits for that landing (see LAND_MS).
    useLayoutEffect(() => {
        const from = last.current;
        last.current = { floor, position: move.position };
        const element = marker.current;
        if (!element || from.floor !== floor || from.position === move.position
            || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        element.querySelector('.expedition__lift')!.animate([
            { transform: 'translateY(0)' },
            { transform: 'translateY(0)', offset: .11, easing: 'cubic-bezier(.2, .7, .5, 1)' },
            { transform: 'translateY(-36px)', offset: .39, easing: 'cubic-bezier(.6, 0, .9, .6)' },
            { transform: 'translateY(0)', offset: .63 },
            { transform: 'translateY(0)' },
        ], 540);
        // The beam strikes the space with its tip, folds and springs back.
        element.querySelector('.expedition__beam')!.animate([
            { transform: 'scale(1)' },
            { transform: 'scale(1.2, .8)', offset: .11 },
            { transform: 'scale(.85, 1.1)', offset: .22 },
            { transform: 'scale(1)', offset: .39 },
            { transform: 'scale(.9, 1.06)', offset: .63 },
            { transform: 'scale(1.25, .72)', offset: .7 },
            { transform: 'scale(.95, 1.04)', offset: .83 },
            { transform: 'scale(1)' },
        ], 540);
        // The portrait never squashes: it drops a beat after the beam folds, on top of its idle float.
        element.querySelector('.expedition__portrait')!.animate([
            { transform: 'translateY(0)' },
            { transform: 'translateY(5px)', offset: .08 },
            { transform: 'translateY(0)', offset: .2 },
            { transform: 'translateY(0)', offset: .45 },
            { transform: 'translateY(8px)', offset: .6 },
            { transform: 'translateY(-1px)', offset: .8 },
            { transform: 'translateY(0)' },
        ], { duration: 760, composite: 'add' });
        element.querySelector('.expedition__spark')!.animate([
            { transform: 'scale(1)' }, { transform: 'scale(3)', offset: .25 }, { transform: 'scale(1)' },
        ], { delay: 330, duration: 260, easing: 'ease-out' });
        element.animate([
            { transform: 'scale(1)' }, { transform: 'scale(1)', offset: .11 },
            { transform: 'scale(.6)', offset: .39 }, { transform: 'scale(1)', offset: .63 }, { transform: 'scale(1)' },
        ], { duration: 540, pseudoElement: '::before' });
    }, [floor, move.position]);
    // The two views cut straight over: every length changes with the zoom, and none of them may glide there.
    const map = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const element = map.current!;
        element.dataset.switching = '';
        void element.offsetWidth;
        delete element.dataset.switching;
    }, [zoomedOut]);
    return <div className="expedition__map" ref={map} data-zoomed-out={zoomedOut || undefined} style={{
        gridTemplateColumns: `repeat(${width}, var(--exp-column))`,
        gridTemplateRows: `repeat(${height}, var(--exp-row))`,
        transform: `translate(${-playerX}%, calc(${-playerY}% + 18px))`,
    }}>
        <span className="expedition__marker" ref={marker} aria-hidden="true" style={{
            left: `${playerX}%`,
            top: `${playerY}%`,
        }}>
            <span className="expedition__lift">
                <ExpeditionPawn />
                {move.remaining > 0 && <svg key={move.remaining} className="expedition__bubble" viewBox="0 0 64 62">
                    <path className="expedition__bubble-shadow" d={bubble} transform="translate(-4 4)" />
                    <path d={bubble} />
                    <text x="33" y="23" dy=".36em" fontSize={Math.min(28, 42 / `${move.remaining}`.length)}>{move.remaining}</text>
                </svg>}
            </span>
        </span>
        {spaces.filter(space => move.known.has(space.id) || fog.has(space.id)).map(({ id, kind }) => {
            const here = id === move.position;
            const fogged = fog.has(id);
            const adjacent = neighbors(floor, id);
            const knownSides = adjacent.filter(next => move.known.has(next));
            // Two unknown spaces are never joined on the board.
            const links = fogged ? knownSides : adjacent;
            const fade = knownSides.map(next => next === id - width ? 180 : next === id + width ? 0 : next < id ? 90 : 270)
                .map(angle => `linear-gradient(${angle}deg, #000 20%, transparent 85%)`).join(', ');
            const fogSide = (next: number) => fogged ? 'here' : fog.has(next) ? 'next' : undefined;
            const visibleKind = floor.mystery.has(id) && !move.visited.has(id) ? '?' : kind;
            const isCleared = cleared.has(id);
            const label = isCleared ? (kind === 'H' ? 'Used' : 'Cleared') : labels[visibleKind];
            const route = (next: number) => (here && choices.includes(next)) || (next === move.position && choices.includes(id));
            return <div key={id} className={`expedition__cell${links.includes(id + 1) ? ' east' : ''}${links.includes(id + width) ? ' south' : ''}`}
                data-east-active={route(id + 1) || undefined} data-south-active={route(id + width) || undefined}
                data-east-crossed={move.crossed.has(connectionKey(id, id + 1)) || undefined}
                data-south-crossed={move.crossed.has(connectionKey(id, id + width)) || undefined}
                data-east-fog={fogSide(id + 1)}
                data-south-fog={fogSide(id + width)}
                aria-hidden={fogged || undefined}
                style={{ gridColumn: id % width + 1, gridRow: Math.floor(id / width) + 1 }}>
                <span className="expedition__ground" aria-hidden="true" data-fog={fogged || undefined}
                    style={fogged ? { '--fade': fade } as CSSProperties : undefined} />
                <div className="expedition__space"
                    data-fog={fogged || undefined} data-cleared={(!fogged && isCleared) || undefined} data-kind={fogged || isCleared ? undefined : visibleKind}
                    aria-current={here ? 'location' : undefined}>
                    <span className="expedition__tile-face">{!fogged && <>
                        {!isCleared && 'SX'.includes(visibleKind) && <span className="expedition__tile-frame" aria-hidden="true" />}
                        {!isCleared && (visibleKind === 'H' ? <i className="expedition__aid-icon" aria-hidden="true" /> : <ExpeditionIcon kind={visibleKind} />)}
                        {label && <span className={isCleared || 'DHET?'.includes(visibleKind) ? 'sr-only' : undefined}>{label}</span>}
                    </>}</span>
                </div>
            </div>;
        })}
        {choices.map(id => {
            const from = mapPosition(move.position);
            const to = mapPosition(id);
            const angle = Math.atan2(to.row - from.row, to.column - from.column) * 180 / Math.PI;
            const direction = id === move.position - width ? 'up' : id === move.position + width ? 'down' : id < move.position ? 'left' : 'right';
            // The up arrow sits further out so the player piece does not cover it.
            const along = direction === 'up' ? 0.87 : 0.5;
            const style = {
                left: `${(from.column + (to.column - from.column) * along) * 100 / width}%`,
                top: `${(from.row + (to.row - from.row) * along) * 100 / height}%`,
            };
            const arrow = <span className="expedition__tile-face">
                <ExpeditionIcon kind="arrow" angle={angle} />
            </span>;
            return automatic === undefined
                ? <button key={id} type="button" className="expedition__arrow" style={style} data-landing={move.previous !== -1 || undefined}
                    aria-label={`Move ${direction}`} data-sound="select-small" onClick={() => advance(id)}>{arrow}</button>
                : <span key={id} className="expedition__arrow" style={style} aria-hidden="true">{arrow}</span>;
        })}
    </div>;
}
