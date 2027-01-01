import React, { useEffect, useState } from 'react';
import { sortedCards } from '../../decks';
import { connectionKey, floorSpaces, initialMovement, revealFloor } from '../../game/expedition';
import { PACKS } from '../../shop/packs';
import { CardType } from '../../types';
import { ExpeditionBoard } from '../campaign/expedition/ExpeditionBoard';
import { CardDetail, ScaledCard } from '../cards/CardDetail';
import { PackArtwork } from '../shop/PackOpening';
import './DuelModePicker.css';

const vars = (values: Record<string, string | number>) => values as React.CSSProperties;

/** Featured packs sliding past along a shelf. The one in the middle takes the spotlight. */
function PackLine() {
  return <div className="mode-art mode-packs" aria-hidden="true">
    <span className="mode-packs__shelf" />
    {PACKS.filter(pack => pack.id !== 'master').map((pack, index, packs) =>
      <div className="mode-packs__item" key={pack.id} style={vars({ '--pack-color': pack.color, '--place': index / packs.length })}><PackArtwork pack={pack} /></div>)}
  </div>;
}

// A display-only floor: the piece walks the loop in its middle.
const cells = [...[
  'E.D ?.T.X',
  '  . . .  ',
  '?.T.D.E  ',
  '  .   .  ',
  'S.H.?.T.D',
  '    .   .',
  '  E.D ?..',
].join('')];
const floor = { width: 9, height: 7, cells: cells.join(''), start: 36, mystery: new Set<number>(), spaces: floorSpaces(cells) };
const loop = [20, 21, 22, 23, 24, 33, 42, 41, 40, 39, 38, 29];
const crossed = new Set(loop.map((id, index) => connectionKey(id, loop[(index + 1) % loop.length])));
const explored = { ...revealFloor(floor, initialMovement(floor)), crossed };
const cleared = new Set<number>();

function CampaignBoard() {
  const [walked, setWalked] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setWalked(count => count + 1), 1800);
    return () => window.clearInterval(timer);
  }, []);
  return <div className="mode-art expedition mode-board" aria-hidden="true"><div className="expedition__viewport">
    <ExpeditionBoard run={{ floor, move: { ...explored, position: loop[walked % loop.length] }, cleared }} zoomedOut={false} choices={[]} advance={() => {}} />
  </div></div>;
}

/** Two random Entities facing off, each with its player's deck behind it. */
function DuelClash() {
  const [fighters] = useState(() => {
    const pawns = sortedCards().filter(card => card.type === CardType.PAWN);
    const first = Math.floor(Math.random() * pawns.length);
    const second = (first + 1 + Math.floor(Math.random() * (pawns.length - 1))) % pawns.length;
    return [pawns[first], pawns[second]];
  });
  return <div className="mode-art mode-duel" aria-hidden="true"><div className="mode-duel__center">
    {fighters.map((card, index) => <div className="mode-duel__side" key={card.id} style={vars({ '--way': index ? -1 : 1 })}>
      {[2, 1].map(depth => <div className="mode-duel__card" key={depth} style={vars({ '--depth': depth })}>
        <ScaledCard className="w-full h-full" baseWidth={128}><div className="card-back w-full h-full" /></ScaledCard>
      </div>)}
      <div className="mode-duel__card mode-duel__card--front"><CardDetail card={card} className="card-scale-slot--layout w-full h-full" /></div>
    </div>)}
  </div></div>;
}

const others = {
  campaign: { title: 'CAMPAIGN', Art: CampaignBoard },
  standard: { title: 'STANDARD DUEL', Art: DuelClash },
};

export default function DuelModePicker({ onDraft, other, onOther }: {
  onDraft: () => void;
  other: keyof typeof others;
  onOther: () => void;
}) {
  const { title, Art } = others[other];
  return <div className="duel-modes">
    <button type="button" className="entity-panel duel-mode" data-sound="select" onClick={onOther}>
      <span className="duel-mode__title">{title}</span>
      <Art />
    </button>
    <button type="button" className="entity-panel duel-mode" data-sound="select" onClick={onDraft}>
      <span className="duel-mode__title">DRAFT DUEL</span>
      <PackLine />
    </button>
  </div>;
}
