import { Attribute, CardType, PawnType, Position } from '../../../types';
import { sourceZone } from '../../../game/field';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';

export default [{
    cardData: {
        id: 'P_Guppy_Guardian',
        name: 'Guppy Guardian',
        type: CardType.PAWN,
        rarity: 'Common',
        level: 5,
        attribute: Attribute.WATER,
        pawnType: PawnType.AQUATIC,
        atk: 180, def: 200,
        effectText: 'When this card destroys a Pawn by battle, you can switch this card to defense.'
    },
    effect: {
        battleDestroyReaction: true,
        onBattleDestroy: buildEffect([
            (state, context) => {
                if (sourceZone(state, context)?.position !== Position.ATTACK) return { halt: true };
            },
            Effect.ChangeSelfPosition(Position.DEFENSE)
        ])
    }
}] satisfies CardModule;
