import React, { useEffect, useState } from 'react';
import { setCloseReason } from './desktop/lifecycle';
import Home from './components/hub/Home';
import Multiplayer from './components/multiplayer/Multiplayer';
import GameView from './components/game/GameView';
import CardDatabase from './components/catalog/CardDatabase';
import RulesView from './components/rules/RulesView';
import DeckCreator from './components/decks/DeckCreator';
import PlaytestSetup, { TRAINING_OPPONENT_NAME } from './components/decks/PlaytestSetup';
import Settings from './components/settings/Settings';
import Account from './components/account/Account';
import Shop from './components/shop/Shop';
import Singleplayer from './components/singleplayer/Singleplayer';
import { OpponentMode, PlaytestDebugSettings } from './types';
import { SavedDeck } from './decks';
import { useUiSounds } from './hooks/useUiSounds';
import { hasCardPoolChanges } from './desktop/storage';

type View = 'SINGLEPLAYER' | 'MULTIPLAYER' | 'HOME' | 'PLAYTEST_SETUP' | 'GAME' | 'CARDS' | 'RULES' | 'DECKS' | 'SETTINGS' | 'ACCOUNT' | 'SHOP';

const GAME_WIDTH = 2048;
const GAME_HEIGHT = 1152;

function viewportScale() {
  return Math.min(window.innerWidth / GAME_WIDTH, window.innerHeight / GAME_HEIGHT);
}

const App: React.FC = () => {
  useUiSounds();
  const [opponentMode, setOpponentMode] = useState<OpponentMode>('ai');
  const [playtestDebug, setPlaytestDebug] = useState<PlaytestDebugSettings>({});
  const [currentView, setCurrentView] = useState<View>('HOME');
  const [playtestDecks, setPlaytestDecks] = useState<[SavedDeck | null, SavedDeck | null]>([null, null]);
  const [scale, setScale] = useState(viewportScale);
  const [showCardPoolWarning, setShowCardPoolWarning] = useState(hasCardPoolChanges);
  useEffect(() => {
    const resize = () => setScale(viewportScale());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => {
    setCloseReason('match', currentView === 'GAME' ? 'The current match will be lost.' : null);
    return () => setCloseReason('match', null);
  }, [currentView]);

  return (
    <div className="game-viewport">
      <div className="game-surface overflow-hidden bg-ui-background text-ui-text flex flex-col"
        style={{ '--game-viewport-scale': scale } as React.CSSProperties}>
      {currentView === 'HOME' && <Home
        onSingleplayer={() => setCurrentView('SINGLEPLAYER')}
        onTraining={() => setCurrentView('PLAYTEST_SETUP')}
        onDeckEditor={() => setCurrentView('DECKS')}
        onCardDatabase={() => setCurrentView('CARDS')}
        onRules={() => setCurrentView('RULES')}
        onSettings={() => setCurrentView('SETTINGS')}
        onAccount={() => setCurrentView('ACCOUNT')}
        onShop={() => setCurrentView('SHOP')}
        onMultiplayer={() => setCurrentView('MULTIPLAYER')}
      />}
      {currentView === 'MULTIPLAYER' && <Multiplayer onBack={() => setCurrentView('HOME')} />}
      {currentView === 'SINGLEPLAYER' && <Singleplayer onBack={() => setCurrentView('HOME')} />}
      {currentView === 'SHOP' && <Shop onBack={() => setCurrentView('HOME')} />}

      {currentView === 'PLAYTEST_SETUP' && (
        <PlaytestSetup
          onBack={() => setCurrentView('HOME')}
          onStart={(decks, mode = 'ai', debug = {}) => { setOpponentMode(mode); setPlaytestDebug(debug); setPlaytestDecks(decks); setCurrentView('GAME'); }}
        />
      )}

      {currentView === 'GAME' && (
        <GameView introTitle="Training Duel" opponentName={TRAINING_OPPONENT_NAME} onQuit={() => setCurrentView('HOME')} initialDecks={playtestDecks} opponentMode={opponentMode} debugSettings={playtestDebug} />
      )}

      {currentView === 'CARDS' && (
        <CardDatabase onBack={() => setCurrentView('HOME')} />
      )}

      {currentView === 'DECKS' && <DeckCreator onBack={() => setCurrentView('HOME')} />}
      {currentView === 'SETTINGS' && <Settings allowUninstall onBack={() => setCurrentView('HOME')} />}
      {currentView === 'ACCOUNT' && <Account onBack={() => setCurrentView('HOME')} />}
      {currentView === 'RULES' && (
        <RulesView onBack={() => setCurrentView('HOME')} />
      )}
      {showCardPoolWarning && <div className="deck-prompt-backdrop">
        <section className="deck-prompt" role="alertdialog" aria-modal="true" aria-labelledby="card-pool-title" aria-describedby="card-pool-message"
          onKeyDown={event => {
            if (event.key === 'Escape') setShowCardPoolWarning(false);
            if (event.key === 'Tab') event.preventDefault();
          }}>
          <h2 id="card-pool-title">Some cards have changed</h2>
          <p id="card-pool-message">Some cards in your saved decks have been changed or removed from the system. Renamed cards have been updated; unavailable cards have been left out. Please review your decks in the Deck Creator before playing.</p>
          <div className="deck-prompt-actions"><button autoFocus className="deck-primary" onClick={() => setShowCardPoolWarning(false)}>OK</button></div>
        </section>
      </div>}
      </div>
    </div>
  );
};

export default App;
