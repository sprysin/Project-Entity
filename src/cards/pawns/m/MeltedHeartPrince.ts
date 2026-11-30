import { Attribute, CardType, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Cost } from '../../engine/Costs';
import { Effect } from '../../engine/Effects';

export default [{ cardData: {
    id: 'P_Melted_Heart_Prince', name: 'Melted Heart Prince', type: CardType.PAWN,
    rarity: 'Mythic', level: 7, attribute: Attribute.WATER, pawnType: PawnType.ARCANE, atk: 110, def: 40,
    effectText: 'When this card is summoned switch all Pawns on the field to defense, and you take damage equal to the number X 30. If this card is destroyed you can pay 110 LP to special summon this card to your opponents field, and if you do, Void it when it leaves the field.'
}, effect: {
    mandatoryReactions: ['summon'],
    onSummon: buildEffect([Effect.ChangeAllPawnPositions('both', Position.DEFENSE,
        count => Effect.DealDamage((_state, context) => context.playerIndex, count * 30))]),
    onDestroyed: buildEffect([
        Cost.PayLP(110),
        Effect.SpecialSummonSelfFromDiscard({ playerIndex: (_state, context) => 1 - context.playerIndex, voidOnLeave: true })
    ])
} }] satisfies CardModule;
