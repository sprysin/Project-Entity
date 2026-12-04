import { ActivationPopupMode, GameState, Phase } from '../types';

export const activationPopupModes: ActivationPopupMode[] = ['off', 'auto', 'on'];

export const ATTACK_APPROACH_MS = 520;
export const ATTACK_DECLARE_MS = 240;
export const ATTACK_IMPACT_MS = ATTACK_APPROACH_MS + 60;

export function attackStep(action: Extract<NonNullable<GameState['deferredAction']>, { kind: 'attack' }>) {
    return action.strike
        ? { type: 'completeDeferred' as const, delay: ATTACK_IMPACT_MS }
        : { type: 'prepareStrike' as const, delay: action.battleStep ? 80 : ATTACK_DECLARE_MS };
}

export function isAttackStrike(state?: GameState) {
    return state?.deferredAction?.kind === 'attack' && !!state.deferredAction.strike;
}

/** Prompt preference never changes effect legality or suppresses trigger decisions. */
export function shouldPromptResponse(mode: ActivationPopupMode, state: GameState): boolean {
    if (!state.response || state.response.ready || mode === 'off') return false;
    if (mode === 'on') return true;
    if (state.response.battleDamage?.playerIndex === state.response.priority) return true;
    // Older snapshots have no timing; preserve their existing response behavior.
    return !state.response.timing || ['summon', 'attack', 'activation', 'destruction', 'draw'].includes(state.response.timing)
        || state.response.timing === 'phase_exit' && [Phase.MAIN1, Phase.BATTLE, Phase.MAIN2].includes(state.currentPhase)
        || state.response.timing === 'turn_end' && state.response.priority !== state.activePlayerIndex;
}
