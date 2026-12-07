import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { connectionKey, directions, height, initialMovement, kindAt, mysterySpaces, neighbors, rollDuelDeck, spaces, step, width } from './expeditionFloor';
import pinFrames from '../../assets/expedition-player-pin.png';
import ventScene from '../../assets/expedition-vent-scene-temp.png';
import { HealthHud } from '../game/HealthHud';
import { DeckViewModal } from '../game/CollectionModals';
import DeckCreator from '../decks/DeckCreator';
import { QuitDuelDialog } from '../game/MatchModals';
import { createDraftStarter, draftPool } from '../../game/draftDuel';
import { createRuntimeDeck } from '../../decks';
import { cardRegistry } from '../../cards/CardRegistry';
import ProfileAvatar from '../common/ProfileAvatar';
import { getSettings } from '../../desktop/storage';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import type { CardDefinition } from '../../cards/CardRegistry';
import { PACKS } from '../../shop/packs';
import { openPack } from '../../shop/PackLogic';
import { playSound } from '../../audio';
import './ExpeditionDemo.css';

const labels: Record<string, string> = {
    S: 'Start', D: 'Duel', H: 'Safe', E: 'Event', T: 'Trader', X: 'Floor Exit', Z: 'Exfil Zone', '?': '???',
};
const spaceIcons: Partial<Record<string, string>> = {
    D: 'fa-solid fa-skull-crossbones',
    H: 'expedition__aid-icon',
    E: 'fa-solid fa-circle-question',
    T: 'fa-solid fa-store',
};
// shortcut: fixed cadence for now; exfil placement will vary per expedition later.
const exfilEvery = 3;

function mapPosition(id: number) {
    return { column: id % width + 0.5, row: Math.floor(id / width) + 0.5 };
}

// Opposite faces sum to seven. Rotate the cube back by the selected face's angles.
const faces = [
    { x: 0, y: 0, pips: [5] },
    { x: 0, y: 90, pips: [1, 9] },
    { x: 90, y: 0, pips: [1, 5, 9] },
    { x: -90, y: 0, pips: [1, 3, 7, 9] },
    { x: 0, y: -90, pips: [1, 3, 5, 7, 9] },
    { x: 0, y: 180, pips: [1, 3, 4, 6, 7, 9] },
];

function Die({ value, turns, tone }: { value: number; turns: number; tone?: string }) {
    const face = faces[(value || 1) - 1];
    return <span className="expedition__die" aria-hidden="true" style={tone ? {
        '--die-tone': tone,
        '--die-light': `color-mix(in srgb, ${tone} 35%, #fff)`,
        '--die-dark': `color-mix(in srgb, ${tone} 55%, #000)`,
        '--die-edge': `color-mix(in srgb, ${tone} 35%, #000)`,
    } as CSSProperties : undefined}>
        <span className="expedition__die-cube" style={{ transition: turns ? undefined : 'none', transform: `rotateY(${turns * 360 - face.y}deg) rotateX(${turns * 720 - face.x}deg)` }}>
            {faces.map(({ x, y, pips }) => <span className="expedition__die-face" key={pips.length}
                style={{ transform: `rotateX(${x}deg) rotateY(${y}deg) translateZ(20px)` }}>
                {pips.map(pip => <i key={pip} style={{ gridColumn: (pip - 1) % 3 + 1, gridRow: Math.ceil(pip / 3) }} />)}
            </span>)}
        </span>
    </span>;
}

const maxLP = 800;
const damage = 100;
const ventEvent = {
    title: 'A strange smell comes from the Vents...',
    choices: [
        { label: 'Follow the smell', outcome: 'You turn around a few corners and stumble upon a lounge, with leftover apple pie. You decide to take a rest and eat some.', healing: 10 },
        { label: 'Stay on course', outcome: 'You continue on your expedition, the smell slowly fading away.', healing: 0 },
    ],
};
type EventChoice = (typeof ventEvent.choices)[number];
type EventResult = { choice: EventChoice; restored: number };

// shortcut: mock stock with no currency or rewards; replace when the Trader economy is designed.
const traderDice = ['var(--ui-gold)', 'var(--ui-silver)', 'var(--ui-text)'];
const traderPrice = '000';

// shortcut: every floor reuses the Floor 1 layout; give floors their own layouts when designed.
function newFloor() {
    return {
        move: initialMovement(), cleared: new Set<number>(), popup: '',
        stock: openPack(PACKS[Math.floor(Math.random() * PACKS.length)]).slice(0, 3), sold: new Set<number>(),
    };
}

const poolSize = (pool: Record<string, number>) => Object.values(pool).reduce((sum, count) => sum + count, 0);
type FloorStart = { lp: number; cards: number; duels: number; rolls: number };
const floorStart = (state: { lp: number; pool: Record<string, number>; duels: number; turns: number }): FloorStart =>
    ({ lp: state.lp, cards: poolSize(state.pool), duels: state.duels, rolls: state.turns });

function FloorResults({ floor, lp, cards, duels, rolls, onContinue }: {
    floor: number; lp: number; cards: number; duels: number; rolls: number; onContinue: () => void;
}) {
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        heading.current?.focus();
        playSound('high-effect');
    }, []);
    const stats = [
        { label: 'Cards obtained', value: cards },
        { label: 'Duels', value: duels },
        { label: 'Dice rolled', value: rolls },
        // shortcut: Glint is not implemented yet; always 0 until the currency exists.
        { label: 'Glint earned', value: 0 },
    ];
    return <main className="duel-result expedition-result" aria-labelledby="expedition-result-title">
        <div className="duel-result-vfx" aria-hidden="true"><div className="duel-result-ring" /><div className="duel-result-sweep" />
            {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
        <span className="expedition-result__flag expedition-result__flag--top" aria-hidden="true" />
        <span className="expedition-result__flag expedition-result__flag--bottom" aria-hidden="true" />
        <div className="expedition-result__content">
            <header className="expedition-result__heading">
                <p>Floor {floor}</p>
                <h1 id="expedition-result-title" ref={heading} tabIndex={-1}>Cleared</h1>
            </header>
            <div className="expedition-result__board">
                <section className="expedition-result__hero" aria-label="Net LP" data-loss={lp < 0 || undefined}>
                    <span>Net LP</span>
                    <strong>{lp > 0 ? '+' : ''}{lp}</strong>
                </section>
                <dl className="expedition-result__stats">
                    {stats.map(({ label, value }, index) => <div key={label} style={{ '--i': index } as CSSProperties}>
                        <dt>{label}</dt><dd>{value}</dd>
                    </div>)}
                </dl>
            </div>
            <button type="button" className="expedition-result__continue" data-sound="select" onClick={onContinue}>Continue</button>
        </div>
    </main>;
}

type JourneyStop = { kind: 'S' | 'floor' | 'Z' | '?'; floor: number; state: 'done' | 'here' | 'next' };
function journeyStops(current: number) {
    const stops: JourneyStop[] = [{ kind: 'S', floor: 0, state: 'done' }];
    for (let floor = 1; floor <= current; floor++) {
        stops.push({ kind: 'floor', floor, state: floor === current ? 'here' : 'done' });
        if (floor % exfilEvery === 0) stops.push({ kind: 'Z', floor, state: floor === current ? 'next' : 'done' });
    }
    if (current % exfilEvery) stops.push({ kind: '?', floor: 0, state: 'next' });
    return stops;
}

const journeyRow = 132;
// Stops snake left and right as the route descends, like a dungeon map.
const journeySway = [0, 1, 0, -1];
const journeyPoint = (index: number) => ({ x: 50 + 17 * journeySway[index % 4], y: 70 + index * journeyRow });
function journeyPath(points: { x: number; y: number }[]) {
    return points.map(({ x, y }, index) => {
        if (!index) return `M ${x} ${y}`;
        const previous = points[index - 1];
        return `C ${previous.x} ${previous.y + journeyRow / 2} ${x} ${y - journeyRow / 2} ${x} ${y}`;
    }).join(' ');
}

function JourneyMap({ stops, revealed }: { stops: JourneyStop[]; revealed: (floor: number) => number }) {
    const points = stops.map((_, index) => journeyPoint(index));
    const here = stops.findIndex(stop => stop.state === 'here');
    const mapHeight = points[points.length - 1].y + 90;
    return <div className="expedition__journey-route">
        <div className="expedition__journey-map" style={{ height: mapHeight, '--row': `${journeyRow}px` } as CSSProperties}>
            <svg className="expedition__journey-lines" viewBox={`0 0 100 ${mapHeight}`} preserveAspectRatio="none" aria-hidden="true">
                <path className="expedition__journey-ahead" d={journeyPath(points.slice(here))} />
                <path className="expedition__journey-glow" d={journeyPath(points.slice(0, here + 1))} />
                <path className="expedition__journey-travelled" d={journeyPath(points.slice(0, here + 1))} />
            </svg>
            <ol>
                {stops.map(({ kind, floor, state }, index) => {
                    const { x, y } = points[index];
                    return <li key={index} className="expedition__journey-stop" data-kind={kind} data-state={state}
                        data-side={x < 50 ? 'left' : 'right'} style={{ left: `${x}%`, top: y }}
                        aria-current={state === 'here' ? 'location' : undefined} aria-hidden={kind === '?' || undefined}
                        ref={state === 'here' ? element => element?.scrollIntoView({ block: 'center' }) : undefined}>
                        <span className="expedition__journey-marker" aria-hidden="true" />
                        {state === 'here' && <span className="expedition__journey-pin" aria-hidden="true">
                            <span className="expedition__pin-hover"><img className="expedition__pin-frames" src={pinFrames} alt="" draggable={false} /></span>
                        </span>}
                        <span className="expedition__journey-label">
                            {kind === 'floor' ? <>
                                <strong>Floor {floor}</strong>
                                <span>{revealed(floor)} / {spaces.length} revealed</span>
                            </> : <strong>{kind === 'S' ? 'Entrance' : labels[kind]}</strong>}
                        </span>
                    </li>;
                })}
            </ol>
        </div>
    </div>;
}

function initialRun() {
    const deck = { ...createDraftStarter(), name: 'Expedition Deck' };
    return {
        ...newFloor(), floorStart: { lp: maxLP, cards: poolSize(draftPool(deck, [])), duels: 0, rolls: 0 } as FloorStart, duels: 0,
        deck, pool: draftPool(deck, []), starterPool: draftPool(deck, []), recovered: null as number | null, exfiled: false,
        lp: maxLP, encounter: 'E', duelDeck: undefined as ReturnType<typeof rollDuelDeck>, floors: [] as number[],
        eventResult: null as EventResult | null, turns: 0, rolling: 0,
    };
}

export default function ExpeditionDemo({ onBack }: { onBack: () => void }) {
    const [run, setRun] = useState(initialRun);
    const [inspected, setInspected] = useState<CardDefinition | null>(null);
    const [deckView, setDeckView] = useState<'' | 'view' | 'edit'>('');
    const [abandoning, setAbandoning] = useState(false);
    const [journeyOpen, setJourneyOpen] = useState(false);
    const deckCards = useMemo(() => createRuntimeDeck(run.deck, 'expedition'), [run.deck]);
    const { move, cleared, popup, eventResult } = run;
    const dialog = useRef<HTMLDialogElement>(null);
    const rollButton = useRef<HTMLButtonElement>(null);
    const eventTitle = useRef<HTMLHeadingElement>(null);
    const traderTitle = useRef<HTMLHeadingElement>(null);
    const outcome = useRef<HTMLParagraphElement>(null);
    const wasEvent = useRef(false);
    const lastLp = useRef(run.lp);
    const [lpChange, setLpChange] = useState({ amount: 0, key: 0 });
    const arrivingAtEvent = popup === 'event-arrival';
    const leavingEvent = popup === 'event-departure';
    const returningToMap = popup === 'event-return';
    const inEvent = popup === 'E' || popup === 'T' || popup === 'H' || popup === 'Z' || leavingEvent;
    const covered = inEvent || journeyOpen;
    const atTrader = run.encounter === 'T';
    const rollUnavailable = !!(popup || move.remaining || run.rolling);
    const choices = directions(move);
    const automatic = choices.length === 1 && move.previous !== -1 ? choices[0] : undefined;

    function advance(next: number) {
        const duelRoll = Math.random();
        setRun(state => {
            const moved = step(state.move, next);
            if (state.popup || moved === state.move) return state;
            const kind = kindAt(next);
            if (moved.remaining) return { ...state, move: moved };
            if (kind === 'X') return { ...state, move: moved, popup: 'R' };
            if (state.cleared.has(next)) return { ...state, move: moved };
            const popup = kind === 'E' || kind === 'T' || kind === 'H' ? 'event-arrival' : kind === 'D' ? kind : '';
            const duelDeck = kind === 'D' ? rollDuelDeck(state.floors.length + 1, duelRoll) : undefined;
            return { ...state, move: moved, popup, duelDeck, encounter: kind === 'T' || kind === 'H' ? kind : 'E' };
        });
    }

    useEffect(() => {
        if (automatic === undefined) return;
        const timer = window.setTimeout(() => advance(automatic), 240);
        return () => window.clearTimeout(timer);
    }, [automatic, move]);

    useLayoutEffect(() => {
        if (inEvent) {
            if (!leavingEvent) (popup === 'T' ? traderTitle.current : eventResult ? outcome.current : eventTitle.current)?.focus();
            wasEvent.current = true;
        } else if (popup === 'D') {
            dialog.current?.showModal();
        } else if (!popup) {
            const restoreFocus = wasEvent.current || dialog.current?.open;
            if (dialog.current?.open) dialog.current.close();
            if (restoreFocus) rollButton.current?.focus({ preventScroll: true });
            wasEvent.current = false;
        }
    }, [popup, inEvent, leavingEvent, eventResult]);

    useLayoutEffect(() => {
        if (!arrivingAtEvent && !leavingEvent && !returningToMap) return;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const nextPopup = leavingEvent && !reducedMotion ? 'event-return' : '';
        const finishTransition = () => setRun(state => state.popup === popup
            ? { ...state, popup: arrivingAtEvent ? state.encounter : nextPopup, eventResult: null, recovered: null }
            : state);
        if (reducedMotion) {
            finishTransition();
            return;
        }
        const timer = window.setTimeout(finishTransition, arrivingAtEvent ? 380 : leavingEvent ? 200 : 260);
        return () => window.clearTimeout(timer);
    }, [popup, arrivingAtEvent, leavingEvent, returningToMap]);

    useEffect(() => {
        const amount = run.lp - lastLp.current;
        lastLp.current = run.lp;
        if (!amount) return;
        setLpChange(change => ({ amount, key: change.key + 1 }));
        const timer = window.setTimeout(() => setLpChange(change => ({ ...change, amount: 0 })), 1400);
        return () => window.clearTimeout(timer);
    }, [run.lp]);

    useEffect(() => {
        if (!run.rolling) return;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const timer = window.setTimeout(() => setRun(state => ({
            ...state, rolling: 0, move: { ...state.move, roll: state.rolling, remaining: state.rolling },
        })), reduced ? 0 : 760);
        return () => window.clearTimeout(timer);
    }, [run.rolling]);

    function roll(customSteps?: number) {
        if (customSteps !== undefined && (!Number.isSafeInteger(customSteps) || customSteps < 1)) return;
        const dieRoll = customSteps === undefined ? 1 + Math.floor(Math.random() * 6) : 0;
        setRun(state => {
            if (state.popup || state.move.remaining || state.rolling) return state;
            if (customSteps === undefined) return { ...state, turns: state.turns + 1, rolling: dieRoll };
            return { ...state, move: { ...state.move, remaining: customSteps } };
        });
    }

    const reset = () => setRun(initialRun());
    const leaveEvent = () => setRun(state => state.popup === 'T'
        ? { ...state, popup: 'event-departure', cleared: new Set(state.cleared).add(state.move.position) }
        : (state.popup === 'E' && state.eventResult) || (state.popup === 'H' && state.recovered !== null)
            ? { ...state, popup: 'event-departure' } : state);
    const exfil = () => setRun(state => state.popup === 'Z' ? { ...state, exfiled: true } : state);
    const pressOn = () => setRun(state => state.popup === 'Z' && !state.exfiled
        ? { ...state, ...newFloor(), floorStart: floorStart(state), popup: 'event-departure' } : state);
    const leaveResults = () => setRun(state => {
        if (state.popup !== 'R') return state;
        const floors = [...state.floors, state.move.known.size];
        return floors.length % exfilEvery === 0 ? { ...state, floors, popup: 'event-arrival', encounter: 'Z' }
            : { ...state, ...newFloor(), floors, floorStart: floorStart(state) };
    });
    const obtained = Object.entries(run.pool).flatMap(([id, count]) => {
        const card = cardRegistry.getCard(id);
        return card ? Array.from({ length: Number(count) - (run.starterPool[id] ?? 0) }, () => card) : [];
    });
    const recover = () => setRun(state => {
        if (state.popup !== 'H' || state.recovered !== null) return state;
        const recovered = Math.min(maxLP - state.lp, maxLP / 4);
        return { ...state, lp: state.lp + recovered, recovered, cleared: new Set(state.cleared).add(state.move.position) };
    });
    const buy = (item: number) => setRun(state => {
        if (state.sold.has(item)) return state;
        const card = state.stock[item];
        const pool = card ? { ...state.pool, [card.id]: (state.pool[card.id] ?? 0) + 1 } : state.pool;
        return { ...state, pool, sold: new Set(state.sold).add(item) };
    });
    function chooseEvent(choice: EventChoice) {
        setRun(state => {
            if (state.popup !== 'E' || state.eventResult) return state;
            const restored = Math.min(choice.healing, maxLP - state.lp);
            return {
                ...state, lp: state.lp + restored, cleared: new Set(state.cleared).add(state.move.position),
                eventResult: { choice, restored },
            };
        });
    }
    const win = () => setRun(run.lp <= damage ? initialRun() : {
        ...run, lp: run.lp - damage, duels: run.duels + 1, cleared: new Set(cleared).add(move.position), popup: '',
    });

    const eventTransition = arrivingAtEvent ? 'arrival' : leavingEvent ? 'departure' : returningToMap ? 'return' : undefined;
    const player = mapPosition(move.position);
    const playerX = player.column * 100 / width;
    const playerY = player.row * 100 / height;

    return <section className="expedition">
        <h2 className="expedition__heading">Expeditions</h2>
        <div className="expedition__playbox" data-event-transition={eventTransition}>
            <header className="expedition__hud" hidden={covered}>
                <div className="expedition__floor-stack">
                    <div className="expedition__floor">
                        <strong>Floor {run.floors.length + 1}</strong>
                        <span>{move.known.size} / {spaces.length} revealed</span>
                        <div className="expedition__floor-bar" aria-hidden="true">
                            <i style={{ width: `${move.known.size * 100 / spaces.length}%` }} />
                        </div>
                    </div>
                    <button type="button" className="expedition__floors-button" data-sound="select-small"
                        disabled={!!popup} onClick={() => setJourneyOpen(true)}>Floors</button>
                </div>
            </header>
            <footer className="expedition__roll" hidden={covered}>
                <div className="expedition__dock">
                    <button type="button" ref={rollButton} className="deck-primary expedition__roll-die"
                        data-sound="select" disabled={rollUnavailable} onClick={() => roll()}>
                        <Die value={run.rolling || move.roll} turns={run.turns} />
                        <span>Roll D6</span>
                    </button>
                    <div className="expedition__steps" role="status">
                        {move.remaining > 0 && <><strong key={move.remaining}>{move.remaining}</strong><span>Steps left</span></>}
                    </div>
                </div>
                <div className="expedition__debug">
                    <form className="expedition__custom-roll" onSubmit={event => {
                        event.preventDefault();
                        const input = event.currentTarget.elements.namedItem('spaces') as HTMLInputElement;
                        roll(input.valueAsNumber);
                    }}>
                        <input className="settings-text-input" type="number" name="spaces" aria-label="Spaces to move"
                            min={1} max={Number.MAX_SAFE_INTEGER} step={1} defaultValue={1} required disabled={rollUnavailable} />
                        <button type="submit" className="deck-secondary" disabled={rollUnavailable}>Custom roll</button>
                    </form>
                    <button type="button" className="deck-secondary" onClick={reset}>Reset</button>
                </div>
            </footer>
            <div className="expedition__viewport" hidden={covered}>
                <div className="expedition__map" style={{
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
                        const links = neighbors(id).filter(next => move.known.has(next) || (!fogged && move.fog.has(next)));
                        const visibleKind = mysterySpaces.has(id) && !move.visited.has(id) ? '?' : kind;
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
                </div>
            </div>
            {inEvent && atTrader && <section className="expedition__trader" aria-labelledby="expedition-trader-title"
                onKeyDown={event => {
                    if (event.key === 'Escape') leaveEvent();
                }}>
                <div className="expedition__trader-art">
                    <h2 id="expedition-trader-title" className="expedition__trader-plate" ref={traderTitle} tabIndex={-1}>
                        <i className="fa-solid fa-store" aria-hidden="true" />{labels.T}
                    </h2>
                </div>
                <div className="expedition__counter">
                    <ul className="expedition__shelf">
                        {[...run.stock, ...traderDice].map((item, index) => {
                            const sold = run.sold.has(index);
                            const card = typeof item === 'string' ? null : item;
                            return <li key={index} className={`expedition__ware${card ? '' : ' expedition__ware--die'}`} data-sold={sold || undefined}>
                                {card
                                    ? <button type="button" className="expedition__ware-item" aria-label={`Inspect ${card.name}`}
                                        data-sound="select-small" onClick={() => setInspected(card)}>
                                        <CardDetail card={{ ...card, instanceId: `trader-${index}`, ownerId: 'trader' }} />
                                    </button>
                                    : <span className="expedition__ware-item"><Die value={5} turns={0} tone={item as string} /></span>}
                                <button type="button" className="expedition__price" disabled={sold || leavingEvent}
                                    aria-label={card ? `Buy ${card.name}` : undefined} data-sound="select" onClick={() => buy(index)}>
                                    <strong>{traderPrice}</strong><span>{sold ? 'Sold' : 'Buy'}</span>
                                </button>
                            </li>;
                        })}
                    </ul>
                    <button type="button" className="deck-primary expedition__trader-leave" data-sound="select"
                        disabled={leavingEvent} onClick={leaveEvent}>Continue</button>
                </div>
            </section>}
            {inEvent && !atTrader && <section className="expedition__event" aria-labelledby="expedition-event-title"
                onKeyDown={event => {
                    if (event.key === 'Escape') leaveEvent();
                }}>
                <header className="expedition__event-bar">
                    {run.encounter !== 'H' && run.encounter !== 'Z' && <span>{labels[run.encounter]}</span>}
                </header>
                {run.encounter === 'Z' ? <div className="expedition__event-stage">
                    <div className="expedition__event-scene">
                        <img src={ventScene} alt="" width={650} height={464} draggable={false} />
                    </div>
                    <div className="expedition__event-console">
                        <h2 id="expedition-event-title" ref={eventTitle} tabIndex={-1}>{labels.Z}</h2>
                        {run.exfiled ? <div className="expedition__event-result">
                            {obtained.length > 0 && <ul className="expedition__exfil-cards">
                                {obtained.map((card, index) => <li key={index}>
                                    <CardDetail card={{ ...card, instanceId: `exfil-${index}`, ownerId: 'expedition' }} />
                                </li>)}
                            </ul>}
                            <button type="button" className="deck-primary expedition__event-button" data-sound="select" onClick={reset}>Continue</button>
                        </div> : <div className="expedition__event-choices">
                            <button type="button" className="deck-primary expedition__event-button" data-sound="select" onClick={exfil}>Exfil</button>
                            <button type="button" className="deck-secondary expedition__event-button" data-sound="select-small"
                                disabled={leavingEvent} onClick={pressOn}>Continue</button>
                        </div>}
                    </div>
                </div> : run.encounter === 'H' ? <div className="expedition__event-stage">
                    <div className="expedition__event-scene">
                        <img src={ventScene} alt="" width={650} height={464} draggable={false} />
                    </div>
                    <div className="expedition__event-console">
                        <h2 id="expedition-event-title" ref={eventTitle} tabIndex={-1}>Safe Zone</h2>
                        <p className="expedition__safe-lp">LP <strong>{run.lp}</strong> / {maxLP}{run.recovered !== null && <em>+{run.recovered} LP</em>}</p>
                        <div className="expedition__event-choices">
                            {run.recovered === null && <button type="button" className="deck-primary expedition__event-button" data-sound="select" onClick={recover}>Recover</button>}
                            <button type="button" className="deck-secondary expedition__event-button" data-sound="select-small"
                                disabled={leavingEvent} onClick={() => setDeckView('edit')}>Edit deck</button>
                            {run.recovered !== null && <button type="button" className="deck-primary expedition__event-button" data-sound="select"
                                disabled={leavingEvent} onClick={leaveEvent}>Continue</button>}
                        </div>
                    </div>
                </div> :
                <div className="expedition__event-stage">
                    <div className="expedition__event-scene">
                        <img src={ventScene} alt="" width={650} height={464} draggable={false} />
                    </div>
                    <div className="expedition__event-console">
                        <h2 id="expedition-event-title" ref={eventTitle} tabIndex={-1}>{ventEvent.title}</h2>
                        {eventResult ? <div className="expedition__event-result">
                            <h3>{eventResult.choice.label}</h3>
                            <p ref={outcome} tabIndex={-1}>{eventResult.choice.outcome}</p>
                            <div className="expedition__event-resolution">
                                {eventResult.restored > 0 && <strong>+{eventResult.restored} LP</strong>}
                                <button type="button" className="deck-primary expedition__event-button" data-sound="select"
                                    disabled={leavingEvent} onClick={leaveEvent}>Continue</button>
                            </div>
                        </div> : <div className="expedition__event-choices">
                            {ventEvent.choices.map(choice => <button key={choice.label} type="button" className="deck-secondary expedition__event-button"
                                data-sound="select-small" onClick={() => chooseEvent(choice)}>{choice.label}</button>)}
                        </div>}
                    </div>
                </div>}
            </section>}
            {popup === 'R' && <FloorResults floor={run.floors.length + 1} lp={run.lp - run.floorStart.lp} cards={poolSize(run.pool) - run.floorStart.cards}
                duels={run.duels - run.floorStart.duels} rolls={run.turns - (run.floorStart.rolls ?? run.turns)} onContinue={leaveResults} />}
            {journeyOpen && <section className="expedition__journey" aria-labelledby="expedition-journey-title"
                onKeyDown={event => { if (event.key === 'Escape') setJourneyOpen(false); }}>
                <header className="expedition__event-bar">
                    <h2 id="expedition-journey-title">Floors</h2>
                    <button type="button" className="deck-primary expedition__journey-back" data-sound="select"
                        autoFocus onClick={() => setJourneyOpen(false)}>Back</button>
                </header>
                <JourneyMap stops={journeyStops(run.floors.length + 1)} revealed={floor => floor <= run.floors.length ? run.floors[floor - 1] : move.known.size} />
            </section>}
            <dialog className="expedition__dialog" ref={dialog} aria-labelledby="expedition-title"
                onCancel={event => event.preventDefault()}>
                <h2 id="expedition-title">{labels.D}</h2>
                {run.duelDeck && <p><strong>{run.duelDeck.name}</strong></p>}
                <p>{`Choose the duel result. A win costs ${damage} LP. A loss or reaching zero LP resets the floor.`}</p>
                <div className="expedition__actions">
                    <button className="deck-primary" onClick={win}>Win</button>
                    <button className="deck-secondary" onClick={reset}>Loss</button>
                </div>
            </dialog>
            <div className="game-corner-controls expedition__controls" hidden={covered}>
                <button data-sound="select-small" type="button" onClick={() => setAbandoning(true)} className="game-corner-button game-corner-button--primary">
                    <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-power-off" /></span>
                    <span>ABANDON</span>
                </button>
                <button data-sound="select-small" type="button" onClick={() => setDeckView('view')} className="game-corner-button game-corner-button--secondary">
                    <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-layer-group" /></span>
                    <span>DECK LIST</span>
                </button>
                <button data-sound="select-small" type="button" onClick={onBack} className="game-corner-button game-corner-button--secondary">
                    <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-gear" /></span>
                    <span>SETTINGS</span>
                </button>
            </div>
            {abandoning && <QuitDuelDialog title="Abandon expedition?" message="Your current expedition progress will be lost."
                onCancel={() => setAbandoning(false)} onConfirm={() => { setAbandoning(false); reset(); }} />}
            {popup === 'H' && run.recovered !== null && <span className="expedition__recover-glow" aria-hidden="true" />}
            <div className="expedition__lp" hidden={popup === 'H' || journeyOpen}>
                <div className="expedition__lp-meter" role="meter" aria-label="Life points"
                    aria-valuemin={0} aria-valuemax={maxLP} aria-valuenow={run.lp}>
                    <span style={{ transform: `translateX(${(run.lp / maxLP - 1) * 100}%)` }} />
                </div>
                <HealthHud player={{ id: 'expedition', lp: run.lp }} position="opponent" label="Active player life points"
                    flash={lpChange.amount < 0 ? 'damage' : lpChange.amount > 0 ? 'heal' : null} />
                <span className="health-hud__emblem health-hud__emblem--profile expedition__avatar">
                    <ProfileAvatar image={getSettings().profileImage} />
                </span>
                {lpChange.amount !== 0 && <span key={lpChange.key} className="expedition__lp-delta" data-heal={lpChange.amount > 0 || undefined}>
                    {lpChange.amount > 0 ? '+' : ''}{lpChange.amount} LP
                </span>}
            </div>
            <DeckViewModal isOpen={deckView === 'view'} onClose={() => setDeckView('')} deck={deckCards} playerName="Expedition" deckName={run.deck.name} />
            {deckView === 'edit' && <div className="expedition__deck-editor">
                <DeckCreator onBack={() => setDeckView('')} draft={{
                    deck: run.deck, pool: run.pool,
                    onDone: deck => { setRun(state => ({ ...state, deck })); setDeckView(''); },
                }} />
            </div>}
            {inspected && <CardPreview card={inspected} onClose={() => setInspected(null)} />}
        </div>
    </section>;
}
