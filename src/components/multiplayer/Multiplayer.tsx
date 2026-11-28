import React, { useCallback, useEffect, useRef, useState } from 'react';
import { deckSize, isDeckPlayable } from '../../decks';
import { setCloseReason } from '../../desktop/lifecycle';
import { getAccount, getSavedDecks, getSettings } from '../../desktop/storage';
import { accountProgress } from '../../game/duelReport';
import { normalizeRoomCode, validRoomCode, type DuelRecord, type OnlineMode } from '../../multiplayer/protocol';
import { decodeInvite } from '../../multiplayer/invite';
import { useInternetInvite } from '../../multiplayer/useInternetInvite';
import { useOnlineRoom } from '../../multiplayer/useOnlineRoom';
import AccountStatistics from '../account/AccountStatistics';
import '../account/Account.css';
import BackToHubButton from '../common/BackToHubButton';
import DuelModePicker from '../common/DuelModePicker';
import PageBrand from '../common/PageBrand';
import ProfileAvatar from '../common/ProfileAvatar';
import { BuiltInStarterChoice, DuelDeckChoice, DuelSetupPanel, DuelSetupScreen } from '../decks/DuelSetupPanel';
import DuelIntro from '../game/DuelIntro';
import GameView from '../game/GameView';
import { QuitDuelDialog } from '../game/MatchModals';
import DraftMatchResult from '../singleplayer/DraftMatchResult';
import { OnlineDraft } from './OnlineDraft';
import './Multiplayer.css';

function getDuelRecord(): DuelRecord {
    const { statistics, totalXp } = getAccount();
    const { wins, losses, draws, highestDuelScore, mostDamageInDuel, battleDestructions, effectDestructions,
        actionDestructions, tributeSummons, vassalSummons, mergeSummons } = statistics;
    return {
        wins, losses, played: wins + losses + draws,
        highlights: {
            level: accountProgress(totalXp).level, highestDuelScore, mostDamageInDuel, battleDestructions,
            effectDestructions, actionDestructions, tributeSummons, vassalSummons, mergeSummons
        },
    };
}

function DraftDuelRecord({ record }: { record?: DuelRecord | null }) {
    if (!record) return <p className="online-room-message">Opponent duel record unavailable.</p>;
    const { wins, losses, played, highlights } = record;
    return <AccountStatistics compact statistics={{ ...highlights, wins, losses, draws: played - wins - losses }} />;
}

function CopyCode({ label, code, prominent = false }: { label: string; code: string; prominent?: boolean }) {
    const input = useRef<HTMLInputElement>(null);
    const [status, setStatus] = useState('');
    useEffect(() => setStatus(''), [code]);
    return <>
        <div className="online-invite">
            <label className="online-field">{label}<input className="online-code" readOnly ref={input} value={code} /></label>
            <button type="button" className={prominent ? 'training-back online-invite-primary' : 'training-back'}
                aria-label={`Copy code for ${label.toLowerCase()}`} data-sound="select-small" onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(code);
                        setStatus('Code copied.');
                    } catch {
                        input.current?.focus();
                        input.current?.select();
                        setStatus('Code selected. Press Ctrl+C to copy.');
                    }
                }}><i className="fa-solid fa-copy" aria-hidden="true" /> Copy code</button>
        </div>
        {status && <p role="status">{status}</p>}
    </>;
}

export default function Multiplayer({ onBack }: { onBack: () => void }) {
    const online = useOnlineRoom();
    const { room, identity, status, pending, notice, send } = online;
    const [mode, setMode] = useState<OnlineMode>();
    const [joining, setJoining] = useState(false);
    const [code, setCode] = useState('');
    const [deckId, setDeckId] = useState('');
    const [quitting, setQuitting] = useState(false);
    const [draftEntry, setDraftEntry] = useState<{ token: string; introOpen: boolean }>();
    const finishDraftIntro = useCallback(() => {
        setDraftEntry(entry => entry && { ...entry, introOpen: false });
    }, []);
    const introducedDuel = useRef<string | undefined>(undefined);
    const [library] = useState(() => getSavedDecks().filter(isDeckPlayable));
    const heading = useRef<HTMLHeadingElement>(null);
    const inviteInput = useRef<HTMLInputElement>(null);
    const seat = identity?.seat;
    const opponent = seat === undefined ? null : room?.seats[1 - seat];
    const opponentLevel = opponent?.level ?? opponent?.duelRecord?.highlights?.level;
    const { username: name, profileImage } = getSettings();
    const { level } = accountProgress(getAccount().totalXp);
    const reconnecting = status === 'reconnecting' || room?.disconnected != null;
    const entering = status === 'connecting' || (!!identity && !room);
    const blocked = reconnecting || pending;
    const directInvite = decodeInvite(code);
    const internetCode = code.trim();
    const canJoin = /^\d{8}$/.test(internetCode) || !!directInvite || import.meta.env.DEV && validRoomCode(normalizeRoomCode(code));
    const hostingOpenSeat = seat === 0 && room?.stage === 'lobby' && !opponent;
    const internet = useInternetInvite(seat === 0 ? identity?.code : undefined, hostingOpenSeat, (roomCode, channel) => {
        void online.enter({ type: 'join', code: roomCode, name, level }, undefined, channel);
    });
    const exchange = internet.exchange;
    const exchangingGuestReply = exchange?.role === 'guest';
    const host = (selectedMode: OnlineMode) => {
        internet.cancel();
        void online.enter({ type: 'create', mode: selectedMode, name, level });
    };

    useEffect(() => { (inviteInput.current ?? heading.current)?.focus(); },
        [mode, joining, entering, identity?.code, room?.stage, exchangingGuestReply]);
    useEffect(() => {
        setCloseReason('online', identity && room?.stage !== 'finished' ? 'You will leave the online room.' : null);
        return () => setCloseReason('online', null);
    }, [!!identity, room?.stage]);

    const leave = () => {
        setQuitting(false);
        if (!send({ type: 'leave' })) online.cancel();
    };
    const back = () => {
        if (identity) setQuitting(true);
        else if (joining) {
            internet.cancel();
            online.cancel();
            setCode('');
            setJoining(false);
        } else if (mode) {
            online.cancel();
            setMode(undefined);
            setDeckId('');
        } else onBack();
    };
    const reconnectMessage = status === 'reconnecting' ? 'Reconnecting to the room…' : 'Waiting for the other player to reconnect…';
    const ready = seat !== undefined && room?.seats[seat]?.ready;
    const draftLobby = room?.mode === 'draft' && room.stage === 'lobby' && !!opponent;
    useEffect(() => {
        if (room?.stage === 'finished') setDraftEntry(undefined);
    }, [room?.stage]);
    const needsDuelRecord = draftLobby && seat !== undefined && room.seats[seat]?.duelRecord === null;
    useEffect(() => {
        if (needsDuelRecord && !blocked && status === 'connected') send({ type: 'duelRecord', record: getDuelRecord() });
    }, [needsDuelRecord, blocked, status, send]);
    let content: React.ReactNode;
    if (room?.duel && seat !== undefined && !room.continued) {
        const duel = room.duel;
        const duelId = duel.game.duelId;
        content = <GameView key={duelId} remote={{ seat, opponentImage: online.opponentImage, view: duel, blocked, send }} onQuit={leave}
            introTitle={room.mode === 'standard' ? 'Standard Duel' : undefined}
            onlineIntro={{
                opponentLevel: opponent?.level,
                play: !!duelId && introducedDuel.current !== duelId && duel.game.openingCoin?.stage === 'flipping',
                onStart: () => { introducedDuel.current = duelId; },
            }}
            quitMessage="Leaving ends the online room for both players."
            onComplete={() => { if (duel.game.duelId) send({ type: 'continue', duelId: duel.game.duelId }); }} />;
    } else if (room?.mode === 'draft' && room.stage === 'finished' && seat !== undefined && room.continued && !room.done) {
        content = <DraftMatchResult score={[room.score[seat], room.score[1 - seat]]} games={room.rounds}
            username={room.seats[seat]!.name} opponentName={opponent?.name} opponentImage={online.opponentImage} profileImage={getSettings().profileImage}
            onContinue={() => { if (!blocked) send({ type: 'done' }); }} />;
    } else if (room?.draft && seat !== undefined && !room.duel && room.stage !== 'finished' && draftEntry?.token === identity?.token) {
        content = draftEntry?.introOpen
            ? <DuelIntro title="Draft Duel" opponent={{ name: opponent?.name ?? 'Opponent', level: opponentLevel, image: online.opponentImage }} onComplete={finishDraftIntro} />
            : <React.Fragment key={room.rounds}><OnlineDraft opponentImage={online.opponentImage} room={room} draft={room.draft} seat={seat} blocked={blocked} send={send} onLeave={() => setQuitting(true)} /></React.Fragment>;
    } else if (!mode) {
        content = <main className="entity-page shop">
            <header className="entity-topbar"><PageBrand section="MULTIPLAYER" />
                <BackToHubButton onClick={onBack} /></header>
            <div className="shop-body">
                <div className="entity-section-heading"><h1 className="entity-title" ref={heading} tabIndex={-1}>MULTIPLAYER</h1></div>
                <DuelModePicker onDraft={() => setMode('draft')} otherLabel="STANDARD DUEL" onOther={() => setMode('standard')} />
            </div>
        </main>;
    } else {
        const standard = (room?.mode ?? mode) === 'standard';
        const localRecord = standard ? undefined : getDuelRecord();
        const selectedDeck = library.find(deck => deck.id === deckId);
        const inRoom = !!(identity && room);
        const backLabel = inRoom ? 'Leave room' : entering ? 'Cancel connection' : joining ? 'Back to Host or Join' : 'Back to modes';
        const opponentStatus = room?.disconnected === 1 - (seat ?? 0) ? 'Reconnecting' : opponent?.ready ? 'Ready' : 'Preparing';
        const roomTitle = entering ? 'Connecting…' : joining && !inRoom ? 'Join a room' : opponent?.name ?? '';
        let roomDetails: React.ReactNode;
        if (entering) {
            roomDetails = <p className="online-room-message" role="status">Connecting to multiplayer…</p>;
        } else if (draftLobby && opponent) {
            roomDetails = <DraftDuelRecord record={opponent.duelRecord} />;
        } else if (identity && room) {
            roomDetails = <>
                {!hostingOpenSeat && <p className="online-room-message" role="status">{room.continued
                    ? `Waiting for ${opponent?.name ?? 'your opponent'} to continue…`
                    : opponent ? opponentStatus : 'Waiting for the other player…'}</p>}
                {hostingOpenSeat && <div className="online-room-body">
                    <div className="online-internet">
                        {!exchange ? <button type="button" className="training-back" data-sound="select" onClick={() => {
                            void internet.create();
                        }}><i className="fa-solid fa-globe" aria-hidden="true" /> {internet.error ? 'Retry internet invite' : 'Generate internet invite'}</button> : <>
                            {exchange.connecting ? <p role="status">Connecting…</p> : exchange.code ? <>
                                <CopyCode label="Internet invite" code={exchange.code} prominent />
                                <p>Share code with other user</p>
                            </> : <p role="status">Preparing your internet invite…</p>}
                            <button type="button" className="training-back" onClick={internet.cancel} data-sound="cancellation">Cancel internet invite</button>
                        </>}
                    </div>
                    <div className="online-lan">
                        {room.lanInvite ? <CopyCode code={room.lanInvite} label="Same-network invite" /> :
                            <button type="button" className="training-back" disabled={blocked} data-sound="select"
                                onClick={() => send({ type: 'lanInvite' })}>Generate same-network invite</button>}
                    </div>
                </div>}
            </>;
        } else if (joining) {
            roomDetails = exchange?.role === 'guest' ? <div className="online-room-body">
                <p role="status">Connecting to the host…</p>
                <button type="button" className="training-back" onClick={internet.cancel} data-sound="cancellation">Cancel invite</button>
            </div> : <form id="online-join-room" className="online-room-body" onSubmit={event => {
                event.preventDefault();
                if (/^\d{8}$/.test(internetCode)) internet.accept(internetCode);
                else if (canJoin) {
                    internet.cancel();
                    void online.enter({ type: 'join', code: directInvite?.code ?? normalizeRoomCode(code), name, level }, directInvite ? code : undefined);
                }
            }}>
                <label className="online-field">Invite code
                    <input ref={inviteInput} autoComplete="off" spellCheck={false} autoCapitalize="off" maxLength={4096}
                        className="online-code" value={code} onChange={event => setCode(event.target.value)} />
                </label>
            </form>;
        } else {
            roomDetails = <p className="online-room-empty">
                <i className="fa-solid fa-user-plus" aria-hidden="true" />
                <span>Pending user information...</span>
            </p>;
        }
        content = <DuelSetupScreen section="MULTIPLAYER" title={standard ? "STANDARD" : "DRAFT"} accent="DUEL"
            headingRef={heading} className="online-page"
            onBack={entering ? online.cancel : back} backLabel={backLabel} alert={notice || internet.error}
            panels={<>

                <DuelSetupPanel player icon={<ProfileAvatar image={profileImage} />}
                    level={level} title={name}>
                    {standard ? <>
                        {library.map(deck => <React.Fragment key={deck.id}><DuelDeckChoice name={deck.name} detail={`${deckSize(deck)} cards`}
                            selected={deck.id === deckId} disabled={ready || blocked || entering || room?.continued} onClick={() => setDeckId(deck.id)} /></React.Fragment>)}
                        <BuiltInStarterChoice selected={!selectedDeck} disabled={ready || blocked || entering || room?.continued}
                            onClick={() => setDeckId('')} />
                    </> : <DraftDuelRecord record={localRecord} />}
                </DuelSetupPanel>
                <DuelSetupPanel icon={opponent ? <ProfileAvatar image={online.opponentImage} /> : <i className={`fa-solid ${joining && !inRoom ? 'fa-ticket' : 'fa-user'}`} aria-hidden="true" />}
                    label={joining && !inRoom ? 'Invite' : opponent ? 'Opponent' : 'Pending User'} level={opponentLevel} title={roomTitle}>
                    {roomDetails}
                </DuelSetupPanel>
            </>}>
            {draftLobby && identity && <footer className="training-footer online-footer">
                <button type="button" data-sound="select" disabled={blocked || ready} onClick={() => { if (send({ type: 'enterDraft' })) setDraftEntry({ token: identity.token, introOpen: room.rounds === 0 }); }}>
                    {ready ? 'Waiting for opponent' : 'Continue to draft'} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </button>
            </footer>}
            {!inRoom && !entering && !joining && <div className="training-debug online-room-actions">
                <button type="button" className="training-debug__toggle" data-sound="select" onClick={() => host(mode)}>
                    <i className="fa-solid fa-tower-broadcast" aria-hidden="true" /><span><strong>Host</strong></span><i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </button>
                <button type="button" className="training-debug__toggle" data-sound="select" onClick={() => setJoining(true)}>
                    <i className="fa-solid fa-right-to-bracket" aria-hidden="true" /><span><strong>Join</strong></span><i className="fa-solid fa-arrow-right" aria-hidden="true" />
                </button>
            </div>}
            {!entering && (!inRoom && joining && exchange?.role !== 'guest' || inRoom && standard && !room?.continued) &&
                <footer className="training-footer online-footer">
                    {inRoom ? <>
                        <span role="status">{ready ? 'You’re ready' : 'Both players must be ready to start'}</span>
                        <button type="button" data-sound="select" disabled={blocked}
                            onClick={() => send(ready ? { type: 'unready' } : { type: 'ready', deck: selectedDeck ?? 'starter' })}>
                            {ready ? 'Cancel ready' : 'Continue'} <i className={`fa-solid ${ready ? 'fa-rotate-left' : 'fa-arrow-right'}`} aria-hidden="true" />
                        </button>
                    </> : <button type="submit" form="online-join-room" disabled={!canJoin} data-sound="select">
                        Join room <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                    </button>}
                </footer>}
        </DuelSetupScreen>;
    }
    return <>
        {content}
        {reconnecting && <div className="online-session-notice" role="status">{reconnectMessage}</div>}
        {notice && (room?.duel && !room.continued || room?.draft && !room.duel) && <div className="online-session-notice online-session-notice--error" role="alert">{notice}</div>}
        {quitting && <QuitDuelDialog title="Leave the online room?" message="Leaving ends the room for both players."
            onCancel={() => setQuitting(false)} onConfirm={leave} />}
    </>;
}
