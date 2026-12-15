import { useState, type CSSProperties } from 'react';
import { cardRegistry, type CardDefinition } from '../../../cards/CardRegistry';
import { cardPrice, DICE_ITEMS, neighbors, TRADER_ITEMS, type Run, type TraderItem } from '../../../game/expedition';
import { rarityColor } from '../../../shop/PackLogic';
import { CardDetail, ScaledCard } from '../../cards/CardDetail';
import { CardDescription } from '../../cards/CardPreview';
import Glint from '../../common/Glint';
import { Die } from './Die';
import { asCard } from './cards';

const traderDescriptions = {
    controlled: 'Choose how many spaces to move, from 1 to 6.',
    reroll: 'Roll the same dice again before you move. The new roll replaces the first.',
    boost: 'Add 1 step to your roll before you move.',
    double: 'Roll two six-sided dice and move their total, from 2 to 12 spaces.',
    micro: 'Roll for a shorter move of 1 to 3 spaces.',
    map: 'Reveal every path and space on this floor. Mystery spaces stay hidden until you visit them.',
    extraction: 'Send 1 gathered card from your inventory to your external collection. The card sent can no longer be used for the rest of the Expedition. (Option is unavailable if your remaining cards don\'t meet the requirement of a full deck)',
};

function TraderMap({ run: { floor, move } }: { run: Run }) {
    const cells = [...move.known, ...move.fog];
    const x = (id: number) => id % floor.width;
    const y = (id: number) => Math.floor(id / floor.width);
    const left = Math.min(...cells.map(x)), top = Math.min(...cells.map(y));
    const width = Math.max(...cells.map(x)) - left + 2, height = Math.max(...cells.map(y)) - top + 2;
    return <span className="expedition__tablet" aria-hidden="true"><svg className="expedition__chart" viewBox={`${left - 1} ${top - 1} ${width} ${height}`} aria-hidden="true">
        {cells.map(id => neighbors(floor, id).filter(next => next > id && (move.known.has(next) || move.fog.has(next))).map(next =>
            <line key={next} x1={x(id)} y1={y(id)} x2={x(next)} y2={y(next)} stroke="currentColor" strokeWidth=".11" />))}
        {cells.map(id => <rect key={id} x={x(id) - .27} y={y(id) - .27} width=".54" height=".54"
            fill={id === move.position ? 'var(--ui-gold)' : move.fog.has(id) ? '#377084' : 'currentColor'} />)}
    </svg></span>;
}

function TraderItemDisplay({ item, run }: { item: TraderItem; run: Run }) {
    if (item === 'map') return <TraderMap run={run} />;
    if (item === 'extraction') {
        const id = run.extracted ? run.extractedCards.at(-1) : run.found[0];
        const back = <ScaledCard className="w-full h-full" baseWidth={128}><div className="card-back w-full h-full" /></ScaledCard>;
        return <span className="expedition__extraction" aria-hidden="true">
            {back}
            {back}
            {id ? <CardDetail card={asCard(cardRegistry.getCard(id)!, 'extract')} /> : back}
        </span>;
    }
    return <span className="expedition__dice-display" data-pair={item === 'double' || undefined}>
        <Die value={item === 'micro' ? 3 : 5} tone={TRADER_ITEMS[item].tone} micro={item === 'micro'} />
        {item === 'double' && <Die value={2} tone={TRADER_ITEMS[item].tone} />}
    </span>;
}

export function Trader({ run, leaving, buyCard, buyItem, leave, inspect, canExtract }: {
    run: Run; leaving: boolean; buyCard: (index: number) => void; buyItem: (item: TraderItem) => void;
    leave: () => void; inspect: (card: CardDefinition) => void; canExtract: boolean;
}) {
    const [selection, select] = useState(0);
    const wares = [
        ...run.stock.map((id, index) => {
            const card = cardRegistry.getCard(id)!;
            return { key: `card-${index}`, name: card.name, price: cardPrice(card), card, buy: () => buyCard(index) };
        }),
        ...([...DICE_ITEMS, 'map', 'extraction'] as const).map(item => ({
            key: item, name: TRADER_ITEMS[item].label, price: TRADER_ITEMS[item].price, item, buy: () => buyItem(item),
        })),
    ];
    const current = wares[selection];
    const color = 'card' in current ? rarityColor(current.card.rarity) : TRADER_ITEMS[current.item].tone || 'var(--ui-gold)';
    const priceButton = (ware: typeof current, index: number) => {
        const sold = run.sold.has(ware.key);
        return <button type="button" className="expedition__price" data-sold={sold || undefined}
            disabled={sold || leaving || run.glint < ware.price || (ware.key === 'extraction' && !canExtract)}
            aria-label={`${sold ? 'Sold' : 'Buy'} ${ware.name}, ${ware.price} Glint`} data-sound="select"
            onClick={() => { select(index); ware.buy(); }}>
            <strong><Glint amount={ware.price} /></strong><span>{sold ? 'Sold' : 'Buy'}</span>
        </button>;
    };
    return <>
        <div className="expedition__trader-wallet"><div className="expedition__glint"><Glint amount={run.glint} /></div></div>
        <div className="expedition__showcase" style={{ '--pack-color': color } as CSSProperties}>
            <div className="expedition__display" key={current.key}>
                {'card' in current
                    ? <button type="button" aria-label={`Inspect ${current.name}`} data-sound="select-small" onClick={() => inspect(current.card)}>
                        <CardDetail card={asCard(current.card, 'display')} />
                    </button>
                    : <TraderItemDisplay item={current.item} run={run} />}
            </div>
            <div className="expedition__details">
                <div aria-live="polite">
                    {'card' in current ? <CardDescription card={current.card} /> : <>
                        <h3>{current.name}</h3>
                        <p>{traderDescriptions[current.item]}</p>
                        <strong>{current.item === 'map' ? `Floor ${run.depth} · ${run.move.known.size} / ${run.floor.spaces.length} revealed`
                            : current.item === 'extraction' ? `Cards obtained · ${run.found.length}`
                                : `${current.name} ×${run.items[current.item]}`}</strong>
                    </>}
                </div>
                {priceButton(current, selection)}
            </div>
        </div>
        <div className="expedition__counter">
            <ul className="expedition__shelf">
                {wares.map((ware, index) => <li key={ware.key} className="expedition__ware" data-sold={run.sold.has(ware.key) || undefined}>
                    <button type="button" className="expedition__ware-item" aria-label={`Inspect ${ware.name}`}
                        aria-pressed={index === selection} data-sound="select-small" onClick={() => select(index)}>
                        {'card' in ware ? <CardDetail card={asCard(ware.card, ware.key)} /> : <>
                            <span className="expedition__sample"><TraderItemDisplay item={ware.item} run={run} /></span>
                            <span className="expedition__label">{ware.name}</span>
                        </>}
                    </button>
                    {priceButton(ware, index)}
                </li>)}
            </ul>
            <button type="button" className="deck-primary expedition__trader-leave" data-sound="select"
                disabled={leaving} onClick={leave}>Continue</button>
        </div>
    </>;
}
