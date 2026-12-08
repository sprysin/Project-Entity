import { useEffect } from 'react';
import { playSound } from '../audio';
import type { GameState } from '../types';

export function useOpeningCoinSound(stage: NonNullable<GameState['openingCoin']>['stage'] | undefined, duelId?: string) {
    useEffect(() => {
        if (!stage) return;
        // Deferring playback lets cleanup cancel the discarded Strict Mode effect.
        const timer = setTimeout(() => playSound('draw-tick'), 0);
        return () => clearTimeout(timer);
    }, [stage, duelId]);
}
