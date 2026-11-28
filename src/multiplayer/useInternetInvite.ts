import Peer, { type DataConnection } from 'peerjs';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { bridgeInternetGuest } from './internetInvite';
import { validRoomCode } from './protocol';
import { endpoint } from './useOnlineRoom';

const prefix = 'project-entity-v1-';
const options = { config: { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] } };

export function useInternetInvite(hostCode: string | undefined, openSeat: boolean, join: (code: string, channel: RTCDataChannel) => void) {
    const current = useRef<Peer | undefined>(undefined);
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const [exchange, setExchange] = useState<{ role: 'host' | 'guest'; code?: string; connecting?: boolean }>();
    const [error, setError] = useState('');

    function dispose() {
        clearTimeout(timer.current);
        const peer = current.current;
        current.current = undefined;
        peer?.destroy();
    }
    function reset(message = '') {
        dispose();
        setExchange(undefined);
        setError(message);
    }
    function fail(peer: Peer, message: string) {
        if (current.current === peer) reset(message);
    }
    function start(id: string, role: 'guest' | 'host') {
        reset();
        const peer = new Peer(id, options);
        current.current = peer;
        setExchange({ role });
        timer.current = setTimeout(() => fail(peer, 'The connection timed out. Check the code and try again.'), 30_000);
        peer.on('error', cause => fail(peer, cause.type === 'peer-unavailable'
            ? 'No host was found for that code. Check the eight digits and make sure the room is still open.'
            : 'Could not connect to multiplayer (' + cause.type + '). Try again.'));
        return peer;
    }
    function create() {
        if (!hostCode) return;
        const room = hostCode;
        const number = crypto.getRandomValues(new Uint32Array(1))[0] % 100_000_000;
        const code = String(number).padStart(8, '0');
        const peer = start(prefix + code, 'host');
        peer.on('open', () => {
            if (current.current !== peer) return;
            clearTimeout(timer.current);
            setExchange({ role: 'host', code });
        });
        let accepted = false;
        peer.on('connection', (connection: DataConnection) => {
            connection.on('open', () => {
                if (accepted || current.current !== peer || connection.serialization !== 'raw') { connection.close(); return; }
                accepted = true;
                peer.disconnect();
                bridgeInternetGuest(connection.dataChannel, endpoint, room);
                connection.send(room);
                setExchange({ role: 'host', connecting: true });
            });
        });
        peer.on('disconnected', () => {
            if (!accepted) fail(peer, 'The room code service disconnected. Generate a new invite.');
        });
    }
    function accept(code: string) {
        const peer = start(prefix + crypto.randomUUID(), 'guest');
        peer.on('open', () => {
            if (current.current !== peer) return;
            const connection = peer.connect(prefix + code, { serialization: 'raw', reliable: true });
            connection.once('data', room => {
                if (current.current !== peer) return;
                if (typeof room !== 'string' || !validRoomCode(room)) { fail(peer, 'The host sent an invalid room identifier.'); return; }
                clearTimeout(timer.current);
                peer.disconnect();
                setExchange(undefined);
                join(room, connection.dataChannel);
            });
            connection.on('error', () => fail(peer, 'Could not establish a direct connection to the host.'));
            connection.on('close', () => { if (current.current === peer) reset(); });
        });
    }
    const openHost = useEffectEvent(() => { if (hostCode && openSeat) create(); });
    useEffect(() => {
        openHost();
        return dispose;
    }, [hostCode]);
    const previousOpen = useRef(openSeat);
    useEffect(() => {
        if (!previousOpen.current && openSeat && !current.current) openHost();
        previousOpen.current = openSeat;
    }, [openSeat]);

    return { exchange, error, create, accept, cancel: () => reset() };
}
