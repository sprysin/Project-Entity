import { useLayoutEffect, useRef, useState } from 'react';
import { cardRegistry } from '../../cards/CardRegistry';
import emberModule, { inflamedEmberArmor } from '../../cards/beta/InflamedEmberArmor';
import flintModule, { shroudedArmor } from '../../cards/beta/ShroudedArmor';
import witheringSword from '../../cards/actions/w/WitheringSword';
import eggolem from '../../cards/pawns/e/Eggolem';
import { createGame } from '../../game/engine';
import { Phase } from '../../types';
import GameView from '../game/GameView';
import './FlintlockDemo.css';

function createInitialState() {
    const ownerId = 'flintlock-demo';
    const game = createGame([
        {
            id: ownerId, name: 'You', deckName: 'Flintlock Pawn',
            deck: [shroudedArmor, witheringSword[0].cardData, eggolem[0].cardData]
                .map(card => ({ ...card, instanceId: card.id, ownerId })),
            reserve: [{ ...inflamedEmberArmor, instanceId: 'ember', ownerId }],
        },
        { id: 'flintlock-opponent', name: 'Opponent', deck: [] },
    ]);
    return { ...game, currentPhase: Phase.MAIN1, turnNumber: 2, log: ['Turn 2'] };
}

export default function FlintlockDemo({ onBack }: { onBack: () => void }) {
    const [revision, setRevision] = useState(0);
    const frame = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLDivElement>(null);

    useLayoutEffect(() => cardRegistry.mountSandbox([...flintModule, ...emberModule]), []);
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
                <h2>Flintlock Pawn</h2>
                <button type="button" className="page-back-button" data-sound="select" onClick={() => setRevision(current => current + 1)}>Reset</button>
            </header>
        </div>
        <div ref={frame} className="beta-duel-frame">
            <div ref={stage} className="beta-duel-stage">
                <GameView key={revision} createInitialState={createInitialState} opponentMode="ai" onQuit={onBack} />
            </div>
        </div>
    </section>;
}
