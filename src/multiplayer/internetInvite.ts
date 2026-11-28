export function bridgeInternetGuest(channel: RTCDataChannel, endpoint: string, code: string) {
    let socket: WebSocket | undefined;
    const close = () => { channel.close(); socket?.close(); };
    channel.addEventListener('close', close, { once: true });
    channel.onmessage = ({ data }) => {
        if (typeof data !== 'string' || data.length > 32_768) { close(); return; }
        if (socket) {
            if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 128 * 1024) { close(); return; }
            socket.send(data);
            return;
        }
        try {
            const entry = JSON.parse(data);
            if (entry?.type !== 'join' || entry.code !== code) { close(); return; }
            socket = new WebSocket(endpoint + '/rtc');
            socket.onopen = () => socket?.send(data);
            socket.onclose = close;
            socket.onerror = close;
            socket.onmessage = event => {
                if (channel.readyState !== 'open' || channel.bufferedAmount > 512 * 1024) { close(); return; }
                try { channel.send(event.data); } catch { close(); }
            };
        } catch { close(); }
    };
}
