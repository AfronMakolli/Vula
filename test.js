// Self-check, run with `npm test`: drives Vula against the registry simulator and a stand-in blockchain.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { jcs, checksum, createRegistry } = require('./registry');
const { startRegistrySim } = require('./registry-sim');

// Stand-in blockchain: one list of checksums per TAR contract, answering eth_call the way the real contract does.
const contracts = new Map();
let chainDown = false;
const chain = {
  deploy(sum) { const address = crypto.randomBytes(20).toString('hex'); contracts.set(address, [sum]); return address; },
  push(address, sum) { contracts.get(address).push(sum); },
};
const rpc = http.createServer(async (req, res) => {
  if (chainDown) return res.writeHead(503).end();
  let body = '';
  for await (const chunk of req) body += chunk;
  const { to, data } = JSON.parse(body).params[0];
  const sums = contracts.get(to.slice(2)) || [];
  const word = data === '0x0644f83a' ? sums.length.toString(16) : sums[Number(`0x${data.slice(10)}`)].slice(2);
  res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: `0x${word.padStart(64, '0')}` }));
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vula-'));
const simOptions = { port: 0, file: path.join(dir, 'registry-sim.json'), delayMs: 0, chain };
let sim;
let registry;
let vula;

before(async () => {
  sim = await startRegistrySim(simOptions);
  await new Promise(resolve => rpc.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, {
    REGISTRY_URL: `http://127.0.0.1:${sim.server.address().port}`,
    DCAP__BlockchainUrl: `http://127.0.0.1:${rpc.address().port}`,
    DATA_DIR: dir,
    ISSUER_PASSWORD: 'test-password',
  });
  registry = createRegistry({ url: process.env.REGISTRY_URL });
  vula = require('./server');
});
after(() => { sim.server.close(); rpc.close(); });

test('canonical JSON: sorted keys, no whitespace, undefined dropped, UTF-8 kept', () => {
  assert.equal(jcs({ b: [2, 1], a: { y: 'ë', x: null }, c: undefined }), '{"a":{"x":null,"y":"ë"},"b":[2,1]}');
});

test('each status change is a new version of the same TAR', async () => {
  const number = await vula.issue({ name: 'Arta Berisha', profession: 'General practitioner', years: '5' });
  let r = await vula.check(number);
  assert.equal(r.status, 'valid');
  assert.equal(r.versions.length, 1);

  const { validUntil } = r.data;
  await vula.act(number, { action: 'renew', years: '2' });
  r = await vula.check(number);
  assert.equal(r.status, 'valid');
  assert.equal(Number(r.data.validUntil.slice(0, 4)), Number(validUntil.slice(0, 4)) + 2);

  await vula.act(number, { action: 'suspend', note: 'Under disciplinary review' });
  r = await vula.check(number);
  assert.equal(r.status, 'suspended');
  assert.deepEqual(r.versions.map(v => v.data.event.type), ['suspended', 'renewed', 'issued']);
  await assert.rejects(vula.act(number, { action: 'renew', years: '1' }), /cannot be renewed/);

  await vula.act(number, { action: 'reinstate' });
  await assert.rejects(vula.act(number, { action: 'revoke', note: 'Struck off' }), /confirm/);
  await vula.act(number, { action: 'revoke', note: 'Struck off the register', confirm: 'yes' });
  r = await vula.check(number);
  assert.equal(r.status, 'revoked');
  assert.equal(r.versions.length, 5);
  assert.ok(r.intact);
  await assert.rejects(vula.act(number, { action: 'reinstate' }), /cannot be reinstated/);
});

test("a licence names its profile TAR, which names Compellio's root schema TAR", async () => {
  const number = await vula.issue({ name: 'Liridon Shala', profession: 'Engineer', years: '1' });
  const licence = (await vula.check(number)).data;
  const profile = await registry.get(licence['@context']);
  assert.ok(profile.data['@context'][1].licenceNumber, 'the profile describes the licence fields');
  const root = await registry.get(profile.data['@context'][0]);
  assert.equal(root.data['@id'], 'https://gateway.satp.ietf.org/asset_schema/');
  // No PUBLIC_URL here, and this computer's own address changes with the network: it must stay out of permanent records.
  assert.deepEqual(licence.issuer, { name: 'Demo Chamber of Physicians' });
  assert.deepEqual(profile.data['schema:organization'], { 'schema:name': 'Demo Chamber of Physicians' });
});

test('QR codes carry an address a phone can open', async t => {
  const { hostname } = new URL(await vula.publicUrl());
  if (hostname === 'localhost') return t.skip('this computer has no network connection');
  assert.ok(Object.values(os.networkInterfaces()).flat().some(a => a.address === hostname && !a.internal), hostname);
});

test('the blockchain catches a registry that edits a record, with or without its checksum', async () => {
  const number = await vula.issue({ name: 'Dardan Krasniqi', profession: 'Dentist', years: '3' });
  const record = sim.records.at(-1);
  record.raw = record.raw.replace('Dentist', 'Surgeon');
  assert.equal((await vula.check(number)).status, 'unverified');
  record.checksum = checksum(JSON.parse(record.raw));
  assert.equal((await vula.check(number)).status, 'unverified');
});

test('the blockchain catches a registry that hides a suspension', async () => {
  const number = await vula.issue({ name: 'Vjosa Morina', profession: 'Surgeon', years: '3' });
  await vula.act(number, { action: 'suspend', note: 'Under investigation' });
  sim.records.pop();
  const r = await vula.check(number);
  assert.equal(r.status, 'unverified');
  assert.equal(r.hidden, 1);
});

test('an update that never reached the blockchain is not trusted', async () => {
  const number = await vula.issue({ name: 'Ilir Bytyqi', profession: 'Architect', years: '3' });
  const { push } = chain;
  chain.push = () => {}; // DCAP.Web answers 201 even when writing an update to the blockchain fails
  try { await vula.act(number, { action: 'renew', years: '1' }); } finally { chain.push = push; }
  assert.equal((await vula.check(number)).status, 'unverified');
});

test('no change is sent while the blockchain is down', async () => {
  const number = await vula.issue({ name: 'Agim Zeka', profession: 'Dentist', years: '3' });
  chainDown = true;
  try { await assert.rejects(vula.act(number, { action: 'renew', years: '1' }), /Blockchain call failed/); } finally { chainDown = false; }
  const r = await vula.check(number);
  assert.equal(r.status, 'valid');
  assert.equal(r.versions.length, 1);
});

test('a change that landed after its request timed out is picked up', async () => {
  const number = await vula.issue({ name: 'Besa Rama', profession: 'Nurse', years: '2' });
  const { tarId, current } = vula.db.licences[number];
  await registry.update(tarId, { ...current, status: 'suspended' });
  assert.equal((await vula.check(number)).status, 'suspended');
  await assert.rejects(vula.act(number, { action: 'renew', years: '1' }), /cannot be renewed/);
});

test('a Gateway-style registration stays pending until the registry confirms it', async () => {
  simOptions.delayMs = 150;
  try {
    const number = await vula.issue({ name: 'Blerta Gashi', profession: 'Pharmacist', years: '1' });
    assert.equal((await vula.check(number)).pending, true);
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.equal((await vula.check(number)).status, 'valid');
    await vula.act(number, { action: 'suspend', note: 'Annual fee unpaid' });
    await assert.rejects(vula.act(number, { action: 'reinstate' }), /still being registered/);
    assert.equal((await vula.check(number)).status, 'valid', 'public page keeps the last confirmed version');
  } finally {
    simOptions.delayMs = 0;
  }
});

test('after the registry is wiped, old licences are not found and new ones get a fresh profile', async () => {
  const number = await vula.issue({ name: 'Genta Kelmendi', profession: 'Midwife', years: '2' });
  const oldRoot = vula.db.rootSchema.tarId;
  sim.records.length = 0;
  // A wiped local chain hands out the same contract addresses again, so an old id can now hold another record.
  sim.records.push({ id: oldRoot, receipt: 'x', raw: '{}', checksum: checksum({}), version: 1, readyAt: 0 });
  assert.equal(await vula.check(number), null);
  const next = await vula.issue({ name: 'Fatos Hoti', profession: 'Dentist', years: '2' });
  const profile = await registry.get((await vula.check(next)).data['@context']);
  const root = await registry.get(profile.data['@context'][0]);
  assert.equal(root.data['@id'], 'https://gateway.satp.ietf.org/asset_schema/');
});

test('every answer gets its own stamp, and only a valid licence says "Valid"', () => {
  const views = require('./views');
  const sum = `0x${'AB12'.repeat(16)}`;
  const tarId = 'urn:tar:eip155.31337:0xa85233c63b9ee964add6f2cffe00fd84eb32338f';
  const record = {
    holder: { name: '<b>Valid</b>', profession: 'Nurse' }, issuer: { name: 'Chamber' },
    validFrom: '2026-12-10', validUntil: '2031-12-10', event: { type: 'issued', date: '2026-12-10' },
  };
  const show = (status, data = record) => views.verify('DOC-2026-0001', {
    rec: {}, tarId, data, status, intact: status !== 'unverified', hidden: 0, checkedAt: '2026-12-10T13:24:05.000Z',
    versions: [{ version: 1, data, checksum: sum, intact: status !== 'unverified' }],
  });
  const words = { valid: 'Valid', suspended: 'Suspended', revoked: 'Revoked', expired: 'Expired', unverified: 'Not verified', constructor: 'Not verified' };
  for (const [status, word] of Object.entries(words)) {
    const html = show(status);
    assert.match(html, new RegExp(`Checked 10 Dec 2026 · 13:24 UTC[^]*?<b>${word}</b>`), status);
    assert.equal(html.includes('<b>Valid</b>'), status === 'valid', `${status}: the holder's name must not fake a stamp`);
    assert.ok(html.includes(sum) && html.includes(tarId), 'the full proof stays on the page');
  }
  assert.match(views.verify('DOC-2026-0001', null), /<h1[^]*<b>Not found<\/b>/);
  assert.match(views.verify('DOC-2026-0001', { rec: {}, pending: true }), /<h1[^]*<b>Pending<\/b>/);
  // A tampered registry can send anything. That is still an answer, not an error page.
  for (const broken of [null, {}, { validUntil: 'soon', event: 'x' }]) assert.match(show('unverified', broken), /<b>Not verified<\/b>/);
});

test('pages render, and the issuer console needs the password', async () => {
  await new Promise(resolve => vula.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${vula.server.address().port}`;
  const auth = { Authorization: `Basic ${Buffer.from('issuer:test-password').toString('base64')}` };
  try {
    assert.equal((await fetch(`${base}/issuer`)).status, 401);
    const issued = await fetch(`${base}/issuer/licences`, {
      method: 'POST', redirect: 'manual',
      headers: { ...auth, Origin: base, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'name=Era+Hoxha&profession=Nurse&years=2',
    });
    assert.equal(issued.status, 303);
    const licencePath = issued.headers.get('location').split('?')[0];
    const number = licencePath.split('/').pop();
    const crossSite = await fetch(base + licencePath, {
      method: 'POST', headers: { ...auth, Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'action=revoke',
    });
    assert.equal(crossSite.status, 403);
    for (const [url, headers, status, expected] of [
      ['/', {}, 200, /valid <em>today<\/em>/],
      ['/issuer', auth, 200, /Era Hoxha/],
      [licencePath, auth, 200, new RegExp(`<svg[^]*Opens <span class="mono">${await vula.publicUrl()}/v/${number}<`)],
      [`${licencePath}/print`, auth, 200, /<svg[^]*Scan to check/],
      [`/v/${number.toLowerCase()}`, {}, 200, /Valid/],
      [`/v/${number}`, {}, 200, /matches the blockchain/],
      ['/v/DOC-1999-0001', {}, 404, /Not found/],
      ['/mark.svg', {}, 200, /<svg/],
      ['/rosette.svg', {}, 200, /<svg/],
    ]) {
      const res = await fetch(base + url, { headers });
      assert.equal(res.status, status, url);
      // Under no-referrer browsers send `Origin: null` with the console's own forms, and they are refused.
      assert.equal(res.headers.get('referrer-policy'), 'same-origin', url);
      assert.match(await res.text(), expected, url);
    }
  } finally {
    vula.server.close();
  }
});
