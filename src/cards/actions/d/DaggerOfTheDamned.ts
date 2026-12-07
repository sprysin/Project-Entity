import { CardType, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Condition, Require } from '../../engine/Requirements';
import { canTargetWithEffect } from '../../../game/cardHelpers';
import { sourceZone } from '../../../game/field';

export default [{
    cardData: {
        id: 'A_Dagger_Of_The_Damned',
        name: 'Dagger of the Damned',
        type: CardType.ACTION,
        isAttached: true,
        rarity: 'Rare',
        level: 0,
        atk: 0,
        def: 0,
        effectText: 'Target 1 Demon on the field; attach this card to it. The attached Pawn gains 30 ATK. Once per turn: If the attached Pawn would be destroyed by battle or card effect, you can send 1 other Pawn you control to the Discard instead.'
    },
    effect: {
        canActivate: Condition.PawnMatchesFilter('both', zone =>
            zone.position !== Position.HIDDEN && zone.card.pawnType === PawnType.DEMON && canTargetWithEffect(zone.card)),
        onActivate: buildEffect([Require.Target('pawn', 'faceup', 'both', 0, card => card.pawnType === PawnType.DEMON), Effect.AttachToTarget()]),
        LingeringStatModifier: (state, context, pawn) => ({
            atk: sourceZone(state, context)?.attachedToInstanceIds?.includes(pawn.card.instanceId) ? 30 : 0
        }),
        attachedDestructionSubstitute: true
    }
}] satisfies CardModule;
