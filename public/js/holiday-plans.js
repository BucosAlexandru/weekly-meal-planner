// XMAS-001 entry for the 14 weekly-plan index pages: from 1 Dec to 6 Jan
// (Europe/Bucharest) the Family Weekend card is replaced by the Christmas or
// New Year's Eve menu; from 7 Jan nothing changes and Family Weekend is back.
import { seasonFor, seasonNow } from './holiday-season.js';
import { replaceFamilyWeekendCard } from './holiday-menu.js';

function run() {
  const { menu } = seasonFor(seasonNow());
  if (menu) replaceFamilyWeekendCard(menu, document.documentElement.lang);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
else run();
