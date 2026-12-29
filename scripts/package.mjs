// Builds dist/firefox, dist/chrome and the release ZIPs for TabFade.
// No third-party dependencies: runtime files are copied as-is and ZIP entries
// always use forward slashes (Compress-Archive writes backslashes, which breaks
// extension packages).

import { deflateRawSync } from 'node:zlib';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

const RUNTIME_FILES = [
  'manifest.json',
  'shared.js',
  'background.js',
  'content.js',
  'options/options.html',
  'options/options.css',
  'options/options.js',
  'popup/popup.html',
  'popup/popup.css',
  'popup/popup.js',
  '_locales/en/messages.json',
  '_locales/zh_CN/messages.json',
  'icons/icon-16.png',
  'icons/icon-32.png',
  'icons/icon-48.png',
  'icons/icon-96.png',
  'icons/icon-128.png'
];

const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const version = manifest.version;

const chromeManifest = JSON.parse(JSON.stringify(manifest));
delete chromeManifest.browser_specific_settings;
chromeManifest.background = { service_worker: 'background.js' };
chromeManifest.minimum_chrome_version = '102';

rmSync(dist, { recursive: true, force: true });

function writeTree(target, manifestText) {
  for (const rel of RUNTIME_FILES) {
    const dest = join(dist, target, rel);
    mkdirSync(dirname(dest), { recursive: true });
    if (rel === 'manifest.json') writeFileSync(dest, manifestText);
    else copyFileSync(join(root, rel), dest);
  }
}

// ---------- minimal ZIP writer ----------

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, end]);
}

function writeZip(target) {
  const entries = RUNTIME_FILES.map((rel) => ({
    name: rel,
    data: readFileSync(join(dist, target, rel))
  }));
  const zipPath = join(dist, `tabfade-${target}-${version}.zip`);
  writeFileSync(zipPath, buildZip(entries));
  return { zipPath, count: entries.length };
}

// ---------- output ----------

writeTree('firefox', readFileSync(join(root, 'manifest.json'), 'utf8'));
writeTree('chrome', JSON.stringify(chromeManifest, null, 2) + '\n');

for (const target of ['firefox', 'chrome']) {
  const { zipPath, count } = writeZip(target);
  console.log(`Built dist/${target}/ and ${zipPath.slice(root.length + 1)} (${count} files, v${version})`);
}
