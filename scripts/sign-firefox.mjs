// Submits the Firefox build to AMO for signing, with the source zip AMO asks for.
// Usage: node scripts/sign-firefox.mjs --channel <listed|unlisted> [--amo-metadata <json file>]
//        node scripts/sign-firefox.mjs --check   (are the keys valid? one authenticated GET, nothing is uploaded)
// The AMO API key (JWT issuer) and secret are read from 1Password with the op CLI at run time and handed to web-ext
// in its environment, never on a command line (`ps` shows those), never printed or written anywhere.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';

const WEB_EXT = 'web-ext@10.9.0';
const KEYS = {
  issuer: 'op://MacBook Service Account/serbsoktyzkyhmsiaaf3xczsqa/qwelv55luinspm52bydu4qyqby',
  secret: 'op://MacBook Service Account/serbsoktyzkyhmsiaaf3xczsqa/hi235xntobayhxilgzrt7vy4ty',
};

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? undefined : argv[i + 1];
};
const fail = (msg) => {
  console.error(`sign-firefox: ${msg}`);
  process.exit(1);
};

function readKey(name) {
  try {
    const v = execFileSync('op', ['read', '--no-newline', KEYS[name]], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (!v) fail(`the AMO ${name} in 1Password (${KEYS[name]}) is empty`);
    return v;
  } catch (e) {
    fail(`cannot read the AMO ${name} from 1Password (${KEYS[name]}): ${String(e.stderr || e.message).trim()}`);
  }
}

const check = argv.includes('--check');
const channel = arg('channel');
if (!check && channel !== 'listed' && channel !== 'unlisted')
  fail('usage: --channel <listed|unlisted> [--amo-metadata <file>] (the first listed version needs the metadata: categories, licence), or --check');
const issuer = readKey('issuer');
const secret = readKey('secret');

if (check) {
  // AMO's JWT auth: HS256 over {iss, jti, iat, exp}, at most 5 minutes long.
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: issuer, jti: crypto.randomUUID(), iat, exp: iat + 60 })}`;
  const jwt = `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
  const res = await fetch('https://addons.mozilla.org/api/v5/accounts/profile/', { headers: { Authorization: `JWT ${jwt}` } });
  if (!res.ok) fail(`AMO refused the keys: HTTP ${res.status}`);
  console.log(`AMO accepted the keys (HTTP ${res.status})`);
  process.exit(0);
}

// The zips of the committed tree (package.mjs refuses a dirty one), so the upload and its source match.
execFileSync(process.execPath, ['scripts/package.mjs'], { stdio: 'inherit' });
const version = JSON.parse(fs.readFileSync('dist-firefox/manifest.json', 'utf8')).version;
const args = ['--yes', WEB_EXT, 'sign', '--source-dir', 'dist-firefox', '--artifacts-dir', 'dist-zips/signed', '--channel', channel];
args.push('--upload-source-code', `dist-zips/isplus-${version}-source.zip`);
if (arg('amo-metadata')) args.push('--amo-metadata', arg('amo-metadata'));
// web-ext is fetched (and its packages' install scripts run) in a step of its own, without the keys in the environment.
const fetched = spawnSync('npx', ['--yes', WEB_EXT, '--version'], { stdio: ['ignore', 'ignore', 'inherit'] });
if (fetched.status !== 0) fail(`cannot fetch ${WEB_EXT}: ${fetched.error ?? `exit ${fetched.status}, signal ${fetched.signal}`}`);
const run = spawnSync('npx', args, { stdio: 'inherit', env: { ...process.env, WEB_EXT_API_KEY: issuer, WEB_EXT_API_SECRET: secret } });
if (run.status !== 0) fail(`web-ext sign failed: ${run.error ?? `exit ${run.status}, signal ${run.signal}`}`);
