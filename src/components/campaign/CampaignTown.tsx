import { seeded } from '../../seeded';
import React, { useEffect, useRef, useState } from 'react';
import './CampaignTown.css';

export type TownStopId = 'merchant' | 'deck' | 'expeditions' | 'collection' | 'entities';
export type TownStop = { id: TownStopId; label: string; detail?: string; open?: () => void };

type Vars = Record<string, number | string>;
const vars = (values: Vars) => values as React.CSSProperties;

/** A block standing on the plaza, measured in tiles. Only the faces the camera sees are drawn. */
function Box({ x = 0, y = 0, z = 0, w, d, h, className = '', top, south, west }: {
  x?: number; y?: number; z?: number; w: number; d: number; h: number; className?: string;
  top?: React.ReactNode; south?: React.ReactNode; west?: React.ReactNode;
}) {
  return <span className={`town-box ${className}`} style={vars({ '--x': x, '--y': y, '--z': z, '--w': w, '--d': d, '--h': h })}>
    <span className="town-box__top">{top}</span>
    <span className="town-box__south">{south}</span>
    <span className="town-box__west">{west}</span>
  </span>;
}
/** A band of glass floors on a face, inset from the top and bottom (fractions of the face height).
 *  `lit` picks which offices are lit; `kind` changes the glazing. */
const Windows = ({ top = .1, bottom = .08, lit = 'a', kind }: { top?: number; bottom?: number; lit?: 'a' | 'b' | 'none'; kind?: 'curtain' }) =>
  <span className={`town-windows town-windows--${lit}${kind ? ` town-windows--${kind}` : ''}`} style={vars({ '--wt': top, '--wb': bottom })} />;

type Lot = { x: number; y: number; w: number; d: number; door: 'south' | 'west' | 'corner'; roof: number; stand: [number, number] };
// Lots sit on whole tiles. The two edges mirror each other across the Expeditions corner, one tile apart.
// `roof` is the height the sign hangs from; `stand` is the tile centre the player walks to.
const LOTS: Record<TownStopId, Lot> = {
  merchant: { x: 0, y: 0, w: 3, d: 2, door: 'south', roof: 2.85, stand: [1.5, 2.5] },
  deck: { x: 4, y: 0, w: 2, d: 2, door: 'south', roof: 3.96, stand: [4.5, 2.5] },
  expeditions: { x: 7, y: 0, w: 3, d: 3, door: 'corner', roof: 5.41, stand: [6.5, 3.5] },
  collection: { x: 8, y: 4, w: 2, d: 2, door: 'west', roof: 3.96, stand: [7.5, 5.5] },
  entities: { x: 8, y: 7, w: 2, d: 3, door: 'west', roof: 2.85, stand: [7.5, 8.5] },
};
const START = { x: 3.5, y: 6.5 };
const WALK_MS = 720;

function BuildingArt({ id }: { id: TownStopId }) {
  switch (id) {
    case 'merchant': return <>
      <Box w={3} d={2} h={1.3} className="town-box--cornice"
        south={<><Windows top={.1} bottom={.58} lit="a" /><span className="town-door town-door--shopfront" /></>}
        west={<Windows lit="b" />} />
      <Box x={.15} y={1.9} z={.58} w={2.7} d={.49} h={.1} className="town-box--awning" />
    </>;
    case 'deck': return <>
      <Box w={2} d={2} h={1.35} className="town-box--cornice"
        south={<><Windows bottom={.6} lit="b" /><span className="town-door town-door--double" /></>}
        west={<Windows lit="a" />} />
      <Box z={1.35} w={2} d={2} h={.4} className="town-box--deck" />
      <Box x={.09} y={.09} z={1.75} w={1.82} d={1.82} h={.4} className="town-box--deck" />
      <Box x={.18} y={.18} z={2.15} w={1.64} d={1.64} h={.4} className="town-box--deck" />
    </>;
    case 'expeditions': return <>
      {/* A stepped skyscraper: a podium with the lift gates, two curtain-glass tiers edged in gold neon, a crown and a spire. */}
      <Box w={3} d={3} h={1} className="town-box--podium" south={<span className="town-gate" />} west={<span className="town-gate" />} />
      <Box x={.3} y={.3} z={1} w={2.4} d={2.4} h={2.5} className="town-box--neon"
        south={<Windows top={.04} bottom={.03} lit="a" kind="curtain" />} west={<Windows top={.04} bottom={.03} lit="b" kind="curtain" />} />
      <Box x={.6} y={.6} z={3.5} w={1.8} d={1.8} h={1} className="town-box--neon"
        south={<Windows top={.08} bottom={.06} lit="b" kind="curtain" />} west={<Windows top={.08} bottom={.06} lit="a" kind="curtain" />} />
      <Box x={.9} y={.9} z={4.5} w={1.2} d={1.2} h={.35} className="town-box--crown" />
      <Box x={1.46} y={1.46} z={4.85} w={.08} d={.08} h={.45} className="town-box--mast" />
    </>;
    case 'collection': return <>
      <Box w={2} d={2} h={1.45} className="town-box--archive"
        west={<span className="town-door town-door--vault" />} />
      <Box x={.12} y={.12} z={1.45} w={1.76} d={1.76} h={.74}
        south={<Windows lit="a" kind="curtain" />} west={<Windows lit="b" kind="curtain" />} />
      <Box x={.04} y={.04} z={2.19} w={1.92} d={1.92} h={.28} className="town-box--cornice" />
    </>;
    case 'entities': return <>
      <Box w={2} d={3} h={1.5} className="town-box--cornice" south={<Windows lit="none" />}
        west={<><Windows bottom={.5} lit="none" /><span className="town-door town-door--shutter" /></>} />
      <Box x={.15} y={.15} z={1.5} w={1.7} d={2.7} h={.12} className="town-box--parapet" />
    </>;
  }
}

/** The Campaign hub as an isometric plaza. The player crosses the square to a door before it opens. */
export default function CampaignTown({ stops, returningFrom }: { stops: TownStop[]; returningFrom: TownStopId | null }) {
  const [player, setPlayer] = useState(() => {
    const [x, y] = returningFrom ? LOTS[returningFrom].stand : [START.x, START.y];
    return { x, y, walking: false };
  });
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function visit(stop: TownStop) {
    if (!stop.open || timer.current) return;
    const open = stop.open;
    const [x, y] = LOTS[stop.id].stand;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setPlayer({ x, y, walking: false }); open(); return; }
    setPlayer({ x, y, walking: true });
    timer.current = window.setTimeout(open, WALK_MS);
  }

  return <div className="town-world">
    <Box x={-.25} y={-.25} w={10.5} d={10.5} h={.45} z={-.45} className="town-box--plaza" />
    {stops.map(stop => {
      const lot = LOTS[stop.id];
      return <button key={stop.id} type="button" data-sound="select"
        className={`town-building town-building--${stop.id}`} style={vars({ '--x': lot.x, '--y': lot.y, '--w': lot.w, '--d': lot.d })}
        disabled={!stop.open} aria-disabled={player.walking || undefined} onClick={() => visit(stop)}>
        <span className={`town-pool town-pool--${lot.door}`} aria-hidden="true" />
        <BuildingArt id={stop.id} />
        <span className="town-signpost" style={vars({ '--x': lot.w / 2, '--y': lot.d / 2, '--z': lot.roof })}>
          <span className="town-sign">
            {stop.label}
            {stop.detail && <span className="town-sign__detail">{stop.detail}</span>}
          </span>
          {stop.id === 'expeditions' && <span className="town-beacon__diamond" />}
        </span>
      </button>;
    })}
    <span className={`town-player${player.walking ? ' town-player--walking' : ''}`} aria-hidden="true"
      style={vars({ '--px': player.x, '--py': player.y })}><span className="town-piece" /></span>
  </div>;
}

const CITY_W = 2400, CITY_H = 600, PANE_X = 10, PANE_Y = 14;
/** Three rows of distant towers. Most windows are dark glass or off; pale lit ones are uncommon and gold ones rarest. */
function buildCity() {
  const random = seeded(7);
  const step = (min: number, max: number, unit: number) => min + unit * Math.floor(random() * ((max - min) / unit + 1));
  const rect = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
  return [[300, 560], [180, 420], [90, 260]].map(([low, high], layer) => {
    const paths = { tower: '', shade: '', glass: '', pale: '', gold: '' };
    for (let x = -20 - step(0, 60, 10); x < CITY_W; x += 0) {
      const width = step(40, 130, PANE_X);
      const height = step(low, high, PANE_Y);
      const top = CITY_H - height;
      paths.tower += rect(x, top, width, height);
      paths.shade += rect(x + Math.round(width * .62), top, width - Math.round(width * .62), height);
      if (random() < .4) {
        const inset = width > 70 ? 20 : 10;
        const crown = step(28, 70, PANE_Y);
        paths.tower += rect(x + inset, top - crown, width - inset * 2, crown);
      }
      const cols = Math.floor((width - 4) / PANE_X);
      const left = x + (width - cols * PANE_X) / 2 + 2;
      const occupancy = random() * .6; // some towers are busier than others
      for (let y = CITY_H - PANE_Y + 3; y > top + 6; y -= PANE_Y) {
        const floor = occupancy * (random() < .2 ? 2.2 : random() < .5 ? .3 : 1);
        for (let col = 0; col < cols; col++) {
          const roll = random();
          const pane = rect(left + col * PANE_X, y, 6, 8);
          if (roll < .012 * floor) paths.gold += pane;
          else if (roll < .07 * floor) paths.pale += pane;
          else if (roll < .62) paths.glass += pane;
        }
      }
      x += width + step(0, 40, 10) * (layer === 0 ? 0 : 1);
    }
    return paths;
  });
}
const CITY = buildCity();

export function TownSkyline() {
  return <svg className="campaign-town__skyline" viewBox={`0 0 ${CITY_W} ${CITY_H}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    {CITY.map((paths, layer) => <g key={layer} className={`town-city town-city--${layer}`}>
      {Object.entries(paths).map(([part, d]) => <path key={part} className={`town-city__${part}`} d={d} />)}
    </g>)}
  </svg>;
}
