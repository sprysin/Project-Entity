import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { isDeckPlayable, type CardPool, type SavedDeck } from '../../decks';
import { setCloseReason } from '../../desktop/lifecycle';
import { changeCampaign, getCampaign } from '../../desktop/storage';
import { draftPool } from '../../game/draftDuel';
import { getDuelReport } from '../../game/duelReport';
import {
    directions, duelGlint, duelReward, generateFloor, initialMovement, isCheckpoint, MAX_LP, neighbors, opponentDeck,
    revealFloor, step, TRADER_ITEMS, type Expedition as ExpeditionData, type Movement, type TraderItem,
} from '../../game/expedition';
import { rarityColor } from '../../shop/PackLogic';
import type { GameState } from '../../types';
import pinFrames from '../../assets/expedition-player-pin.png';
import ventScene from '../../assets/expedition-vent-scene-temp.png';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import DeckCreator from '../decks/DeckCreator';
import GameView from '../game/GameView';
import { HealthHud } from '../game/HealthHud';
import { QuitDuelDialog } from '../game/MatchModals';
import '../shop/Shop.css';
import './Expedition.css';

const labels: Record<string, string> = {
    S: 'Start', D: 'Duel', H: 'Safe', E: 'Event', T: 'Trader', X: 'Exit', '?': '???',
};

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

const ventEvent = {
    title: 'A strange smell comes from the Vents...',
    choices: [
        { label: 'Follow the smell', outcome: 'You turn around a few corners and stumble upon a lounge, with leftover apple pie. You decide to take a rest and eat some.', healing: 10 },
        { label: 'Stay on course', outcome: 'You continue on your expedition, the smell slowly fading away.', healing: 0 },
    ],
};
type EventChoice = (typeof ventEvent.choices)[number];
type EventResult = { choice: EventChoice; restored: number };
export type ExpeditionResult = { outcome: 'complete' | 'extracted' | 'failed'; cards: string[]; glint: number };

const asCard = (id: string) => ({ ...cardRegistry.getCard(id)!, instanceId: `expedition-${id}`, ownerId: 'expedition' });
const freshRoll = (move: Movement) => move.remaining > 0 && move.previous === -1;
const withoutOne = (cards: readonly string[], id: string) => cards.filter((_, index) => index !== cards.indexOf(id));
/** An extracted card leaves the run's pool, so drop any copies the deck can no longer use. */
function fitDeck(deck: SavedDeck, pool: CardPool): SavedDeck {
    const fit = (entries: SavedDeck['cards'] = []) => entries
        .map(entry => ({ ...entry, quantity: Math.min(entry.quantity, pool[entry.cardId] ?? 0) })).filter(entry => entry.quantity);
    return { ...deck, cards: fit(deck.cards), reserve: fit(deck.reserve) };
}

function enterFloor(depth: number) {
    const floor = generateFloor(depth);
    return { depth, floor, move: initialMovement(floor), cleared: new Set<number>(), stock: floor.stock, extracted: false, popup: '' };
}

function startRun(deck: SavedDeck) {
    return {
        ...enterFloor(1), lp: MAX_LP, eventResult: null as EventResult | null, turns: 0, rolling: 0,
        glint: 0, found: [] as string[], deck, items: { reroll: 0, controlled: 0 },
        reward: null as { glint: number; cards: string[] } | null, duel: null as SavedDeck | null, editing: false, abandoning: false,
    };
}

const dialogPopups = ['T', 'X', 'reward', 'extract'];

export default function Expedition({ expedition, deck, onFinish }: {
    expedition: ExpeditionData; deck: SavedDeck; onFinish: (result: ExpeditionResult) => void;
}) {
    const [run, setRun] = useState(() => startRun(deck));
    const [owned] = useState(() => getCampaign().collection);
    const [banked, setBanked] = useState(() => getCampaign().glint);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [inspected, setInspected] = useState<CardDefinition | null>(null);
    const { floor, move, cleared, popup, eventResult } = run;
    const { width, height } = floor;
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
    const choices = directions(floor, move);
    const automatic = choices.length === 1 && move.previous !== -1 ? choices[0] : undefined;
    const poolWith = (found: readonly string[]) => draftPool(owned, [found.map(id => ({ id }))]);
    const wallet = banked + run.glint;
    const onSafeSpace = floor.cells[move.position] === 'H' && !rollUnavailable;
    const finalFloor = run.depth === expedition.floors;

    const finish = (outcome: ExpeditionResult['outcome']) => onFinish(outcome === 'failed'
        ? { outcome, cards: [], glint: 0 } : { outcome, cards: run.found, glint: run.glint });

    useEffect(() => {
        setCloseReason('expedition', 'Your Expedition, its unsecured cards and its Glint will be lost.');
        return () => setCloseReason('expedition', null);
    }, []);

    function advance(next: number) {
        setRun(state => {
            const moved = step(state.floor, state.move, next);
            if (state.popup || moved === state.move) return state;
            const kind = state.floor.cells[next];
            if (moved.remaining) return { ...state, move: moved };
            if (kind === 'X') return { ...state, move: moved, popup: 'X' };
            if (state.cleared.has(next)) return { ...state, move: moved };
            if (kind === 'H') {
                return { ...state, move: moved, lp: Math.min(MAX_LP, state.lp + MAX_LP / 4), cleared: new Set(state.cleared).add(next) };
            }
            if (kind === 'D') return { ...state, move: moved, duel: opponentDeck(expedition.pack, state.depth) };
            return { ...state, move: moved, popup: kind === 'E' ? 'event-arrival' : kind === 'T' ? 'T' : '' };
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
        } else if (dialogPopups.includes(popup)) {
            if (!dialog.current?.open) dialog.current?.showModal();
        } else if (!popup) {
            const restoreFocus = wasEvent.current || dialog.current?.open;
            if (dialog.current?.open) dialog.current.close();
            if (restoreFocus) rollButton.current?.focus({ preventScroll: true });
            wasEvent.current = false;
        }
    }, [popup, inEvent, leavingEvent, eventResult, run.duel, run.editing]);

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
            if (state.items.controlled) {
                const steps = Math.min(6, customSteps);
                return { ...state, items: { ...state.items, controlled: state.items.controlled - 1 }, move: { ...state.move, roll: steps, remaining: steps } };
            }
            return import.meta.env.DEV ? { ...state, move: { ...state.move, remaining: customSteps } } : state;
        });
    }
    function reroll() {
        const dieRoll = 1 + Math.floor(Math.random() * 6);
        setRun(state => state.items.reroll && freshRoll(state.move) && !state.popup ? {
            ...state, items: { ...state.items, reroll: state.items.reroll - 1 }, turns: state.turns + 1, rolling: dieRoll,
            move: { ...state.move, remaining: 0 },
        } : state);
    }

    function finishDuel(state: GameState) {
        if (state.isDraw || state.winner !== state.players[0].name) { finish('failed'); return; }
        const glint = duelGlint(getDuelReport(state, 0).total);
        const cards = duelReward(expedition.pack);
        setRun(current => ({
            ...current, duel: null, lp: Math.min(MAX_LP, state.players[0].lp), glint: current.glint + glint,
            found: [...current.found, ...cards], cleared: new Set(current.cleared).add(current.move.position),
            popup: 'reward', reward: { glint, cards },
        }));
    }

    /** Unsecured run Glint pays first; the banked balance covers the rest. */
    async function pay(cost: number, cardIds: string[] = []) {
        const fromBank = Math.max(0, cost - run.glint);
        setBusy(true);
        setError('');
        try {
            if (fromBank || cardIds.length) await changeCampaign(-fromBank, cardIds);
            setBanked(getCampaign().glint);
            setRun(state => ({ ...state, glint: state.glint - (cost - fromBank) }));
            return true;
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'The purchase could not be saved.');
            return false;
        } finally { setBusy(false); }
    }
    async function buy(item: TraderItem, index: number) {
        if (item === 'extraction') { setRun(state => ({ ...state, popup: 'extract' })); return; }
        const position = move.position;
        if (!await pay(TRADER_ITEMS[item].price)) return;
        setRun(state => ({
            ...state,
            stock: { ...state.stock, [position]: state.stock[position].filter((_, slot) => slot !== index) },
            move: item === 'map' ? revealFloor(state.floor, state.move) : state.move,
            items: item === 'map' ? state.items : { ...state.items, [item]: state.items[item] + 1 },
        }));
    }
    const extractable = (id: string) => isDeckPlayable(fitDeck(run.deck, poolWith(withoutOne(run.found, id))));
    async function extract(id: string) {
        if (run.extracted || !extractable(id) || !await pay(TRADER_ITEMS.extraction.price, [id])) return;
        setRun(state => {
            const found = withoutOne(state.found, id);
            return { ...state, found, extracted: true, popup: 'T', deck: fitDeck(state.deck, poolWith(found)) };
        });
    }

    const close = () => { setInspected(null); setRun(state => ({ ...state, popup: '' })); };
    const descend = () => setRun(state => ({ ...state, ...enterFloor(state.depth + 1) }));
    const leaveEvent = () => setRun(state => state.popup === 'E' && state.eventResult
        ? { ...state, popup: 'event-departure' }
        : state);
    function chooseEvent(choice: EventChoice) {
        setRun(state => {
            if (state.popup !== 'E' || state.eventResult) return state;
            const restored = Math.min(choice.healing, MAX_LP - state.lp);
            return {
                ...state, lp: state.lp + restored, cleared: new Set(state.cleared).add(state.move.position),
                eventResult: { choice, restored },
            };
        });
    }

    if (run.duel) return <div className="draft-game">
        <GameView key={`${run.depth}-${move.position}`} introTitle={expedition.pack.name} opponentMode="ai"
            initialDecks={[run.deck, run.duel]} startingLp={run.lp} onComplete={finishDuel} onQuit={() => finish('failed')}
            quitMessage="Quitting fails this Expedition. Its unsecured cards and Glint will be lost." />
    </div>;
    if (run.editing) return <DeckCreator onBack={() => setRun(state => ({ ...state, editing: false }))}
        draft={{ deck: run.deck, pool: poolWith(run.found), campaign: true, onDone: deck => setRun(state => ({ ...state, deck, editing: false })) }} />;

    const eventTransition = arrivingAtEvent ? 'arrival' : leavingEvent ? 'departure' : returningToMap ? 'return' : undefined;
    const mapPosition = (id: number) => ({ column: id % width + 0.5, row: Math.floor(id / width) + 0.5 });
    const player = mapPosition(move.position);
    const playerX = player.column * 100 / width;
    const playerY = player.row * 100 / height;
    const cardButton = (id: string, index: number, action?: React.ReactNode) => <div key={`${id}-${index}`} className="shop-result">
        <button type="button" className="shop-result__card" style={{ '--pack-color': rarityColor(cardRegistry.getCard(id)!.rarity) } as React.CSSProperties}
            aria-label={`Inspect ${cardRegistry.getCard(id)!.name}`} data-sound="select-small" onClick={() => setInspected(cardRegistry.getCard(id)!)}>
            <CardDetail card={asCard(id)} />
        </button>
        {action}
    </div>;

    return <main className="entity-page campaign-expedition">
        <header className="entity-topbar"><PageBrand section={`CAMPAIGN / ${expedition.pack.name}`} />
            <BackToHubButton label="Abandon expedition" onClick={() => setRun(state => ({ ...state, abandoning: true }))} /></header>
        <section className="expedition">
            <h1 className="expedition__heading">{expedition.pack.name}</h1>
            <div className="expedition__playbox" data-event-transition={eventTransition}>
                <header className="expedition__hud" hidden={inEvent}>
                    <div className="expedition__floor">
                        <strong>Floor {run.depth} / {expedition.floors}</strong>
                        <span>{move.known.size} / {floor.spaces.length} revealed</span>
                        <progress value={move.known.size} max={floor.spaces.length} aria-hidden="true" />
                    </div>
                    <div className="expedition__floor">
                        <strong>{wallet.toLocaleString()} Glint</strong>
                        <span>{run.glint.toLocaleString()} Glint · {run.found.length} cards unsecured</span>
                    </div>
                    <div className="expedition__debug">
                        {(run.items.controlled > 0 || import.meta.env.DEV) && <form className="expedition__custom-roll" onSubmit={event => {
                            event.preventDefault();
                            const input = event.currentTarget.elements.namedItem('spaces') as HTMLInputElement;
                            roll(input.valueAsNumber);
                        }}>
                            <input className="settings-text-input" type="number" name="spaces" aria-label="Spaces to move"
                                min={1} max={run.items.controlled ? 6 : Number.MAX_SAFE_INTEGER} step={1} defaultValue={1} required disabled={rollUnavailable} />
                            <button type="submit" className="deck-secondary" disabled={rollUnavailable}>
                                {run.items.controlled ? `${TRADER_ITEMS.controlled.label} ×${run.items.controlled}` : 'Custom roll'}</button>
                        </form>}
                        {run.items.reroll > 0 && <button type="button" className="deck-secondary" disabled={!freshRoll(move) || !!popup || !!run.rolling}
                            onClick={reroll}>{TRADER_ITEMS.reroll.label} ×{run.items.reroll}</button>}
                        {onSafeSpace && <button type="button" className="deck-secondary" data-sound="select"
                            onClick={() => setRun(state => ({ ...state, editing: true }))}>Edit deck</button>}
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
                        {floor.spaces.filter(space => move.known.has(space.id) || move.fog.has(space.id)).map(({ id, kind }) => {
                            const here = id === move.position;
                            const fogged = move.fog.has(id);
                            const links = neighbors(floor, id).filter(next => move.known.has(next) || (!fogged && move.fog.has(next)));
                            const visibleKind = floor.mystery.has(id) && !move.visited.has(id) ? '?' : kind;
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
                <dialog className={`expedition__dialog${popup === 'reward' || popup === 'extract' ? ' expedition__dialog--cards' : ''}`} ref={dialog}
                    aria-labelledby="expedition-title" onCancel={event => {
                        event.preventDefault();
                        if (popup === 'extract') setRun(state => ({ ...state, popup: 'T' }));
                        else if (popup === 'T' || popup === 'X') close();
                    }}>
                    {popup === 'T' && <>
                        <h2 id="expedition-title">{labels.T}</h2>
                        <p>{wallet.toLocaleString()} Glint</p>
                        <ul className="expedition__stock">{(run.stock[move.position] ?? []).map((item, index) => {
                            const { label, price } = TRADER_ITEMS[item];
                            const unavailable = item === 'extraction' && (run.extracted || !run.found.length);
                            return <li key={item}><span>{label}</span>
                                <button type="button" className="deck-primary" data-sound="select" disabled={busy || wallet < price || unavailable}
                                    onClick={() => void buy(item, index)}>{price} Glint</button></li>;
                        })}</ul>
                        <div className="expedition__actions"><button type="button" className="deck-secondary" onClick={close}>Leave</button></div>
                    </>}
                    {popup === 'extract' && <>
                        <h2 id="expedition-title">{TRADER_ITEMS.extraction.label}</h2>
                        <div className="shop-results__grid expedition__cards">{run.found.filter((id, index) => run.found.indexOf(id) === index).map((id, index) => cardButton(id, index,
                            <button type="button" className="deck-primary" data-sound="select" disabled={busy || run.extracted || wallet < TRADER_ITEMS.extraction.price || !extractable(id)}
                                onClick={() => void extract(id)}>{TRADER_ITEMS.extraction.price} Glint</button>))}</div>
                        <div className="expedition__actions"><button type="button" className="deck-secondary" onClick={() => setRun(state => ({ ...state, popup: 'T' }))}>Back</button></div>
                    </>}
                    {popup === 'reward' && run.reward && <>
                        <h2 id="expedition-title">+{run.reward.glint.toLocaleString()} Glint</h2>
                        <div className="shop-results__grid expedition__cards">{run.reward.cards.map((id, index) => cardButton(id, index))}</div>
                        <div className="expedition__actions"><button type="button" className="deck-primary" data-sound="select" onClick={close}>Continue</button></div>
                    </>}
                    {popup === 'X' && <>
                        <h2 id="expedition-title">{labels.X}</h2>
                        <p>Floor {run.depth} / {expedition.floors}</p>
                        <div className="expedition__actions">
                            {finalFloor ? <button type="button" className="deck-primary" data-sound="select" onClick={() => finish('complete')}>Complete expedition</button>
                                : <button type="button" className="deck-primary" data-sound="select" onClick={descend}>Descend</button>}
                            {isCheckpoint(expedition, run.depth) && <button type="button" className="deck-secondary" data-sound="select" onClick={() => finish('extracted')}>Extract</button>}
                            <button type="button" className="deck-secondary" onClick={close}>Stay</button>
                        </div>
                    </>}
                    {error && <p className="settings-error" role="alert">{error}</p>}
                </dialog>
                <div className="expedition__lp"><HealthHud player={{ id: 'expedition', lp: run.lp }} flash={null} position="active" /></div>
            </div>
        </section>
        {inspected && <CardPreview card={inspected} packColor={rarityColor(inspected.rarity)} onClose={() => setInspected(null)} />}
        {run.abandoning && <QuitDuelDialog title="Abandon expedition?" message="Its unsecured cards and Glint will be lost."
            onCancel={() => setRun(state => ({ ...state, abandoning: false }))} onConfirm={() => finish('failed')} />}
    </main>;
}
