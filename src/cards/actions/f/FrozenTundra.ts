import { ActionSubtype, CardType } from '../../../types';
import { CardModule } from '../../CardRegistry';

export default [{ cardData: {
    id: 'A_Frozen_Tundra', name: 'Frozen Tundra', type: CardType.ACTION,
    actionSubtype: ActionSubtype.LAND, rarity: 'Uncommon', level: 0, atk: 0, def: 0,
    effectText: 'Neither player can manually switch battle positions of their Pawns. If an "Ice" Pawn is attacked lower the ATK of the attacker by 5 x the level of the "Ice" Pawn.'
}, effect: {
    preventsManualPositionChanges: true,
    battleAttackModifier: (_state, _context, _attacker, defender) =>
        /\bice\b/i.test(defender.card.name) ? -5 * defender.card.level : 0
} }] satisfies CardModule;
