import React, { useEffect, useState } from 'react';
import { deckSize, isDeckPlayable, SavedDeck } from '../../decks';
import { getAccount, getSavedDecks, getSettings } from '../../desktop/storage';
import { accountProgress } from '../../game/duelReport';
import { createDraftStarter } from '../../game/draftDuel';
import { OpponentMode, PlaytestDebugSettings } from '../../types';
import ProfileAvatar from '../common/ProfileAvatar';
import { BUILT_IN_STARTER_NAME, BuiltInStarterChoice, DuelDeckChoice, DuelSetupPanel, DuelSetupScreen } from './DuelSetupPanel';
import '../settings/Settings.css';

interface PlaytestSetupProps {
  onBack: () => void;
  onStart: (decks: [SavedDeck | null, SavedDeck | null], mode?: OpponentMode, debug?: PlaytestDebugSettings) => void;
}

const RANDOM_DECK = '';
const BUILT_IN_STARTER = Symbol();
type DeckSelection = string | typeof BUILT_IN_STARTER;
const debugOptions = [
  ['alwaysGoFirst', 'Always go first'],
  ['chooseStartingHand', 'Choose starting hand'],
  ['xray', 'Xray'],
  ['aiResponsesOnly', 'Disable AI plays'],
] as const;

// CC0 icon: https://www.svgrepo.com/svg/324471/robot-artificial-intelligence-android
function TrainingRobotIcon() {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M9 15a1 1 0 0 1-1-1v-2a1 1 0 0 1 2 0v2a1 1 0 0 1-1 1Z" />
    <path d="M15 15a1 1 0 0 1-1-1v-2a1 1 0 0 1 2 0v2a1 1 0 0 1-1 1Z" />
    <path d="M6 8a1 1 0 0 1-.71-.29l-3-3a1 1 0 0 1 1.42-1.42l3 3A1 1 0 0 1 6 8Z" />
    <path d="M18 8a1 1 0 0 1-.71-.29 1 1 0 0 1 0-1.42l3-3a1 1 0 1 1 1.42 1.42l-3 3A1 1 0 0 1 18 8Z" />
    <path d="M21 20H3a1 1 0 0 1-1-1v-4.5a10 10 0 0 1 20 0V19a1 1 0 0 1-1 1ZM4 18h16v-3.5a8 8 0 0 0-16 0Z" />
  </svg>;
}

export default function PlaytestSetup({ onBack, onStart }: PlaytestSetupProps) {
  const [library, setLibrary] = useState<SavedDeck[]>([]);
  const [selectedIds, setSelectedIds] = useState<[DeckSelection, DeckSelection]>([RANDOM_DECK, RANDOM_DECK]);
  const [loadError, setLoadError] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [debug, setDebug] = useState<PlaytestDebugSettings>({});

  useEffect(() => {
    // Saving appends the edited deck to the library; show the newest save first.
    try { setLibrary([...getSavedDecks()].reverse()); }
    catch { setLoadError(true); }
  }, []);

  const choose = (playerIndex: number, id: DeckSelection) => {
    setSelectedIds(([player, opponent]) => playerIndex === 0 ? [id, opponent] : [player, id]);
  };
  const start = () => {
    const resolveDeck = (id: DeckSelection) => id === BUILT_IN_STARTER
      ? { ...createDraftStarter(), name: BUILT_IN_STARTER_NAME }
      : id === RANDOM_DECK ? null : library.find(deck => deck.id === id) ?? null;
    onStart([resolveDeck(selectedIds[0]), resolveDeck(selectedIds[1])], 'ai', debug);
  };

  const { username, profileImage } = getSettings();
  const { level } = accountProgress(getAccount().totalXp);
  return <DuelSetupScreen section="TRAINING" title="SINGLEPLAYER" accent="TRAINING" backLabel="BACK TO HOME" onBack={onBack}
    alert={loadError ? "Your saved deck library could not be read. Random test decks and the built-in starter deck are still available." : undefined}
    panels={<>

        {[0, 1].map(playerIndex => <React.Fragment key={playerIndex}><DuelSetupPanel player={playerIndex === 0}
          icon={playerIndex === 0 ? <ProfileAvatar image={profileImage} /> : <TrainingRobotIcon />}
          label={playerIndex === 1 ? 'Training opponent' : undefined} level={playerIndex === 0 ? level : undefined}
          title={playerIndex === 0 ? username : 'AI'}>
          <DuelDeckChoice name="RANDOM TEST DECK" detail="A shuffled 40-card deck from the card pool" icon="fa-shuffle"
            selected={selectedIds[playerIndex] === RANDOM_DECK} onClick={() => choose(playerIndex, RANDOM_DECK)} />
          {library.map(deck => {
            const playable = isDeckPlayable(deck);
            return <React.Fragment key={deck.id}><DuelDeckChoice name={deck.name} detail={`${deckSize(deck)} cards${playable ? '' : ' · Invalid'}`}
              selected={selectedIds[playerIndex] === deck.id} invalid={!playable} onClick={() => choose(playerIndex, deck.id)} /></React.Fragment>;
          })}
          {!library.length && <p className="training-empty">No decks saved.</p>}
          <BuiltInStarterChoice selected={selectedIds[playerIndex] === BUILT_IN_STARTER} onClick={() => choose(playerIndex, BUILT_IN_STARTER)} />
        </DuelSetupPanel></React.Fragment>)}
    </>}>

      <section className="training-debug">
        <button type="button" data-sound="toggle" aria-label="Debug settings" aria-expanded={debugOpen} aria-controls="playtest-debug-settings" className="training-debug__toggle" onClick={() => setDebugOpen(open => !open)}>
          <i className="fa-solid fa-sliders" aria-hidden="true" /><span><strong>PRACTICE MODIFIERS</strong></span><i className={`fa-solid ${debugOpen ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
        </button>
        {debugOpen && <div id="playtest-debug-settings" className="training-debug__options">
          {debugOptions.map(([key, label]) => <label key={key} className="training-debug__option">
            <strong>{label}</strong>
            <input className="settings-toggle" type="checkbox" role="switch" data-sound="toggle" checked={!!debug[key]} onChange={event => setDebug(current => ({ ...current, [key]: event.target.checked }))} />
          </label>)}
        </div>}
      </section>

      <footer className="training-footer"><span></span><button type="button" data-sound="select" aria-label="Begin playtest" onClick={start}>START DUEL <i className="fa-solid fa-arrow-right" aria-hidden="true" /></button></footer>
  </DuelSetupScreen>;
}
