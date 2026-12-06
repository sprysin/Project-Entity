import { useLayoutEffect, useRef, useState } from 'react';
import type { GameState, OpponentMode } from '../../types';
import GameView from '../game/GameView';
import './FlintlockDemo.css';

export default function DuelPreview({ title, createInitialState, opponentMode, onQuit }: {
    title: string;
    createInitialState: () => GameState;
    opponentMode?: OpponentMode;
    onQuit?: () => void;
}) {
    const [revision, setRevision] = useState(0);
    const reset = () => setRevision(current => current + 1);
    const frame = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => {
        const host = frame.current;
        const board = stage.current;
        if (!host || !board) return;
        const fit = () => {
            const scale = Math.min(1, host.clientWidth / board.offsetWidth, host.clientHeight / board.offsetHeight);
            if (scale > 0) board.style.setProperty('--beta-duel-scale', String(scale));
        };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(host);
        return () => observer.disconnect();
    }, []);

    return <section className="beta-duel">
        <div className="style-guide__section beta-duel-heading">
            <header>
                <h2>{title}</h2>
                <button type="button" className="page-back-button" data-sound="select" onClick={reset}>Reset</button>
            </header>
        </div>
        <div ref={frame} className="beta-duel-frame">
            <div ref={stage} className="beta-duel-stage">
                <GameView key={revision} createInitialState={createInitialState} opponentMode={opponentMode} onQuit={onQuit ?? reset} />
            </div>
        </div>
    </section>;
}
