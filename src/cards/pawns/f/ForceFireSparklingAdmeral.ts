import { Attribute, Card, CardType, PawnSubtype, PawnType } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Condition, Require } from '../../engine/Requirements';

const firePawn = (card: Card) => card.type === CardType.PAWN && card.attribute === Attribute.FIRE;
const retaliation = 'retaliation';

export default [{
    cardData: {
        id: 'P_Force_Fire_Sparkling_Admeral', name: 'Force Fire Sparkling Admeral',
        type: CardType.PAWN, pawnSubtype: PawnSubtype.MERGE,
        mergeMaterials: ['Force Fire Sparkling Commander', 'Spark Popper'],
        rarity: 'Legendary', level: 8, attribute: Attribute.FIRE, pawnType: PawnType.DEMON, atk: 265, def: 160,
        effectText: 'ON SUMMON: Add 2 Fire Pawns from your Discard to your hand.\nOnce Per turn: If your opponent takes effect damage target 1 card on the field, destroy it.'
    },
    effect: {
        mandatoryReactions: ['summon', 'effect_damage'],
        onSummon: buildEffect([Effect.RecoverDiscardCards(firePawn, 2)]),
        onOpponentEffectDamage: buildEffect([
            (state, context) => {
                if (context.execution !== 'resolve' && !Condition.SoftOncePerTurn(retaliation)(state, context)) return { halt: true };
            },
            Effect.RequireFaceUpSource(),
            Effect.SetSoftOncePerTurn(retaliation),
            Require.Target('any'), Effect.DestroyTarget()
        ])
    }
}] satisfies CardModule;
