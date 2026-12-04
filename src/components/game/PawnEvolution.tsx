import type { CSSProperties } from 'react';
import { EVOLUTION_MS, type EvolutionEffect } from '../../hooks/useCardMotion';
import { CardDetail } from '../cards/CardDetail';
import './PawnEvolution.css';

const embers = [
    [9, -17, -23, 0], [18, 8, -17, 220], [28, -13, -29, 110],
    [39, 15, -21, 330], [49, -9, -33, 40], [57, 14, -25, 180],
    [69, -6, -19, 280], [82, 18, -31, 95], [91, 12, -25, 245],
];

export function PawnEvolution({ effect, rotation }: { effect: EvolutionEffect; rotation: number }) {
    return <div className="pawn-evolution" aria-hidden="true" style={{
        '--evolution-duration': `${EVOLUTION_MS}ms`,
        rotate: `${rotation}deg`,
    } as CSSProperties}>
        <div className="pawn-evolution__material">
            <CardDetail card={effect.material} showOriginalStats className="card-scale-slot--layout w-full h-full" />
        </div>
        <div className="pawn-evolution__ignition" />
        <div className="pawn-evolution__edge">
            <div className="pawn-evolution__heat" />
            <div className="pawn-evolution__cut" />
            {embers.map(([left, x, y, delay]) => <span key={left} className="pawn-evolution__ember" style={{
                left: `${left}%`, '--ember-x': `${x}px`, '--ember-y': `${y}px`, animationDelay: `${delay}ms`,
            } as CSSProperties} />)}
        </div>
        <div className="pawn-evolution__afterglow" />
    </div>;
}
