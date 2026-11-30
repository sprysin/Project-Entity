import { Attribute, CardType, PawnType } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Require } from '../../engine/Requirements';

export default [{ cardData: {
    id: 'P_Snow_Bear', name: 'Snow Bear', type: CardType.PAWN,
    rarity: 'Common', level: 5, attribute: Attribute.WATER, pawnType: PawnType.BEAST, atk: 200, def: 200,
    effectText: 'If this card switches its battle position, target 1 Pawn on the field and return it to the hand during the next End Phase.'
}, effect: {
    mandatoryReactions: ['position_changed'],
    onPositionChanged: buildEffect([Require.Target('pawn'), Effect.ReturnTargetAtNextEndPhase()])
} }] satisfies CardModule;
