import React from 'react';
import { PACKS } from '../../shop/packs';
import { PackArtwork } from '../shop/PackOpening';
import './DuelModePicker.css';

export default function DuelModePicker({ onDraft, otherLabel, onOther }: {
  onDraft: () => void;
  otherLabel: string;
  onOther: () => void;
}) {
  return <div className="duel-modes">
    <button type="button" className="entity-panel duel-mode" data-sound="select" onClick={onDraft}>
      <span className="duel-mode__title">DRAFT DUEL</span>
      <div className="mode-pack-stage" aria-hidden="true"><div className="mode-pack-orbit">
        {[0, 1].map(copy => <div className="mode-pack-line" key={copy}>
          {PACKS.filter(pack => pack.id !== 'master').map(pack => <div className="mode-pack-line__item" key={pack.id} style={{ '--pack-color': pack.color } as React.CSSProperties}><PackArtwork pack={pack} /></div>)}
        </div>)}
      </div></div>
    </button>
    <button type="button" className="entity-panel duel-mode" data-sound="select" onClick={onOther}>
      <span className="duel-mode__title">{otherLabel}</span>
      <div className="mode-tower-art" aria-hidden="true"><i className="fa-solid fa-chess-rook" /><i className="fa-solid fa-chess-rook" /><i className="fa-solid fa-chess-rook" /></div>
    </button>
  </div>;
}
