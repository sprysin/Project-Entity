import type React from 'react';
import ventScene from '../../../assets/expedition-vent-scene-temp.png';
import { MAX_LP, type Run } from '../../../game/expedition';
import { ventEvent, type EventChoice } from '../../../game/expedition/events';
import { labels } from './labels';

export function Encounter({ run, eventTitle, outcome, leavingEvent, leaveEvent, recover, editDeck, chooseEvent }: {
    run: Run; eventTitle: React.Ref<HTMLHeadingElement>; outcome: React.Ref<HTMLParagraphElement>;
    leavingEvent: boolean; leaveEvent: () => void; recover: () => void; editDeck: () => void;
    chooseEvent: (choice: EventChoice) => void;
}) {
    const { eventResult } = run;
    return <section className="expedition__event" aria-labelledby="expedition-event-title"
        onKeyDown={event => {
            if (event.key === 'Escape') leaveEvent();
        }}>
        <header className="expedition__event-bar">
            {run.encounter !== 'H' && <span>{labels[run.encounter]}</span>}
        </header>
        {run.encounter === 'H' ? <div className="expedition__event-stage">
            <div className="expedition__event-scene">
                <img src={ventScene} alt="" width={650} height={464} draggable={false} />
            </div>
            <div className="expedition__event-console">
                <h2 id="expedition-event-title" ref={eventTitle} tabIndex={-1}>Safe Zone</h2>
                <p className="expedition__safe-lp">LP <strong>{run.lp}</strong> / {MAX_LP}{run.recovered !== null && <em>+{run.recovered} LP</em>}</p>
                <div className="expedition__event-choices">
                    {run.recovered === null && <button type="button" className="deck-primary expedition__event-button" data-sound="select" onClick={recover}>Recover</button>}
                    <button type="button" className="deck-secondary expedition__event-button" data-sound="select-small"
                        disabled={leavingEvent} onClick={editDeck}>Edit deck</button>
                    {run.recovered !== null && <button type="button" className="deck-primary expedition__event-button" data-sound="select"
                        disabled={leavingEvent} onClick={leaveEvent}>Continue</button>}
                </div>
            </div>
        </div> :
            <div className="expedition__event-stage">
                <div className="expedition__event-scene">
                    <img src={ventScene} alt="" width={650} height={464} draggable={false} />
                </div>
                <div className="expedition__event-console">
                    <h2 id="expedition-event-title" ref={eventTitle} tabIndex={-1}>{ventEvent.title}</h2>
                    {eventResult ? <div className="expedition__event-result">
                        <h3>{eventResult.choice.label}</h3>
                        <p ref={outcome} tabIndex={-1}>{eventResult.choice.outcome}</p>
                        <div className="expedition__event-resolution">
                            {eventResult.restored > 0 && <strong>+{eventResult.restored} LP</strong>}
                            <button type="button" className="deck-primary expedition__event-button" data-sound="select"
                                disabled={leavingEvent} onClick={leaveEvent}>Continue</button>
                        </div>
                    </div> : <div className="expedition__event-choices">
                        {ventEvent.choices.map(choice => <button key={choice.label} type="button" className="deck-secondary expedition__event-button"
                            data-sound="select-small" onClick={() => chooseEvent(choice)}>{choice.label}</button>)}
                    </div>}
                </div>
            </div>}
    </section>;
}
