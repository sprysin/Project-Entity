import { Attribute, CardType, PawnSubtype, PawnType } from '../../types';
import type { CardDefinition, CardModule } from '../CardRegistry';
import { buildEffect } from '../engine/Builder';
import { Effect } from '../engine/Effects';
import { Query } from '../engine/Queries';

export const flintlockMaterial = 'Shrouded Armor';

export const inflamedEmberArmor = {
    id: 'P_InflamedEmberArmor',
    name: 'Inflamed Ember Armor',
    type: CardType.PAWN,
    pawnSubtype: PawnSubtype.FLINTLOCK,
    pawnType: PawnType.ELEMENTAL,
    attribute: Attribute.FIRE,
    level: 4,
    atk: 190,
    def: 120,
    rarity: 'Common',
    evolutionMaterial: flintlockMaterial,
    effectText: 'On Summon: Your opponent loses 20 LP.',
} satisfies CardDefinition;

export default [{
    cardData: inflamedEmberArmor,
    effect: {
        mandatoryReactions: ['summon'],
        onSummon: buildEffect([Effect.DealDamage(Query.ActiveOpponent(), 20)]),
    },
}] satisfies CardModule;
