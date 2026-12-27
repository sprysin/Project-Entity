import { Fragment, useId, useRef, useState } from 'react';
import type React from 'react';
import { getSettings } from '../../../desktop/storage';
import { DICE_ITEMS, MAX_LP, rollFaces, TRADER_ITEMS, type DieKind, type Movement, type Run } from '../../../game/expedition';
import ProfileAvatar from '../../common/ProfileAvatar';
import { HealthHud } from '../../game/HealthHud';
import { Die, DicePreview } from './Die';

const freshRoll = (move: Movement) => move.remaining > 0 && move.previous === -1;
type DiceSelection = 'd6' | (typeof DICE_ITEMS)[number];
const diceLabel = (die: DiceSelection) => die === 'd6' ? 'Normal dice' : TRADER_ITEMS[die].label;

export function ExpeditionHUD({ run, name, covered, duelIntro, landing, rollButton, openJourney, setRun }: {
    run: Run; name: string; covered: boolean; duelIntro: boolean; landing: boolean;
    rollButton: React.Ref<HTMLButtonElement>; openJourney: () => void; setRun: React.Dispatch<React.SetStateAction<Run>>;
}) {
    const { move, popup, floor: { spaces } } = run;
    // The move lasts until its last step has landed.
    const moving = !!(run.rolling || move.remaining || landing);
    const rollUnavailable = !!popup || moving;
    const [selection, select] = useState<DiceSelection>('d6');
    const [diceOpen, setDiceOpen] = useState(false);
    const [controlSteps, setControlSteps] = useState(1);
    // Controlled rolls are stored as a D6 so a reroll throws one; this only keeps the right dice on show.
    const [rolledControlled, setRolledControlled] = useState(false);
    const diceToggle = useRef<HTMLButtonElement>(null);
    const diceListId = useId();
    const ownedDice = DICE_ITEMS.filter(item => run.items[item] > 0);
    const selected = selection === 'd6' || run.items[selection] ? selection : 'd6';
    const afterRoll = selected === 'reroll' || selected === 'boost';
    const canUse = !popup && (afterRoll
        ? !run.rolling && freshRoll(move)
        : !rollUnavailable);
    // The rolled dice stay on show until the move ends, unless a reroll or boost is ready to use on them.
    const showingMove = moving && !(afterRoll && canUse);
    const visibleDice = !showingMove ? selected : rolledControlled ? 'controlled' : run.die;
    const showingRoll = showingMove || visibleDice === run.die;
    const displayedFaces = visibleDice === 'controlled' ? [controlSteps]
        : showingRoll && run.faces.length ? run.faces : visibleDice === 'double' ? [1, 1] : [1];
    /** Double and Micro dice each spend one owned use; the D6 is free. */
    function roll(die: DieKind | 'controlled' | 'debug', customSteps?: number) {
        if (customSteps !== undefined && (!Number.isSafeInteger(customSteps) || customSteps < 1)) return;
        const faces = die === 'debug' || die === 'controlled' ? [] : rollFaces(die);
        setRolledControlled(die === 'controlled');
        setRun(state => {
            if (state.popup || state.move.remaining || state.rolling) return state;
            if (die !== 'controlled' && die !== 'debug') {
                if (die !== 'd6' && !state.items[die]) return state;
                const items = die === 'd6' ? state.items : { ...state.items, [die]: state.items[die] - 1 };
                return { ...state, items, die, faces, turns: state.turns + 1, rolling: faces.reduce((sum, face) => sum + face) };
            }
            if (customSteps === undefined) return state;
            if (die === 'controlled') {
                if (!state.items.controlled) return state;
                const steps = Math.min(6, customSteps);
                return { ...state, turns: state.turns + 1, die: 'd6', faces: [steps], items: { ...state.items, controlled: state.items.controlled - 1 }, move: { ...state.move, roll: steps, remaining: steps } };
            }
            return import.meta.env.DEV ? { ...state, die: 'd6', faces: [], move: { ...state.move, remaining: customSteps } } : state;
        });
    }
    /** A reroll throws the same dice again. */
    function reroll() {
        setRolledControlled(false);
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

    function useSelectedDice(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canUse) return;
        setDiceOpen(false);
        if (selected === 'reroll') reroll();
        else if (selected === 'boost') boost();
        else if (selected === 'controlled') roll('controlled', controlSteps);
        else roll(selected);
        if (selected !== 'd6' && run.items[selected] === 1) select('d6');
    }

    return <>
        <header className="expedition__hud" hidden={covered} inert={duelIntro}>
            <div className="expedition__floor">
                <h1 className="expedition__heading">{name}</h1>
                <strong>Floor {run.depth}</strong>
                <span>{move.known.size} / {spaces.length} revealed</span>
                <div className="expedition__floor-bar" aria-hidden="true">
                    <i style={{ width: `${move.known.size * 100 / spaces.length}%` }} />
                </div>
                <button type="button" className="expedition__floors-button" data-sound="select-small"
                    disabled={!!popup} onClick={openJourney}>
                    <span className="game-corner-button__icon expedition__floors-icon" aria-hidden="true" />
                    Floors
                </button>
            </div>
        </header>
        <footer className="expedition__roll" hidden={covered} inert={duelIntro}>
            <div className="expedition__dock">
                {ownedDice.length > 0 && <div className="expedition__dice-picker"
                    onBlur={event => {
                        if (!event.currentTarget.contains(event.relatedTarget)) setDiceOpen(false);
                    }}
                    onKeyDown={event => {
                        if (event.key !== 'Escape' || !diceOpen) return;
                        event.stopPropagation();
                        setDiceOpen(false);
                        diceToggle.current?.focus();
                    }}>
                    <button type="button" ref={diceToggle} className="deck-secondary expedition__dice-toggle" data-sound="select-small"
                        aria-expanded={diceOpen} aria-controls={diceListId} onClick={() => setDiceOpen(open => !open)}>
                        <span aria-hidden="true" />Dice
                    </button>
                    <div id={diceListId} className="expedition__dice-list" data-open={diceOpen} inert={!diceOpen}>
                        <div className="expedition__dice-options">
                            {(['d6', ...ownedDice] as const).map(die =>
                                <button key={die} type="button" data-sound="select-small"
                                    aria-pressed={selected === die} onClick={() => {
                                        select(die);
                                        setDiceOpen(false);
                                        diceToggle.current?.focus();
                                    }}>
                                    <span className="expedition__dice-sample">
                                        <DicePreview tone={die === 'd6' ? undefined : TRADER_ITEMS[die].tone}
                                            double={die === 'double'} micro={die === 'micro'} />
                                    </span>
                                    <span>{diceLabel(die)}</span>
                                    {die !== 'd6' && <strong>×{run.items[die]}</strong>}
                                </button>)}
                        </div>
                    </div>
                </div>}
                <form className="expedition__roll-form" onSubmit={useSelectedDice}>
                    {selected === 'controlled' && canUse && !diceOpen &&
                        <fieldset className="expedition__controlled-roll" aria-label="Spaces to move">
                            {[1, 2, 3, 4, 5, 6].map(value => <label key={value}>
                                <input type="radio" name="spaces" value={value} checked={controlSteps === value}
                                    onChange={() => setControlSteps(value)} />
                                <span>{value}</span>
                            </label>)}
                        </fieldset>}
                    <button type="submit" ref={rollButton} className="deck-primary expedition__roll-die"
                        data-sound="select" disabled={!canUse} data-rolling={showingMove || undefined}>
                        {displayedFaces.map((face, index) => <Fragment key={index}><Die value={face} turns={showingRoll ? run.turns : 0}
                            tone={visibleDice === 'd6' ? undefined : TRADER_ITEMS[visibleDice].tone} micro={visibleDice === 'micro'}
                            spin={rollUnavailable ? 0 : index ? -1 : 1} /></Fragment>)}
                        <span>{showingMove ? 'Rolling...' : diceLabel(visibleDice)}</span>
                    </button>
                </form>
                <div className="expedition__steps sr-only" role="status">
                    {move.remaining > 0 && <><strong>{move.remaining}</strong><span>Steps left</span></>}
                </div>
            </div>
            {import.meta.env.DEV && <div className="expedition__debug">
                <form className="expedition__custom-roll" onSubmit={event => {
                    event.preventDefault();
                    const input = event.currentTarget.elements.namedItem('spaces') as HTMLInputElement;
                    roll('debug', input.valueAsNumber);
                }}>
                    <input className="settings-text-input" type="number" name="spaces" aria-label="Spaces to move"
                        min={1} max={Number.MAX_SAFE_INTEGER} step={1} defaultValue={1} required disabled={rollUnavailable} />
                    <button type="submit" className="deck-secondary" disabled={rollUnavailable}>Custom roll</button>
                </form>
            </div>}
        </footer>
    </>;
}

export function ExpeditionLP({ lp, hidden, lpChange }: {
    lp: number; hidden: boolean; lpChange: { amount: number; key: number };
}) {
    return <div className="expedition__lp" hidden={hidden}>
        <div className="expedition__lp-meter" role="meter" aria-label="Life points"
            aria-valuemin={0} aria-valuemax={MAX_LP} aria-valuenow={lp}>
            <span style={{ transform: `translateX(${(lp / MAX_LP - 1) * 100}%)` }} />
        </div>
        <HealthHud player={{ id: 'expedition', lp: lp }} position="opponent" label="Active player life points"
            flash={lpChange.amount < 0 ? 'damage' : lpChange.amount > 0 ? 'heal' : null} />
        <span className="health-hud__emblem health-hud__emblem--profile expedition__avatar">
            <ProfileAvatar image={getSettings().profileImage} />
        </span>
        {lpChange.amount !== 0 && <span key={lpChange.key} className="expedition__lp-delta" data-heal={lpChange.amount > 0 || undefined}>
            {lpChange.amount > 0 ? '+' : ''}{lpChange.amount} LP
        </span>}
    </div>;
}
