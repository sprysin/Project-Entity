import { Attribute, CardType, PawnSubtype, PawnType } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Require } from '../../engine/Requirements';
import { getEffectTarget } from '../../engine/Targets';
import { targetZone } from '../../../game/field';
import { fieldStats } from '../../../game/cardHelpers';

export default [{
    cardData: {
        id: 'P_Torch_Flower',
        name: 'Torch Flower',
        type: CardType.PAWN,
        attribute: Attribute.FIRE,
        pawnType: PawnType.PLANT,
        pawnSubtype: PawnSubtype.SWITCH,
        switchMandatory: true,
        rarity: 'Rare',
        level: 2,
        atk: 40,
        def: 40,
        effectText: 'SWITCH: target 1 pawn on the field; both players take damage equal to that pawns ATK. Then if that Pawn is level 4 or below, send that pawn to the hand.'
    },
    effect: {
        mandatoryReactions: ['switch'],
        onSwitch: buildEffect([
            Require.Target('pawn'),
            (state, context) => {
                const target = getEffectTarget(context);
                const zone = target && targetZone(state, target);
                if (!zone) return { halt: true };
                const { instanceId, level } = zone.card;
                Effect.DealDamageToBoth(fieldStats(state, zone).atk)(state, context);
                if (level <= 4 && targetZone(state, target)?.card.instanceId === instanceId) {
                    return Effect.ReturnTargetToHand()(state, context);
                }
            }
        ])
    }
}] satisfies CardModule;
