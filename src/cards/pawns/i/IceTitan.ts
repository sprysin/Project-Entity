import { Attribute, CardType, PawnType } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Require } from '../../engine/Requirements';

export default [{ cardData: {
    id: 'P_Ice_Titan', name: 'Ice titan', type: CardType.PAWN,
    rarity: 'Rare', level: 7, attribute: Attribute.WATER, pawnType: PawnType.PRIMAL, atk: 200, def: 210,
    effectText: 'When this card attacks, neither player can activate Conditions. If this card destroys a pawn by battle target 1 pawn your opponent controls switch its battle position.'
}, effect: {
    preventsConditionsDuringAttack: true,
    battleDestroyReaction: true,
    mandatoryReactions: ['battle_destroy'],
    onBattleDestroy: buildEffect([Require.Target('pawn', 'both', 'opponent'), Effect.ChangeTargetPosition('toggle')])
} }] satisfies CardModule;
