document.getElementById('print')?.addEventListener('click', () => window.print());

// Registering takes a few seconds on the blockchain. Block further clicks, which would register the change twice.
document.addEventListener('submit', e => {
  if (e.target.method !== 'post') return;
  document.querySelectorAll('button').forEach(b => { b.disabled = true; });
  if (e.submitter) e.submitter.textContent = 'Registering…';
});
// The browser's Back button can bring the page back with its buttons still blocked.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
