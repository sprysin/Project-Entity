import { labels } from './labels';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import pinFrames from '../../../assets/expedition-player-pin.png';
import { isExfilFloor } from '../../../game/expedition';

type JourneyStop = { kind: 'S' | 'floor' | 'Z' | '?'; floor: number; state: 'done' | 'here' | 'next' };
export function journeyStops(expedition: string, current: number, atExfil: boolean, includeNext = true) {
    const stops: JourneyStop[] = [{ kind: 'S', floor: 0, state: 'done' }];
    for (let floor = 1; floor <= current; floor++) {
        stops.push({ kind: 'floor', floor, state: floor === current && !atExfil ? 'here' : 'done' });
        if ((floor < current || atExfil) && isExfilFloor(expedition, floor)) {
            stops.push({ kind: 'Z', floor, state: floor < current ? 'done' : 'here' });
        }
    }
    // Keep the destination unknown even during travel so the route never gives away an exfil.
    if (includeNext) stops.push({ kind: '?', floor: current + 1, state: 'next' });
    return stops;
}

// Stops snake left and right as the route descends, like a dungeon map.
const journeySway = [0, 1, 0, -1];
function journeyPath(points: { x: number; y: number }[], row: number) {
    return points.map(({ x, y }, index) => {
        if (!index) return `M ${x} ${y}`;
        const previous = points[index - 1];
        return `C ${previous.x} ${previous.y + row / 2} ${x} ${y - row / 2} ${x} ${y}`;
    }).join(' ');
}

export function JourneyMap({ stops, revealed, onArrive, compactLabelledBy }: {
    stops: JourneyStop[]; revealed: (floor: number) => { known: number; total: number } | undefined;
    onArrive?: () => void; compactLabelledBy?: string;
}) {
    const compact = !!compactLabelledBy;
    const row = compact ? 64 : 132;
    const points = stops.map((_, index) => ({
        x: compact ? 27 + 9 * journeySway[index % 4] : 50 + 17 * journeySway[index % 4],
        y: row / 2 + 4 + index * row,
    }));
    const here = stops.findIndex(stop => stop.state === 'here');
    const hereY = points[here].y;
    const mapHeight = points[points.length - 1].y + (compact ? 44 : 90);
    const viewport = useRef<HTMLDivElement>(null);
    const origin = useRef<HTMLLIElement>(null);
    const destination = useRef<HTMLLIElement>(null);
    const route = useRef<SVGPathElement>(null);
    const pin = useRef<HTMLSpanElement>(null);
    const [arrived, setArrived] = useState(false);
    const current = here + Number(arrived);
    useLayoutEffect(() => {
        if (compact && viewport.current) {
            viewport.current.scrollTop = hereY - viewport.current.clientHeight / 2;
            return;
        }
        origin.current?.scrollIntoView({ block: 'center' });
        if (!onArrive || !route.current || !pin.current) return;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) {
            setArrived(true);
            destination.current?.scrollIntoView({ block: 'center' });
            const timer = window.setTimeout(onArrive, 250);
            return () => window.clearTimeout(timer);
        }
        const path = route.current;
        const length = path.getTotalLength();
        const animation = pin.current.animate(Array.from({ length: 13 }, (_, frame) => {
            const { x, y } = path.getPointAtLength(length * frame / 12);
            return { left: `${x}%`, top: `${y}px` };
        }), { delay: 240, duration: 900, easing: 'ease-in-out', fill: 'forwards' });
        const scroll = window.setTimeout(() => destination.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 240);
        let hold = 0;
        animation.onfinish = () => {
            setArrived(true);
            hold = window.setTimeout(onArrive, 240);
        };
        return () => { animation.cancel(); window.clearTimeout(scroll); window.clearTimeout(hold); };
    }, [compact, here, hereY, onArrive]);
    return <div className="expedition__journey-route" ref={viewport} tabIndex={compact ? 0 : undefined}
        role={compact ? 'region' : undefined} aria-labelledby={compactLabelledBy}>
        <div className="expedition__journey-map" style={{ height: mapHeight, '--row': `${row}px` } as CSSProperties}>
            <svg className="expedition__journey-lines" viewBox={`0 0 100 ${mapHeight}`} preserveAspectRatio="none" aria-hidden="true">
                <path className="expedition__journey-ahead" d={journeyPath(points.slice(current), row)} />
                <path className="expedition__journey-glow" d={journeyPath(points.slice(0, current + 1), row)} />
                <path className="expedition__journey-travelled" d={journeyPath(points.slice(0, current + 1), row)} />
                {onArrive && <path ref={route} d={journeyPath(points.slice(here, here + 2), row)} />}
            </svg>
            <span ref={pin} className="expedition__journey-pin" aria-hidden="true" style={{ left: `${points[current].x}%`, top: points[current].y }}>
                <span className="expedition__pin-hover"><img className="expedition__pin-frames" src={pinFrames} alt="" draggable={false} /></span>
            </span>
            <ol>
                {stops.map(({ kind, floor }, index) => {
                    const { x, y } = points[index];
                    const state = index === current ? 'here' : index < current ? 'done' : 'next';
                    const discovery = kind === 'floor' ? revealed(floor) : undefined;
                    return <li key={index} className="expedition__journey-stop" data-kind={kind} data-state={state}
                        data-side={compact || x >= 50 ? 'right' : 'left'} style={{ left: `${x}%`, top: y }}
                        aria-current={state === 'here' ? 'location' : undefined} aria-hidden={kind === '?' || undefined}
                        ref={index === here ? origin : index === here + 1 ? destination : undefined}>
                        <span className="expedition__journey-marker" aria-hidden="true" />
                        <span className="expedition__journey-label">
                            {kind === 'floor' ? <>
                                <strong>Floor {floor}</strong>
                                {discovery && <span>{discovery.known} / {discovery.total} revealed</span>}
                            </> : <strong>{kind === 'S' ? 'Entrance' : labels[kind]}</strong>}
                        </span>
                    </li>;
                })}
            </ol>
        </div>
    </div>;
}
