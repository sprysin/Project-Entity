import { Attribute, CardType, PawnType } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';

export default [{
    cardData: {
        id: 'P_Trick_Wolf', name: 'Trick Wolf', type: CardType.PAWN,
        level: 6, attribute: Attribute.EARTH, pawnType: PawnType.BEAST, rarity: 'Epic', atk: 60, def: 200,
        effectText: "You can only tribute summon this pawn with EARTH pawns. When this card is summoned destroy all pawns in it's adjacent and across zones."
    },
    effect: {
        tributeSummonFilter: card => card.attribute === Attribute.EARTH,
        mandatoryReactions: ['summon'],
        onSummon: buildEffect([Effect.DestroyPawnsAdjacentAndAcross()])
    }
}] satisfies CardModule;
