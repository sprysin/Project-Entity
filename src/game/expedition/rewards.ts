import { openPack } from '../../shop/PackLogic';
import { PACKS } from '../../shop/packs';

const GLINT_PER_SCORE = 1 / 20;
const DUEL_CARD_CHANCE = 0.5;
const DOUBLE_CARD_CHANCE = 0.25;
/** Every card can drop, with the Collector Pack's rarity odds. */
const REWARD_POOL = PACKS.find(pack => pack.id === 'master')!;
export const duelGlint = (score: number) => Math.floor(score * GLINT_PER_SCORE);
export const rewardCards = (count: number, random = Math.random) => openPack(REWARD_POOL, random).slice(0, count).map(card => card.id);
/** A won duel sometimes awards a card, occasionally two. */
export const duelReward = (random = Math.random) =>
    random() < DUEL_CARD_CHANCE ? rewardCards(random() < DOUBLE_CARD_CHANCE ? 2 : 1, random) : [];
export const cardFind = (random = Math.random) => rewardCards(1, random);
