import { ActionSubtype, Attribute, CardType, PawnType } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';

const medicineId = 'A_Mixed_Medicine';
const shuffleMedicine = (count: number) => buildEffect([
    Effect.ShuffleBombsIntoDeck(medicineId, count, (_state, context) => 1 - context.playerIndex)
]);

export default [{
    cardData: {
        id: 'P_Bombastic_Battle_Medic',
        name: 'Bombastic Battle Medic',
        type: CardType.PAWN,
        rarity: 'Rare',
        level: 7,
        attribute: Attribute.NORMAL,
        pawnType: PawnType.ARCANE,
        atk: 200,
        def: 210,
        effectText: 'When this card is summoned add 2 "Mixed Medicine" Bombs to your opponents deck. When this card destroys a Pawn by battle add 1 "Mixed Medicine" Bomb to your opponents deck. Mixed Medicine: ON DRAW: Gain 30 life points.'
    },
    effect: {
        mandatoryReactions: ['summon', 'battle_destroy'],
        battleDestroyReaction: true,
        onSummon: shuffleMedicine(2),
        onBattleDestroy: shuffleMedicine(1)
    }
}, {
    cardData: {
        id: medicineId, name: 'Mixed Medicine', type: CardType.ACTION,
        actionSubtype: ActionSubtype.BOMB, rarity: 'Common', level: 0, atk: 0, def: 0,
        effectText: 'ON DRAW: Gain 30 life points.'
    },
    effect: { onDraw: buildEffect([Effect.RestoreLP((_state, context) => context.playerIndex, 30)]) }
}] satisfies CardModule;
