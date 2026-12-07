import { activeLand, fieldEntries } from './field';
import { ActionSubtype, ConditionSubtype, EffectTrigger, GameState, Card, CardContext, CardType, PawnSubtype, PlacedCard, Player, Position, SelectionLocation } from '../types';
import { cardRegistry } from '../cards/CardRegistry';
import { resolutionRandom } from './destructionChoices';

export const isToken = (card: Pick<Card, 'pawnSubtype'>): boolean => card.pawnSubtype === PawnSubtype.TOKEN;
export const isBomb = (card: Pick<Card, 'actionSubtype'>): boolean => card.actionSubtype === ActionSubtype.BOMB;
export const isGeneratedCard = (card: Pick<Card, 'pawnSubtype' | 'actionSubtype'>): boolean => isToken(card) || isBomb(card);
export const isReservePawn = (card: Pick<Card, 'pawnSubtype'>): boolean =>
    card.pawnSubtype === PawnSubtype.VASSAL || card.pawnSubtype === PawnSubtype.MERGE || card.pawnSubtype === PawnSubtype.FLINTLOCK;
export const isContract = (card: Card): boolean => card.type === CardType.ACTION && card.actionSubtype === ActionSubtype.CONTRACT
    || card.type === CardType.CONDITION && card.conditionSubtype === ConditionSubtype.CONTRACT;
export const canTribute = (card: Card): boolean => !card.cannotBeTributed && !card.tributeBlockedThisTurn;
export const canTributeForSummon = (card: Card, summoned: Card): boolean => canTribute(card) && (cardRegistry.getEffect(summoned.id)?.tributeSummonFilter?.(card) ?? true);
export const matchesCardName = (card: Card, name: string): boolean => card.name.toLowerCase() === name.toLowerCase();
export const isMandatoryReaction = (card: Card, trigger: EffectTrigger): boolean => {
    const mandatory = cardRegistry.getEffect(card.id)?.mandatoryReactions;
    return mandatory === true || !!mandatory && mandatory.includes(trigger);
};
export const matchesCardGroup = (card: Card, group: string): boolean => card.name.toLowerCase().includes(group.toLowerCase());
export const canTargetWithEffect = (card: Card): boolean => !card.effectTargetBlockedThisTurn;
export const canSetPawn = (card: Card): boolean => !isToken(card);

export const canPawnAttack = (state: GameState, playerIndex: number, zone: PlacedCard): boolean =>
    !fieldEntries(state).some(({ zone: source }) => source.position !== Position.HIDDEN
        && source.attachedToInstanceIds?.includes(zone.card.instanceId)
        && cardRegistry.getEffect(source.card.id)?.preventsAttachedPawnAttacks)
    && (cardRegistry.getEffect(zone.card.id)?.canAttack?.(state, { card: zone.card, playerIndex }, zone) ?? true);

/** Multiple guards allow any guarded Pawn, while blocking other Pawns and direct attacks. */
export function canTargetForAttack(state: GameState, playerIndex: number, target: PlacedCard | 'direct'): boolean {
    const defendingPawns = state.players[1 - playerIndex].pawnZones;
    const guards = fieldEntries(state).flatMap(({ zone }) => zone.position !== Position.HIDDEN
        && cardRegistry.getEffect(zone.card.id)?.restrictsAttackTargetsToAttached
        ? (zone.attachedToInstanceIds ?? []).filter(id => defendingPawns.some(pawn => pawn?.card.instanceId === id)) : []);
    return !guards.length || target !== 'direct' && guards.includes(target.card.instanceId);
}

export const canAttackDirectly = (state: GameState, playerIndex: number, card: Card): boolean => {
    const zone = state.players[playerIndex].pawnZones.find(zone => zone?.card.instanceId === card.instanceId);
    return !(zone?.pawnOnlyAttacks && (zone.attacksRemaining ?? 1) <= zone.pawnOnlyAttacks)
        && canTargetForAttack(state, playerIndex, 'direct') && (!state.players[1 - playerIndex].pawnZones.some(Boolean)
        || (cardRegistry.getEffect(card.id)?.canAttackDirectly?.(state, { card, playerIndex }) ?? false));
};

/** Both rows use left-to-right board indices, so equal indices share a column. */
export function opposingPawnInColumn(state: GameState, context: CardContext): PlacedCard | null {
    const index = state.players[context.playerIndex].pawnZones.findIndex(zone => zone?.card.instanceId === context.card.instanceId);
    return index < 0 ? null : state.players[1 - context.playerIndex].pawnZones[index];
}

/** Current combat stats, including a card's continuous field modifier. */
export function fieldStats(state: GameState, placement: PlacedCard): { atk: number; def: number } {
    const { card } = placement;
    if (placement.position === Position.HIDDEN) return { atk: placement.attackOverride?.turn === state.turnNumber ? placement.attackOverride.value : card.atk, def: card.def };
    const modifier = cardRegistry.getEffect(card.id)?.fieldStatModifier;
    const playerIndex = state.players.findIndex(player => player.pawnZones.some(zone => zone?.card.instanceId === card.instanceId));
    if (playerIndex < 0) return { atk: card.atk, def: card.def };
    const bonus = modifier?.(state, { card, playerIndex }, placement) ?? {};
    let atk = card.atk + (bonus.atk ?? 0), def = card.def + (bonus.def ?? 0);
    for (const entry of fieldEntries(state)) {
        if (entry.zone.position === Position.HIDDEN) continue;
        const modifier = cardRegistry.getEffect(entry.zone.card.id)?.LingeringStatModifier?.(state,
            { card: entry.zone.card, playerIndex: entry.target.playerIndex }, placement, playerIndex);
        atk += modifier?.atk ?? 0; def += modifier?.def ?? 0;
    }
    return { atk: Math.max(0, placement.attackOverride?.turn === state.turnNumber ? placement.attackOverride.value : atk), def: Math.max(0, def) };
}

export function battleAttack(state: GameState, attacker: PlacedCard, defender?: PlacedCard | null): number {
    let { atk } = fieldStats(state, attacker);
    if (!defender) return atk;
    for (const { zone, target } of fieldEntries(state)) {
        if (zone.position === Position.HIDDEN) continue;
        atk += cardRegistry.getEffect(zone.card.id)?.battleAttackModifier?.(state,
            { card: zone.card, playerIndex: target.playerIndex }, attacker, defender) ?? 0;
    }
    return Math.max(0, atk);
}

export function displayPawnStats(state: GameState, pawn: PlacedCard): { atk: number; def: number } {
    const stats = fieldStats(state, pawn);
    const attack = state.deferredAction;
    if (pawn.position !== Position.ATTACK || attack?.kind !== 'attack' || attack.attackerId !== pawn.card.instanceId) return stats;
    const defender = state.players[1 - state.activePlayerIndex].pawnZones.find(zone => zone?.card.instanceId === attack.targetId);
    return defender && defender.position !== Position.HIDDEN ? { ...stats, atk: battleAttack(state, pawn, defender) } : stats;
}

export function cardsAtLocation(player: Player, location: SelectionLocation, state?: GameState): { card: Card; index: number }[] {
    if (location !== 'field') return player[location].map((card, index) => ({ card, index }));
    return [...player.pawnZones, ...player.actionZones, ...(state ? [activeLand(state)] : [])].flatMap((zone, index) => zone ? [{ card: zone.card, index }] : []);
}

/** A negated or declined attack still spends one of the Pawn's attacks. */
export function spendCancelledAttack(zone: PlacedCard): void {
    if (zone.pawnOnlyAttacks && (zone.attacksRemaining ?? 1) <= zone.pawnOnlyAttacks) zone.pawnOnlyAttacks--;
    if (zone.attacksRemaining !== undefined) zone.attacksRemaining = Math.max(0, zone.attacksRemaining - 1);
    zone.hasAttacked = zone.attacksRemaining === undefined || zone.attacksRemaining <= 0;
}

export function shuffleDeck(deck: Card[]): void {
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(resolutionRandom(Math.random) * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
}

export function setPawnPosition(zone: PlacedCard, position: Position): void {
    if (position === Position.HIDDEN) {
        if (!canSetPawn(zone.card)) return;
        zone.hasUsedWhileOnField = false;
        delete zone.destructionPreventionsUsed;
        delete zone.counters;
        delete zone.pawnTypeOverride;
    }
    zone.position = position;
}

export function clearFieldReduction(card: Card): Card {
    const { fieldAtkReduction, fieldOriginalAttribute, fieldOriginalPawnType, fieldOriginalName, tributeBlockedThisTurn, effectTargetBlockedThisTurn, ...rest } = card;
    return { ...rest, name: fieldOriginalName ?? card.name, atk: card.atk + (fieldAtkReduction ?? 0), ...(fieldOriginalAttribute === undefined ? {} : { attribute: fieldOriginalAttribute }),
        ...(fieldOriginalPawnType === undefined ? {} : { pawnType: fieldOriginalPawnType }) };
}

/** Recompute temporary and continuous Pawn properties from their field-entry values. */
export function refreshFieldProperties(state: GameState): void {
    const pawns = state.players.flatMap((player, playerIndex) => player.pawnZones.flatMap(zone => zone ? [{ zone, playerIndex }] : []));
    const sources = fieldEntries(state).filter(({ zone }) => zone.position !== Position.HIDDEN);
    const name = sources.reduce<string | undefined>((override, { zone }) => cardRegistry.getEffect(zone.card.id)?.pawnNameOverride ?? override, undefined);
    for (const { zone } of pawns) {
        if (name !== undefined && zone.position !== Position.HIDDEN) {
            zone.card.fieldOriginalName ??= zone.card.name;
            zone.card.name = name;
        } else if (zone.card.fieldOriginalName !== undefined) {
            zone.card.name = zone.card.fieldOriginalName;
            delete zone.card.fieldOriginalName;
        }
        if (zone.card.fieldOriginalPawnType !== undefined) zone.card.pawnType = zone.card.fieldOriginalPawnType;
        if (zone.pawnTypeOverride?.dueTurn !== undefined && zone.pawnTypeOverride.dueTurn < state.turnNumber) delete zone.pawnTypeOverride;
        if (zone.position !== Position.HIDDEN && zone.pawnTypeOverride) {
            zone.card.fieldOriginalPawnType ??= zone.card.pawnType;
            zone.card.pawnType = zone.pawnTypeOverride.value;
        }
    }
    for (const { zone: source, target } of sources) {
        const modifier = cardRegistry.getEffect(source.card.id)?.pawnTypeModifier;
        if (!modifier) continue;
        for (const { zone, playerIndex } of pawns) {
            if (zone.position === Position.HIDDEN) continue;
            const value = modifier(state, { card: source.card, playerIndex: target.playerIndex }, zone, playerIndex);
            if (value !== undefined && value !== zone.card.pawnType) {
                zone.card.fieldOriginalPawnType ??= zone.card.pawnType;
                zone.card.pawnType = value;
            }
        }
    }
}

/**
 * Checks whether a card's activation conditions are met.
 * Shared by UI adapters without depending on React.
 */
export const checkActivationConditions = (gameState: GameState, card: Card, playerIndex: number): boolean => {
    const effect = cardRegistry.getEffect(card.id);
    if (!effect?.canActivate) return true; // No restrictions = always activatable
    const context: CardContext = { card, playerIndex };
    return effect.canActivate(gameState, context);
};

/**
 * Checks if a card has an ignition (manual) effect that can be triggered from the field.
 */
export const hasOnActivateEffect = (card: Card): boolean => {
    const effect = cardRegistry.getEffect(card.id);
    return !!effect?.onActivate;
};
