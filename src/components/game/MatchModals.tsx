import React from 'react';
import { Card, GameState } from '../../types';
import { getDuelMvp } from '../../game/mvp';
import { CardDetail, ScaledCard } from '../cards/CardDetail';
import { DuelPrompt } from './DuelPrompt';
import { playSound } from '../../audio';

export const QuitDuelDialog: React.FC<{ onCancel: () => void; onConfirm: () => void; title?: string; message?: string; cancelLabel?: string; confirmLabel?: string }> = ({ onCancel, onConfirm, title = 'Quit this duel?', message = 'Your current duel progress will be lost. Neither player will earn XP.', cancelLabel = 'Keep Playing', confirmLabel = 'Quit Duel' }) => {
    const cancelButton = React.useRef<HTMLButtonElement>(null);
    const confirmButton = React.useRef<HTMLButtonElement>(null);

    React.useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        cancelButton.current?.focus();
        return () => previous?.focus();
    }, []);

    return (
        <div
            className="quit-duel-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="quit-duel-title"
            aria-describedby="quit-duel-description"
            onClick={onCancel}
            onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    onCancel();
                }
                if (event.key === 'Tab') {
                    event.preventDefault();
                    const next = document.activeElement === cancelButton.current ? confirmButton.current : cancelButton.current;
                    next?.focus();
                }
            }}
        >
            <div className="quit-duel-dialog__shell">
                <section className="quit-duel-dialog__panel" onClick={event => event.stopPropagation()}>
                    <header className="quit-duel-dialog__header">
                        <div className="quit-duel-dialog__icon" aria-hidden="true"><i className="fa-solid fa-power-off" /></div>
                        <h2 id="quit-duel-title">{title}</h2>
                    </header>
                    <p id="quit-duel-description">{message}</p>
                    <div className="quit-duel-dialog__actions">
                        <button data-sound="cancellation" ref={cancelButton} type="button" className="quit-duel-dialog__cancel" onClick={onCancel}>{cancelLabel}</button>
                        <button data-sound="select-small" ref={confirmButton} type="button" className="quit-duel-dialog__confirm" onClick={onConfirm}>{confirmLabel}</button>
                    </div>
                </section>
            </div>
        </div>
    );
};

export type DuelRewards = { glint: number; cards: Card[] };

function DuelResultCard({ card, revealed }: { card?: Card; revealed: boolean }) {
    return <div className={`duel-mvp-card ${revealed ? 'is-revealed' : ''}`}>
        <div className="duel-mvp-face duel-mvp-back" aria-hidden="true">
            <ScaledCard className="w-full h-full" baseWidth={128}><div className="card-back w-full h-full" /></ScaledCard>
        </div>
        <div className="duel-mvp-face duel-mvp-front" aria-hidden={!revealed}>
            {card && <CardDetail card={card} className="w-full h-full" />}
        </div>
    </div>;
}

export const WinnerModal: React.FC<{
    gameState: GameState; isDefeat?: boolean; onQuit: (rewards?: DuelRewards) => void; children?: React.ReactNode;
    getRewards?: (gameState: GameState) => DuelRewards | null;
    saving?: boolean; error?: string; onRetry?: () => void;
    winnerIndex?: number | null; continueDisabled?: boolean;
}> = ({ gameState, isDefeat, onQuit, children, getRewards, saving = false, error = '', onRetry, winnerIndex, continueDisabled }) => {
    const mvp = gameState.isDraw ? null : getDuelMvp(gameState, winnerIndex ?? undefined);
    isDefeat = !gameState.isDraw && isDefeat;
    const dialog = React.useRef<HTMLDivElement>(null);
    const continueButton = React.useRef<HTMLButtonElement>(null);
    const rewardTitle = React.useRef<HTMLHeadingElement>(null);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const [revealed, setRevealed] = React.useState(reducedMotion);
    const [reportVisible, setReportVisible] = React.useState(reducedMotion);
    const [rewards, setRewards] = React.useState<DuelRewards | null>(null);
    const [revealedRewards, setRevealedRewards] = React.useState<number[]>([]);
    const rewardsPending = !!rewards && revealedRewards.length < rewards.cards.length;
    const resultSoundPlayed = React.useRef(false);
    React.useEffect(() => {
        if (!gameState.isDraw && !resultSoundPlayed.current) {
            resultSoundPlayed.current = true;
            playSound(isDefeat ? 'defeat' : 'high-effect');
        }
        const previous = document.activeElement as HTMLElement | null;
        dialog.current?.focus();
        const timer = setTimeout(() => setRevealed(true), reducedMotion ? 0 : 1000);
        // Let the flip (850ms) and damage reveal settle before introducing the report.
        const reportTimer = setTimeout(() => setReportVisible(true), reducedMotion ? 0 : mvp ? 2700 : 1200);
        return () => { clearTimeout(timer); clearTimeout(reportTimer); previous?.focus(); };
    }, [isDefeat, gameState.isDraw, reducedMotion, !!mvp]);
    React.useEffect(() => {
        if (rewardsPending) dialog.current?.querySelector<HTMLButtonElement>('[data-hidden-reward]')?.focus({ preventScroll: true });
        else if (rewards && !rewards.cards.length) rewardTitle.current?.focus({ preventScroll: true });
        else if ((!children || reportVisible) && !saving && !error) continueButton.current?.focus({ preventScroll: true });
    }, [reportVisible, saving, error, !!children, rewards, rewardsPending, revealedRewards.length]);

    function continueResult() {
        if (rewards) { onQuit(rewards); return; }
        const next = getRewards?.(gameState);
        if (next) setRewards(next);
        else onQuit();
    }
    return (
        <div ref={dialog} tabIndex={-1} className={`duel-result ${isDefeat ? 'duel-result--defeat' : ''} ${gameState.isDraw ? 'duel-result--draw' : ''}`} role="dialog" aria-modal="true" aria-labelledby="duel-result-title" onKeyDown={event => {
            if (event.key !== 'Tab') return;
            const buttons = [...(event.currentTarget as HTMLDivElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([aria-disabled="true"])')];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            event.preventDefault();
            if (!buttons.length) dialog.current?.focus();
            else if (index < 0) buttons[event.shiftKey ? buttons.length - 1 : 0]?.focus();
            else buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
        }}>
            <div className="duel-result-vfx" aria-hidden="true">
                <div className="duel-result-ring" /><div className="duel-result-sweep" />
                {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}
            </div>
            <div className="duel-result-layout">
                {rewards ? <section className="duel-rewards">
                    <header className="duel-result-heading">
                        <h2 id="duel-result-title" ref={rewardTitle} tabIndex={-1}>+{rewards.glint.toLocaleString()} Glint</h2>
                    </header>
                    {rewards.cards.length > 0 && <div className="duel-rewards__cards">
                        {rewards.cards.map((card, index) => {
                            const faceUp = revealedRewards.includes(index);
                            return <button key={card.instanceId} type="button" className="duel-mvp-stage duel-rewards__card"
                                aria-label={faceUp ? card.name : `Reveal card ${index + 1}`} aria-disabled={faceUp || undefined}
                                data-hidden-reward={!faceUp || undefined} data-sound={faceUp ? undefined : 'select'}
                                onClick={() => setRevealedRewards(current => current.includes(index) ? current : [...current, index])}>
                                <DuelResultCard card={faceUp ? card : undefined} revealed={faceUp} />
                            </button>;
                        })}
                    </div>}
                    <span className="sr-only" role="status">{revealedRewards.map(index => rewards.cards[index].name).join(', ')}</span>
                </section> : <>
                <header className="duel-result-heading">
                    <p className="duel-result-eyebrow">Duel complete · Turn {gameState.turnNumber}</p>
                    <h2 id="duel-result-title">{gameState.isDraw ? 'Draw' : isDefeat ? 'Defeat' : 'Victory'}</h2>
                    <p className="duel-result-winner">{gameState.isDraw ? 'Both players reached 0 LP at the same time.' : `${gameState.winner} is victorious`}</p>
                    {gameState.resultReason === 'empty_deck' && <p className="duel-result-reason">A required draw could not be completed: the deck was empty.</p>}
                    {!mvp && !gameState.isDraw && <p className="duel-result-empty">No damage-dealing MVP this duel.</p>}
                </header>
                <div className={`duel-result-body ${!mvp || !children ? 'duel-result-body--single' : ''}`}>
                    {mvp && <section className="duel-result-content" aria-label={isDefeat ? 'Opponent’s MVP' : 'Duel MVP'}>
                        <p className="duel-result-label">{isDefeat ? 'Opponent’s MVP' : 'MVP'}</p>
                        <div className="duel-mvp-stage">
                            <DuelResultCard card={mvp.card} revealed={revealed} />
                        </div>
                        <div className={`duel-mvp-stats ${revealed ? 'is-revealed' : ''}`} aria-live="polite">
                            {revealed && <><h3>{mvp.card.name}</h3><p><strong>{mvp.total.toLocaleString()}</strong> damage dealt</p></>}
                        </div>
                    </section>}
                    {children && <div className="duel-result-report">{reportVisible && children}</div>}
                </div>
                </>}
                <footer className={`duel-result-footer ${!children || reportVisible ? 'is-visible' : ''}`}>
                    <p role="status">{error || (saving ? 'Saving account XP…' : '')}</p>
                    <div>{error && onRetry && <button className="deck-secondary" data-sound="select-small" onClick={onRetry}>Retry save</button>}
                        <button ref={continueButton} data-sound="select" disabled={saving || !!error || continueDisabled || rewardsPending} onClick={continueResult} className="duel-result-button">Continue <i className="fa-solid fa-arrow-right" aria-hidden="true" /></button>
                    </div>
                </footer>
            </div>
        </div>
    );
};

interface EffectModalProps {
    triggeredEffect: Card;
    canActivate: boolean;
    decline?: () => void;
    isPeekingField: boolean;
    setIsPeekingField: (peeking: boolean) => void;
    resolveEffect: (card: Card) => void;
}

export const EffectModal: React.FC<EffectModalProps> = ({ triggeredEffect, canActivate, decline, isPeekingField, setIsPeekingField, resolveEffect }) => {
    return <DuelPrompt
        ariaLabel="Summon effect prompt"
        title={<>Activate the effect of <strong>“{triggeredEffect.name}”</strong> on the field?</>}
        peeking={isPeekingField}
        setPeeking={setIsPeekingField}
        actions={[
            ...(decline ? [{ label: 'Decline', onClick: decline, variant: 'secondary' as const }] : []),
            { label: 'Activate', onClick: () => resolveEffect(triggeredEffect), variant: 'primary', disabled: !canActivate },
        ]}
    >
        <p className="duel-prompt__effect-text">{triggeredEffect.effectText}</p>
    </DuelPrompt>;
};
