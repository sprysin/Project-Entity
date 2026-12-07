import { Attribute, Card, CardType, PawnType } from '../../../types';
import { isReservePawn } from '../../../game/cardHelpers';
import { CardModule } from '../../CardRegistry';
import { buildEffect } from '../../engine/Builder';
import { Effect } from '../../engine/Effects';
import { Query } from '../../engine/Queries';

const beast = (card: Card) => card.type === CardType.PAWN && card.pawnType === PawnType.BEAST && !isReservePawn(card);

export default [{
    cardData: {
        id: 'P_Elk_Of_The_Forest', name: 'Elk of the Forest', type: CardType.PAWN,
        rarity: 'Uncommon', level: 4, attribute: Attribute.EARTH, pawnType: PawnType.BEAST, atk: 135, def: 80,
        effectText: 'ON SUMMON: You can discard 1 card, then special summon 1 Beast Pawn from your hand. If this card destroys a Pawn by battle, look at the top card of your opponents deck, and choose to place that card at the top or bottom of the deck.'
    },
    effect: {
        mandatoryReactions: ['battle_destroy'],
        onSummon: buildEffect([
            (state, context) => {
                const { hand, pawnZones } = state.players[context.playerIndex];
                if (!pawnZones.includes(null) || hand.length < 2 || !hand.some(beast)) return { halt: true };
            },
            Effect.SequenceResolution((state, context) => {
                const { hand } = state.players[context.playerIndex];
                return Effect.DiscardFromHand(card => hand.some(other => other.instanceId !== card.instanceId && beast(other)))(state, context);
            }, Effect.SpecialSummonFromHand(beast))
        ]),
        battleDestroyReaction: true,
        onBattleDestroy: buildEffect([
            Effect.SequenceResolution(Effect.PeekTopDeck(Query.ActiveOpponent()), Effect.ChooseTopOrBottom(Query.ActiveOpponent()))
        ])
    }
}] satisfies CardModule;
