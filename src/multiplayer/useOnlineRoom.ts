import { useEffect, useRef, useState } from 'react';
import { getSettings } from '../desktop/storage';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { MULTIPLAYER_VERSION, type RoomAction, type RoomEntry, type RoomView, type Seat, type ServerMessage } from './protocol';

export const endpoint = 'ws://127.0.0.1:3001';
type Identity = { seat: Seat; code: string; token: string };
type Connection = {
    socket?: WebSocket | RTCDataChannel;
    identity?: Identity;
    revision: number;
    request?: string;
    retry?: ReturnType<typeof setTimeout>;
    timeout?: ReturnType<typeof setTimeout>;
    deadline?: number;
    peerInvite?: string;
};

async function roomPortrait(source: string | null) {
    if (!source) return;
    const image = new Image();
    image.src = source;
    try {
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 96;
        canvas.getContext('2d')?.drawImage(image, 0, 0, 96, 96);
        return canvas.toDataURL('image/jpeg', 0.72);
    } catch { return; }
}

export function useOnlineRoom() {
    const current = useRef<Connection | null>(null);
    const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle');
    const [identity, setIdentity] = useState<Identity>();
    const [opponentImage, setOpponentImage] = useState<string | null>(null);
    const [room, setRoom] = useState<RoomView>();
    const [notice, setNotice] = useState('');
    const [pending, setPending] = useState(false);

    const clear = () => {
        const connection = current.current;
        current.current = null;
        clearTimeout(connection?.retry);
        clearTimeout(connection?.timeout);
        connection?.socket?.close();
    };
    useEffect(() => clear, []);

    function end(message: string) {
        clear();
        setOpponentImage(null);
        setStatus('idle');
        setIdentity(undefined);
        setRoom(undefined);
        setPending(false);
        setNotice(message);
    }

    function connect(connection: Connection, entry: RoomEntry, attempt = 0, channel?: RTCDataChannel) {
        if (current.current !== connection) return;
        let socket: WebSocket | RTCDataChannel;
        try { socket = channel ?? new WebSocket(endpoint + (connection.peerInvite ? '/peer' : '/multiplayer')); }
        catch { end('Could not start direct play.'); return; }
        connection.socket = socket;
        const resume = entry.type === 'resume';
        connection.timeout = setTimeout(() => socket.close(), resume ? 12_000 : 16_000);
        let localReady = false;
        const open = async () => {
            // A data channel may already be open before its open event is delivered.
            if (localReady) return;
            localReady = true;
            const portrait = await roomPortrait(getSettings().profileImage);
            if (connection.socket !== socket || current.current !== connection || !(socket.readyState === 1 || socket.readyState === 'open')) return;
            const message = { portrait, version: MULTIPLAYER_VERSION, ...entry };
            socket.send(JSON.stringify(connection.peerInvite ? { invite: connection.peerInvite, entry: message } : message));
        };
        socket.onopen = open;
        socket.onmessage = event => {
            if (current.current !== connection || connection.socket !== socket) return;
            let message: ServerMessage;
            try { message = JSON.parse(event.data) as ServerMessage; }
            catch { end('The multiplayer service sent an unreadable response.'); return; }
            if (message.type === 'portrait') { setOpponentImage(message.image); }
            else if (message.type === 'attached') {
                clearTimeout(connection.timeout);
                connection.identity = { seat: message.seat, code: message.code, token: message.token };
                connection.deadline = undefined;
                setIdentity(connection.identity);
                setStatus('connected');
                setNotice('');
            } else if (message.type === 'state') {
                if (message.room.revision > connection.revision) {
                    connection.revision = message.room.revision;
                    setRoom(message.room);
                }
            } else if (message.type === 'ended' || message.type === 'error' && message.terminal) {
                end(message.message);
            } else if (message.type === 'error' || message.type === 'ack') {
                if (message.requestId === connection.request) {
                    connection.request = undefined;
                    setPending(false);
                }
                if (message.type === 'error') setNotice(message.message);
            }
        };
        socket.onclose = (event: Event) => {
            if (current.current !== connection || connection.socket !== socket) return;
            setOpponentImage(null);
            clearTimeout(connection.timeout);
            connection.request = undefined;
            setPending(false);
            if (channel) {
                end('The direct internet connection closed. Ask the host for a new internet invite.');
                return;
            }
            const session = connection.identity;
            if (!session) {
                if (!localReady && attempt < 10) {
                    connection.retry = setTimeout(() => connect(connection, entry, attempt + 1), 250);
                    return;
                }
                if (localReady) end(`The multiplayer service disconnected before you entered the room${event instanceof CloseEvent ? ` (WebSocket ${event.code})` : ''}. Try again.`);
                else if (isTauri()) end('Could not reach the local multiplayer service on port 3001. Check multiplayer.log in the Project Entity logs folder.');
                else end('The local multiplayer service is unavailable on port 3001. Start it with npm run multiplayer:start, then try again.');
                return;
            }
            const now = Date.now();
            connection.deadline ??= now + 60_000;
            if (now >= connection.deadline) { end('The reconnect window has ended.'); return; }
            setStatus('reconnecting');
            const delay = Math.min(500 * 2 ** attempt, 4000, connection.deadline - now);
            connection.retry = setTimeout(() => {
                if (Date.now() >= connection.deadline!) { end('The reconnect window has ended.'); return; }
                connect(connection, { type: 'resume', code: session.code, token: session.token }, attempt + 1);
            }, delay);
        };
        if (channel?.readyState === 'open') open();
    }

    async function enter(entry: Exclude<RoomEntry, { type: 'resume' }>, peerInvite?: string, channel?: RTCDataChannel) {
        clear();
        setNotice('');
        setStatus('connecting');
        const connection: Connection = { revision: 0, peerInvite };
        current.current = connection;
        if (!channel && isTauri()) {
            try { await invoke('start_direct_multiplayer'); }
            catch (error) {
                if (current.current === connection) {
                    end(typeof error === 'string' ? error : error instanceof Error ? error.message : 'Could not start the local multiplayer service.');
                }
                return;
            }
        }
        connect(connection, entry, 0, channel);
    }

    function send(action: RoomAction) {
        const connection = current.current;
        const readyState = connection?.socket?.readyState;
        if (!connection?.identity || readyState !== WebSocket.OPEN && readyState !== 'open' || connection.request && action.type !== 'leave') return false;
        const requestId = crypto.randomUUID();
        connection.request = requestId;
        connection.socket.send(JSON.stringify({ version: MULTIPLAYER_VERSION, type: 'action', action, requestId, revision: connection.revision }));
        setPending(true);
        setNotice('');
        return true;
    }

    return { room, opponentImage, identity, status, pending, notice, enter, send, cancel: () => end('') };
}
