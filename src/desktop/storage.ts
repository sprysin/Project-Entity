import { BaseDirectory, exists, mkdir, readTextFile, rename, writeTextFile } from '@tauri-apps/plugin-fs';
import { isDeckInPool, parseDeck, SavedDeck } from '../decks';
import { cardRegistry } from '../cards/CardRegistry';
import { isReservePawn } from '../game/cardHelpers';
import { ActivationPopupMode, GameState } from '../types';
import { DuelStats, emptyDuelStats, getDuelReport } from '../game/duelReport';
import starterDeck from '../data/starter-deck.json';
import { merchantStock, sellableCopies, type SinglePurchases } from '../shop/merchant';
import { cardPrice, parseSavedRun } from '../game/expedition';
import { draftPool } from '../game/draftDuel';

export interface AccountStatistics extends DuelStats {
  trackedSince: string;
  wins: number;
  losses: number;
  draws: number;
  highestDuelScore: number;
  mostDamageInDuel: number;
}
const emptyStatistics = (): AccountStatistics => ({
  ...emptyDuelStats(), trackedSince: new Date().toISOString(),
  wins: 0, losses: 0, draws: 0, highestDuelScore: 0, mostDamageInDuel: 0,
});

function parseStatistics(raw: unknown): AccountStatistics {
  const defaults = emptyStatistics();
  if (raw === undefined) return defaults;
  const stats = raw as AccountStatistics;
  if (!stats || typeof stats.trackedSince !== 'string' || !Number.isFinite(Date.parse(stats.trackedSince)) ||
      (Object.keys(defaults) as (keyof AccountStatistics)[]).some(key => key !== 'trackedSince' &&
        (!Number.isSafeInteger(stats[key]) || stats[key] < 0))) throw new Error('Invalid account statistics in save file.');
  return { ...stats };
}

export interface SaveData {
  version: 1;
  decks: SavedDeck[];
  collection: Pick<SavedDeck, 'cards' | 'reserve'>;
  account: { totalXp: number; lastDuelId: string | null; statistics: AccountStatistics };
  /** Campaign cards are earned separately from the free card pool. */
  /** `run` is a saved Expedition (see `serializeRun`); Campaign resumes it while present. */
  campaign: { glint: number; expeditionVictories: number; collection: Pick<SavedDeck, 'cards' | 'reserve'>; decks: SavedDeck[]; run: unknown; purchases?: SinglePurchases };
  settings: { activationPopupMode: ActivationPopupMode; username: string; profileImage: string | null; volume: number; fannedOutPiles: boolean; artGlow: boolean };
}
function newCampaign(): SaveData['campaign'] {
  const deck = parseDeck({ ...starterDeck, id: 'campaign-deck' });
  return { glint: 0, expeditionVictories: 0, collection: { cards: deck.cards, reserve: deck.reserve ?? [] }, decks: [deck], run: null };
}
const empty = (): SaveData => ({ version: 1, decks: [], collection: { cards: [], reserve: [] }, account: { totalXp: 0, lastDuelId: null, statistics: emptyStatistics() }, campaign: newCampaign(), settings: { activationPopupMode: 'auto', username: 'Player 1', profileImage: null, volume: 80, fannedOutPiles: false, artGlow: true } });

function collectionFromDecks(decks: SavedDeck[]): SaveData['collection'] {
  const pool: SaveData['collection'] = { cards: [], reserve: [] };
  for (const pile of ['cards', 'reserve'] as const) {
    const quantities = new Map<string, number>();
    for (const deck of decks) for (const entry of deck[pile] ?? []) {
      quantities.set(entry.cardId, Math.max(quantities.get(entry.cardId) ?? 0, entry.quantity));
    }
    pool[pile] = [...quantities].map(([cardId, quantity]) => ({ cardId, quantity }));
  }
  return pool;
}

// Version 0 used an unversioned deck array. Keep excess copies editable on migration.
export function migrateSave(raw: unknown, onCardPoolChange?: () => void): SaveData {
  const data = (Array.isArray(raw) ? { ...empty(), decks: raw, collection: undefined } : raw) as SaveData & {
    settings: { activationPopupsEnabled?: boolean };
    campaign: { deck?: SavedDeck };
  };
  if (!data || data.version !== 1 || !Array.isArray(data.decks) ||
      !data.settings || data.settings.activationPopupMode === undefined && typeof data.settings.activationPopupsEnabled !== 'boolean') throw new Error('Unsupported or damaged save file. Your existing file has been preserved.');
  const activationPopupMode = data.settings.activationPopupMode === undefined ? (data.settings.activationPopupsEnabled ? 'on' : 'off') : data.settings.activationPopupMode;
  if (!['off', 'auto', 'on'].includes(activationPopupMode)) throw new Error('Invalid settings in save file.');
  const decks = data.decks.map(deck => {
    const parsed = parseDeck(deck, false, !!onCardPoolChange);
    if (parsed.cards.length !== deck.cards.length || parsed.reserve?.length !== deck.reserve?.length) onCardPoolChange?.();
    return parsed;
  });
  if (new Set(decks.map(deck => deck.id)).size !== decks.length) throw new Error('Duplicate deck IDs in save file.');
  const username = data.settings.username ?? 'Player 1';
  const profileImage = data.settings.profileImage ?? null;
  const volume = data.settings.volume ?? 80;
  const fannedOutPiles = data.settings.fannedOutPiles ?? false;
  const artGlow = data.settings.artGlow ?? true;
  if (typeof username !== 'string' || !username.trim() || username.trim().length > 24 ||
      (profileImage !== null && (typeof profileImage !== 'string' || profileImage.length > 1_500_000 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(profileImage))) ||
      typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 100 ||
      typeof fannedOutPiles !== 'boolean' || typeof artGlow !== 'boolean') throw new Error('Invalid settings in save file.');
  const account = data.account === undefined ? empty().account : data.account;
  if (!account || !Number.isSafeInteger(account.totalXp) || account.totalXp < 0 ||
      account.lastDuelId !== null && (typeof account.lastDuelId !== 'string' || !account.lastDuelId || account.lastDuelId.length > 128)) throw new Error('Invalid account progress in save file.');
  const parseOwned = (deck: SavedDeck | undefined) => {
    if (!deck || !Array.isArray(deck.cards)) throw new Error('Invalid card collection in save file.');
    const parsed = parseDeck(deck, false, !!onCardPoolChange);
    if (parsed.cards.length !== deck.cards.length || parsed.reserve?.length !== deck.reserve?.length) onCardPoolChange?.();
    return parsed;
  };
  const parsePool = (pool: SaveData['collection']) => {
    const parsed = parseOwned({ ...pool, version: 1, id: 'collection', name: 'Collection' });
    return { cards: parsed.cards, reserve: parsed.reserve ?? [] };
  };
  const collection = data.collection === undefined ? collectionFromDecks(decks) : parsePool(data.collection);
  let campaign = newCampaign();
  if (data.campaign !== undefined) {
    if (!data.campaign || !Number.isSafeInteger(data.campaign.glint) || data.campaign.glint < 0) throw new Error('Invalid campaign progress in save file.');
    const savedDecks = data.campaign.decks === undefined ? [data.campaign.deck] : data.campaign.decks;
    if (!Array.isArray(savedDecks)) throw new Error('Invalid campaign deck library in save file.');
    const campaignDecks = savedDecks.map(parseOwned);
    if (new Set(campaignDecks.map(deck => deck.id)).size !== campaignDecks.length) throw new Error('Duplicate campaign deck IDs in save file.');
    const purchases = data.campaign.purchases;
    const expeditionVictories = data.campaign.expeditionVictories ?? 0;
    if (!Number.isSafeInteger(expeditionVictories) || expeditionVictories < 0) throw new Error('Invalid Expedition victories in save file.');
    campaign = {
      purchases: purchases && Number.isSafeInteger(purchases.expiresAt) && Array.isArray(purchases.ids)
        && purchases.ids.every(id => typeof id === 'string') ? purchases : undefined,
      glint: data.campaign.glint, expeditionVictories, collection: parsePool(data.campaign.collection), decks: campaignDecks,
      // A damaged run save is dropped rather than blocking the rest of the save.
      run: parseSavedRun(data.campaign.run) ? data.campaign.run : null,
    };
  }
  return { version: 1, decks, collection, account: { ...account, statistics: parseStatistics(account.statistics) }, campaign, settings: { activationPopupMode, username: username.trim(), profileImage, volume, fannedOutPiles, artGlow } };
}

// Hot-swapping this module would reset the loaded save to an empty, unloaded one; reload the app instead.
import.meta.hot?.accept(() => location.reload());
let current = empty();
let ready = false;
let browserPreview = false;
let cardPoolChanged = false;
let writes: Promise<void> = Promise.resolve();
let pendingWrite: Promise<void> = Promise.resolve();
const options = { baseDir: BaseDirectory.AppData };
function starterSave(): SaveData {
  const deck = parseDeck({ ...starterDeck, id: crypto.randomUUID(), starter: true });
  return { ...empty(), decks: [deck], collection: collectionFromDecks([deck]) };
}

export function initializeBrowserPreview() {
  browserPreview = true;
  current = starterSave();
  ready = true;
}

export async function initializeStorage() {
  browserPreview = false;
  ready = false;
  cardPoolChanged = false;
  await mkdir('', { ...options, recursive: true });
  const hasSave = await exists('save.json', options);
  if (hasSave) current = migrateSave(JSON.parse(await readTextFile('save.json', options)), () => { cardPoolChanged = true; });
  else current = starterSave();
  ready = true;
  if (!hasSave) await update(previous => ({ ...previous }));
}
export const getSavedDecks = () => structuredClone(current.decks);
export const getCollection = () => structuredClone(current.collection);
export const hasCardPoolChanges = () => cardPoolChanged;
export const getActivationPopupMode = () => current.settings.activationPopupMode;
export const getSettings = () => ({ ...current.settings });
export const getAccount = () => structuredClone(current.account);
export const getCampaign = () => structuredClone(current.campaign);

/** The queued save deduplicates StrictMode, rerenders, and retries atomically. */
export async function awardDuelXp(state: GameState, playerIndex = 0, winnerIndex?: number) {
  const report = getDuelReport(state, playerIndex, winnerIndex);
  if (!report.completed || !state.duelId) return { beforeXp: current.account.totalXp, afterXp: current.account.totalXp, xp: 0 };
  const duelId = state.duelId;
  const xp = report.xp;
  let afterXp = 0;
  await update(previous => {
    afterXp = previous.account.totalXp;
    if (previous.account.lastDuelId === duelId) return previous;
    afterXp += xp;
    if (!Number.isSafeInteger(afterXp) || !Number.isSafeInteger(xp) || xp < 0) throw new Error('Invalid duel XP.');
    const statistics = { ...previous.account.statistics };
    statistics[state.isDraw ? 'draws' : report.won ? 'wins' : 'losses'] += 1;
    for (const key of Object.keys(emptyDuelStats()) as (keyof DuelStats)[]) {
      statistics[key] += state.duelStats?.[playerIndex][key] ?? 0;
    }
    const damage = report.rows.filter(row => row.id === 'battleDamage' || row.id === 'effectDamage')
      .reduce((total, row) => total + row.count, 0);
    statistics.highestDuelScore = Math.max(statistics.highestDuelScore, report.total);
    statistics.mostDamageInDuel = Math.max(statistics.mostDamageInDuel, damage);
    return { ...previous, account: { totalXp: afterXp, lastDuelId: duelId, statistics: parseStatistics(statistics) } };
  });
  return { beforeXp: afterXp - xp, afterXp, xp };
}
export const saveSettings = (settings: Pick<SaveData['settings'], 'username' | 'volume' | 'fannedOutPiles' | 'artGlow'>) => {
  const validated = migrateSave({ ...current, settings: { ...current.settings, ...settings } }).settings;
  return update(previous => ({ ...previous, settings: { ...previous.settings, username: validated.username, volume: validated.volume, fannedOutPiles: validated.fannedOutPiles, artGlow: validated.artGlow } }));
};
export const saveProfile = (profile: Pick<SaveData['settings'], 'username' | 'profileImage'>) => {
  const validated = migrateSave({ ...current, settings: { ...current.settings, ...profile } }).settings;
  return update(previous => ({ ...previous, settings: { ...previous.settings, username: validated.username, profileImage: validated.profileImage } }));
};

export const resetAccount = () => update(previous => ({
  ...previous,
  account: { totalXp: 0, lastDuelId: previous.account.lastDuelId, statistics: emptyStatistics() },
}));

// Serialize writes and replace only after the complete temporary file is written.
function update(change: (previous: SaveData) => SaveData): Promise<void> {
  const job = writes.then(async () => {
    if (!ready) throw new Error('Save storage has not loaded.');
    const next = change(current);
    if (next === current) return;
    if (!browserPreview) {
      await writeTextFile('save.json.tmp', JSON.stringify(next, null, 2), options);
      await rename('save.json.tmp', 'save.json', { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData });
    }
    current = next;
  });
  writes = job.catch(() => {});
  pendingWrite = job;
  return job;
}
export const saveDeckLibrary = (decks: SavedDeck[]) => {
  const snapshot = migrateSave({ version: 1, decks, settings: current.settings }).decks;
  return update(previous => ({ ...previous, decks: snapshot }));
};
export const saveActivationPopupMode = (mode: ActivationPopupMode) => {
  const activationPopupMode = migrateSave({ ...current, settings: { ...current.settings, activationPopupMode: mode } }).settings.activationPopupMode;
  return update(previous => ({ ...previous, settings: { ...previous.settings, activationPopupMode } }));
};
export const saveCampaignDeckLibrary = (decks: SavedDeck[]) => {
  const snapshot = decks.map(deck => parseDeck(deck, false));
  if (new Set(snapshot.map(deck => deck.id)).size !== snapshot.length) throw new Error('Duplicate campaign deck IDs.');
  return update(previous => ({ ...previous, campaign: { ...previous.campaign, decks: snapshot } }));
};
export const saveExpeditionDeck = (deck: SavedDeck, overwrite: boolean) => {
  const parsed = parseDeck(deck);
  return update(previous => {
    const { campaign } = previous;
    const target = campaign.decks.find(item => item.id === parsed.id);
    if (overwrite !== Boolean(target) || !isDeckInPool(parsed, draftPool(campaign.collection, []))) {
      throw new Error('Could not save the deck.');
    }
    const decks = overwrite
      ? campaign.decks.map(item => item.id === parsed.id ? { ...parsed, name: item.name, starter: item.starter } : item)
      : [parsed, ...campaign.decks];
    return { ...previous, campaign: { ...campaign, decks } };
  });
};
/** Adds or spends Glint and adds earned cards in one write; never allows a negative balance. */
export const changeCampaign = (glint: number, cardIds: readonly string[] = []) => update(previous => withRewards(previous, glint, cardIds));
export const buySingle = (id: string, expiresAt: number) => update(previous => {
  const stock = merchantStock(Date.now());
  const card = stock.singles.find(card => card.id === id);
  const purchases = previous.campaign.purchases;
  const ids = purchases?.expiresAt === expiresAt ? purchases.ids : [];
  if (!card || stock.expiresAt !== expiresAt || ids.includes(id)) {
    throw new Error('This slot has rotated. Choose a pack from the new lineup.');
  }
  const next = withRewards(previous, -cardPrice(card), [id]);
  next.campaign.purchases = { expiresAt, ids: [...ids, id] };
  return next;
});

export const sellCampaignCard = (id: string) => update(previous => {
  const card = cardRegistry.getCard(id);
  if (!card) throw new Error(`Unknown card ${id}.`);
  const next = withRewards(previous, cardPrice(card) / 2, []);
  const { collection } = next.campaign;
  const pile = isReservePawn(card) ? collection.reserve : collection.cards;
  const entry = pile?.find(item => item.cardId === id);
  if (!pile || !entry || !sellableCopies(id, entry.quantity)) throw new Error('Invalid card collection in save file.');
  if (--entry.quantity === 0) pile.splice(pile.indexOf(entry), 1);
  return next;
});

export const saveExpeditionRun = (run: unknown) => update(previous => ({ ...previous, campaign: { ...previous.campaign, run } }));
/** Rewards and clearing the run save share one write, so a resumed run can never pay out twice. */
export const finishExpedition = (glint: number, cardIds: readonly string[], victory: boolean) => update(previous => {
  const next = withRewards(previous, glint, cardIds);
  return { ...next, campaign: { ...next.campaign, run: null, expeditionVictories: next.campaign.expeditionVictories + Number(victory) } };
});
function withRewards(previous: SaveData, glint: number, cardIds: readonly string[]): SaveData {
  const balance = previous.campaign.glint + glint;
  if (!Number.isSafeInteger(balance) || balance < 0) throw new Error('Not enough Glint.');
  const collection = structuredClone(previous.campaign.collection);
  for (const cardId of cardIds) {
    const card = cardRegistry.getCard(cardId);
    if (!card) throw new Error(`Unknown card ${cardId}.`);
    const pile = isReservePawn(card) ? collection.reserve ??= [] : collection.cards;
    const entry = pile.find(value => value.cardId === cardId);
    // Saved quantities are capped; copies past the deck limit have no use.
    if (entry) entry.quantity = Math.min(999, entry.quantity + 1);
    else pile.push({ cardId, quantity: 1 });
  }
  return { ...previous, campaign: { ...previous.campaign, glint: balance, collection } };
}
export const flushSaves = () => pendingWrite;
