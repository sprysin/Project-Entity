import { IEffect, CardType, Attribute, PawnType, Phase, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';

const effect: IEffect = {
    canActivateFromHand: (state, { playerIndex }) => state.players[playerIndex].pawnZones.some(zone =>
        zone && zone.position !== Position.HIDDEN && zone.card.pawnType === PawnType.BEAST),
    onHandActivate: buildEffect([Effect.SpecialSummonSelfFromHand(Position.DEFENSE)]),
    onPhaseChange: (state, context) => {
        if (state.currentPhase !== Phase.LAUNCH || state.activePlayerIndex !== context.playerIndex) return { newState: state, halted: true };
        const draftState = structuredClone(state);
        const player = draftState.players[context.playerIndex];
        const discardIndex = player.discard.findIndex(card => card.instanceId === context.card.instanceId && card.tributedByAction);
        const zoneIndex = player.pawnZones.findIndex(zone => zone === null);
        if (discardIndex === -1 || zoneIndex === -1) return { newState: draftState, halted: true };

        const [card] = player.discard.splice(discardIndex, 1);
        delete card.tributedByAction;
        player.pawnZones[zoneIndex] = {
            card,
            position: Position.ATTACK,
            hasAttacked: false,
            hasChangedPosition: false,
            summonedTurn: draftState.turnNumber,
            isSetTurn: false,
            specialSummoned: true,
            summonedFromDiscard: true,
        };
        return { newState: draftState };
    }
};

export default [
{ cardData: {
    id: 'P_Lingering_Lamb',
    name: 'Lingering Lamb',
    type: CardType.PAWN,
    rarity: 'Common',
    level: 1,
    attribute: Attribute.EARTH,
    pawnType: PawnType.BEAST,
    atk: 20,
    def: 50,
    effectText: 'If you control a Beast Pawn, special summon this card from your hand in defence. During your Launch Phase if this card was tributed by an Action or Condition effect, special summon this card from the discard pile.',
}, effect }
] satisfies CardModule;
