// public/js/portal.js (client) — SECURITY HOTFIX.
// The "Manage subscription" button sends no personal data. The server answers
// with Stripe's hosted customer-portal login link, where Stripe confirms the
// customer's email with a one-time code before showing any billing data.
const PORTAL_ERROR = {
  ro: 'Gestionarea abonamentului este temporar indisponibilă. Încearcă din nou mai târziu.',
  en: 'Subscription management is temporarily unavailable. Please try again later.',
  es: 'La gestión de la suscripción no está disponible temporalmente. Inténtalo de nuevo más tarde.',
  fr: 'La gestion de l’abonnement est temporairement indisponible. Réessayez plus tard.',
  de: 'Die Abonnementverwaltung ist vorübergehend nicht verfügbar. Bitte versuche es später erneut.',
  pt: 'A gestão da subscrição está temporariamente indisponível. Tenta novamente mais tarde.',
  ru: 'Управление подпиской временно недоступно. Попробуйте позже.',
  ar: 'إدارة الاشتراك غير متاحة مؤقتًا. يُرجى المحاولة لاحقًا.',
  zh: '订阅管理暂时不可用，请稍后再试。',
  ja: 'サブスクリプション管理は一時的に利用できません。しばらくしてから再度お試しください。',
  hi: 'सदस्यता प्रबंधन अस्थायी रूप से उपलब्ध नहीं है। कृपया बाद में फिर से प्रयास करें।',
  tr: 'Abonelik yönetimi geçici olarak kullanılamıyor. Lütfen daha sonra tekrar dene.',
  it: 'La gestione dell’abbonamento non è al momento disponibile. Riprova più tardi.',
  ko: '구독 관리를 일시적으로 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.',
};

function portalError() {
  const lc = (document.documentElement.lang || 'ro').slice(0, 2).toLowerCase();
  return PORTAL_ERROR[lc] || PORTAL_ERROR.en;
}

async function openPortal() {
  try {
    const res = await fetch('/api/create-portal-session', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.url) { window.location.href = data.url; return; }
    alert(portalError());
  } catch (e) {
    console.error('Portal error:', e && e.message);
    alert(portalError());
  }
}

document.addEventListener('click', (e) => {
  if (e.target && e.target.id === 'manage-subscription') openPortal();
});
