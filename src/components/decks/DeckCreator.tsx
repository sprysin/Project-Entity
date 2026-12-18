import CatalogPagination, { useCatalogPage } from '../catalog/CatalogPagination';
import CatalogFilters, { useCatalogFilters } from '../catalog/CatalogFilters';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import { matchesCardCatalog } from '../../cards/CardRegistry';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import { QuitDuelDialog } from '../game/MatchModals';
import { CardDefinition } from '../../cards/CardRegistry';
import { SavedDeck, CardPool, newDeck, parseDeck, sortedCards, canAddCard, isDeckPlayable, isDeckInPool, deckSize as total, reserveSize, MIN_DECK_SIZE, MAX_RESERVE_SIZE } from '../../decks';
import { isReservePawn } from '../../game/cardHelpers';
import { getSavedDecks, saveDeckLibrary } from '../../desktop/storage';
import { exportDeck, importDeck } from '../../desktop/files';
import { setCloseReason } from '../../desktop/lifecycle';
import { CardType } from '../../types';
import './DeckCreator.css';
import { ActionCardIcon } from '../icons/ActionCardIcon';

const types = [CardType.PAWN, CardType.ACTION, CardType.CONDITION];
const icons = ['fa-chess-pawn', '', 'fa-hourglass-half'];
const TypeIcon = ({ type, icon, className = '' }: { type: CardType; icon: string; className?: string }) => type === CardType.ACTION
    ? <ActionCardIcon className={`h-[1.5em] w-[1.5em] ${className}`} />
    : <i className={`fa-solid ${icon} ${className}`} aria-hidden="true" />;
const face = (card: CardDefinition) => <CardDetail card={{ ...card, instanceId: card.id, ownerId: '' }} />;

function DeckCardButton({ card, selected, label, onSelect, onContextMenu }: {
    card: CardDefinition;
    selected: boolean;
    label: string;
    onSelect: () => void;
    onContextMenu: () => void;
}) {
    const [zoom, setZoom] = useState<React.CSSProperties | null>(null);

    useEffect(() => {
        if (!zoom) return;
        const dismiss = () => setZoom(null);
        const dismissOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
        window.addEventListener('scroll', dismiss, true);
        window.addEventListener('resize', dismiss);
        window.addEventListener('keydown', dismissOnEscape);
        return () => {
            window.removeEventListener('scroll', dismiss, true);
            window.removeEventListener('resize', dismiss);
            window.removeEventListener('keydown', dismissOnEscape);
        };
    }, [zoom]);

    const enlarge = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (event.pointerType === 'touch') return;
        const button = event.currentTarget;
        const bounds = button.getBoundingClientRect();
        const width = 240;
        const margin = 12;
        const scale = 0.85 * Math.min(
            bounds.width / button.offsetWidth,
            (window.innerWidth - 2 * margin) / width,
            (window.innerHeight - 2 * margin) / (width * 1.5),
        );
        const enlargedWidth = width * scale;
        const enlargedHeight = enlargedWidth * 1.5;
        if (enlargedWidth <= bounds.width) return;

        const left = Math.max(margin, Math.min(bounds.left + (bounds.width - enlargedWidth) / 2, window.innerWidth - margin - enlargedWidth));
        const top = Math.max(margin, Math.min(bounds.top + (bounds.height - enlargedHeight) / 2, window.innerHeight - margin - enlargedHeight));
        setZoom({
            left, top, width,
            '--deck-zoom-start': `translate(${bounds.left - left}px, ${bounds.top - top}px) scale(${bounds.width / width})`,
            '--deck-zoom-end': `scale(${scale})`,
        } as React.CSSProperties);
    };

    return <>
        <button type="button" data-sound="select-small" className={`deck-card-select${selected ? ' is-selected' : ''}`}
            aria-label={label} onClick={onSelect} onContextMenu={event => { event.preventDefault(); onContextMenu(); }}
            onPointerEnter={enlarge} onPointerLeave={() => setZoom(null)} onPointerCancel={() => setZoom(null)}>{face(card)}</button>
        {zoom && createPortal(
            <div className={`deck-card-zoom${selected ? ' is-selected' : ''}`} aria-hidden="true" style={zoom}>{face(card)}</div>,
            document.body,
        )}
    </>;
}

function referencesCard(card: CardDefinition, target: CardDefinition) {
    const targetName = target.name.toLowerCase();
    if (card.mergeMaterials?.some(name => name.toLowerCase() === targetName)) return true;
    const quotes = card.effectText?.matchAll(/"([^"]+)"|“([^”]+)”/g) ?? [];
    for (const match of quotes) {
        const fragment = (match[1] ?? match[2]).trim().toLowerCase();
        const escaped = fragment.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
        if (fragment && new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'u').test(targetName)) return true;
    }
    return false;
}

function findRelatedCards(cards: readonly CardDefinition[], target: CardDefinition) {
    return cards.filter(card => card.id !== target.id && (referencesCard(card, target) || referencesCard(target, card)));
}

function IconButton({ label, icon, onClick, disabled = false, active = false, sound }: { label: string; icon: string; onClick: () => void; disabled?: boolean; active?: boolean; sound?: 'select-small' | 'toggle' | 'cancellation' }) {
    return <button data-sound={sound} type="button" className={`deck-icon-button${active ? ' is-active' : ''}`} aria-label={label} aria-pressed={active || undefined} onClick={onClick} disabled={disabled}><i aria-hidden="true" className={`fa-solid ${icon}`} /></button>;
}

export default function DeckCreator({ onBack, draft, campaignLibrary }: {
    onBack: () => void; draft?: {
        deck: SavedDeck; pool: CardPool; onDone: (deck: SavedDeck) => void;
        /** Campaign decks draw from the owned collection instead of a draft pool. */
        campaign?: boolean;
        starterDeck?: Pick<SavedDeck, 'cards' | 'reserve'>;
        /** Expedition acquisitions, oldest first, with one entry per copy. */
        acquiredCardIds?: readonly string[];
    };
    campaignLibrary?: {
        decks: SavedDeck[];
        pool: CardPool;
        save: (decks: SavedDeck[]) => Promise<void>;
    };
}) {
    const pool = draft?.pool ?? campaignLibrary?.pool;
    const allCards = sortedCards();
    const cards = pool ? allCards.filter(card => (pool[card.id] ?? 0) > 0) : allCards;
    const persistLibrary = campaignLibrary?.save ?? saveDeckLibrary;
    const [library, setLibrary] = useState<SavedDeck[]>(() => campaignLibrary?.decks ?? []);
    const [deck, setDeck] = useState<SavedDeck | null>(() => draft ? structuredClone(draft.deck) : null);
    const [selected, setSelected] = useState<CardDefinition | null>(cards[0] ?? null);
    const [inspected, setInspected] = useState<CardDefinition | null>(null);
    const [search, setSearch] = useState('');
    const [newestFirst, setNewestFirst] = useState(false);
    const [relatedTo, setRelatedTo] = useState<CardDefinition | null>(null);
    const [dirty, setDirty] = useState(false);
    const [confirmLeave, setConfirmLeave] = useState(false);
    const [notice, setNotice] = useState('');
    const [libraryReadable, setLibraryReadable] = useState(true);
    const [deleteMode, setDeleteMode] = useState(false);
    const [busy, setBusy] = useState(false);
    const [cardMotion, setCardMotion] = useState<{ id: string; direction: 'add' | 'remove'; key: number } | null>(null);
    const [prompt, setPrompt] = useState<{ title: string; message: string; confirm?: () => void; confirmLabel?: string } | null>(null);

    useEffect(() => {
        if (draft || campaignLibrary) return;
        try { setLibrary(getSavedDecks()); }
        catch { setLibraryReadable(false); setNotice('Local library unavailable. You can still save and open JSON files.'); }
    }, []);
    useEffect(() => {
        setCloseReason('deck', dirty ? 'Your deck has unsaved changes.' : null);
        return () => setCloseReason('deck', null);
    }, [dirty]);

    const open = (next: SavedDeck) => { setDeck(structuredClone(next)); setDirty(false); setNotice(''); setSearch(''); setRelatedTo(null); };
    const deleteDeck = (item: SavedDeck) => {
        setPrompt({ title: 'Delete deck?', message: `Delete "${item.name}" from your decks?${campaignLibrary ? '' : ' Exported JSON files will remain on your computer.'}`, confirmLabel: 'Delete', confirm: () => { void deleteConfirmed(item); } });
    };
    const deleteConfirmed = async (item: SavedDeck) => {
        setBusy(true);
        try {
            const remaining = library.filter(saved => saved.id !== item.id);
            await persistLibrary(remaining);
            setLibrary(remaining);
            setDeleteMode(false);
            setNotice('Deck deleted');
        } catch { setNotice('Could not delete the deck. Please try again.'); }
        finally { setBusy(false); }
    };
    const leave = () => {
        if (dirty) setConfirmLeave(true);
        else closeDeck();
    };
    const closeDeck = () => {
        if (draft) { onBack(); return; }
        setDeck(null); setDirty(false); setNotice('');
    };
    const changeQuantity = (card: CardDefinition, delta: number) => {
        if (!deck) return;
        if (delta > 0 && !canAddCard(deck, card.id, pool)) return;
        const pile = isReservePawn(card) ? 'reserve' : 'cards';
        const entries = deck[pile] ?? [];
        const previous = entries.find(e => e.cardId === card.id)?.quantity ?? 0;
        const quantity = Math.max(0, previous + delta);
        if (quantity === previous) return;
        setCardMotion({ id: card.id, direction: delta > 0 ? 'add' : 'remove', key: Date.now() });
        setDeck({ ...deck, [pile]: [...entries.filter(e => e.cardId !== card.id), ...(quantity ? [{ cardId: card.id, quantity }] : [])] });
        setSelected(card); setDirty(true); setNotice('');
    };
    const save = async () => {
        if (!deck) return;
        let saved: SavedDeck;
        try { saved = parseDeck({ ...deck, name: deck.name.trim() || 'Untitled deck' }); }
        catch (error) { setPrompt({ title: 'Could not save deck', message: error instanceof Error ? error.message : 'Please check your deck.' }); return; }
        if (draft) {
            if (!isDeckPlayable(saved) || !isDeckInPool(saved, draft.pool)) {
                setPrompt({ title: 'Deck not ready', message: `Use 40–60 cards from your ${draft.campaign ? 'collection' : 'draft pool'}, up to 3 owned copies per card, and up to 10 Reserve cards.` });
                return;
            }
            draft.onDone(saved);
            return;
        }
        if (pool && !isDeckInPool(saved, pool)) {
            setNotice('Your campaign deck could not be saved. Please try again.');
            return;
        }
        if (!libraryReadable) { setNotice('Local library unavailable. Export to JSON to keep a copy.'); return; }
        setBusy(true);
        try {
            const next = [saved, ...library.filter(item => item.id !== saved.id)];
            await persistLibrary(next);
            setLibrary(next);
        }
        catch { setNotice(campaignLibrary ? 'Your campaign deck could not be saved. Please try again.' : 'Could not save the deck locally. Export to JSON to keep a copy.'); return; }
        finally { setBusy(false); }
        setDeck(saved); setDirty(false);
        const missing = MIN_DECK_SIZE - total(saved);
        setNotice(missing > 0 ? `Deck saved. Add ${missing}+ more cards to reach minimum deck requirements.` : 'Deck saved locally');
    };
    const exportJson = async () => {
        if (!deck) return;
        try {
            const exported = parseDeck({ ...deck, name: deck.name.trim() || 'Untitled deck' });
            if (await exportDeck(exported)) setNotice('Deck exported');
        } catch (error) { setPrompt({ title: 'Could not export deck', message: error instanceof Error ? error.message : 'Could not export your deck.' }); }
    };
    const importFile = async () => {
        try {
            const imported = await importDeck();
            if (!imported) return;
            // A file opens as a separate deck so an import cannot replace local work.
            open(imported); setDirty(true);
        } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not open this file.'); }
    };
    const filters = useCatalogFilters();
    const showingSelectedRelations = relatedTo !== null && relatedTo.id === selected?.id;
    const selectedRelations = deck && selected ? findRelatedCards(cards, selected) : [];
    const filtered = relatedTo
        ? showingSelectedRelations ? selectedRelations : findRelatedCards(cards, relatedTo)
        : cards.filter(card => matchesCardCatalog(card, search) && filters.matches(card));
    const acquired = draft?.acquiredCardIds;
    if (acquired) {
        const latest = newestFirst ? new Map(acquired.map((id, index) => [id, index])) : undefined;
        filtered.sort((a, b) => (latest?.get(b.id) ?? -1) - (latest?.get(a.id) ?? -1) || a.name.localeCompare(b.name));
    }
    const pagination = useCatalogPage(filtered, JSON.stringify([search, filters.key, relatedTo?.id, newestFirst]));
    const quantity = (card: CardDefinition) => deck?.[isReservePawn(card) ? 'reserve' : 'cards']?.find(e => e.cardId === card.id)?.quantity ?? 0;
    const starter = new Set([...draft?.starterDeck?.cards ?? [], ...draft?.starterDeck?.reserve ?? []].map(entry => entry.cardId));
    const catalogGrid = (entries: readonly CardDefinition[]) => <div className="deck-catalog-grid">{entries.map(card => <div className="deck-catalog-card" key={card.id}>
        <DeckCardButton card={card} selected={selected?.id === card.id} label={`View ${card.name}; right click to add to deck`}
            onSelect={() => setSelected(card)} onContextMenu={() => changeQuantity(card, 1)} />
        {pool && <div className="draft-card-badge">
            {starter.has(card.id) && <span className="draft-starter-tag">Starter</span>}
            <span aria-label={`${quantity(card)} in deck, ${pool[card.id]} available`}>({quantity(card)}/{pool[card.id]})</span>
        </div>}
    </div>)}</div>;

    return <div className="deck-workspace entity-page" inert={busy}>
        {busy && <div role="status" style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'grid', placeItems: 'center', background: '#020617aa' }}>Saving deck…</div>}
        {!deck ? <main className="deck-library">
            <header className="entity-topbar deck-library-topbar">
                <PageBrand section="DECK EDITOR" />
                <BackToHubButton onClick={onBack} />
            </header>
            <div className="deck-library-main">
                <div className="deck-library-header">
                    <div><span className="deck-eyebrow"></span>{campaignLibrary ? <h1>DECKS</h1> : <h1>DECK <em>EDITOR</em></h1>}</div>
                    <span className="deck-library-total">{String(library.length).padStart(2, '0')} <small>SAVED DECKS</small></span>
                </div>
                <div className="deck-library-actions">
                    <button data-sound="select" className="deck-primary" onClick={() => { open(newDeck()); setDirty(true); }}><i className="fa-solid fa-plus" aria-hidden="true" /> New deck</button>
                    {!campaignLibrary && <button data-sound="select-small" className="deck-secondary" onClick={importFile}><i className="fa-solid fa-folder-open" aria-hidden="true" /> Open JSON</button>}
                    <IconButton sound={deleteMode ? 'cancellation' : undefined} label={deleteMode ? 'Cancel deleting' : 'Delete a deck'} icon={deleteMode ? 'fa-xmark' : 'fa-trash-can'} active={deleteMode} disabled={!library.length} onClick={() => { setDeleteMode(value => !value); setNotice(deleteMode ? '' : 'Select a deck to delete'); }} />
                </div>
                <div className="deck-library-grid">
                    {library.map(item => <div key={item.id} className={`deck-library-tile${item.starter || item.name === 'Starter Deck' ? ' is-starter' : ''}${deleteMode ? ' is-delete-mode' : ''}`}>
                        <button data-sound={deleteMode ? undefined : 'select-small'} className="deck-library-open" aria-label={`${deleteMode ? 'Delete' : 'Open'} ${item.name}`} onClick={() => deleteMode ? deleteDeck(item) : open(item)}>
                            <div className="deck-library-art">{item.cards.length ? item.cards.slice(0, 3).map((entry, i) => <div key={entry.cardId} style={{ '--fan-index': i - 1 } as React.CSSProperties}>{face(allCards.find(c => c.id === entry.cardId)!)}</div>) : <i className="fa-solid fa-layer-group" aria-hidden="true" />}</div>
                            <div className="deck-tile-caption"><strong>{item.name}</strong><span>{total(item)} cards <i className={`fa-solid ${deleteMode ? 'fa-trash-can' : 'fa-arrow-right'}`} aria-hidden="true" /></span></div>
                        </button>
                    </div>)}
                    {!library.length && <button data-sound="select" className="deck-empty-library" onClick={() => { open(newDeck()); setDirty(true); }}><i className="fa-solid fa-layer-group" aria-hidden="true" /><span>Build your first deck</span><i className="fa-solid fa-plus" aria-hidden="true" /></button>}
                </div>
            </div>
        </main> : <div className={`deck-editor${draft ? ' deck-editor--draft' : ''}`}>
            {draft ? <div className="deck-draft-back"><BackToHubButton onClick={leave} /></div> : <header className="entity-topbar deck-editor-topbar">
                <PageBrand section={draft ? "DRAFT DUEL / DECK EDITOR" : "DECK EDITOR / WORKSPACE"} />
                <BackToHubButton label="Back" onClick={leave} />
            </header>}
            <aside className="deck-preview" aria-label="Card viewer">
                <div className="deck-preview-nav"><span></span></div>
                {selected && <button type="button" data-sound="select-small" className="deck-preview-face" aria-label={`Inspect ${selected.name}`} aria-haspopup="dialog" onClick={() => setInspected(selected)}>{face(selected)}</button>}
                {selected && <div className="deck-preview-controls">
                    <button data-sound="toggle" type="button" className="deck-quantity-button" aria-label={`Remove ${selected.name}`} onClick={() => changeQuantity(selected, -1)} disabled={!quantity(selected)}>Remove card <span aria-hidden="true">−</span></button>
                    <button data-sound="toggle" type="button" className="deck-quantity-button" aria-label={`Add ${selected.name}`} onClick={() => changeQuantity(selected, 1)} disabled={!canAddCard(deck, selected.id, pool)}>Add card <span aria-hidden="true">+</span></button>
                    <button data-sound="toggle" type="button" className="deck-quantity-button deck-related-button" aria-pressed={showingSelectedRelations} onClick={() => {
                        pagination.onPage(0);
                        setRelatedTo(showingSelectedRelations ? null : selected);
                    }}>Related cards ({selectedRelations.length})</button>
                </div>}
            </aside>
            <main className="deck-center" aria-label="Deck contents">
                <header className="deck-center-header">
                    <input aria-label="Deck name" maxLength={80} value={deck.name} onChange={e => { setDeck({ ...deck, name: e.target.value }); setDirty(true); setNotice(''); }} placeholder="Deck name" />
                    <span className="deck-unsaved" aria-label={dirty ? 'Unsaved changes' : 'Saved'}>{dirty ? '●' : ''}</span>
                    <button data-sound="select" className="deck-primary" onClick={save}>{draft ? <>Continue <i className="fa-solid fa-arrow-right" aria-hidden="true" /></> : <><i className="fa-solid fa-floppy-disk" aria-hidden="true" /> Save</>}</button>
                    {!draft && !campaignLibrary && <IconButton sound="select-small" label="Export deck to JSON" icon="fa-file-export" onClick={exportJson} />}
                </header>
                <div className="deck-counts">
                    <span>{total(deck)} <span>cards</span></span>
                    {types.map((type, i) => <span key={type} aria-label={`${type} count`}>
                        <span className={`deck-count-symbol deck-type-${type}`}>
                            <TypeIcon type={type} icon={icons[i]} />
                        </span>
                        {deck.cards.filter(e => allCards.find(c => c.id === e.cardId)?.type === type).reduce((sum, e) => sum + e.quantity, 0)}
                    </span>)}
                </div>
                <div className="deck-content" style={{ '--deck-rows': Math.ceil(total(deck) / 10) + 1 } as React.CSSProperties}>
                    {(['cards', 'reserve'] as const).map(pile => <section key={pile} className={pile === 'reserve' ? 'deck-reserve' : 'deck-main'} aria-label={pile === 'reserve' ? 'Reserve contents' : 'Main deck cards'}>
                        {pile === 'reserve' && <h2 className="deck-reserve-heading">Reserve · {reserveSize(deck)}/{MAX_RESERVE_SIZE}</h2>}
                        {pile === 'cards' && !deck.cards.length && <div className="deck-empty-center"><i className="fa-solid fa-layer-group" aria-hidden="true" /><span>Add cards with +</span></div>}
                        <div className="deck-owned-grid">{allCards.filter(card => isReservePawn(card) === (pile === 'reserve')).flatMap(card => Array.from({ length: quantity(card) }, (_, copy) =>
                            <div key={`${card.id}-${copy}-${cardMotion?.id === card.id ? cardMotion.key : ''}`} className={`deck-owned-card${cardMotion?.id === card.id ? ` deck-card-${cardMotion.direction}` : ''}`}>
                                <DeckCardButton card={card} selected={selected?.id === card.id} label={`View ${card.name}, copy ${copy + 1}; right click to remove`}
                                    onSelect={() => setSelected(card)} onContextMenu={() => changeQuantity(card, -1)} />
                            </div>
                        ))}{pile === 'reserve' && Array.from({ length: Math.max(0, MAX_RESERVE_SIZE - reserveSize(deck)) }, (_, index) => <div key={`empty-${index}`} className="deck-reserve-slot" aria-hidden="true" />)}</div>
                    </section>)}
                </div>
            </main>
            <aside className="deck-catalog" aria-label={campaignLibrary || draft?.campaign ? 'Collection' : draft ? 'Draft card pool' : 'All cards'}>
                <label className="deck-search"><i className="fa-solid fa-search" aria-hidden="true" /><input aria-label="Search cards" placeholder="Search" value={relatedTo ? '' : search} onChange={e => { setSearch(e.target.value); setRelatedTo(null); }} /></label>
                <div className="catalog-toolbar">
                    {!relatedTo && <CatalogFilters {...filters} />}
                    {acquired && <div className="catalog-filters"><button type="button" data-sound="toggle" onClick={() => {
                        pagination.onPage(0);
                        setNewestFirst(current => !current);
                    }}>Sort by: {newestFirst ? 'Newest' : 'Alphabetical'}</button></div>}
                    <CatalogPagination {...pagination} showTotal={false} showTooltips={false} />
                </div>
                <div className="deck-catalog-scroll" key={`${relatedTo?.id ?? ''}:${newestFirst}`}>
                    {!filtered.length && <p className="deck-no-results">No cards found</p>}
                    {acquired ? catalogGrid(pagination.entries) : types.map((type, i) => {
                        const entries = pagination.entries.filter(c => c.type === type);
                        return entries.length > 0 && <section key={type} aria-label={type} className={`deck-card-section deck-type-${type}`}>
                            <div className="deck-section-rule"><TypeIcon type={type} icon={icons[i]} /><span /></div>
                            {catalogGrid(entries)}
                        </section>;
                    })}
                </div>
            </aside>
        </div>}
        {inspected && <CardPreview card={inspected} onClose={() => setInspected(null)} />}
        {notice && <div className="deck-notice" role="status">{notice}<IconButton sound="cancellation" label="Dismiss notification" icon="fa-xmark" onClick={() => setNotice('')} /></div>}
        {confirmLeave && <QuitDuelDialog
            title="Unsaved changes"
            message="Leave without saving your deck changes?"
            cancelLabel="Cancel"
            confirmLabel="Leave"
            onCancel={() => setConfirmLeave(false)}
            onConfirm={() => {
                setConfirmLeave(false);
                closeDeck();
            }}
        />}
        {prompt && <div className="deck-prompt-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setPrompt(null); }}>
            <section className="deck-prompt" role="dialog" aria-modal="true" aria-labelledby="deck-prompt-title" aria-describedby="deck-prompt-message" onKeyDown={event => { if (event.key === 'Escape') setPrompt(null); }}>
                <h2 id="deck-prompt-title">{prompt.title}</h2>
                <p id="deck-prompt-message">{prompt.message}</p>
                <div className="deck-prompt-actions">{prompt.confirm && <button className="deck-secondary" onClick={() => setPrompt(null)}>Cancel</button>}<button autoFocus className="deck-primary" onClick={() => { const action = prompt.confirm; setPrompt(null); action?.(); }}>{prompt.confirmLabel ?? 'OK'}</button></div>
            </section>
        </div>}
    </div>;
}
