// HTML for Vula's pages. Everything that comes from a form or from the registry goes through esc() or day().
// The look is a passport: a burgundy cover, a powder-white page, and ink stamps for every status.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);
const site = { issuer: '', registry: '', onChain: false };
const today = () => new Date().toISOString().slice(0, 10);
// 2026-12-10 becomes 10 Dec 2026. Anything that is not a date is shown as it is.
function day(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? esc(iso) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

const STATUS = {
  valid: { label: 'Valid', sq: 'E vlefshme', note: 'This licence is in force today.' },
  suspended: { label: 'Suspended', sq: 'E pezulluar', note: 'The holder may not practise until the licence is reinstated.' },
  revoked: { label: 'Revoked', sq: 'E revokuar', note: 'This licence has been permanently withdrawn.' },
  expired: { label: 'Expired', sq: 'E skaduar', note: 'This licence was not renewed in time.' },
  pending: { label: 'Pending', sq: 'Në pritje', note: 'This licence is still being registered. Check again in a minute.' },
  unverified: { label: 'Not verified', sq: 'E paverifikuar', note: 'This record does not match its registered proof. Do not rely on this licence.' },
  missing: { label: 'Not found', sq: 'Nuk u gjet', note: 'Treat the licence as invalid until it is found.' },
};
const known = status => (own(STATUS, status) ? status : 'unverified');
const EVENTS = { issued: 'Issued', renewed: 'Renewed', suspended: 'Suspended', reinstated: 'Reinstated', revoked: 'Revoked' };
const DONE = {
  issued: 'Licence issued and registered as a new TAR.',
  renew: 'Renewal registered as a new version of the TAR.',
  suspend: 'Suspension registered as a new version of the TAR.',
  reinstate: 'Reinstatement registered as a new version of the TAR.',
  revoke: 'Revocation registered as a new version of the TAR.',
};

// Status from the cached payload, for the issuer's list. Public pages use the live, checksum-checked status.
const quickStatus = rec => !rec.current ? 'pending'
  : rec.current.status !== 'active' ? rec.current.status
  : rec.current.validUntil < today() ? 'expired' : 'valid';

const yearOptions = selected => [1, 2, 3, 4, 5]
  .map(y => `<option value="${y}"${y === selected ? ' selected' : ''}>${y} year${y > 1 ? 's' : ''}</option>`).join('');

const page = (title, body, { kind = '', hero = '' } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#3a0d1c">
<meta name="format-detection" content="telephone=no">
<title>${esc(title)} · Vula</title>
<link rel="icon" href="/mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head>
<body class="${kind}">
<header class="cover"><div>
  <a class="brand" href="/"><span class="mark" aria-hidden="true"></span>Vula</a>
  <p>${esc(site.issuer)}</p>${hero}
</div></header>
<main class="sheet">${body}</main>
<footer>Registry: ${esc(site.registry)}</footer>
</body>
</html>`;

// The answer, as a large ink stamp. It carries the time of the check, because the question is "valid today?".
// `note` and `more` are HTML.
function stamp(status, { at = new Date().toISOString(), note, more = '' } = {}) {
  const key = known(status);
  const s = STATUS[key];
  return `<div class="answer" role="status">
  <div class="stamp ${key}"><small>Checked ${day(at.slice(0, 10))} · ${esc(at.slice(11, 16))} UTC</small><b>${s.label}</b><small lang="sq">${s.sq}</small></div>
  <p>${note || s.note}</p>${more}
</div>`;
}
const mini = (kind, word, date = '') => `<span class="mini ${kind}"><b>${word}</b>${date && ` <span>${date}</span>`}</span>`;

const data = (d, number) => `<dl class="data">
  <div class="name"><dt>Holder</dt><dd>${esc(d.holder?.name)}</dd></div>
  <div><dt>Profession</dt><dd>${esc(d.holder?.profession)}</dd></div>
  <div><dt>Licence number</dt><dd>${esc(number)}</dd></div>
  <div><dt>Valid from</dt><dd>${day(d.validFrom)}</dd></div>
  <div><dt>Valid until</dt><dd>${day(d.validUntil)}</dd></div>
  <div class="full"><dt>Issued by</dt><dd>${esc(d.issuer?.name)}</dd></div>
</dl>`;

// Like the machine-readable lines at the foot of a passport page: the latest checksum, 64 characters in two lines.
function proof(r) {
  const n = r.versions.length;
  const where = site.onChain ? 'on the blockchain' : 'in the registry';
  const verdict = r.hidden ? `✕ The blockchain holds ${n + r.hidden} versions of this record, but the registry shows only ${n}. The latest change is missing.`
    : !r.intact ? `✕ At least one version does not match the checksum stored ${where}.`
    : n === 1 ? `✓ This record matches the checksum stored ${where}.`
    : `✓ All ${n} versions of this record match the checksums stored ${where}.`;
  const sum = String(r.versions[0].checksum ?? '').replace(/^0x/i, '');
  return `<section class="zone ${r.intact ? 'valid' : 'unverified'}">
  <h2 class="sr">Proof</h2>
  <p>${verdict}</p>
  <code>${esc(sum.slice(0, 32))}<br>${esc(sum.slice(32, 64))}</code>
</section>`;
}

const history = versions => `<section class="part"><h2>History</h2><ol class="history">${versions.map(v => {
  const e = v.data?.event || {};
  const word = own(EVENTS, e.type);
  const until = ['issued', 'renewed'].includes(e.type) ? `Valid until ${day(v.data.validUntil)}` : '';
  return `
  <li>${mini(v.intact && word ? e.type : 'unverified', word || 'Unknown', day(e.date))}
    <div>${e.note || until ? `<p>${e.note ? esc(e.note) : until}</p>` : ''}<p class="small muted">Version ${v.version} <span>${v.intact ? `✓ matches the ${site.onChain ? 'blockchain' : 'registry'}` : '<b class="unverified">✕ does not match</b>'}</span></p></div></li>`;
}).join('')}
</ol></section>`;

const evidence = r => `<details class="part evidence"><summary>Check it yourself</summary>
  <p>Each checksum is the SHA-256 of that version's canonical JSON (RFC 8785), recomputed here and compared with ${site.onChain ? "the one in the TAR's smart contract, read directly from the blockchain" : "the registry's"}.</p>
  <dl><dt>TAR id</dt><dd>${esc(r.tarId)}</dd>${r.versions.map(v => `<dt>Version ${v.version}</dt><dd>${esc(v.checksum || 'no checksum')}</dd>`).join('')}</dl>
</details>`;

const home = () => page('Check a licence', `<ol class="steps">
  <li>${mini('issued', 'Issued')}<h2>A chamber issues the licence</h2><p>It is registered as a Tokenised Asset Record (TAR) on the Compellio Registry.</p></li>
  <li>${mini('suspended', 'Suspended')}<h2>Every change is stamped</h2><p>Each renewal, suspension or revocation becomes a new version of the same TAR.</p></li>
  <li>${mini('valid', 'Valid')}<h2>Anyone can check it</h2><p>The QR code shows today's status and the full history, checked against the registered checksums.</p></li>
</ol>
<p class="part center"><a href="/issuer">Issuer console</a></p>`, { kind: 'home', hero: `
  <div class="hero">
    <h1>Is this licence valid <em>today</em>?</h1>
    <p>Scan the QR code on a professional's licence, or enter its number. Vula checks it live against the Compellio Registry${site.onChain ? ' and the blockchain' : ''}.</p>
    <form action="/lookup" method="get" class="lookup">
      <input name="number" required placeholder="e.g. DOC-2026-0001" aria-label="Licence number" autocomplete="off">
      <button>Check</button>
    </form>
  </div>` });

function verify(number, r) {
  const h1 = `<h1 class="sr">Licence ${esc(number)}</h1>`;
  if (!r) {
    return page('Licence not found', `${h1}${stamp('missing', { note: `No licence numbered ${esc(number)} is registered by ${esc(site.issuer)}. Check the number, and treat the licence as invalid until it is found.` })}
<p class="part center"><a href="/">Check another licence</a></p>`);
  }
  if (r.pending) return page(`Licence ${number}`, `${h1}${stamp('pending')}<p class="part center muted">Licence number ${esc(number)}</p>`);
  const d = r.data || {};
  const reason = ['suspended', 'revoked'].includes(r.status) && d.event?.note ? `<p class="reason">Reason: ${esc(d.event.note)}</p>` : '';
  const changing = r.rec.pending ? '<p class="reason">A change to this licence is being registered right now.</p>' : '';
  return page(`Licence ${number}`, `${h1}
${stamp(r.status, { at: r.checkedAt, more: reason + changing })}
${data(d, number)}
${proof(r)}
${history(r.versions)}
${evidence(r)}`);
}

function dashboard(licences) {
  const rows = licences.map(rec => {
    const d = rec.current || rec.pending?.payload || {};
    const s = known(quickStatus(rec));
    return `<tr>
  <td><a href="/issuer/licences/${esc(rec.number)}">${esc(rec.number)}</a></td>
  <td>${esc(d.holder?.name)}</td>
  <td>${esc(d.holder?.profession)}</td>
  <td>${mini(s, STATUS[s].label)}${rec.current && rec.pending ? ` ${mini('pending', 'Change pending')}` : ''}</td>
  <td>${day(d.validUntil)}</td>
</tr>`;
  }).join('');
  return page('Issuer console', `<section class="part">
  <h1>Issuer console</h1>
  <h2>Issue a licence</h2>
  <form method="post" action="/issuer/licences" class="issue">
    <label>Full name <input name="name" required minlength="2" maxlength="100" autocomplete="off"></label>
    <label>Profession or specialty <input name="profession" required minlength="2" maxlength="100" placeholder="e.g. General practitioner"></label>
    <label>Valid for <select name="years">${yearOptions(5)}</select></label>
    <button>Issue and register</button>
  </form>
</section>
<section class="part">
  <h2>Licences</h2>
  ${licences.length
    ? `<div class="table-wrap"><table><thead><tr><th>Number</th><th>Holder</th><th>Profession</th><th>Status</th><th>Valid until</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p class="muted">No licences yet. Issue the first one above.</p>'}
</section>`, { kind: 'wide' });
}

function licence(r, qr, done) {
  const rec = r.rec;
  const d = rec.current || rec.pending.payload;
  const revokeForm = `
<form method="post" class="action"><input type="hidden" name="action" value="revoke">
  <label>Reason, shown publicly <input name="note" required minlength="3" maxlength="300" placeholder="e.g. Removed from the register"></label>
  <label class="check"><input type="checkbox" name="confirm" value="yes" required> I understand revocation is permanent</label>
  <button class="danger">Revoke</button>
</form>`;
  const actions = rec.pending ? '<p class="muted">Actions unlock when the registry confirms the last change. Reload the page in a minute.</p>'
    : rec.current.status === 'revoked' ? '<p class="muted">Revocation is final. This licence cannot change any more.</p>'
    : rec.current.status === 'active' ? `
<form method="post" class="action"><input type="hidden" name="action" value="renew">
  <label>Renew for <select name="years">${yearOptions(5)}</select></label>
  <button>Renew</button>
</form>
<form method="post" class="action"><input type="hidden" name="action" value="suspend">
  <label>Reason, shown publicly <input name="note" required minlength="3" maxlength="300" placeholder="e.g. Under disciplinary review"></label>
  <button class="warn">Suspend</button>
</form>${revokeForm}`
    : `
<form method="post" class="action"><input type="hidden" name="action" value="reinstate">
  <label>Note, shown publicly (optional) <input name="note" maxlength="300"></label>
  <button>Reinstate</button>
</form>${revokeForm}`;
  const flash = own(DONE, done) ? `<p class="flash">${DONE[done]}${rec.pending ? ' Waiting for the registry to confirm it.' : ''}</p>` : '';
  return page(`Licence ${rec.number}`, `${flash}
<h1 class="sr">Licence ${esc(rec.number)}</h1>
<div class="split">
  <div>
    <p class="back"><a href="/issuer">All licences</a></p>
    ${stamp(r.pending ? 'pending' : r.status, { at: r.checkedAt })}
    ${data(d, rec.number)}
    <section class="part ruled"><h2>Change status</h2>${actions}</section>
    ${r.pending ? '' : `${proof(r)}${history(r.versions)}${evidence(r)}`}
  </div>
  <aside class="qr">
    ${qr.svg}
    <p class="small">Opens <span class="mono">${esc(qr.url)}</span></p>
    <p><a href="/v/${esc(rec.number)}">Open public page</a><br><a href="/issuer/licences/${esc(rec.number)}/print">Print licence card</a></p>
  </aside>
</div>`, { kind: 'wide' });
}

function print(r, qr) {
  const rec = r.rec;
  const d = rec.current || rec.pending.payload;
  return page(`Licence card ${rec.number}`, `<div class="licence-card">
  <div class="lc-head"><span class="mark" aria-hidden="true"></span><div><b>${esc(d.issuer?.name)}</b><br>Professional licence · <span lang="sq">Licencë profesionale</span></div></div>
  <div class="lc-body">
    <dl class="data">
      <div class="name"><dt>Holder</dt><dd>${esc(d.holder?.name)}</dd></div>
      <div class="full"><dt>Profession</dt><dd>${esc(d.holder?.profession)}</dd></div>
      <div><dt>Licence number</dt><dd>${esc(rec.number)}</dd></div>
      <div><dt>First issued</dt><dd>${day(d.validFrom)}</dd></div>
    </dl>
    <div class="lc-qr">${qr.svg}<p>Scan to check today's status</p></div>
  </div>
  <code>${esc(rec.tarId || 'Registration pending')}</code>
</div>
<p class="noprint center muted">The card has no expiry date on purpose. Its QR code always opens the live status.</p>
<p class="noprint center"><button id="print" type="button">Print</button> &nbsp; <a href="/issuer/licences/${esc(rec.number)}">Back</a></p>`, { kind: 'wide' });
}

const message = (title, text, back = '/') => page(title, `<section class="part">
  <h1>${esc(title)}</h1>
  <p>${esc(text)}</p>
  <p><a href="${esc(back)}">Back</a></p>
</section>`);

module.exports = { site, home, verify, dashboard, licence, print, message };
