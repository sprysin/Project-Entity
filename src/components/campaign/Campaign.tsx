import React, { useEffect, useRef, useState } from 'react';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { deckSize, isDeckInPool, isDeckPlayable, type SavedDeck } from '../../decks';
import { setCloseReason } from '../../desktop/lifecycle';
import { finishExpedition, getCampaign, saveCampaignDeckLibrary, saveExpeditionDeck } from '../../desktop/storage';
import { draftPool } from '../../game/draftDuel';
import { EXPEDITIONS, parseSavedRun, type Expedition as ExpeditionData } from '../../game/expedition';
import { MAX_PACK_PRICE, MIN_PACK_PRICE } from '../../shop/merchant';
import { rarityColor } from '../../shop/PackLogic';
import { CARD_RARITY_TIERS } from '../../types';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import CardDatabase from '../catalog/CardDatabase';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import Glint from '../common/Glint';
import DeckCreator from '../decks/DeckCreator';
import Shop from '../shop/Shop';
import CampaignTown, { TownSkyline, type TownStop } from './CampaignTown';
import Expedition, { type ExpeditionResult } from './expedition/Expedition';
import { ExpeditionFailed } from './expedition/ExpeditionFailed';
import '../shop/Shop.css';
import '../game/DuelIntro.css';
import './Campaign.css';

type View = 'hub' | 'expeditions' | 'merchant' | 'deck' | 'collection';
const tone = (color: string) => ({ '--pack-color': color } as React.CSSProperties);
const TRAVEL_MS = 2600;
/** The trip to an Expedition: its name and a bar that fills on the way. A click skips it. */
function ExpeditionTravel({ name, onArrive }: { name: string; onArrive: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    heading.current?.focus();
    const timer = window.setTimeout(onArrive, reducedMotion ? 1200 : TRAVEL_MS);
    return () => window.clearTimeout(timer);
  }, [onArrive, reducedMotion]);
  return <main className="duel-intro campaign-travel" aria-labelledby="campaign-travel-title" onClick={onArrive}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ' || event.key === 'Escape') onArrive(); }}>
    <div className="duel-intro__stage">
      <h1 id="campaign-travel-title" className="duel-intro__title" ref={heading} tabIndex={-1}>{name}</h1>
      <div className="expedition__floor-bar campaign-travel__bar" aria-hidden="true">
        <i style={{ animationDuration: `${reducedMotion ? 0 : TRAVEL_MS}ms` }} />
      </div>
    </div>
  </main>;
}

/** The Campaign hub: earned cards, Glint and the modes that spend or award them. A saved Expedition opens straight away. */
export default function Campaign({ onBack, onHome }: { onBack: () => void; onHome: () => void }) {
  const [campaign, setCampaign] = useState(getCampaign);
  const [view, setView] = useState<View>('hub');
  const [saved, setSaved] = useState(() => parseSavedRun(getCampaign().run));
  const [expedition, setExpedition] = useState<ExpeditionData | null>(() => EXPEDITIONS.find(entry => entry.id === saved?.expedition) ?? null);
  const [travelling, setTravelling] = useState(false);
  const arrive = React.useCallback(() => setTravelling(false), []);
  const [result, setResult] = useState<ExpeditionResult & { saved: boolean } | null>(null);
  const [selectedDeckId, setSelectedDeckId] = useState('');
  const [saving, setSaving] = useState(false);
  const saveInProgress = useRef(false);
  const [inspected, setInspected] = useState<CardDefinition | null>(null);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const refresh = () => setCampaign(getCampaign());
  const owned = draftPool(campaign.collection, []);
  const selectedDeck = campaign.decks.find(deck => deck.id === selectedDeckId) ?? campaign.decks[0];
  const canStart = (deck: SavedDeck) => isDeckPlayable(deck) && isDeckInPool(deck, owned);
  const playable = selectedDeck && canStart(selectedDeck);
  const expeditionDeck = saved?.startDeck ?? selectedDeck;
  const startingDeck = campaign.decks.find(deck => deck.id === result?.deck?.id);
  useEffect(() => { heading.current?.focus(); }, [view, expedition, !!result]);
  useEffect(() => {
    setCloseReason('campaign', result && !result.saved ? 'Your Expedition rewards have not been saved.'
      : saving ? 'Your deck has unsaved changes.' : null);
    return () => setCloseReason('campaign', null);
  }, [result, saving]);

  async function secure(outcome: ExpeditionResult) {
    if (saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setResult({ ...outcome, saved: false });
    setError('');
    try {
      await finishExpedition(outcome.glint, outcome.cards);
      setResult(outcome.outcome === 'extracted' ? null : { ...outcome, saved: true });
    } catch {
      setError('Your rewards could not be saved. Please try again.');
    } finally {
      refresh();
      saveInProgress.current = false;
      setSaving(false);
    }
  }
  async function saveResultDeck(overwrite: boolean) {
    if (!result?.saved || !result.deck || saveInProgress.current || (overwrite && !startingDeck)) return;
    saveInProgress.current = true;
    setSaving(true);
    setError('');
    const deck = overwrite ? result.deck : { ...result.deck, id: crypto.randomUUID(), starter: false };
    try {
      await saveExpeditionDeck(deck, overwrite);
      refresh();
      setSelectedDeckId(deck.id);
      setResult(null);
    } catch {
      setError('Your campaign deck could not be saved. Please try again.');
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

  if (expedition && travelling) return <ExpeditionTravel name={expedition.name} onArrive={arrive} />;
  if (expedition && expeditionDeck) return <Expedition expedition={expedition} deck={expeditionDeck} saved={saved} owned={owned}
    onFinish={outcome => { setExpedition(null); setSaved(null); setView('hub'); void secure(outcome); }} onSaveAndQuit={onHome} />;
  if (result?.outcome === 'failed') return <main className="entity-page campaign-expedition">
    <ExpeditionFailed failure={result.failure} securedCards={result.cards} titleRef={heading}
      saved={result.saved} saving={saving} error={error}
      onContinue={() => { setResult(null); setError(''); }} onRetry={() => void secure(result)} />
  </main>;
  if (view === 'merchant') return <Shop onBack={() => setView('hub')} merchant={{
    glint: campaign.glint, owned, purchases: campaign.purchases, refresh,
  }} />;
  if (view === 'deck') return <DeckCreator onBack={() => setView('hub')}
    campaignLibrary={{ decks: campaign.decks, pool: owned, save: async (decks: SavedDeck[]) => {
      await saveCampaignDeckLibrary(decks);
      refresh();
    } }} />;
  if (view === 'collection') return <CardDatabase onBack={() => setView('hub')} owned={owned} />;

  const stops: TownStop[] = [
    { id: 'merchant', label: 'MERCHANT', detail: <><Glint amount={MIN_PACK_PRICE} />–{MAX_PACK_PRICE} / PACK</>, open: () => setView('merchant') },
    { id: 'deck', label: 'DECKS', detail: String(campaign.decks.length), open: () => setView('deck') },
    { id: 'expeditions', label: 'EXPEDITIONS', detail: `${EXPEDITIONS.length} AVAILABLE`, open: () => setView('expeditions') },
    { id: 'collection', label: 'COLLECTION', detail: `${Object.keys(owned).length} CARDS OWNED`, open: () => setView('collection') },
    { id: 'entities', label: 'ENTITIES', detail: '' },
  ];
  const pendingExfil = result?.outcome === 'extracted';
  const results = result && !pendingExfil ? result.cards.map((id, index) => ({ card: cardRegistry.getCard(id)!, index }))
    .sort((a, b) => CARD_RARITY_TIERS[b.card.rarity] - CARD_RARITY_TIERS[a.card.rarity] || a.card.name.localeCompare(b.card.name)) : [];
  const choosingExpedition = !result && view === 'expeditions';
  const inTown = (!result || pendingExfil) && view === 'hub';

  return <main className={`entity-page shop campaign${choosingExpedition ? ' campaign--expeditions' : ''}`}>
    {!inTown && <header className="entity-topbar"><PageBrand section="SINGLEPLAYER / CAMPAIGN" />
      <BackToHubButton onClick={() => { setView('hub'); setResult(null); setError(''); }} disabled={saving || (!!result && !result.saved)} label="Back to campaign" />
    </header>}
    <div className={`shop-body${inTown ? ' campaign-body' : ''}`}>
      {result && !pendingExfil ? <section className="shop-results" aria-label="Expedition results">
        <div className="shop-results__heading">
          <div className="shop-results__title"><h1 className="entity-title" ref={heading} tabIndex={-1}>EXPEDITION COMPLETE</h1>
            <span>{result.cards.length} CARDS · <Glint amount={result.glint} /></span></div>
          {result.saved ? <button className="shop-button entity-primary" data-sound="select" disabled={saving} onClick={() => { setResult(null); setError(''); }}>CONTINUE</button>
            : <button className="shop-button entity-primary" data-sound="select" disabled={saving} onClick={() => void secure(result)}>RETRY</button>}
        </div>
        {error && <p className="settings-error" role="alert">{error}</p>}
        {result.saved && result.outcome === 'complete' && <div className="deck-library-actions campaign-result-deck-actions">
          <button className="deck-primary" data-sound="select" disabled={saving} onClick={() => void saveResultDeck(false)}>Save Current Expedition Deck as New</button>
          {startingDeck && <button className="deck-secondary" data-sound="select" disabled={saving}
            title={startingDeck.name} onClick={() => void saveResultDeck(true)}>Override Starting Expedition Deck</button>}
        </div>}
        <div className="shop-results__grid">{results.map(({ card, index }) => <button key={index} className="shop-result" style={tone(rarityColor(card.rarity))}
          data-rarity-tier={CARD_RARITY_TIERS[card.rarity]} data-sound="select-small" aria-label={`Inspect ${card.name}, ${card.rarity}`} onClick={() => setInspected(card)}>
          <div className="shop-result__card"><CardDetail card={{ ...card, instanceId: `result-${index}`, ownerId: 'campaign' }} /></div><span>{card.rarity}</span>
        </button>)}</div>
      </section> : view === 'hub' ? <section className="campaign-town" aria-labelledby="campaign-title">
        <h1 id="campaign-title" className="sr-only" ref={heading} tabIndex={-1}>CAMPAIGN</h1>
        <TownSkyline />
        <div className="campaign-town__hud"><BackToHubButton onClick={onBack} disabled={pendingExfil} />
          <p className="campaign-town__glint"><strong><Glint amount={campaign.glint} /></strong></p></div>
        {error && <p className="settings-error campaign-town__error" role="alert">{error}
          {pendingExfil && <button className="shop-button entity-primary" data-sound="select" onClick={() => void secure(result)}>RETRY</button>}
        </p>}
        <nav className="campaign-town__district" aria-label="Campaign" inert={pendingExfil}><CampaignTown stops={stops} /></nav>
      </section> : <section className="campaign-expeditions" aria-labelledby="campaign-expeditions-title">
        <div className="shop-heading entity-section-heading">
          <h1 id="campaign-expeditions-title" className="entity-title" ref={heading} tabIndex={-1}>EXPEDITIONS</h1>
        </div>
        {error && <p className="settings-error" role="alert">{error}</p>}
        {selectedDeck && <select className="campaign-expedition-deck" aria-label="Deck name"
          value={selectedDeck.id} onChange={event => setSelectedDeckId(event.target.value)}>
          {campaign.decks.map(deck => {
            const valid = canStart(deck);
            return <option key={deck.id} value={deck.id}>
              {deck.name} · {deckSize(deck)} cards{valid ? '' : ' · Invalid'}
            </option>;
          })}
        </select>}
        {!playable && <p className="shop-notice" role="status">Your campaign deck needs 40–60 cards.</p>}
        <div className="campaign-expeditions__destinations">
          {EXPEDITIONS.map(entry => <button key={entry.id} type="button" className="entity-panel campaign-destination"
            data-sound="select" disabled={!playable} onClick={() => { setExpedition(entry); setTravelling(true); }}>
            <span className="campaign-destination__copy">
              <span className="campaign-destination__name">{entry.name}</span>
              <span className="campaign-destination__count">{String(entry.floors).padStart(2, '0')} FLOORS</span>
            </span>
            <span className="campaign-destination__diagram" aria-hidden="true">
              <span className="campaign-destination__shaft">
                {Array.from({ length: entry.floors }, (_, level) => <span key={level} className="campaign-destination__floor" />)}
              </span>
            </span>
          </button>)}
        </div>
      </section>}
    </div>
    {inspected && <CardPreview card={inspected} packColor={rarityColor(inspected.rarity)} onClose={() => setInspected(null)} />}
  </main>;
}
