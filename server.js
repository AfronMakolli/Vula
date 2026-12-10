// Vula: professional licences anyone can verify, registered on the Compellio Registry.
// A licence is one TAR; each issue, renewal, suspension, reinstatement or revocation adds a version to it.
const http = require('node:http');
const dgram = require('node:dgram');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { createRegistry, chainChecksums, checksum, sameChecksum, TAR_ID } = require('./registry');
const { ROOT_SCHEMA, licenceProfile } = require('./profiles');
const { startRegistrySim } = require('./registry-sim');
const views = require('./views');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
// Goes into permanent records, so the web address is included only when it is set. The automatic one changes.
const ISSUER = { name: process.env.ISSUER_NAME || 'Demo Chamber of Physicians', url: PUBLIC_URL || undefined };
const PREFIX = (process.env.LICENCE_PREFIX || 'DOC').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'DOC';
const PASSWORD = process.env.ISSUER_PASSWORD || crypto.randomBytes(6).toString('hex');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SIM_PORT = Number(process.env.SIM_PORT) || 8090;
const SIMULATED = process.argv.includes('--sim'); // npm run sim: no Docker, no blockchain, for working on the pages
const REGISTRY_URL = SIMULATED ? `http://127.0.0.1:${SIM_PORT}` : process.env.REGISTRY_URL || 'http://localhost:8080';
// The blockchain the Registry writes to. Same variable name as the Registry's own setting in docker-compose.yml,
// so one .env moves both to another network.
const CHAIN_URL = SIMULATED ? null : process.env.DCAP__BlockchainUrl || 'http://localhost:8545';

const registry = createRegistry({
  url: REGISTRY_URL,
  apiKey: process.env.REGISTRY_API_KEY,
  network: process.env.REGISTRY_NETWORK,
  issuerDomain: process.env.REGISTRY_ISSUER_DOMAIN,
});
Object.assign(views.site, {
  issuer: ISSUER.name,
  onChain: Boolean(CHAIN_URL),
  registry: SIMULATED ? 'offline simulator (no blockchain)' : `Compellio Registry at ${new URL(REGISTRY_URL).host}`,
});

// ponytail: one JSON file maps licence numbers to TAR ids; move to a database when several instances write.
fs.mkdirSync(DATA_DIR, { recursive: true });
// One file per registry and network, because a TAR exists only where it was registered.
const DB_FILE = path.join(DATA_DIR, `${[REGISTRY_URL, CHAIN_URL].filter(Boolean).map(u => new URL(u).host.replace(/[^\w.-]/g, '-')).join('_')}.json`);
const db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : { licences: {} };
const save = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));

class UserError extends Error {}

const today = () => new Date().toISOString().slice(0, 10);
const addYears = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + n); return d.toISOString().slice(0, 10); };
function text(value, label, min, max) {
  const v = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (v.length < min || v.length > max) throw new UserError(`${label} must be ${min} to ${max} characters.`);
  return v;
}
function years(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 10) throw new UserError('Validity must be 1 to 10 years.');
  return n;
}

// DCAP.Web answers once the TAR is on-chain. The hosted Gateway answers at once with a receipt, and `id` stays null
// until the TAR is on-chain. settle() handles both.
function settle(rec, res) {
  if (!res?.id) return;
  if (!TAR_ID.test(res.id)) throw new Error(`Registry returned an unexpected TAR id: ${res.id}`);
  Object.assign(rec, { tarId: res.id, version: res.version, current: rec.pending.payload, pending: null });
}
async function register(rec, payload, send) {
  const res = await send(payload);
  rec.pending = { receipt: res.receipt, payload };
  settle(rec, res);
}
async function refresh(rec) {
  if (!rec.pending) return;
  settle(rec, await registry.byReceipt(rec.pending.receipt));
  save();
}

// DCAP.Web cannot take concurrent registrations, and licence numbers are handed out in order: one write at a time.
let writes = Promise.resolve();
const serially = fn => { const run = writes.then(fn); writes = run.catch(() => {}); return run; };

async function registerOnce(key, payload) {
  // Registers again if the payload changed or the registry was wiped (docker compose down -v). Comparing the content
  // matters: a wiped local chain hands out the same contract addresses again, so the old id can hold another record.
  const tarId = db[key]?.tarId;
  if (!db[key] || (tarId && !sameChecksum((await registry.get(tarId))?.checksum, checksum(payload)))) {
    const rec = { tarId: null };
    await register(rec, payload, registry.create);
    db[key] = rec;
    save();
  }
  await refresh(db[key]);
  if (!db[key].tarId) throw new UserError('The licence profile is still being registered. Try again in a minute.');
  return db[key].tarId;
}
const profileId = async () => registerOnce('profile', licenceProfile(await registerOnce('rootSchema', ROOT_SCHEMA), ISSUER));

const issue = form => serially(async () => {
  const name = text(form.name, 'Name', 2, 100);
  const profession = text(form.profession, 'Profession', 2, 100);
  const valid = years(form.years);
  const context = await profileId();
  const from = today();
  const series = `${PREFIX}-${from.slice(0, 4)}-`;
  const number = series + String(Object.keys(db.licences).filter(n => n.startsWith(series)).length + 1).padStart(4, '0');
  const rec = { number, tarId: null };
  await register(rec, {
    '@context': context,
    '@type': 'ProfessionalLicence',
    licenceNumber: number,
    holder: { name, profession },
    issuer: ISSUER,
    status: 'active',
    validFrom: from,
    validUntil: addYears(from, valid),
    event: { type: 'issued', date: from },
  }, registry.create);
  db.licences[number] = rec;
  save();
  return number;
});

const ACTIONS = {
  renew: { from: ['active'], to: 'active', event: 'renewed' },
  suspend: { from: ['active'], to: 'suspended', event: 'suspended', reason: true },
  reinstate: { from: ['suspended'], to: 'active', event: 'reinstated' },
  revoke: { from: ['active', 'suspended'], to: 'revoked', event: 'revoked', reason: true },
};

const act = (number, form) => serially(async () => {
  const rec = db.licences[number];
  const action = Object.hasOwn(ACTIONS, form.action) ? ACTIONS[form.action] : null;
  if (!rec || !action) throw new UserError('Unknown licence or action.');
  await refresh(rec);
  if (rec.pending) throw new UserError('The previous change is still being registered. Try again in a minute.');
  if (!action.from.includes(rec.current.status)) throw new UserError(`A ${rec.current.status} licence cannot be ${action.event}.`);
  const note = form.note?.trim() ? text(form.note, 'Reason', 3, 300) : undefined;
  if (action.reason && !note) throw new UserError('Give a reason. It is shown on the public page.');
  if (form.action === 'revoke' && form.confirm !== 'yes') throw new UserError('Tick the box to confirm. Revocation is permanent.');
  const date = today();
  const next = { ...rec.current, status: action.to, event: { type: action.event, date, note } };
  if (form.action === 'renew') next.validUntil = addYears(rec.current.validUntil > date ? rec.current.validUntil : date, years(form.years));
  // DCAP.Web reports success even if an update never reaches the blockchain, and that licence can then never verify
  // again. So send nothing unless the blockchain answers.
  if (CHAIN_URL) await chainChecksums(CHAIN_URL, rec.tarId);
  await register(rec, next, data => registry.update(rec.tarId, data));
  save();
});

// Live check: read every version of the licence's TAR from the registry, recompute its checksum (SHA-256 of the
// RFC 8785 canonical JSON) and compare it with the one in the TAR's smart contract. An edited record fails here,
// and so does a registry that leaves out the latest version, for example to hide a suspension.
async function check(number) {
  const rec = db.licences[number];
  if (!rec) return null;
  // A change reaches the blockchain a moment before the registry lists it. Let it finish, or it looks like tampering.
  await writes; // ponytail: waits for every queued change; wait per licence once issuers write in bulk
  await refresh(rec);
  if (!rec.tarId) return { rec, pending: true };
  const [latest, onChain] = await Promise.all([registry.get(rec.tarId), CHAIN_URL && chainChecksums(CHAIN_URL, rec.tarId)]);
  if (!latest) return null; // the registry no longer has it: "not found, treat as invalid"
  const older = await Promise.all(Array.from({ length: (latest.version || 1) - 1 }, (_, i) => registry.getVersion(rec.tarId, i + 1)));
  const versions = [...older, latest].map((tar, i) => ({
    version: i + 1,
    data: tar?.data,
    checksum: tar?.checksum,
    intact: Boolean(tar?.data) && sameChecksum(checksum(tar.data), tar.checksum) && tar.data.licenceNumber === number
      && (!onChain || sameChecksum(onChain[i], tar.checksum)),
  })).reverse();
  const data = latest.data;
  // Versions on the blockchain that the registry left out. One more is normal while the Gateway confirms a change.
  const hidden = onChain ? Math.max(0, onChain.length - versions.length - (rec.pending ? 1 : 0)) : 0;
  const intact = !hidden && versions.every(v => v.intact);
  if (intact && !rec.pending) rec.current = data; // picks up a change that landed after its request timed out
  const status = !intact ? 'unverified' : data.status !== 'active' ? data.status : data.validUntil < today() ? 'expired' : 'valid';
  return { rec, tarId: rec.tarId, data, status, versions, intact, hidden, checkedAt: new Date().toISOString() };
}

const CSP = "default-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'";
const STATIC = {
  '/style.css': 'text/css; charset=utf-8', '/app.js': 'text/javascript; charset=utf-8',
  '/mark.svg': 'image/svg+xml', '/rosette.svg': 'image/svg+xml',
};

function authorized(req) {
  const [scheme, encoded = ''] = (req.headers.authorization || '').split(' ');
  const password = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
  const digest = s => crypto.createHash('sha256').update(s).digest();
  return scheme === 'Basic' && crypto.timingSafeEqual(digest(password), digest(PASSWORD));
}
function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
}
async function readForm(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16_384) throw new UserError('Form too large.');
    chunks.push(chunk);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

// A phone cannot open "localhost", so without PUBLIC_URL the QR codes use this computer's own address, looked up each
// time because it changes with the network. Connecting a UDP socket sends nothing; it makes the system pick the right
// address (Docker and VirtualBox add others that a phone cannot reach).
const ownAddress = () => new Promise(resolve => {
  const socket = dgram.createSocket('udp4');
  socket.connect(80, '192.0.2.1', err => { resolve(err ? 'localhost' : socket.address().address); socket.close(); });
});
const publicUrl = async () => PUBLIC_URL || `http://${await ownAddress()}:${PORT}`;
async function qr(number) {
  const url = `${await publicUrl()}/v/${number}`;
  return { url, svg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) };
}

async function route(req, res, url) {
  const send = (code, body, type = 'text/html; charset=utf-8') => {
    // Not no-referrer: under it browsers send `Origin: null` on same-origin POSTs, which sameOrigin() rejects.
    res.writeHead(code, { 'Content-Type': type, 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
    res.end(body);
  };
  const redirect = to => { res.writeHead(303, { Location: to }); res.end(); };
  const p = url.pathname;
  let m;

  if (req.method === 'GET' && Object.hasOwn(STATIC, p)) return send(200, fs.readFileSync(path.join(__dirname, 'public', p)), STATIC[p]);
  if (req.method === 'GET' && p === '/') return send(200, views.home());
  if (req.method === 'GET' && p === '/lookup') return redirect(`/v/${encodeURIComponent((url.searchParams.get('number') || '').trim().toUpperCase())}`);
  if (req.method === 'GET' && (m = p.match(/^\/v\/([A-Za-z0-9-]{1,40})$/))) {
    const number = m[1].toUpperCase();
    const result = await check(number);
    return send(result ? 200 : 404, views.verify(number, result));
  }

  if (p === '/issuer' || p.startsWith('/issuer/')) {
    if (!authorized(req)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Vula issuer console", charset="UTF-8"' });
      return res.end('Issuer login required.');
    }
    if (req.method === 'POST' && !sameOrigin(req)) return send(403, views.message('Blocked', 'Cross-site form submissions are not accepted.'));
    if (req.method === 'GET' && p === '/issuer') {
      await Promise.all(Object.values(db.licences).map(rec => refresh(rec).catch(() => {})));
      return send(200, views.dashboard(Object.values(db.licences).reverse()));
    }
    if (req.method === 'POST' && p === '/issuer/licences') return redirect(`/issuer/licences/${await issue(await readForm(req))}?done=issued`);
    if ((m = p.match(/^\/issuer\/licences\/([A-Z0-9-]{1,40})(\/print)?$/)) && Object.hasOwn(db.licences, m[1])) {
      const number = m[1];
      if (req.method === 'POST' && !m[2]) {
        const form = await readForm(req);
        await act(number, form);
        return redirect(`/issuer/licences/${number}?done=${encodeURIComponent(form.action)}`);
      }
      if (req.method === 'GET') {
        const [result, code] = await Promise.all([check(number), qr(number)]);
        if (!result) throw new Error(`The registry has no record of ${number}. If it was wiped, delete the data folder to start over.`);
        return send(200, m[2] ? views.print(result, code) : views.licence(result, code, url.searchParams.get('done')));
      }
    }
  }
  send(404, views.message('Not found', 'There is no page here.'));
}

const server = http.createServer(async (req, res) => {
  const p = (req.url || '/').split('?')[0];
  try {
    await route(req, res, new URL(req.url || '/', 'http://localhost'));
  } catch (err) {
    if (!(err instanceof UserError)) console.error(err);
    if (res.headersSent) return res.end();
    const issuerPage = p.startsWith('/issuer');
    const back = !issuerPage ? '/' : p === '/issuer/licences' ? '/issuer' : p.replace(/\/print$/, '');
    const [code, title, detail] = err instanceof UserError ? [400, 'Please check', err.message]
      : [502, 'Registry problem', issuerPage ? err.message : 'The registry could not be reached. Try again in a minute.'];
    res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': CSP });
    res.end(views.message(title, detail, back));
  }
});

if (require.main === module) {
  (async () => {
    if (SIMULATED) await startRegistrySim({ port: SIM_PORT, file: path.join(DATA_DIR, 'registry-sim.json') });
    server.listen(PORT, async () => {
      console.log(`Vula is running at http://localhost:${PORT}. Its QR codes open ${await publicUrl()}`);
      console.log(`Issuer console: http://localhost:${PORT}/issuer (any username, password ${process.env.ISSUER_PASSWORD ? 'from ISSUER_PASSWORD' : PASSWORD})`);
      console.log(SIMULATED
        ? 'Registry: offline simulator, no blockchain. Use npm start for the real Registry.'
        : `Registry: ${REGISTRY_URL}, checked against the blockchain at ${new URL(CHAIN_URL).host}`);
      // Registered once per registry, up front so the first licence is not kept waiting. Also shows if the Registry is down.
      serially(profileId).then(id => console.log(`Licence profile: ${id}`), err => console.error(err.message));
    });
  })();
}

module.exports = { issue, act, check, publicUrl, db, server };
