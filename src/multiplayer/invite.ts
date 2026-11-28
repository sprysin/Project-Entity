import { validRoomCode } from './protocol';

export const PEER_PORT = 3002;
const PREFIX = 'PE1-';

function directHost(input: string): string | undefined {
    const address = input.trim();
    if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/i.test(address) || address.length > 253) return;
    try { return new URL(`https://${address}`).hostname; } catch { return; }
}

type Route = { address: string; port: number };
type Invite = Route & { code: string; certificate: string; alternates?: Route[] };

function validRoute(value: Route): boolean {
    return !!value && typeof value.address === 'string' && directHost(value.address) === value.address
        && Number.isInteger(value.port) && value.port > 0 && value.port <= 65535;
}

export function encodeInvite(invite: Invite): string {
    return PREFIX + btoa(JSON.stringify(invite)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeInvite(input: string): Invite | undefined {
    const code = input.replace(/\s/g, '');
    if (!code.startsWith(PREFIX) || code.length > 4096) return;
    try {
        const value: Invite = JSON.parse(atob(code.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')));
        if (!validRoute(value)
            || typeof value.code !== 'string' || !validRoomCode(value.code)
            || value.alternates !== undefined && (!Array.isArray(value.alternates) || value.alternates.length > 7 || !value.alternates.every(validRoute))
            || typeof value.certificate !== 'string' || !/^[A-Za-z0-9_-]{100,1600}$/.test(value.certificate)) return;
        return value;
    } catch { return; }
}
