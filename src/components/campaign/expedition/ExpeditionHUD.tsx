import { Fragment } from 'react';
import type React from 'react';
import { getSettings } from '../../../desktop/storage';
import { MAX_LP, rollFaces, TRADER_ITEMS, type DieKind, type Movement, type Run } from '../../../game/expedition';
import ProfileAvatar from '../../common/ProfileAvatar';
import { HealthHud } from '../../game/HealthHud';
import { Die } from './Die';

const freshRoll = (move: Movement) => move.remaining > 0 && move.previous === -1;

export function ExpeditionHUD({ run, name, covered, duelIntro, rollButton, openJourney, setRun }: {
    run: Run; name: string; covered: boolean; duelIntro: boolean;
    rollButton: React.Ref<HTMLButtonElement>; openJourney: () => void; setRun: React.Dispatch<React.SetStateAction<Run>>;
}) {
    const { move, popup, floor: { spaces } } = run;
    const rollUnavailable = !!(popup || move.remaining || run.rolling);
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

    return <>
        <header className="expedition__hud" hidden={covered} inert={duelIntro}>
            <h1 className="expedition__heading">{name}</h1>
            <div className="expedition__floor">
                <strong>Floor {run.depth}</strong>
                <span>{move.known.size} / {spaces.length} revealed</span>
                <div className="expedition__floor-bar" aria-hidden="true">
                    <i style={{ width: `${move.known.size * 100 / spaces.length}%` }} />
                </div>
            </div>
            <button type="button" className="expedition__floors-button" data-sound="select-small"
                disabled={!!popup} onClick={openJourney}>
                <span className="game-corner-button__icon expedition__floors-icon" aria-hidden="true" />
                Floors
            </button>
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
