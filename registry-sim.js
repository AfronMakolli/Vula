// Offline stand-in for the Compellio Registry API, for `npm test` and `npm run sim`. It mirrors DCAP.Web's
// endpoints and checksum rule (SHA-256 of the raw JSON body). `npm start` uses the real Registry.
// opts.chain = { deploy(checksum) -> address, push(address, checksum) } puts a blockchain behind it; without one,
// nothing is anchored and the TAR ids are random.
// opts.delayMs > 0 mimics the hosted Gateway, which confirms registrations asynchronously (id stays null until then).
const http = require('node:http');
const fs = require('node:fs');
const crypto = require('node:crypto');

async function startRegistrySim(opts) {
  const records = fs.existsSync(opts.file) ? JSON.parse(fs.readFileSync(opts.file, 'utf8')) : [];
  const save = () => fs.writeFileSync(opts.file, JSON.stringify(records));
  const ready = r => Date.now() >= r.readyAt;
  const view = r => ({ id: ready(r) ? r.id : null, receipt: r.receipt, data: JSON.parse(r.raw), checksum: r.checksum, version: r.version, _sdHashes: null });

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(body ? JSON.stringify(body) : ''); };
    const path = new URL(req.url, 'http://sim').pathname;
    let m;

    if ((req.method === 'POST' && path === '/api/v1/TAR') || (req.method === 'PUT' && (m = path.match(/^\/api\/v1\/TAR\/(urn:tar:[^/]+)$/)))) {
      try { JSON.parse(raw); } catch { return send(400); }
      if (m && !records.some(r => r.id === m[1])) return send(404);
      const checksum = '0x' + crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
      const id = m ? m[1] : `urn:tar:eip155.31337:${await opts.chain?.deploy(checksum) ?? crypto.randomBytes(20).toString('hex')}`;
      if (m) await opts.chain?.push(id.split(':').pop(), checksum);
      const record = {
        id, receipt: crypto.randomUUID(), raw, checksum,
        version: records.filter(r => r.id === id).length + 1,
        readyAt: Date.now() + (opts.delayMs || 0),
      };
      records.push(record);
      save();
      return send(201, view(record));
    }
    if (req.method !== 'GET') return send(404);
    let found;
    if ((m = path.match(/^\/api\/v1\/TAR\/tarId\/([0-9a-f-]{36})$/))) found = records.find(r => r.receipt === m[1]);
    else if ((m = path.match(/^\/api\/v1\/TAR\/version\/(urn:tar:[^/]+):(\d+)$/))) found = records.find(r => r.id === m[1] && r.version === Number(m[2]) && ready(r));
    else if ((m = path.match(/^\/api\/v1\/TAR\/(urn:tar:[^/]+)$/))) found = records.filter(r => r.id === m[1] && ready(r)).at(-1);
    return found ? send(200, view(found)) : send(404);
  });

  await new Promise(resolve => server.listen(opts.port, '127.0.0.1', resolve));
  return { server, records };
}

module.exports = { startRegistrySim };
