import { Card, CardType, Position } from '../../../types';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { CardModule } from '../../CardRegistry';

const levelOne = (card: Card) => card.type === CardType.PAWN && card.level === 1;

export default [{
    cardData: {
        id: 'C_Free_Sample',
        name: 'Free Sample',
        type: CardType.CONDITION,
        rarity: 'Common',
        level: 0,
        atk: 0,
        def: 0,
        effectText: 'Special summon as many level 1 pawns from your discard to your opponents field in defense mode. If a special summoned pawn by this effect leave the field, the controller takes 10 damage.'
    },
    effect: {
        canActivate: (state, context) => state.players[context.playerIndex].discard.some(levelOne)
            && state.players[1 - context.playerIndex].pawnZones.includes(null),
        targetsAtResolution: true,
        onActivate: buildEffect([Effect.SpecialSummonCards('discard', levelOne, 'asMany', false, {
            opponent: true, position: Position.DEFENSE, leaveDamage: 10
        })])
    }
}] satisfies CardModule;
