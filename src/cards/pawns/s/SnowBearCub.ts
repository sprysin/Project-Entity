import { Attribute, CardType, PawnType } from '../../../types';
import { matchesCardName } from '../../../game/cardHelpers';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Require } from '../../engine/Requirements';

export default [{ cardData: {
    id: 'P_Snow_Bear_Cub', name: 'Snow Bear Cub', type: CardType.PAWN,
    rarity: 'Common', level: 3, attribute: Attribute.WATER, pawnType: PawnType.BEAST, atk: 110, def: 120,
    effectText: 'If this card switches its battle position, target 1 Action/Condition on the field and return it to the hand. If this card is destroyed summon 1 "Snow Bear" from your hand or Discard.'
}, effect: {
    mandatoryReactions: ['position_changed', 'destroyed'],
    onPositionChanged: buildEffect([Require.Target('action'), Effect.ReturnTargetToHand()]),
    onDestroyed: buildEffect([Effect.SpecialSummonCards('hand or discard', card => matchesCardName(card, 'Snow Bear'), 1, false)])
} }] satisfies CardModule;
