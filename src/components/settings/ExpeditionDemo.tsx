import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { directions, height, initialMovement, kindAt, mysterySpaces, neighbors, spaces, step, width } from './expeditionFloor';
import pinFrames from '../../assets/expedition-player-pin.png';
import ventScene from '../../assets/expedition-vent-scene-temp.png';
import { HealthHud } from '../game/HealthHud';
import './ExpeditionDemo.css';

const labels: Record<string, string> = {
    S: 'Start', D: 'Duel', H: 'Safe', E: 'Event', T: 'Trader', X: 'Exit', '?': '???',
};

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

function Die({ value, turns }: { value: number; turns: number }) {
    const face = faces[(value || 1) - 1];
    return <span className="expedition__die" aria-hidden="true">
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

function initialRun() {
    return {
        move: initialMovement(), lp: maxLP, cleared: new Set<number>(), popup: '',
        eventResult: null as EventResult | null, turns: 0, rolling: 0,
    };
}

export default function ExpeditionDemo() {
    const [run, setRun] = useState(initialRun);
    const { move, cleared, popup, eventResult } = run;
    const dialog = useRef<HTMLDialogElement>(null);
    const rollButton = useRef<HTMLButtonElement>(null);
    const eventTitle = useRef<HTMLHeadingElement>(null);
    const outcome = useRef<HTMLParagraphElement>(null);
    const wasEvent = useRef(false);
    const arrivingAtEvent = popup === 'event-arrival';
    const leavingEvent = popup === 'event-departure';
    const returningToMap = popup === 'event-return';
    const inEvent = popup === 'E' || leavingEvent;
    const rollUnavailable = !!(popup || move.remaining || run.rolling);
    const choices = directions(move);
    const automatic = choices.length === 1 && move.previous !== -1 ? choices[0] : undefined;

    function advance(next: number) {
        setRun(state => {
            const moved = step(state.move, next);
            if (state.popup || moved === state.move) return state;
            const kind = kindAt(next);
            if (moved.remaining) return { ...state, move: moved };
            if (kind === 'X') return initialRun();
            if (state.cleared.has(next)) return { ...state, move: moved };
            if (kind === 'H') {
                const healed = Math.min(maxLP - state.lp, maxLP / 4);
                return {
                    ...state, move: moved, lp: state.lp + healed, cleared: new Set(state.cleared).add(next),
                };
            }
            const popup = kind === 'E' ? 'event-arrival' : kind === 'D' || kind === 'T' ? kind : '';
            return { ...state, move: moved, popup };
        });
    }

    useEffect(() => {
        if (automatic === undefined) return;
        const timer = window.setTimeout(() => advance(automatic), 240);
        return () => window.clearTimeout(timer);
    }, [automatic, move]);

    useLayoutEffect(() => {
        if (inEvent) {
            if (!leavingEvent) (eventResult ? outcome.current : eventTitle.current)?.focus();
            wasEvent.current = true;
        } else if (popup === 'D' || popup === 'T') {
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
        const nextPopup = arrivingAtEvent ? 'E' : leavingEvent && !reducedMotion ? 'event-return' : '';
        const finishTransition = () => setRun(state => state.popup === popup
            ? { ...state, popup: nextPopup, eventResult: null }
            : state);
        if (reducedMotion) {
            finishTransition();
            return;
        }
        const timer = window.setTimeout(finishTransition, arrivingAtEvent ? 380 : leavingEvent ? 200 : 260);
        return () => window.clearTimeout(timer);
    }, [popup, arrivingAtEvent, leavingEvent, returningToMap]);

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
    const close = () => setRun(state => ({ ...state, popup: '' }));
    const leaveEvent = () => setRun(state => state.popup === 'E' && state.eventResult
        ? { ...state, popup: 'event-departure' }
        : state);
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
        ...run, lp: run.lp - damage, cleared: new Set(cleared).add(move.position), popup: '',
    });

    const eventTransition = arrivingAtEvent ? 'arrival' : leavingEvent ? 'departure' : returningToMap ? 'return' : undefined;
    const player = mapPosition(move.position);
    const playerX = player.column * 100 / width;
    const playerY = player.row * 100 / height;

    return <section className="expedition">
        <h2 className="expedition__heading">Expeditions</h2>
        <div className="expedition__playbox" data-event-transition={eventTransition}>
            <header className="expedition__hud" hidden={inEvent}>
                <div className="expedition__floor">
                    <strong>Floor 1</strong>
                    <span>{move.known.size} / {spaces.length} revealed</span>
                    <progress value={move.known.size} max={spaces.length} aria-hidden="true" />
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
            </header>
            <footer className="expedition__roll" hidden={inEvent}>
                <button type="button" ref={rollButton} className="deck-primary expedition__roll-die"
                    data-sound="select" disabled={rollUnavailable} onClick={() => roll()}>
                    <Die value={run.rolling || move.roll} turns={run.turns} />
                    <span>Roll D6</span>
                </button>
                <div className="expedition__steps" role="status">
                    {move.remaining > 0 && <><strong key={move.remaining}>{move.remaining}</strong><span>Steps left</span></>}
                </div>
            </footer>
            <div className="expedition__viewport" hidden={inEvent}>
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
                        const spaceName = visibleKind === '?' ? 'Mystery space' : label ?? 'Empty space';
                        const route = (next: number) => (here && choices.includes(next)) || (next === move.position && choices.includes(id));
                        return <div key={id} className={`expedition__cell${links.includes(id + 1) ? ' east' : ''}${links.includes(id + width) ? ' south' : ''}`}
                            data-east-active={route(id + 1) || undefined} data-south-active={route(id + width) || undefined}
                            data-east-fog={fogged || move.fog.has(id + 1) || undefined}
                            data-south-fog={fogged || move.fog.has(id + width) || undefined}
                            aria-hidden={fogged || undefined}
                            style={{ gridColumn: id % width + 1, gridRow: Math.floor(id / width) + 1 }}>
                            <div className="expedition__space"
                                data-fog={fogged || undefined} data-kind={fogged || isCleared ? undefined : visibleKind}
                                aria-current={here ? 'location' : undefined} title={fogged ? undefined : spaceName}>
                                <span className="expedition__tile-face">{fogged ? undefined : label}</span>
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
            {inEvent && <section className="expedition__event" aria-labelledby="expedition-event-title"
                onKeyDown={event => {
                    if (event.key === 'Escape' && eventResult) leaveEvent();
                }}>
                <header className="expedition__event-bar">
                    <span>{labels.E}</span>
                </header>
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
                </div>
            </section>}
            <dialog className="expedition__dialog" ref={dialog} aria-labelledby="expedition-title"
                onCancel={event => {
                    event.preventDefault();
                    if (popup === 'T') close();
                }}>
                <h2 id="expedition-title">{labels[popup]}</h2>
                <p>{popup === 'D'
                    ? `Choose the duel result. A win costs ${damage} LP. A loss or reaching zero LP resets the floor.`
                    : 'Trading is unavailable on this test floor.'}</p>
                <div className="expedition__actions">
                    {popup === 'D' ? <>
                        <button className="deck-primary" onClick={win}>Win</button>
                        <button className="deck-secondary" onClick={reset}>Loss</button>
                    </> : <button className="deck-primary" onClick={close}>Continue</button>}
                </div>
            </dialog>
            <div className="expedition__lp"><HealthHud player={{ id: 'expedition', lp: run.lp }} flash={null} position="active" /></div>
        </div>
    </section>;
}
