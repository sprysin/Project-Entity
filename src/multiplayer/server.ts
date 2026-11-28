import { randomBytes, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { isDeckInPool, isDeckPlayable, parseDeck, type SavedDeck } from '../decks';
import { createDraftDuel, createDraftStarter, draftMatchResult, draftPool, scoreDraftGame, type DraftScore } from '../game/draftDuel';
import { applyCommand, type GameEvent, type Transition } from '../game/engine';
import type { GameState } from '../types';
import { beginEffect, canCancelChoice, canGoBack, choiceSeat, choiceView, createOnlineDuel, nextDuelStep, playCommand, selectEffectOption, type DuelChoice } from './duel';
import { duelView, winnerSeat } from './duelView';
import { indices, readCommand, record, shortId } from './readCommand';
import { encodeInvite, PEER_PORT } from './invite';
import { bridgePeer, openPeerListener } from './peer';
import { DUEL_RECORD_HIGHLIGHTS, MULTIPLAYER_VERSION, ROOM_ALPHABET, normalizeRoomCode, validRoomCode, type DuelRecord, type DuelRecordHighlights, type OnlineMode, type RoomView, type Seat, type ServerMessage } from './protocol';

const RECONNECT_MS = 60_000;
const LOBBY_MS = 15 * 60_000;
const IDLE_MS = 2 * 60 * 60_000;
type Timer = ReturnType<typeof setTimeout>;
type Draft = NonNullable<RoomView['draft']>;
type Member = {
    name: string;
    portrait?: string;
    level?: number;
    duelRecord?: DuelRecord;
    token: string;
    socket?: WebSocket;
    disconnectedAt?: number;
    requests: Set<string>;
    deck?: SavedDeck;
    draft?: Draft;
    ready: boolean;
    continued: boolean;
    done?: boolean;
};
type Room = {
    code: string;
    mode: OnlineMode;
    members: [Member, Member?];
    revision: number;
    stage: RoomView['stage'];
    touched: number;
    score: DraftScore;
    rounds: number;
    game?: GameState;
    choice?: DuelChoice;
    progress?: Timer;
    invite?: string;
    inviteRequest?: Promise<string | undefined>;
};
const rooms = new Map<string, Room>();
const directPort = Number(process.env.ENTITY_PEER_PORT ?? PEER_PORT);
let peer: ReturnType<typeof openPeerListener> | undefined;
let peerClosing = Promise.resolve();
const origins = new Set(['http://127.0.0.1:3000', 'http://localhost:3000', 'http://tauri.localhost', 'https://tauri.localhost']);

const server = createServer((request, response) => {
    const healthy = request.method === 'GET' && request.url === '/health';
    response.writeHead(healthy ? 200 : 404, { 'Content-Type': 'text/plain' }).end(healthy ? 'ok\n' : 'Not found\n');
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
const bridge = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
bridge.on('connection', bridgePeer);
server.on('upgrade', (request, socket, head) => {
    const origin = request.headers.origin;
    if (!['/multiplayer', '/peer', '/rtc'].includes(request.url ?? '') || origin && !origins.has(origin) || wss.clients.size + bridge.clients.size >= 20) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
    }
    const route = request.url === '/peer' ? bridge : wss;
    route.handleUpgrade(request, socket, head, client => route.emit('connection', client, request.url === '/rtc' ? 'rtc' : 'local'));
});

function send(socket: WebSocket | undefined, message: ServerMessage) {
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 512 * 1024) { socket.terminate(); return; }
    socket.send(JSON.stringify(message));
}

function closeRoom(room: Room, message: string) {
    if (!rooms.delete(room.code)) return;
    clearTimeout(room.progress);
    for (const member of room.members) {
        send(member?.socket, { type: 'ended', message });
        member?.socket?.close(1000);
    }
    releaseUnusedPeer();
}

function releaseUnusedPeer() {
    if (!peer || [...rooms.values()].some(room => room.invite || room.inviteRequest)) return;
    peerClosing = peer.then(listener => listener.close()).catch(() => {});
    peer = undefined;
}

function createLanInvite(room: Room) {
    if (room.invite) return;
    if (room.inviteRequest) return room.inviteRequest;
    const listener = peer ??= peerClosing.then(() => openPeerListener(wss, directPort));
    room.inviteRequest = listener.then(({ routes: [primary, ...alternates], certificate }) => {
        if (rooms.get(room.code) !== room || room.stage !== 'lobby' || room.members[1]) return 'The room no longer has an open seat.';
        room.invite = encodeInvite({ ...primary, certificate, code: room.code, alternates });
        publish(room);
    }, () => {
        if (peer === listener) peer = undefined;
        return 'Could not start a same-network invite. Try again or use the internet invite.';
    }).finally(() => {
        room.inviteRequest = undefined;
        releaseUnusedPeer();
    });
    return room.inviteRequest;
}

function disconnected(room: Room): Seat | null {
    return room.members[0].disconnectedAt !== undefined ? 0 : room.members[1]?.disconnectedAt !== undefined ? 1 : null;
}

function publish(room: Room, events: GameEvent[] = [], previous?: GameState) {
    room.revision++;
    const { members, mode, stage, score, rounds, revision, game, choice } = room;
    const names: [string, string] = [members[0].name, members[1]?.name ?? 'Guest'];
    const seatView = ({ name, level, ready, duelRecord }: Member) => ({ name, level, ready, duelRecord: mode === 'draft' ? duelRecord ?? null : undefined });
    for (const seat of [0, 1] as const) {
        const member = members[seat];
        if (!member?.socket) continue;
        const peer = members[1 - seat];
        const waiting = !!choice || !!game && (
            game.response?.ready || game.resolvingChain || game.pendingResponse || game.pendingChainTarget || game.attackReplay
            || game.pendingHandSummons?.length || game.pendingVoidReturns?.length || game.pendingVoidSelections?.length
            || game.pendingReactions?.length || game.drawnBombs?.length || game.peekEvents?.length
        );
        const state: RoomView = {
            revision, mode, stage, rounds, score, disconnected: disconnected(room),
            lanInvite: seat === 0 ? room.invite : undefined,
            seats: [seatView(members[0]), members[1] ? seatView(members[1]) : null],
            continued: member.continued, done: !!member.done,
            draft: member.draft && { ...member.draft, deck: member.deck ?? member.draft.deck },
            duel: game && duelView(game, names, seat, !!waiting || !peer?.socket, choiceView(choice, seat), events, previous),
        };
        send(member.socket, { type: 'state', room: state });
    }
    scheduleProgress(room);
}

function commit(room: Room, transition: Transition, choice?: DuelChoice) {
    const previous = room.game;
    room.game = transition.state;
    room.choice = choice;
    if (transition.state.winner && room.stage === 'duel') {
        room.rounds++;
        const winner = winnerSeat(transition.state);
        room.score = scoreDraftGame(room.score, winner === null ? 'draw' : winner === 0 ? 'victory' : 'defeat');
        room.stage = room.mode === 'standard' || draftMatchResult(room.score) ? 'finished' : 'between';
        for (const member of room.members) if (member) { member.ready = false; member.continued = false; }
    }
    publish(room, transition.events, previous);
}

function scheduleProgress(room: Room) {
    clearTimeout(room.progress);
    if (!room.game || room.stage !== 'duel' || room.choice || disconnected(room) !== null) return;
    const game = room.game;
    const step = nextDuelStep(game);
    if (!step) return;
    room.progress = setTimeout(() => {
        if (room.game !== game || !rooms.has(room.code)) return;
        try {
            const { transition, choice } = step.run();
            if (transition.state !== game || choice) commit(room, transition, choice);
        } catch (error) {
            console.error('Multiplayer automatic step failed', error instanceof Error ? error.message : '');
            closeRoom(room, 'The duel ended because the game could not continue.');
        }
    }, step.delay);
}

function prepareDraft(room: Room) {
    const draft = createDraftDuel();
    for (const seat of [0, 1] as const) {
        const picks = draft.batches.map(batch => seat === 0 ? batch.cards : batch.opponentCards);
        room.members[seat]!.draft = {
            batches: draft.batches.map((batch, index) => ({ packId: batch.pack.id, cardIds: picks[index].map(card => card.id) })),
            deck: draft.deck,
            pool: seat === 0 ? draft.pool : draftPool(draft.deck, picks),
        };
    }
    room.stage = 'draft';
}

function setReady(room: Room, member: Member, payload: unknown) {
    if (room.game || !['lobby', 'draft', 'between'].includes(room.stage)) return 'This duel has already started.';
    if (room.mode === 'draft' && !member.draft) return 'Wait for the other player to join.';
    let deck: SavedDeck;
    try {
        deck = payload === 'starter' && room.mode === 'standard' ? createDraftStarter() : parseDeck(payload);
        if (!shortId(deck.id) || !isDeckPlayable(deck) || member.draft && !isDeckInPool(deck, member.draft.pool)) throw new Error();
    } catch { return 'Choose a legal deck for this mode.'; }
    member.deck = deck;
    member.ready = true;
    const [host, guest] = room.members;
    if (host.ready && guest?.ready && host.deck && guest.deck) {
        room.game = createOnlineDuel([host.deck, guest.deck], randomInt(2) as Seat);
        host.continued = guest.continued = false;
        room.stage = 'duel';
    }
    publish(room);
}

function restartRoom(room: Room) {
    clearTimeout(room.progress);
    room.game = undefined;
    room.choice = undefined;
    room.score = [0, 0];
    room.rounds = 0;
    room.stage = 'lobby';
    for (const member of room.members) if (member) {
        member.ready = false;
        member.continued = false;
        member.done = false;
        member.deck = undefined;
        member.draft = undefined;
        member.duelRecord = undefined;
    }

}

function handleAction(room: Room, seat: Seat, action: Record<string, unknown>): string | void {
    const member = room.members[seat]!;
    if (action.type === 'leave') {
        closeRoom(room, `${member.name} left the room.`);
        return;
    }
    if (disconnected(room) !== null) return 'Waiting for the other player to reconnect.';
    if (action.type === 'duelRecord' && room.mode === 'draft' && room.stage === 'lobby') {
        if (member.duelRecord) return;
        const { wins, losses, played, highlights } = record(action.record) ?? {};
        const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
        if (!isCount(wins) || !isCount(losses) || !isCount(played) || wins + losses > played) return 'Invalid duel record.';
        const incoming = record(highlights);
        const publicHighlights = incoming && DUEL_RECORD_HIGHLIGHTS.every(key => isCount(incoming[key])) && incoming.level !== 0
            ? Object.fromEntries(DUEL_RECORD_HIGHLIGHTS.map(key => [key, incoming[key]])) as DuelRecordHighlights
            : undefined;
        member.duelRecord = { wins, losses, played, highlights: publicHighlights };
        publish(room);
        return;
    }
    if (action.type === 'enterDraft' && room.mode === 'draft' && room.stage === 'lobby' && room.members[1]) {
        member.ready = true;
        if (room.members.every(player => player?.ready)) {
            prepareDraft(room);
            for (const player of room.members) if (player) player.ready = false;
        }
        publish(room);
        return;
    }
    if (action.type === 'ready') return setReady(room, member, action.deck);
    if (action.type === 'unready' && !room.game && member.ready) { member.ready = false; publish(room); return; }
    if (action.type === 'done' && room.mode === 'draft' && room.stage === 'finished' && member.continued) {
        member.done = true;
        if (room.members.every(player => player?.done)) restartRoom(room);
        publish(room);
        return;
    }
    if (action.type === 'continue' && room.game?.winner && action.duelId === room.game.duelId && !member.continued) {
        member.continued = true;
        if (room.members.every(player => player?.continued)) {
            if (room.mode === 'standard') restartRoom(room);
            else room.game = undefined;
        }
        publish(room);
        return;
    }
    const game = room.game;
    if (!game || room.stage !== 'duel') return 'That action is unavailable right now.';
    if (action.type === 'dismissPeek' && shortId(action.id) && game.peekEvents?.some(event => event.id === action.id && event.viewerPlayerIndex === seat)) {
        commit(room, { state: { ...game, peekEvents: game.peekEvents.filter(event => event.id !== action.id) }, events: [] }, room.choice);
        return;
    }
    if (room.choice) {
        const choice = room.choice;
        if (choiceSeat(choice) !== seat) return 'The other player is choosing.';
        if (action.type === 'previousChoice' && canGoBack(choice)) {
            commit(room, { state: game, events: [] }, choice.previous);
            return;
        }
        if (action.type === 'cancelChoice' && canCancelChoice(choice)) {
            const next = choice.kind === 'reaction' ? applyCommand(game, seat, { type: 'cancelEffect', cardId: choice.context.card.instanceId }) : { state: game, events: [] };
            commit(room, next);
            return;
        }
        if (action.type !== 'choose' || !indices(action.indices, 60)) return 'Finish the current effect choice.';
        const next = selectEffectOption(game, choice, action.indices);
        if (next.transition.state === game && !next.choice) return 'That effect choice is unavailable. Choose another option.';
        commit(room, next.transition, next.choice);
        return;
    }
    const command = action.type === 'command' ? readCommand(action.command) : undefined;
    const decision = command ? playCommand(game, seat, command)
        : action.type === 'effect' && shortId(action.cardId) ? beginEffect(game, seat, action.cardId) : undefined;
    if (!decision || decision.transition.state === game && !decision.choice) return 'That move is unavailable.';
    commit(room, decision.transition, decision.choice);
}

function lobbyCode() {
    let code: string;
    do { code = Array.from({ length: 8 }, () => ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]).join(''); }
    while (rooms.has(code));
    return code;
}

wss.on('connection', (socket: WebSocket, transport: 'local' | 'rtc' | 'lan') => {
    let room: Room | undefined;
    let seat: Seat = 0;
    let arrived = 0;
    let rateWindow = Date.now();
    let alive = true;
    const entryTimeout = setTimeout(() => socket.close(1008), 10_000);
    const ping = setInterval(() => {
        if (!alive) socket.terminate();
        else { alive = false; socket.ping(); }
    }, 15_000);
    socket.on('pong', () => { alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
        clearTimeout(entryTimeout);
        clearInterval(ping);
        if (!room || !rooms.has(room.code)) return;
        const member = room.members[seat];
        if (member?.socket !== socket) return;
        member.socket = undefined;
        member.portrait = undefined;
        send(room.members[1 - seat]?.socket, { type: 'portrait', image: null });
        member.disconnectedAt = Date.now();
        publish(room);
    });
    socket.on('message', async (data, binary) => {
        const now = Date.now();
        if (now - rateWindow > 5_000) { rateWindow = now; arrived = 0; }
        if (binary || ++arrived > 40) { socket.close(1008); return; }
        let message: Record<string, unknown> | undefined;
        try { message = record(JSON.parse(data.toString())); } catch { /* Invalid JSON is rejected below. */ }
        const fail = (reason: string, requestId?: string, terminal?: true) => send(socket, { type: 'error', message: reason, requestId, terminal });
        if (!message) { fail('Invalid room message.'); return; }
        if (message.version !== MULTIPLAYER_VERSION) { fail('Multiplayer version mismatch. Update Project Entity and try again.', undefined, true); socket.close(1008); return; }
        try {
            if (!room) {
                const name = typeof message.name === 'string' ? message.name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 32) : '';
                const code = typeof message.code === 'string' ? normalizeRoomCode(message.code) : '';
                const level = typeof message.level === 'number' && Number.isSafeInteger(message.level) && message.level > 0 ? message.level : undefined;
                const member: Member = { name: name || (message.type === 'create' ? 'Host' : 'Guest'), token: randomBytes(32).toString('base64url'), socket,
                    level, ready: false, continued: false, requests: new Set() };
                if (transport === 'local' && message.type === 'create' && (message.mode === 'draft' || message.mode === 'standard')) {
                    if (rooms.size >= 100) { fail('The service is busy. Try again shortly.', undefined, true); return; }
                    const code = lobbyCode();
                    room = { code, mode: message.mode, members: [member], revision: 0, stage: 'lobby', touched: now, score: [0, 0], rounds: 0 };
                    rooms.set(room.code, room);
                } else if (message.type === 'join' || message.type === 'resume') {
                    const candidate = validRoomCode(code) ? rooms.get(code) : undefined;
                    const found = candidate && (transport !== 'lan' || candidate.invite) ? candidate : undefined;
                    if (!found) { fail(message.type === 'resume' ? 'The previous room has ended.' : 'Room code is invalid or has expired.', undefined, true); return; }
                    if (message.type === 'join') {
                        if (found.members[1]) { fail('This room is full.', undefined, true); return; }
                        found.members[1] = member;
                        seat = 1;
                    } else {
                        const index = found.members.findIndex(player => player && player.token === message.token);
                        if (index < 0 || transport !== 'local' && index !== 1) { fail('The previous room has ended.', undefined, true); return; }
                        seat = index as Seat;
                        const previous = found.members[seat]!;
                        if (previous.disconnectedAt && now - previous.disconnectedAt >= RECONNECT_MS) {
                            fail('The reconnect window has ended.', undefined, true); return;
                        }
                        const oldSocket = previous.socket;
                        previous.socket = socket;
                        previous.disconnectedAt = undefined;
                        oldSocket?.close(1000);
                    }
                    room = found;
                } else { fail('Create or join a room first.'); return; }
                const portrait = message.portrait;
                const attached = room.members[seat]!;
                attached.portrait = typeof portrait === 'string' && portrait.length < 24000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(portrait) ? portrait : undefined;
                const opponent = room.members[1 - seat];
                if (opponent?.socket) {
                    send(socket, { type: 'portrait', image: opponent.portrait ?? null });
                    send(opponent.socket, { type: 'portrait', image: attached.portrait ?? null });
                }
                room.touched = now;
                clearTimeout(entryTimeout);
                send(socket, { type: 'attached', seat, code: room.code, token: room.members[seat]!.token });
                publish(room);
                return;
            }
            if (!rooms.has(room.code) || room.members[seat]?.socket !== socket) return;
            const member = room.members[seat]!;
            const action = record(message.action);
            if (!shortId(message.requestId) || !action || message.type !== 'action') { fail('Invalid room action.'); return; }
            const id = message.requestId;
            if (member.requests.has(id)) { fail('This request was already handled.', id); return; }
            member.requests.add(id);
            if (member.requests.size > 128) member.requests.delete(member.requests.values().next().value!);
            const usesDuelRevision = ['command', 'effect', 'choose', 'previousChoice', 'cancelChoice', 'dismissPeek'].includes(String(action.type));
            if (usesDuelRevision && message.revision !== room.revision) { fail('The duel has moved on. Try again.', id); return; }
            const error = action.type === 'lanInvite'
                ? seat !== 0 || room.stage !== 'lobby' || room.members[1]
                    ? 'Only the host can generate a same-network invite for an open seat.'
                    : await createLanInvite(room)
                : handleAction(room, seat, action);
            if (error) fail(error, id);
            else { room.touched = now; send(socket, { type: 'ack', requestId: id }); }
        } catch (error) {
            console.error('Multiplayer request failed', error instanceof Error ? error.message : '');
            fail('The request could not be completed.', shortId(message.requestId) ? message.requestId : undefined, !room ? true : undefined);
        }
    });
});

const cleanup = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
        const absent = room.members.find(member => member?.disconnectedAt !== undefined && now - member.disconnectedAt >= RECONNECT_MS);
        if (absent) closeRoom(room, `${absent.name} did not reconnect. The room has ended.`);
        else if (!room.members[1] && now - room.touched >= LOBBY_MS || now - room.touched >= IDLE_MS) closeRoom(room, 'The room has expired.');
    }
}, 1000);
cleanup.unref();
server.listen(Number(process.env.PORT ?? 3001), '127.0.0.1',
    () => console.info('Project Entity multiplayer is listening', server.address()));
process.on('SIGTERM', () => {
    for (const room of rooms.values()) closeRoom(room, 'The multiplayer service is restarting.');
    for (const socket of wss.clients) socket.close(1001);
    for (const socket of bridge.clients) socket.close(1001);
    server.close();
});
if (process.env.ENTITY_DESKTOP === '1') {
    process.stdin.resume();
    process.stdin.on('end', () => {
        for (const room of rooms.values()) closeRoom(room, 'The host closed the game.');
        void Promise.race([peerClosing, new Promise(resolve => setTimeout(resolve, 1500))])
            .finally(() => process.exit(0));
    });
}
