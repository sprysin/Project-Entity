import { Fragment, useEffect, useRef, useState, type ChangeEvent, type FC, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { rarityColor } from '../../cards/rarity';
import { createGame } from '../../game/engine';
import { initialRun, MAX_LP, type Run } from '../../game/expedition';
import gameIcon from '../../../assets/app-icon.svg';
import { useOpeningCoinSound } from '../../hooks/useOpeningCoinSound';
import { Attribute, CARD_RARITIES, type Card, type GameState } from '../../types';
import { CardDetail, cardFrameClass } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import { attributeColors } from '../cards/attributeColors';
import { CardFind } from '../campaign/expedition/CardFind';
import { Encounter } from '../campaign/expedition/Encounters';
import { Exfil } from '../campaign/expedition/Exfil';
import { ExpeditionCard } from '../campaign/expedition/ExpeditionCard';
import { ExpeditionFailed } from '../campaign/expedition/ExpeditionFailed';
import CatalogFilters, { useCatalogFilters } from '../catalog/CatalogFilters';
import CatalogPagination from '../catalog/CatalogPagination';
import BackToHubButton from '../common/BackToHubButton';
import PageBrand from '../common/PageBrand';
import ProfileAvatar from '../common/ProfileAvatar';
import { DeckViewModal, PileViewModal } from '../game/CollectionModals';
import { ContextMenu, ContextMenuButton } from '../game/ContextMenu';
import { DuelPrompt } from '../game/DuelPrompt';
import { OpeningCoin } from '../game/OpeningCoin';
import { HealthHud } from '../game/HealthHud';
import { LevelDiamonds } from '../game/LevelDiamonds';
import { QuitDuelDialog, WinnerModal } from '../game/MatchModals';
import DraftMatchResult from '../singleplayer/DraftMatchResult';
import { DuelReport } from '../game/DuelReport';
import AccountProgress from '../account/AccountProgress';
import { emptyDuelStats, getDuelReport } from '../../game/duelReport';
import { CardSelectionModal } from '../game/SelectionModals';
import { ActionCardIcon } from '../icons/ActionCardIcon';
import { LandCardIcon } from '../icons/LandCardIcon';
import { AttributeIcon } from '../icons/AttributeIcon';
import SummonAnimationExamples from './SummonAnimationExamples';
import '../decks/DeckCreator.css';
import '../game/GameView.css';
import './StyleGuide.css';

const sections = ['Style guide breakdown', 'Colors', 'Typography', 'Buttons & Controls', 'Modals & Duel Report', 'Cards', 'Game UI', 'Summon Animations', 'Card Pick-ups'] as const;
const interfaceSwatches = [
  { label: 'Black', token: '--ui-background', use: 'Use for backgrounds. Separate panels with charcoal rather than a new accent color.' },
  { label: 'Gold', token: '--ui-gold', use: 'Use for primary actions and emphasis. Keep secondary controls less prominent.' },
  { label: 'Silver', token: '--ui-silver', use: 'Use for metallic framing. Build the finish with neutral gray-to-white highlights.' },
  { label: 'White', token: '--ui-text', use: 'Use for readable text and strong contrast, including light checkerboard squares.' },
] as const;
const cardAccents = [
  { label: 'Main Deck Pawn', token: '--card-pawn-color' },
  { label: 'Action', token: '--card-action-color' },
  { label: 'Condition', token: '--card-condition-color' },
] as const;
const frames = ['card-pawn', 'card-vassal', 'card-merge', 'card-action', 'card-condition', 'card-token'];
const cards: Card[] = frames.flatMap(frame => {
  const definition = frame === 'card-pawn'
    ? cardRegistry.getCard('P_Zombie_Necromancer')
    : cardRegistry.getAllCards().find(card => cardFrameClass(card) === frame);
  return definition ? [{ ...definition, instanceId: `style-guide-${frame}`, ownerId: 'guide' }] : [];
});
const extraCards = ['P_United_Army_Of_Soldiers', 'P_Force_Fire_Sparkling_Commander'].flatMap(id => {
  const definition = cardRegistry.getCard(id);
  return definition && !cards.some(card => card.id === id)
    ? [{ ...definition, instanceId: `style-guide-${id}`, ownerId: 'guide' }]
    : [];
});
const cardExamples = [...cards, ...extraCards];
const sampleGame = createGame([
  { id: 'guide', name: 'Sample player', deck: cards },
  { id: 'guide-opponent', name: 'Sample opponent', deck: cards },
]);
sampleGame.players[0].discard = cards;

const previewGroups = [
  { title: 'Duel modals', examples: [
    { id: 'coin', title: 'Coin flip', detail: 'Opening toss · winner and turn order selection', source: 'game/OpeningCoin.tsx' },
    { id: 'prompt', title: 'Effect prompt', detail: 'Shared duel prompt · primary and secondary actions', source: 'game/DuelPrompt.tsx' },
    { id: 'selection', title: 'Card selection', detail: 'Single selection · preview and confirm', source: 'game/SelectionModals.tsx' },
    { id: 'multi', title: 'Multiple cards', detail: 'Shared selection · choose two cards', source: 'game/SelectionModals.tsx' },
    { id: 'deck', title: 'Deck viewer', detail: 'Card grid and detailed inspection', source: 'game/CollectionModals.tsx' },
    { id: 'pile', title: 'Pile drawer', detail: 'Discard, Void, Reserve, and Land share this drawer', source: 'game/CollectionModals.tsx' },
    { id: 'quit', title: 'Quit confirmation', detail: 'Destructive action · cancel and confirm', source: 'game/MatchModals.tsx' },
  ] },
  { title: 'Duel Report', examples: [
    { id: 'report', title: 'Duel Report Victory', detail: 'MVP · level up', source: 'game/DuelReport.tsx' },
    { id: 'report-defeat', title: 'Duel Report Defeat', detail: 'No victory bonus', source: 'game/DuelReport.tsx' },
    { id: 'report-draw', title: 'Duel Report Draw', detail: 'Tied life points', source: 'game/DuelReport.tsx' },
    { id: 'report-combo', title: 'Duel Report Combo', detail: 'Overkill · multi-level XP', source: 'game/DuelReport.tsx' },
  ] },
  { title: 'Draft Match', examples: [
    { id: 'draft-victory', title: 'Draft Match Victory', detail: 'Match finale · final score', source: 'singleplayer/DraftMatchResult.tsx' },
    { id: 'draft-defeat', title: 'Draft Match Defeat', detail: 'Match finale · defeat', source: 'singleplayer/DraftMatchResult.tsx' },
    { id: 'draft-draw', title: 'Draft Match Draw', detail: 'Match finale · tied score', source: 'singleplayer/DraftMatchResult.tsx' },
  ] },
  { title: 'Expedition', examples: [
    { id: 'expedition-event', title: 'Expedition Event', detail: 'Choices · outcome', source: 'campaign/expedition/Encounters.tsx' },
    { id: 'expedition-exfil', title: 'Exfil Zone', detail: 'Floor progress · cards obtained', source: 'campaign/expedition/Exfil.tsx' },
    { id: 'expedition-failed', title: 'Expedition Failed', detail: 'Floor progress · cards lost and secured', source: 'campaign/expedition/ExpeditionFailed.tsx' },
  ] },
] as const;
const failedExpeditionExample = {
  expedition: 'black-market', depth: 4, duels: 5, turns: 23, lostGlint: 186,
  floors: [{ known: 18, total: 22 }, { known: 20, total: 26 }, { known: 24, total: 28 }, { known: 11, total: 31 }],
  lostCards: cards.slice(0, 4).map(card => card.id),
};
const sampleRun: Run = {
  ...initialRun('black-market', { id: 'guide', name: 'Sample player', version: 1, cards: [] }),
  depth: 3, duels: 5, turns: 23, lp: 620, glint: 186, found: cards.slice(0, 4).map(card => card.id),
};
const securedExpeditionCards = extraCards.slice(0, 1).map(card => card.id);
type Preview = typeof previewGroups[number]['examples'][number]['id'] | typeof CARD_RARITIES[number] | `find-${typeof CARD_RARITIES[number]}` | null;

function sampleResult(preview: Preview): GameState {
  return {
    ...sampleGame, winner: preview?.includes('defeat') ? 'Sample opponent' : 'Sample player', resultReason: 'lp', turnNumber: 8, isDraw: preview === 'report-draw',
    duelStats: [preview === 'report-combo'
      ? { battleDestructions: 4, actionDestructions: 2, effectDestructions: 1, tributeSummons: 6, vassalSummons: 1, mergeSummons: 1 }
      : { ...emptyDuelStats(), battleDestructions: 4, tributeSummons: 1 }, emptyDuelStats()],
    damageEvents: cards[0] ? [
      { card: cards[0], playerIndex: 0, amount: preview === 'report-combo' ? 20000 : 810, kind: 'battle' },
      { card: cards[0], playerIndex: 0, amount: preview === 'report-combo' ? 20000 : 0, kind: 'effect' },
      { card: cards[1] ?? cards[0], playerIndex: 1, amount: 900, kind: 'battle' },
    ] : [],
  };
}

const themeColor = (token: string) => getComputedStyle(document.documentElement).getPropertyValue(token).trim().toUpperCase();

const ColorRow: FC<{ label: string; color: string; token?: string; use?: string }> = ({ label, color, token, use }) => (
  <div className="style-guide__row">
    <strong>{label}</strong><i className="style-guide__swatch" style={{ background: color }} />
    <code>{token && `${token} · `}{color}</code>{use && <span className="style-guide__fill">{use}</span>}
  </div>
);

function GuideSection({ title, description, active, children }: { title: string; description?: string; active: boolean; children: ReactNode }) {
  if (!active) return null;
  return <section className="style-guide__section" aria-label={title}>
    <header><h2>{title}</h2>{description && <p>{description}</p>}</header>
    {children}
  </section>;
}

export default function StyleGuide({ onBack }: { onBack: () => void }) {
  const [activeSection, setActiveSection] = useState<typeof sections[number]>('Style guide breakdown');
  const [legacyCards, setLegacyCards] = useState(false);
  const [preview, setPreview] = useState<Preview>(null);
  const rewardRarity = CARD_RARITIES.find(rarity => rarity === preview);
  const findRarity = CARD_RARITIES.find(rarity => `find-${rarity}` === preview);
  const foundCard = findRarity && cardRegistry.getAllCards().find(card => card.rarity === findRarity);
  const [inspected, setInspected] = useState<CardDefinition | null>(null);
  const [eventResult, setEventResult] = useState<Run['eventResult']>(null);
  const [artwork, setArtwork] = useState<Record<string, string>>({});
  const artworkUrls = useRef(new Map<string, string>());
  const artworkInput = useRef<HTMLInputElement>(null);
  const artworkCardId = useRef<string>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [multi, setMulti] = useState<number[]>([]);
  const [peeking, setPeeking] = useState(false);
  const [coinPreview, setCoinPreview] = useState<GameState['openingCoin']>();
  useOpeningCoinSound(preview === 'coin' ? coinPreview?.stage : undefined);
  const [text, setText] = useState('Sample player');
  const [volume, setVolume] = useState(65);
  const [enabled, setEnabled] = useState(true);
  const [page, setPage] = useState(0);
  const [feedback, setFeedback] = useState('Interact with an example to see its response here.');
  const filters = useCatalogFilters();
  const previewHost = useRef<HTMLDivElement>(null);
  const close = () => { setPreview(null); setPeeking(false); };
  const finish = (message: string) => { setFeedback(message); close(); };

  useEffect(() => {
    if (preview !== 'coin') return;
    const timer = window.setTimeout(() => {
      setCoinPreview(current => current && { ...current, stage: 'choosing' });
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [preview]);

  // The examples use real overlays; keep keyboard navigation inside the preview.
  useEffect(() => {
    if (!preview) return;
    const previous = document.activeElement as HTMLElement | null;
    const host = previewHost.current;
    host?.querySelector<HTMLElement>(preview.startsWith('expedition') ? 'h2' : 'button:not(:disabled)')?.focus();
    return () => previous?.focus();
  }, [preview]);

  useEffect(() => {
    const urls = artworkUrls.current;
    return () => {
      urls.forEach(url => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const chooseArtwork = (cardId: string) => {
    artworkCardId.current = cardId;
    artworkInput.current?.click();
  };

  const updateArtwork = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    const cardId = artworkCardId.current;
    if (!cardId || !file?.type.startsWith('image/')) return;

    const urls = artworkUrls.current;
    const previous = urls.get(cardId);
    urls.set(cardId, URL.createObjectURL(file));
    if (previous) URL.revokeObjectURL(previous);
    setArtwork(Object.fromEntries(urls));
  };

  const handlePreviewKeyDown = (event: ReactKeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (preview?.startsWith('expedition') && event.target instanceof Element && event.target.closest('dialog')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (peeking) setPeeking(false);
      else setPreview(null);
    }
    if (event.key === 'Tab') {
      const buttons = [...(previewHost.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]') ?? [])]
        .filter(element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
      const index = buttons.indexOf(document.activeElement as HTMLElement);
      if (buttons.length) {
        event.preventDefault();
        buttons[(index + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
      }
    }
  };

  return <>
    <main className="style-guide entity-page flex-1 min-h-0 font-mono" inert={preview !== null}>
      <div className="entity-topbar"><PageBrand section="SETTINGS / UI STYLE GUIDE" /><BackToHubButton label="Back to settings" onClick={onBack} /></div>
      <div className="style-guide__body">
        <header className="settings-header">
          <div className="settings-heading"><h1>UI <em>STYLE GUIDE</em></h1></div>
        </header>
        <div className="style-guide__layout">
          <div className="style-guide__nav" role="tablist" aria-label="Style guide sections" aria-orientation="vertical">
            {sections.map((section, index) => <button key={section} type="button" role="tab" id={`guide-tab-${index}`}
              aria-selected={activeSection === section} aria-controls="guide-panel" tabIndex={activeSection === section ? 0 : -1}
              onClick={() => setActiveSection(section)}
              onKeyDown={event => {
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1
                  : event.key === 'ArrowDown' ? (index + 1) % sections.length
                    : event.key === 'ArrowUp' ? (index + sections.length - 1) % sections.length : null;
                if (next === null) return;
                event.preventDefault();
                setActiveSection(sections[next]);
                document.getElementById(`guide-tab-${next}`)?.focus();
              }}>{section}</button>)}
          </div>
          <div key={activeSection} id="guide-panel" className="style-guide__content" role="tabpanel" aria-labelledby={`guide-tab-${sections.indexOf(activeSection)}`} tabIndex={0}>
            <GuideSection title="Style guide breakdown" active={activeSection === 'Style guide breakdown'}>
              <div className="style-guide__row">
                <h3>Neon Punk</h3>
                <div className="style-guide__fill">
                  <p>Project Entity is a tactical card game with a bold Neon Punk style. The main colors are black, gold, silver, and white.</p>
                  <p>Give new UI a sense of strategy and confidence. Chess motifs and metallic details are ways to express that style, with room to vary the composition for each feature. Keep the player's choices easy to read.</p>
                </div>
              </div>
              <div className="style-guide__row">
                <h3>Project Entity logo</h3>
                <div className="style-guide__fill">
                  <p>The Project Entity logo is the mark shown here, paired with the PROJECT ENTITY wordmark. Use the existing logo asset at src/styles/Logo/ProjEntityLogo.svg and the shared PageBrand component when adding branding to a screen.</p>
                  <p>Keep the logo's proportions intact. The gold square diamond frames the white mark in page headers; the home screen also uses the mark on its own.</p>
                </div>
                <div className="style-guide__reference">
                  <PageBrand section="Logo reference" />
                </div>
              </div>
              <div className="style-guide__row">
                <h3>Chess and checkers</h3>
                <div className="style-guide__fill">
                  <p>Use the chess influence to suggest planning, opposition, or ownership. Checkers can give a surface character; chess symbols can connect a control to its role in play. Choose whichever supports the feature, and allow the motif to take a different form in a new layout.</p>
                  <p>Keep patterns quiet enough for text to read. Avoid adding chess pieces to unrelated controls or filling every available space with checks.</p>
                </div>
                <div className="style-guide__reference style-guide__chess-example" role="img" aria-label="Opposing light and dark checkered Pawn tiles">
                  <div className="style-guide__pawn-tile style-guide__pawn-tile--light"><i className="fa-solid fa-chess-pawn" aria-hidden="true" /></div>
                  <div className="style-guide__pawn-tile style-guide__pawn-tile--dark"><i className="fa-solid fa-chess-pawn" aria-hidden="true" /></div>
                </div>
              </div>
              <div className="style-guide__row">
                <h3>Metallic framing</h3>
                <div className="style-guide__fill">
                  <p>Use gold and silver to give an element weight or importance. Metal can be a small detail, a divider, or the frame of a larger surface. Its shape and prominence should suit the content rather than follow one standard panel design.</p>
                  <p>Let simpler elements sit alongside the more elaborate ones. If every border demands attention, the framing stops helping. Keep silver neutral and avoid bulky bevels that crowd the content.</p>
                </div>
                <div className="style-guide__reference" role="img" aria-label="Angular silver frame with a gold diamond and deck count">
                  <div className="style-guide__metal-example"><div><i className="fa-solid fa-layer-group" aria-hidden="true" /><span><small>DECK</small><strong>40 <span>/ 40</span></strong></span></div></div>
                </div>
              </div>
              <div className="style-guide__row">
                <h3>Square diamonds and glow</h3>
                <div className="style-guide__fill">
                  <p>The square diamond is our main design shape: a square rotated 45 degrees, with equal sides and right angles. Repeat it in brand framing, action emblems, and tribute indicators so new screens feel part of Project Entity.</p>
                  <p>Keep standalone diamonds square rather than stretching them into narrow rhombuses. Clipped corners and angular panels carry the same shape into larger controls. Save them for main action buttons, pop-up panels, and key spots. Use plain square corners for ordinary tiles and small badges. Avoid soft, rounded shapes becoming the dominant visual language.</p>
                  <p>Use glow to draw attention to something the player can act on or needs to notice. Leave quieter areas around it, and keep the lettering sharp.</p>
                </div>
                <div className="style-guide__reference" role="img" aria-label="Gold angular Settings control with a white diamond inside an outlined diamond">
                  <div className="style-guide__glow-example"><span className="style-guide__action-emblem" aria-hidden="true" /><span>SETTINGS</span><i className="fa-solid fa-chevron-right" aria-hidden="true" /></div>
                </div>
              </div>
              <div className="style-guide__row">
                <h3>When building a new screen</h3>
                <div className="style-guide__fill">
                  <p>Reuse the closest component shown in this guide before adding a new one. Compare duel elements against the field and menu elements against the account screen. Check the result with keyboard navigation and long text, including disabled states.</p>
                </div>
              </div>
              <p className="style-guide__source">Visual references: common/PageChrome.css · hub/Home.css · settings/Settings.css · styles/global.css · styles/DuelBoard.css · styles/DuelOverlays.css. Component examples in this guide remain the implementation reference.</p>
            </GuideSection>

            <GuideSection title="Colors" active={activeSection === 'Colors'}>
              <h3>Main color palette</h3>
              <p className="style-guide__note">Use these for every screen. The colors below are only for the things they name.</p>
              {interfaceSwatches.map(swatch => <ColorRow key={swatch.label} {...swatch} color={themeColor(swatch.token)} />)}
              <h3>Card accents</h3>
              <p className="style-guide__note">Bring these colors into UI that relates to the matching card type. An accent can help a player recognize a category without changing the whole screen's palette. Use purple for Void-related UI, paired with a label or icon to make its meaning clear.</p>
              {cardAccents.map(swatch => <ColorRow key={swatch.label} {...swatch} color={themeColor(swatch.token)} />)}
              <h3>Attributes</h3>
              {Object.entries(attributeColors).map(([label, color]) => <ColorRow key={label} label={label} color={color} />)}
              <h3>Rarities</h3>
              {CARD_RARITIES.map(rarity => <ColorRow key={rarity} label={rarity} color={rarityColor(rarity)} />)}
              <p className="style-guide__source">styles/global.css · cards/attributeColors.ts · cards/rarity.ts</p>
            </GuideSection>

            <GuideSection title="Typography" active={activeSection === 'Typography'}>
              <div className="style-guide__row"><strong>Orbitron · Display · 32px</strong><div className="settings-heading"><h1>PROJECT <em>ENTITY</em></h1></div></div>
              <div className="style-guide__row"><strong>Orbitron · Heading · 15px</strong><h3>Your next move starts here.</h3></div>
              <div className="style-guide__row"><strong>System monospace · Body · 16px</strong><p>Draw a card, plan your turn, and build your strategy.<br />ABCDEFGHIJKLMNOPQRSTUVWXYZ · 0123456789</p></div>
              <div className="style-guide__row"><strong>System monospace · Card text · 16px</strong><p className="font-card-text">Once per turn: You can activate this effect.<br />ATK 120 / DEF 100</p></div>
            </GuideSection>
            <GuideSection title="Buttons" active={activeSection === 'Buttons & Controls'} description="Existing button families, with enabled and disabled states. Hover or tab through to inspect feedback.">
              <div className="style-guide__row"><strong>Deck primary / secondary</strong><button className="deck-primary" onClick={() => setFeedback('Primary action selected.')}>Primary action</button><button className="deck-secondary" onClick={() => setFeedback('Secondary action selected.')}>Secondary action</button><button className="deck-primary" disabled>Unavailable</button></div>
              <div className="style-guide__row"><strong>Page navigation</strong><BackToHubButton label="Navigation example" onClick={() => setFeedback('Navigation example selected.')} /><BackToHubButton label="Disabled navigation" onClick={() => { }} disabled /></div>
              <div className="style-guide__row settings-actions"><strong>Settings action</strong><button className="settings-save" onClick={() => setFeedback('Save example completed. No settings were changed.')}>Save settings</button><button className="settings-save" disabled>Saving…</button></div>
              <div className="style-guide__row"><strong>Icon control</strong><button className="deck-icon-button" aria-label="Add example" onClick={() => setFeedback('Add example selected.')}><i className="fa-solid fa-plus" aria-hidden="true" /></button><button className="deck-icon-button" aria-label="Disabled delete" disabled><i className="fa-solid fa-trash" aria-hidden="true" /></button></div>
              <p className="style-guide__feedback" role="status">{feedback}</p>
              <p className="style-guide__source">decks/DeckCreator.css · common/BackToHubButton.tsx · settings/Settings.css</p>
            </GuideSection>

            <GuideSection title="Controls" active={activeSection === 'Buttons & Controls'} description="Try the shared settings controls, catalog filters, and pagination. Values reset when you leave.">
              <div className="settings-panel">
                <div className="settings-row"><div className="settings-copy"><label htmlFor="guide-name">Text input</label><p>Editable sample · 24 characters</p></div><input id="guide-name" className="settings-text-input" maxLength={24} value={text} onChange={event => setText(event.target.value)} /></div>
                <div className="settings-row"><div className="settings-copy"><label htmlFor="guide-volume">Range input</label><p>Sample volume</p></div><div className="settings-volume"><input id="guide-volume" type="range" min={0} max={100} value={volume} onChange={event => setVolume(Number(event.target.value))} /><output htmlFor="guide-volume">{volume}%</output></div></div>
                <div className="settings-row"><div className="settings-copy"><label htmlFor="guide-toggle">Toggle</label><p>{enabled ? 'Enabled' : 'Disabled'}</p></div><input id="guide-toggle" className="settings-toggle" type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /></div>
              </div>
              <div className="style-guide__row"><strong>Filter dialog / page navigation</strong><CatalogFilters {...filters} /><CatalogPagination page={page} pages={3} total={145} onPage={setPage} /></div>
              <h3>Scrollbars</h3>
              <p className="style-guide__note">Silver handles sit inside a dark track, with gold feedback on hover and drag. Scroll, drag the handles, or focus an example and use the arrow keys.</p>
              <div className="style-guide__scroll" role="region" aria-label="Scrollbar example" tabIndex={0}>
                <div>{interfaceSwatches.map(({ label, use }) => <p key={label}><strong>{label}</strong> {use}</p>)}</div>
              </div>
              <div className="style-guide__feedback"><p className="settings-error">Error example: Settings could not be saved. Please try again.</p><p className="text-ui-gold-highlight">Success example: Settings saved.</p></div>
              <p className="style-guide__source">settings/Settings.css · catalog/CatalogFilters.tsx · catalog/CatalogPagination.tsx</p>
            </GuideSection>

            <GuideSection title="Modals & Duel Report" active={activeSection === 'Modals & Duel Report'} description="Open a real component at full size. Confirmations only close the example; Escape returns to the guide.">
              {previewGroups.map(({ title, examples }) => <Fragment key={title}>
                <h3>{title}</h3>
                {examples.map(example => <button key={example.id} type="button" className="style-guide__row" aria-label={`Preview ${example.title.toLowerCase()}`} onClick={() => {
                  setSelected(null);
                  setMulti([]);
                  setEventResult(null);
                  setPeeking(false);
                  if (example.id === 'coin') {
                    setCoinPreview(current => ({ winnerIndex: current?.winnerIndex === 0 ? 1 : 0, stage: 'flipping' }));
                  }
                  setPreview(example.id);
                }}>
                  <strong>{example.title}</strong><span className="style-guide__fill">{example.detail}</span><code>{example.source}</code>
                  <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />
                </button>)}
              </Fragment>)}
              <h3>Account</h3>
              <div className="style-guide__row"><strong>Account progress</strong><div className="style-guide__fill"><AccountProgress totalXp={475} /></div></div>
              <p className="style-guide__source">The filter dialog is under Controls. Card inspection is under Cards. Selection variants share the same prompt shell.</p>
            </GuideSection>

            <GuideSection title={legacyCards ? 'Legacy Cards' : 'Current Cards'} active={activeSection === 'Cards'}>
              <button type="button" className="deck-secondary style-guide__card-switch" onClick={() => setLegacyCards(!legacyCards)}>Show {legacyCards ? 'Current Cards' : 'Legacy Cards'}</button>
              <input ref={artworkInput} type="file" accept="image/*" hidden onChange={updateArtwork} />
              <div className="style-guide__cards">{cardExamples.map(card => <div key={card.id}>
                <button type="button" aria-label={`Inspect ${card.name}`} onClick={() => setInspected(card)}>
                  <CardDetail card={card} className="w-full aspect-[2/3]" legacyLayout={legacyCards} artworkUrl={artwork[card.id]} />
                  <span>{cardFrameClass(card) === 'card-token' ? 'Token/Bomb' : cardFrameClass(card).replace('card-', '')}</span>
                </button>
                <button type="button" className="deck-secondary style-guide__artwork-button"
                  aria-label={`Add a temp card artwork: ${card.name}`} onClick={() => chooseArtwork(card.id)}>Add a temp card artwork</button>
              </div>)}</div>
              {!legacyCards && <p className="style-guide__source">cards/CardDetail.tsx · cards/CardPreview.tsx · styles/CardRendering.css. Use Card color test in Settings to experiment with frame colors.</p>}
            </GuideSection>

            <GuideSection title="Game UI" active={activeSection === 'Game UI'} description="Player identity, life points, tribute progress, context actions, and the app’s icon vocabulary.">
              <div className="style-guide__hud"><HealthHud player={sampleGame.players[0]} flash={null} position="active" /><HealthHud player={sampleGame.players[1]} flash={null} position="opponent" /></div>
              <div className="style-guide__row"><strong>Tribute progress · 3 / 5</strong><LevelDiamonds required={5} selected={3} /></div>
              <div className="style-guide__context"><ContextMenu title="Card actions"><ContextMenuButton label="Activate" tone="gold" onClick={() => setFeedback('Context action selected.')} /><ContextMenuButton label="Set" onClick={() => setFeedback('Set example selected.')} /><ContextMenuButton label="Unavailable" disabled onClick={() => { }} /></ContextMenu></div>
              <div className="style-guide__icons">
                <span><ActionCardIcon />Action</span><span><LandCardIcon />Land</span><span><AttributeIcon attribute={Attribute.NORMAL} />Normal</span><span><AttributeIcon attribute={Attribute.DARK} />Dark</span><span><AttributeIcon attribute={Attribute.LIGHT} />Light</span><span><AttributeIcon attribute={Attribute.EARTH} />Earth</span><span><AttributeIcon attribute={Attribute.AIR} />Air</span><span><AttributeIcon attribute={Attribute.WATER} />Water</span><span><AttributeIcon attribute={Attribute.FIRE} />Fire</span><span><AttributeIcon attribute={Attribute.ELECTRIC} />Electric</span><span><ProfileAvatar image={null} />Profile</span>
                {['gear', 'magnifying-glass', 'layer-group', 'plus', 'trash', 'xmark', 'arrow-left', 'power-off'].map(icon => <span key={icon}><i className={`fa-solid fa-${icon}`} aria-hidden="true" />{icon}</span>)}
              </div>
              <p className="style-guide__source">game/HealthHud.tsx · game/LevelDiamonds.tsx · game/ContextMenu.tsx · styles/DuelBoard.css · game/GameView.css · icons/ · Font Awesome Solid</p>
            </GuideSection>
            {activeSection === 'Summon Animations' && <SummonAnimationExamples />}
            <GuideSection title="Card Pick-ups" active={activeSection === 'Card Pick-ups'} description="Choose a rarity, then click the card to reveal it. Press Escape to try again.">
              {([['Duel Rewards', ''], ['Card Pick-ups', 'find-']] as const).map(([title, prefix]) => <div key={title} className="style-guide__row"><strong>{title}</strong>{CARD_RARITIES.map(rarity =>
                <button key={rarity} type="button" className="deck-secondary" style={{ borderColor: rarityColor(rarity) }}
                  onClick={() => setPreview(`${prefix}${rarity}`)}>{rarity}</button>)}</div>)}
            </GuideSection>
          </div>
        </div>
      </div>
    </main>
    {inspected && <CardPreview card={inspected} onClose={() => setInspected(null)} legacyLayout={legacyCards} artworkUrl={artwork[inspected.id]} />}
    {preview && <div ref={previewHost} className="style-guide__preview duel-screen font-mono" onKeyDown={handlePreviewKeyDown}>
      {preview === 'expedition-event' && <div className="expedition"><div className="expedition__playbox">
        <Encounter run={{ ...sampleRun, eventResult }} eventTitle={null} outcome={node => node?.focus()} leavingEvent={false}
          leaveEvent={close} recover={close} editDeck={close}
          chooseEvent={choice => setEventResult({ choice, restored: Math.min(choice.healing, MAX_LP - sampleRun.lp) })} />
      </div></div>}
      {preview === 'expedition-exfil' && <div className="expedition"><div className="expedition__playbox">
        <Exfil run={sampleRun} owned={{ [sampleRun.found[0]]: 1 }} viewing={false} exfilTitle={null}
          openDeck={() => setPreview('deck')} extract={close} travel={close}
          revealedOnFloor={depth => failedExpeditionExample.floors[depth - 1]}
          cardButton={(id, key) => <ExpeditionCard id={id} copyKey={key} onInspect={setInspected} />} />
      </div></div>}
      {preview === 'expedition-failed' && <ExpeditionFailed failure={failedExpeditionExample}
        securedCards={securedExpeditionCards} saved onContinue={close} />}
      {rewardRarity && <WinnerModal gameState={sampleResult(preview)} onQuit={close}
        initialRewards={{ glint: 83, cards: [{ ...cards[0], rarity: rewardRarity }], newIds: [cards[0].id] }} />}
      {foundCard && <div className="expedition"><div className="expedition__playbox">
        <div className="expedition__viewport" />
        <CardFind reward={{ glint: 0, cards: [foundCard.id] }} isNew={() => true} onContinue={close} />
      </div></div>}
      {preview === 'coin' && <OpeningCoin gameState={{ ...sampleGame, openingCoin: coinPreview }} opponentMode="self"
        profiles={[{ image: gameIcon, level: 0 }, { image: gameIcon, level: 0 }]}
        onChoose={order => finish(`Coin flip preview completed. Chose to go ${order}.`)} />}
      {preview.startsWith('draft-') && <DraftMatchResult score={preview === 'draft-defeat' ? [0, 2] : preview === 'draft-draw' ? [2, 2] : [2, 1]} games={preview === 'draft-defeat' ? 2 : 3} username="Sample player" profileImage={null} onContinue={close} />}
      {preview.startsWith('report') && <WinnerModal gameState={sampleResult(preview)} isDefeat={preview.includes('defeat')} onQuit={() => finish('Result preview completed. Account XP was not changed.')}>
        <DuelReport report={getDuelReport(sampleResult(preview), 0)} beforeXp={280} />
      </WinnerModal>}
      {preview === 'quit' && <QuitDuelDialog onCancel={close} onConfirm={() => finish('Quit confirmation preview completed.')} />}
      {preview === 'prompt' && <DuelPrompt ariaLabel="Style guide effect prompt" title={<>Activate this card’s <strong>effect</strong>?</>} peeking={peeking} setPeeking={setPeeking} onBackdropClick={close} actions={[{ label: 'Cancel', onClick: close }, { label: 'Activate effect', variant: 'primary', onClick: () => finish('Effect prompt preview completed.') }]} />}
      {(preview === 'selection' || preview === 'multi') && <CardSelectionModal title={preview === 'multi' ? 'Select two cards' : 'Select a card'} cards={cards} selectedIndex={selected} onSelect={index => { if (preview === 'multi' && index !== null) setMulti(current => current.includes(index) ? current.filter(value => value !== index) : current.length < 2 ? [...current, index] : current); else setSelected(index); }} selectedIndices={preview === 'multi' ? multi : undefined} requiredCount={preview === 'multi' ? 2 : undefined} onConfirmMulti={preview === 'multi' ? () => finish('Multiple card selection preview completed.') : undefined} onCancel={close} onConfirm={() => finish('Card selection preview completed.')} emptyLabel="No cards available." confirmLabel="Confirm selection" />}
      {preview === 'deck' && <DeckViewModal isOpen onClose={close} deck={cards} playerName="Sample player" deckName="Style guide sample deck" />}
      {preview === 'pile' && <PileViewModal viewingDiscardIdx={0} viewingVoidIdx={null} gameState={sampleGame} setViewingDiscardIdx={close} setViewingVoidIdx={close} onSelectCard={card => { close(); setInspected(card); }} />}
    </div>}
  </>;
}
