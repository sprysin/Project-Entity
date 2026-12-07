import React, { useEffect, useRef, useState } from 'react';
import { Card } from '../../types';
import type { ShatterSource } from '../../hooks/useAnimations';
import { CardDetail } from '../cards/CardDetail';

/** The shared in-place flip for card reveals, with optional destruction afterwards. */
export const CardReveal: React.FC<{
    card?: Card;
    revealed: boolean;
    back?: React.ReactNode;
    onDismiss?: () => void;
    onDestroy?: (source: ShatterSource) => void;
}> = ({ card, revealed, back, onDismiss, onDestroy }) => {
    const faceRef = useRef<HTMLDivElement>(null);
    const finishReveal = useRef<() => void>();
    const callbacks = useRef({ onDismiss, onDestroy });
    callbacks.current = { onDismiss, onDestroy };
    const [destroyed, setDestroyed] = useState(false);
    useEffect(() => {
        setDestroyed(false);
        if (!revealed) return;
        const destroyTimer = onDestroy ? setTimeout(() => {
            const face = faceRef.current?.querySelector<HTMLElement>('.card-token');
            if (face) callbacks.current.onDestroy?.({ rect: face.getBoundingClientRect(), cardMarkup: face.innerHTML, rotation: 0, faceDown: false });
            setDestroyed(true);
        }, 1800) : undefined;
        const dismissTimer = setTimeout(() => finishReveal.current?.(), 4200);
        finishReveal.current = () => {
            finishReveal.current = undefined;
            clearTimeout(dismissTimer);
            callbacks.current.onDismiss?.();
        };
        return () => { clearTimeout(destroyTimer); clearTimeout(dismissTimer); finishReveal.current = undefined; };
    }, [card?.instanceId, revealed, !!onDestroy]);
    return <div className={`card-reveal ${revealed ? 'is-revealing' : ''} ${destroyed ? 'invisible' : ''}`}
        onAnimationEnd={event => {
            if (event.target === event.currentTarget && event.animationName === 'card-reveal') finishReveal.current?.();
        }}>
        <div className="card-reveal-face card-reveal-back card-back shadow-2xl">{back}</div>
        <div ref={faceRef} className={`card-reveal-face card-reveal-front rounded shadow-2xl${card ? '' : ' card-back'}`}>
            {card && <CardDetail card={card} className="h-full w-full" />}
        </div>
    </div>;
};
