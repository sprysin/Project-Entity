import { useLayoutEffect } from 'react';
import { cardRegistry } from '../../cards/CardRegistry';
import emberModule, { inflamedEmberArmor } from '../../cards/beta/InflamedEmberArmor';
import flintModule, { shroudedArmor } from '../../cards/beta/ShroudedArmor';
import witheringSword from '../../cards/actions/w/WitheringSword';
import eggolem from '../../cards/pawns/e/Eggolem';
import { createGame } from '../../game/engine';
import { Phase } from '../../types';
import DuelPreview from './DuelPreview';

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
    useLayoutEffect(() => cardRegistry.mountSandbox([...flintModule, ...emberModule]), []);
    return <DuelPreview title="Flintlock Pawn" createInitialState={createInitialState} opponentMode="ai" onQuit={onBack} />;
}
