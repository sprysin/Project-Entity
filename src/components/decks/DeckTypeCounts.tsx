import { CardType } from '../../types';
import { ActionCardIcon } from '../icons/ActionCardIcon';
import './DeckTypeCounts.css';

export const cardTypes = [CardType.PAWN, CardType.ACTION, CardType.CONDITION];
const icons: Partial<Record<CardType, string>> = { [CardType.PAWN]: 'fa-chess-pawn', [CardType.CONDITION]: 'fa-hourglass-half' };
export const TypeIcon = ({ type }: { type: CardType }) => type === CardType.ACTION
    ? <ActionCardIcon className="h-[1.5em] w-[1.5em]" />
    : <i className={`fa-solid ${icons[type]}`} aria-hidden="true" />;

/** How many Pawns, Actions and Conditions a main deck holds. */
export function DeckTypeCounts({ count }: { count: (type: CardType) => number }) {
    return cardTypes.map(type => <span key={type} className="deck-type-count" aria-label={`${type} count`}>
        <span className={`deck-count-symbol deck-type-${type}`}><TypeIcon type={type} /></span>
        {count(type)}
    </span>);
}
