import { useState, type CSSProperties, type ReactNode } from 'react';
import type { CardDefinition } from '../../cards/CardRegistry';
import { rarityColor } from '../../shop/PackLogic';
import { CardDetail, ScaledCard } from '../cards/CardDetail';
import { CardDescription } from '../cards/CardPreview';
import Glint from '../common/Glint';
import { asCard } from '../campaign/expedition/cards';

export function TraderCardStack({ card }: { card?: CardDefinition }) {
    const back = <ScaledCard className="w-full h-full" baseWidth={128}><div className="card-back w-full h-full" /></ScaledCard>;
    return <span className="expedition__extraction" aria-hidden="true">
        {back}
        {back}
        {card ? <CardDetail card={asCard(card, 'extract')} /> : back}
    </span>;
}

export type Ware = {
    key: string; name: string; price: number | null; buy: () => void; disabled?: boolean;
} & ({ card: CardDefinition; quantity?: number } | {
    color: string; sample: ReactNode; display?: ReactNode; details: ReactNode; extra?: ReactNode;
});

export function TraderCounter({ wares, glint, sold, busy, selling, inspect, actions, clock, wallet }: {
    wares: Ware[]; glint: number; sold?: Set<string>; busy: boolean; selling?: boolean;
    inspect: (card: CardDefinition) => void; actions: ReactNode; clock?: ReactNode; wallet?: ReactNode;
}) {
    const [selection, select] = useState(0);
    const current = wares[selection];
    const color = 'card' in current ? rarityColor(current.card.rarity) : current.color || 'var(--ui-gold)';
    const priceButton = (ware: typeof current, index: number) => {
        if (ware.price === null) return <button type="button" className="expedition__price merchant-service"
            disabled={busy || ware.disabled} data-sound="select" onClick={ware.buy}>
            <strong>{ware.name}</strong>
        </button>;
        const taken = sold?.has(ware.key);
        return <button type="button" className="expedition__price" data-sold={taken || undefined} data-gain={selling || undefined}
            disabled={taken || busy || (!selling && glint < ware.price) || ware.disabled}
            aria-label={selling && !taken ? `Sell one copy of ${ware.name} for ${ware.price} Glint`
                : `${taken ? 'Sold' : 'Buy'} ${ware.name}, ${ware.price} Glint`}
            data-sound={selling ? undefined : 'select'}
            onClick={() => { select(index); ware.buy(); }}>
            <strong><Glint amount={ware.price} showGain={selling} /></strong>
            {!selling && <span>{taken ? 'Sold' : 'Buy'}</span>}
        </button>;
    };
    return <>
        <div className="expedition__trader-wallet"><div className="expedition__glint">{wallet ?? <Glint amount={glint} />}</div>{clock}</div>
        <div className="expedition__showcase" style={{ '--pack-color': color } as CSSProperties}>
            <div className="expedition__display" key={current.key}>
                {'card' in current
                    ? <button type="button" aria-label={`Inspect ${current.name}`} data-sound="select-small" onClick={() => inspect(current.card)}>
                        <CardDetail card={asCard(current.card, 'display')} />
                    </button>
                    : current.display ?? current.sample}
            </div>
            <div className="expedition__details">
                <div aria-live="polite">
                    {'card' in current ? <CardDescription card={current.card} /> : current.details}
                </div>
                <section className="trader-actions">
                    {priceButton(current, selection)}
                    {'extra' in current && current.extra}
                </section>
            </div>
        </div>
        <div className="expedition__counter">
            <ul className="expedition__shelf">
                {wares.map((ware, index) => <li key={ware.key} className="expedition__ware" data-sold={sold?.has(ware.key) || undefined}>
                    <button type="button" className="expedition__ware-item" aria-label={`Inspect ${ware.name}`}
                        aria-pressed={index === selection} data-sound="select-small" onClick={() => select(index)}>
                        {'card' in ware && ware.quantity !== undefined && <span className="merchant-count">×{ware.quantity}</span>}
                        {'card' in ware ? <CardDetail card={asCard(ware.card, ware.key)} /> : <>
                            <span className="expedition__sample">{ware.sample}</span>
                            <span className="expedition__label">{ware.name}</span>
                        </>}
                    </button>
                    {priceButton(ware, index)}
                </li>)}
            </ul>
            {actions}
        </div>
    </>;
}
