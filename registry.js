// Compellio Registry API client, and the check against the TAR's smart contract. Works with Compellio's
// open-source Registry (DCAP.Web, no key) and with the hosted Gateway (API key). Endpoints and headers
// follow DCAP.Web and BCBCTI.
const crypto = require('node:crypto');

// RFC 8785 JSON canonicalization: keys sorted by UTF-16 code units, primitives written as JSON.stringify does.
const jcs = v =>
  v === null || typeof v !== 'object' ? JSON.stringify(v)
  : Array.isArray(v) ? `[${v.map(jcs).join(',')}]`
  : `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${jcs(v[k])}`).join(',')}}`;

// The checksum the registry keeps (and anchors on-chain) for each TAR version: SHA-256 of the canonical payload.
const checksum = data => '0x' + crypto.createHash('sha256').update(jcs(data), 'utf8').digest('hex').toUpperCase();
const norm = s => String(s ?? '').toLowerCase().replace(/^0x/, '');
const sameChecksum = (a, b) => norm(a) !== '' && norm(a) === norm(b);

const TAR_ID = /^urn:tar:[a-z0-9.]+:(0x)?[0-9a-f]+$/i;

async function request(what, url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
  } catch (cause) {
    throw new Error(`The ${what} at ${new URL(url).host} did not answer. Is it running? (docker compose up -d)`, { cause });
  }
}

function createRegistry({ url, apiKey, network, issuerDomain }) {
  const base = url.replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (apiKey) headers['X-Session-Key'] = apiKey;
  if (network) headers['X-Blockchain'] = network;
  if (issuerDomain) headers['X-Issuer-Domain'] = issuerDomain;

  async function call(method, path, body) {
    // Payloads go out already canonical, so a registry that hashes the raw body (DCAP.Web) and one that
    // canonicalizes first end up with the same checksum Vula recomputes when verifying.
    const res = await request('registry', base + path, { method, headers, body: body && jcs(body) });
    if (res.status === 404 && method === 'GET') return null;
    if (!res.ok) throw new Error(`Registry ${method} ${path} failed: ${res.status} ${(await res.text()).split('\n')[0].slice(0, 200)}`);
    return res.json();
  }

  return {
    create: data => call('POST', '/api/v1/TAR', data),
    update: (tarId, data) => call('PUT', `/api/v1/TAR/${tarId}`, data),
    get: tarId => call('GET', `/api/v1/TAR/${tarId}`),
    getVersion: (tarId, version) => call('GET', `/api/v1/TAR/version/${tarId}:${version}`),
    byReceipt: receipt => call('GET', `/api/v1/TAR/tarId/${receipt}`),
  };
}

// The checksum of every version, read from the TAR's smart contract itself, so a verifier does not have to trust
// the registry. The contract counts versions from 0, the API from 1: version n is at index n - 1.
async function chainChecksums(rpcUrl, tarId) {
  const to = `0x${norm(tarId.split(':').pop())}`;
  const call = async data => {
    const res = await request('blockchain', rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
    });
    if (!res.ok) throw new Error(`Blockchain call failed: ${res.status}`);
    const { result, error } = await res.json();
    if (!result) throw new Error(`Blockchain call failed: ${error?.message}`);
    return result;
  };
  const total = Number(await call('0x0644f83a')) || 0; // totalVersions(). An address with no contract answers "0x".
  return Promise.all(Array.from({ length: total }, (_, i) => call(`0x4c9c2757${i.toString(16).padStart(64, '0')}`))); // getChecksum(i)
}

module.exports = { jcs, checksum, sameChecksum, TAR_ID, createRegistry, chainChecksums };
