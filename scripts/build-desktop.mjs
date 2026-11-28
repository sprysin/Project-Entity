import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const vite = join(dirname(require.resolve('vite/package.json')), 'bin/vite.js');


function run(script, args) {
    const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}

const runtime = new URL('../src-tauri/multiplayer-runtime/', import.meta.url);
run(vite, ['build', '--ssr', 'src/multiplayer/server.ts', '--outDir', 'dist-ssr']);
await mkdir(runtime, { recursive: true });
const license = await fetch(`https://raw.githubusercontent.com/nodejs/node/v${process.versions.node}/LICENSE`, { signal: AbortSignal.timeout(15_000) });
if (!license.ok) throw new Error(`Could not obtain the Node runtime license (HTTP ${license.status}).`);
await Promise.all([
    copyFile(process.execPath, new URL('node.exe', runtime)),
    copyFile(new URL('../dist-ssr/server.js', import.meta.url), new URL('server.mjs', runtime)),
    writeFile(new URL('NODE-LICENSE.txt', runtime), await license.text()),
    copyFile(new URL('../dist-ssr/THIRD-PARTY-LICENSES.txt', import.meta.url), new URL('THIRD-PARTY-LICENSES.txt', runtime)),
]);
run(vite, ['build']);
