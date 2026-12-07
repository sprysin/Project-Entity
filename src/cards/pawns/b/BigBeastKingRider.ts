import { Attribute, CardType, PawnSubtype, PawnType, Position } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Require } from '../../engine/Requirements';
import { sourceZone } from '../../../game/field';

export default [{
    cardData: {
        id: 'P_Big_Beast_King_Rider', name: 'Big Beast King Rider', type: CardType.PAWN,
        pawnSubtype: PawnSubtype.MERGE, mergeMaterials: ['Forest Hunter', 'Big Bear Beast King'],
        rarity: 'Legendary', level: 10, attribute: Attribute.EARTH, pawnType: PawnType.BEAST, atk: 290, def: 220,
        effectText: 'ON FIELD: Gain 40 LP then switch this Pawn from ATK to DEF, and if you do that, this card gains 60 DEF until the end of your opponents next turn. If this card is switched to defense, target 1 card in this cards column; destroy it.'
    },
    effect: {
        onActivate: buildEffect([(state, context) => {
            const zones = state.players[context.playerIndex].pawnZones;
            const index = zones.findIndex(zone => zone?.card.instanceId === context.card.instanceId);
            if (zones[index]?.position !== Position.ATTACK) return { halt: true };
            Effect.RestoreLP(context.playerIndex, 40)(state, context);
            Effect.ChangeSelfPosition(Position.DEFENSE)(state, context);
            return Effect.ModifyTargetStats(0, 60, 0, 'end_of_next_turn')(state, {
                ...context, targets: undefined, target: { playerIndex: context.playerIndex, type: 'pawn', index }
            });
        }]),
        mandatoryReactions: ['position_changed'],
        onPositionChanged: buildEffect([
            (state, context) => {
                if (context.execution !== 'resolve' && sourceZone(state, context)?.position !== Position.DEFENSE) return { halt: true };
            },
            Require.TargetInPawnColumn(),
            Effect.DestroyTarget()
        ])
    }
}] satisfies CardModule;
