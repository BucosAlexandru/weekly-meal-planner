// UI-004 → XMAS-001: kept only as a compatibility re-export. The owner's
// XMAS-001 decision moved the season to Europe/Bucharest dates (same moment for
// every visitor), so the flags now come from holiday-season.js.
//   winter  — snow: 1 December – 31 January
//   holiday — lights: 1 December – 6 January (gone on 7 January)
import { seasonFor } from './holiday-season.js';

export function seasonFlags(date = new Date()) {
  const { winter, holiday } = seasonFor(date);
  return { winter, holiday };
}
