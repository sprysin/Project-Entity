import { Attribute, CardType, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';

export default [{
    cardData: {
        id: 'P_Soldier_Training_Dummy', name: 'Soldier Training Dummy', type: CardType.PAWN,
        level: 4, attribute: Attribute.NORMAL, pawnType: PawnType.PLANT, rarity: 'Uncommon', atk: 100, def: 0,
        effectText: 'This Pawn cannot be destroyed by battle. If this card is in Face-up Defense; Destroy this card.'
    },
    effect: {
        destructionProtection: { causes: ['battle'] },
        destroyInPosition: Position.DEFENSE
    }
}] satisfies CardModule;
