import { GameState } from '../types';
import { readyEvolution } from './evolutionSummons';

/** Shared host rule: automatic progression waits for the current player's decision. */
export function isAwaitingDecision(state: GameState, deferReactions = false): boolean {
    return !!(state.pendingDestructionSubstitute || state.drawnBombs?.length || state.pendingActivation || state.pendingHandLimit || state.pendingChainTarget || state.response && !state.response.ready && !state.resolvingChain
        || state.pendingVoidReturns?.length || state.pendingVoidSelections?.length
        || state.attackReplay || readyEvolution(state)
        || !state.chain?.length && !state.response && (state.pendingHandSummons?.length || !deferReactions && state.pendingReactions?.length));
}

/** Player expected to act next, or the turn player between decisions. */
export function decisionPlayer(state: GameState): number | null {
    if (state.winner) return null;
    if (state.pendingDestructionSubstitute) return state.pendingDestructionSubstitute.playerIndex;
    if (state.openingCoin) return state.openingCoin.stage === 'choosing' ? state.openingCoin.winnerIndex : null;
    if (state.drawnBombs?.length) return null;
    if (state.peekEvents?.length) return state.peekEvents[0].viewerPlayerIndex;
    const chooser = state.pendingVoidReturns?.[0]?.playerIndex ?? state.pendingVoidSelections?.[0]?.playerIndex
        ?? state.pendingActivation?.playerIndex;
    if (chooser !== undefined) return chooser;
    if (state.pendingChainTarget) return state.chain?.at(-1)?.context.playerIndex ?? null;
    if (state.resolvingChain) return null;
    if (state.response) return state.response.ready ? null : state.response.priority;
    if (state.attackReplay) return state.activePlayerIndex;
    const queuedPlayer = state.pendingReactions?.[0]?.playerIndex ?? state.pendingHandSummons?.[0]?.playerIndex ?? readyEvolution(state)?.playerIndex;
    if (queuedPlayer !== undefined) return queuedPlayer;
    if (state.pendingResponse) return null;
    return state.activePlayerIndex;
}
