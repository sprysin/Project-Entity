import { Attribute, CardType, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';

const switchPosition = buildEffect([Effect.UseFieldEffect(2), Effect.ChangeTargetPosition('toggle')]);

export default [{
    cardData: {
        id: 'P_Temperance_Lady_Of_Ice_And_Snow', name: 'Temperance - Lady of Ice and Snow', type: CardType.PAWN,
        rarity: 'Epic',
        level: 9,
        attribute: Attribute.WATER,
        pawnType: PawnType.ARCANE,
        atk: 245,
        def: 110,
        effectText: 'When a non-Water Pawn effect is activated on your opponents field, switch its battle position. You can only use this effect twice per turn.'
    },
    effect: {
        onEffectActivated: (state, context) => {
            const { activatedCard, activatingPlayerIndex, playerIndex } = context;
            const index = state.players[activatingPlayerIndex].pawnZones.findIndex(zone =>
                zone?.card.instanceId === activatedCard.instanceId && zone.position !== Position.HIDDEN);
            if (activatingPlayerIndex === playerIndex || activatedCard.attribute === Attribute.WATER || index < 0) {
                return { newState: state, halted: true };
            }
            return switchPosition(state, { ...context, target: { playerIndex: activatingPlayerIndex, type: 'pawn', index } });
        }
    }
}] satisfies CardModule;
