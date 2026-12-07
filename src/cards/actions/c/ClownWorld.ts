import { ActionSubtype, CardType } from '../../../types';
import { CardModule } from '../../CardRegistry';

export default [{
    cardData: {
        id: 'A_Clown_World',
        name: 'Clown World',
        type: CardType.ACTION,
        actionSubtype: ActionSubtype.LAND,
        rarity: 'Common',
        level: 0,
        atk: 0,
        def: 0,
        effectText: 'All Pawn card names become "Clown" while face-up on the field. If a Pawn is destroyed, it is sent to the hand.'
    },
    effect: {
        pawnNameOverride: 'Clown',
        destroyedPawnDestination: 'hand'
    }
}] satisfies CardModule;
