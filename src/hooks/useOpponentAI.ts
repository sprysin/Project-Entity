import { isLand } from '../game/field';
import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import { Card, GameState, Phase } from '../types';
import { chooseAIAction, hasWorthwhileAttack, observeGame, simulateSummon, updateKnownCards } from '../game/opponentAI';
import { applyCommand } from '../game/engine';
import type { useEffectResolution } from './useEffectResolution';
import { isDrawingForTurn } from '../game/phases';

export function useOpponentAI({ gameState, setGameState, enabled, responsesOnly = false, busy, nextPhase, skipToEndPhase, requestAttack, resolveEffect }: {
    gameState: GameState | null; setGameState: Dispatch<SetStateAction<GameState | null>>; enabled: boolean; busy: boolean;
    responsesOnly?: boolean;
    nextPhase: () => void; skipToEndPhase: () => void; requestAttack: (index: number, target: number | 'direct') => void;
    resolveEffect: ReturnType<typeof useEffectResolution>['resolveEffect'];
}) {
    const knownCards = useRef(new Map<string, Card>());
    const lastTurn = useRef(0);
    const moves = useRef({ turn: 0, count: 0 });
    // Animation renders update handlers without restarting a pending decision timer.
    const handlers = useRef({ nextPhase, skipToEndPhase, requestAttack, resolveEffect });
    handlers.current = { nextPhase, skipToEndPhase, requestAttack, resolveEffect };
    useEffect(() => {
        const choice = gameState?.pendingDestructionSubstitute;
        if (!enabled || !gameState || choice?.playerIndex !== 1) return;
        const value = (card: Card) => Math.max(card.atk, card.def);
        const cheapest = [...choice.candidates].sort((a, b) => value(a) - value(b))[0];
        const cardId = choice.controllerIndex === 1 && cheapest && value(cheapest) <= value(choice.protectedCard)
            ? cheapest.instanceId : null;
        setGameState(previous => previous === gameState
            ? applyCommand(previous, 1, { type: 'destructionSubstitute', cardId }).state : previous);
    }, [enabled, gameState, setGameState]);
    useEffect(() => {
        if (!enabled || !gameState) { knownCards.current.clear(); lastTurn.current = 0; return; }
        if (gameState.turnNumber < lastTurn.current) knownCards.current.clear();
        lastTurn.current = gameState.turnNumber;
        updateKnownCards(gameState, 1, knownCards.current);
    }, [enabled, gameState]);
    useEffect(() => {
        if (gameState?.pendingDestructionSubstitute) return;
        if (!enabled || !gameState || gameState.drawnBombs?.length || isDrawingForTurn(gameState) || gameState.pendingResponse && !gameState.response || gameState.openingCoin || gameState.winner || busy || gameState.pendingVoidReturns?.length || gameState.pendingVoidSelections?.length || gameState.response?.ready || gameState.resolvingChain) return;
        if (gameState.response ? gameState.response.priority !== 1 : gameState.activePlayerIndex !== 1) return;
        if (!gameState.response && ![Phase.MAIN1, Phase.MAIN2, Phase.BATTLE].includes(gameState.currentPhase)) return;
        const timer = setTimeout(() => {
            const { nextPhase, skipToEndPhase, requestAttack, resolveEffect } = handlers.current;
            if (responsesOnly && !gameState.response) {
                if (gameState.attackReplay) setGameState(prev => prev === gameState
                    ? applyCommand(prev, 1, { type: 'attackReplay', retry: false }).state : prev);
                else skipToEndPhase();
                return;
            }
            const observation = observeGame(gameState, 1, knownCards.current);
            if (gameState.attackReplay) {
                const retry = applyCommand(gameState, 1, { type: 'attackReplay', retry: true }).state;
                const action = chooseAIAction(observeGame(retry, 1, knownCards.current), 1);
                setGameState(prev => prev === gameState ? action.kind === 'attack'
                    ? applyCommand(retry, 1, { type: 'attack', attackerIndex: action.index, targetIndex: action.target }).state
                    : applyCommand(gameState, 1, { type: 'attackReplay', retry: false }).state : prev);
                return;
            }
            if (moves.current.turn !== gameState.turnNumber) moves.current = { turn: gameState.turnNumber, count: 0 };
            const action = chooseAIAction(observation, 1);
            if (moves.current.count++ > 70 && !gameState.response) { nextPhase(); return; }
            if (action.kind === 'pass') {
                if (gameState.response) setGameState(prev => prev ? applyCommand(prev, 1, { type: 'pass' }).state : prev);
                else if (gameState.currentPhase === Phase.BATTLE || gameState.currentPhase === Phase.MAIN1
                    && !hasWorthwhileAttack(observation, 1)) skipToEndPhase();
                else nextPhase();
            } else if (action.kind === 'attack') requestAttack(action.index, action.target);
            else if (action.kind === 'summon') {
                setGameState(prev => prev ? simulateSummon(prev, action.card, action.hidden, action.tributes) : prev);
            } else if (action.kind === 'position') {
                setGameState(prev => prev ? applyCommand(prev, 1, { type: 'position', index: action.index }).state : prev);
            } else if (action.kind === 'mergeSummon') {
                setGameState(prev => prev ? applyCommand(prev, 1, action.command).state : prev);
            } else if (action.kind === 'set' || action.kind === 'effect' && action.fromHand) {
                setGameState(prev => {
                    if (!prev) return prev;
                    const card = action.kind === 'set' ? action.card : action.context.card;
                    const next = applyCommand(prev, 1, { type: 'play', cardId: card.instanceId, set: action.kind === 'set', slot: prev.players[1].actionZones.indexOf(null) }).state;
                    if (next === prev || action.kind === 'set' || isLand(card)) return next;
                    const context = { ...action.context, deckIndex: action.deckId ? next.players[1].deck.findIndex(c => c.instanceId === action.deckId) : undefined };
                    return applyCommand(next, 1, { type: 'activate', context, trigger: action.trigger }).state;
                });
            } else if (action.kind === 'effect') {
                const c = action.context;
                const deckIndex = action.deckId ? gameState.players[1].deck.findIndex(card => card.instanceId === action.deckId) : undefined;
                // A human opponent chooses which of their cards Glass Witch reveals.
                resolveEffect(c.card, c.target, c.discardIndex, c.handIndex, deckIndex, action.trigger, c.tributeIndices, c.targets, undefined, c.shuffleCardIds, c.pawnPlacement, c.effectId, c.reserveIndex, c.materialIds, c.pawnPlacements, c.discardCardIds, c.handSelectionId);
            }
        }, gameState.response ? 0 : 350);
        return () => clearTimeout(timer);
    }, [gameState, enabled, responsesOnly, busy, setGameState]);
}
