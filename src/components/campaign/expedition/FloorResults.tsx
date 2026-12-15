import { useEffect, useRef, type CSSProperties } from 'react';
import { playSound } from '../../../audio';
import Glint from '../../common/Glint';

export function FloorResults({ floor, lp, cards, duels, rolls, glint, onContinue }: {
    floor: number; lp: number; cards: number; duels: number; rolls: number; glint: number; onContinue: () => void;
}) {
    const heading = useRef<HTMLHeadingElement>(null);
    const clearSoundPlayed = useRef(false);
    useEffect(() => {
        heading.current?.focus();
        if (!clearSoundPlayed.current) {
            clearSoundPlayed.current = true;
            playSound('high-effect');
        }
    }, []);
    const stats = [
        { label: 'Cards obtained', value: cards },
        { label: 'Duels', value: duels },
        { label: 'Dice rolled', value: rolls },
        { label: 'Net LP', value: lp > 0 ? `+${lp}` : lp, lpChange: lp > 0 ? 'gain' : lp < 0 ? 'loss' : undefined },
    ];
    return <main className="duel-result expedition-result" aria-labelledby="expedition-result-title">
        <div className="duel-result-vfx" aria-hidden="true"><div className="duel-result-ring" /><div className="duel-result-sweep" />
            {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>
        <span className="expedition-result__flag expedition-result__flag--top" aria-hidden="true" />
        <span className="expedition-result__flag expedition-result__flag--bottom" aria-hidden="true" />
        <div className="expedition-result__content">
            <header className="expedition-result__heading">
                <p>Floor {floor}</p>
                <h1 id="expedition-result-title" ref={heading} tabIndex={-1}>Cleared</h1>
            </header>
            <div className="expedition-result__board">
                <section className="expedition-result__hero" aria-label="Glint earned">
                    <span>Glint earned</span>
                    <strong><Glint amount={glint} /></strong>
                </section>
                <dl className="expedition-result__stats">
                    {stats.map(({ label, value, lpChange }, index) => <div key={label} style={{ '--i': index } as CSSProperties}>
                        <dt>{label}</dt><dd data-lp-change={lpChange}>{value}</dd>
                    </div>)}
                </dl>
            </div>
            <button type="button" className="expedition-result__continue" data-sound="select" onClick={onContinue}>Continue</button>
        </div>
    </main>;
}
