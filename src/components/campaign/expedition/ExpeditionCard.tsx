import type { CSSProperties, ReactNode } from 'react';
import { cardRegistry, type CardDefinition } from '../../../cards/CardRegistry';
import { rarityColor } from '../../../shop/PackLogic';
import { CARD_RARITY_TIERS } from '../../../types';
import { CardDetail } from '../../cards/CardDetail';
import { asCard } from './cards';

export function ExpeditionCard({ id, copyKey, onInspect, action }: {
    id: string; copyKey: string; onInspect: (card: CardDefinition) => void; action?: ReactNode;
}) {
    const card = cardRegistry.getCard(id);
    if (!card) return null;
    return <div className="shop-result" data-rarity-tier={CARD_RARITY_TIERS[card.rarity]}>
        <button type="button" className="shop-result__card" style={{ '--pack-color': rarityColor(card.rarity) } as CSSProperties}
            aria-label={`Inspect ${card.name}`} data-sound="select-small" onClick={() => onInspect(card)}>
            <CardDetail card={asCard(card, copyKey)} />
        </button>
        {action}
    </div>;
}
