import { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';

const localNetworks = new BlockList();
localNetworks.addSubnet('10.0.0.0', 8);
localNetworks.addSubnet('172.16.0.0', 12);
localNetworks.addSubnet('192.168.0.0', 16);
localNetworks.addSubnet('169.254.0.0', 16);

export function hostRoutes(port: number) {
    const subnets = new BlockList();
    subnets.addSubnet('127.0.0.0', 8);
    const addresses = new Set<string>();
    for (const devices of Object.values(networkInterfaces())) {
        for (const device of devices ?? []) {
            if (device.family !== 'IPv4' || device.internal || !device.cidr || !localNetworks.check(device.address)) continue;
            addresses.add(device.address);
            subnets.addSubnet(device.address, Number(device.cidr.split('/')[1]));
        }
    }
    return { routes: [...addresses].slice(0, 7).concat('127.0.0.1').map(address => ({ address, port })), subnets };
}
