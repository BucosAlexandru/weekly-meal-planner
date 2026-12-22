// Fixture for the i18n literal scanner (tests/i18n/fourteen-languages.test.mjs):
// the patterns public/js/portal.js had before the 14-language fix of
// 23614e3d4c. Never loaded by the site; only parsed by the scanner.
export async function openPortal(res) {
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Portal session failed');
  try {
    if (data?.url) window.location.href = data.url;
    else alert('Nu am putut deschide portalul.');
  } catch (e) {
    alert(e.message || 'Eroare la deschiderea portalului.');
  }
}
