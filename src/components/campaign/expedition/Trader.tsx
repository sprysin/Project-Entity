import { TraderCardStack, TraderCounter } from '../../shop/TraderCounter';
import { cardRegistry, type CardDefinition } from '../../../cards/CardRegistry';
import { cardPrice, DICE_ITEMS, neighbors, TRADER_ITEMS, type Run, type TraderItem } from '../../../game/expedition';
import { DicePreview } from './Die';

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
        return <TraderCardStack card={id ? cardRegistry.getCard(id) : undefined} />;
    }
    return <DicePreview tone={TRADER_ITEMS[item].tone} double={item === 'double'} micro={item === 'micro'} />;
}

export function Trader({ run, leaving, buyCard, buyItem, leave, inspect, canExtract }: {
    run: Run; leaving: boolean; buyCard: (index: number) => void; buyItem: (item: TraderItem) => void;
    leave: () => void; inspect: (card: CardDefinition) => void; canExtract: boolean;
}) {
    const wares = [
        ...run.stock.map((id, index) => {
            const card = cardRegistry.getCard(id)!;
            return { key: `card-${index}`, name: card.name, price: cardPrice(card), card, buy: () => buyCard(index) };
        }),
        ...([...DICE_ITEMS, 'map', 'extraction'] as const).map(item => ({
            key: item, name: TRADER_ITEMS[item].label, price: TRADER_ITEMS[item].price, color: TRADER_ITEMS[item].tone,
            disabled: item === 'extraction' && !canExtract,
            sample: <TraderItemDisplay item={item} run={run} />,
            details: <>
                <h3>{TRADER_ITEMS[item].label}</h3>
                <p>{traderDescriptions[item]}</p>
                <strong>{item === 'map' ? `Floor ${run.depth} · ${run.move.known.size} / ${run.floor.spaces.length} revealed`
                    : item === 'extraction' ? `Cards obtained · ${run.found.length}`
                        : `${TRADER_ITEMS[item].label} ×${run.items[item]}`}</strong>
            </>,
            buy: () => buyItem(item),
        })),
    ];
    return <TraderCounter wares={wares} glint={run.glint} sold={run.sold} busy={leaving} inspect={inspect}
        actions={<button type="button" className="deck-primary expedition__trader-leave" data-sound="select"
            disabled={leaving} onClick={leave}>Continue</button>} />;
}
