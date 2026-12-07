import { Attribute, CardType, PawnType, Position } from '../../../types';
import { sourceZone } from '../../../game/field';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Condition, Require } from '../../engine/Requirements';
import { Effect } from '../../engine/Effects';

export default [{
    cardData: {
        id: 'P_Floating_Mountain_In_The_Sky',
        name: 'Floating Mountain in The Sky',
        type: CardType.PAWN,
        attribute: Attribute.AIR,
        pawnType: PawnType.ELEMENTAL,
        level: 9,
        atk: 110,
        def: 240,
        rarity: 'Common',
        effectText: 'When this card is summoned in attack, switch it to defense. Once per turn: target 1 Pawn on the field, it gains 110 ATK until the end of the next turn.'
    },
    effect: {
        mandatoryReactions: ['summon'],
        onSummon: buildEffect([
            (state, context) => {
                if (sourceZone(state, context)?.position !== Position.ATTACK) return { halt: true };
            },
            Effect.ChangeSelfPosition(Position.DEFENSE)
        ]),
        canActivate: Condition.SoftOncePerTurn(),
        onActivate: buildEffect([
            Effect.SetSoftOncePerTurn(),
            Require.Target('pawn'),
            Effect.ModifyTargetStats(110, 0, 0, 'end_of_next_turn')
        ])
    }
}] satisfies CardModule;
