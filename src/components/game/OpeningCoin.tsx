import React from 'react';
import gameIcon from '../../../assets/app-icon.svg';
import { GameState, OpponentMode } from '../../types';
import FittedLabel from '../common/FittedLabel';
import ProfileAvatar from '../common/ProfileAvatar';
import { DuelPrompt } from './DuelPrompt';
import './OpeningCoin.css';

type OpeningCoinProfile = { image: string | null; level?: number };

export const OpeningCoin: React.FC<{
    gameState: GameState;
    opponentMode: OpponentMode;
    remoteSeat?: 0 | 1;
    blocked?: boolean;
    profiles?: readonly [OpeningCoinProfile, OpeningCoinProfile];
    onChoose: (order: 'first' | 'second') => void;
}> = ({ gameState, opponentMode, remoteSeat, blocked, profiles, onChoose }) => {
    const coin = gameState.openingCoin;
    if (!coin) return null;
    const flipping = coin.stage === 'flipping';
    const aiChoosing = opponentMode === 'ai' && coin.winnerIndex === 1;
    const waiting = remoteSeat !== undefined && remoteSeat !== coin.winnerIndex;
    const winner = gameState.players[coin.winnerIndex];
    const whiteWon = !flipping && coin.winnerIndex === 0;
    return <DuelPrompt
        className={`opening-coin${whiteWon ? ' opening-coin--white-won' : ''}${!flipping && aiChoosing && coin.aiOrder ? ` opening-coin--ai-${coin.aiOrder}` : ''}`}
        ariaLabel="Opening coin flip"
        title={<span aria-live="polite">{flipping ? 'OPENING FLIP' : <>
            <span>{winner.name}</span>{' '}
            <span className="opening-coin__verdict">wins the flip</span>
        </>}</span>}
        besidePanel={gameState.players.map((player, index) => {
            const side = index === 0 ? 'white' : 'black';
            const resultClass = flipping ? '' : index === coin.winnerIndex ? ' is-winner' : ' is-loser';
            const profile = profiles?.[index];
            const image = opponentMode === 'ai' && index === 1 ? gameIcon : profile?.image ?? null;
            return <div key={player.id} className={`duel-prompt__panel opening-coin__side opening-coin__side--${side}${resultClass}`}>
                <div className="opening-coin__portrait-bay" aria-hidden="true">
                    <div className="opening-coin__portrait">
                        <ProfileAvatar image={image} />
                    </div>
                </div>
                <div className="opening-coin__identity">
                    <FittedLabel className="opening-coin__name" text={player.name} />
                    <span className="sr-only">, {index === 0 ? 'White' : 'Black'} side</span>
                    <span className="opening-coin__level">Level {(profile?.level ?? 0).toLocaleString()}</span>
                </div>
            </div>;
        })}
        peeking={false}
        setPeeking={() => { }}
        actions={flipping || waiting ? [] : [
            { label: 'Go first', variant: 'primary', disabled: aiChoosing || blocked, onClick: () => onChoose('first') },
            { label: 'Go second', variant: 'secondary', sound: 'select', disabled: aiChoosing || blocked, onClick: () => onChoose('second') },
        ]}
    >
        <div className="opening-coin__stage" aria-hidden="true">
            {!flipping && <div className="opening-coin__landing-fx" />}
            <div className={`opening-coin__lift ${flipping ? 'is-flipping' : ''}`}>
                <div className={`opening-coin__token ${flipping ? 'is-flipping' : ''}`} style={{ '--coin-landing': `${coin.winnerIndex === 0 ? 2340 : 2160}deg` } as React.CSSProperties}>
                    {/* Closely spaced gold discs keep the edge solid throughout the turn. */}
                    {Array.from({ length: 13 }, (_, index) => <div key={`edge-${index}`} className="opening-coin__edge" style={{ transform: `translateZ(${index - 6}px)` }} />)}
                    {(['black', 'white'] as const).map(side => <div key={side} className={`opening-coin__face opening-coin__material--${side}`}>
                        <i className="fa-solid fa-chess-pawn" />
                    </div>)}
                </div>
            </div>
            <div className={`opening-coin__shadow ${flipping ? 'is-flipping' : ''}`} />
        </div>
        {!flipping && waiting && <p className="opening-coin__waiting" role="status">Waiting for {winner.name} to choose the turn order.</p>}
    </DuelPrompt>;
};
