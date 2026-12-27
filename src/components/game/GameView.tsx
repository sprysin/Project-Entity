import { isLand, activeLand } from '../../game/field';
import { canTribute, canTributeForSummon, canTargetWithEffect } from '../../game/cardHelpers';
import React from 'react';
import { activationPopupModes, isAttackStrike } from '../../game/responseTiming';
import { battleReveal } from '../../game/combat';
import { createPortal } from 'react-dom';
import { CardType, Phase, Position, OpponentMode, PlaytestDebugSettings, GameState, CardTarget } from '../../types';
import { useGameLogic } from '../../hooks/useGameLogic';
import { checkActivationConditions, hasOnActivateEffect } from '../../game/cardHelpers';
import { CardDetail } from '../cards/CardDetail';
import { CardTravels } from './CardTravels';
import { LandCardIcon } from '../icons/LandCardIcon';
import { Pile, DeckPile, PileCounter } from './Pile';
import { Zone } from './Zone';
import { AttachmentOverlay } from './AttachmentOverlay';
import { AttackOverlay } from './AttackOverlay';
import { PileViewModal, DeckViewModal } from './CollectionModals';
import { ContextMenu, ContextMenuButton } from './ContextMenu';
import { GameOverlays } from './GameOverlays';
import { GameSidebar } from './GameSidebar';
import { CardReveal } from './CardReveal';
import { HealthHud } from './HealthHud';
import { SavedDeck } from '../../decks';
import { fieldActivations, handActivations } from '../../game/chains';
import { canAttackDirectly, canTargetForAttack } from '../../game/cardHelpers';
import { canAttack, canChangePosition as canChangePawnPosition, canMergeSummon } from '../../game/engine';
import { decisionPlayer } from '../../game/decisions';
import { readyEvolution } from '../../game/evolutionSummons';
import { QuitDuelDialog, WinnerModal, type DuelRewards } from './MatchModals';
import { CompletedDuel } from './DuelReport';
import { getAccount, getSettings } from '../../desktop/storage';
import { accountProgress } from '../../game/duelReport';
import Settings from '../settings/Settings';
import { OpeningCoin } from './OpeningCoin';
import { CardSelectionModal } from './SelectionModals';
import { XrayOverlay } from './XrayOverlay';
import { displayPawnStats } from '../../game/cardHelpers';
import { SummonReverb, SummonReveal, VassalRitual } from './SummonEffects';
import { ShatterOverlay } from './ShatterOverlay';
import type { RemoteDuel } from '../../multiplayer/protocol';
import { OnlineEffectPrompt } from '../multiplayer/OnlineEffectPrompt';
import DuelIntro from './DuelIntro';
import './GameView.css';

interface GameViewProps {
  onQuit: () => void;
  onComplete?: (gameState: GameState, rewards?: DuelRewards) => void;
  getRewards?: (gameState: GameState) => DuelRewards | null;
  quitMessage?: string;
  opponentMode?: OpponentMode;
  initialDecks?: [SavedDeck | null, SavedDeck | null];
  aiDeckMinimumSize?: number;
  debugSettings?: PlaytestDebugSettings;
  remote?: RemoteDuel;
  createInitialState?: () => GameState;
  /** Player one's LP when it carries over from an earlier duel. */
  startingLp?: [number, number];
  opponentName?: string;
  opponentLevel?: number;
  /** Dev builds only: pressing X deducts 800 LP from the AI opponent. */
  devOpponentDamage?: boolean;
}

type DuelEntryProps = GameViewProps & {
  introTitle?: string;
  onlineIntro?: { play: boolean; onStart: () => void };
};

const GameView: React.FC<DuelEntryProps> = ({ introTitle, onlineIntro, ...props }) => {
  const [introOpen, setIntroOpen] = React.useState(() => !!introTitle && (!props.remote || !!onlineIntro?.play));
  const finishIntro = React.useCallback(() => setIntroOpen(false), []);
  const onIntroStart = onlineIntro?.onStart;

  React.useEffect(() => {
    if (introOpen) onIntroStart?.();
  }, [introOpen, onIntroStart]);

  if (introOpen && introTitle) {
    const { remote, opponentMode, opponentName, opponentLevel } = props;
    const ai = opponentMode === 'ai';
    const opponent = remote
      ? { name: remote.view.game.players[1 - remote.seat].name, image: remote.opponentImage, level: remote.opponentLevel }
      : { name: opponentName ?? (ai ? 'AI' : 'Player 2'), level: opponentLevel, ai };
    return <DuelIntro title={introTitle} opponent={opponent} onComplete={finishIntro} />;
  }

  return <DuelGameplay {...props} />;
};

/**
 * GameView Component
 * The core battle interface. Manages game state, turn logic, animations, and user interactions.
 */
const DuelGameplay: React.FC<GameViewProps> = ({
  onQuit, onComplete, getRewards, quitMessage, initialDecks, aiDeckMinimumSize, opponentMode = 'self' as OpponentMode,
  debugSettings = {}, remote: incomingRemote, createInitialState, startingLp, opponentName, opponentLevel, devOpponentDamage,
}) => {
  const { gameState, state, actions, remote } = useGameLogic(initialDecks, opponentMode, debugSettings, incomingRemote, createInitialState, startingLp, opponentName, aiDeckMinimumSize);
  const [startingHandIndices, setStartingHandIndices] = React.useState<number[]>([]);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  React.useEffect(() => {
    if (!import.meta.env.DEV || !devOpponentDamage || settingsOpen || !gameState || gameState.winner) return;
    const damage = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.key.toLowerCase() !== 'x' || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]'))) return;
      actions.damageDebugOpponent();
    };
    window.addEventListener('keydown', damage);
    return () => window.removeEventListener('keydown', damage);
  }, [devOpponentDamage, settingsOpen, gameState, actions.damageDebugOpponent]);
  const entry = React.useRef<HTMLDivElement>(null);
  const choosingHand = !!state.startingHandCards;
  const ready = !!gameState;
  React.useEffect(() => { entry.current?.focus(); }, [choosingHand, ready]);

  if (state.startingHandCards) return <div ref={entry} tabIndex={-1} aria-label="Choose starting hand" className="flex flex-1 min-h-0 outline-none"><CardSelectionModal
    title={`Choose starting hand (${startingHandIndices.length}/5)`}
    prompt="Select five card copies from your deck. The remaining deck stays shuffled."
    cards={state.startingHandCards} selectedIndex={null} selectedIndices={startingHandIndices} requiredCount={5}
    onSelect={index => {
      if (index !== null) setStartingHandIndices(current => current.includes(index)
        ? current.filter(value => value !== index) : current.length < 5 ? [...current, index] : current);
    }}
    onCancel={onQuit} onConfirmMulti={actions.chooseStartingHand}
    emptyLabel="No cards in deck" confirmLabel="Begin duel" theme="yellow" /></div>;

  if (!gameState) return <div className="flex-1 flex items-center justify-center font-orbitron text-ui-gold uppercase text-3xl">System Initialization...</div>;

  return <>
    <div ref={entry} tabIndex={-1} aria-label="Duel board" className={settingsOpen ? 'hidden' : 'flex flex-1 min-h-0 outline-none'}>
      <DuelBoard gameState={gameState} state={state} actions={actions} onQuit={onQuit} onComplete={onComplete} getRewards={getRewards} quitMessage={quitMessage}
        onSettings={createInitialState ? undefined : () => setSettingsOpen(true)} initialDecks={initialDecks}
        opponentMode={opponentMode} opponentLevel={opponentLevel} debugSettings={debugSettings} remote={remote} createInitialState={createInitialState} />
    </div>
    {settingsOpen && <Settings backLabel="Back to duel" onBack={() => {
      setSettingsOpen(false);
      requestAnimationFrame(() => document.getElementById('duel-settings')?.focus());
    }} />}
  </>;
};

type DuelBoardProps = GameViewProps & Pick<ReturnType<typeof useGameLogic>, 'state' | 'actions'> & { gameState: GameState; onSettings?: () => void };

const DuelBoard: React.FC<DuelBoardProps> = ({
  gameState, state, actions, onQuit, onComplete, getRewards, quitMessage, onSettings, initialDecks,
  opponentMode, opponentLevel, debugSettings, remote, createInitialState,
}) => {
  const summonEffects = state.summonEffects;
  const ritualFor = (instanceId?: string) => summonEffects.find(event => event.kind === 'vassal' && event.card.instanceId === instanceId);
  const evolutionFor = (instanceId?: string) => state.evolutions.find(event => event.cardId === instanceId);
  const [isQuitConfirmationOpen, setIsQuitConfirmationOpen] = React.useState(false);
  const [viewingLand, setViewingLand] = React.useState(false);
  const [reserveMenuOpen, setReserveMenuOpen] = React.useState(false);
  const [resultReady, setResultReady] = React.useState(false);
  const hasRewardStage = !!getRewards;
  React.useEffect(() => {
    if (!hasRewardStage || !gameState.winner) return;
    // Let the last LP change play on the board before bringing in the result.
    const timer = window.setTimeout(() => setResultReady(true), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700);
    return () => window.clearTimeout(timer);
  }, [hasRewardStage, gameState.winner]);
  const arenaRef = React.useRef<HTMLDivElement>(null);
  const arenaBounds = arenaRef.current?.getBoundingClientRect();
  const arenaScale = arenaBounds && arenaRef.current?.offsetWidth
    ? arenaBounds.width / arenaRef.current.offsetWidth : 1;
  const xray = opponentMode === 'ai' && !!debugSettings?.xray;

  const effectCard = state.pendingEffectCard ?? state.triggeredEffect;
  const pendingConditionId = state.pendingTriggerType === 'activate' && state.pendingEffectCard?.type === CardType.CONDITION
    ? state.pendingEffectCard.instanceId : null;
  const displayActionCard = (zone: (typeof gameState.players)[number]['actionZones'][number]) =>
    zone && zone.card.instanceId === pendingConditionId && zone.position === Position.HIDDEN
      ? { ...zone, position: Position.FACE_UP }
      : zone;
  const selectingPlayer = effectCard && isLand(effectCard) ? gameState.activePlayerIndex : effectCard ? gameState.pendingReactions?.find(entry => entry.card.instanceId === effectCard.instanceId)?.playerIndex
    ?? gameState.players.findIndex((p, index) =>
      p.pawnZones.some(z => z?.card.instanceId === effectCard.instanceId)
      || p.actionZones.some(z => z?.card.instanceId === effectCard.instanceId)
      || p.hand.some(card => card.instanceId === effectCard.instanceId)
      || gameState.pendingReactions?.some(entry => entry.card.instanceId === effectCard.instanceId && entry.playerIndex === index)) : undefined;
  const privatePeek = gameState.peekEvents?.[0];
  const handSummonViewer = gameState.pendingHandSummons?.[0] && !gameState.response && !gameState.resolvingChain
    && !state.triggeredEffect && !state.pendingEffectCard ? gameState.pendingHandSummons[0].playerIndex : undefined;
  // Priority can remain on the other player while a chain resolves. Only a live response prompt needs their view.
  const responseViewer = gameState.response && !gameState.response.ready && !gameState.resolvingChain
    && state.showResponsePopup && state.responseOptions.length > 0 ? gameState.response.priority : undefined;
  const viewIndex = remote?.seat ?? (opponentMode === 'ai' ? 0 : gameState.pendingDestructionSubstitute?.playerIndex ?? gameState.pendingVoidReturns?.[0]?.playerIndex ?? gameState.pendingVoidSelections?.[0]?.playerIndex ?? state.peekSelectionReq?.playerIndex ?? privatePeek?.viewerPlayerIndex ?? selectingPlayer ?? handSummonViewer ?? responseViewer ?? gameState.activePlayerIndex);
  const turnIsMine = !gameState.openingCoin && viewIndex === gameState.activePlayerIndex;
  const availableFieldEffects = React.useMemo(() => remote?.view.field ?? fieldActivations(gameState, viewIndex), [gameState, viewIndex, remote?.view.field]);
  const availableHandEffects = React.useMemo(() => remote?.view.hand ?? handActivations(gameState, viewIndex).map(entry => entry.card), [gameState, viewIndex, remote?.view.hand]);
  const revealedDefender = battleReveal(gameState);
  const pawnForDisplay = (zone: typeof gameState.players[number]['pawnZones'][number]) =>
    zone && zone === revealedDefender ? { ...zone, position: Position.DEFENSE } : zone;
  const pawnStats = React.useMemo(() => remote?.view.pawnStats ?? gameState.players.map(player =>
    player.pawnZones.map(zone => zone ? displayPawnStats(gameState, pawnForDisplay(zone)!) : undefined)), [gameState, remote?.view.pawnStats]);
  const activePlayer = gameState.players[viewIndex];
  const oppIdx = (viewIndex + 1) % 2;
  const opponent = gameState.players[oppIdx];
  const flipsInOpponentSlot = (cardId: string | undefined, type: 'pawn' | 'action', index: number) =>
    !!cardId && remote?.view.motionSources[cardId] === `${oppIdx}-${type}-${index}`;
  const onlinePriority = remote?.view.priorityPlayerIndex;
  const priority = onlinePriority === undefined ? state.peekSelectionReq?.playerIndex ?? decisionPlayer(gameState) : onlinePriority;
  const [litPriority, setLitPriority] = React.useState(priority);
  const hidePriority = !!gameState.winner || gameState.openingCoin?.stage === 'flipping';
  React.useEffect(() => {
    if (hidePriority) {
      setLitPriority(null);
      return;
    }
    // Keep the current rim through resolution and ignore brief automatic passes.
    if (priority === null || priority === litPriority) return;
    const timer = setTimeout(() => setLitPriority(priority), 120);
    return () => clearTimeout(timer);
  }, [hidePriority, litPriority, priority]);
  const prioritySide = hidePriority ? undefined : litPriority === viewIndex ? 'bottom' : litPriority === oppIdx ? 'top' : undefined;
  const { fannedOutPiles, profileImage } = getSettings();
  const isLocalSeat = (index: number) => remote ? index === remote.seat : gameState.players[index].id === 'player1';
  const profileImageForSeat = (index: number) => isLocalSeat(index) ? profileImage : remote?.opponentImage ?? null;
  const opponentProfileLevel = remote ? remote.opponentLevel : opponentLevel;
  const coinProfileForSeat = (index: number) => ({
    image: profileImageForSeat(index),
    level: isLocalSeat(index) ? accountProgress(getAccount().totalXp).level : opponentProfileLevel,
  });
  const reveal = gameState.peekEvents?.find(event => event.viewerPlayerIndex === viewIndex);
  const drawnBomb = gameState.drawnBombs?.[0];
  const pendingDeckPeek = gameState.peekEvents?.find(event => event.kind === 'deck');
  const deckPeek = (playerIndex: number) => {
    if (!pendingDeckPeek || pendingDeckPeek.ownerPlayerIndex !== playerIndex || drawnBomb || remote?.blocked) return;
    const canView = pendingDeckPeek.viewerPlayerIndex === viewIndex;
    return { id: pendingDeckPeek.id, card: canView ? pendingDeckPeek.card : undefined,
      onComplete: canView || !remote && opponentMode === 'ai' ? () => actions.dismissPeek(pendingDeckPeek.id) : undefined };
  };
  const attack = gameState.deferredAction?.kind === 'attack' ? gameState.deferredAction : undefined;
  const renderPendingReveal = (playerIndex: number) => {
    const drawn = drawnBomb?.playerIndex === playerIndex ? drawnBomb : undefined;
    const detached = !drawnBomb && reveal?.kind !== 'deck' && reveal?.ownerPlayerIndex === playerIndex
      && !gameState.players[playerIndex].hand.some(card => card.instanceId === reveal.card.instanceId) ? reveal : undefined;
    const card = drawn?.card ?? detached?.card;
    return card && <div key={card.instanceId} className={`card-reveal-slot w-28 aspect-[2/3] ${playerIndex === oppIdx ? '-translate-y-[60%]' : 'card-reveal-slot--active translate-y-[30%]'}`}>
      <CardReveal card={card} revealed onDestroy={drawn ? actions.destroyDrawnBomb : undefined}
        onDismiss={() => drawn ? actions.dismissDrawnBomb(card.instanceId) : actions.dismissPeek(detached!.id)} />
    </div>;
  };
  const selectedCard = state.selectedHandIndex !== null ? activePlayer.hand[state.selectedHandIndex] : null;
  const actionsDisabled = !!remote && (remote.blocked || remote.view.waiting || [Phase.LAUNCH, Phase.END].includes(gameState.currentPhase)) || !!state.mergeSummon || state.cardMovementPending || !turnIsMine || !!drawnBomb || !!gameState.attackReplay || !!gameState.pendingDestructionSubstitute || !!readyEvolution(gameState) || !!gameState.response || !!gameState.winner || !!gameState.pendingVoidReturns?.length || !!gameState.pendingVoidSelections?.length || !!gameState.pendingHandSummons?.length || state.pendingEffectCard !== null || state.triggeredEffect !== null || state.isPeekingField || state.discardSelectionReq !== null || state.handSelectionReq !== null || state.peekSelectionReq !== null || state.deckSelectionReq !== null || state.effectTributeReq !== null || !!reveal;
  const reserveSummonReady = !actionsDisabled && !state.targetSelectMode && activePlayer.reserve.some(card => canMergeSummon(gameState, viewIndex, card));
  const mergePlacement = state.mergeSummon?.stage === 'placement' ? state.mergeSummon : null;
  const land = activeLand(gameState) ?? null;
  const landSelected = state.selectedFieldSlot?.type === 'land';
  const landPlayable = !!selectedCard && isLand(selectedCard) && !actionsDisabled && actions.canPlayCard(selectedCard);
  const landActivatable = availableFieldEffects.some(entry => entry.slot.type === 'land');
  const selectedPawnCanSummon = selectedCard?.type === CardType.PAWN && !actionsDisabled && actions.canPlayCard(selectedCard);
  const handSummonCard = gameState.pendingHandSummons?.[0]?.playerIndex === viewIndex
    ? activePlayer.hand.find(card => card.instanceId === state.handSummonCardId) : undefined;

  const isSelectedZone = (type: 'pawn' | 'action', index: number) =>
    state.selectedFieldSlot?.playerIndex === viewIndex &&
    state.selectedFieldSlot.type === type &&
    state.selectedFieldSlot.index === index;

  const inspectDuringMovement = (slot: CardTarget) => {
    if (!state.cardMovementPending) return false;
    actions.setSelectedHandIndex(null);
    actions.setSelectedFieldSlot(slot);
    return true;
  };

  const canPawnAttack = (index: number) => remote ? remote.view.directAttacks.includes(index) || !!remote.view.attackTargets[index]?.length : canAttack(gameState, viewIndex, index);

  const pilePair = (player: typeof activePlayer, playerIndex: number) => (
    <div className={`game-field-side game-field-side--piles ${fannedOutPiles ? '' : 'game-field-side--compact-piles'}`}>
      {(playerIndex === oppIdx ? ['discard', 'void'] : ['void', 'discard']).map(pile => pile === 'void'
        ? <Pile key="void" cards={player.void} label="Void" color="purple" icon="fa-hurricane" fannedOut={fannedOutPiles} domRef={actions.setRef(`void-${playerIndex}`)} isFlashing={state.voidFlash[playerIndex]} onClick={() => actions.setViewingVoidIdx(playerIndex)} />
        : <Pile key="discard" cards={player.discard} label="Discard" color="slate" icon="fa-skull" fannedOut={fannedOutPiles} domRef={actions.setRef(`discard-${playerIndex}`)} isFlashing={state.discardFlash[playerIndex]} onClick={() => actions.setViewingDiscardIdx(playerIndex)} />)}
    </div>
  );

  const changePawnPosition = (index: number) => {
    if (!actionsDisabled) actions.changePosition(index);
    actions.setSelectedFieldSlot(null);
  };

  const onlineChoice = remote?.view.choice;
  const targets = onlineChoice?.fieldTargets;
  const effectPlacements = onlineChoice?.placements;
  const localPlacement = state.pawnPlacementReq;
  const placementPlayer = effectPlacements ? onlineChoice?.placementPlayerIndex ?? viewIndex : localPlacement?.playerIndex;
  const placementPositions = (slot: number, occupied: boolean) => {
    if (effectPlacements) return effectPlacements.filter(placement => placement.slot === slot).map(placement => placement.position);
    if (!localPlacement || (localPlacement.slots ? !localPlacement.slots.includes(slot) : occupied)) return [];
    return localPlacement.position ? [localPlacement.position] : [Position.ATTACK, Position.DEFENSE];
  };
  const effectPlacementMenu = (slot: number, positions: Position[]) => (
    <ContextMenu title="Pawn position">
      {positions.map(position => <ContextMenuButton key={position} label={position} onClick={() => {
        if (effectPlacements && remote) {
          if (remote.blocked) return;
          remote.send({ type: 'choose', indices: [effectPlacements.findIndex(placement => placement.slot === slot && placement.position === position)] });
        } else actions.handlePawnPlacement(slot, position);
        actions.setSelectedFieldSlot(null);
      }} tone={position === Position.ATTACK ? 'gold' : undefined} />)}
    </ContextMenu>
  );
  const [onlineMaterials, setOnlineMaterials] = React.useState<number[]>([]);
  React.useEffect(() => setOnlineMaterials([]), [onlineChoice?.card.instanceId, onlineChoice?.step, !!targets]);
  const onlineTargetIndex = (playerIndex: number, type: 'pawn' | 'action' | 'land', index: number) =>
    targets?.findIndex(target => target.playerIndex === playerIndex && target.type === type && target.index === index) ?? -1;
  const chooseOnlineTarget = (playerIndex: number, type: 'pawn' | 'action' | 'land', index: number) => {
    if (!targets || !onlineChoice || !remote) return false;
    const choiceIndex = onlineTargetIndex(playerIndex, type, index);
    if (!remote.blocked && !state.cardMovementPending && choiceIndex >= 0) {
      if (onlineChoice.confirmLabel === 'Sacrifice') {
        setOnlineMaterials(current => current.includes(choiceIndex) ? current.filter(value => value !== choiceIndex)
          : current.length < onlineChoice.max ? [...current, choiceIndex] : current);
      } else remote.send({ type: 'choose', indices: [choiceIndex] });
    }
    return true;
  };

  const checkIsSelectable = (z: typeof activePlayer.pawnZones[0], zoneType: 'pawn' | 'action', playerIndex: number) => {
    const isOpponent = playerIndex !== viewIndex;
    if (isOpponent && zoneType === 'pawn' && state.targetSelectMode === 'attack') {
      const index = opponent.pawnZones.indexOf(z);
      return !!z && (remote?.view.attackTargets[state.selectedFieldSlot?.index ?? -1]?.includes(index) ?? canTargetForAttack(gameState, viewIndex, z));
    }
    if (state.targetSelectMode === 'effect' && state.pendingEffectCard) {
      if (state.targetSelectType !== 'any' && state.targetSelectType !== zoneType) return false;
      if (state.targetSelectScope === 'active' && isOpponent) return false;
      if (state.targetSelectScope === 'opponent' && !isOpponent) return false;
      if (!z || !canTargetWithEffect(z.card)) return false;
      if (state.targetSelectFilter && !state.targetSelectFilter(z.card)) return false;
      if (state.targetSelectPosition === 'both') return true;
      if (state.targetSelectPosition === 'hidden' && z.position === Position.HIDDEN) return true;
      if (state.targetSelectPosition === 'faceup' && z.position !== Position.HIDDEN) return true;
    }
    return false;
  };

  return (
    <div className="duel-screen flex-1 flex flex-col relative overflow-hidden font-mono select-none transition-colors duration-1000">
      <div className="contents" inert={!!gameState.winner}>
      {/* HUD: Exit Control */}
      {gameState.openingCoin && <OpeningCoin gameState={gameState} opponentMode={opponentMode} remoteSeat={remote?.seat} blocked={remote?.blocked}
        profiles={[coinProfileForSeat(0), coinProfileForSeat(1)]} onChoose={actions.chooseTurnOrder} />}
      <AttachmentOverlay />
      <AttackOverlay
        arenaRef={arenaRef}
        attack={attack}
        defendingPlayerId={gameState.players[1 - gameState.activePlayerIndex].id}
        ready={isAttackStrike(gameState)}
      />
      <div className="game-corner-controls absolute left-4 top-4 z-40">
        <button data-sound="select-small" type="button" onClick={() => setIsQuitConfirmationOpen(true)} className="game-corner-button game-corner-button--primary">
          <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-power-off" /></span>
          <span>QUIT DUEL</span>
        </button>
        <button data-sound="select-small" type="button" onClick={() => actions.setIsDeckViewerOpen(true)} className="game-corner-button game-corner-button--secondary">
          <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-layer-group" /></span>
          <span>DECK LIST</span>
          <i className="fa-solid fa-chevron-right game-corner-button__detail" aria-hidden="true" />
        </button>
        {onSettings && <button id="duel-settings" data-sound="select-small" type="button" onClick={onSettings} className="game-corner-button game-corner-button--secondary">
          <span className="game-corner-button__icon" aria-hidden="true"><i className="fa-solid fa-gear" /></span>
          <span>SETTINGS</span>
          <i className="fa-solid fa-chevron-right game-corner-button__detail" aria-hidden="true" />
        </button>}
        <button
          data-sound="toggle"
          type="button"
          aria-label={`Activation pop-ups: ${state.activationPopupMode}. Click to switch to ${activationPopupModes[(activationPopupModes.indexOf(state.activationPopupMode) + 1) % 3]}.`}
          onClick={() => actions.setActivationPopupMode(activationPopupModes[(activationPopupModes.indexOf(state.activationPopupMode) + 1) % 3])}
          className={`game-corner-button game-corner-button--secondary ${state.activationPopupMode !== 'off' ? 'is-active' : ''}`}
          data-activation-mode={state.activationPopupMode}
        >
          <span className="game-corner-button__icon" aria-hidden="true"><i className={`fa-solid ${state.activationPopupMode === 'off' ? 'fa-bell-slash' : state.activationPopupMode === 'auto' ? 'fa-bell' : 'fa-bell-concierge'}`} /></span>
          <span>POP-UPS {state.activationPopupMode.toUpperCase()}</span>
          <span className="game-corner-button__status" aria-hidden="true" />
        </button>
      </div>

      {isQuitConfirmationOpen && (
        <QuitDuelDialog message={quitMessage}
          onCancel={() => setIsQuitConfirmationOpen(false)}
          onConfirm={onQuit}
        />
      )}

      <div className="flex-1 flex relative overflow-hidden">
        {/* Main Play Area */}
        <div ref={arenaRef} className="duel-arena flex-1 flex flex-col items-center justify-between p-4 relative overflow-hidden">
          <HealthHud
            key={opponent.id}
            player={opponent}
            profileImage={profileImageForSeat(oppIdx)}
            flash={state.lpFlash[oppIdx]}
            position="opponent"
          />
          <HealthHud
            key={activePlayer.id}
            player={activePlayer}
            profileImage={profileImageForSeat(viewIndex)}
            flash={state.lpFlash[viewIndex]}
            position="active"
          />

          {/* Opponent Hand (Semi-Visible) */}
          <div data-player-hand-target={opponent.id} className="duel-opponent-hand absolute top-0 w-full flex justify-center space-x-[-10px] z-20 pointer-events-none">
            {opponent.hand.map((card, i) => (
              <div ref={actions.setRef(`${oppIdx}-hand-${i}`)} data-opposing-side="true" key={card.instanceId} role={xray ? 'button' : undefined} tabIndex={xray ? 0 : undefined} aria-label={xray ? `Inspect ${opponent.name}'s hand card ${i + 1}` : undefined} onClick={() => { if (xray) actions.inspectPileCard(card); }} onKeyDown={event => { if (xray && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); actions.inspectPileCard(card); } }} className="opponent-hand-slot w-28 aspect-[2/3] transform -translate-y-[60%] hover:translate-y-[-10%] transition-transform duration-300 cursor-pointer pointer-events-auto">
                <CardReveal card={card} revealed={!drawnBomb && reveal?.card.instanceId === card.instanceId} back={xray && <XrayOverlay card={card} />} onDismiss={() => { if (reveal) actions.dismissPeek(reveal.id); }} />
              </div>
            ))}
            {renderPendingReveal(oppIdx)}
          </div>

          <div onClickCapture={event => {
            if (state.cardMovementPending && (event.target as HTMLElement).closest('.field-context-menu')) event.stopPropagation();
          }} className={`game-board duel-stage ${fannedOutPiles ? '' : 'game-board--compact'} relative z-10 flex flex-col ${fannedOutPiles ? 'space-y-4' : 'space-y-7'} items-center justify-center flex-1 w-full h-full mt-12 mb-20`}>
            <div className="game-field-surface" data-priority={prioritySide}>
              <span className="game-field-priority" aria-hidden="true" />
              {/* Opponent Field View */}
              <div className={`game-player-field duel-player-field--opponent flex flex-col items-center ${fannedOutPiles ? 'gap-4' : 'gap-7'}`}>
                <div className="game-field-reserve game-field-reserve--opponent">
                  <DeckPile count={opponent.reserve.length} label="Opponent Reserve" backStyle="light" domRef={actions.setRef(`reserve-${oppIdx}`)} onOpen={xray ? () => actions.setViewingReserveIdx(oppIdx) : undefined} />
                </div>
                <div className="game-field-row">
                  <div className="game-field-zones game-field-zones--actions">
                    {opponent.actionZones.map((z, i) => (<Zone opposing key={i} card={displayActionCard(z)} flippedInPlace={flipsInOpponentSlot(z?.card.instanceId, 'action', i)} xray={xray} type="action" domRef={actions.setRef(`${oppIdx}-action-${i}`)} isSelected={state.selectedFieldSlot?.playerIndex === oppIdx && state.selectedFieldSlot?.type === 'action' && state.selectedFieldSlot?.index === i} isSelectable={targets ? onlineTargetIndex(oppIdx, 'action', i) >= 0 : checkIsSelectable(z, 'action', oppIdx)} onClick={() => {
                      if (chooseOnlineTarget(oppIdx, 'action', i)) return;
                      if (inspectDuringMovement({ playerIndex: oppIdx, type: 'action', index: i })) return;
                      if (xray && z?.position === Position.HIDDEN && !state.targetSelectMode) actions.setIsRightPanelOpen(true);
                      if (state.targetSelectMode === 'effect' && state.pendingEffectCard) {
                        if (checkIsSelectable(z, 'action', oppIdx)) actions.resolveEffect(state.pendingEffectCard, { playerIndex: oppIdx, type: 'action', index: i }, undefined, undefined, undefined, state.pendingTriggerType || 'activate');
                      }
                      else actions.setSelectedFieldSlot({ playerIndex: oppIdx, type: 'action', index: i })
                    }} />))}
                  </div>
                  <div className={`game-field-side ${fannedOutPiles ? '' : 'game-field-side--compact-deck'}`}>
                  <DeckPile count={opponent.deck.length} label={remote ? 'Opponent deck' : `${opponent.name}'s deck`} domRef={actions.setRef(`deck-${oppIdx}`)} xrayCard={xray ? opponent.deck[0] : undefined} onInspect={remote ? undefined : () => actions.inspectPileCard(opponent.deck[0])} peek={deckPeek(oppIdx)} />
                  </div>
                </div>
                <div className="game-field-row game-field-row--pawns">
                  <div className="game-field-zones game-field-zones--pawns">
                    <SummonReverb events={summonEffects.filter(event => event.playerIndex === oppIdx)} />
                    {opponent.pawnZones.map((z, i) => {
                      const selected = state.selectedFieldSlot?.playerIndex === oppIdx && state.selectedFieldSlot.type === 'pawn' && state.selectedFieldSlot.index === i;
                      const positions = placementPlayer === oppIdx ? placementPositions(i, !!z) : [];
                      return <Zone opposing key={i} card={pawnForDisplay(z)} flippedInPlace={flipsInOpponentSlot(z?.card.instanceId, 'pawn', i)} fieldStats={pawnStats[oppIdx][i]} summonRitual={<VassalRitual event={ritualFor(z?.card.instanceId)} />} evolution={evolutionFor(z?.card.instanceId)} xray={xray} type="pawn" domRef={actions.setRef(`${oppIdx}-pawn-${i}`)} isVisuallyHidden={!!z && state.visuallyDestroyedCardIds.includes(z.card.instanceId)} isSelected={selected} isSelectable={targets ? onlineTargetIndex(oppIdx, 'pawn', i) >= 0 : checkIsSelectable(z, 'pawn', oppIdx)}
                        isDropTarget={positions.length > 0}
                        contextualActions={selected && positions.length > 0 ? effectPlacementMenu(i, positions) : undefined} onClick={() => {
                      if (chooseOnlineTarget(oppIdx, 'pawn', i)) return;
                      if (inspectDuringMovement({ playerIndex: oppIdx, type: 'pawn', index: i })) return;
                      if (placementPlayer === oppIdx) {
                        actions.setSelectedFieldSlot(positions.length ? { playerIndex: oppIdx, type: 'pawn', index: i } : null);
                        return;
                      }
                      if (xray && z?.position === Position.HIDDEN && !state.targetSelectMode) actions.setIsRightPanelOpen(true);
                      if (state.targetSelectMode === 'attack' && state.selectedFieldSlot) {
                        const hasMonsters = opponent.pawnZones.some(mz => mz !== null);
                        if (hasMonsters) {
                          if (checkIsSelectable(z, 'pawn', oppIdx)) actions.handleAttack(state.selectedFieldSlot.index, i);
                        } else {
                          actions.handleAttack(state.selectedFieldSlot.index, 'direct');
                        }
                      }
                      else if (state.targetSelectMode === 'effect' && state.pendingEffectCard) {
                        if (checkIsSelectable(z, 'pawn', oppIdx)) actions.resolveEffect(state.pendingEffectCard, { playerIndex: oppIdx, type: 'pawn', index: i }, undefined, undefined, undefined, state.pendingTriggerType || 'activate');
                      }
                      else actions.setSelectedFieldSlot({ playerIndex: oppIdx, type: 'pawn', index: i });
                    }} />;
                    })}
                  </div>
                  {pilePair(opponent, oppIdx)}
                </div>
              </div>

              <div className="phase-track" role="group" aria-label="Turn phases">
                <div className="game-land-zone" aria-label={`Land Zone: ${land?.card.name ?? 'empty'}, ${gameState.landStack?.length ?? 0} cards`}>
                  <Zone card={land} type="land" domRef={actions.setRef('land')}
                    isSelected={landSelected} isDropTarget={landPlayable} isActivatable={landActivatable}
                    isSelectable={targets ? onlineTargetIndex(gameState.activePlayerIndex, 'land', 0) >= 0 : checkIsSelectable(land, 'action', gameState.activePlayerIndex)}
                    contextualActions={landSelected && !state.targetSelectMode && (landPlayable || landActivatable) ? <ContextMenu compact={landPlayable} title={landPlayable ? undefined : land!.card.name}>
                      {landPlayable && <ContextMenuButton label="Activate Land" onClick={() => actions.handleActionFromHand(selectedCard!, 'activate')} tone="green" />}
                      {!landPlayable && landActivatable && <ContextMenuButton label="Activate Effect" disabled={actionsDisabled} onClick={() => actions.activateOnField(viewIndex, 'land', 0)} tone="green" />}
                    </ContextMenu> : null}
                    onClick={() => {
                      if (chooseOnlineTarget(gameState.activePlayerIndex, 'land', 0)) return;
                      if (inspectDuringMovement({ playerIndex: viewIndex, type: 'land', index: 0 })) return;
                      if (state.targetSelectMode === 'effect' && state.pendingEffectCard) {
                        if (checkIsSelectable(land, 'action', gameState.activePlayerIndex)) actions.resolveEffect(state.pendingEffectCard,
                          { playerIndex: gameState.activePlayerIndex, type: 'land', index: 0 }, undefined, undefined, undefined, state.pendingTriggerType || 'activate');
                      } else {
                        actions.setSelectedFieldSlot(land || landPlayable ? { playerIndex: viewIndex, type: 'land', index: 0 } : null);
                        if (!landPlayable) actions.setSelectedHandIndex(null);
                      }
                    }} />
                  {(gameState.landStack?.length ?? 0) > 1 && <PileCounter label="Land" count={gameState.landStack!.length} compact={!fannedOutPiles} icon={<LandCardIcon className="h-4 w-4" />} />}
                  {(gameState.landStack?.length ?? 0) > 1 && <button type="button" data-sound="select-small"
                    className="game-land-stack game-corner-button game-corner-button--secondary" aria-label="View Land stack"
                    aria-expanded={viewingLand} onClick={() => {
                      actions.setViewingDiscardIdx(null);
                      actions.setViewingVoidIdx(null);
                      actions.setViewingReserveIdx(null);
                      setViewingLand(true);
                    }}><i className="fa-solid fa-layer-group" aria-hidden="true" /><span>View Stack</span></button>}
                </div>
                {[
                  [Phase.LAUNCH, 'Launch'],
                  [Phase.MAIN1, 'Main 1'],
                  [Phase.BATTLE, 'Combat'],
                  [Phase.MAIN2, 'Main 2'],
                  [Phase.END, 'End'],
                ].map(([phase, label]) => (
                  <span key={phase} className={`phase-track__step ${gameState.currentPhase === phase ? 'is-current' : ''}`} aria-current={gameState.currentPhase === phase ? 'step' : undefined}>
                    {label}
                  </span>
                ))}
              </div>

              {/* Active Player Field View */}
              <div className={`game-player-field duel-player-field--active flex flex-col items-center ${fannedOutPiles ? 'gap-4' : 'gap-7'}`}>
                <div className="game-field-reserve">
                  <DeckPile count={activePlayer.reserve.length} label={reserveSummonReady ? 'Your Reserve. Merge summon available' : 'Your Reserve'} backStyle="light" isActivatable={reserveSummonReady} domRef={actions.setRef(`reserve-${viewIndex}`)} onOpen={state.mergeSummon ? undefined : () => reserveSummonReady ? setReserveMenuOpen(previous => !previous) : actions.setViewingReserveIdx(viewIndex)} />
                  {reserveMenuOpen && reserveSummonReady && <div className="field-context-menu absolute bottom-[calc(100%+0.65rem)] left-1/2 z-[100] w-max -translate-x-1/2">
                    <ContextMenu title="Reserve">
                      <ContextMenuButton label="View deck" onClick={() => { setReserveMenuOpen(false); actions.setViewingReserveIdx(viewIndex); }} />
                      <ContextMenuButton label="Summon Pawn" onClick={() => { setReserveMenuOpen(false); actions.beginMergeSummon(); }} tone="gold" />
                    </ContextMenu>
                  </div>}
                </div>
                <div className="game-field-row game-field-row--pawns">
                  <div className="game-field-zones game-field-zones--pawns">
                    <SummonReverb events={summonEffects.filter(event => event.playerIndex === viewIndex)} />
                    {activePlayer.pawnZones.map((z, i) => {
                      const selected = isSelectedZone('pawn', i);
                      const canChangePosition = canChangePawnPosition(gameState, viewIndex, i);
                      const canActivateEffect = availableFieldEffects.some(a => a.slot.type === 'pawn' && a.slot.index === i);
                      const attackReady = canPawnAttack(i);
                      const selectedCardCanTributeSummon = selectedCard?.type === CardType.PAWN && selectedCard.level >= 5;
                      const canChooseSummonMethod = selectedPawnCanSummon && (!z || selectedCardCanTributeSummon);
                      const choosingEffectPlacement = placementPlayer === viewIndex;
                      const positions = choosingEffectPlacement ? placementPositions(i, !!z) : [];
                      const effectPlacementAvailable = positions.length > 0;
                      const showEffectPlacementMenu = choosingEffectPlacement && selected && effectPlacementAvailable;
                      const showHandSummonMenu = selected && !z && !!handSummonCard;
                      const mergePlacementAvailable = !!mergePlacement && (!z || mergePlacement.materialIds.includes(z.card.instanceId));
                      const showMergeSummonMenu = selected && mergePlacementAvailable;
                      const showHandMenu = !gameState.pendingHandSummons?.length && selected && canChooseSummonMethod && !state.targetSelectMode && (gameState.currentPhase === Phase.MAIN1 || gameState.currentPhase === Phase.MAIN2);
                      const showFieldMenu = !state.mergeSummon && !gameState.pendingHandSummons?.length && !state.responseFieldMode && selected && !!z && !state.targetSelectMode && !selectedCard && (
                        ((gameState.currentPhase === Phase.MAIN1 || gameState.currentPhase === Phase.MAIN2) && (canChangePosition || hasOnActivateEffect(z.card))) ||
                        gameState.currentPhase === Phase.BATTLE
                      );
                      return <Zone key={i} card={pawnForDisplay(z)} fieldStats={pawnStats[viewIndex][i]} evolution={evolutionFor(z?.card.instanceId)} type="pawn" domRef={actions.setRef(`${viewIndex}-pawn-${i}`)}
                        summonRitual={<VassalRitual event={ritualFor(z?.card.instanceId)} />}
                        isVisuallyHidden={!!z && state.visuallyDestroyedCardIds.includes(z.card.instanceId)}
                        isSelected={selected}
                        isTributeSelected={targets ? onlineMaterials.includes(onlineTargetIndex(viewIndex, 'pawn', i)) : state.tributeSelection.includes(i)}
                        isSelectable={targets ? onlineTargetIndex(viewIndex, 'pawn', i) >= 0 : checkIsSelectable(z, 'pawn', viewIndex)}
                        isDropTarget={mergePlacementAvailable || (choosingEffectPlacement && effectPlacementAvailable) || (!!handSummonCard && !z) || (selectedPawnCanSummon && (z === null || selectedCardCanTributeSummon)) || (state.targetSelectMode === 'place_pawn' && actions.canPlacePawn(i))}
                        isActivatable={attackReady || (!actionsDisabled && canActivateEffect)}
                        contextualActions={showMergeSummonMenu ? <ContextMenu title="Merge summon position">
                          <ContextMenuButton label="Attack" onClick={() => actions.confirmMergeSummon(i, Position.ATTACK)} tone="gold" />
                          <ContextMenuButton label="Defense" onClick={() => actions.confirmMergeSummon(i, Position.DEFENSE)} />
                        </ContextMenu> : showEffectPlacementMenu ? effectPlacementMenu(i, positions) : showHandSummonMenu ? <ContextMenu title="Special summon position">
                          <ContextMenuButton label="Attack" onClick={() => actions.confirmHandSummon(i, Position.ATTACK)} tone="gold" />
                          <ContextMenuButton label="Defense" onClick={() => actions.confirmHandSummon(i, Position.DEFENSE)} />
                        </ContextMenu> : showHandMenu ? <ContextMenu title="Choose summon method">
                          <ContextMenuButton label={selectedCard.level >= 5 ? 'Tribute Summon' : 'Normal Summon'} onClick={() => actions.handleSummon(selectedCard, 'normal', i)} disabled={actionsDisabled || (selectedCard.level <= 4 && activePlayer.normalSummonUsed)} tone="gold" />
                          <ContextMenuButton label={selectedCard.level >= 5 ? 'Tribute Set' : 'Set Hidden'} onClick={() => actions.handleSummon(selectedCard, 'hidden', i)} disabled={actionsDisabled || (selectedCard.level <= 4 && activePlayer.hiddenSummonUsed)} />
                        </ContextMenu> : showFieldMenu ? <ContextMenu title={z!.card.name}>
                          {(gameState.currentPhase === Phase.MAIN1 || gameState.currentPhase === Phase.MAIN2) && <ContextMenuButton label={z!.position === Position.HIDDEN ? 'Switch Summon' : 'Change Position'} onClick={() => changePawnPosition(i)} disabled={actionsDisabled || !canChangePosition} />}
                          {(gameState.currentPhase === Phase.MAIN1 || gameState.currentPhase === Phase.MAIN2) && hasOnActivateEffect(z!.card) && <ContextMenuButton label="Activate Effect" onClick={() => actions.activateOnField(viewIndex, 'pawn', i)} disabled={actionsDisabled || !canActivateEffect} tone="purple" />}
                          {gameState.currentPhase === Phase.BATTLE && attackReady && opponent.pawnZones.some(Boolean) && (remote?.view.directAttacks.includes(i) ?? canAttackDirectly(gameState, viewIndex, z.card)) && <ContextMenuButton label="Attack Directly" onClick={() => actions.handleAttack(i, 'direct')} disabled={actionsDisabled} tone="red" />}
                          {gameState.currentPhase === Phase.BATTLE && <ContextMenuButton label={attackReady ? 'Attack' : 'Cannot Attack'} onClick={() => actions.setTargetSelectMode('attack')} disabled={actionsDisabled || !attackReady} tone="red" />}
                        </ContextMenu> : null}
                        onClick={() => {
                          if (chooseOnlineTarget(viewIndex, 'pawn', i)) return;
                      if (inspectDuringMovement({ playerIndex: viewIndex, type: 'pawn', index: i })) return;
                          if (mergePlacement) {
                            actions.setSelectedFieldSlot(mergePlacementAvailable ? { playerIndex: viewIndex, type: 'pawn', index: i } : null);
                          } else if (choosingEffectPlacement || handSummonCard) {
                            actions.setSelectedFieldSlot((choosingEffectPlacement ? effectPlacementAvailable : !z) ? { playerIndex: viewIndex, type: 'pawn', index: i } : null);
                          } else if (state.targetSelectMode === 'place_pawn' && actions.canPlacePawn(i)) {
                            actions.handlePlacement(i);
                          } else if (state.targetSelectMode === 'tribute') {
                            if (z && canTribute(z.card)) {
                              if (state.pendingTributeCard && !canTributeForSummon(z.card, state.pendingTributeCard)) return;
                              if (state.effectTributeReq?.filter && !state.effectTributeReq.filter(z.card)) return; // Prevent invalid sacrifice
                              actions.setTributeSelection(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]);
                            }
                          } else if (state.targetSelectMode === 'effect' && state.pendingEffectCard) {
                            if (checkIsSelectable(z, 'pawn', viewIndex)) actions.resolveEffect(state.pendingEffectCard, { playerIndex: viewIndex, type: 'pawn', index: i }, undefined, undefined, undefined, state.pendingTriggerType || 'activate');
                          } else if (canChooseSummonMethod && !state.targetSelectMode) {
                            actions.setSelectedFieldSlot({ playerIndex: viewIndex, type: 'pawn', index: i });
                          } else {
                            actions.setSelectedFieldSlot(z ? { playerIndex: viewIndex, type: 'pawn', index: i } : null);
                            actions.setSelectedHandIndex(null);
                          }
                        }} />;
                    })}
                  </div>
                  {pilePair(activePlayer, viewIndex)}
                </div>
                <div className="game-field-row">
                  <div className="game-field-zones game-field-zones--actions">
                    {activePlayer.actionZones.map((z, i) => {
                      const selected = isSelectedZone('action', i);
                      const canActivateFieldCard = availableFieldEffects.some(a => a.slot.type === 'action' && a.slot.index === i);
                      const showHandMenu = selected && !z && !!selectedCard && selectedCard.type !== CardType.PAWN && !isLand(selectedCard) && !state.targetSelectMode && (gameState.currentPhase === Phase.MAIN1 || gameState.currentPhase === Phase.MAIN2);
                      const showFieldMenu = !state.responseFieldMode && selected && !!z && !selectedCard && !state.targetSelectMode && canActivateFieldCard;
                      return <Zone key={i} card={displayActionCard(z)} type="action" domRef={actions.setRef(`${viewIndex}-action-${i}`)}
                        isSelected={selected}
                        isSelectable={targets ? onlineTargetIndex(viewIndex, 'action', i) >= 0 : checkIsSelectable(z, 'action', viewIndex)}
                        isDropTarget={((selectedCard?.type === CardType.ACTION || selectedCard?.type === CardType.CONDITION) && !isLand(selectedCard) && z === null && (gameState.currentPhase === Phase.MAIN1 || gameState.currentPhase === Phase.MAIN2)) || (state.targetSelectMode === 'place_action' && z === null)}
                        isActivatable={canActivateFieldCard}
                        contextualActions={showHandMenu ? <ContextMenu title="Choose card action">
                          {selectedCard.type !== CardType.CONDITION && <ContextMenuButton label="Activate" onClick={() => actions.handleActionFromHand(selectedCard, 'activate', i)} disabled={actionsDisabled || !(remote ? actions.canPlayCard(selectedCard) : checkActivationConditions(gameState, selectedCard, viewIndex))} tone="green" />}
                          <ContextMenuButton label="Set Hidden" onClick={() => actions.handleActionFromHand(selectedCard, 'set', i)} disabled={actionsDisabled} />
                        </ContextMenu> : showFieldMenu ? <ContextMenu title={z!.card.name}>
                          <ContextMenuButton label={`Activate ${z!.card.type}`} onClick={() => actions.activateOnField(viewIndex, 'action', i)} disabled={actionsDisabled || !canActivateFieldCard} tone="green" />
                        </ContextMenu> : null}
                        onClick={() => {
                          if (chooseOnlineTarget(viewIndex, 'action', i)) return;
                      if (inspectDuringMovement({ playerIndex: viewIndex, type: 'action', index: i })) return;
                          if (state.targetSelectMode === 'place_action' && z === null) {
                            actions.handlePlacement(i);
                          } else if (state.targetSelectMode === 'effect' && state.pendingEffectCard) {
                            if (checkIsSelectable(z, 'action', viewIndex)) actions.resolveEffect(state.pendingEffectCard, { playerIndex: viewIndex, type: 'action', index: i }, undefined, undefined, undefined, state.pendingTriggerType || 'activate');
                          } else if ((selectedCard?.type === CardType.ACTION || selectedCard?.type === CardType.CONDITION) && !isLand(selectedCard) && z === null && !state.targetSelectMode) {
                            actions.setSelectedFieldSlot({ playerIndex: viewIndex, type: 'action', index: i });
                          } else {
                            actions.setSelectedFieldSlot(z ? { playerIndex: viewIndex, type: 'action', index: i } : null);
                            actions.setSelectedHandIndex(null);
                          }
                        }} />;
                    })}
                  </div>
                  <div className={`game-field-side ${fannedOutPiles ? '' : 'game-field-side--compact-deck'}`}>
                    <DeckPile count={activePlayer.deck.length} label="Your deck" domRef={actions.setRef(`deck-${viewIndex}`)} xrayCard={xray ? activePlayer.deck[0] : undefined} onInspect={remote ? undefined : () => actions.inspectPileCard(activePlayer.deck[0])} peek={deckPeek(viewIndex)} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Active Player Hand Display (Bottom) */}
          <div data-player-hand-target={activePlayer.id} className="health-hud-safe-hand duel-active-hand absolute bottom-0 w-full flex justify-center space-x-[-10px] z-50 pointer-events-none pb-0" ref={actions.setRef(`${viewIndex}-hand-container`)}>
            {activePlayer.hand.map((card, i) => {
              const canActivateHand = !actionsDisabled && availableHandEffects.some(entry => entry.instanceId === card.instanceId);
              const isActivatable = !actionsDisabled && (actions.canPlayCard(card) || canActivateHand);
              return (
                <div key={card.instanceId} className={`relative w-36 pointer-events-none transition-transform duration-300 ${state.selectedHandIndex === i ? 'translate-y-[-20%] z-20' : 'translate-y-[30%] hover:translate-y-[0%] z-10 hover:z-20'}`}>
                  {state.selectedHandIndex === i && canActivateHand && (
                    <div className="absolute bottom-full left-1/2 z-50 mb-3 -translate-x-1/2 pointer-events-auto">
                      <ContextMenu title={card.name}>
                        <ContextMenuButton label="Activate Hand Effect" disabled={!canActivateHand} tone="green" onClick={() => {
                          actions.setSelectedHandIndex(null);
                          actions.resolveEffect(card, undefined, undefined, undefined, undefined, 'hand_activate');
                        }} />
                      </ContextMenu>
                    </div>
                  )}
                  {state.selectedHandIndex === i && card.type === CardType.PAWN && card.level >= 5 && (
                    <div className="tribute-indicators" aria-label={`${card.level <= 7 ? 1 : 2} tribute pawns required`}>
                      {Array.from({ length: card.level <= 7 ? 1 : 2 }, (_, tribute) => (
                        <div key={tribute} className="tribute-indicator" aria-hidden="true"><i className="fa-solid fa-chess-pawn" /></div>
                      ))}
                    </div>
                  )}
                  <CardDetail
                    card={card}
                    domRef={actions.setRef(`${viewIndex}-hand-${i}`)}
                    onClick={() => {
                      if (actionsDisabled) { actions.inspectPileCard(card); return; }
                      actions.setSelectedHandIndex(state.selectedHandIndex === i ? null : i);
                      actions.setSelectedFieldSlot(null);
                    }}
                    className={`w-full rounded cursor-pointer border-2 border-slate-300 shadow-2xl pointer-events-auto ${state.selectedHandIndex === i ? 'ring-4 ring-ui-gold' : ''} ${isActivatable ? 'glow-activatable' : ''}`}
                  />
                </div>
              )
            })}
            {renderPendingReveal(viewIndex)}
          </div>

          {/* Render Active Animations (Flying Cards, Vortices, Floating Texts, Shatters) */}
          <CardTravels motions={state.cardMotions} origin={arenaBounds} scale={arenaScale} onFinish={state.finishMotion} />

          {createPortal(<ShatterOverlay effects={state.shatterEffects} />, document.body)}

          <GameOverlays gameState={gameState} activePlayer={activePlayer} state={state} actions={actions} actionsDisabled={actionsDisabled} viewerIndex={viewIndex}
            onlineFieldPrompt={(targets || onlineChoice?.placements) && onlineChoice && remote && <>
              <div role="status" className="border border-ui-gold bg-slate-950 p-2 text-center font-orbitron text-xs text-ui-gold">
                {onlineChoice.card.name} · {onlineChoice.label}
              </div>
              {onlineChoice.confirmLabel === 'Sacrifice' && <button type="button" className="duel-prompt__primary"
                disabled={remote.blocked || onlineMaterials.length !== onlineChoice.min}
                onClick={() => remote.send({ type: 'choose', indices: onlineMaterials })}>
                Sacrifice [{onlineMaterials.length}/{onlineChoice.min}]
              </button>}
            </>} />
          {remote && !gameState.winner && !summonEffects.length && <OnlineEffectPrompt remote={remote} />}
        </div>

        <GameSidebar viewerIndex={viewIndex} xray={xray} gameState={gameState} selectedCard={selectedCard} inspectedCard={state.inspectedPileCard} selectedFieldSlot={state.selectedFieldSlot} isOpen={state.isRightPanelOpen} setIsOpen={actions.setIsRightPanelOpen} />
      </div>

      <PileViewModal
        viewingLand={viewingLand && (gameState.landStack?.length ?? 0) > 1}
        setViewingLand={setViewingLand}
        viewingDiscardIdx={state.viewingDiscardIdx}
        viewingVoidIdx={state.viewingVoidIdx}
        viewingReserveIdx={state.viewingReserveIdx}
        gameState={gameState}
        setViewingDiscardIdx={actions.setViewingDiscardIdx}
        setViewingVoidIdx={actions.setViewingVoidIdx}
        setViewingReserveIdx={actions.setViewingReserveIdx}
        onSelectCard={actions.inspectPileCard}
      />

      <DeckViewModal
        isOpen={state.isDeckViewerOpen}
        onClose={() => actions.setIsDeckViewerOpen(false)}
        deck={activePlayer.initialDeck}
        playerName={activePlayer.name}
        deckName={activePlayer.deckName ?? (viewIndex === 0 ? initialDecks?.[0]?.name : initialDecks?.[1]?.name) ?? 'Random test deck'}
      />
      </div>
      {!gameState.winner && <SummonReveal events={summonEffects} />}
      {gameState.winner && (!hasRewardStage || resultReady) && (remote
        ? <CompletedDuel gameState={gameState} playerIndex={remote.seat} winnerIndex={remote.view.winnerSeat} isDefeat={remote.view.winnerSeat !== remote.seat} continueDisabled={remote.blocked}
            onQuit={() => onComplete?.(gameState)} />
        : createInitialState ? <WinnerModal gameState={gameState} isDefeat={!gameState.isDraw && gameState.winner !== gameState.players[0].name} onQuit={onQuit} />
          : <CompletedDuel gameState={gameState} isDefeat={!gameState.isDraw && gameState.winner !== gameState.players[0].name}
              unsaved={debugSettings?.unsaved} getRewards={getRewards} onQuit={rewards => onComplete ? onComplete(gameState, rewards) : onQuit()} />)}
    </div>
  );
};

export default GameView;
