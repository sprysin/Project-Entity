import { beforeEach, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), failRename: false }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppData: 14 },
  mkdir: vi.fn(async () => {}),
  exists: vi.fn(async (path: string) => disk.files.has(path)),
  readTextFile: vi.fn(async (path: string) => disk.files.get(path)),
  writeTextFile: vi.fn(async (path: string, value: string) => { disk.files.set(path, value); }),
  rename: vi.fn(async (from: string, to: string) => {
    if (disk.failRename) throw new Error('Disk unavailable');
    disk.files.set(to, disk.files.get(from)!);
    disk.files.delete(from);
  }),
  stat: vi.fn(async () => ({ size: 20 })),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn(), confirm: vi.fn(), message: vi.fn() }));

import { awardDuelXp, changeCampaign, getAccount, getCampaign, getCollection, flushSaves, getSettings, saveProfile, saveSettings, getSavedDecks, hasCardPoolChanges, initializeStorage, migrateSave, saveActivationPopupMode, saveDeckLibrary } from '../src/desktop/storage';
import { createGame } from '../src/game/engine';
import { duelView } from '../src/multiplayer/duelView';
import { cardRegistry } from '../src/cards/CardRegistry';
import { newDeck, deckSize, isDeckPlayable } from '../src/decks';
import { exportDeck, importDeck } from '../src/desktop/files';
import { open, save } from '@tauri-apps/plugin-dialog';
import { stat } from '@tauri-apps/plugin-fs';

beforeEach(async () => {
  vi.clearAllMocks();
  disk.files.clear();
  disk.failRename = false;
  await initializeStorage();
});

it('persists completed duel statistics and XP once with concurrent profile and deck writes', async () => {
  const duel = createGame([{ id: 'p0', name: 'Player', deck: [] }, { id: 'p1', name: 'Opponent', deck: [] }]);
  duel.duelStats![0] = { battleDestructions: 1, actionDestructions: 1, effectDestructions: 1, tributeSummons: 6, vassalSummons: 1, mergeSummons: 1 };
  await awardDuelXp(duel);
  expect(getAccount()).toMatchObject({ totalXp: 0, statistics: { wins: 0, battleDestructions: 0 } });
  duel.damageEvents = [{ card: { ...cardRegistry.getCard('P_Solstice_Sentinel')!, instanceId: 'damage-source', ownerId: 'p0' }, playerIndex: 0, amount: 200, kind: 'battle' }];
  duel.damageEvents.push({ ...duel.damageEvents[0], amount: 100, kind: 'effect' }, { ...duel.damageEvents[0], playerIndex: 1, amount: 900 });
  duel.winner = 'Player'; duel.resultReason = 'lp';
  const deck = newDeck();
  await Promise.all([awardDuelXp(duel), awardDuelXp(duel), saveDeckLibrary([deck]), saveActivationPopupMode('off'), saveSettings({ username: '  Drake  ', volume: 35, fannedOutPiles: true, artGlow: false })]);
  const profileImage = 'data:image/webp;base64,UklGRg==';
  await saveProfile({ username: '  Drake  ', profileImage });
  await initializeStorage();
  expect(getSavedDecks()).toEqual([deck]);
  expect(getSettings()).toEqual({ activationPopupMode: 'off', username: 'Drake', profileImage, volume: 35, fannedOutPiles: true, artGlow: false });
  await awardDuelXp(duel);
  expect(getAccount()).toMatchObject({ totalXp: 169, lastDuelId: duel.duelId, statistics: {
    ...duel.duelStats![0], wins: 1, losses: 0, draws: 0, highestDuelScore: 1695, mostDamageInDuel: 300,
  } });
  duel.duelStats![1].tributeSummons = 2;
  const guestLoss = duelView({ ...duel, duelId: 'loss', damageEvents: [] }, ['Same name', 'Same name'], 1, false);
  await awardDuelXp(guestLoss.game, 1, guestLoss.winnerSeat!);
  await awardDuelXp({ ...duel, duelId: 'draw', isDraw: true, damageEvents: [] });
  await initializeStorage();
  expect(getAccount().statistics).toMatchObject({ wins: 1, losses: 1, draws: 1, tributeSummons: 14, highestDuelScore: 1695, mostDamageInDuel: 300 });
});

it('keeps the previous save and cached state when replacement fails, then supports retry', async () => {
  const [starter] = getSavedDecks();
  const pool = getCollection();
  expect(isDeckPlayable(starter) && deckSize(starter) === 40).toBe(true);
  expect(pool.cards).toEqual(starter.cards);
  await expect(changeCampaign(-1)).rejects.toThrow('Not enough Glint');
  await changeCampaign(30, ['P_Eggolem']);
  await saveDeckLibrary([]);
  await initializeStorage();
  expect(getSavedDecks()).toEqual([]);
  expect(getCampaign().glint).toBe(30);
  expect(getCampaign().collection.cards).toContainEqual({ cardId: 'P_Eggolem', quantity: 1 });
  expect(getCollection()).toEqual(pool);
  const deck = newDeck();
  await saveDeckLibrary([deck]);
  const original = disk.files.get('save.json');
  const duel = { ...createGame([{ id: 'p0', name: 'Player', deck: [] }, { id: 'p1', name: 'Opponent', deck: [] }]), winner: 'Player', resultReason: 'lp' as const };
  disk.failRename = true;
  await expect(awardDuelXp(duel)).rejects.toThrow('Disk unavailable');
  await expect(flushSaves()).rejects.toThrow('Disk unavailable');
  expect(disk.files.get('save.json')).toBe(original);
  expect(getAccount()).toMatchObject({ totalXp: 0, statistics: { wins: 0 } });
  disk.failRename = false;
  await awardDuelXp(duel);
  expect(getAccount()).toMatchObject({ totalXp: 90, statistics: { wins: 1 } });
});

it('migrates legacy arrays and rejects future versions and duplicate IDs', () => {
  const deck = newDeck();
  expect(migrateSave([deck])).toMatchObject({ version: 1, decks: [deck], account: { totalXp: 0, lastDuelId: null, statistics: { wins: 0, losses: 0, draws: 0 } }, settings: { activationPopupMode: 'auto', username: 'Player 1', profileImage: null, volume: 80, fannedOutPiles: false } });
  const legacy = { ...migrateSave([]), account: { totalXp: 137, lastDuelId: 'old-duel' } };
  expect(migrateSave(legacy).account).toMatchObject({ ...legacy.account, statistics: { wins: 0, highestDuelScore: 0, trackedSince: expect.any(String) } });
  expect(() => migrateSave({ ...legacy, account: { ...legacy.account, statistics: { ...getAccount().statistics, wins: -1 } } })).toThrow('Invalid account statistics');
  expect(() => migrateSave({ ...migrateSave([]), account: { totalXp: -1, lastDuelId: null } })).toThrow('Invalid account');
  expect(() => migrateSave({ ...migrateSave([]), campaign: { ...migrateSave([]).campaign, glint: -1 } })).toThrow('Invalid campaign');
  expect(migrateSave({ version: 1, decks: [], settings: { activationPopupsEnabled: false, profileIcon: 'star', blueGreenBoard: true } }).settings).toEqual({ activationPopupMode: 'off', username: 'Player 1', profileImage: null, volume: 80, fannedOutPiles: false, artGlow: true });
  expect(() => migrateSave({ version: 1, decks: [], settings: { activationPopupMode: 'always' } })).toThrow('Invalid settings');
  for (const settings of [{ username: ' ' }, { username: 'x'.repeat(25) }, { profileImage: 'https://example.com/image.png' }, { volume: -1 }, { volume: 101 }, { fannedOutPiles: 'yes' }]) {
    expect(() => migrateSave({ version: 1, decks: [], settings: { activationPopupsEnabled: true, ...settings } })).toThrow('Invalid settings');
  }
  expect(() => migrateSave({ version: 2 })).toThrow('Unsupported');
  expect(() => migrateSave([deck, deck])).toThrow('Duplicate');
  const owned = { ...deck, cards: [{ cardId: 'P_Eggolem', quantity: 2 }] };
  const migrated = migrateSave([owned, { ...owned, id: 'other', cards: [{ cardId: 'P_Eggolem', quantity: 3 }] }]);
  expect(migrated.collection.cards).toEqual([{ cardId: 'P_Eggolem', quantity: 3 }]);
  expect(() => migrateSave({ ...migrated, collection: { cards: [{ cardId: 'P_Eggolem', quantity: -1 }] } })).toThrow();
});

it('recovers changed card pools without overwriting saves, but still rejects damaged saves', async () => {
  const deck = { ...newDeck(), cards: [{ cardId: 'A_On_Common_Ground', quantity: 2 }, { cardId: 'A_Law_Of_The_Normal', quantity: 1 }], reserve: [{ cardId: 'P_Removed', quantity: 3 }] };
  const { decks: [starter], ...campaign } = migrateSave([]).campaign;
  const raw = JSON.stringify({ ...migrateSave([]), decks: [deck], collection: { cards: deck.cards, reserve: deck.reserve }, campaign: { ...campaign, deck: starter, glint: 29 } });
  disk.files.set('save.json', raw);
  await initializeStorage();
  expect({ decks: getSavedDecks(), campaign: getCampaign() }).toEqual({ decks: [{ ...deck, cards: [deck.cards[0]], reserve: [] }], campaign: { ...campaign, decks: [starter], glint: 29 } });
  expect(getCollection()).toEqual({ cards: [deck.cards[0]], reserve: [] });
  expect(hasCardPoolChanges()).toBe(true);
  expect(disk.files.get('save.json')).toBe(raw);
  await saveDeckLibrary([deck]);
  await initializeStorage();
  expect(hasCardPoolChanges()).toBe(false);
  const invalid = { ...deck, cards: [{ cardId: 'A_Removed', quantity: -1 }] };
  disk.files.set('save.json', JSON.stringify([invalid]));
  await expect(initializeStorage()).rejects.toThrow('invalid quantities');
  expect(disk.files.get('save.json')).toBe(JSON.stringify([invalid]));
  disk.files.set('save.json', '{broken');
  await expect(initializeStorage()).rejects.toThrow();
  await expect(saveDeckLibrary([])).rejects.toThrow('has not loaded');
  expect(disk.files.get('save.json')).toBe('{broken');
});

it('round-trips native deck files with a fresh import ID and rejects oversized files', async () => {
  const deck = { ...newDeck(), name: 'My deck' };
  vi.mocked(save).mockResolvedValueOnce('chosen.json');
  expect(await exportDeck(deck)).toBe(true);
  disk.files.set('chosen.json', JSON.stringify({ ...JSON.parse(disk.files.get('chosen.json')!), cards: [{ cardId: 'P_Removed', quantity: 1 }] }));
  vi.mocked(open).mockResolvedValueOnce('chosen.json');
  const imported = await importDeck();
  expect(imported).toMatchObject({ name: deck.name, cards: [] });
  expect(imported!.id).not.toBe(deck.id);
  vi.mocked(open).mockResolvedValueOnce('huge.json');
  vi.mocked(stat).mockResolvedValueOnce({ size: 1024 * 1024 + 1 } as Awaited<ReturnType<typeof stat>>);
  await expect(importDeck()).rejects.toThrow('smaller than 1 MB');
});
