import { CardType, PawnSubtype } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { controlledDestroyedPawns } from '../../engine/Queries';

export default [{
    cardData: {
        id: 'C_Husk_Of_Remembrance', name: 'Husk of Remembrance', type: CardType.CONDITION,
        isAttached: true, rarity: 'Epic', level: 0, atk: 0, def: 0,
        effectText: 'When a pawn you control is destroyed special summon 1 token with the same name, level, original ATK, and original DEF to your field and attach this card to it. If either card leaves the field, destroy the other.'
    },
    effect: {
        canActivate: (state, context) => controlledDestroyedPawns({ ...context, fieldDestructions: state.response?.fieldDestructions }).length > 0,
        onActivate: buildEffect([Effect.AttachToDestroyedPawnToken('P_Husk_Of_Remembrance_Token')])
    }
}, {
    cardData: {
        id: 'P_Husk_Of_Remembrance_Token', name: 'Husk of Remembrance Token', type: CardType.PAWN,
        pawnSubtype: PawnSubtype.TOKEN, rarity: 'Common', level: 1, atk: 0, def: 0, effectText: ''
    },
    effect: {}
}] satisfies CardModule;
