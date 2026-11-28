import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), ...(isSsrBuild ? [{
    name: 'multiplayer-runtime',
    generateBundle(_options, output) {
      const packages = new Set<string>();
      for (const entry of Object.values(output)) {
        if (entry.type !== 'chunk') continue;
        for (const id of Object.keys(entry.modules)) {
          const marker = '/node_modules/';
          const index = id.lastIndexOf(marker);
          if (index < 0) continue;
          const base = id.slice(0, index + marker.length).replace(/^\0/, '');
          const path = id.slice(index + marker.length).split('/');
          const root = base + path.slice(0, path[0].startsWith('@') ? 2 : 1).join('/');
          if (existsSync(join(root, 'package.json'))) packages.add(root);
        }
      }
      const notices = [...packages].sort().map(root => {
        const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
        const licenses = readdirSync(root).filter(name => /^(licen[cs]e|copying|notice)([.-]|$)/i.test(name));
        return [`${pkg.name} ${pkg.version} (${pkg.license ?? 'see package'})`,
          ...licenses.map(name => readFileSync(join(root, name), 'utf8'))].join('\n\n');
      });
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source: notices.join('\n\n---\n\n') });
    },
  } satisfies Plugin] : [])],
  clearScreen: false,
  server: { port: 3000, host: '127.0.0.1', strictPort: true },
  ssr: { noExternal: true },
  define: {
    // The bundled server uses ws's JavaScript implementations on every installation.
    'process.env.WS_NO_BUFFER_UTIL': JSON.stringify('1'),
    'process.env.WS_NO_UTF_8_VALIDATE': JSON.stringify('1'),
  },
  build: { target: 'chrome105' },
}));
