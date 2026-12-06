import { CardType, PawnType, Position } from '../../../types';
import { sourceZone } from '../../../game/field';
import { matchesCardName, canTargetWithEffect } from '../../../game/cardHelpers';
import { Condition, Require } from '../../engine/Requirements';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { CardModule } from '../../CardRegistry';

export default [{
    cardData: {
        id: 'A_Taste_Test',
        name: 'Taste Test',
        type: CardType.ACTION,
        rarity: 'Common',
        isAttached: true,
        level: 0,
        atk: 0,
        def: 0,
        effectText: `Target 1 Pawn it gains 30 ATK during your turn, and it's type becomes Primal. When the Attached Pawn destroys an opponents Pawn by battle place 1 Oven counter on a "Monstrous Oven" you control.`
    },
    effect: {
        canActivate: Condition.PawnMatchesFilter('both', zone => zone.position !== Position.HIDDEN && canTargetWithEffect(zone.card)),
        onActivate: buildEffect([Require.Target('pawn', 'faceup'), Effect.AttachToTarget()]),
        pawnTypeModifier: (state, context, pawn) => sourceZone(state, context)?.attachedToInstanceIds?.includes(pawn.card.instanceId)
            ? PawnType.PRIMAL : undefined,
        LingeringStatModifier: (state, context, pawn) => ({
            atk: state.activePlayerIndex === context.playerIndex && sourceZone(state, context)?.attachedToInstanceIds?.includes(pawn.card.instanceId) ? 30 : 0
        }),
        attachedBattleDestroyReaction: true,
        mandatoryReactions: ['battle_destroy'],
        onBattleDestroy: buildEffect([
            Require.Target('action', 'faceup', 'active', 0, card => matchesCardName(card, 'Monstrous Oven')),
            Effect.ModulateCounter('Oven Counters', 1, 0)
        ])
    }
}] satisfies CardModule;
