import React from 'react';
import { Card, CardType, GameState } from '../../types';
import { MAX_RESERVE_SIZE } from '../../decks';
import { CardDetail } from '../cards/CardDetail';
import { BrandMark } from '../common/PageBrand';
import { DeckTypeCounts } from '../decks/DeckTypeCounts';

export const PileViewModal: React.FC<{
    viewingDiscardIdx: number | null; viewingVoidIdx: number | null; gameState: GameState | null;
    setViewingDiscardIdx: (index: number | null) => void; setViewingVoidIdx: (index: number | null) => void;
    onSelectCard: (card: Card) => void;
    viewingReserveIdx?: number | null;
    setViewingReserveIdx?: (index: number | null) => void;
    viewingLand?: boolean;
    setViewingLand?: (open: boolean) => void;
}> = ({ viewingDiscardIdx, viewingVoidIdx, viewingReserveIdx = null, viewingLand = false, gameState, setViewingDiscardIdx, setViewingVoidIdx, setViewingReserveIdx, setViewingLand, onSelectCard }) => {
    const panelRef = React.useRef<HTMLElement>(null);
    const close = React.useCallback(() => { setViewingDiscardIdx(null); setViewingVoidIdx(null); setViewingReserveIdx?.(null); setViewingLand?.(false); }, [setViewingDiscardIdx, setViewingVoidIdx, setViewingReserveIdx, setViewingLand]);

    React.useEffect(() => {
        if (viewingDiscardIdx === null && viewingVoidIdx === null && viewingReserveIdx === null && !viewingLand) return;
        const outside = (event: PointerEvent) => { if (!panelRef.current?.contains(event.target as Node)) close(); };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('keydown', escape);
        };
    }, [viewingDiscardIdx, viewingVoidIdx, viewingReserveIdx, viewingLand, close]);

    const playerIndex = viewingReserveIdx ?? viewingDiscardIdx ?? viewingVoidIdx;
    if (!gameState || (!viewingLand && playerIndex === null)) return null;
    const isReserve = viewingReserveIdx !== null;
    const isVoid = !isReserve && viewingDiscardIdx === null;
    const pile = viewingLand ? 'Land' : isReserve ? 'Reserve' : isVoid ? 'Void' : 'Discard';
    const cards = viewingLand ? (gameState.landStack ?? []).map(zone => zone.card)
        : gameState.players[playerIndex!][isReserve ? 'reserve' : isVoid ? 'void' : 'discard'];

    return (
        <aside ref={panelRef} aria-label={`${pile} pile contents`} className="pile-drawer absolute inset-y-0 right-0 z-[110] flex w-80 flex-col border-l border-white/20 bg-slate-950 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/15 p-5">
                <div>
                    <p className="text-xs text-slate-400">{viewingLand ? 'Shared field' : gameState.players[playerIndex!].name}</p>
                    <h2 className={`font-orbitron text-lg ${viewingLand ? 'text-green-300' : isReserve ? 'text-red-400' : isVoid ? 'text-purple-400' : 'text-ui-gold'}`}>{pile.toUpperCase()} · {cards.length}</h2>
                </div>
                <button data-sound="cancellation" aria-label="Close pile" onClick={close} className="rounded px-3 py-2 hover:bg-white/10">✕</button>
            </div>
            <div className="grid flex-1 auto-rows-max grid-cols-2 content-start gap-x-3 gap-y-4 overflow-y-auto p-5">
                {cards.length === 0 && <p className="col-span-2 py-8 text-center text-sm text-slate-400">This pile is empty.</p>}
                {[...cards].reverse().map(card => (
                    <button data-sound="select-small" type="button" key={card.instanceId} aria-label={`View ${card.name}`} onClick={() => onSelectCard(card)} className="text-left">
                        <CardDetail card={card} className="pointer-events-none" />
                    </button>
                ))}
            </div>
        </aside>
    );
};

const typeOrder: Record<CardType, number> = { [CardType.PAWN]: 1, [CardType.ACTION]: 2, [CardType.CONDITION]: 3 };
const sortCards = (cards: Card[] = []) => [...cards].sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name));

/** Shakes a card and flashes it red (the ::after layer) when it cannot be edited here. */
function refuse(card: HTMLElement) {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        card.animate([0, -6, 6, -5, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` })), 420);
    }
    card.animate([{ opacity: 0 }, { opacity: .6, offset: .15 }, { opacity: .6, offset: .5 }, { opacity: 0 }],
        { duration: 800, pseudoElement: '::after' });
}

export const DeckViewModal: React.FC<{
    isOpen: boolean;
    focusCloseOnOpen?: boolean;
    onClose: () => void;
    deck: Card[];
    playerName: string;
    deckName?: string;
    /** An Expedition's Reserve and its Stash of cards held beside the deck, shown in a larger panel. */
    expedition?: { reserve: Card[]; stash: Card[] };
}> = ({ isOpen, focusCloseOnOpen, onClose, deck, playerName, deckName, expedition }) => {
    const sortedDeck = React.useMemo(() => sortCards(deck), [deck]);

    const [selectedCard, setSelectedCard] = React.useState<Card | null>(null);
    // Counts refusals so each one restarts the notice; 0 hides it.
    const [refusals, setRefusals] = React.useState(0);
    const refuseEdit = expedition && ((event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        refuse(event.currentTarget);
        setRefusals(count => count + 1);
    });

    React.useEffect(() => {
        if (!isOpen) setRefusals(0);
        if (isOpen && sortedDeck.length > 0) {
            setSelectedCard(prev => {
                if (prev && sortedDeck.some(c => c.instanceId === prev.instanceId || c.id === prev.id)) {
                    return prev;
                }
                return sortedDeck[0];
            });
        }
    }, [isOpen, sortedDeck]);

    React.useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;
    const grid = (cards: Card[], slots = 0) => <div className="deck-view-grid">
        {cards.map(card => {
            // Every copy lights up, as in the deck editor.
            const isSelected = selectedCard?.id === card.id;
            return (
                <button
                    data-sound="select-small"
                    type="button"
                    key={card.instanceId}
                    aria-label={`View ${card.name}`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedCard(card)}
                    onContextMenu={refuseEdit}
                    className={`deck-view-card ${isSelected ? 'is-selected' : ''}`}
                >
                    <CardDetail card={card} className="pointer-events-none h-full w-full" />
                </button>
            );
        })}
        {Array.from({ length: slots - cards.length }, (_, index) => <div key={index} className="deck-view-slot" aria-hidden="true" />)}
    </div>;

    return (
        <div className="deck-view-overlay animate-in fade-in duration-200" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
            <section className={`deck-view-panel${expedition ? ' deck-view-panel--expedition' : ''}`} role="dialog" aria-modal="true" aria-labelledby="deck-view-title">
                <header className="deck-view-header">
                    <div className="deck-view-mark"><BrandMark /></div>
                    <div className="deck-view-heading">
                        <h2 id="deck-view-title">{deckName || 'Current Deck'}</h2>
                        <p>{playerName} <b aria-hidden="true"></b> </p>
                    </div>
                    <div className="deck-view-count" aria-label={`${deck.length} cards`}><strong>{String(deck.length).padStart(2, '0')}</strong><span>Cards</span></div>
                    <button data-sound="cancellation" aria-label="Close deck" autoFocus={focusCloseOnOpen}
                        onClick={onClose} className="deck-view-close">
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                </header>

                <div className="deck-view-body">
                    <div className="deck-view-preview">
                        {selectedCard ? (
                            <div className="deck-view-preview-card" onContextMenu={refuseEdit}>
                                <CardDetail card={selectedCard} className="h-full w-full" />
                            </div>
                        ) : (
                            <div className="deck-view-empty"><i className="fa-solid fa-layer-group" aria-hidden="true" /></div>
                        )}
                    </div>

                    <div className="deck-view-collection">
                        {expedition && <div className="deck-view-section">
                            <h3>Main Deck</h3>
                            <DeckTypeCounts count={type => deck.filter(card => card.type === type).length} />
                        </div>}
                        {grid(sortedDeck)}
                        {expedition && <>
                            <div className="deck-view-section"><h3>Reserve · {expedition.reserve.length}/{MAX_RESERVE_SIZE}</h3></div>
                            {grid(sortCards(expedition.reserve), MAX_RESERVE_SIZE)}
                        </>}
                    </div>
                    {expedition && <aside className="deck-view-collection deck-view-stash" aria-labelledby="deck-view-stash-title">
                        <div className="deck-view-section"><h3 id="deck-view-stash-title">Stash · {expedition.stash.length}</h3></div>
                        {grid(sortCards(expedition.stash))}
                    </aside>}
                </div>
                {refusals > 0 && <p key={refusals} className="deck-view-notice" role="status"
                    onAnimationEnd={() => setRefusals(0)}>You can only edit decks on Recovery spaces.</p>}
            </section>
        </div>
    );
};
