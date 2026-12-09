// XMAS-001: renders the seasonal Christmas / New Year's Eve menu.
// Each dish shows the recipe's own catalog photo, exactly as its recipe page
// shows it (owner rule: no AI images; existing photos are never altered), and
// links to that real recipe page. Text is set with textContent only.
import { HOLIDAY_STRINGS } from './holiday-strings.js';
import { HOLIDAY_MENUS, recipeHref } from './holiday-menus.generated.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

// The recipe's own catalog photo (same URL and Wikimedia fallback as its page).
// Decorative here (alt=""): the dish name is the link text right next to it.
// If the photo cannot load, a neutral CSS placeholder stays (never a generated image).
function dishPhoto(d) {
  const box = el('span', 'holiday-dish-photo');
  const p = d.photo;
  if (!p || !p.src) { box.classList.add('holiday-dish-photo--none'); return box; }
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.width = 330;
  img.height = 248;
  let fallback = p.fallback || null;
  img.addEventListener('error', () => {
    if (fallback) { const f = fallback; fallback = null; img.src = f; return; }
    img.remove();
    box.classList.add('holiday-dish-photo--none');
  });
  img.src = p.src;
  box.append(img);
  return box;
}

export function holidayLang(raw) {
  const lc = String(raw || '').slice(0, 2).toLowerCase();
  return HOLIDAY_STRINGS[lc] ? lc : 'en';
}

// Builds the menu element. `tag` is 'section' (homepage) or 'article' (plan index card).
export function buildHolidayMenu(menuKey, rawLang, { tag = 'section', id = 'holiday-menu', variant = 'page' } = {}) {
  const menu = HOLIDAY_MENUS[menuKey];
  if (!menu) return null;
  const lang = holidayLang(rawLang);
  const S = HOLIDAY_STRINGS[lang];

  const root = el(tag, `holiday-menu holiday-menu--${menuKey} holiday-menu--${variant} no-print`);
  root.id = id;
  root.setAttribute('lang', lang);
  root.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
  root.setAttribute('aria-labelledby', `${id}-title`);
  root.dataset.holidayMenu = menuKey;

  const inner = el('div', 'holiday-menu-inner');
  const head = el('header', 'holiday-menu-head');
  head.append(el('p', 'holiday-menu-eyebrow', S.eyebrow[menuKey]));
  const h = el('h2', 'holiday-menu-title', S.title[menuKey]);
  h.id = `${id}-title`;
  head.append(h, el('p', 'holiday-menu-sub', S.sub[menuKey]));
  inner.append(head);

  // One flat, even grid of dish cards in serving order; each card names its course.
  const all = menu.courses.flatMap(({ course, dishes }) => dishes.map(d => ({ course, d })));
  const list = el('ol', 'holiday-menu-dishes holiday-menu-dishes--' + all.length);
  for (const { course, d } of all) {
    const item = el('li', 'holiday-dish');
    item.dataset.course = course;
    const a = el('a', 'holiday-dish-link');
    a.href = recipeHref(lang, d);
    a.dataset.recipeId = String(d.id);
    const text = el('span', 'holiday-dish-text');
    text.append(el('span', 'holiday-dish-course', S.course[course]), el('span', 'holiday-dish-name', d.name[lang] || d.name.en));
    a.append(dishPhoto(d), text);
    item.append(a);
    list.append(item);
  }
  inner.append(list);

  const drinks = el('aside', 'holiday-menu-drinks');
  drinks.append(el('h3', 'holiday-drinks-title', S.drinks));
  const dl = el('dl', 'holiday-drinks-list');
  for (const row of menu.drinks) {
    dl.append(el('dt', null, row === 'toast' ? S.toast : S.course[row]));
    dl.append(el('dd', null, S.pair[menuKey][row]));
  }
  const freeDt = el('dt', 'holiday-drinks-free', S.alcoholFree);
  dl.append(freeDt, el('dd', 'holiday-drinks-free', S.free[menuKey]));
  drinks.append(dl, el('p', 'holiday-drinks-note', S.responsible));
  inner.append(drinks);

  root.append(inner);
  return root;
}

// Homepage: one section right after the hero; re-rendered on language change.
// The homepage inserts its landing sections "after the hero" at different
// moments (some after async loads), so a childList observer on the hero's
// parent keeps the menu pinned directly under the hero.
let pinObserver = null;
export function mountHolidayHome(menuKey, rawLang, doc = document) {
  if (pinObserver) { pinObserver.disconnect(); pinObserver = null; }
  const old = doc.getElementById('holiday-menu');
  if (old) old.remove();
  if (!menuKey) return null;
  const hero = doc.querySelector('section.hero');
  if (!hero || !hero.parentNode) return null;
  const node = buildHolidayMenu(menuKey, rawLang, { variant: 'home' });
  hero.after(node);
  if (typeof MutationObserver === 'function') {
    pinObserver = new MutationObserver(() => {
      if (!node.isConnected) { pinObserver.disconnect(); pinObserver = null; return; }
      if (hero.nextElementSibling !== node) hero.after(node);
    });
    pinObserver.observe(hero.parentNode, { childList: true });
  }
  return node;
}

// Plan index: the Family Weekend card is replaced in place by the menu card.
const FAMILY_HREF = /\/(family-sunday|duminica-familie)\/$/;
export function replaceFamilyWeekendCard(menuKey, rawLang, doc = document) {
  if (!menuKey) return null;
  const link = [...doc.querySelectorAll('a.cuisine-card-link')].find(a => FAMILY_HREF.test(a.getAttribute('href') || ''));
  const card = link && link.closest('article');
  if (!card) return null;
  const node = buildHolidayMenu(menuKey, rawLang, { tag: 'article', variant: 'card' });
  card.replaceWith(node);
  return node;
}
