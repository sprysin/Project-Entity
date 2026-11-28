import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { Agent, createServer } from 'node:https';
import { WebSocket, WebSocketServer } from 'ws';
import forge from 'node-forge';
import { decodeInvite } from './invite';
import { MULTIPLAYER_VERSION, type ServerMessage } from './protocol';
import { record, shortId } from './readCommand';
import { hostRoutes } from './hostRoutes';

function localCertificate() {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    });
    const certificate = forge.pki.createCertificate();
    certificate.publicKey = forge.pki.publicKeyFromPem(publicKey);
    certificate.serialNumber = '01' + randomBytes(16).toString('hex');
    certificate.validity.notBefore = new Date(Date.now() - 86_400_000);
    certificate.validity.notAfter = new Date(Date.now() + 7 * 86_400_000);
    const name = [{ name: 'commonName', value: 'Project Entity Direct Play' }];
    certificate.setSubject(name);
    certificate.setIssuer(name);
    certificate.setExtensions([{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true }]);
    certificate.sign(forge.pki.privateKeyFromPem(privateKey), forge.md.sha256.create());
    const cert = forge.pki.certificateToPem(certificate);
    return { key: privateKey, cert };
}

export async function openPeerListener(wss: WebSocketServer, port: number) {
    const credentials = localCertificate();
    const { routes, subnets } = hostRoutes(port);
    const listener = createServer({ ...credentials, requestTimeout: 10_000, headersTimeout: 5_000 }, (_request, response) => {
        response.writeHead(404).end();
    });
    listener.maxConnections = 40;
    listener.on('upgrade', (request, socket, head) => {
        const { remoteAddress } = request.socket;
        if (request.url !== '/multiplayer' || request.headers.origin || wss.clients.size >= 20
            || !remoteAddress || !subnets.check(remoteAddress)) {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return;
        }
        wss.handleUpgrade(request, socket, head, client => wss.emit('connection', client, 'lan'));
    });
    await new Promise<void>((resolve, reject) => {
        listener.once('error', reject);
        listener.listen(port, '0.0.0.0', () => { listener.removeListener('error', reject); resolve(); });
    });
    listener.on('error', error => console.error('Direct listener failed', error.message));
    return { routes, certificate: new X509Certificate(credentials.cert).raw.toString('base64url'),
        close: () => new Promise<void>(resolve => listener.close(() => resolve())) };
}

/** Bridge the WebView to the host using the certificate the host shared in the invite. */
export function bridgePeer(local: WebSocket) {
    let remote: WebSocket | undefined;
    const attempts: WebSocket[] = [];
    let reported = false;
    const fail = (message: string) => {
        reported = true;
        const response: ServerMessage = { type: 'error', message, terminal: true };
        if (local.readyState === WebSocket.OPEN) {
            local.send(JSON.stringify(response));
            local.close(1000);
        }
    };
    const timeout = setTimeout(() => fail('The direct connection timed out.'), 12_000);
    local.once('close', () => { clearTimeout(timeout); for (const socket of attempts) socket.terminate(); });
    local.on('error', () => local.terminate());
    local.once('message', (raw, binary) => {
        let open: Record<string, unknown> | undefined;
        try { open = !binary ? record(JSON.parse(raw.toString())) : undefined; } catch { /* Reject below. */ }
        const invite = typeof open?.invite === 'string' ? decodeInvite(open.invite) : undefined;
        const entry = record(open?.entry);
        if (!invite || !entry || entry.version !== MULTIPLAYER_VERSION
            || (entry.type !== 'join' && entry.type !== 'resume') || entry.type === 'resume' && !shortId(entry.token)) {
            fail('The direct invite is invalid.');
            return;
        }
        let lastError = '';
        let remaining = 1 + (invite.alternates?.length ?? 0);
        try {
            const trusted = new X509Certificate(Buffer.from(invite.certificate, 'base64url'));
            const agent = new Agent({
                ca: trusted.toString(), rejectUnauthorized: true,
                checkServerIdentity: (_host, peer) => peer.fingerprint256 === trusted.fingerprint256
                    ? undefined : new Error('Host certificate does not match the invite'),
            });
            for (const { address, port } of [invite, ...(invite.alternates ?? [])]) {
                const socket = new WebSocket(`wss://${address}:${port}/multiplayer`, { agent, handshakeTimeout: 9_000, maxPayload: 512 * 1024 });
                attempts.push(socket);
                socket.on('error', error => {
                    if (/cert|verify/i.test(error.message)) lastError = error.message;
                    if (socket === remote) local.close();
                });
                socket.on('close', () => {
                    remaining--;
                    if (socket === remote && local.readyState === WebSocket.OPEN) local.close();
                    if (remaining || remote || reported) return;
                    if (entry.type === 'resume') local.close();
                    else fail(lastError ? 'Could not verify the host. Ask for a fresh invite.'
                        : 'Could not reach this room. Ask your friend to make a fresh invite.');
                });
                socket.on('open', () => {
                    if (remote || local.readyState !== WebSocket.OPEN) { socket.close(); return; }
                    remote = socket;
                    clearTimeout(timeout);
                    for (const other of attempts) if (other !== socket) other.terminate();
                    socket.send(JSON.stringify({ ...entry, code: invite.code }));
                });
                socket.on('message', (data, binaryMessage) => {
                    if (socket !== remote || local.readyState !== WebSocket.OPEN) return;
                    if (local.bufferedAmount > 512 * 1024) { local.terminate(); return; }
                    local.send(data, { binary: binaryMessage });
                });
            }
        } catch { fail('The host certificate in the invite is invalid.'); return; }
        local.on('message', (data, binaryMessage) => {
            if (remote?.readyState !== WebSocket.OPEN) return;
            if (remote.bufferedAmount > 128 * 1024) { remote.terminate(); return; }
            remote.send(data, { binary: binaryMessage });
        });
    });
}
