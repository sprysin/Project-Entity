import { Attribute, CardType, PawnSubtype, PawnType } from '../../../types';
import { matchesCardName } from '../../../game/cardHelpers';
import { Query } from '../../engine/Queries';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { CardModule } from '../../CardRegistry';

export default [{
    cardData: {
        id: 'P_Gluttonous_Amalgamation', name: 'Gluttonous Amalgamation', type: CardType.PAWN, pawnSubtype: PawnSubtype.VASSAL,
        attribute: Attribute.EARTH, pawnType: PawnType.PRIMAL, level: 10, atk: 280, def: 250, rarity: 'Epic',
        effectText: 'ON SUMMON: Add 1 "Monstrous Oven" or "Taste Test" from your deck to your hand. When this card declares an attack your opponent takes 10 damage.'
    },
    effect: {
        mandatoryReactions: ['summon'],
        onSummon: buildEffect([Effect.SearchDeck(card => matchesCardName(card, 'Monstrous Oven') || matchesCardName(card, 'Taste Test'))]),
        onAttackDeclared: buildEffect([Effect.DealDamage(Query.ActiveOpponent(), 10)])
    }
}] satisfies CardModule;
