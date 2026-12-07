import { Attribute, CardType, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';

export default [{
    cardData: {
        id: 'P_Spark_Popper', name: 'Spark Popper', type: CardType.PAWN,
        attribute: Attribute.FIRE, pawnType: PawnType.DEMON, rarity: 'Common', level: 1, atk: 10, def: 10,
        effectText: 'Once per turn: special summon this card from your hand, both players take 10 damage. You can only use this effect if you control a fire Pawn.'
    },
    effect: {
        canActivateFromHand: (state, context) => state.players[context.playerIndex].pawnZones.some(zone =>
            zone && zone.position !== Position.HIDDEN && zone.card.attribute === Attribute.FIRE),
        onHandActivate: buildEffect([
            Effect.ReserveInstanceUse(),
            Effect.SpecialSummonSelfFromHand(),
            Effect.DealDamageToBoth(10)
        ])
    }
}] satisfies CardModule;
