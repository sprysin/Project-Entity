import { useState } from 'react';
import rainDance from '../../cards/actions/r/RainDance';
import arcAngelCosine from '../../cards/pawns/a/ArcAngelCosine';
import arcAngelSine from '../../cards/pawns/a/ArcAngelSine';
import arcAngelTangent from '../../cards/pawns/a/ArcAngelTangent';
import quickstrikeSerpent from '../../cards/pawns/q/QuickstrikeSerpent';
import snowBearCub from '../../cards/pawns/s/SnowBearCub';
import solsticeSentinel from '../../cards/pawns/s/SolsticeSentinel';
import thunderCracken from '../../cards/pawns/t/ThunderCracken';
import voidArchMagnis from '../../cards/pawns/v/VoidArchMagnis';
import { createGame } from '../../game/engine';
import { Phase, Position, type Card } from '../../types';
import DuelPreview from './DuelPreview';
import './Settings.css';

const scenarios = [
  { title: 'Tribute Summon', hand: [voidArchMagnis[0].cardData], field: [solsticeSentinel[0].cardData, solsticeSentinel[0].cardData], reserve: [] },
  { title: 'Vassal Summon', hand: [rainDance[0].cardData], field: [snowBearCub[0].cardData, quickstrikeSerpent[0].cardData], reserve: [thunderCracken[0].cardData] },
  { title: 'Merge Summon', hand: [], field: [arcAngelCosine[0].cardData, arcAngelSine[0].cardData], reserve: [arcAngelTangent[0].cardData] },
];

function createDemo({ hand, field, reserve }: typeof scenarios[number]) {
  const ownerId = 'guide';
  let instance = 0;
  const addCard = (card: Omit<Card, 'instanceId' | 'ownerId'>): Card => ({
    ...card, ownerId, instanceId: `guide-summon-${++instance}`,
  });
  const game = createGame([
    { id: ownerId, name: 'Sample player', deck: hand.map(addCard), reserve: reserve.map(addCard) },
    { id: 'guide-opponent', name: 'Sample opponent', deck: [] },
  ]);
  field.forEach((card, index) => {
    game.players[0].pawnZones[index * 4] = {
      card: addCard(card), position: Position.ATTACK, hasAttacked: false,
      hasChangedPosition: false, summonedTurn: 1, isSetTurn: false,
    };
  });
  game.currentPhase = Phase.MAIN1;
  return game;
}

export default function SummonAnimationExamples() {
  const [selected, setSelected] = useState(0);
  const scenario = scenarios[selected];
  return <div className="style-guide__summon-examples">
    <div className="settings-tabs" role="tablist" aria-label="Summon Animations">
      {scenarios.map(({ title }, index) => <button key={title} type="button" role="tab" id={`summon-tab-${index}`}
        aria-selected={index === selected} aria-controls="summon-example" tabIndex={index === selected ? 0 : -1}
        data-sound="select" onClick={() => setSelected(index)} onKeyDown={event => {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? scenarios.length - 1
            : event.key === 'ArrowLeft' ? (index + scenarios.length - 1) % scenarios.length
            : event.key === 'ArrowRight' ? (index + 1) % scenarios.length : null;
          if (next === null) return;
          event.preventDefault();
          setSelected(next);
          document.getElementById(`summon-tab-${next}`)?.focus();
        }}>{title}</button>)}
    </div>
    <div key={scenario.title} id="summon-example" role="tabpanel" aria-labelledby={`summon-tab-${selected}`}>
      <DuelPreview title={scenario.title} createInitialState={() => createDemo(scenario)} />
    </div>
  </div>;
}
