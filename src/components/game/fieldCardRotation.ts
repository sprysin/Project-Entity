import { CardType, PlacedCard, Position } from '../../types';

export function fieldCardRotation({ card, position }: Pick<PlacedCard, 'card' | 'position'>, opposing: boolean) {
    const sideways = position === Position.DEFENSE || (position === Position.HIDDEN && card.type === CardType.PAWN);
    return (opposing ? -180 : 0) + (sideways ? 90 : 0);
}
