import React, { useEffect, useRef, useState } from 'react';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { deckSize, isDeckPlayable, type SavedDeck } from '../../decks';
import { setCloseReason } from '../../desktop/lifecycle';
import { changeCampaign, finishExpedition, getCampaign, saveCampaignDeck } from '../../desktop/storage';
import { draftPool } from '../../game/draftDuel';
import { EXPEDITIONS, PACK_PRICE, parseSavedRun, type Expedition as ExpeditionData } from '../../game/expedition';
import { rarityColor } from '../../shop/PackLogic';
import { CARD_RARITY_TIERS } from '../../types';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import CardDatabase from '../catalog/CardDatabase';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import DeckCreator from '../decks/DeckCreator';
import Shop from '../shop/Shop';
import pinFrames from '../../assets/expedition-player-pin.png';
import Expedition, { type ExpeditionResult } from './Expedition';
import '../shop/Shop.css';
import '../game/DuelIntro.css';
import './Campaign.css';

type View = 'hub' | 'expeditions' | 'merchant' | 'deck' | 'collection';
const tone = (color: string) => ({ '--pack-color': color } as React.CSSProperties);
const outcomeTitles: Record<ExpeditionResult['outcome'], string> = {
  complete: 'EXPEDITION COMPLETE', extracted: 'EXTRACTED', failed: 'EXPEDITION FAILED',
};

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
  const [inspected, setInspected] = useState<CardDefinition | null>(null);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const [player, setPlayer] = useState({ x: 50, walking: false });
  const walkTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(walkTimer.current), []);
  const refresh = () => setCampaign(getCampaign());
  const owned = draftPool(campaign.collection, []);
  const playable = isDeckPlayable(campaign.deck);
  useEffect(() => { heading.current?.focus(); }, [view, expedition, !!result]);
  useEffect(() => {
    setCloseReason('campaign', result && !result.saved ? 'Your Expedition rewards have not been saved.' : null);
    return () => setCloseReason('campaign', null);
  }, [result]);

  async function secure(outcome: ExpeditionResult) {
    setError('');
    try {
      await finishExpedition(outcome.glint, outcome.cards);
      setResult({ ...outcome, saved: true });
    } catch {
      setResult({ ...outcome, saved: false });
      setError('Your rewards could not be saved. Please try again.');
    }
    refresh();
  }
  async function saveDeck(deck: SavedDeck) {
    setError('');
    try { await saveCampaignDeck(deck); }
    catch { setError('Your campaign deck could not be saved. Please try again.'); }
    refresh();
    setView('hub');
  }

  if (expedition && travelling) return <ExpeditionTravel name={expedition.name} onArrive={arrive} />;
  if (expedition) return <Expedition expedition={expedition} deck={campaign.deck} saved={saved}
    onFinish={outcome => { setExpedition(null); setSaved(null); setView('hub'); void secure(outcome); }} onSaveAndQuit={onHome} />;
  if (view === 'merchant') return <Shop onBack={() => setView('hub')} merchant={{
    glint: campaign.glint,
    buy: async (cost, cardIds) => { await changeCampaign(-cost, cardIds); refresh(); },
  }} />;
  if (view === 'deck') return <DeckCreator onBack={() => setView('hub')}
    draft={{ deck: campaign.deck, pool: owned, campaign: true, onDone: deck => void saveDeck(deck) }} />;
  if (view === 'collection') return <CardDatabase onBack={() => setView('hub')} owned={owned} />;

  // Buildings sit along one street, Expeditions at the centre; x is the door's position as a percentage of the scene.
  const buildings = [
    { id: 'merchant', label: 'MERCHANT', detail: `${PACK_PRICE} GLINT / PACK`, x: 14, open: () => setView('merchant') },
    { id: 'deck', label: 'DECK', detail: `${deckSize(campaign.deck)} CARDS`, x: 32, open: () => setView('deck') },
    { id: 'expeditions', label: 'EXPEDITIONS', detail: `${EXPEDITIONS.length} AVAILABLE`, x: 50, open: () => setView('expeditions') },
    { id: 'collection', label: 'COLLECTION', detail: `${Object.keys(owned).length} CARDS OWNED`, x: 68, open: () => setView('collection') },
    { id: 'entities', label: 'ENTITIES', detail: '', x: 87, open: undefined },
  ];
  /** The player walks to the door first, so the hub reads as a place rather than a menu. */
  function visit(building: (typeof buildings)[number]) {
    if (!building.open || player.walking) return;
    const open = () => { setPlayer({ x: building.x, walking: false }); building.open!(); };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { open(); return; }
    setPlayer({ x: building.x, walking: true });
    walkTimer.current = window.setTimeout(open, 620);
  }
  const results = result ? result.cards.map((id, index) => ({ card: cardRegistry.getCard(id)!, index }))
    .sort((a, b) => CARD_RARITY_TIERS[b.card.rarity] - CARD_RARITY_TIERS[a.card.rarity] || a.card.name.localeCompare(b.card.name)) : [];
  const choosingExpedition = !result && view === 'expeditions';

  return <main className={`entity-page shop campaign${choosingExpedition ? ' campaign--expeditions' : ''}`}>
    <header className="entity-topbar"><PageBrand section="SINGLEPLAYER / CAMPAIGN" />
      <BackToHubButton onClick={view === 'hub' && !result ? onBack : () => { setView('hub'); setResult(null); }}
        disabled={!!result && !result.saved} label={view === 'hub' && !result ? undefined : 'Back to campaign'} />
    </header>
    <div className={`shop-body${!result && view === 'hub' ? ' campaign-body' : ''}`}>
      {result ? <section className="shop-results" aria-label="Expedition results">
        <div className="shop-results__heading">
          <div className="shop-results__title"><h1 className="entity-title" ref={heading} tabIndex={-1}>{outcomeTitles[result.outcome]}</h1>
            <span>{result.cards.length} CARDS · {result.glint.toLocaleString()} GLINT</span></div>
          {result.saved ? <button className="shop-button entity-primary" data-sound="select" onClick={() => setResult(null)}>CONTINUE</button>
            : <button className="shop-button entity-primary" data-sound="select" onClick={() => void secure(result)}>RETRY</button>}
        </div>
        {error && <p className="settings-error" role="alert">{error}</p>}
        <div className="shop-results__grid">{results.map(({ card, index }) => <button key={index} className="shop-result" style={tone(rarityColor(card.rarity))}
          data-rarity-tier={CARD_RARITY_TIERS[card.rarity]} data-sound="select-small" aria-label={`Inspect ${card.name}, ${card.rarity}`} onClick={() => setInspected(card)}>
          <div className="shop-result__card"><CardDetail card={{ ...card, instanceId: `result-${index}`, ownerId: 'campaign' }} /></div><span>{card.rarity}</span>
        </button>)}</div>
      </section> : view === 'hub' ? <section className="campaign-town" aria-labelledby="campaign-title">
        <h1 id="campaign-title" className="sr-only" ref={heading} tabIndex={-1}>CAMPAIGN</h1>
        <div className="campaign-town__skyline" aria-hidden="true" />
        <div className="campaign-town__street" aria-hidden="true"><span /></div>
        <div className="shop-clock campaign-town__glint"><small>GLINT</small><strong> {campaign.glint.toLocaleString()}</strong></div>
        {error && <p className="settings-error campaign-town__error" role="alert">{error}</p>}
        <nav className="campaign-town__district" aria-label="Campaign">
          {buildings.map(building => <button key={building.id} type="button" data-sound="select"
            className={`campaign-building campaign-building--${building.id}`} style={{ '--x': `${building.x}%` } as React.CSSProperties}
            disabled={!building.open} aria-disabled={player.walking || undefined} onClick={() => visit(building)}>
            <span className="campaign-building__sign">{building.label}</span>
            {building.detail && <span className="campaign-building__detail">{building.detail}</span>}
            <span className="campaign-building__body" aria-hidden="true"><span className="campaign-building__door" /></span>
          </button>)}
        </nav>
        <span className="expedition__marker campaign-town__player" aria-hidden="true" style={{ left: `${player.x}%` }}>
          <span className="expedition__pin-hover"><img className="expedition__pin-frames" src={pinFrames} alt="" draggable={false} /></span>
        </span>
      </section> : <section className="campaign-expeditions" aria-labelledby="campaign-expeditions-title">
        <div className="shop-heading entity-section-heading">
          <h1 id="campaign-expeditions-title" className="entity-title" ref={heading} tabIndex={-1}>EXPEDITIONS</h1>
          <div className="shop-clock"><small>GLINT</small><strong> {campaign.glint.toLocaleString()}</strong></div>
        </div>
        {error && <p className="settings-error" role="alert">{error}</p>}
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
