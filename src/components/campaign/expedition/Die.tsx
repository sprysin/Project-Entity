import { useLayoutEffect, useRef, type CSSProperties } from 'react';

// Opposite faces sum to seven. Rotate the cube back by the selected face's angles.
const faces = [
    { x: 0, y: 0, pips: [5] },
    { x: 0, y: 90, pips: [1, 9] },
    { x: 90, y: 0, pips: [1, 5, 9] },
    { x: -90, y: 0, pips: [1, 3, 7, 9] },
    { x: 0, y: -90, pips: [1, 3, 5, 7, 9] },
    { x: 0, y: 180, pips: [1, 3, 4, 6, 7, 9] },
];

export function Die({ value, turns, tone, micro, spin = 0 }: {
    value: number; turns?: number; tone?: string; micro?: boolean; spin?: 1 | -1 | 0;
}) {
    const face = faces[(value || 1) - 1];
    const spinner = useRef<HTMLSpanElement>(null);
    // The idle spin turns a wrapper, so the throw starts from wherever it stopped instead of jumping.
    useLayoutEffect(() => {
        const element = spinner.current;
        if (!spin || !element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const tilted = 'rotateX(-23deg) rotateY(0deg)';
        const animations = [
            element.animate([{ transform: 'rotateX(0deg) rotateY(0deg)' }, { transform: tilted }], { duration: 600, easing: 'ease-in-out' }),
            element.animate([{ transform: tilted }, { transform: `rotateX(-23deg) rotateY(${spin * 360}deg)` }], { delay: 600, duration: 16000, iterations: Infinity }),
        ];
        return () => {
            const { transform } = getComputedStyle(element);
            animations.forEach(animation => animation.cancel());
            element.animate([{ transform }, { transform: 'none' }], { duration: 760, easing: 'cubic-bezier(.18,.56,.28,1)' });
        };
    }, [spin]);
    return <span className="expedition__die" aria-hidden="true" style={tone ? {
        '--die-tone': tone,
        '--die-light': `color-mix(in srgb, ${tone} 35%, #fff)`,
        '--die-dark': `color-mix(in srgb, ${tone} 55%, #000)`,
        '--die-edge': `color-mix(in srgb, ${tone} 35%, #000)`,
    } as CSSProperties : undefined}>
        <span className="expedition__die-spin" ref={spinner}><span className="expedition__die-cube" style={{ transition: turns ? undefined : 'none', transform: turns === undefined ? undefined : `rotateY(${turns * 360 - face.y}deg) rotateX(${turns * 720 - face.x}deg)` }}>
            {faces.map(({ x, y, pips }) => <span className="expedition__die-face" key={pips.length}
                style={{ transform: `rotateX(${x}deg) rotateY(${y}deg) translateZ(var(--die-depth, 20px))` }}>
                {(micro ? faces[(pips.length - 1) % 3].pips : pips).map(pip => <i key={pip} style={{ gridColumn: (pip - 1) % 3 + 1, gridRow: Math.ceil(pip / 3) }} />)}
            </span>)}
        </span></span>
    </span>;
}

export function DicePreview({ tone, double, micro }: { tone?: string; double?: boolean; micro?: boolean }) {
    return <span className="expedition__dice-display" data-pair={double || undefined}>
        <Die value={micro ? 3 : 5} tone={tone} micro={micro} />
        {double && <Die value={2} tone={tone} />}
    </span>;
}
