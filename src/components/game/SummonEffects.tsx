import type { CSSProperties } from 'react';
import { Attribute } from '../../types';
import {
  SUMMON_REVEAL_MS, SUMMON_REVERB_RING_MS, SUMMON_REVERB_RING_STAGGER_MS,
  SUMMON_REVERB_ZONE_MS, SUMMON_REVERB_ZONE_STAGGER_MS, VASSAL_IMPACT_MS, type SummonEffect
} from '../../hooks/useCardMotion';
import { CardDetail } from '../cards/CardDetail';
import { attributeColors } from '../cards/attributeColors';
import './SummonEffects.css';

const summonColor = ({ card }: SummonEffect) => attributeColors[card.attribute ?? Attribute.NORMAL];

export function SummonReverb({ events }: { events: SummonEffect[] }) {
  return <>{events.map(event => <div
    key={event.id}
    className="summon-reverb"
    style={{ '--reverb-color': summonColor(event), '--reverb-slot': event.slot,
      '--reverb-delay': `${event.revealDelay - event.reverbDuration}ms`,
      '--reverb-ring-duration': `${SUMMON_REVERB_RING_MS}ms`,
      '--reverb-ring-stagger': `${SUMMON_REVERB_RING_STAGGER_MS}ms`,
      '--reverb-zone-duration': `${SUMMON_REVERB_ZONE_MS}ms` } as CSSProperties}
    aria-hidden="true"
  >
    <span className="summon-reverb__ring" />
    <span className="summon-reverb__ring summon-reverb__ring--two" />
    <span className="summon-reverb__ring summon-reverb__ring--three" />
    <span className="summon-reverb__zones">{Array.from({ length: 5 }, (_, index) => <span key={index} style={{ '--wave-delay': `${Math.abs(index - event.slot) * SUMMON_REVERB_ZONE_STAGGER_MS}ms` } as CSSProperties} />)}</span>
  </div>)}</>;
}

export function VassalRitual({ event }: { event?: SummonEffect }) {
  if (!event) return null;
  return <div key={event.id} className="vassal-ritual" aria-hidden="true"
    style={{ '--ritual-color': summonColor(event), '--ritual-impact': `${VASSAL_IMPACT_MS}ms` } as CSSProperties}>
    <svg className="vassal-ritual__circle" viewBox="0 0 160 160" fill="none" stroke="currentColor" strokeWidth="1.2">
      <g className="vassal-ritual__inscription">
        <circle className="vassal-ritual__draw" cx="80" cy="80" r="73" pathLength="1" />
        <circle cx="80" cy="80" r="64" strokeDasharray="1 5" strokeWidth="3" />
        <circle cx="80" cy="80" r="55" />
        <path d="M80 25 128 108H32ZM80 135 32 52H128Z" />
        <path d="M80 4V17M80 143V156M4 80H17M143 80H156M26 26 35 35M125 125 134 134M26 134 35 125M125 35 134 26" strokeWidth="2" />
      </g>
      <circle className="vassal-ritual__shockwave" cx="80" cy="80" r="65" strokeWidth="3" />
    </svg>
  </div>;
}

export function SummonReveal({ events }: { events: SummonEffect[] }) {
  return <>{events.map(event => <div key={event.id} className="summon-reveal" aria-hidden="true" style={{
    '--summon-color': summonColor(event), '--summon-delay': `${event.revealDelay}ms`,
    '--summon-duration': `${SUMMON_REVEAL_MS}ms`,
  } as CSSProperties}>
    <div className="summon-reveal__light" />
    <div className="summon-reveal__composition">
      <div className="summon-reveal__radiance">
        <span className="summon-reveal__rays" />
        <span className="summon-reveal__orbit" />
        <span className="summon-reveal__orbit summon-reveal__orbit--outer" />
      </div>
      <div className="summon-reveal__card"><CardDetail card={event.card} className="w-full h-full" showOriginalStats /></div>
      <div className="summon-reveal__name">{event.card.name}</div>
    </div>
  </div>)}</>;
}
