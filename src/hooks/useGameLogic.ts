import { isLand } from '../game/field';
import { checkVictory } from '../game/finishEffect';
import { handSummonCandidates } from '../game/summonReactions';
import { chooseAIAction, chooseAIHandSummon, observeGame } from '../game/opponentAI';
import { canTribute, isContract, isMandatoryReaction } from '../game/cardHelpers';
import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import {
    GameState, Card, Position, Phase, CardSelectionRequest, PlaytestDebugSettings,
    EffectTrigger, HandSelectionRequest, OpponentMode, TargetSelectMode, TargetSelectPosition,
    TargetSelectScope, TargetSelectType, TributeSelectionRequest, PeekSelectionRequest, ShuffleSelectionRequest
} from '../types';
import { effectChoices, fieldActivations, resolveChainStep, startPendingResponse, startPendingTriggers } from '../game/chains';
import { ATTACK_APPROACH_MS, attackStep, isAttackStrike, shouldPromptResponse } from '../game/responseTiming';
import { applyCommand, applySystemCommand, canMergeSummon, canPlayCard as engineCanPlayCard, createGame } from '../game/engine';
import { mergeMaterialSets } from '../game/mergeSummons';
import { useOpponentAI } from './useOpponentAI';
import { END_TURN_HAND_LIMIT, isDrawingForTurn } from '../game/phases';
import { isAwaitingDecision } from '../game/decisions';
import { readyEvolution } from '../game/evolutionSummons';
import { createDeck, createReserve } from '../constants';
import { useAnimations } from './useAnimations';
import { useCardMotion } from './useCardMotion';
import { useEffectResolution } from './useEffectResolution';
import { useCardActions } from './useCardActions';
import { useGameAnimationEffects } from './useGameAnimationEffects';
import '../cards/pawns';
import '../cards/actions';
import '../cards/conditions';
import { createRuntimeDeck, createRuntimeReserve, SavedDeck } from '../decks';
import { useManagedTimeout } from './useManagedTimeout';
import { getActivationPopupMode, getSettings, saveActivationPopupMode } from '../desktop/storage';
import { showMessage } from '../desktop/files';
import type { OnlineCommand, RemoteDuel } from '../multiplayer/protocol';

export const useGameLogic = (initialDecks: [SavedDeck | null, SavedDeck | null] = [null, null], opponentMode: OpponentMode = 'self', debugSettings: PlaytestDebugSettings = {}, incomingRemote?: RemoteDuel, createInitialState?: () => GameState, startingLp: [number, number] = [800, 800], opponentName?: string, aiDeckMinimumSize?: number) => {
    // Core Game State
    const [localGame, setGameState] = useState<GameState | null>(null);
    const incomingView = incomingRemote?.view;
    const [remoteView, setRemoteView] = useState(incomingView);
    const remote = incomingRemote && remoteView ? { ...incomingRemote, view: remoteView } : incomingRemote;
    const remoteStrikeAt = useRef(performance.now());
    const queuedImpact = useRef<RemoteDuel['view']>();
    const gameState = remote?.view.game ?? localGame;
    const online = !!remote;
    const submit = (command: OnlineCommand, actor: (state: GameState) => number = state => state.activePlayerIndex) => {
        if (remote) {
            if (!remote.blocked && gameState && actor(gameState) === remote.seat) remote.send({ type: 'command', command });
        } else setGameState(previous => previous ? applyCommand(previous, actor(previous), command).state : previous);
    };
    const [startingHandGame, setStartingHandGame] = useState<GameState | null>(null);

    // Selection States
    const [selectedHandIndex, setSelectedHandIndex] = useState<number | null>(null);
    const [selectedFieldSlot, setSelectedFieldSlot] = useState<{ playerIndex: number, type: 'pawn' | 'action' | 'land', index: number } | null>(null);
    const [targetSelectMode, setTargetSelectMode] = useState<TargetSelectMode>(null);
    const [targetSelectType, setTargetSelectType] = useState<TargetSelectType>('pawn');
    const [targetSelectPosition, setTargetSelectPosition] = useState<TargetSelectPosition>('both');
    const [targetSelectScope, setTargetSelectScope] = useState<TargetSelectScope>('both');

    // Card Play (Manual Placement)
    const [pendingPlayCard, setPendingPlayCard] = useState<Card | null>(null);
    const [playMode, setPlayMode] = useState<'normal' | 'hidden' | 'activate' | 'set' | null>(null);
    const [handSummonCardId, setHandSummonCardId] = useState<string | null>(null);
    const [handSummonSelectedHandIndex, setHandSummonSelectedHandIndex] = useState<number | null>(null);
    const [mergeSummon, setMergeSummon] = useState<
        { stage: 'pawn' } | { stage: 'materials'; card: Card }
        | { stage: 'placement'; card: Card; materialIds: string[] } | null>(null);
    useEffect(() => {
        if (!handSummonCardId) return;
        const pending = gameState?.pendingHandSummons?.[0];
        if (pending && gameState.players[pending.playerIndex].hand.some(card => card.instanceId === handSummonCardId)) return;
        setHandSummonCardId(null);
        setSelectedFieldSlot(null);
    }, [gameState, handSummonCardId]);

    // Tribute
    const [tributeSelection, setTributeSelection] = useState<number[]>([]);
    const [pendingTributeCard, setPendingTributeCard] = useState<Card | null>(null);
    const [tributeSummonMode, setTributeSummonMode] = useState<'normal' | 'hidden'>('normal');
    const [pendingTributeSlot, setPendingTributeSlot] = useState<number | null>(null);

    // Effect Resolution
    const [triggeredEffect, setTriggeredEffect] = useState<Card | null>(null);
    const [pendingEffectCard, setPendingEffectCard] = useState<Card | null>(null);
    const [pendingTriggerType, setPendingTriggerType] = useState<EffectTrigger | null>(null);
    const effectDecisionPending = !!(triggeredEffect || pendingEffectCard);
    // Publish local activation selections as a rules-level lock for all host progression.
    useEffect(() => {
        if (online) return;
        const card = pendingEffectCard ?? triggeredEffect;
        const awaitingConsent = !!triggeredEffect && !pendingEffectCard;
        setGameState(previous => {
            if (!previous) return previous;
            if (!card || previous.pendingChainTarget) return previous.pendingActivation ? { ...previous, pendingActivation: undefined } : previous;
            const controller = previous.players.findIndex(player => [...player.pawnZones, ...player.actionZones]
                .some(zone => zone?.card.instanceId === card.instanceId));
            const playerIndex = previous.pendingReactions?.find(entry => entry.card.instanceId === card.instanceId)?.playerIndex
                ?? (isLand(card) ? previous.activePlayerIndex : undefined) ?? (controller >= 0 ? controller : previous.players.findIndex(player => player.id === card.ownerId));
            if (playerIndex < 0 || previous.pendingActivation?.cardId === card.instanceId && previous.pendingActivation.awaitingConsent === awaitingConsent) return previous;
            return { ...previous, pendingActivation: { cardId: card.instanceId, playerIndex, awaitingConsent } };
        });
    }, [pendingEffectCard, triggeredEffect]);
    const [targetSelectFilter, setTargetSelectFilter] = useState<((card: Card) => boolean) | null>(null);
    const [isPeekingField, setIsPeekingField] = useState(false);
    const [responseFieldMode, setResponseFieldMode] = useState<'peek' | null>(null);
    const [visuallyDestroyedCardIds, setVisuallyDestroyedCardIds] = useState<string[]>([]);

    // Discard/Hand Selection
    const [discardSelectionReq, setDiscardSelectionReq] = useState<CardSelectionRequest | null>(null);
    const [selectedDiscardIndex, setSelectedDiscardIndex] = useState<number | null>(null);
    const [handSelectionReq, setHandSelectionReq] = useState<HandSelectionRequest | null>(null);
    const [selectedHandSelectionIndex, setSelectedHandSelectionIndex] = useState<number | null>(null);
    const [peekSelectionReq, setPeekSelectionReq] = useState<PeekSelectionRequest | null>(null);
    const [selectedPeekIndex, setSelectedPeekIndex] = useState<number | null>(null);
    const [deckSelectionReq, setDeckSelectionReq] = useState<CardSelectionRequest | null>(null);
    const [selectedDeckIndex, setSelectedDeckIndex] = useState<number | null>(null);
    const [effectTributeReq, setEffectTributeReq] = useState<TributeSelectionRequest | null>(null);
    const [shuffleSelectionReq, setShuffleSelectionReq] = useState<ShuffleSelectionRequest | null>(null);

    // Pile viewing
    const [viewingDiscardIdx, setViewingDiscardIdx] = useState<number | null>(null);
    const [viewingVoidIdx, setViewingVoidIdx] = useState<number | null>(null);
    const [inspectedPileCard, setInspectedPileCard] = useState<Card | null>(null);
    const [viewingReserveIdx, setViewingReserveIdx] = useState<number | null>(null);

    // Layout
    const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
    const [isDeckViewerOpen, setIsDeckViewerOpen] = useState(false);
    const [activationPopupMode, setActivationPopupMode] = useState(getActivationPopupMode);
    const previousPopupPreference = useRef(activationPopupMode);

    useEffect(() => {
        if (activationPopupMode !== previousPopupPreference.current) {
            previousPopupPreference.current = activationPopupMode;
            if (!createInitialState) void saveActivationPopupMode(activationPopupMode).catch(() => showMessage('Could not save the activation popup setting. It will apply for this session only.'));
        }
    }, [activationPopupMode, createInitialState]);

    // A selected hand card only describes an action in the current phase. Clear
    // it when the turn/phase moves so placement highlights cannot leak into
    // Battle, End, or the next player's turn.
    useEffect(() => {
        setSelectedHandIndex(null);
        setSelectedFieldSlot(null);
        setMergeSummon(null);
    }, [gameState?.activePlayerIndex, gameState?.currentPhase, gameState?.turnNumber]);

    useEffect(() => {
        if (selectedHandIndex !== null || selectedFieldSlot !== null) setInspectedPileCard(null);
    }, [selectedHandIndex, selectedFieldSlot]);

    // Compose sub-hooks
    const animations = useAnimations();
    const schedule = useManagedTimeout();
    const cardMotion = useCardMotion(gameState, animations.zoneRefs, remote?.seat ?? (opponentMode === 'ai' ? 0 : undefined), visuallyDestroyedCardIds,
        (key, source) => animations.triggerShatter(key, source, 'action-condition-destroyed'), remote?.view.motionSources);

    useLayoutEffect(() => {
        if (incomingView === remoteView) return;
        const next = incomingView && (queuedImpact.current ?? incomingView);
        const sameDuel = !!remoteView && !!next && remoteView.game.duelId === next.game.duelId;
        const striking = sameDuel && isAttackStrike(remoteView.game);
        const nextStriking = isAttackStrike(next?.game);
        const present = () => {
            queuedImpact.current = undefined;
            if (nextStriking && !striking) remoteStrikeAt.current = performance.now();
            // Capture the exposed face while the previous board still contains it.
            if (sameDuel) for (const event of next.events) {
                const key = `${event.playerIndex}-pawn-${event.index}`;
                const face = animations.zoneRefs.current.get(key)?.querySelector<HTMLElement>('[data-field-card-id]');
                if (face?.dataset.fieldCardId === event.card.instanceId) animations.triggerShatter(key);
            }
            setRemoteView(next);
        };
        // Preserve the impact frame if network delivery bunches it with later snapshots.
        const remaining = remoteStrikeAt.current + ATTACK_APPROACH_MS - performance.now();
        if (striking && !nextStriking && remaining > 0 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            queuedImpact.current = next;
            const timer = setTimeout(present, remaining);
            return () => clearTimeout(timer);
        }
        present();
    }, [incomingView, remoteView]);

    const { effectChoiceReq, handleEffectChoice, pawnPlacementReq, handlePawnPlacement, reserveSelectionReq, handleReserveSelection, levelTributeReq, handleLevelTribute, resolveEffect, handleDiscardSelection, handleHandSelection, handlePeekSelection, handleDeckSelection, handleShuffleSelection } = useEffectResolution(
        online ? null : gameState, setGameState, cardMotion.recordMovement,
        {
            setTriggeredEffect, setPendingEffectCard, setTargetSelectMode, setTargetSelectType, setTargetSelectPosition, setTargetSelectScope,
            setIsPeekingField, setDiscardSelectionReq, setSelectedDiscardIndex,
            setHandSelectionReq, setSelectedHandSelectionIndex,
            setPeekSelectionReq, setSelectedPeekIndex, peekSelectionReq,
            autoSelectPeekForPlayer: opponentMode === 'ai' ? 1 : undefined,
            preparePeekSelection: (card, continueSelection) => {
                const playerIndex = gameState?.players.findIndex(player => player.id === card.ownerId) ?? -1;
                const zoneIndex = playerIndex >= 0 ? gameState?.players[playerIndex].pawnZones.findIndex(zone => zone?.card.instanceId === card.instanceId) ?? -1 : -1;
                if (playerIndex >= 0 && zoneIndex >= 0) {
                    animations.triggerShatter(`${playerIndex}-pawn-${zoneIndex}`);
                    setVisuallyDestroyedCardIds(current => current.includes(card.instanceId) ? current : [...current, card.instanceId]);
                }
                schedule(continueSelection, 1300);
            },
            clearPreparedPeek: card => schedule(() => setVisuallyDestroyedCardIds(current => current.filter(id => id !== card.instanceId)), 100),
            setDeckSelectionReq, setSelectedDeckIndex,
            pendingEffectCard, discardSelectionReq, deckSelectionReq, handSelectionReq,
            setPendingTriggerType, pendingTriggerType,
            setTargetSelectFilter,
            setEffectTributeReq, setShuffleSelectionReq, shuffleSelectionReq,
            showEffect: card => {
                cardMotion.recordActivation(card);
                const pulse = (key: string, kind: string) => {
                    const el = animations.zoneRefs.current.get(key);
                    if (!el) return;
                    const marker = document.createElement('div');
                    marker.className = `effect-marker ${kind}`;
                    el.appendChild(marker);
                    marker.addEventListener('animationend', () => marker.remove(), { once: true });
                };
                gameState?.players.forEach((p, pi) => {
                    (['pawn', 'action'] as const).forEach(type => p[type === 'pawn' ? 'pawnZones' : 'actionZones'].forEach((z, i) => {
                        if (z?.card.instanceId === card.instanceId && !isContract(card)) pulse(`${pi}-${type}-${i}`, 'effect-activation');
                    }));
                });
            }
        }
    );

    // Always keep a ref to the latest resolveEffect to avoid stale closures
    // when calling it from inside useCardActions (which may capture an old version).
    const resolveEffectRef = useRef(resolveEffect);
    resolveEffectRef.current = remote ? card => {
        if (!remote.blocked && remote.send({ type: 'effect', cardId: card.instanceId })) {
            setTargetSelectMode(null);
            setSelectedHandIndex(null);
            setSelectedFieldSlot(null);
        }
    } : resolveEffect;
    const stableResolveEffect = useCallback(
        (...args: Parameters<typeof resolveEffect>) => resolveEffectRef.current(...args),
        [] // stable forever â€” always calls the latest via ref
    );

    const cardActions = useCardActions(
        gameState, setGameState, stableResolveEffect,
        cardMotion.recordMovement,
        setSelectedHandIndex, setSelectedFieldSlot, setTargetSelectMode,
        isPeekingField || pendingEffectCard !== null || triggeredEffect !== null || !!gameState?.response
            || !!remote && (remote.blocked || remote.view.waiting),
        remote,
    );

    const canPlayCard = (card: Card) => remote?.view.plays.includes(card.instanceId) ?? (!!gameState && engineCanPlayCard(gameState, card));

    // === EFFECTS ===
    useEffect(() => {
        if (effectDecisionPending) return;
        const entry = gameState?.pendingVoidReturns?.[0];
        if (!entry || opponentMode !== 'ai' || entry.playerIndex !== 1 || gameState.winner) return;
        const slot = gameState.players[1].pawnZones.indexOf(null);
        if (slot >= 0) setGameState(prev => prev === gameState
            ? applyCommand(prev, 1, { type: 'placeVoidReturn', cardId: entry.cardId, slot }).state : prev);
    }, [gameState, opponentMode, effectDecisionPending]);

    useEffect(() => {
        if (effectDecisionPending) return;
        const pending = gameState?.pendingVoidSelections?.[0];
        if (!pending || opponentMode !== 'ai' || pending.playerIndex !== 1 || gameState.winner) return;
        const cards = gameState.players[pending.pilePlayerIndex].discard;
        const direction = pending.pilePlayerIndex === pending.playerIndex ? -1 : 1;
        const chosen = [...cards].sort((a, b) => direction * (b.level + b.atk + b.def - a.level - a.atk - a.def))[0];
        if (chosen) setGameState(prev => prev ? applyCommand(prev, 1,
            { type: 'voidSelection', sourceId: pending.source.instanceId, cardId: chosen.instanceId }).state : prev);
    }, [gameState, opponentMode, effectDecisionPending]);

    useEffect(() => {
        if (!gameState?.pendingHandLimit || gameState.activePlayerIndex !== 1 || opponentMode !== 'ai' || online) return;
        const hand = gameState.players[1].hand;
        const value = (card: Card) => card.level + card.atk + card.def;
        const cardIds = [...hand].sort((a, b) => value(a) - value(b))
            .slice(0, hand.length - END_TURN_HAND_LIMIT).map(card => card.instanceId);
        setGameState(previous => previous === gameState
            ? applyCommand(previous, 1, { type: 'resolveHandLimit', cardIds }).state : previous);
    }, [gameState, opponentMode, online, setGameState]);

    /** Initialization */
    useEffect(() => {
        if (online) return;
        if (createInitialState) {
            setGameState(createInitialState());
            return;
        }
        const p1Deck = initialDecks[0] ? createRuntimeDeck(initialDecks[0], 'player1') : createDeck('player1');
        const p2Deck = initialDecks[1]
            ? createRuntimeDeck(initialDecks[1], 'player2', opponentMode === 'ai' ? aiDeckMinimumSize : undefined)
            : createDeck('player2');
        const username = getSettings().username;
        const npcName = opponentName === username ? `${opponentName} (${initialDecks[1]?.name ?? 'AI'})` : opponentName;
        animations.lastLp.current = startingLp;
        const initialGame = createGame([
            { id: 'player1', name: username, deck: p1Deck, reserve: initialDecks[0] ? createRuntimeReserve(initialDecks[0], 'player1') : createReserve('player1'), deckName: initialDecks[0]?.name ?? 'Random test deck', lp: startingLp[0] },
            { id: 'player2', name: npcName ?? (opponentMode === 'ai' ? 'AI' : 'Player 2'), deck: p2Deck, reserve: initialDecks[1] ? createRuntimeReserve(initialDecks[1], 'player2') : createReserve('player2'), deckName: initialDecks[1]?.name ?? 'Random test deck', lp: startingLp[1] }
        ], opponentMode === 'ai' && debugSettings.alwaysGoFirst ? undefined : Math.random() < 0.5 ? 0 : 1);
        if (opponentMode === 'ai' && debugSettings.chooseStartingHand) setStartingHandGame(initialGame);
        else setGameState(initialGame);
    }, []);

    useEffect(() => {
        if (online) return;
        const coin = gameState?.openingCoin;
        if (!coin) return;
        if (coin.stage === 'choosing' && (opponentMode !== 'ai' || coin.winnerIndex !== 1)) return;
        if (coin.stage === 'choosing' && !coin.aiOrder) {
            const aiOrder = Math.random() < .75 ? 'first' : 'second';
            setGameState(prev => prev?.openingCoin === coin
                ? { ...prev, openingCoin: { ...coin, aiOrder } } : prev);
            return;
        }
        // Let the 2.8s button animation settle, then hold its final choice for 400ms.
        const timer = setTimeout(() => setGameState(prev => {
            if (!prev) return prev;
            return coin.stage === 'flipping' ? applySystemCommand(prev, { type: 'landCoin' }).state
                : applyCommand(prev, 1, { type: 'chooseTurnOrder', order: coin.aiOrder! }).state;
        }), coin.stage === 'flipping' ? 2400 : 3200);
        return () => clearTimeout(timer);
    }, [gameState?.openingCoin, opponentMode]);

    const nextPhase = () => {
        if (pendingEffectCard || triggeredEffect || targetSelectMode) return;
        submit({ type: 'phase' });
    };
    const skipToEndPhase = () => {
        if (pendingEffectCard || triggeredEffect || targetSelectMode || gameState?.currentPhase === Phase.END) return;
        submit({ type: 'end' });
    };
    const phaseRequestRef = useRef(nextPhase);
    phaseRequestRef.current = nextPhase;
    const stablePhaseRequest = useCallback(() => phaseRequestRef.current(), []);
    const requestAttack = (attackerIndex: number, targetIndex: number | 'direct') => {
        if (!gameState || pendingEffectCard || triggeredEffect) return;
        setSelectedFieldSlot(null); setTargetSelectMode(null);
        submit({ type: 'attack', attackerIndex, targetIndex });
    };
    useEffect(() => {
        if (online) return;
        if (!gameState?.response?.ready || gameState.winner || effectDecisionPending || isAwaitingDecision(gameState)) return;
        const action = gameState.deferredAction;
        const step = action?.kind === 'attack' ? attackStep(action) : { type: 'completeDeferred' as const, delay: 0 };
        const complete = () => {
            const result = applySystemCommand(gameState, step);
            if (result.events.length && action?.kind === 'attack' && action.targetId !== 'direct') {
                const defeated = gameState.players[1 - gameState.activePlayerIndex].pawnZones
                    .find(zone => zone?.card.instanceId === action.targetId)?.card;
                const summoned = defeated && result.state.players[gameState.activePlayerIndex].pawnZones
                    .some(zone => zone?.card.instanceId === defeated.instanceId);
                if (summoned) {
                    const ownerIndex = gameState.players.findIndex(player => player.id === defeated.ownerId);
                    const discardKey = `discard-${ownerIndex < 0 ? 1 - gameState.activePlayerIndex : ownerIndex}`;
                    cardMotion.recordMovement(discardKey, discardKey, 'discard', defeated);
                }
            }
            for (const event of result.events) {
                animations.triggerShatter(`${event.playerIndex}-pawn-${event.index}`);
                const ownerIndex = result.state.players.findIndex(player => player.discard.some(card => card.instanceId === event.card.instanceId));
                if (ownerIndex >= 0) cardMotion.recordMovement(`${event.playerIndex}-pawn-${event.index}`, `discard-${ownerIndex}`, 'discard', event.card);
            }
            setGameState(prev => prev === gameState ? result.state : prev);
        };
        if (!step.delay) { complete(); return; }
        const timeout = setTimeout(complete, step.delay);
        return () => clearTimeout(timeout);
    }, [gameState, effectDecisionPending]);
    const responseOptions = useMemo(() => remote?.view.responses ?? (gameState?.response && !gameState.response.ready
        ? fieldActivations(gameState, gameState.response.priority, true) : []), [gameState, remote?.view.responses]);
    const visibleResponseRef = useRef<GameState['response']>();
    if (!gameState?.response || gameState.response.ready) visibleResponseRef.current = undefined;
    else if (shouldPromptResponse(activationPopupMode, gameState) && responseOptions.length > 0 && !pendingEffectCard && !triggeredEffect
        && !(opponentMode === 'ai' && gameState.response.priority === 1)) {
        visibleResponseRef.current = gameState.response;
    }
    const showResponsePopup = online ? !!gameState && shouldPromptResponse(activationPopupMode, gameState) && !remote.blocked && !remote.view.choice && responseOptions.length > 0
        : !!gameState?.response && (shouldPromptResponse(activationPopupMode, gameState) || visibleResponseRef.current === gameState.response);
    useEffect(() => {
        if (online || !gameState?.pendingResponse || cardMotion.isMoving || effectDecisionPending) return;
        setGameState(previous => previous === gameState ? startPendingResponse(previous) : previous);
    }, [gameState, cardMotion.isMoving, effectDecisionPending]);
    useEffect(() => {
        if (online || !gameState?.pendingChainTarget || gameState.pendingDestructionSubstitute || gameState.peekEvents?.some(event => event.kind === 'deck') || pendingEffectCard || targetSelectMode) return;
        const link = gameState.chain!.at(-1)!;
        if (opponentMode === 'ai' && link.context.playerIndex === 1) {
            const action = chooseAIAction(observeGame(gameState, 1), 1);
            setGameState(previous => previous === gameState ? applyCommand(previous, 1, { type: 'chainTargets',
                context: action.kind === 'effect' ? action.context : undefined,
                targets: action.kind === 'effect' ? action.context.targets ?? (action.context.target ? [action.context.target] : []) : [] }).state : previous);
        } else resolveEffect(link.context.card, undefined, undefined, undefined, undefined, link.trigger);
    }, [gameState, pendingEffectCard, targetSelectMode, opponentMode, resolveEffect]);
    useEffect(() => {
        if (online || !gameState?.resolvingChain || gameState.peekEvents?.some(event => event.kind === 'hand_activation') || cardMotion.isMoving || effectDecisionPending || isAwaitingDecision(gameState)) return;
        // Yield for committed movement to be measured, then resolve as soon as the board settles.
        const timeout = setTimeout(() => setGameState(previous => previous === gameState ? resolveChainStep(previous) : previous), 0);
        return () => clearTimeout(timeout);
    }, [gameState, cardMotion.isMoving, effectDecisionPending, setGameState]);
    useEffect(() => {
        const pending = gameState?.pendingReactions?.[0];
        if (online || !pending || !gameState || gameState.pendingDestructionSubstitute || cardMotion.evolutions.length || isDrawingForTurn(gameState) || gameState.drawnBombs?.length || triggeredEffect || pendingEffectCard || gameState.response || gameState?.winner || gameState.pendingVoidReturns?.length || gameState.pendingVoidSelections?.length) return;
        const trigger = pending.trigger;
        const choices = effectChoices(gameState, pending.card, trigger, 1);
        if (!choices.length) {
            setGameState(prev => prev?.pendingReactions?.[0]?.card.instanceId === pending.card.instanceId
                ? startPendingTriggers({ ...prev, pendingReactions: prev.pendingReactions.slice(1) }) : prev);
            return;
        }
        if (opponentMode === 'ai' && pending.playerIndex === 1) {
            const action = chooseAIAction(observeGame(gameState, 1), 1, pending.card, trigger);
            const context = action.kind === 'effect' ? { ...action.context,
                deckIndex: action.deckId ? gameState.players[1].deck.findIndex(card => card.instanceId === action.deckId) : undefined }
                : (trigger === 'switch' && pending.card.switchMandatory || isMandatoryReaction(pending.card, trigger)) ? choices[0] : undefined;
            setGameState(prev => prev === gameState ? applyCommand(prev, 1, context
                ? { type: 'activate', context, trigger }
                : { type: 'cancelEffect', cardId: pending.card.instanceId }).state : prev);
            return;
        }
        if ((trigger === 'switch' && pending.card.switchMandatory || isMandatoryReaction(pending.card, trigger))) {
            resolveEffect(pending.card, undefined, undefined, undefined, undefined, trigger);
            return;
        }
        setPendingTriggerType(trigger);
        setTriggeredEffect(pending.card);
    }, [gameState, opponentMode, triggeredEffect, pendingEffectCard, resolveEffect, cardMotion.evolutions.length]);
    const respond = (instanceId: string) => {
        const activation = responseOptions.find(option => option.card.instanceId === instanceId);
        if (!activation || pendingEffectCard) return;
        setResponseFieldMode(null);
        stableResolveEffect(activation.card, undefined, undefined, undefined, undefined, activation.trigger);
    };
    const passResponse = () => {
        setResponseFieldMode(null);
        submit({ type: 'pass' }, prev => prev.response?.priority ?? prev.activePlayerIndex);
    };
    useEffect(() => {
        if (showResponsePopup || !gameState?.response || gameState.response.ready || responseOptions.length === 0) return;
        if (pendingEffectCard || triggeredEffect || responseFieldMode) return;
        if (opponentMode === 'ai' && gameState.response.priority === 1) return;
        if (remote) {
            if (!remote.blocked && !remote.view.choice && remote.seat === gameState.response.priority) passResponse();
        } else setGameState(prev => prev ? applyCommand(prev, prev.response?.priority ?? prev.activePlayerIndex, { type: 'pass' }).state : prev);
    }, [remote?.blocked, remote?.view.choice, showResponsePopup, gameState?.response, opponentMode, pendingEffectCard, responseFieldMode, responseOptions.length, triggeredEffect]);
    useEffect(() => {
        if (!gameState?.response || gameState.response.ready || responseOptions.length === 0) setResponseFieldMode(null);
    }, [gameState?.response, responseOptions.length]);
    useOpponentAI({ gameState, setGameState, enabled: opponentMode === 'ai', responsesOnly: !!debugSettings.aiResponsesOnly, busy: !!pendingEffectCard || !!triggeredEffect || cardMotion.summons.length > 0 || !!gameState?.pendingHandSummons?.length || !!gameState?.peekEvents?.some(event => event.viewerPlayerIndex === 0),
        nextPhase, skipToEndPhase, requestAttack, resolveEffect });

    useEffect(() => {
        const pending = gameState?.pendingHandSummons?.[0];
        if (opponentMode !== 'ai' || pending?.playerIndex !== 1 || triggeredEffect || pendingEffectCard
            || gameState?.response || gameState?.resolvingChain) return;
        const command = chooseAIHandSummon(observeGame(gameState, 1), 1);
        if (command) setGameState(prev => prev ? applyCommand(prev, 1, command).state : prev);
    }, [gameState, opponentMode, triggeredEffect, pendingEffectCard]);

    // AI-only reveals are private information for the AI, so they never open a
    // face-up modal on the human player's screen.
    useEffect(() => {
        if (opponentMode !== 'ai' || !gameState?.peekEvents?.some(event => event.viewerPlayerIndex === 1 && event.kind !== 'deck')) return;
        setGameState(prev => prev ? { ...prev, peekEvents: (prev.peekEvents ?? []).filter(event => event.viewerPlayerIndex !== 1 || event.kind === 'deck') } : prev);
    }, [gameState?.peekEvents, opponentMode]);

    useGameAnimationEffects(gameState, setGameState, animations, stablePhaseRequest, effectDecisionPending, online);


    // === RETURN ===
    return {
        gameState, setGameState, remote,
        state: {
            opponentMode, responseOptions, effectDecisionPending, pawnPlacementReq: gameState?.pendingVoidReturns?.[0] ?? pawnPlacementReq, effectChoiceReq,
            startingHandCards: startingHandGame?.players[0].initialDeck ?? null,
            selectedHandIndex, selectedFieldSlot, targetSelectMode, targetSelectType, targetSelectPosition, targetSelectScope,
            targetSelectFilter,
            tributeSelection, pendingTributeCard, tributeSummonMode, pendingTributeSlot,
            pendingPlayCard, playMode, handSummonCardId, handSummonSelectedHandIndex, mergeSummon,
            triggeredEffect, pendingEffectCard, pendingTriggerType, isPeekingField, responseFieldMode,
            visuallyDestroyedCardIds,
            discardSelectionReq, selectedDiscardIndex, handSelectionReq, selectedHandSelectionIndex,
            peekSelectionReq, selectedPeekIndex,
            deckSelectionReq, selectedDeckIndex,
            phaseFlash: animations.phaseFlash, turnFlash: animations.turnFlash,
            lpFlash: animations.lpFlash,
            viewingDiscardIdx, viewingVoidIdx, viewingReserveIdx, inspectedPileCard, reserveSelectionReq, levelTributeReq,
            cardMotions: cardMotion.motions, summonEffects: cardMotion.summons, evolutions: cardMotion.evolutions,
            finishMotion: cardMotion.finishMotion, cardMovementPending: cardMotion.isMoving,
            contractActivations: cardMotion.contractActivations,
            floatingTexts: animations.floatingTexts, shatterEffects: animations.shatterEffects,
            discardFlash: animations.discardFlash, voidFlash: animations.voidFlash,
            isRightPanelOpen, isDeckViewerOpen, activationPopupMode, showResponsePopup, effectTributeReq, shuffleSelectionReq,
        },
        actions: {
            beginMergeSummon: () => {
                if (!gameState || !gameState.players[gameState.activePlayerIndex].reserve.some(card => canMergeSummon(gameState, gameState.activePlayerIndex, card))) return;
                setSelectedHandIndex(null);
                setSelectedFieldSlot(null);
                setViewingReserveIdx(null);
                setMergeSummon({ stage: 'pawn' });
            },
            chooseMergePawn: (index: number) => {
                const card = gameState?.players[gameState.activePlayerIndex].reserve[index];
                if (mergeSummon?.stage === 'pawn' && gameState && card && canMergeSummon(gameState, gameState.activePlayerIndex, card)) setMergeSummon({ stage: 'materials', card });
            },
            chooseMergeMaterials: (materialIds: string[]) => {
                if (!gameState || mergeSummon?.stage !== 'materials' || new Set(materialIds).size !== materialIds.length) return;
                if (mergeMaterialSets(gameState.players[gameState.activePlayerIndex], mergeSummon.card)
                    .some(set => set.length === materialIds.length && set.every(id => materialIds.includes(id)))) {
                    setMergeSummon({ ...mergeSummon, stage: 'placement', materialIds });
                }
            },
            cancelMergeSummon: () => { setMergeSummon(null); setSelectedFieldSlot(null); },
            confirmMergeSummon: (slot: number, position: Position) => {
                if (!gameState || mergeSummon?.stage !== 'placement') return;
                const command = { type: 'mergeSummon' as const, cardId: mergeSummon.card.instanceId, materialIds: mergeSummon.materialIds, slot, position };
                if (!online && applyCommand(gameState, gameState.activePlayerIndex, command).state === gameState) return;
                submit(command);
                setMergeSummon(null);
                setSelectedFieldSlot(null);
            },
            destroyDrawnBomb: (source: Parameters<typeof animations.triggerShatter>[1]) => animations.triggerShatter('drawn-bomb', source, 'card-destruction'),
            dismissDrawnBomb: (id: string) => setGameState(prev => prev ? startPendingTriggers({ ...prev, drawnBombs: prev.drawnBombs?.filter(event => event.card.instanceId !== id) }) : prev),
            chooseAttackReplay: (retry: boolean) => {
                if (!gameState?.attackReplay) return;
                submit({ type: 'attackReplay', retry });
                if (retry) {
                    const index = gameState.players[gameState.activePlayerIndex].pawnZones.findIndex(zone => zone?.card.instanceId === gameState.attackReplay!.attackerId);
                    setSelectedFieldSlot({ playerIndex: gameState.activePlayerIndex, type: 'pawn', index });
                    setTargetSelectMode('attack');
                } else { setSelectedFieldSlot(null); setTargetSelectMode(null); }
            },
            chooseStartingHand: (indices: number[]) => {
                if (!startingHandGame || indices.length !== 5 || new Set(indices).size !== 5) return;
                const player = startingHandGame.players[0];
                if (indices.some(index => !Number.isInteger(index) || !player.initialDeck[index])) return;
                setGameState({ ...startingHandGame, players: [
                    { ...player, hand: indices.map(index => player.initialDeck[index]),
                        deck: player.initialDeck.filter((_, index) => !indices.includes(index)) },
                    startingHandGame.players[1],
                ] });
                setStartingHandGame(null);
            },
            damageDebugOpponent: () => {
                if (!import.meta.env.DEV || online || opponentMode !== 'ai') return;
                setGameState(previous => {
                    if (!previous || previous.winner) return previous;
                    const next = structuredClone(previous);
                    next.players[1].lp -= 800;
                    next.log = ['Your opponent takes -800 LP', ...next.log].slice(0, 50);
                    const result = checkVictory(next);
                    return result.winner ? { ...result, openingCoin: undefined } : result;
                });
            },
            chooseTurnOrder: (order: 'first' | 'second') => {
                if (gameState?.openingCoin && !(opponentMode === 'ai' && gameState.openingCoin.winnerIndex === 1)) {
                    submit({ type: 'chooseTurnOrder', order }, prev => prev.openingCoin?.winnerIndex ?? -1);
                }
            },
            handleEffectChoice,
            resolveHandLimit: (cardIds: string[]) => submit({ type: 'resolveHandLimit', cardIds }),
            chooseVoidCard: (sourceId: string, cardId: string) => submit({ type: 'voidSelection', sourceId, cardId }, prev => prev.pendingVoidSelections?.[0]?.playerIndex ?? -1),
            setSelectedHandIndex, setSelectedFieldSlot, setTargetSelectMode, setTargetSelectType, setTargetSelectPosition, setTargetSelectScope,
            setHandSummonSelectedHandIndex,
            setTributeSelection, setIsPeekingField, setResponseFieldMode,
            setSelectedDiscardIndex, setHandSelectionReq, setSelectedHandSelectionIndex,
            setPeekSelectionReq, setSelectedPeekIndex,
            setSelectedDeckIndex,
            setTriggeredEffect, setPendingEffectCard,
            setViewingDiscardIdx, setViewingVoidIdx, setViewingReserveIdx, setIsRightPanelOpen, setIsDeckViewerOpen, setActivationPopupMode,
            inspectPileCard: (card: Card) => {
                setSelectedHandIndex(null);
                setSelectedFieldSlot(null);
                setInspectedPileCard(card);
                setViewingDiscardIdx(null);
                setViewingVoidIdx(null);
                setViewingReserveIdx(null);
                setIsRightPanelOpen(true);
            },
            setRef: animations.setRef,
            nextPhase, skipToEndPhase, canPlayCard, resolveEffect: stableResolveEffect, respond, passResponse,
            handlePawnPlacement: (slot: number, position: Position) => gameState?.pendingVoidReturns?.[0]
                ? submit({ type: 'placeVoidReturn', cardId: gameState.pendingVoidReturns[0].cardId, slot }, prev => prev.pendingVoidReturns?.[0]?.playerIndex ?? -1)
                : handlePawnPlacement(slot, position),
            handleDiscardSelection, handleHandSelection, handlePeekSelection, handleDeckSelection, handleShuffleSelection, handleLevelTribute, handleReserveSelection,
            dismissPeek: (id: string) => remote ? remote.send({ type: 'dismissPeek', id })
                : setGameState(prev => prev ? { ...prev, peekEvents: (prev.peekEvents ?? []).filter(event => event.id !== id) } : prev),
            handleSummon: (card: Card, mode: 'normal' | 'hidden' | 'tribute', autoSlotIndex?: number) =>
                cardActions.handleSummon(card, mode, { setPendingTributeCard, setTributeSummonMode, setTributeSelection, setPendingTributeSlot, setPendingPlayCard, setPlayMode }, autoSlotIndex),
            handleTributeSummon: () =>
                cardActions.handleTributeSummon(pendingTributeCard, tributeSelection, tributeSummonMode, pendingTributeSlot, { setPendingTributeCard, setTributeSelection, setPendingTributeSlot, setPendingPlayCard, setPlayMode }),
            handleEffectTribute: () => {
                if (!gameState || !pendingEffectCard || !effectTributeReq) return;
                if (tributeSelection.length !== effectTributeReq.count) return;
                const activeIndex = effectTributeReq.playerIndex;
                const copiedSelection = [...tributeSelection];
                
                if (new Set(copiedSelection).size !== effectTributeReq.count || copiedSelection.some(idx => {
                    const zone = gameState.players[activeIndex].pawnZones[idx];
                    return !zone || !canTribute(zone.card) || (effectTributeReq.filter && !effectTributeReq.filter(zone.card));
                })) return;
                setTargetSelectMode(null);
                setEffectTributeReq(null);
                setTributeSelection([]);
                stableResolveEffect(pendingEffectCard, undefined, undefined, undefined, undefined, pendingTriggerType || 'activate', copiedSelection);
            },
            handleActionFromHand: (card: Card, mode: 'activate' | 'set', autoSlotIndex?: number) =>
                cardActions.handleActionFromHand(card, mode, { setPendingPlayCard, setPlayMode }, autoSlotIndex),
            handlePlacement: (slotIndex: number) =>
                cardActions.handlePlacement(slotIndex, pendingPlayCard, playMode, {
                    setPendingPlayCard, setPlayMode
                }),
            activateOnField: cardActions.activateOnField,
            canPlacePawn: (slot: number) => cardActions.canPlacePawn(pendingPlayCard, playMode, slot),
            changePosition: (index: number) => submit({ type: 'position', index }),
            declineReaction: (cardId: string) => submit({ type: 'cancelEffect', cardId },
                prev => prev.pendingReactions?.find(entry => entry.card.instanceId === cardId)?.playerIndex ?? prev.activePlayerIndex),
            chooseDestructionSubstitute: (cardId: string | null) => submit({ type: 'destructionSubstitute', cardId },
                prev => prev.pendingDestructionSubstitute?.playerIndex ?? -1),
            chooseEvolution: (cardId: string | null) => {
                if (online) return;
                setIsPeekingField(false);
                setGameState(previous => {
                    const decision = previous && readyEvolution(previous);
                    return previous && decision ? applyCommand(previous, decision.playerIndex, { type: 'chooseEvolution', cardId }).state : previous;
                });
            },
            handleAttack: requestAttack,
            handSummonChooseCard: (index: number) => {
                const pending = gameState?.pendingHandSummons?.[0];
                const chosen = pending && gameState.players[pending.playerIndex].hand[index];
                if (!chosen || !handSummonCandidates(gameState, pending).some(card => card.instanceId === chosen.instanceId)) return;
                setHandSummonCardId(chosen.instanceId);
                setHandSummonSelectedHandIndex(null);
                setSelectedHandIndex(null);
                setSelectedFieldSlot(null);
            },
            confirmHandSummon: (slot: number, position: Position) => {
                const pending = gameState?.pendingHandSummons?.[0];
                if (!pending || !handSummonCardId) return;
                submit({ type: 'confirmHandSummon', sourceId: pending.sourceId, cardId: handSummonCardId, slot, position }, () => pending.playerIndex);
                setHandSummonCardId(null);
                setSelectedFieldSlot(null);
            },
            declineHandSummon: (sourceId: string) => {
                submit({ type: 'declineHandSummon', sourceId }, prev => prev.pendingHandSummons?.[0]?.playerIndex ?? prev.activePlayerIndex);
                setHandSummonCardId(null);
                setHandSummonSelectedHandIndex(null);
                setSelectedFieldSlot(null);
            },
        }
    };
};
