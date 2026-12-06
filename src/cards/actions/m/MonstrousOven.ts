import { Card, CardType, PawnType, Position } from '../../../types';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Condition, Require } from '../../engine/Requirements';
import { sourceZone } from '../../../game/field';
import { CardModule } from '../../CardRegistry';

const eligible = (card: Card) => card.pawnType === PawnType.PLANT || card.pawnType === PawnType.PRIMAL;

export default [{
    cardData: {
        id: 'A_Monstrous_Oven',
        name: 'Monstrous Oven',
        type: CardType.ACTION,
        rarity: 'Legendary',
        isLingering: true,
        level: 0,
        atk: 0,
        def: 0,
        effectText: 'Once per turn: Target 1 face-up plant or primal on either field; send it to the Discard, and if you do, place 1 "Oven Counter" on this card. All Pawns you control gain 10 ATK for each counter on this card.'
    },
    effect: {
        LingeringStatModifier: (state, context, _pawn, controller) => ({
            atk: controller === context.playerIndex ? 10 * Effect.CounterCount('Oven Counters')(state, context) : 0
        }),
        canActivate: (state, context) => !sourceZone(state, context) || Condition.SoftOncePerTurn()(state, context)
            && Condition.PawnMatchesFilter('both', zone => zone.position !== Position.HIDDEN && eligible(zone.card))(state, context),
        onFieldActivate: buildEffect([
            Effect.RequireFaceUpSource(),
            Effect.SetSoftOncePerTurn(),
            Require.Target('pawn', 'faceup', 'both', 0, eligible),
            Effect.SendTargetToDiscard(0, Effect.ModulateCounter('Oven Counters', 1))
        ])
    }
}] satisfies CardModule;

