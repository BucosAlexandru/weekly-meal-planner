// V3 – the account menu (owner, 2026-12-15): the header stays as clean as the
// site's own (logo, Menus, Recipes, language) and everything about the account
// opens from ONE profile button: the dashboard, my plan, the list, the history,
// the household, my profile, my data, sign out. On a phone the header keeps
// only the logo, the language and the button; Menus and Recipes move into the
// panel too.
//
// Pure HTML (tested in Node) + one small wiring function. The pages re-render
// their whole root often (the household page every few seconds), so whether
// the panel is open lives here, not in the DOM.
import { acctT } from './account-strings.js';
import { dashT } from './dashboard-strings.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The site's own two content links, exactly as in the generated headers. */
export const SITE_LINKS = {
  ro: ['/ro/meniu-saptamanal/', 'Meniuri', '/ro/retete/', 'Rețete'],
  en: ['/en/weekly-meal-plan/', 'Meal Plans', '/en/recipes/', 'Recipes'],
  es: ['/es/plan-semanal/', 'Menús', '/es/recetas/', 'Recetas'],
  fr: ['/fr/plan-semaine/', 'Menus', '/fr/recettes/', 'Recettes'],
  de: ['/de/wochenplan/', 'Wochenpläne', '/de/rezepte/', 'Rezepte'],
  pt: ['/pt/plano-semanal/', 'Menus', '/pt/receitas/', 'Receitas'],
  ru: ['/ru/nedelnoe-menyu/', 'Меню', '/ru/retsepty/', 'Рецепты'],
  ar: ['/ar/khitat-usbuiya/', 'قوائم', '/ar/wasafat/', 'وصفات'],
  zh: ['/zh/zhoujicaidan/', '菜单', '/zh/shipu/', '食谱'],
  ja: ['/ja/weekly-menu/', 'メニュー', '/ja/reshipi/', 'レシピ'],
  hi: ['/hi/weekly-plan/', 'मेनू', '/hi/recipes/', 'रेसिपी'],
  tr: ['/tr/haftalik-menu/', 'Menüler', '/tr/tarifler/', 'Tarifler'],
  it: ['/it/piano-settimanale/', 'Menu', '/it/ricette/', 'Ricette'],
  ko: ['/ko/jugan-menu/', '메뉴', '/ko/recipes/', '레시피'],
};

/** Accessible name of the profile button ("{name}" = who is signed in). */
export const MENU_LABEL = {
  ro: 'Meniul contului: {name}', en: 'Account menu: {name}', es: 'Menú de la cuenta: {name}', fr: 'Menu du compte : {name}',
  de: 'Kontomenü: {name}', pt: 'Menu da conta: {name}', ru: 'Меню аккаунта: {name}', ar: 'قائمة الحساب: {name}',
  zh: '账户菜单：{name}', ja: 'アカウントメニュー：{name}', hi: 'खाता मेनू: {name}', tr: 'Hesap menüsü: {name}',
  it: 'Menu dell\'account: {name}', ko: '계정 메뉴: {name}',
};

/**
 * The Pro dashboards' entries (plan V3 phase F), kept here so the pages that
 * only need a link do not load the dashboards' own text file:
 * work = the professional's dashboard, mine = a client's "my specialist" page,
 * here = the one line that sends a Pro from the user dashboard to theirs.
 */
export const PRO_MENU = {
  ro: { work: 'Tabloul de lucru', mine: 'Specialistul meu', here: 'Clienții tăi și planurile lor sunt în tabloul de lucru.' },
  en: { work: 'Work dashboard', mine: 'My specialist', here: 'Your clients and their plans are in your work dashboard.' },
  es: { work: 'Panel de trabajo', mine: 'Mi especialista', here: 'Tus clientes y sus planes están en tu panel de trabajo.' },
  fr: { work: 'Tableau de travail', mine: 'Mon spécialiste', here: 'Vos clients et leurs plans sont dans votre tableau de travail.' },
  de: { work: 'Arbeits-Dashboard', mine: 'Meine Fachperson', here: 'Deine Klienten und ihre Pläne findest du im Arbeits-Dashboard.' },
  pt: { work: 'Painel de trabalho', mine: 'O meu especialista', here: 'Os teus clientes e os planos deles estão no painel de trabalho.' },
  ru: { work: 'Рабочая панель', mine: 'Мой специалист', here: 'Ваши клиенты и их планы — в рабочей панели.' },
  ar: { work: 'لوحة العمل', mine: 'أخصائيّي', here: 'عملاؤك وخططهم موجودون في لوحة العمل.' },
  zh: { work: '工作面板', mine: '我的专业人士', here: '你的客户及其计划都在工作面板中。' },
  ja: { work: '業務ダッシュボード', mine: '担当の専門家', here: 'クライアントとそのプランは業務ダッシュボードにあります。' },
  hi: { work: 'कार्य डैशबोर्ड', mine: 'मेरा विशेषज्ञ', here: 'आपके क्लाइंट और उनकी योजनाएँ कार्य डैशबोर्ड में हैं।' },
  tr: { work: 'Çalışma paneli', mine: 'Uzmanım', here: 'Danışanlarınız ve planları çalışma panelinde.' },
  it: { work: 'Pannello di lavoro', mine: 'Il mio specialista', here: 'I tuoi clienti e i loro piani sono nel pannello di lavoro.' },
  ko: { work: '업무 대시보드', mine: '나의 전문가', here: '고객과 그 플랜은 업무 대시보드에 있습니다.' },
};
export const proMenuT = (L, k) => (PRO_MENU[L] || PRO_MENU.en)[k];
export const proDashHref = L => `/cont/pro/?lang=${L}`;
export const specialistHref = L => `/cont/specialist/?lang=${L}`;

export function initials(name) {
  const parts = String(name || '').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return '★';
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : [...parts[0]].slice(0, 2).join('')).toUpperCase();
}

/**
 * The links of the panel, in order. `current` marks the page you are on:
 * 'dashboard' | 'household' | 'specialist' | null.
 */
export function menuItems({ L, account, current = null }) {
  const hh = !!account?.features?.household;
  const isPro = account?.profile?.kind === 'pro';
  const proOn = !!account?.features?.pro;
  const mine = [
    isPro && proOn ? ['dashboard', proDashHref(L), '🏠', proMenuT(L, 'work')] : ['dashboard', `/cont/?lang=${L}`, '🏠', dashT(L, 'pageTitle')],
    ['plan', `/${L}/#planner-heading`, '📅', dashT(L, 'navPlan')],
    ['list', `/${L}/#shopping-heading`, '🛒', dashT(L, 'navList')],
    ['history', `/cont/?lang=${L}#dash-history`, '🕘', dashT(L, 'navHistory')],
  ];
  if (hh) mine.push(['household', `/cont/gospodarie/?lang=${L}`, '👨‍👩‍👧‍👦', dashT(L, 'navHousehold')]);
  // a client of a dietitian or trainer (plan V3 phase F): their published plans and their consents
  if (proOn && !isPro) mine.push(['specialist', specialistHref(L), '🩺', proMenuT(L, 'mine')]);
  const site = SITE_LINKS[L] || SITE_LINKS.en;
  const acct = [];
  if (!isPro) acct.push(['profile', `/${L}/?acct=edit#access-card`, '✏️', acctT(L, 'openProfile')]);
  acct.push(['data', `/${L}/?acct=data#access-card`, '🗂️', acctT(L, 'myData')]);
  return {
    mine: mine.map(([id, href, ic, label]) => ({ id, href, ic, label, current: id === current })),
    site: [{ id: 'menus', href: site[0], ic: '📅', label: site[1] }, { id: 'recipes', href: site[2], ic: '🍽️', label: site[3] }],
    acct: acct.map(([id, href, ic, label]) => ({ id, href, ic, label })),
    out: { id: 'signout', href: `/${L}/?acct=signout#access-card`, ic: '🚪', label: acctT(L, 'signOut') },
  };
}

const li = it => `<li><a data-pm-item="${esc(it.id)}" href="${esc(it.href)}"${it.current ? ' aria-current="page"' : ''}><span class="pm-ic" aria-hidden="true">${it.ic}</span><span dir="auto">${esc(it.label)}</span></a></li>`;

/**
 * The header's right side: the profile button and its panel.
 * `status` is the one-line account state (e.g. "Premium activ, fără dată de expirare.").
 * `badge` is the short line under the name on the button (e.g. "⭐ Premium").
 */
export function profileMenuHtml({ L, account, current = null, name = '', status = '', badge = '', open = false }) {
  if (!account) return '';
  const who = name || account.email || '';
  const items = menuItems({ L, account, current });
  const av = esc(initials(who));
  return `<div class="pm" data-pm${open ? ' data-open' : ''}>`
    + `<button type="button" class="pm-btn" data-pm-toggle aria-haspopup="true" aria-expanded="${open}" aria-controls="pm-panel" aria-label="${esc((MENU_LABEL[L] || MENU_LABEL.en).replace('{name}', who))}">`
    + `<span class="pm-av" aria-hidden="true">${av}</span><span class="pm-bt" aria-hidden="true"><b dir="auto">${esc(who)}</b>${badge ? `<span>${esc(badge)}</span>` : ''}</span><span class="pm-caret" aria-hidden="true">▾</span></button>`
    + `<div class="pm-panel" id="pm-panel"${open ? '' : ' hidden'}>`
    + `<div class="pm-who"><span class="pm-av lg" aria-hidden="true">${av}</span><div><b dir="auto">${esc(who)}</b>${name && account.email ? `<span class="pm-mail">${esc(account.email)}</span>` : ''}${status ? `<span class="pm-st">${esc(status)}</span>` : ''}</div></div>`
    + `<ul class="pm-list">${items.mine.map(li).join('')}</ul>`
    + `<ul class="pm-list pm-site">${items.site.map(li).join('')}</ul>`
    + `<ul class="pm-list">${items.acct.map(li).join('')}</ul>`
    + `<ul class="pm-list pm-out">${li(items.out)}</ul>`
    + `</div></div>`;
}

/** The site's two links for the header itself (hidden on a phone, where they are in the panel). */
export function siteLinksHtml(L) {
  const s = SITE_LINKS[L] || SITE_LINKS.en;
  return `<nav class="pm-sitenav" aria-label="Meal-Planner"><a href="${esc(s[0])}"><span aria-hidden="true">📅</span> ${esc(s[1])}</a><a href="${esc(s[2])}"><span aria-hidden="true">🍽️</span> ${esc(s[3])}</a></nav>`;
}

/** Where focus was in the menu, so a page re-render can put it back (or null). */
export function pmFocusKey(el) {
  if (!el?.closest?.('[data-pm]')) return null;
  if (el.hasAttribute('data-pm-toggle')) return '[data-pm-toggle]';
  const id = el.getAttribute('data-pm-item');
  return id ? `[data-pm-item="${id}"]` : null;
}

// ── open / close ────────────────────────────────────────────────────────────
let isOpen = false;
export const menuOpen = () => isOpen;

function apply(doc, open, focusBtn) {
  isOpen = open;
  const box = doc.querySelector('[data-pm]');
  if (!box) return;
  const btn = box.querySelector('[data-pm-toggle]');
  const panel = box.querySelector('.pm-panel');
  box.toggleAttribute('data-open', open);
  btn?.setAttribute('aria-expanded', String(open));
  if (panel) panel.hidden = !open;
  if (open) panel?.querySelector('a')?.focus();
  else if (focusBtn) btn?.focus();
}

/** Wire the menu once per page (event delegation: survives every re-render). */
export function wireProfileMenu({ doc = document } = {}) {
  if (doc.__pmWired) return;
  doc.__pmWired = true;
  ensureCss(doc);
  doc.addEventListener('click', e => {
    const t = e.target;
    if (t.closest?.('[data-pm-toggle]')) { e.preventDefault(); apply(doc, !isOpen, false); return; }
    if (isOpen && !t.closest?.('.pm-panel')) apply(doc, false, false);
    else if (isOpen && t.closest?.('.pm-panel a')) isOpen = false;   // following a link (same-page anchors too)
  });
  doc.addEventListener('keydown', e => {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); apply(doc, false, true); return; }
    if (e.key === 'Tab') {
      // leaving the panel with Tab closes it
      setTimeout(() => { if (isOpen && !doc.activeElement?.closest?.('[data-pm]')) apply(doc, false, false); }, 0);
    }
  });
}

export function ensureCss(doc = document) {
  if (doc.querySelector('link[data-pm-css]')) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet'; link.href = '/css/profile-menu.css'; link.setAttribute('data-pm-css', '');
  doc.head.appendChild(link);
}
