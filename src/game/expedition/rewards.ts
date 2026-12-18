import { rarityTiers, rollCardByRarity } from '../../cards/rarity';
import { sortedCards } from '../../decks';

const GLINT_PER_SCORE = 1 / 20;
const DUEL_CARD_CHANCE = 0.5;
const DOUBLE_CARD_CHANCE = 0.25;
const MAX_RARITY_BOOST = 0.30;
const HALF_BOOST_LEVEL = 50;
export const duelGlint = (score: number) => Math.floor(score * GLINT_PER_SCORE);
export function rewardCards(count: number, random = Math.random, rarityMultiplier = 1) {
    const tiers = rarityTiers(sortedCards());
    return Array.from({ length: count }, () => rollCardByRarity(tiers, random, rarityMultiplier).id);
}
/** A won duel sometimes awards a card, occasionally two. */
export function duelReward(level: number, random = Math.random) {
    if (random() >= DUEL_CARD_CHANCE) return [];
    const rarityMultiplier = 1 + MAX_RARITY_BOOST * level / (level + HALF_BOOST_LEVEL);
    return rewardCards(random() < DOUBLE_CARD_CHANCE ? 2 : 1, random, rarityMultiplier);
}
export const cardFind = (random = Math.random) => rewardCards(1, random);
