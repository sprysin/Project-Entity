import { Attribute, CardType, PawnType, Phase, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Condition } from '../../engine/Requirements';

const endPhase = 'end_phase';

export default [{
    cardData: {
        id: 'P_Crystalized_Snowflake',
        name: 'Crystalized Snowflake',
        type: CardType.PAWN,
        attribute: Attribute.WATER,
        pawnType: PawnType.ELEMENTAL,
        rarity: 'Common',
        level: 1,
        atk: 0,
        def: 0,
        effectText: 'If you control no Pawns or if you only control Water type Pawns, special summon this card from the hand. During the end phase destroy this card.'
    },
    effect: {
        canActivateFromHand: (state, { playerIndex }) => state.players[playerIndex].pawnZones.every(zone =>
            !zone || zone.position !== Position.HIDDEN && zone.card.attribute === Attribute.WATER),
        onHandActivate: buildEffect([Effect.SpecialSummonSelfFromHand()]),
        onPhaseChange: buildEffect([
            (state, context) => {
                if (state.currentPhase !== Phase.END || context.execution !== 'resolve' && !Condition.SoftOncePerTurn(endPhase)(state, context)) {
                    return { halt: true };
                }
            },
            Effect.RequireFaceUpSource(),
            Effect.SetSoftOncePerTurn(endPhase),
            Effect.DestroySelf()
        ])
    }
}] satisfies CardModule;
