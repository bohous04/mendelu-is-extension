// Store uploads, into dist-zips/: isplus-<version>-chrome.zip (Chrome Web Store), -firefox.zip (AMO) and -source.zip
// (the source AMO asks for, since the extension's code is bundled and minified).
// Usage: node scripts/package.mjs
// The source zip holds the committed files, so this refuses to run with uncommitted changes to tracked files: the
// zips must be what that commit builds. Zips are deterministic (sorted entries, fixed dates), so the Firefox zip can
// be rebuilt byte for byte from the source zip (SOURCE-BUILD.md inside it).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';

const fail = (msg) => {
  console.error(`package: ${msg}`);
  process.exit(1);
};
// Untracked files count under src/ too: build.mjs copies whole folders (src/static, the indoor plans).
const dirty = [
  execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim(),
  execFileSync('git', ['status', '--porcelain', '--untracked-files=all', '--', 'src'], { encoding: 'utf8' }).trim(),
]
  .filter(Boolean)
  .join('\n');
if (dirty) fail(`uncommitted changes, commit them first:\n${dirty}`);
// The bundled packages must be the lockfile's, or npm ci from the source zip builds something else.
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages;
for (const name of ['esbuild', 'preact', 'leaflet', 'fflate']) {
  const installed = JSON.parse(fs.readFileSync(`node_modules/${name}/package.json`, 'utf8')).version;
  if (installed !== lock[`node_modules/${name}`].version) fail(`node_modules has ${name} ${installed}, package-lock.json ${lock[`node_modules/${name}`].version}: run npm ci`);
}

const version = JSON.parse(fs.readFileSync('src/static/manifest.json', 'utf8')).version;
const outdir = path.resolve('dist-zips');
fs.mkdirSync(outdir, { recursive: true });

// A local-time date, so the DOS timestamps fflate writes are the same in every time zone.
const MTIME = new Date(1980, 0, 1, 12);

function writeZip(name, files) {
  const entries = {};
  for (const [p, data] of [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) entries[p] = data;
  const file = path.join(outdir, `isplus-${version}-${name}.zip`);
  fs.writeFileSync(file, zipSync(entries, { level: 9, mtime: MTIME }));
  console.log(`${file} (${(fs.statSync(file).size / 1024).toFixed(1)} KiB)`);
}

const dirFiles = (dir) =>
  fs
    .readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .map((f) => [f.split(path.sep).join('/'), fs.readFileSync(path.join(dir, f))]);

for (const [name, flag, dir] of [
  ['chrome', [], 'dist'],
  ['firefox', ['--firefox'], 'dist-firefox'],
]) {
  execFileSync(process.execPath, ['scripts/build.mjs', ...flag], { stdio: 'inherit' });
  writeZip(name, dirFiles(dir));
}

// Not in the source zip: the mobile apps, agent tooling and research notes; none of them is part of the extension.
const EXCLUDED = /^(mobile|\.research|\.agents|\.claude)\//;
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && !EXCLUDED.test(f));
const npmVersion = execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim();
const howto = `# Building IS+ ${version} for Firefox from this source

Built with Node.js ${process.version} and npm ${npmVersion} on ${process.platform}.

\`\`\`sh
npm ci
node scripts/build.mjs --firefox
\`\`\`

The extension is then in \`dist-firefox/\`; its files are those of \`isplus-${version}-firefox.zip\`, byte for byte.
\`node scripts/package.mjs\` (needs this as a git checkout) also writes that zip, into \`dist-zips/\`.

The bundler is esbuild (\`scripts/build.mjs\`), which bundles and minifies \`src/\` and the npm dependencies
(preact, leaflet, fflate); \`manifest.json\` is derived from \`src/static/manifest.json\` there (\`firefoxManifest\`).
`;
writeZip('source', [...tracked.map((f) => [f, fs.readFileSync(f)]), ['SOURCE-BUILD.md', strToU8(howto)]]);
