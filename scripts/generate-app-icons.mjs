import { readFile, writeFile, mkdir, mkdtemp, realpath, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const original = await readFile(join(root, 'src/styles/Logo/ProjEntityLogo.svg'), 'utf8');
function renderIcon({ inset, borderWidth, markStroke }) {
  // Nest the source SVG to preserve its proportions, paths, and transforms.
  const mark = original.replace('<svg ', `<svg x="156" y="146" width="200" height="220" fill="#fff" stroke="#fff" stroke-width="${markStroke}" stroke-linejoin="round" `);
  const farEdge = 512 - inset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="diamond-fill">
      <stop stop-color="#242019"/>
      <stop offset="1" stop-color="#0a0a0a"/>
    </radialGradient>
    <filter id="diamond-glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="19"/>
    </filter>
    <filter id="mark-glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="9"/>
    </filter>
    <path id="diamond" d="M256 ${inset} ${farEdge} 256 256 ${farEdge} ${inset} 256Z"/>
    <g id="mark">${mark.trim()}</g>
  </defs>
  <rect width="512" height="512" fill="#080a0d"/>
  <use href="#diamond" fill="none" stroke="#e4b94f" stroke-width="22" opacity=".6" filter="url(#diamond-glow)"/>
  <use href="#diamond" fill="url(#diamond-fill)" stroke="#e4b94f" stroke-width="${borderWidth}"/>
  <use href="#mark" opacity=".45" filter="url(#mark-glow)"/>
  <use href="#mark"/>
</svg>\n`;
}

function combineWindowsIcons(regular, small) {
  const imageCount = regular.readUInt16LE(4);
  const directory = Buffer.from(regular.subarray(0, 6 + 16 * imageCount));
  const images = [];
  let offset = directory.length;
  // Both Tauri-generated ICOs have the same directory order. Keep the 32 px
  // frame first because Tauri uses that frame as the default window icon.
  for (let entry = 6; entry < directory.length; entry += 16) {
    const width = regular[entry] || 256;
    const source = width <= 32 ? small : regular;
    const length = source.readUInt32LE(entry + 8);
    const start = source.readUInt32LE(entry + 12);
    images.push(source.subarray(start, start + length));
    source.copy(directory, entry, entry, entry + 12);
    directory.writeUInt32LE(offset, entry + 12);
    offset += length;
  }
  return Buffer.concat([directory, ...images]);
}

// Generate in a temporary directory; keep only the desktop assets used by Tauri.
const tempRoot = await realpath(tmpdir());
const temporary = await mkdtemp(join(tempRoot, 'project-entity-icons-'));
try {
  const regularSource = join(temporary, 'app-icon.svg');
  const smallSource = join(temporary, 'app-icon-small.svg');
  const smallOutput = join(temporary, 'small');
  const regularIcon = renderIcon({ inset: 52, borderWidth: 12, markStroke: 0 });
  // The wider frame aligns its diagonals with the 16 px pixel grid and keeps
  // the home-screen mark comfortably inside the border.
  const smallIcon = renderIcon({ inset: 32, borderWidth: 18, markStroke: 2 });
  await writeFile(regularSource, regularIcon);
  await writeFile(smallSource, smallIcon);
  await mkdir(smallOutput);

  const cli = join(root, 'node_modules/@tauri-apps/cli/tauri.js');
  execFileSync(process.execPath, [cli, 'icon', regularSource, '--output', temporary], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, [cli, 'icon', smallSource, '--output', smallOutput], { cwd: root, stdio: 'inherit' });
  const icons = join(root, 'src-tauri/icons');
  const regularIco = await readFile(join(temporary, 'icon.ico'));
  const smallIco = await readFile(join(smallOutput, 'icon.ico'));
  await writeFile(join(icons, 'icon.ico'), combineWindowsIcons(regularIco, smallIco));
  await copyFile(join(smallOutput, '32x32.png'), join(icons, '32x32.png'));
  for (const name of ['128x128.png', '128x128@2x.png']) {
    await copyFile(join(temporary, name), join(icons, name));
  }
  await writeFile(join(root, 'assets/app-icon.svg'), regularIcon);
} finally {
  const target = await realpath(temporary);
  if (dirname(target) === tempRoot) {
    await rm(target, { recursive: true, force: true });
  }
}
