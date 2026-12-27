import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGameLogic } from '../src/hooks/useGameLogic';
import { cardRegistry } from '../src/cards/CardRegistry';
import { Attribute, Card, GameState, Phase, Position } from '../src/types';
import { GameOverlays } from '../src/components/game/GameOverlays';
import { GameSidebar } from '../src/components/game/GameSidebar';
import { DeckPile } from '../src/components/game/Pile';
import { playSound } from '../src/audio';
import { effectChoices, runEffect } from '../src/game/chains';
import { duelView } from '../src/multiplayer/duelView';
import { nextDuelStep } from '../src/multiplayer/duel';
import { formatEffectLog } from '../src/game/effectLog';
import { ATTACK_DECLARE_MS, ATTACK_IMPACT_MS } from '../src/game/responseTiming';
vi.mock('../src/audio', () => ({ playSound: vi.fn() }));
vi.mock('../src/desktop/files', () => ({ showMessage: vi.fn() }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let game: ReturnType<typeof useGameLogic>;
let root: ReturnType<typeof create>;
let serial = 0;
const card = (id: string, player = 0): Card => ({ ...cardRegistry.getCard(id)!, instanceId: `test-${serial++}`, ownerId: `player${player + 1}` });
const placed = (c: Card) => ({ card: c, position: Position.ATTACK, hasAttacked: false, hasChangedPosition: false, summonedTurn: 1, isSetTurn: false });
function Harness({ againstAI = false }: { againstAI?: boolean }) {
    game = useGameLogic(undefined, againstAI ? 'ai' : 'self');
    return null;
}
function setup(edit: (s: GameState) => void) {
    act(() => game.setGameState(prev => {
        const s = structuredClone(prev!);
        s.turnNumber = 2; s.currentPhase = Phase.MAIN1;
        s.activePlayerIndex = 0;
        s.openingCoin = undefined;
        s.pendingResponse = undefined; s.pendingReactions = []; s.pendingTriggers = [];
        s.pendingChainTarget = undefined;
        s.response = undefined; s.chain = []; s.resolvingChain = undefined; s.deferredAction = undefined;
        for (const p of s.players) {
            p.hand = []; p.deck = []; p.discard = []; p.pawnZones.fill(null); p.actionZones.fill(null);
            p.normalSummonUsed = false; p.hiddenSummonUsed = false; p.activatedHardOncePerTurns = [];
        }
        edit(s); return s;
    }));
}
beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(playSound).mockClear();
    act(() => { root = create(<React.StrictMode><Harness /></React.StrictMode>); });
    act(() => vi.advanceTimersByTime(2400));
    act(() => game.actions.chooseTurnOrder('first'));
});
afterEach(() => { act(() => root.unmount()); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('retains inspected cards across phase resets without revealing hidden cards or another viewer’s hand', () => {
    const pawn = card('P_Solstice_Sentinel');
    const hidden = card('P_Void_Caster', 1);
    const draw = card('P_High_King'), bomber = card('P_Bombastic_Battle_Medic', 1);
    setup(s => {
        s.players[0].hand = [pawn];
        s.players[0].deck = [draw]; s.players[1].pawnZones[1] = placed(bomber);
        s.players[1].pawnZones[0] = { ...placed(hidden), position: Position.HIDDEN };
    });
    let sidebar: ReturnType<typeof create>;
    const render = (selectedCard: Card | null, selectedFieldSlot: React.ComponentProps<typeof GameSidebar>['selectedFieldSlot'] = null, viewerIndex = 0) =>
        <GameSidebar gameState={game.gameState!} selectedCard={selectedCard} selectedFieldSlot={selectedFieldSlot} viewerIndex={viewerIndex} isOpen setIsOpen={() => {}} />;
    act(() => { sidebar = create(render(pawn)); });
    act(() => game.setGameState(previous => ({ ...previous!, currentPhase: Phase.BATTLE })));
    act(() => sidebar!.update(render(null)));
    expect(sidebar!.root.findAllByProps({ 'aria-label': `Preview ${pawn.name}` })).toHaveLength(1);
    act(() => sidebar!.update(render(null, { playerIndex: 1, type: 'pawn', index: 0 })));
    expect(sidebar!.root.findByProps({ role: 'img', 'aria-label': 'Hidden card' }).props.onClick).toBeUndefined();
    act(() => sidebar!.update(render(pawn)));
    act(() => sidebar!.update(render(null, null, 1)));
    expect(sidebar!.root.findAllByProps({ 'aria-label': `Preview ${pawn.name}` })).toHaveLength(0);
    act(() => sidebar!.unmount());
    const before = { ...game.gameState!, online: true };
    const context = { card: bomber, playerIndex: 1, target: { playerIndex: 1, type: 'pawn' as const, index: 0 } };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const after = runEffect(before, context, 'summon').newState;
    random.mockRestore();
    expect(after.players[0].deck[0].id).toBe('A_Mixed_Medicine');
    after.log = [formatEffectLog(before, after, bomber, context, 'summon')];
    const views = ([0, 1] as const).map(seat => duelView(after, ['Same name', 'Same name'], seat, false, undefined, [], before));
    const frames = views.map(view => JSON.stringify(view));
    expect(frames[0]).not.toContain(hidden.instanceId);
    expect(frames[1]).not.toContain(pawn.instanceId);
    expect(frames.join('')).not.toContain(draw.instanceId);
    expect(views[0].game.log[0]).toContain('shuffles 2 "Mixed Medicine" Bombs');
    expect(views[0].game.log[0]).not.toContain(hidden.name);
    expect(views[0].game.bombInsertions).toMatchObject([{ sourceId: bomber.instanceId, playerIndex: 0, cards: [{ instanceId: 'bomb-insertion:0:0' }, { instanceId: 'bomb-insertion:0:1' }] }]);
});

it('prompts only after cards settle and honors a chosen special-summon slot', async () => {
    const eligibleCaster = card('P_Void_Caster');
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    let finishLanding!: () => void;
    const landing = { finished: new Promise<void>(resolve => { finishLanding = resolve; }) };
    const animate = vi.fn(() => landing);
    const rect = { left: 0, top: 0, width: 100, height: 150 };
    const handElement = { getBoundingClientRect: () => rect, querySelector: () => null };
    const fieldElement = { getBoundingClientRect: () => rect,
        querySelector: (selector: string) => selector === '[data-card-face]' ? { animate } : null };
    game.actions.setRef('0-hand-0')(handElement as unknown as HTMLElement);
    game.actions.setRef('0-pawn-0')(fieldElement as unknown as HTMLElement);
    game.actions.setRef('deck-0')(handElement as unknown as HTMLElement);
    game.actions.setRef('discard-0')(handElement as unknown as HTMLElement);
    setup(s => {
        s.players[0].hand = [eligibleCaster]; s.players[0].discard = [card('A_Void_Blast')];
        s.players[0].deck = Array.from({ length: 40 }, () => card('P_Solstice_Sentinel'));
    });
    act(() => game.actions.handleSummon(eligibleCaster, 'normal', 0));
    act(() => game.setGameState(previous => runEffect(structuredClone(previous!), { card: card('P_Gelorex_The_Stomper', 1), playerIndex: 1, destroyedCard: eligibleCaster }, 'battle_destroy').newState));
    const transfers = game.state.cardMotions.slice(-2);
    expect(transfers.map(motion => motion.card.instanceId)).toEqual(game.gameState!.players[0].discard.slice(-2).map(card => card.instanceId));
    expect(transfers.map(motion => motion.delay)).toEqual([0, 490]);
    const promptView = () => <GameOverlays gameState={game.gameState!} state={game.state} actions={game.actions}
        activePlayer={game.gameState!.players[0]} actionsDisabled viewerIndex={0} onQuit={() => {}} />;
    let prompt: ReturnType<typeof create>;
    act(() => { prompt = create(promptView()); });
    // Travel can finish before the field landing animation; both must settle.
    act(() => game.state.cardMotions.forEach(motion => game.state.finishMotion(motion.id)));
    expect(game.state.cardMovementPending).toBe(true);
    act(() => { vi.advanceTimersByTime(5000); prompt!.update(promptView()); });
    expect(prompt!.root.findAllByProps({ 'aria-label': 'Summon effect prompt' })).toHaveLength(0);
    await act(async () => { finishLanding(); });
    act(() => prompt!.update(promptView()));
    expect(prompt!.root.findAllByProps({ 'aria-label': 'Summon effect prompt' })).toHaveLength(1);
    act(() => prompt!.unmount());
    game.actions.setRef('0-hand-0')(null);
    game.actions.setRef('0-pawn-0')(null);
    game.actions.setRef('deck-0')(null);
    game.actions.setRef('discard-0')(null);
    vi.unstubAllGlobals();
    const waitingForActivation = game.gameState!;
    act(() => { game.actions.setIsPeekingField(true); vi.advanceTimersByTime(5000); });
    expect(game.gameState).toBe(waitingForActivation);
    act(() => game.actions.resolveEffect(eligibleCaster, undefined, undefined, undefined, undefined, 'summon'));
    const waitingForSelection = game.gameState!;
    act(() => vi.advanceTimersByTime(5000));
    expect(game.gameState).toBe(waitingForSelection);
    act(() => game.actions.handleDiscardSelection(0));
    act(() => vi.advanceTimersByTime(500));
    expect(game.gameState!.players[0].hand).toHaveLength(1);

    const handSummon = card('C_Orcustrated_Frontline_Unit', 1);
    const light = card('P_Solstice_Sentinel', 1);
    setup(s => {
        s.activePlayerIndex = 0;
        s.players[1].actionZones[0] = placed(handSummon);
        s.players[1].hand = [light];
        s.pendingHandSummons = [{ sourceId: handSummon.instanceId, playerIndex: 1 }];
    });
    act(() => game.actions.setTriggeredEffect(null));
    act(() => game.actions.handSummonChooseCard(0));
    act(() => game.actions.confirmHandSummon(3, Position.DEFENSE));
    expect(game.gameState!.players[1].pawnZones[3]).toMatchObject({ card: { instanceId: light.instanceId }, position: Position.DEFENSE });
});

it('holds attacks and battle-destruction choices before mandatory effects move the defeated card', () => {
    const elk = card('P_Elk_Of_The_Forest'), victim = card('P_Solstice_Sentinel', 1);
    const deck = [card('P_High_King', 1), card('P_Tomaterror', 1)];
    setup(s => {
        s.currentPhase = Phase.BATTLE;
        s.players[0].pawnZones[0] = placed(elk);
        s.players[1].pawnZones[0] = placed(victim);
        s.players[1].deck = deck;
    });
    act(() => game.actions.handleAttack(0, 0));
    act(() => { game.actions.nextPhase(); vi.advanceTimersByTime(ATTACK_DECLARE_MS); });
    act(() => vi.advanceTimersByTime(ATTACK_IMPACT_MS - 1));
    expect(game.gameState!.currentPhase).toBe(Phase.BATTLE);
    expect(game.gameState!.players[1].pawnZones[0]?.card).toEqual(victim);
    act(() => vi.advanceTimersByTime(1));
    act(() => vi.advanceTimersByTime(0));
    const [peek] = game.gameState!.peekEvents!;
    expect(peek).toMatchObject({ kind: 'deck', card: deck[0] });
    const names: [string, string] = ['Player 1', 'Player 2'];
    expect(duelView(game.gameState!, names, 1, false).game.peekEvents).toMatchObject([{ id: peek.id, card: { id: 'hidden' } }]);
    expect(nextDuelStep(game.gameState!)).toBeUndefined();
    let pile: ReturnType<typeof create>;
    act(() => { pile = create(<DeckPile count={deck.length} label="Opponent deck" peek={{ ...peek, onComplete: () => game.actions.dismissPeek(peek.id) }} />); });
    const flip = pile!.root.findByProps({ className: 'card-reveal is-revealing ' });
    expect(game.state.effectChoiceReq).toBeNull();
    act(() => flip.props.onAnimationEnd({ animationName: 'card-reveal', target: flip, currentTarget: flip }));
    act(() => pile!.unmount());
    expect(game.state.effectChoiceReq?.map(choice => choice.id)).toEqual(['top', 'bottom']);
    act(() => game.actions.handleEffectChoice('bottom'));
    expect(game.gameState!.players[1].deck).toEqual([deck[1], deck[0]]);
    expect(duelView(game.gameState!, names, 1, false).game).toMatchObject({ peekEvents: [], deckShuffleAnimations: [1] });
    for (const accept of [false, true]) {
        const necromancer = card('P_Zombie_Necromancer');
        const knight = card('P_Cockroach_Knight', 1);
        const recruit = { ...card('P_Solstice_Sentinel', 1), attribute: Attribute.EARTH, atk: 100 };
        setup(s => {
            s.currentPhase = Phase.BATTLE;
            s.players[0].pawnZones[0] = placed(necromancer);
            s.players[1].pawnZones[0] = { ...placed(knight), position: Position.HIDDEN };
            s.players[1].deck = [recruit];
        });
        act(() => game.actions.handleAttack(0, 0));
        const declared = game.gameState!;
        expect(duelView(declared, ['Player 1', 'Player 2'], 0, false).game.players[1].pawnZones[0]?.card.id).toBe('hidden');
        act(() => vi.advanceTimersByTime(ATTACK_DECLARE_MS));
        expect(duelView(game.gameState!, ['Player 1', 'Player 2'], 0, false, undefined, [], declared).game.players[1].pawnZones[0]).toMatchObject({ position: Position.DEFENSE, card: knight });
        act(() => vi.advanceTimersByTime(ATTACK_IMPACT_MS));
        let overlay: ReturnType<typeof create>;
        act(() => { overlay = create(<GameOverlays gameState={game.gameState!} state={game.state} actions={game.actions}
            activePlayer={game.gameState!.players[0]} actionsDisabled viewerIndex={1} onQuit={() => {}} />); });
        expect(overlay!.root.findAllByProps({ 'aria-label': 'Summon effect prompt' })).toHaveLength(1);
        act(() => vi.advanceTimersByTime(5000));
        expect(game.gameState!.players[1].discard).toContainEqual(knight);
        if (accept) {
            act(() => game.actions.resolveEffect(knight, undefined, undefined, undefined, undefined, 'battle_destroyed'));
            expect(game.state.deckSelectionReq).not.toBeNull();
            act(() => game.actions.handleDeckSelection(0));
            expect(game.state.pawnPlacementReq).not.toBeNull();
            act(() => vi.advanceTimersByTime(5000));
            expect(game.gameState!.players[1].discard).toContainEqual(knight);
            act(() => game.actions.handlePawnPlacement(2, Position.ATTACK));
            act(() => vi.advanceTimersByTime(0));
        } else {
            act(() => overlay!.root.findAllByType('button').find(button => button.children.includes('Decline'))!.props.onClick());
        }
        act(() => vi.advanceTimersByTime(0));
        if (accept) expect(game.gameState!.players[1].pawnZones[2]?.card.instanceId).toBe(recruit.instanceId);
        expect(game.gameState!.players[0].pawnZones[1]).toMatchObject({ card: { instanceId: knight.instanceId }, position: Position.DEFENSE });
        expect(game.gameState!.players[1].discard).toHaveLength(0);
        act(() => overlay!.unmount());
    }
});

it('keeps earlier activation choices when later prompts complete', () => {
    const interloper = card('P_Engine_Interloper'), material = card('P_Solstice_Sentinel');
    setup(s => { s.players[0].pawnZones[0] = placed(interloper); s.players[0].pawnZones[1] = placed(material); });
    const context = { card: interloper, playerIndex: 0 };
    expect(runEffect(game.gameState!, { ...context, tributeIndices: [0] }, 'activate').halted).toBe(true);
    expect(runEffect(game.gameState!, { ...context, tributeIndices: [1] }, 'activate').newState.players[0].pawnZones[0]?.card.atk).toBe(interloper.atk + 20);
    const beast = card('P_Dual_Mode_Beast'); const cost = card('A_Void_Blast');
    setup(s => { s.players[0].pawnZones[0] = placed(beast); s.players[0].hand = [cost]; s.players[1].pawnZones[0] = placed(card('P_Solstice_Sentinel', 1)); });
    act(() => game.actions.activateOnField(0, 'pawn', 0));
    act(() => game.actions.handleHandSelection(0));
    expect(game.gameState!.players[0].hand).toHaveLength(1);
    act(() => game.actions.resolveEffect(beast, { playerIndex: 1, type: 'pawn', index: 0 }));
    act(() => vi.advanceTimersByTime(500));
    expect(game.gameState!.players[0].hand).toHaveLength(0);
    const contract = card('A_Scripture_Of_Faith'), patron = card('P_Patron_Of_Judgement');
    const handMaterial = { ...card('P_Solstice_Sentinel'), level: 4 as const }, fieldMaterial = { ...card('P_High_King'), level: 6 as const };
    setup(s => {
        s.players[0].hand = [contract, handMaterial]; s.players[0].reserve = [patron];
        s.players[0].pawnZones = Array.from({ length: 5 }, (_, i) => placed(i === 2 ? fieldMaterial : card('P_Solstice_Sentinel')));
    });
    act(() => game.actions.handleActionFromHand(contract, 'activate', 0));
    act(() => vi.advanceTimersByTime(1000));
    expect(game.state.levelTributeReq).not.toBeNull();
    act(() => game.actions.handleLevelTribute([handMaterial.instanceId, fieldMaterial.instanceId]));
    expect(game.gameState!.players[0].discard).toEqual([]);
    act(() => game.actions.handleReserveSelection(0));
    act(() => game.actions.handlePawnPlacement(2, Position.DEFENSE));
    act(() => vi.advanceTimersByTime(500));
    expect(game.gameState!.players[0].pawnZones[2]).toMatchObject({ card: { instanceId: patron.instanceId }, position: Position.DEFENSE });
    expect(game.gameState!.players[0].discard).toHaveLength(3);
    act(() => root.unmount());
    act(() => { root = create(<React.StrictMode><Harness againstAI /></React.StrictMode>); });
    const troubled = card('C_Troubled_Choice'), first = card('P_Solstice_Sentinel'), second = card('P_High_King');
    setup(s => {
        s.players[0].actionZones[0] = { ...placed(troubled), position: Position.HIDDEN };
        s.players[0].pawnZones[0] = placed(first);
        s.players[0].pawnZones[1] = { ...placed(second), position: Position.HIDDEN };
        expect(effectChoices(s, troubled, 'activate')).toEqual([]);
        s.players[0].pawnZones[1] = placed(second);
    });
    act(() => game.actions.activateOnField(0, 'action', 0));
    act(() => game.actions.resolveEffect(troubled, { playerIndex: 0, type: 'pawn', index: 0 }));
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0);
    act(() => game.actions.resolveEffect(troubled, { playerIndex: 0, type: 'pawn', index: 1 }));
    random.mockRestore();
    act(() => vi.advanceTimersByTime(500));
    expect(game.gameState!.players[0].discard).toEqual(expect.arrayContaining([first, troubled]));
    expect(game.gameState!.players[0].pawnZones[1]?.card.atk).toBe(second.atk * 2);
});
