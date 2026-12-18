import { CARD_RARITIES, type CardRarity } from '../types';
import type { CardDefinition } from './CardRegistry';
const RARITY_COLORS: Record<CardRarity, string> = {
  Common: '#e4e2dc', Uncommon: '#32ff7e', Rare: '#29b6ff', Epic: '#c066ff',
  Legendary: '#ffd02e', Mythic: '#30F0DD', Relic: '#ff791f',
};
export const rarityColor = (rarity: CardRarity) => RARITY_COLORS[rarity];

// Conditional chances, checked from highest tier to lowest with a fresh roll.
// The lowest available tier is guaranteed; pool size does not change tier odds.
export const RARITY_ROLL_CHANCES: Record<CardRarity, number> = {
  Common: 1, Uncommon: 0.30, Rare: 0.15, Epic: 0.04,
  Legendary: 0.0075, Mythic: 0.002, Relic: 0.002,
};

export function rarityTiers(cards: readonly CardDefinition[]) {
  return CARD_RARITIES.map(rarity => ({
    rarity, chance: RARITY_ROLL_CHANCES[rarity], cards: cards.filter(card => card.rarity === rarity),
  })).filter(tier => tier.cards.length);
}

export function rollCardByRarity(tiers: ReturnType<typeof rarityTiers>, random: () => number, rarityMultiplier = 1): CardDefinition {
  for (let index = tiers.length - 1; index >= 0; index--) {
    const { chance, cards } = tiers[index];
    if (index === 0 || random() < chance * rarityMultiplier) return cards[Math.floor(random() * cards.length)];
  }
  throw new Error('ERROR: Empty Pool');
}
