import type React from 'react';
import { MAX_LP, type Run } from '../../../game/expedition';
import Glint from '../../common/Glint';
import { labels } from './labels';
import { JourneyMap, journeyStops } from './JourneyMap';

export function Exfil({ run, viewing, exfilTitle, openDeck, extract, travel, revealedOnFloor, cardButton }: {
    run: Run; viewing: boolean; exfilTitle: React.Ref<HTMLHeadingElement>;
    openDeck: (button: HTMLButtonElement) => void; extract: () => void; travel: () => void;
    revealedOnFloor: (depth: number) => { known: number; total: number } | undefined;
    cardButton: (id: string, key: string) => React.ReactNode;
}) {
    const exfilCards = [...run.found, ...run.extractedCards];
    return <section className="expedition__exfil" aria-labelledby="expedition-exfil-title"
        inert={viewing}>
        <div className="expedition__exfil-layout">
            <header className="expedition__exfil-header">
                <div>
                    <h2 id="expedition-exfil-title" ref={exfilTitle} tabIndex={-1}>{labels.Z}</h2>
                    <span>Floor {run.depth}</span>
                </div>
                <button type="button" className="deck-secondary" data-sound="select-small"
                    aria-haspopup="dialog" onClick={event => openDeck(event.currentTarget)}>Deck List</button>
            </header>
            <div className="expedition__exfil-actions">
                <div className="expedition__exfil-choice">
                    <dl id="expedition-exfil-glint"><dt>Glint</dt><dd><Glint amount={run.glint} /></dd></dl>
                    <button type="button" className="deck-primary" data-sound="select"
                        aria-describedby="expedition-exfil-glint expedition-exfil-cards-title expedition-exfil-leave-stakes"
                        onClick={extract}>Exfil</button>
                    <p id="expedition-exfil-leave-stakes">End the run and secure your finds and remaining Glint.</p>
                </div>
                <div className="expedition__exfil-choice">
                    <dl id="expedition-exfil-lp"><dt>LP</dt><dd>{run.lp} / {MAX_LP}</dd></dl>
                    <button type="button" className="deck-secondary" data-sound="select-small"
                        aria-describedby="expedition-exfil-lp expedition-exfil-continue-stakes" onClick={travel}>
                        Continue <span>Floor {run.depth + 1}</span>
                    </button>
                    <p id="expedition-exfil-continue-stakes">Push deeper. If the run fails, you lose your unsecured cards and Glint.</p>
                </div>
            </div>
            <section className="expedition__exfil-floors">
                <header>
                    <h3 id="expedition-exfil-floors-title">Floors</h3>
                    <dl>
                        <div><dt>Duels</dt><dd>{run.duels}</dd></div>
                        <div><dt>Dice rolled</dt><dd>{run.turns}</dd></div>
                    </dl>
                </header>
                <JourneyMap stops={journeyStops(run.depth, true)}
                    revealed={revealedOnFloor} compact />
            </section>
            <section className="expedition__exfil-cards" aria-labelledby="expedition-exfil-cards-title">
                <h3 id="expedition-exfil-cards-title">Cards obtained <span>{exfilCards.length}</span></h3>
                {exfilCards.length > 0 && <ul className="shop-results__grid">
                    {exfilCards.map((id, index) => <li key={index}>{cardButton(id, `exfil-${index}`)}</li>)}
                </ul>}
            </section>
        </div>
    </section>;
}
