// public/js/checkout.js
// PAY-001 (plan OP-14): no price id is written here. The server says which
// price this environment sells (/api/checkout-config: the live price in
// production, the Stripe test price on Preview), from the same allowlist that
// /api/create-checkout-session enforces.
async function fetchCheckoutPriceId() {
  try {
    const r = await fetch('/api/checkout-config', { cache: 'no-store' });
    if (!r.ok) return null;
    const data = await r.json();
    return (data && typeof data.priceId === 'string' && data.priceId) ? data.priceId : null;
  } catch (_) {
    return null;
  }
}

// ── Locale plumbing (P1, real-payment validation findings F3/F4) ──────────
// The old successUrl ('/?success=true') hit the root redirect, which DROPPED
// the query string: paying users landed on /en/ with no confirmation at all
// (observed live). We now return the buyer to THEIR language's homepage with
// success + session_id intact, cancel back to the exact page they left, and
// tell Stripe which locale to render Checkout in (it showed RO chrome to EN
// visitors before).
const MP_LANGS = ['ro','en','es','fr','de','pt','ru','ar','zh','ja','hi','tr','it','ko'];
// Stripe Checkout locales — everything we support except 'hi' (not offered
// by Stripe; those buyers get 'auto' = Stripe's own detection).
const STRIPE_LOCALES = { ro:'ro', en:'en', es:'es', fr:'fr', de:'de', pt:'pt',
                         ru:'ru', ar:'ar', zh:'zh', ja:'ja', tr:'tr', it:'it', ko:'ko' };
function mpUiLang() {
  const seg = (window.location.pathname.split('/')[1] || '').toLowerCase();
  if (MP_LANGS.includes(seg)) return seg;
  try {
    const saved = localStorage.getItem('lastLang');
    if (MP_LANGS.includes(saved)) return saved;
  } catch (_) {}
  return 'ro'; // the bare root serves the RO app
}

// PAY-002: the buyer sees the failure in their page language (all 14). The
// server's own error text is developer English ("Unknown priceId") and is not
// shown; it stays in the network response for debugging.
const CHECKOUT_ERROR = {
  ro: 'Nu am putut porni plata. Încearcă din nou.',
  en: 'We couldn\'t start the payment. Please try again.',
  es: 'No pudimos iniciar el pago. Inténtalo de nuevo.',
  fr: 'Impossible de démarrer le paiement. Veuillez réessayer.',
  de: 'Die Zahlung konnte nicht gestartet werden. Bitte versuche es erneut.',
  pt: 'Não foi possível iniciar o pagamento. Tente novamente.',
  ru: 'Не удалось начать оплату. Попробуйте ещё раз.',
  ar: 'تعذّر بدء عملية الدفع. يُرجى المحاولة مرة أخرى.',
  zh: '无法开始付款，请重试。',
  ja: '支払いを開始できませんでした。もう一度お試しください。',
  hi: 'भुगतान शुरू नहीं हो सका। कृपया फिर से कोशिश करें।',
  tr: 'Ödeme başlatılamadı. Lütfen tekrar deneyin.',
  it: 'Impossibile avviare il pagamento. Riprova.',
  ko: '결제를 시작할 수 없습니다. 다시 시도해 주세요.',
};
function checkoutErrorText() {
  return CHECKOUT_ERROR[mpUiLang()] || CHECKOUT_ERROR.en;
}

async function startSubscriptionCheckout({ email, priceId, customerId, anonId }) {
  const lang = mpUiLang();
  const r = await fetch('/api/create-checkout-session', {
    method: 'POST',
    headers: { 'Content-Type':'application/json' },
    body: JSON.stringify({
      email, priceId, customerId, anonId,
      locale: STRIPE_LOCALES[lang] || 'auto',
      // {CHECKOUT_SESSION_ID} is substituted BY STRIPE at redirect time; the
      // success handler in app.js uses it to auto-restore premium without
      // asking the buyer to re-type their email.
      successUrl: `${window.location.origin}/${lang}/?success=true&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: window.location.origin + window.location.pathname,
    }),
  });
  let data = null;
  try { data = await r.json(); } catch (_) { data = null; }
  if (data?.url) { window.location.href = data.url; return true; } // redirecting
  alert(checkoutErrorText());
  return false;
}

document.addEventListener('DOMContentLoaded', () => {
  const payBtn = document.getElementById('pay-btn');

  if (payBtn) {
    payBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      // Guard: an impatient double-click must not fire two checkout_started
      // events or create two Stripe sessions. Once a redirect to Stripe starts
      // the button stays locked (page is unloading); it is only released if
      // session creation failed, so the user can retry.
      if (payBtn._checkoutInFlight) return;
      payBtn._checkoutInFlight = true;
      let redirecting = false;
      try {
        const email = document.querySelector('#emailInput')?.value?.trim() || null;
        const customerId = window.currentStripeCustomerId || null;
        // Hint for premium auto-restore after Stripe success: lets app.js
        // silently re-verify the user instead of forcing manual activation.
        if (email) { try { localStorage.setItem('mp:lastEmail', email); } catch (_) {} }
        // Anonymous funnel id (random UUID, no PII) → carried into the Stripe
        // session so the webhook can join subscription_active to this funnel.
        const anonId = (typeof window.mpAnonId === 'function') ? window.mpAnonId() : null;
        // source reuses analytics.js' corrected page-type detection so
        // /ro/premium/ and every localized pricing slug reports 'pricing'.
        let source = 'planner';
        try {
          if (typeof window.mpPageType === 'function') {
            source = window.mpPageType() === 'pricing' ? 'pricing' : 'planner';
          } else if (/\/(pricing|premium|precios|precos|tarifs|preise|tseny|asaar|jiage|fiyatlar|prezzi)(?:\/|$)/i.test(location.pathname)) {
            source = 'pricing';
          }
        } catch (_) {}
        const priceId = await fetchCheckoutPriceId();
        if (!priceId) {
          // No guessed price: tell the buyer and release the button (finally).
          alert(checkoutErrorText());
          return;
        }
        // Plan-type / budget context comes from the planner globals (app.js
        // sets them); on a standalone pricing page they fall back to defaults.
        if (window.mpTrack) window.mpTrack('checkout_started', {
          priceId: priceId,
          filter: window._activeFilter || 'all',
          isBudget: !!window.isBudgetMenu,
          source: source,
        });
        redirecting = await startSubscriptionCheckout({ email, priceId, customerId, anonId });
      } finally {
        if (!redirecting) payBtn._checkoutInFlight = false;
      }
    });
  }
});
