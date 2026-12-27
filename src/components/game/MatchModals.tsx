import React from 'react';
import { Card, CardRarity, GameState, CARD_RARITIES } from '../../types';
import { rarityColor } from '../../cards/rarity';
import { getDuelMvp } from '../../game/mvp';
import { CardDetail, ScaledCard } from '../cards/CardDetail';
import { DuelPrompt } from './DuelPrompt';
import { playRarityNote, playRarityJingle, playSound } from '../../audio';
import Glint from '../common/Glint';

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

export type DuelRewards = { glint: number; cards: Card[]; newIds?: string[] };

/** A face-down card that climbs through the rarities before it flips. */
export function RewardCard({ card, index, revealed, isNew, onReveal, onClimb }: {
    card: Card; index: number; revealed: boolean; isNew: boolean; onReveal: () => void; onClimb?: (rarity: CardRarity) => void;
}) {
    const [playing, setPlaying] = React.useState(false);
    async function reveal(button: HTMLButtonElement) {
        if (playing || revealed) return;
        setPlaying(true);
        // Mythic and Relic are both one step past Legendary here, though all three share a tier in the rules.
        const steps = [...CARD_RARITIES.slice(0, Math.min(CARD_RARITIES.indexOf(card.rarity), 5)), card.rarity];
        if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && button.animate) {
            for (const [tier, rarity] of steps.entries()) {
                onClimb?.(rarity);
                playRarityNote(tier);
                const color = rarityColor(rarity);
                const shake = 3 + tier * 1.5;
                const glow = `0 0 0 4px ${color}, 0 0 ${28 + tier * 10}px ${color}aa`;
                const pulse = button.animate([0, -1, .85, -.6, .35, 0].map((factor, beat) => ({
                    transform: `translateX(${factor * shake}px) rotate(${factor * 1.6}deg) scale(${beat === 2 ? 1.045 : 1})`,
                    boxShadow: beat === 5 ? `0 0 0 3px ${color}` : glow,
                })), { duration: 310 + tier * 35, easing: 'ease-out' });
                await pulse.finished.catch(() => {});
                if (!button.isConnected) return;
            }
        }
        playRarityJingle(steps.length - 1);
        onReveal();
    }
    return <button type="button" className="duel-mvp-stage duel-rewards__card"
        aria-label={revealed ? card.name + (isNew ? ' New!' : '') : `Reveal card ${index + 1}`}
        aria-disabled={playing || revealed || undefined} data-hidden-reward={!playing && !revealed || undefined}
        data-sound={playing || revealed ? undefined : 'select'} onClick={event => void reveal(event.currentTarget)}
        style={revealed ? { '--reward-color': rarityColor(card.rarity) } as React.CSSProperties : undefined}>
        <DuelResultCard card={revealed ? card : undefined} revealed={revealed} isNew={isNew} />
    </button>;
}

function DuelResultCard({ card, revealed, isNew }: { card?: Card; revealed: boolean; isNew?: boolean }) {
    return <div className={`duel-mvp-card ${revealed ? 'is-revealed' : ''}`}>
        <div className="duel-mvp-face duel-mvp-back" aria-hidden="true">
            <ScaledCard className="w-full h-full" baseWidth={128}><div className="card-back w-full h-full" /></ScaledCard>
        </div>
        <div className="duel-mvp-face duel-mvp-front" aria-hidden={!revealed}>
            {card && <CardDetail card={card} className="w-full h-full" />}
            {revealed && isNew && <span className="duel-rewards__new">New!</span>}
        </div>
    </div>;
}

export const WinnerModal: React.FC<{
    gameState: GameState; isDefeat?: boolean; onQuit: (rewards?: DuelRewards) => void; children?: React.ReactNode;
    getRewards?: (gameState: GameState) => DuelRewards | null;
    initialRewards?: DuelRewards;
    saving?: boolean;
    winnerIndex?: number | null; continueDisabled?: boolean;
}> = ({ gameState, isDefeat, onQuit, children, getRewards, initialRewards, saving = false, winnerIndex, continueDisabled }) => {
    const mvp = gameState.isDraw ? null : getDuelMvp(gameState, winnerIndex ?? undefined);
    isDefeat = !gameState.isDraw && isDefeat;
    const dialog = React.useRef<HTMLDivElement>(null);
    const continueButton = React.useRef<HTMLButtonElement>(null);
    const rewardTitle = React.useRef<HTMLHeadingElement>(null);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const [revealed, setRevealed] = React.useState(reducedMotion);
    const [reportVisible, setReportVisible] = React.useState(reducedMotion || !!initialRewards);
    const [rewards, setRewards] = React.useState<DuelRewards | null>(initialRewards ?? null);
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
        else if ((!children || reportVisible) && !saving) continueButton.current?.focus({ preventScroll: true });
    }, [reportVisible, saving, !!children, rewards, rewardsPending, revealedRewards.length]);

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
                        <h2 id="duel-result-title" ref={rewardTitle} tabIndex={-1}><span>+</span><Glint amount={rewards.glint} /></h2>
                    </header>
                    {rewards.cards.length > 0 && <div className="duel-rewards__cards">
                        {rewards.cards.map((card, index) => {
                            const firstCopy = revealedRewards.find(i => rewards.cards[i].id === card.id);
                            return <React.Fragment key={card.instanceId}>
                                <RewardCard card={card} index={index} revealed={revealedRewards.includes(index)}
                                    isNew={firstCopy === index && !!rewards.newIds?.includes(card.id)}
                                    onReveal={() => setRevealedRewards(current => [...current, index])} />
                            </React.Fragment>;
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
                    <p role="status">{saving ? 'Saving account XP…' : ''}</p>
                    <div><button ref={continueButton} data-sound="select" disabled={saving || continueDisabled || rewardsPending} onClick={continueResult} className="duel-result-button">Continue <i className="fa-solid fa-arrow-right" aria-hidden="true" /></button>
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
