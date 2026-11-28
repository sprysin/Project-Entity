import React, { useState } from 'react';
import type { CardDefinition } from '../../cards/CardRegistry';
import { sortedCards } from '../../decks';
import { getAccount, getSettings } from '../../desktop/storage';
import { accountProgress } from '../../game/duelReport';
import { CardType } from '../../types';
import { CardDetail } from '../cards/CardDetail';
import ProfileAvatar from '../common/ProfileAvatar';
import './Home.css';

export type HomePreview = 'towers';

interface HomeProps {
  onTraining: () => void;
  onSingleplayer: () => void;
  onDeckEditor: () => void;
  onCardDatabase: () => void;
  onRules: () => void;
  onSettings: () => void;
  onAccount: () => void;
  onShop: () => void;
  onMultiplayer: () => void;
}

const navigation = [
  { number: '01', label: 'MULTIPLAYER', detail: 'Multiplayer battle & trade', icon: 'fa-globe', kind: 'multiplayer', featured: true },
  { number: '02', label: 'SINGLEPLAYER', detail: 'Solo gamemode selection', icon: 'fa-chess-rook', kind: 'singleplayer', featured: true },
  { number: '03', label: 'TRAINING', detail: 'Practice against the AI', icon: 'fa-crosshairs', kind: 'training', featured: true },
  { number: '04', label: 'DECK EDITOR', detail: 'View your custom decks', icon: 'fa-layer-group', kind: 'deck' },
  { number: '05', label: 'SHOP', detail: 'Discover packs', icon: 'fa-bag-shopping', kind: 'shop' },
  { number: '06', label: 'CARD DATABASE', detail: 'View all cards in game', icon: 'fa-table-cells-large', kind: 'cards' },
  { number: '07', label: 'RULES', detail: 'Learn how to play', icon: 'fa-book-open', kind: 'rules' },
  { number: '08', label: 'SETTINGS', detail: 'Tweak audio & visuals', icon: 'fa-gear', kind: 'settings' },
] as const;

// Home remounts when returning from another screen. Keep its draw for the whole launch.
const homeCards = [
  { type: CardType.PAWN, placement: 'one', frame: 'card-pawn' },
  { type: CardType.CONDITION, placement: 'two', frame: 'card-condition' },
  { type: CardType.ACTION, placement: 'three', frame: 'card-action' },
].map(slot => {
  const cards = sortedCards().filter(card => card.type === slot.type);
  return { ...slot, card: cards[Math.floor(Math.random() * cards.length)] };
});

const HomeCard: React.FC<{ card: CardDefinition; placement: string; frame: string }> = ({ card, placement, frame }) => {
  const [revealed, setRevealed] = useState(false);

  return <div className={`home-card home-card--${placement} ${frame}`}>
    <div className="card-reveal home-flip" data-revealed={revealed} aria-hidden="true">
      <div className="card-reveal-face card-back rounded" />
      <div className="card-reveal-face card-reveal-front">
        <CardDetail card={card} className="h-full w-full" />
      </div>
    </div>
    <button type="button" className="home-flip__control" data-sound="select-small"
      aria-label={`Flip ${card.type.toLowerCase()} card`} aria-pressed={revealed}
      onClick={() => setRevealed(value => !value)} />
    <span className="sr-only" role="status">{revealed && card.name}</span>
  </div>;
};

export default function Home({ onSingleplayer, onTraining, onDeckEditor, onCardDatabase, onRules, onSettings, onAccount, onShop, onMultiplayer }: HomeProps) {
  const progress = accountProgress(getAccount().totalXp);
  const { profileImage, username } = getSettings();
  const [profileRevealed, setProfileRevealed] = useState(false);
  const actions = {
    multiplayer: onMultiplayer,
    training: onTraining,
    deck: onDeckEditor,
    cards: onCardDatabase,
    singleplayer: onSingleplayer,
    shop: onShop,
    rules: onRules,
    settings: onSettings,
  };

  return <main className="home-screen">
    <header className="home-topbar">
      <div className="home-mark"><span className="home-mark__symbol" aria-hidden="true"><span /></span><span>PROJECT ENTITY <small>SIMULATION CARD GAME</small></span></div>
      <div className="home-topbar__right">
        <span className="home-build">Alpha 4.0.0</span>
        <button type="button" data-sound="select" className="home-account" onClick={onAccount}>
          <span className="home-account__avatar"><ProfileAvatar image={profileImage} /></span>
          <span><small>LEVEL {progress.level.toLocaleString()}</small><strong>{username}</strong></span>
          <i className="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div className="home-main">
      <div className="home-left">
        <div className="home-heading">
          <h1>PROJECT <em>ENTITY</em></h1>
        </div>
        <nav aria-label="Main menu" className="home-navigation">
          {navigation.map(item => <button
            key={item.kind}
            type="button"
            data-sound="select"
            onClick={actions[item.kind]}
            className={`home-nav-button${'featured' in item ? ' home-nav-button--featured' : ''}${item.kind === 'multiplayer' ? ' home-nav-button--primary' : ''}`}
          >
            <span className="home-nav-button__number">{item.number}</span>
            <span className="home-nav-button__icon"><i className={`fa-solid ${item.icon}`} aria-hidden="true" /></span>
            <span className="home-nav-button__text"><strong>{item.label}</strong><small>{item.detail}</small></span>
            <span className="home-nav-button__arrow"><i className="fa-solid fa-arrow-up-right" aria-hidden="true" /></span>
          </button>)}
        </nav>
      </div>
    </div>
    <div className="home-ambient">
      <div aria-hidden="true">
        <div className="home-grid-image" />
        <div className="home-scanline" />
        <div className="home-orbit home-orbit--outer" />
        <div className="home-orbit home-orbit--inner" />
      </div>
      <div className="home-core">
        <div className="card-reveal home-flip" data-revealed={profileRevealed} aria-hidden="true">
          <div className="card-reveal-face home-core__face">
            <div className="home-core__diamond"><span className="home-core__logo" /></div>
          </div>
          <div className="card-reveal-face card-reveal-front home-core__face">
            <div className="home-core__diamond">
              <span className="home-core__avatar"><ProfileAvatar image={profileImage} /></span>
            </div>
          </div>
        </div>
        <button type="button" className="home-flip__control" data-sound="select-small"
          aria-label="Show profile avatar" aria-pressed={profileRevealed}
          onClick={() => setProfileRevealed(value => !value)} />
      </div>
      {homeCards.map(({ type, card, placement, frame }) =>
        card && <HomeCard key={type} card={card} placement={placement} frame={frame} />
      )}
    </div>
    <footer className="home-footer"><span>◈ &nbsp; </span><span> &nbsp; ◈</span></footer>
  </main>;
}

const previewDetails: Record<HomePreview, { label: string; icon: string }> = {
  towers: { label: 'TOWERS', icon: 'fa-chess-rook' },
};

export function WorkInProgress({ feature, onBack }: { feature: HomePreview; onBack: () => void }) {
  const { label, icon } = previewDetails[feature];
  return <main className="work-screen">
    <div className="work-screen__panel">
      <span className="work-screen__icon"><i className={`fa-solid ${icon}`} aria-hidden="true" /></span>
      <span className="work-screen__eyebrow">PROJECT ENTITY / {label}</span>
      <h1>WORK IN PROGRESS</h1>
      <button type="button" data-sound="cancellation" onClick={onBack}><i className="fa-solid fa-arrow-left" aria-hidden="true" /> &nbsp; BACK TO HOME</button>
    </div>
  </main>;
}
