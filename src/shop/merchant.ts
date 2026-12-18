import { rarityTiers, rollCardByRarity } from '../cards/rarity';
import { sortedCards } from '../decks';
import { createDraftStarter, draftPool } from '../game/draftDuel';
import { seeded } from '../seeded';
import { CARD_RARITY_TIERS } from '../types';
import { advanceRotation, ROTATION_MS } from './PackLogic';
import { PACKS } from './packs';

export const MIN_PACK_PRICE = 75;
export const MAX_PACK_PRICE = 200;
export type SinglePurchases = { expiresAt: number; ids: string[] };

const starter = draftPool(createDraftStarter(), []);
export const sellableCopies = (id: string, owned: number) => Math.max(0, owned - (starter[id] ?? 0));

// Regenerate the same offers on re-entry without letting free-shop rerolls change Campaign.
export function merchantStock(now: number) {
  const period = Math.floor(now / ROTATION_MS);
  const random = seeded(period);
  const { packIds, expiresAt } = advanceRotation(null, period * ROTATION_MS, random);
  const packs = packIds.map(id => {
    // Alternate odd/even prices to guarantee a change. Weight rolls toward 120.
    const parity = period % 2;
    const low = MIN_PACK_PRICE + 1 - parity;
    const high = MAX_PACK_PRICE - parity;
    const bound = random() < .5 ? low : high;
    const roll = 120 + (bound - 120) * Math.min(random(), random());
    const price = low + 2 * Math.round((roll - low) / 2);
    return { pack: PACKS.find(pack => pack.id === id)!, price };
  });
  const tiers = rarityTiers(sortedCards());
  for (const tier of tiers) {
    if (CARD_RARITY_TIERS[tier.rarity] >= CARD_RARITY_TIERS.Epic) tier.chance /= 4;
  }
  const singles = Array.from({ length: 3 }, () => {
    const card = rollCardByRarity(tiers, random);
    const tier = tiers.find(tier => tier.rarity === card.rarity)!;
    tier.cards.splice(tier.cards.indexOf(card), 1);
    if (!tier.cards.length) tiers.splice(tiers.indexOf(tier), 1);
    return card;
  });
  return { expiresAt, packs, singles };
}
