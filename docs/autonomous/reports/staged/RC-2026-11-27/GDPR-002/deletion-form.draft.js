// DRAFT (GDPR-002) — client logic for the two-step deletion form. NOT wired to
// any page: the page itself (design, 14-language copy, placement in the footer)
// goes through the heavy lane (SB-13) after the legal texts are validated.
// Expected markup: #del-email, #del-code, #del-request, #del-confirm, #del-status.
export function mountDeletionForm(root = document, t = k => k) {
  const $ = id => root.getElementById(id);
  const status = msg => { $('del-status').textContent = msg; };
  const post = body => fetch('/api/delete-my-data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  $('del-request').addEventListener('click', async () => {
    const email = $('del-email').value.trim();
    const r = await post({ step: 'request', email });
    if (r.status === 200) { status(t('del.code_sent')); $('del-code').disabled = false; $('del-confirm').disabled = false; }
    else if (r.status === 429) status(t('del.too_many'));
    else if (r.status === 503) status(t('del.unavailable'));
    else status(t('del.invalid_email'));
  });

  $('del-confirm').addEventListener('click', async () => {
    const r = await post({ step: 'confirm', email: $('del-email').value.trim(), code: $('del-code').value.trim() });
    if (r.status === 200) {
      // also forget this device: the email hint and the analytics id
      try { localStorage.removeItem('mp:lastEmail'); localStorage.removeItem('mp:anon'); } catch (_) {}
      status(t('del.done'));
    } else if (r.status === 409) status(t('del.cancel_first'));
    else if (r.status === 429) status(t('del.too_many'));
    else status(t('del.invalid_code'));
  });
}
