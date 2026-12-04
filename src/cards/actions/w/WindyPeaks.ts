import { ActionSubtype, Attribute, CardType, Phase } from '../../../types';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Require } from '../../engine/Requirements';

const launch = buildEffect([Require.Target('pawn', 'both', 'active'), Effect.ReturnTargetToHand()]);

export default [{ cardData: {
    id: 'A_Windy_Peaks', name: 'Windy Peaks', type: CardType.ACTION,
    actionSubtype: ActionSubtype.LAND, rarity: 'Rare', level: 0, atk: 0, def: 0,
    effectText: 'During the players Launch Phase, target 1 pawn you control; send it to the hand. AIR pawns gain 20 ATK during the Combat Phase.'
}, effect: {
    targetsAtResolution: true,
    LingeringStatModifier: (state, _context, target) => ({
        atk: state.currentPhase === Phase.BATTLE && target.card.attribute === Attribute.AIR ? 20 : 0
    }),
    onPhaseChange: Object.assign((state: Parameters<typeof launch>[0], context: Parameters<typeof launch>[1]) => state.currentPhase === Phase.LAUNCH
        && state.players[state.activePlayerIndex].pawnZones.some(Boolean)
        ? launch(state, { ...context, playerIndex: state.activePlayerIndex }) : { newState: state, halted: true }, { staged: true })
} }] satisfies CardModule;
