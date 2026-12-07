import { GameState, Phase, Player, Position } from '../types';
import { checkVictory } from './finishEffect';
import { cardRegistry } from '../cards/CardRegistry';
import { destroyFieldCard } from './attachments';
import { offerDirectAttackEvolution } from './evolutionSummons';
import { battleAttack, fieldStats, canPawnAttack, canAttackDirectly, canTargetForAttack, refreshFieldProperties, spendCancelledAttack } from './cardHelpers';

const quote = (value: string) => `"${value}"`;
const lpLoss = (player: Player, amount: number) => `${quote(player.name)} -${amount} LP.`;

/** The defender becomes public at the strike, before combat commits its position and reactions. */
export function battleReveal(state: GameState) {
    const action = state.deferredAction;
    if (action?.kind !== 'attack' || !action.strike || action.targetId === 'direct') return;
    return state.players[1 - state.activePlayerIndex].pawnZones.find(zone =>
        zone?.card.instanceId === action.targetId && zone.position === Position.HIDDEN);
}

/** Resolve the attacking Pawn against the rules used at impact. */
export function combatAttacker(gameState: GameState, attackerIndex: number) {
    if (!gameState || gameState.winner || gameState.currentPhase !== Phase.BATTLE || gameState.turnNumber === 1) return;
    const attacker = gameState.players[gameState.activePlayerIndex].pawnZones[attackerIndex];
    if (!attacker || attacker.position !== Position.ATTACK) return;
    if (attacker.attacksRemaining !== undefined ? attacker.attacksRemaining <= 0 : attacker.hasAttacked) return;
    if (canPawnAttack(gameState, gameState.activePlayerIndex, attacker)) return attacker;
}

export function applyAttackDeclaration(state: GameState, attackerIndex: number): GameState {
    const playerIndex = state.activePlayerIndex;
    const card = state.players[playerIndex].pawnZones[attackerIndex]?.card;
    if (!card || state.attackReplay) return state;
    const handler = cardRegistry.getEffect(card.id)?.onAttackDeclared;
    return handler ? checkVictory(handler(state, { card, playerIndex }).newState) : state;
}

/** Resolve already-authorized combat. No timers, DOM access, or animation callbacks. */
export function resolveCombat(gameState: GameState, attackerIndex: number, targetIndex: number | 'direct'): GameState {
    const attacker = combatAttacker(gameState, attackerIndex);
    if (!attacker) return gameState;
    const activeIndex = gameState.activePlayerIndex;
    const opponentIndex = 1 - activeIndex;
    if (targetIndex === 'direct' && !canAttackDirectly(gameState, activeIndex, attacker.card)) return gameState;
    if (targetIndex !== 'direct') {
        const target = gameState.players[opponentIndex].pawnZones[targetIndex];
        if (!target || !canTargetForAttack(gameState, activeIndex, target)) return gameState;
    }

    const logs: string[] = [];
    let damageSource = attacker.card;
    let damagePlayerIndex = activeIndex;
    let battleDamage = 0;
    const players = structuredClone(gameState.players);
    const activePlayer = players[activeIndex];
    const opponent = players[opponentIndex];
    const attackingPawn = { ...activePlayer.pawnZones[attackerIndex]! };
    const attackingAtk = battleAttack(gameState, attackingPawn, targetIndex === 'direct' ? undefined : opponent.pawnZones[targetIndex]);
    let destroyedByAttacker: typeof attackingPawn.card | undefined;
    const battleDestroyed: typeof attackingPawn.card[] = [];
    const victories: { pawnId: string; target: typeof attackingPawn.card }[] = [];
    const destructionState = { ...gameState, players };
    const battleOpponent = targetIndex === 'direct' ? undefined : players[opponentIndex].pawnZones[targetIndex]?.card;
    const destroyByBattle = (card: typeof attackingPawn.card) => {
        const other = card.instanceId === attackingPawn.card.instanceId ? battleOpponent : attackingPawn.card;
        if (other && cardRegistry.getEffect(other.id)?.preventsBattleDestructionOfOpponent) return false;
        if (!players.some(player => player.pawnZones.some(zone => zone?.card.instanceId === card.instanceId))) return false;
        if (!destroyFieldCard(destructionState, card.instanceId, 'battle', card.instanceId === attackingPawn.card.instanceId ? opponentIndex : activeIndex)) return false;
        if (other) victories.push({ pawnId: other.instanceId, target: card });
        if (players.some(player => player.discard.some(value => value.instanceId === card.instanceId))) battleDestroyed.push(card);
        return true;
    };
    let revealedSwitch: typeof attackingPawn.card | undefined;

    if (targetIndex === 'direct') {
        battleDamage = attackingAtk;
        opponent.lp -= attackingAtk;
        logs.push(`${quote(attackingPawn.card.name)} attacked directly. ${lpLoss(opponent, attackingAtk)}`);
    } else {
        const defending = opponent.pawnZones[targetIndex];
        if (!defending) return gameState;
        const defendingPawn = { ...defending, position: defending.position === Position.HIDDEN ? Position.DEFENSE : defending.position };
        if (defending.position === Position.HIDDEN) {
            opponent.pawnZones[targetIndex] = defendingPawn;
            refreshFieldProperties(destructionState);
            if (cardRegistry.getEffect(defendingPawn.card.id)?.onSwitch) revealedSwitch = defendingPawn.card;
        }
        const defendingStats = fieldStats(destructionState, defendingPawn);
        const reveal = defending.position === Position.HIDDEN
            ? `${quote(defendingPawn.card.name)} flipped face up. `
            : '';

        if (defendingPawn.position === Position.ATTACK) {
            const difference = attackingAtk - defendingStats.atk;
            if (difference > 0) {
                battleDamage = difference;
                opponent.lp -= difference;
                const destroyed = destroyByBattle(defendingPawn.card);
                if (destroyed) destroyedByAttacker = defendingPawn.card;
                logs.push(`${reveal}${quote(attackingPawn.card.name)} ${destroyed ? 'destroyed' : 'battled'} ${quote(defendingPawn.card.name)} by battle. ${lpLoss(opponent, difference)}`);
            } else if (difference < 0) {
                battleDamage = -difference;
                damageSource = defendingPawn.card;
                damagePlayerIndex = opponentIndex;
                activePlayer.lp += difference;
                const destroyed = destroyByBattle(attackingPawn.card);
                logs.push(`${reveal}${quote(defendingPawn.card.name)} ${destroyed ? 'destroyed' : 'battled'} ${quote(attackingPawn.card.name)} by battle. ${lpLoss(activePlayer, -difference)}`);
            } else {
                destroyByBattle(attackingPawn.card);
                destroyByBattle(defendingPawn.card);
                logs.push(`${reveal}${quote(attackingPawn.card.name)} and ${quote(defendingPawn.card.name)} battled with equal ATK.`);
            }
        } else if (attackingAtk > defendingStats.def) {
            const destroyed = destroyByBattle(defendingPawn.card);
            if (destroyed) destroyedByAttacker = defendingPawn.card;
            logs.push(`${reveal}${quote(attackingPawn.card.name)} ${destroyed ? 'destroyed' : 'battled'} ${quote(defendingPawn.card.name)} by battle.`);
        } else if (attackingAtk < defendingStats.def) {
            const recoil = defendingStats.def - attackingAtk;
            battleDamage = recoil;
            damageSource = defendingPawn.card;
            damagePlayerIndex = opponentIndex;
            activePlayer.lp -= recoil;
            logs.push(`${reveal}${quote(attackingPawn.card.name)} attacked ${quote(defendingPawn.card.name)}. ${lpLoss(activePlayer, recoil)}`);
        } else {
            logs.push(`${reveal}${quote(attackingPawn.card.name)} attacked ${quote(defendingPawn.card.name)}; neither Pawn was destroyed.`);
        }
    }

    const placedAttacker = activePlayer.pawnZones[attackerIndex];
    if (placedAttacker) {
        spendCancelledAttack(placedAttacker);
    }
    players[activeIndex] = activePlayer;
    players[opponentIndex] = opponent;
    const amount = battleDamage;
    const damageEvents = amount > 0 ? [...(destructionState.damageEvents ?? []), {
        card: { ...damageSource }, playerIndex: damagePlayerIndex, amount, kind: 'battle' as const
    }] : destructionState.damageEvents;
    let next: GameState = { ...destructionState, attacksThisTurn: [...(gameState.attacksThisTurn ?? []).filter(event => event.turn === gameState.turnNumber), { turn: gameState.turnNumber, card: { ...attackingPawn.card }, playerIndex: activeIndex }], damageEvents, players: players as [Player, Player], log: [...logs, ...destructionState.log].slice(0, 50) };
    for (const card of battleDestroyed) {
        const playerIndex = next.players.findIndex(player => player.discard.some(value => value.instanceId === card.instanceId));
        if (playerIndex >= 0 && cardRegistry.getEffect(card.id)?.onBattleDestroyed) {
            next.pendingReactions = [...(next.pendingReactions ?? []), { card, playerIndex, trigger: 'battle_destroyed', battleAttacker: attackingPawn.card }];
        }
    }
    if (destroyedByAttacker) {
        const handler = cardRegistry.getEffect(attackingPawn.card.id)?.onBattleDestroy;
        if (handler && !cardRegistry.getEffect(attackingPawn.card.id)?.battleDestroyReaction
            && activePlayer.pawnZones.some(z => z?.card.instanceId === attackingPawn.card.instanceId)) {
            next.pendingTriggers = [...(next.pendingTriggers ?? []), {
                context: { card: attackingPawn.card, playerIndex: activeIndex, destroyedCard: destroyedByAttacker },
                trigger: 'battle_destroy'
            }];
        }
    }
    for (const { pawnId, target } of victories) {
        // Use the pre-battle attachments so a simultaneous destruction still counts.
        gameState.players.forEach((player, playerIndex) => {
            if (!gameState.players[1 - playerIndex].pawnZones.some(zone => zone?.card.instanceId === target.instanceId)) return;
            for (const zone of player.actionZones) {
                if (zone && zone.position !== Position.HIDDEN && zone.attachedToInstanceIds?.includes(pawnId)
                    && cardRegistry.getEffect(zone.card.id)?.attachedBattleDestroyReaction) {
                    next.pendingReactions = [...(next.pendingReactions ?? []), { card: zone.card, playerIndex, trigger: 'battle_destroy', destroyedCard: target }];
                }
            }
        });
        const playerIndex = players.findIndex(player => player.pawnZones.some(zone => zone?.card.instanceId === pawnId));
        if (playerIndex < 0) continue;
        const card = players[playerIndex].pawnZones.find(zone => zone?.card.instanceId === pawnId)!.card;
        if (cardRegistry.getEffect(card.id)?.battleDestroyReaction) {
            next.pendingReactions = [...(next.pendingReactions ?? []), { card, playerIndex, trigger: 'battle_destroy', destroyedCard: target }];
        }
    }
    const rewards = (next.battleRewards ?? []).filter(reward => reward.turn === next.turnNumber);
    const earned = rewards.filter(reward => victories.some(victory => victory.pawnId === reward.pawnId && victory.target.instanceId === reward.targetId));
    next.battleRewards = rewards.filter(reward => !earned.includes(reward));
    for (const reward of earned) next.pendingTriggers = [...(next.pendingTriggers ?? []), {
        context: { card: reward.card, playerIndex: reward.playerIndex,
            destroyedCard: victories.find(victory => victory.target.instanceId === reward.targetId)!.target },
        trigger: 'battle_destroy'
    }];
    if (cardRegistry.getEffect(attackingPawn.card.id)?.onAttackCompleted) {
        next.pendingReactions = [...(next.pendingReactions ?? []), { card: attackingPawn.card, playerIndex: activeIndex, trigger: 'attack_completed' }];
    }
    if (targetIndex === 'direct' && placedAttacker) offerDirectAttackEvolution(next, activeIndex, placedAttacker.card);
    if (revealedSwitch) next.pendingReactions = [...(next.pendingReactions ?? []), { card: revealedSwitch, playerIndex: opponentIndex, trigger: 'switch' }];
    return checkVictory(next);

}
