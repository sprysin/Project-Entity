import { Attribute, CardType, PawnSubtype, PawnType } from '../../types';
import type { CardDefinition, CardModule } from '../CardRegistry';
import { flintlockMaterial } from './InflamedEmberArmor';
import { buildEffect } from '../engine/Builder';
import { Effect } from '../engine/Effects';
import { Require } from '../engine/Requirements';

export const shroudedArmor = {
    id: 'P_ShroudedArmor',
    name: flintlockMaterial,
    type: CardType.PAWN,
    pawnType: PawnType.ELEMENTAL,
    pawnSubtype: PawnSubtype.FLINT,
    evolutionTrigger: 'direct_attack',
    attribute: Attribute.DARK,
    level: 4,
    atk: 80,
    def: 120,
    rarity: 'Common',
    effectText: 'NORMAL SUMMON: target 1 pawn on the field it gains 30 DEF.\nTRIGGER: When this card attacks directly.',
} satisfies CardDefinition;

export default [{
    cardData: shroudedArmor,
    effect: {
        normalSummonOnly: true,
        onSummon: buildEffect([Require.Target('pawn'), Effect.ModifyTargetStats(0, 30)]),
    },
}] satisfies CardModule;
