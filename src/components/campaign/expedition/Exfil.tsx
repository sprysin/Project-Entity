import type React from 'react';
import { useId } from 'react';
import type { CardPool } from '../../../decks';
import { MAX_LP, type Run } from '../../../game/expedition';
import Glint from '../../common/Glint';
import { labels } from './labels';
import { JourneyMap, journeyStops } from './JourneyMap';

export type ExpeditionProgress = Pick<Run, 'expedition' | 'depth' | 'duels' | 'turns'>;

export function ExpeditionSummary({ title, titleRef, progress, failed = false, inert, stats, revealed, cards, actions }: {
    title: string; titleRef: React.Ref<HTMLHeadingElement>; progress: ExpeditionProgress; failed?: boolean; inert?: boolean;
    stats: React.ReactNode; revealed: (depth: number) => { known: number; total: number } | undefined;
    cards: React.ReactNode; actions: React.ReactNode;
}) {
    const titleId = useId();
    const floorsId = useId();
    return <section className="expedition__exfil" data-failed={failed || undefined} aria-labelledby={titleId} inert={inert}>
        <div className="expedition__exfil-layout">
            <header className="expedition__exfil-header">
                <h2 id={titleId} ref={titleRef} tabIndex={-1}>{title}</h2>
                <span>Floor {progress.depth}</span>
                <dl>{stats}</dl>
            </header>
            <section className="expedition__exfil-floors">
                <header>
                    <h3 id={floorsId}>Floors</h3>
                    <dl>
                        <div><dt>{failed ? 'Duels won' : 'Duels'}</dt><dd>{progress.duels}</dd></div>
                        <div><dt>Dice rolled</dt><dd>{progress.turns}</dd></div>
                    </dl>
                </header>
                <JourneyMap stops={journeyStops(progress.expedition, progress.depth, !failed, !failed)}
                    revealed={revealed} compactLabelledBy={floorsId} />
            </section>
            {cards}
            <footer className="expedition__exfil-actions">{actions}</footer>
        </div>
    </section>;
}

export function ExpeditionSummaryCards({ title, ids, cardButton, owned }: {
    title: string; ids: readonly string[]; cardButton: (id: string, key: string) => React.ReactNode; owned?: CardPool;
}) {
    const titleId = useId();
    return <section className="expedition__exfil-cards" aria-labelledby={titleId}>
        <h3 id={titleId}>{title} <span>{ids.length}</span></h3>
        {ids.length > 0 && <ul className="shop-results__grid">
            {ids.map((id, index) => <li key={index}>
                {cardButton(id, `${titleId}-${index}`)}
                {owned && !owned[id] && <span className="duel-rewards__new">New!</span>}
            </li>)}
        </ul>}
    </section>;
}

export function Exfil({ run, owned, viewing, exfilTitle, openDeck, extract, travel, revealedOnFloor, cardButton }: {
    run: Run; owned: CardPool; viewing: boolean; exfilTitle: React.Ref<HTMLHeadingElement>;
    openDeck: (button: HTMLButtonElement) => void; extract: () => void; travel: () => void;
    revealedOnFloor: (depth: number) => { known: number; total: number } | undefined;
    cardButton: (id: string, key: string) => React.ReactNode;
}) {
    return <ExpeditionSummary title={labels.Z} titleRef={exfilTitle} progress={run} inert={viewing}
        revealed={revealedOnFloor}
        stats={<>
            <div><dt>Glint</dt><dd><Glint amount={run.glint} /></dd></div>
            <div><dt>LP</dt><dd>{run.lp} <small>/ {MAX_LP}</small></dd></div>
        </>}
        cards={<ExpeditionSummaryCards title="Cards obtained" ids={[...run.found, ...run.extractedCards]}
            cardButton={cardButton} owned={owned} />}
        actions={<>
                <button type="button" className="deck-secondary" data-sound="select-small"
                    aria-haspopup="dialog" onClick={event => openDeck(event.currentTarget)}>Deck List</button>
                <button type="button" className="deck-primary" data-sound="select" onClick={extract}>Exfil</button>
                <button type="button" className="deck-secondary" data-sound="select-small" onClick={travel}>
                    Continue Expedition
                </button>
        </>} />;
}
