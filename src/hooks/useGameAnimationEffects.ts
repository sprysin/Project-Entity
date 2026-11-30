import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import { GameState, Phase } from '../types';
import type { useAnimations } from './useAnimations';
import { useManagedTimeout } from './useManagedTimeout';
import { applySystemCommand } from '../game/engine';
import { pendingDrawCount } from '../game/phases';
import { playSound } from '../audio';
import { isAwaitingDecision } from '../game/decisions';

type AnimationController = ReturnType<typeof useAnimations>;

/** Synchronizes visual-only timers and counters with committed game state. */
export const useGameAnimationEffects = (
    gameState: GameState | null,
    setGameState: Dispatch<SetStateAction<GameState | null>>,
    animations: AnimationController,
    nextPhase: () => void,
    effectDecisionPending = false,
    remote = false
) => {
    const schedule = useManagedTimeout();
    const previousTurn = useRef<number | null>(null);
    const soundedAttack = useRef<GameState['deferredAction']>();
    const previousDamageCount = useRef(0);
    const presentedTargets = useRef<{ duelId?: string; count: number }>({ count: 0 });

    useEffect(() => {
        const events = gameState?.targetEvents ?? [];
        const previous = presentedTargets.current;
        const start = previous.duelId === gameState?.duelId && previous.count <= events.length ? previous.count : 0;
        presentedTargets.current = { duelId: gameState?.duelId, count: events.length };
        if (typeof document === 'undefined') return;
        for (const target of events.slice(start)) {
            const key = target.type === 'land' ? 'land' : `${target.playerIndex}-${target.type}-${target.index}`;
            const element = animations.zoneRefs.current.get(key);
            if (!element) continue;
            const marker = document.createElement('div');
            marker.className = 'effect-marker effect-target';
            element.appendChild(marker);
            schedule(() => marker.remove(), 850);
        }
    }, [gameState?.duelId, gameState?.targetEvents, schedule]);

    useEffect(() => {
        const coin = gameState?.openingCoin;
        if (!coin) return;
        // Match the button highlight keyframes in GameView.css (2.8 seconds).
        const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const delays = coin.stage === 'flipping' ? [0]
            : !coin.aiOrder ? [] : reducedMotion ? [0] : [0, 224, 504, 840, 1316, 1960, 2800];
        const timers = delays.map(delay => setTimeout(() => playSound(coin.stage === 'flipping' ? 'draw-tick' : 'toggle'), delay));
        return () => timers.forEach(clearTimeout);
    }, [gameState?.openingCoin?.stage, gameState?.openingCoin?.aiOrder]);

    useEffect(() => {
        const attack = gameState?.deferredAction;
        if (attack?.kind !== 'attack') {
            soundedAttack.current = undefined;
            return;
        }
        if (soundedAttack.current?.kind === 'attack'
            && soundedAttack.current.attackerId === attack.attackerId
            && soundedAttack.current.targetId === attack.targetId) return;
        soundedAttack.current = attack;
        if (attack.targetId === 'direct') {
            playSound('draw-tick');
            schedule(() => playSound('draw-tick'), 180);
        }
    }, [gameState?.deferredAction, schedule]);

    useEffect(() => {
        if (!gameState) return;
        gameState.players.forEach((player, index) => {
            if (player.discard.length > animations.prevDiscardLengths.current[index]) {
                animations.setDiscardFlash(previous => { const next = [...previous] as [boolean, boolean]; next[index] = true; return next; });
                schedule(() => animations.setDiscardFlash(previous => { const next = [...previous] as [boolean, boolean]; next[index] = false; return next; }), 800);
            }
            animations.prevDiscardLengths.current[index] = player.discard.length;
            if (player.void.length > animations.prevVoidLengths.current[index]) {
                playSound('to-the-void');
                animations.setVoidFlash(previous => { const next = [...previous] as [boolean, boolean]; next[index] = true; return next; });
                schedule(() => animations.setVoidFlash(previous => { const next = [...previous] as [boolean, boolean]; next[index] = false; return next; }), 800);
            }
            animations.prevVoidLengths.current[index] = player.void.length;
        });
    }, [gameState?.players, schedule]);

    useEffect(() => {
        if (!gameState) return;
        const newDamage = gameState.damageEvents?.slice(previousDamageCount.current) ?? [];
        previousDamageCount.current = gameState.damageEvents?.length ?? 0;
        gameState.players.forEach((player, index) => {
            const previousLp = animations.lastLp.current[index];
            if (player.lp !== previousLp) {
                const difference = player.lp - previousLp;
                playSound(difference > 0 ? 'lp-gain' : 'lp-loss');
                const battleDamage = newDamage.some(event => event.kind === 'battle' && 1 - event.playerIndex === index);
                animations.queueFloatingText({ text: difference > 0 ? `+${difference}` : `${difference}`,
                    type: difference > 0 ? 'heal' : battleDamage ? 'damage' : 'effect', playerIndex: index });
                animations.lastLp.current[index] = player.lp;
                const flash = difference > 0 ? 'heal' : 'damage';
                animations.setLpFlash(previous => { const next = [...previous] as [string | null, string | null]; next[index] = flash; return next; });
                schedule(() => animations.setLpFlash(previous => { const next = [...previous] as [string | null, string | null]; next[index] = null; return next; }), 800);
            }
        });
    }, [gameState?.players[0]?.lp, gameState?.players[1]?.lp, gameState?.damageEvents, schedule]);

    useEffect(() => {
        if (!remote || !gameState || gameState.openingCoin) return;
        animations.setPhaseFlash(gameState.currentPhase);
        const timer = setTimeout(() => animations.setPhaseFlash(null), 1000);
        return () => clearTimeout(timer);
    }, [remote, gameState?.openingCoin?.stage, gameState?.turnNumber, gameState?.currentPhase]);

    useEffect(() => {
        if (!gameState) {
            previousTurn.current = null;
            return;
        }

        if (gameState.openingCoin) return;
        const phase = gameState.currentPhase;
        if (previousTurn.current !== gameState.turnNumber) playSound('turn-change');
        previousTurn.current = gameState.turnNumber;

        if (remote) return;
        if (gameState.winner || gameState.response || gameState.resolvingChain || effectDecisionPending || isAwaitingDecision(gameState)) return;
        const timers: ReturnType<typeof setTimeout>[] = [];
        const later = (callback: () => void, delay: number) => timers.push(setTimeout(callback, delay));
        const turn = gameState.turnNumber;

        if (phase === Phase.DRAW) {
            // Resuming after the post-draw response must not replay the draw delay.
            if (gameState.drawProgress?.turn === turn && !gameState.drawProgress.remaining) {
                later(nextPhase, 0);
                return () => timers.forEach(clearTimeout);
            }
            animations.setTurnFlash('TURN CHANGE');
            later(() => animations.setTurnFlash(null), 1500);
            later(() => animations.setPhaseFlash(Phase.DRAW), 1200);
            const count = pendingDrawCount(gameState);
            if (!count) setGameState(previous => previous ? applySystemCommand(previous, { type: 'draw' }).state : previous);
            for (let index = 0; index < count; index++) {
                later(() => setGameState(previous => {
                    if (!previous || previous.winner || previous.turnNumber !== turn || previous.currentPhase !== Phase.DRAW) return previous;
                    return applySystemCommand(previous, { type: 'draw' }).state;
                }), (index + 1) * 300);
            }
            later(nextPhase, Math.max(1700, count * 300 + 500));
        } else if (phase === Phase.STANDBY || phase === Phase.END) {
            animations.setPhaseFlash(phase);
            later(nextPhase, 1200);
        } else {
            animations.setPhaseFlash(phase);
        }
        return () => timers.forEach(clearTimeout);
    }, [gameState?.openingCoin?.stage, gameState?.currentPhase, gameState?.activePlayerIndex, gameState?.turnNumber, gameState?.winner, !!gameState?.response, !!gameState?.resolvingChain, gameState ? isAwaitingDecision(gameState) : false, effectDecisionPending, nextPhase, setGameState, remote]);
};
