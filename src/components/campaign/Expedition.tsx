import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import pinFrames from '../../assets/expedition-player-pin.png';
import ventScene from '../../assets/expedition-vent-scene-temp.png';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { createRuntimeDeck, isDeckPlayable, type CardPool, type SavedDeck } from '../../decks';
import { playSound } from '../../audio';
import { getSettings, saveExpeditionRun } from '../../desktop/storage';
import { createDraftStarter, draftPool } from '../../game/draftDuel';
import { getDuelReport } from '../../game/duelReport';
import {
    cardFind, cardPrice, connectionKey, DICE_ITEMS, directions, duelGlint, duelReward, EXFIL_EVERY, floorStart, initialRun,
    expeditionOpponentName, isCheckpoint, MAX_LP, neighbors, newFloor, revealFloor, rollDuelDeck, rollFaces, serializeRun, step, TRADER_ITEMS,
    type DieKind, type Expedition as ExpeditionData, type Movement, type Run, type TraderItem,
} from '../../game/expedition';
import { rarityColor } from '../../shop/PackLogic';
import type { GameState } from '../../types';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import ProfileAvatar from '../common/ProfileAvatar';
import Glint from '../common/Glint';
import DeckCreator from '../decks/DeckCreator';
import { DeckViewModal } from '../game/CollectionModals';
import DuelIntro from '../game/DuelIntro';
import GameView from '../game/GameView';
import { HealthHud } from '../game/HealthHud';
import { QuitDuelDialog, type DuelRewards } from '../game/MatchModals';
import '../shop/Shop.css';
import './Expedition.css';

const labels: Record<string, string> = {
    S: 'Start', D: 'Duel', H: 'Safe', E: 'Event', T: 'Trader', X: 'Floor Exit', Z: 'Exfil Zone', '?': '???',
};
const spaceIcons: Partial<Record<string, string>> = {
    D: 'fa-solid fa-skull-crossbones',
    H: 'expedition__aid-icon',
    E: 'fa-solid fa-circle-question',
    T: 'fa-solid fa-store',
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

const ventEvent = {
    title: 'A strange smell comes from the Vents...',
    choices: [
        { label: 'Follow the smell', outcome: 'You turn around a few corners and stumble upon a lounge, with leftover apple pie. You decide to take a rest and eat some.', healing: 10 },
        { label: 'Stay on course', outcome: 'You continue on your expedition, the smell slowly fading away.', healing: 0 },
    ],
};
type EventChoice = (typeof ventEvent.choices)[number];
export type ExpeditionResult = { outcome: 'complete' | 'extracted' | 'failed'; cards: string[]; glint: number };

function FloorResults({ floor, lp, cards, duels, rolls, glint, onContinue }: {
    floor: number; lp: number; cards: number; duels: number; rolls: number; glint: number; onContinue: () => void;
}) {
    const heading = useRef<HTMLHeadingElement>(null);
    const clearSoundPlayed = useRef(false);
    useEffect(() => {
        heading.current?.focus();
        if (!clearSoundPlayed.current) {
            clearSoundPlayed.current = true;
            playSound('high-effect');
        }
    }, []);
    const stats = [
        { label: 'Cards obtained', value: cards },
        { label: 'Duels', value: duels },
        { label: 'Dice rolled', value: rolls },
        { label: 'Net LP', value: lp > 0 ? `+${lp}` : lp, lpChange: lp > 0 ? 'gain' : lp < 0 ? 'loss' : undefined },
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
                <section className="expedition-result__hero" aria-label="Glint earned">
                    <span>Glint earned</span>
                    <strong><Glint amount={glint} /></strong>
                </section>
                <dl className="expedition-result__stats">
                    {stats.map(({ label, value, lpChange }, index) => <div key={label} style={{ '--i': index } as CSSProperties}>
                        <dt>{label}</dt><dd data-lp-change={lpChange}>{value}</dd>
                    </div>)}
                </dl>
            </div>
            <button type="button" className="expedition-result__continue" data-sound="select" onClick={onContinue}>Continue</button>
        </div>
    </main>;
}

type JourneyStop = { kind: 'S' | 'floor' | 'Z' | '?'; floor: number; state: 'done' | 'here' | 'next' };
function journeyStops(current: number, total: number, atExfil: boolean, travelling: boolean) {
    const stops: JourneyStop[] = [{ kind: 'S', floor: 0, state: 'done' }];
    for (let floor = 1; floor <= current; floor++) {
        stops.push({ kind: 'floor', floor, state: floor === current && !atExfil ? 'here' : 'done' });
        if (floor < total && floor % EXFIL_EVERY === 0) {
            stops.push({ kind: 'Z', floor, state: floor < current ? 'done' : atExfil ? 'here' : 'next' });
        }
    }
    if (current < total && (atExfil || current % EXFIL_EVERY !== 0)) {
        stops.push({ kind: travelling ? 'floor' : '?', floor: current + 1, state: 'next' });
    }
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

function JourneyMap({ stops, revealed, onArrive, compact = false }: {
    stops: JourneyStop[]; revealed: (floor: number) => { known: number; total: number } | undefined;
    onArrive?: () => void; compact?: boolean;
}) {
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
        role={compact ? 'region' : undefined} aria-labelledby={compact ? 'expedition-exfil-floors-title' : undefined}>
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

const asCard = (card: CardDefinition, key: string) => ({ ...card, instanceId: `expedition-${key}`, ownerId: 'expedition' });
function getDuelRewards(state: GameState): DuelRewards | null {
    if (state.isDraw || state.winner !== state.players[0].name) return null;
    return {
        glint: duelGlint(getDuelReport(state, 0).total),
        cards: duelReward().map((id, index) => asCard(cardRegistry.getCard(id)!, `duel-reward-${index}`)),
    };
}
const freshRoll = (move: Movement) => move.remaining > 0 && move.previous === -1;
const withoutOne = (cards: readonly string[], id: string) => cards.filter((_, index) => index !== cards.indexOf(id));
/** An extracted card leaves the run's pool, so drop any copies the deck can no longer use. */
function fitDeck(deck: SavedDeck, pool: CardPool): SavedDeck {
    const fit = (entries: SavedDeck['cards'] = []) => entries
        .map(entry => ({ ...entry, quantity: Math.min(entry.quantity, pool[entry.cardId] ?? 0) })).filter(entry => entry.quantity);
    return { ...deck, cards: fit(deck.cards), reserve: fit(deck.reserve) };
}

const dialogPopups = ['reward', 'extract'];

export default function Expedition({ expedition, deck, saved, onFinish, onSaveAndQuit }: {
    expedition: ExpeditionData; deck: SavedDeck; saved?: Run | null;
    onFinish: (result: ExpeditionResult) => void; onSaveAndQuit: () => void;
}) {
    const [run, setRun] = useState(() => saved?.popup === 'D' && !saved.duelDeck
        ? { ...saved, duelDeck: rollDuelDeck(saved.depth, Math.random()) ?? createDraftStarter() }
        : saved ?? initialRun(expedition.id, deck));
    const beginDuel = useCallback(() => setRun(state => state.popup === 'D'
        ? { ...state, popup: '', dueling: true } : state), []);
    const [error, setError] = useState('');
    const [savingRun, setSavingRun] = useState(false);
    const [inspected, setInspected] = useState<CardDefinition | null>(null);
    const [deckView, setDeckView] = useState<'' | 'view' | 'edit'>('');
    const [abandoning, setAbandoning] = useState(false);
    const [saving, setSaving] = useState(false);
    const [journeyOpen, setJourneyOpen] = useState(false);
    const [travelling, setTravelling] = useState(false);
    const [floorArrival, setFloorArrival] = useState(false);
    const deckCards = useMemo(() => createRuntimeDeck(run.deck, 'expedition'), [run.deck]);
    const { floor, move, cleared, popup, eventResult } = run;
    const { width, height, spaces } = floor;
    const dialog = useRef<HTMLDialogElement>(null);
    const rollButton = useRef<HTMLButtonElement>(null);
    const eventTitle = useRef<HTMLHeadingElement>(null);
    const traderTitle = useRef<HTMLHeadingElement>(null);
    const exfilTitle = useRef<HTMLHeadingElement>(null);
    const exfilDeckOpener = useRef<HTMLButtonElement>(null);
    const journeyTitle = useRef<HTMLHeadingElement>(null);
    const outcome = useRef<HTMLParagraphElement>(null);
    const restoreRollFocus = useRef(false);
    const lastLp = useRef(run.lp);
    const [lpChange, setLpChange] = useState({ amount: 0, key: 0 });
    const arrivingAtEvent = popup === 'event-arrival';
    const leavingEvent = popup === 'event-departure';
    const returningToMap = popup === 'event-return';
    const inEvent = popup === 'E' || popup === 'T' || popup === 'H' || leavingEvent;
    const atExfil = popup === 'Z';
    const covered = inEvent || atExfil || journeyOpen || travelling;
    const duelIntro = popup === 'D';
    const opponentName = run.duelDeck && expeditionOpponentName(run.duelDeck);
    const atTrader = run.encounter === 'T';
    const rollUnavailable = !!(popup || move.remaining || run.rolling);
    const choices = directions(floor, move);
    const automatic = choices.length === 1 && move.previous !== -1 ? choices[0] : undefined;
    const poolWith = (found: readonly string[]) => draftPool({ cards: run.startDeck.cards, reserve: run.startDeck.reserve ?? [] }, [found.map(id => ({ id }))]);
    const wallet = run.glint;
    const finalFloor = run.depth === expedition.floors;
    const revealedOnFloor = (depth: number) => run.floors[depth - 1]
        ?? (depth === run.depth ? { known: move.known.size, total: spaces.length } : undefined);
    const arriveOnRoute = useCallback(() => {
        const nextIsExfil = popup === 'R' && run.depth % EXFIL_EVERY === 0;
        setRun(state => {
            if (state.popup !== popup || state.depth !== run.depth) return state;
            const floors = state.floors.length >= state.depth ? state.floors
                : [...state.floors, { known: state.move.known.size, total: state.floor.spaces.length }];
            return nextIsExfil ? { ...state, floors, popup: 'Z', encounter: 'Z' }
                : { ...state, ...newFloor(state.depth + 1), floors, floorStart: floorStart(state) };
        });
        setFloorArrival(!nextIsExfil);
        setTravelling(false);
    }, [popup, run.depth]);

    // Extracted cards are kept whatever the outcome.
    const finish = (result: ExpeditionResult['outcome']) => onFinish(result === 'failed'
        ? { outcome: result, cards: run.extractedCards, glint: 0 }
        : { outcome: result, cards: [...run.found, ...run.extractedCards], glint: run.glint });

    // Saving at each checkpoint means closing the app keeps the run.
    const checkpoint = isCheckpoint(run);
    useEffect(() => {
        if (checkpoint) saveExpeditionRun(serializeRun(run)).catch(() => setError('Your Expedition could not be saved. Please try again.'));
    }, [run, checkpoint]);
    async function saveAndQuit() {
        setSavingRun(true);
        setError('');
        try {
            await saveExpeditionRun(serializeRun(run));
            onSaveAndQuit();
        } catch {
            setError('Your Expedition could not be saved. Please try again.');
            setSavingRun(false);
        }
    }

    function advance(next: number) {
        const duelRoll = Math.random();
        const found = cardFind();
        setRun(state => {
            const moved = step(state.floor, state.move, next);
            if (state.popup || moved === state.move) return state;
            const kind = state.floor.cells[next];
            if (moved.remaining) return { ...state, move: moved };
            if (kind === 'X') return { ...state, move: moved, popup: 'R' };
            if (state.cleared.has(next)) return { ...state, move: moved };
            if (kind === 'C') return {
                ...state, move: moved, found: [...state.found, ...found], cleared: new Set(state.cleared).add(next),
                popup: 'reward', reward: { glint: 0, cards: found },
            };
            const popup = kind === 'E' || kind === 'T' || kind === 'H' ? 'event-arrival' : kind === 'D' ? kind : '';
            const duelDeck = kind === 'D' ? rollDuelDeck(state.depth, duelRoll) ?? createDraftStarter() : undefined;
            return { ...state, move: moved, popup, duelDeck, encounter: kind === 'T' || kind === 'H' ? kind : 'E' };
        });
    }

    useEffect(() => {
        if (automatic === undefined) return;
        const timer = window.setTimeout(() => advance(automatic), 240);
        return () => window.clearTimeout(timer);
    }, [automatic, move]);

    useLayoutEffect(() => {
        if (travelling || atExfil) {
            (travelling ? journeyTitle : exfilTitle).current?.focus({ preventScroll: true });
            restoreRollFocus.current = true;
        } else if (inEvent) {
            if (!leavingEvent) (popup === 'T' ? traderTitle.current : eventResult ? outcome.current : eventTitle.current)?.focus();
            restoreRollFocus.current = true;
        } else if (duelIntro || run.dueling) {
            restoreRollFocus.current = true;
        } else if (dialogPopups.includes(popup)) {
            if (!dialog.current?.open) dialog.current?.showModal();
        } else if (!popup) {
            const restoreFocus = restoreRollFocus.current || dialog.current?.open;
            if (dialog.current?.open) dialog.current.close();
            if (restoreFocus) rollButton.current?.focus({ preventScroll: true });
            restoreRollFocus.current = false;
        }
    }, [popup, travelling, atExfil, inEvent, leavingEvent, eventResult, duelIntro, run.dueling]);

    useLayoutEffect(() => {
        if (deckView || !exfilDeckOpener.current) return;
        exfilDeckOpener.current.focus({ preventScroll: true });
        exfilDeckOpener.current = null;
    }, [deckView]);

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

    /** Double and Micro dice each spend one owned use; the D6 is free. */
    function roll(die: DieKind = 'd6', customSteps?: number) {
        if (customSteps !== undefined && (!Number.isSafeInteger(customSteps) || customSteps < 1)) return;
        const faces = rollFaces(die);
        setRun(state => {
            if (state.popup || state.move.remaining || state.rolling) return state;
            if (customSteps === undefined) {
                if (die !== 'd6' && !state.items[die]) return state;
                const items = die === 'd6' ? state.items : { ...state.items, [die]: state.items[die] - 1 };
                return { ...state, items, die, faces, turns: state.turns + 1, rolling: faces.reduce((sum, face) => sum + face) };
            }
            if (state.items.controlled) {
                const steps = Math.min(6, customSteps);
                return { ...state, turns: state.turns + 1, die: 'd6', faces: [steps], items: { ...state.items, controlled: state.items.controlled - 1 }, move: { ...state.move, roll: steps, remaining: steps } };
            }
            return import.meta.env.DEV ? { ...state, move: { ...state.move, remaining: customSteps } } : state;
        });
    }
    /** A reroll throws the same dice again. */
    function reroll() {
        setRun(state => {
            if (!state.items.reroll || !freshRoll(state.move) || state.popup) return state;
            const faces = rollFaces(state.die);
            return {
                ...state, items: { ...state.items, reroll: state.items.reroll - 1 }, turns: state.turns + 1, faces,
                rolling: faces.reduce((sum, face) => sum + face), move: { ...state.move, remaining: 0 },
            };
        });
    }
    const boost = () => setRun(state => state.items.boost && freshRoll(state.move) && !state.popup ? {
        ...state, items: { ...state.items, boost: state.items.boost - 1 }, move: { ...state.move, remaining: state.move.remaining + 1 },
    } : state);

    function finishDuel(state: GameState, rewards?: DuelRewards) {
        if (!rewards) { finish('failed'); return; }
        const { glint, cards } = rewards;
        setRun(current => current.dueling ? {
            ...current, dueling: false, duels: current.duels + 1, lp: Math.min(MAX_LP, state.players[0].lp),
            glint: current.glint + glint, earned: current.earned + glint, found: [...current.found, ...cards.map(card => card.id)],
            cleared: new Set(current.cleared).add(current.move.position), popup: '', reward: null, duelDeck: undefined,
        } : current);
    }

    /** Only Glint earned on this run can be spent. */
    const canPay = (cost: number) => run.glint >= cost;
    function buyCard(index: number) {
        const card = cardRegistry.getCard(run.stock[index])!;
        if (run.sold.has(`card-${index}`) || !canPay(cardPrice(card))) return;
        setRun(state => ({ ...state, glint: state.glint - cardPrice(card), found: [...state.found, card.id], sold: new Set(state.sold).add(`card-${index}`) }));
    }
    function buyItem(item: TraderItem) {
        if (item === 'extraction') { setRun(state => ({ ...state, popup: 'extract' })); return; }
        if (run.sold.has(item) || !canPay(TRADER_ITEMS[item].price)) return;
        setRun(state => ({
            ...state, glint: state.glint - TRADER_ITEMS[item].price, sold: new Set(state.sold).add(item),
            move: item === 'map' ? revealFloor(state.floor, state.move) : state.move,
            items: item === 'map' ? state.items : { ...state.items, [item]: state.items[item] + 1 },
        }));
    }
    const extractable = (id: string) => isDeckPlayable(fitDeck(run.deck, poolWith(withoutOne(run.found, id))));
    /** The extracted card leaves the run now and is collected when the run ends, whatever the outcome. */
    function extract(id: string) {
        if (run.extracted || !extractable(id) || !canPay(TRADER_ITEMS.extraction.price)) return;
        setRun(state => {
            const found = withoutOne(state.found, id);
            return {
                ...state, found, extracted: true, popup: 'T', glint: state.glint - TRADER_ITEMS.extraction.price,
                extractedCards: [...state.extractedCards, id], sold: new Set(state.sold).add('extraction'), deck: fitDeck(state.deck, poolWith(found)),
            };
        });
    }

    const leaveEvent = () => setRun(state => state.popup === 'T'
        ? { ...state, popup: 'event-departure', cleared: new Set(state.cleared).add(state.move.position) }
        : (state.popup === 'E' && state.eventResult) || (state.popup === 'H' && state.recovered !== null)
            ? { ...state, popup: 'event-departure' } : state);
    function leaveResults() {
        if (popup !== 'R') return;
        if (finalFloor) { finish('complete'); return; }
        setTravelling(true);
    }
    const recover = () => setRun(state => {
        if (state.popup !== 'H' || state.recovered !== null) return state;
        const recovered = Math.min(MAX_LP - state.lp, MAX_LP / 4);
        return { ...state, lp: state.lp + recovered, recovered, cleared: new Set(state.cleared).add(state.move.position) };
    });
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

    if (run.dueling && run.duelDeck) return <div className="draft-game">
        <GameView key={`${run.depth}-${move.position}`} opponentMode="ai" opponentName={opponentName} devOpponentDamage
            initialDecks={[run.deck, run.duelDeck]} startingLp={[run.lp, 400]} getRewards={getDuelRewards} onComplete={finishDuel} onQuit={() => finish('failed')}
            quitMessage="Quitting fails this Expedition. Its unsecured cards and Glint will be lost." />
    </div>;

    const eventTransition = arrivingAtEvent ? 'arrival' : leavingEvent ? 'departure' : returningToMap ? 'return' : undefined;
    const mapPosition = (id: number) => ({ column: id % width + 0.5, row: Math.floor(id / width) + 0.5 });
    const player = mapPosition(move.position);
    const playerX = player.column * 100 / width;
    const playerY = player.row * 100 / height;
    const uniqueFound = run.found.filter((id, index) => run.found.indexOf(id) === index);
    const exfilCards = atExfil && !travelling ? [...run.found, ...run.extractedCards] : [];
    // The Stash is every run card not in the deck: finds plus starting cards moved aside.
    const deckCounts = draftPool({ cards: run.deck.cards, reserve: run.deck.reserve ?? [] }, []);
    const stash = Object.entries(poolWith(run.found)).flatMap(([id, count]) => Array.from({ length: count - (deckCounts[id] ?? 0) },
        (_, copy) => asCard(cardRegistry.getCard(id)!, `stash-${id}-${copy}`)));
    const cardButton = (id: string, key: string, action?: ReactNode) => {
        const card = cardRegistry.getCard(id)!;
        return <div key={key} className="shop-result">
            <button type="button" className="shop-result__card" style={{ '--pack-color': rarityColor(card.rarity) } as CSSProperties}
                aria-label={`Inspect ${card.name}`} data-sound="select-small" onClick={() => setInspected(card)}>
                <CardDetail card={asCard(card, key)} />
            </button>
            {action}
        </div>;
    };
    const ware = (key: string, item: ReactNode, price: number, sold: boolean, onBuy: () => void, name: string, die = false) =>
        <li key={key} className={`expedition__ware${die ? ' expedition__ware--die' : ''}`} data-sold={sold || undefined}>
            {item}
            <button type="button" className="expedition__price" disabled={sold || leavingEvent || wallet < price}
                aria-label={`Buy ${name}`} data-sound="select" onClick={onBuy}>
                <strong>{price}</strong><span>{sold ? 'Sold' : 'Buy'}</span>
            </button>
        </li>;

    return <main className="entity-page campaign-expedition">
        <section className="expedition">
            <div className="expedition__playbox" data-event-transition={eventTransition}>
                <header className="expedition__hud" hidden={covered} inert={duelIntro}>
                    <h1 className="expedition__heading">{expedition.name}</h1>
                    <div className="expedition__floor">
                        <strong>Floor {run.depth}</strong>
                        <span>{move.known.size} / {spaces.length} revealed</span>
                        <div className="expedition__floor-bar" aria-hidden="true">
                            <i style={{ width: `${move.known.size * 100 / spaces.length}%` }} />
                        </div>
                    </div>
                    <p className="expedition__glint"><Glint amount={wallet} /></p>
                    <button type="button" className="expedition__floors-button" data-sound="select-small"
                        disabled={!!popup} onClick={() => setJourneyOpen(true)}>Floors</button>
                </header>
                <footer className="expedition__roll" hidden={covered} inert={duelIntro}>
                    <div className="expedition__dock">
                        <button type="button" ref={rollButton} className="deck-primary expedition__roll-die"
                            data-sound="select" disabled={rollUnavailable} onClick={() => roll()}>
                            {(run.faces.length ? run.faces : [move.roll]).map((face, index) => <Fragment key={index}><Die value={face} turns={run.turns}
                                tone={run.die === 'd6' ? undefined : TRADER_ITEMS[run.die].tone} /></Fragment>)}
                            <span>Roll D6</span>
                        </button>
                        <div className="expedition__steps" role="status">
                            {move.remaining > 0 && <><strong key={move.remaining}>{move.remaining}</strong><span>Steps left</span></>}
                        </div>
                    </div>
                    <div className="expedition__debug">
                        {(run.items.controlled > 0 || import.meta.env.DEV) && <form className="expedition__custom-roll" onSubmit={event => {
                            event.preventDefault();
                            const input = event.currentTarget.elements.namedItem('spaces') as HTMLInputElement;
                            roll('d6', input.valueAsNumber);
                        }}>
                            <input className="settings-text-input" type="number" name="spaces" aria-label="Spaces to move"
                                min={1} max={run.items.controlled ? 6 : Number.MAX_SAFE_INTEGER} step={1} defaultValue={1} required disabled={rollUnavailable} />
                            <button type="submit" className="deck-secondary" disabled={rollUnavailable}>
                                {run.items.controlled ? `${TRADER_ITEMS.controlled.label} ×${run.items.controlled}` : 'Custom roll'}</button>
                        </form>}
                        {(['reroll', 'boost'] as const).map(item => run.items[item] > 0 && <button key={item} type="button" className="deck-secondary"
                            disabled={!freshRoll(move) || !!popup || !!run.rolling} onClick={item === 'reroll' ? reroll : boost}>
                            {TRADER_ITEMS[item].label} ×{run.items[item]}</button>)}
                        {(['double', 'micro'] as const).map(item => run.items[item] > 0 && <button key={item} type="button" className="deck-secondary"
                            disabled={rollUnavailable} onClick={() => roll(item)}>{TRADER_ITEMS[item].label} ×{run.items[item]}</button>)}
                    </div>
                </footer>
                <div className="expedition__viewport" hidden={covered} inert={duelIntro}>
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
                            {run.stock.map(id => cardRegistry.getCard(id)!).map((card, index) => ware(`card-${index}`,
                                <button type="button" className="expedition__ware-item" aria-label={`Inspect ${card.name}`}
                                    data-sound="select-small" onClick={() => setInspected(card)}>
                                    <CardDetail card={asCard(card, `trader-${index}`)} />
                                </button>, cardPrice(card), run.sold.has(`card-${index}`), () => void buyCard(index), card.name))}
                            {DICE_ITEMS.map(item => ware(item,
                                <span className="expedition__ware-item" title={TRADER_ITEMS[item].label}><Die value={item === 'micro' ? 3 : 5} turns={0} tone={TRADER_ITEMS[item].tone} /></span>,
                                TRADER_ITEMS[item].price, run.sold.has(item), () => void buyItem(item), TRADER_ITEMS[item].label, true))}
                            {(['map', 'extraction'] as const).map(item => ware(item,
                                <span className="expedition__ware-item expedition__ware-service">{TRADER_ITEMS[item].label}</span>,
                                TRADER_ITEMS[item].price, run.sold.has(item) || (item === 'extraction' && !run.found.length), () => void buyItem(item), TRADER_ITEMS[item].label))}
                        </ul>
                        <div className="expedition__trader-wallet">
                            <strong><Glint amount={wallet} /></strong>
                            <button type="button" className="deck-primary expedition__trader-leave" data-sound="select"
                                disabled={leavingEvent} onClick={leaveEvent}>Continue</button>
                        </div>
                    </div>
                    {error && <p className="settings-error" role="alert">{error}</p>}
                </section>}
                {inEvent && !atTrader && <section className="expedition__event" aria-labelledby="expedition-event-title"
                    onKeyDown={event => {
                        if (event.key === 'Escape') leaveEvent();
                    }}>
                    <header className="expedition__event-bar">
                        {run.encounter !== 'H' && <span>{labels[run.encounter]}</span>}
                    </header>
                    {run.encounter === 'H' ? <div className="expedition__event-stage">
                        <div className="expedition__event-scene">
                            <img src={ventScene} alt="" width={650} height={464} draggable={false} />
                        </div>
                        <div className="expedition__event-console">
                            <h2 id="expedition-event-title" ref={eventTitle} tabIndex={-1}>Safe Zone</h2>
                            <p className="expedition__safe-lp">LP <strong>{run.lp}</strong> / {MAX_LP}{run.recovered !== null && <em>+{run.recovered} LP</em>}</p>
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
                {atExfil && !travelling && <section className="expedition__exfil" aria-labelledby="expedition-exfil-title"
                    inert={deckView === 'view'}>
                    <div className="expedition__exfil-layout">
                        <header className="expedition__exfil-header">
                            <div>
                                <h2 id="expedition-exfil-title" ref={exfilTitle} tabIndex={-1}>{labels.Z}</h2>
                                <span>Floor {run.depth}</span>
                            </div>
                            <button type="button" className="deck-secondary" data-sound="select-small"
                                aria-haspopup="dialog" onClick={event => {
                                    exfilDeckOpener.current = event.currentTarget;
                                    setDeckView('view');
                                }}>Deck List</button>
                        </header>
                        <div className="expedition__exfil-actions">
                            <div className="expedition__exfil-choice">
                                <dl id="expedition-exfil-glint"><dt>Glint</dt><dd><Glint amount={wallet} /></dd></dl>
                                <button type="button" className="deck-primary" data-sound="select"
                                    aria-describedby="expedition-exfil-glint expedition-exfil-cards-title expedition-exfil-leave-stakes"
                                    onClick={() => finish('extracted')}>Exfil</button>
                                <p id="expedition-exfil-leave-stakes">End the run and secure your finds and remaining Glint.</p>
                            </div>
                            <div className="expedition__exfil-choice">
                                <dl id="expedition-exfil-lp"><dt>LP</dt><dd>{run.lp} / {MAX_LP}</dd></dl>
                                <button type="button" className="deck-secondary" data-sound="select-small"
                                    aria-describedby="expedition-exfil-lp expedition-exfil-continue-stakes" onClick={() => setTravelling(true)}>
                                    Continue <span>Floor {run.depth + 1}</span>
                                </button>
                                <p id="expedition-exfil-continue-stakes">Push deeper. If the run fails, you lose your unsecured cards and Glint.</p>
                            </div>
                        </div>
                        <section className="expedition__exfil-floors">
                            <header>
                                <h3 id="expedition-exfil-floors-title">Floors</h3>
                                <dl>
                                    <div><dt>Duels</dt><dd>{run.duels}</dd></div>
                                    <div><dt>Dice rolled</dt><dd>{run.turns}</dd></div>
                                </dl>
                            </header>
                            <JourneyMap stops={journeyStops(run.depth, expedition.floors, true, false)}
                                revealed={revealedOnFloor} compact />
                        </section>
                        <section className="expedition__exfil-cards" aria-labelledby="expedition-exfil-cards-title">
                            <h3 id="expedition-exfil-cards-title">Cards obtained <span>{exfilCards.length}</span></h3>
                            {exfilCards.length > 0 && <ul className="shop-results__grid">
                                {exfilCards.map((id, index) => <li key={index}>{cardButton(id, `exfil-${index}`)}</li>)}
                            </ul>}
                        </section>
                    </div>
                </section>}
                {popup === 'R' && !travelling && <FloorResults floor={run.depth} lp={run.lp - run.floorStart.lp} cards={run.found.length - run.floorStart.cards}
                    duels={run.duels - run.floorStart.duels} rolls={run.turns - run.floorStart.rolls} glint={run.earned - run.floorStart.glint} onContinue={leaveResults} />}
                {(journeyOpen || travelling) && <section className="expedition__journey" aria-labelledby="expedition-journey-title"
                    onKeyDown={event => { if (!travelling && event.key === 'Escape') setJourneyOpen(false); }}>
                    <header className="expedition__event-bar">
                        <h2 id="expedition-journey-title" ref={journeyTitle} tabIndex={-1}>Floors</h2>
                        {!travelling && <button type="button" className="deck-primary expedition__journey-back" data-sound="select"
                            autoFocus onClick={() => setJourneyOpen(false)}>Back</button>}
                    </header>
                    <JourneyMap stops={journeyStops(run.depth, expedition.floors, atExfil, travelling)} onArrive={travelling ? arriveOnRoute : undefined}
                        revealed={revealedOnFloor} />
                </section>}
                {floorArrival && <span className="expedition__floor-arrival" aria-hidden="true" onAnimationEnd={() => setFloorArrival(false)} />}
                <dialog className={`expedition__dialog${popup === 'reward' || popup === 'extract' ? ' expedition__dialog--cards' : ''}`} ref={dialog}
                    aria-labelledby="expedition-title" onCancel={event => {
                        event.preventDefault();
                        if (popup === 'extract') setRun(state => ({ ...state, popup: 'T' }));
                    }}>
                    {popup === 'extract' && <>
                        <h2 id="expedition-title">{TRADER_ITEMS.extraction.label}</h2>
                        <div className="shop-results__grid expedition__cards">{uniqueFound.map(id => cardButton(id, id,
                            <button type="button" className="deck-primary" data-sound="select" disabled={run.extracted || wallet < TRADER_ITEMS.extraction.price || !extractable(id)}
                                onClick={() => void extract(id)}><Glint amount={TRADER_ITEMS.extraction.price} /></button>))}</div>
                        <div className="expedition__actions"><button type="button" className="deck-secondary" onClick={() => setRun(state => ({ ...state, popup: 'T' }))}>Back</button></div>
                        {error && <p className="settings-error" role="alert">{error}</p>}
                    </>}
                    {popup === 'reward' && run.reward && <>
                        <h2 id="expedition-title">{run.reward.glint || !run.reward.cards.length
                            ? <>+<Glint amount={run.reward.glint} /></> : cardRegistry.getCard(run.reward.cards[0])!.name}</h2>
                        <div className="shop-results__grid expedition__cards">{run.reward.cards.map((id, index) => cardButton(id, `reward-${index}`))}</div>
                        <div className="expedition__actions"><button type="button" className="deck-primary" data-sound="select"
                            onClick={() => setRun(state => ({ ...state, popup: '' }))}>Continue</button></div>
                    </>}
                </dialog>
                {duelIntro && run.duelDeck && opponentName && <DuelIntro overlay title={run.duelDeck.name}
                    opponent={{ name: opponentName, ai: true }} onComplete={beginDuel} />}
                <div className="game-corner-controls expedition__controls" hidden={covered} inert={duelIntro}>
                    <button data-sound="select-small" type="button" onClick={() => setAbandoning(true)} className="game-corner-button game-corner-button--primary">
                        <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-power-off" /></span>
                        <span>ABANDON</span>
                    </button>
                    <button data-sound="select-small" type="button" onClick={() => setSaving(true)} className="game-corner-button game-corner-button--secondary"
                        disabled={!!popup || !!move.remaining || !!run.rolling || savingRun}>
                        <span dir="ltr">SAVE &amp; QUIT</span>
                    </button>
                    <button data-sound="select-small" type="button" onClick={() => setDeckView('view')} className="game-corner-button game-corner-button--secondary">
                        <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-layer-group" /></span>
                        <span>DECK LIST</span>
                    </button>
                </div>
                {abandoning && <QuitDuelDialog title="Abandon expedition?" message="Your current expedition progress will be lost."
                    onCancel={() => setAbandoning(false)} onConfirm={() => finish('failed')} />}
                {saving && <QuitDuelDialog title="Save Run" cancelLabel="Return" confirmLabel="Save & Quit"
                    message="After saving your expedition progress will be halted. Any cards obtained will not be collected until the run is complete"
                    onCancel={() => setSaving(false)} onConfirm={() => { setSaving(false); void saveAndQuit(); }} />}
                {error && !atTrader && <p className="settings-error" role="alert">{error}</p>}
                {popup === 'H' && run.recovered !== null && <span className="expedition__recover-glow" aria-hidden="true" />}
                <div className="expedition__lp" hidden={popup === 'H' || atExfil || journeyOpen || travelling}>
                    <div className="expedition__lp-meter" role="meter" aria-label="Life points"
                        aria-valuemin={0} aria-valuemax={MAX_LP} aria-valuenow={run.lp}>
                        <span style={{ transform: `translateX(${(run.lp / MAX_LP - 1) * 100}%)` }} />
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
                <DeckViewModal isOpen={deckView === 'view'} focusCloseOnOpen={atExfil} onClose={() => setDeckView('')}
                    deck={deckCards} playerName="Expedition" deckName={run.deck.name} stash={stash} />
                {deckView === 'edit' && <div className="expedition__deck-editor">
                    <DeckCreator onBack={() => setDeckView('')} draft={{
                        deck: run.deck, pool: poolWith(run.found), campaign: true, starterDeck: run.startDeck, acquiredCardIds: run.found,
                        onDone: deck => { setRun(state => ({ ...state, deck })); setDeckView(''); },
                    }} />
                </div>}
                {inspected && <CardPreview card={inspected} packColor={rarityColor(inspected.rarity)} onClose={() => setInspected(null)} />}
            </div>
        </section>
    </main>;
}
