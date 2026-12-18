import { createElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cardRegistry, type CardDefinition } from '../../../cards/CardRegistry';
import { rarityColor } from '../../../cards/rarity';
import { createRuntimeDeck, type CardPool, type SavedDeck } from '../../../decks';
import { saveExpeditionRun } from '../../../desktop/storage';
import { createDraftStarter, draftPool } from '../../../game/draftDuel';
import { getDuelReport } from '../../../game/duelReport';
import {
    buyCard, buyItem, cardFind, directions, duelGlint, duelReward, EXFIL_EVERY, floorStart, initialRun,
    expeditionOpponent, isCheckpoint, MAX_LP, newFloor, rollDuelDeck, serializeRun, step, TRADER_ITEMS,
    type Expedition as ExpeditionData, type Run, extract, extractionPreview, runPool,
} from '../../../game/expedition';
import type { GameState } from '../../../types';
import { CardPreview } from '../../cards/CardPreview';
import Glint from '../../common/Glint';
import DeckCreator from '../../decks/DeckCreator';
import { DeckViewModal } from '../../game/CollectionModals';
import DuelIntro from '../../game/DuelIntro';
import GameView from '../../game/GameView';
import { QuitDuelDialog, type DuelRewards } from '../../game/MatchModals';
import { asCard } from './cards';
import { labels } from './labels';
import { ExpeditionBoard } from './ExpeditionBoard';
import { ExpeditionHUD, ExpeditionLP } from './ExpeditionHUD';
import type { EventChoice } from '../../../game/expedition/events';
import { Encounter } from './Encounters';
import { Exfil } from './Exfil';
import { ExpeditionCard } from './ExpeditionCard';
import type { ExpeditionFailure } from './ExpeditionFailed';
import { JourneyMap, journeyStops } from './JourneyMap';
import { Trader } from './Trader';
import { FloorResults } from './FloorResults';
import '../../shop/Shop.css';
import './Expedition.css';

export type ExpeditionResult = { cards: string[]; glint: number } & (
    { outcome: 'complete'; deck: SavedDeck }
    | { outcome: 'extracted'; deck?: never }
    | { outcome: 'failed'; deck?: never; failure: ExpeditionFailure }
);

function getDuelRewards(state: GameState, run: Run, owned: CardPool, opponentLevel: number): DuelRewards | null {
    if (state.isDraw || state.winner !== state.players[0].name) return null;
    const inventory = runPool(run);
    const ids = duelReward(opponentLevel);
    return {
        glint: duelGlint(getDuelReport(state, 0).total),
        cards: ids.map((id, index) => asCard(cardRegistry.getCard(id)!, `duel-reward-${index}`)),
        newIds: ids.filter(id => !owned[id] && !inventory[id] && !run.extractedCards.includes(id)),
    };
}

const dialogPopups = ['reward', 'extract'];

export default function Expedition({ expedition, deck, saved, owned, onFinish, onSaveAndQuit }: {
    expedition: ExpeditionData; deck: SavedDeck; saved?: Run | null; owned: CardPool;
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
    const { floor, move, popup, eventResult } = run;
    const { spaces } = floor;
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
    const opponent = run.duelDeck && expeditionOpponent(run.duelDeck);
    const atTrader = run.encounter === 'T';
    const choices = directions(floor, move);
    const automatic = choices.length === 1 && move.previous !== -1 ? choices[0] : undefined;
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
    const finish = (outcome: ExpeditionResult['outcome']) => {
        if (outcome === 'failed') {
            const { depth, duels, turns, found, glint } = run;
            const floors = run.floors.slice(0, depth - 1);
            floors[depth - 1] = { known: move.known.size, total: spaces.length };
            onFinish({
                outcome, cards: run.extractedCards, glint: 0,
                failure: { depth, duels, turns, floors, lostCards: found, lostGlint: glint },
            });
            return;
        }
        const rewards = { cards: [...run.found, ...run.extractedCards], glint: run.glint };
        onFinish(outcome === 'complete'
            ? { ...rewards, outcome, deck: { ...run.deck, id: run.startDeck.id } }
            : { ...rewards, outcome });
    };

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

    function finishDuel(state: GameState, rewards?: DuelRewards) {
        if (!rewards) { finish('failed'); return; }
        const { glint, cards } = rewards;
        setRun(current => current.dueling ? {
            ...current, dueling: false, duels: current.duels + 1, lp: Math.min(MAX_LP, state.players[0].lp),
            glint: current.glint + glint, earned: current.earned + glint, found: [...current.found, ...cards.map(card => card.id)],
            cleared: new Set(current.cleared).add(current.move.position), popup: '', reward: null, duelDeck: undefined,
        } : current);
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

    if (run.dueling && run.duelDeck && opponent) return <div className="draft-game">
        <GameView key={`${run.depth}-${move.position}`} opponentMode="ai" opponentName={opponent.name} opponentLevel={opponent.level} devOpponentDamage
            initialDecks={[run.deck, run.duelDeck]} startingLp={[run.lp, 400]} getRewards={state => getDuelRewards(state, run, owned, opponent.level)}
            onComplete={finishDuel} onQuit={() => finish('failed')}
            quitMessage="Quitting fails this Expedition. Its unsecured cards and Glint will be lost." />
    </div>;

    const eventTransition = arrivingAtEvent ? 'arrival' : leavingEvent ? 'departure' : returningToMap ? 'return' : undefined;
    const uniqueFound = [...new Set<string>(run.found)];
    // The Stash is every run card not in the deck: finds plus starting cards moved aside.
    const deckCounts = draftPool({ cards: run.deck.cards, reserve: run.deck.reserve ?? [] }, []);
    const stash = Object.entries(runPool(run)).flatMap(([id, count]) => Array.from({ length: count - (deckCounts[id] ?? 0) },
        (_, copy) => asCard(cardRegistry.getCard(id)!, `stash-${id}-${copy}`)));
    const cardButton = (id: string, key: string, action?: ReactNode) =>
        createElement(ExpeditionCard, { key, id, copyKey: key, onInspect: setInspected, action });
    return <main className="entity-page campaign-expedition">
        <section className="expedition">
            <div className="expedition__playbox" data-event-transition={eventTransition}>
                <ExpeditionHUD run={run} name={expedition.name} covered={covered} duelIntro={duelIntro}
                    rollButton={rollButton} openJourney={() => setJourneyOpen(true)} setRun={setRun} />
                <div className="expedition__viewport" hidden={covered} inert={duelIntro}>
                    <ExpeditionBoard run={run} choices={choices} automatic={automatic} advance={advance} />
                </div>
                {inEvent && atTrader && <section className="expedition__trader" aria-labelledby="expedition-trader-title"
                    onKeyDown={event => {
                        if (event.key === 'Escape') leaveEvent();
                    }}>
                    <h2 id="expedition-trader-title" className="expedition__trader-plate" ref={traderTitle} tabIndex={-1}>
                        <i className="fa-solid fa-store" aria-hidden="true" />{labels.T}
                    </h2>
                    <Trader run={run} leaving={leavingEvent} leave={leaveEvent}
                            buyCard={index => setRun(state => buyCard(state, index))} buyItem={item => setRun(state => buyItem(state, item))}
                        inspect={setInspected} canExtract={uniqueFound.some(id => extractionPreview(run, id))} />
                    {error && <p className="settings-error" role="alert">{error}</p>}
                </section>}
                {inEvent && !atTrader && <Encounter run={run} eventTitle={eventTitle} outcome={outcome}
                    leavingEvent={leavingEvent} leaveEvent={leaveEvent} recover={recover}
                    editDeck={() => setDeckView('edit')} chooseEvent={chooseEvent} />}
                {atExfil && !travelling && <Exfil run={run} owned={owned} viewing={deckView === 'view'} exfilTitle={exfilTitle}
                    openDeck={button => { exfilDeckOpener.current = button; setDeckView('view'); }}
                    extract={() => finish('extracted')} travel={() => setTravelling(true)}
                    revealedOnFloor={revealedOnFloor} cardButton={cardButton} />}
                {popup === 'R' && !travelling && <FloorResults floor={run.depth} lp={run.lp - run.floorStart.lp} cards={run.found.length - run.floorStart.cards}
                    duels={run.duels - run.floorStart.duels} rolls={run.turns - run.floorStart.rolls} glint={run.earned - run.floorStart.glint} onContinue={leaveResults} />}
                {(journeyOpen || travelling) && <section className="expedition__journey" aria-labelledby="expedition-journey-title"
                    onKeyDown={event => { if (!travelling && event.key === 'Escape') setJourneyOpen(false); }}>
                    <header className="expedition__event-bar">
                        <h2 id="expedition-journey-title" ref={journeyTitle} tabIndex={-1}>Floors</h2>
                        {!travelling && <button type="button" className="deck-primary expedition__journey-back" data-sound="select"
                            autoFocus onClick={() => setJourneyOpen(false)}>Back</button>}
                    </header>
                    <JourneyMap stops={journeyStops(run.depth, atExfil)} onArrive={travelling ? arriveOnRoute : undefined}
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
                            <button type="button" className="deck-primary" data-sound="select" disabled={wallet < TRADER_ITEMS.extraction.price || !extractionPreview(run, id)}
                                onClick={() => setRun(state => extract(state, id))}><Glint amount={TRADER_ITEMS.extraction.price} /></button>))}</div>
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
                {duelIntro && run.duelDeck && opponent && <DuelIntro overlay title={run.duelDeck.name}
                    opponent={{ ...opponent, ai: true }} onComplete={beginDuel} />}
                <div className="game-corner-controls expedition__controls" hidden={covered} inert={duelIntro}>
                    <p className="expedition__glint"><Glint amount={wallet} /></p>
                    <button data-sound="select-small" type="button" onClick={() => setAbandoning(true)} className="game-corner-button game-corner-button--primary">
                        <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-power-off" /></span>
                        <span>ABANDON</span>
                    </button>
                    <button data-sound="select-small" type="button" onClick={() => setSaving(true)} className="game-corner-button game-corner-button--secondary"
                        disabled={!!popup || !!move.remaining || !!run.rolling || savingRun}>
                        <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-power-off" /></span>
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
                <ExpeditionLP lp={run.lp} hidden={popup === 'H' || atExfil || journeyOpen || travelling} lpChange={lpChange} />
                <DeckViewModal isOpen={deckView === 'view'} focusCloseOnOpen={atExfil} onClose={() => setDeckView('')}
                    deck={deckCards} playerName="Expedition" deckName={run.deck.name} stash={stash} />
                {deckView === 'edit' && <div className="expedition__deck-editor">
                    <DeckCreator onBack={() => setDeckView('')} draft={{
                        deck: run.deck, pool: runPool(run), campaign: true, starterDeck: run.startDeck, acquiredCardIds: run.found,
                        onDone: deck => { setRun(state => ({ ...state, deck })); setDeckView(''); },
                    }} />
                </div>}
                {inspected && <CardPreview card={inspected} packColor={rarityColor(inspected.rarity)} onClose={() => setInspected(null)} />}
            </div>
        </section>
    </main>;
}
