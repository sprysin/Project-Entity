import { IEffect, CardType, Attribute, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildCondition, buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Condition, Require } from '../../engine/Requirements';

const effect: IEffect = {
    canActivate: buildCondition([
        Condition.SoftOncePerTurn(),
        Condition.PawnMatchesFilter('both', zone => zone.position !== Position.HIDDEN && zone.card.pawnType === PawnType.BEAST),
    ]),
    onActivate: buildEffect([
        Require.Target('pawn', 'faceup', 'both', 0, card => card.pawnType === PawnType.BEAST),
        Effect.SetSoftOncePerTurn(),
        Effect.DestroyTarget(),
    ]),
};

export default [
    {
        cardData: {
            id: 'P_Forest_Hunter',
            name: 'Forest Hunter',
            type: CardType.PAWN,
            rarity: 'Rare',
            level: 7,
            attribute: Attribute.EARTH,
            pawnType: PawnType.WARRIOR,
            atk: 190,
            def: 70,
            effectText: 'Once per turn: Target 1 Beast Pawn on the field, destroy it.',
        }, effect
    }
] satisfies CardModule;
