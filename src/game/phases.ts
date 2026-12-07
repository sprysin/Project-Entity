import { fieldEntries, removeFieldIdentity } from './field';
import { GameState, Phase, Player, Position } from '../types';
import { needsChoice } from '../cards/engine/Builder';
import { notifyAttachedActivation } from './attachments';
import { cardRegistry } from '../cards/CardRegistry';
import { formatEffectLog } from './effectLog';
import { checkVictory } from './finishEffect';
import { drawCards } from './draw';
import { sendToOwnerPile } from './cardOwnership';
import { prepareVoidReturn } from './voidReturns';
import { isAwaitingDecision } from './decisions';
import { notifyFieldEvent } from './fieldEvents';

function resetTurnPlayer(player: Player): void {
    player.normalSummonUsed = false;
    player.hiddenSummonUsed = false;
    player.pawnZones.forEach(zone => {
        if (zone) { zone.hasAttacked = false; zone.hasChangedPosition = false; delete zone.nextBattleAttacks; delete zone.attacksRemaining; }
    });
}

export const END_TURN_HAND_LIMIT = 7;

/** Applies one complete phase transition, including phase-entry maintenance. */
export const advancePhaseState = (prev: GameState, destination?: Phase.END): GameState => {
    if (prev.winner || isAwaitingDecision(prev) || prev.currentPhase === Phase.LAUNCH && !launchComplete(prev)) return prev;
    prev = structuredClone(prev);
    if (prev.currentPhase === Phase.END) {
        const reactions = prev.pendingReactions?.length ?? 0;
        for (const player of prev.players) player.pawnZones.forEach((zone, index) => {
            if (!zone?.returnToOwnerEndPhase) return;
            sendToOwnerPile(prev, zone.card, 'discard');
            player.pawnZones[index] = null;
        });
        if ((prev.pendingReactions?.length ?? 0) > reactions) return prev;
        if (prev.players[prev.activePlayerIndex].hand.length > END_TURN_HAND_LIMIT) {
            prev.pendingHandLimit = true;
            return prev;
        }
    }
    let nextPhase = prev.currentPhase;
    let activeIndex = prev.activePlayerIndex;
    let turnNumber = prev.turnNumber;

    if (destination === Phase.END || prev.turnNumber === 1 && prev.currentPhase === Phase.MAIN1) {
        nextPhase = Phase.END;
    } else {
        switch (prev.currentPhase) {
            case Phase.LAUNCH: nextPhase = Phase.MAIN1; break;
            case Phase.MAIN1: nextPhase = Phase.BATTLE; break;
            case Phase.BATTLE: nextPhase = Phase.MAIN2; break;
            case Phase.MAIN2: nextPhase = Phase.END; break;
            case Phase.END:
                nextPhase = Phase.LAUNCH;
                activeIndex = (activeIndex + 1) % 2;
                turnNumber += 1;
                break;
        }
    }

    let currentPendingEffects = prev.pendingEffects || [];
    let updatedPlayers = [...prev.players];
    let updatedLog = prev.log;

    // Explicit phase durations end before entering the following phase.
    const expired = currentPendingEffects.filter(effect => effect.duePhase === prev.currentPhase && effect.dueTurn <= prev.turnNumber);
    for (const effect of expired) for (const player of updatedPlayers) for (const zone of player.pawnZones) {
        if (zone?.card.instanceId !== effect.targetInstanceId) continue;
        const stat = effect.type === 'RESET_ATK' ? 'atk' : 'def';
        zone.card[stat] = effect.delta === undefined ? effect.value : zone.card[stat] - effect.delta;
    }
    currentPendingEffects = currentPendingEffects.filter(effect => !expired.includes(effect));
    prev.pendingEffects = currentPendingEffects;

    if (nextPhase === Phase.BATTLE) {
        updatedPlayers = updatedPlayers.map(p => ({
            ...p,
            pawnZones: p.pawnZones.map(z => z ? {
                ...z,
                attacksRemaining: z.nextBattleAttacks ?? 1,
                pawnOnlyAttacks: undefined,
                nextBattleAttacks: undefined,
            } : null)
        })) as [Player, Player];
    }

    if (nextPhase !== Phase.LAUNCH) {
        const dueReturns = (prev.temporaryVoidReturns ?? []).filter(entry => entry.phase === nextPhase && entry.dueTurn <= turnNumber);
        prev.pendingVoidReturns = [...(prev.pendingVoidReturns ?? []), ...dueReturns.map(({ cardId, playerIndex, position }) => ({ cardId, playerIndex, position }))];
        prev.temporaryVoidReturns = prev.temporaryVoidReturns?.filter(entry => !dueReturns.includes(entry));
        prev.log = updatedLog;
        const returnState = { ...prev, players: updatedPlayers as [Player, Player] };
        prepareVoidReturn(returnState);
        prev = returnState;
        updatedLog = returnState.log;
    }
    // Expire only after End Phase responses finish, immediately before the next turn.
    if (prev.currentPhase === Phase.END) {
        prev.battleRewards = [];
        for (const land of prev.landStack ?? []) {
            if (land.card.effectText.includes('Once per turn')) land.hasActivatedEffect = false;
            delete land.card.effectTargetBlockedThisTurn;
        }
        for (const player of updatedPlayers) for (const zone of [...player.pawnZones, ...player.actionZones]) {
            if (!zone) continue;
            delete zone.attackOverride;
            if (zone.pawnTypeOverride?.dueTurn !== undefined && zone.pawnTypeOverride.dueTurn <= prev.turnNumber) delete zone.pawnTypeOverride;
            delete zone.card.tributeBlockedThisTurn;
            delete zone.card.effectTargetBlockedThisTurn;
        }
        const effectsToResolve = currentPendingEffects.filter(e => !e.duePhase && e.dueTurn === prev.turnNumber && (e.type === 'RESET_ATK' || e.type === 'RESET_DEF'));
        const remainingEffects = currentPendingEffects.filter(e => !effectsToResolve.includes(e));
        updatedPlayers = updatedPlayers.map(p => ({
            ...p,
            activatedHardOncePerTurns: [],
            pawnZones: p.pawnZones.map(z => {
                if (!z) return null;
                let newZ = { ...z };
                if (z.card.effectText?.includes('Once per turn')) newZ.hasActivatedEffect = false;
                const atkEffects = effectsToResolve.filter(e => e.type === 'RESET_ATK' && e.targetInstanceId === z.card.instanceId);
                for (const atkEffect of atkEffects) newZ = { ...newZ, card: { ...newZ.card, atk: atkEffect.delta === undefined ? atkEffect.value : newZ.card.atk - atkEffect.delta } };
                const defEffects = effectsToResolve.filter(e => e.type === 'RESET_DEF' && e.targetInstanceId === z.card.instanceId);
                for (const defEffect of defEffects) newZ = { ...newZ, card: { ...newZ.card, def: defEffect.delta === undefined ? defEffect.value : newZ.card.def - defEffect.delta } };
                return newZ;
            }),
            actionZones: p.actionZones.map(z => {
                if (!z) return null;
                const newZ = { ...z };
                if (z.card.effectText?.includes('Once per turn')) newZ.hasActivatedEffect = false;
                return newZ;
            })
        })) as [Player, Player];
        currentPendingEffects = remainingEffects;
    }

    if (turnNumber !== prev.turnNumber) {
        updatedLog = [`Turn ${turnNumber}`, ...updatedLog].slice(0, 50);
    }

    const next: GameState = { ...prev, currentPhase: nextPhase, activePlayerIndex: activeIndex, turnNumber, players: updatedPlayers as [Player, Player], pendingEffects: currentPendingEffects, log: updatedLog };
    if (nextPhase === Phase.END && prev.currentPhase !== Phase.END) {
        for (const { zone } of fieldEntries(next)) {
            if (zone.returnToHandEndPhaseTurn === undefined || zone.returnToHandEndPhaseTurn > turnNumber) continue;
            sendToOwnerPile(next, zone.card, 'hand');
            removeFieldIdentity(next, zone.card.instanceId);
        }
    }
    return checkVictory(next);
};

export function launchComplete(state: GameState): boolean {
    return state.drawProgress?.turn === state.turnNumber && state.drawProgress.launchStage === 'complete';
}

export function launchStep(state: GameState) {
    if (state.currentPhase !== Phase.LAUNCH || state.winner || isAwaitingDecision(state, isDrawingForTurn(state))
        || state.openingCoin || state.response || state.resolvingChain || state.peekEvents?.length) return;
    if (isDrawingForTurn(state)) return { type: 'draw' as const, delay: 300 };
    if (state.pendingResponse || state.pendingTriggers?.length) return;
    if (launchComplete(state)) return { type: 'phase' as const, delay: 0 };
    return { type: 'launchEffects' as const, delay: state.drawProgress?.launchStage ? 0 : 1000 };
}

/** Launch effects finish before delayed Pawns can return from the Void. */
export function stepLaunchEffects(state: GameState): GameState {
    if (launchStep(state)?.type !== 'launchEffects') return state;
    let phaseState = structuredClone(state);
    const progress = phaseState.drawProgress!;
    if (progress.launchStage === 'effects') {
        const dueReturns = (phaseState.temporaryVoidReturns ?? []).filter(entry =>
            entry.phase === Phase.LAUNCH && entry.dueTurn <= state.turnNumber);
        phaseState.temporaryVoidReturns = phaseState.temporaryVoidReturns?.filter(entry => !dueReturns.includes(entry));
        phaseState.pendingVoidReturns = dueReturns.map(({ cardId, playerIndex, position }) => ({ cardId, playerIndex, position }));
        progress.launchStage = 'complete';
        prepareVoidReturn(phaseState);
        return phaseState;
    }

    progress.launchStage = 'effects';
    const activeIndex = phaseState.activePlayerIndex;
    const player = phaseState.players[activeIndex];
    for (const card of [...player.discard]) {
        if (!card.tributedByAction) continue;
        const phaseEffect = cardRegistry.getEffect(card.id)?.onPhaseChange;
        if (!phaseEffect) continue;
        const context = { card, playerIndex: activeIndex };
        const result = phaseEffect(phaseState, context);
        if (result?.newState && !result.halted) {
            const log = formatEffectLog(phaseState, result.newState, card, context, 'phase');
            phaseState = notifyFieldEvent({ ...result.newState, log: [log, ...phaseState.log].slice(0, 50) },
                'onEffectActivated', { activatedCard: card, activatingPlayerIndex: activeIndex });
        }
    }
    const fieldEffects = fieldEntries(phaseState).flatMap(({ zone, target }) =>
        target.type !== 'pawn' && zone.position !== Position.HIDDEN && cardRegistry.getEffect(zone.card.id)?.onPhaseChange
            ? [{ card: zone.card, playerIndex: target.playerIndex }] : []);
    for (const context of fieldEffects) {
        const result = cardRegistry.getEffect(context.card.id)!.onPhaseChange!(phaseState, context);
        if (result.halted) continue;
        if (needsChoice(result)) {
            phaseState.pendingTriggers = [...(phaseState.pendingTriggers ?? []), { context, trigger: 'phase' }];
            continue;
        }
        const next = notifyFieldEvent(notifyAttachedActivation(phaseState, result.newState, context.card),
            'onEffectActivated', { activatedCard: context.card, activatingPlayerIndex: context.playerIndex });
        next.log = [formatEffectLog(phaseState, next, context.card, context, 'phase'), ...next.log].slice(0, 50);
        phaseState = checkVictory(next);
        if (phaseState.winner) return phaseState;
    }
    phaseState.pendingResponse ??= { timing: 'phase_entry', reason: 'Launch effects resolved' };
    return phaseState;
}

/** A host may step draws individually for presentation; rules own the remaining count. */
export function stepDraw(state: GameState): GameState {
    if (launchStep(state)?.type !== 'draw') return state;
    let next = state;
    if (next.drawProgress?.turn !== next.turnNumber) {
        next = structuredClone(state);
        const player = next.players[next.activePlayerIndex];
        resetTurnPlayer(player);
        const skipsDraw = player.skipNextDrawPhase;
        if (skipsDraw) {
            delete player.skipNextDrawPhase;
            next.log = [`${player.name} skips their draw.`, ...next.log].slice(0, 50);
        }
        const remaining = skipsDraw || next.turnNumber === 1 ? 0 : Math.max(1, 5 - player.hand.length) + (player.additionalDraws ?? 0);
        const hasTributeReturn = player.discard.some(card => card.tributedByAction && cardRegistry.getEffect(card.id)?.onPhaseChange);
        next.drawProgress = { turn: next.turnNumber, remaining, launchStage: remaining || hasTributeReturn ? undefined : 'complete' };
        if (remaining) delete player.additionalDraws;
        else next.temporaryVoidReturns = next.temporaryVoidReturns?.filter(entry =>
            entry.phase !== Phase.LAUNCH || entry.dueTurn > next.turnNumber);
    }
    if (!next.drawProgress!.remaining) return next;
    next = drawCards(next, next.activePlayerIndex, 1);
    return { ...next, drawProgress: { turn: next.turnNumber, remaining: next.drawProgress!.remaining - 1 } };
}

/** The entire required turn draw completes before either player can activate effects. */
export function isDrawingForTurn(state: GameState): boolean {
    return state.currentPhase === Phase.LAUNCH && !state.winner
        && (state.drawProgress?.turn !== state.turnNumber || state.drawProgress.remaining > 0);
}
