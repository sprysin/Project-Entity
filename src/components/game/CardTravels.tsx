import type { CSSProperties } from 'react';
import { Attribute } from '../../types';
import type { CardMotion } from '../../hooks/useCardMotion';
import { CardDetail } from '../cards/CardDetail';
import { attributeColors } from '../cards/attributeColors';

export function CardTravels({ motions, origin, scale = 1, onFinish }: {
  motions: CardMotion[];
  origin?: Pick<DOMRect, 'left' | 'top'> | null;
  scale?: number;
  onFinish?: (id: string) => void;
}) {
  return <>
  {motions.map(motion => (
    <div key={motion.id} aria-hidden="true" className={`card-travel ${motion.mergeMaterial ? 'card-travel--merge-material' : ''} ${motion.deckFlipDelay !== undefined ? 'card-travel--deck-insertion' : ''} ${motion.activation ? 'card-travel-activation' : ''}`}
      onAnimationEnd={event => { if (event.target === event.currentTarget && ['card-zone-travel', 'merge-material-travel'].includes(event.animationName)) onFinish?.(motion.id); }}
      style={{
        left: (motion.from.left - (origin?.left ?? 0)) / scale,
        top: (motion.from.top - (origin?.top ?? 0)) / scale,
        width: motion.to.width / scale, height: motion.to.height / scale,
        animationDelay: `${motion.delay ?? 0}ms`, animationDuration: `${motion.duration ?? 490}ms`,
        '--travel-x': `${(motion.to.left - motion.from.left) / scale}px`,
        '--travel-y': `${(motion.to.top - motion.from.top) / scale}px`,
        '--travel-scale-x': motion.from.width / motion.to.width,
        '--travel-scale-y': motion.from.height / motion.to.height,
        '--from-rotation': `${motion.fromRotation}deg`,
        '--to-rotation': `${motion.rotation}deg`,
        '--bomb-flip-delay': `${motion.deckFlipDelay ?? 0}ms`,
        '--material-color': attributeColors[motion.card.attribute ?? Attribute.NORMAL],
        '--merge-duration': `${motion.duration ?? 0}ms`,
      } as CSSProperties}>
      <div className="card-travel-face w-full h-full">
        {motion.deckFlipDelay !== undefined ? <div className="bomb-deck-flip" onAnimationEnd={event => {
          if (event.target === event.currentTarget && event.animationName === 'bomb-deck-flip') onFinish?.(motion.id);
        }}>
          <div className="bomb-deck-flip__front"><CardDetail card={motion.card} className="w-full h-full" /></div>
          <div className="bomb-deck-flip__back card-back" />
        </div> : motion.hidden ? <div className="card-back w-full h-full" /> : <CardDetail card={motion.card} className="w-full h-full" />}
        {motion.mergeMaterial && <span className="merge-material-color" aria-hidden="true" />}
      </div>
    </div>
  ))}
  </>;
}
