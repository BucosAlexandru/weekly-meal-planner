// PL-003 (owner decision D12, mockup approved 2026-11-30): click-swap
// between two week slots — step 1 picks the source (⇄), step 2 the target.
// Works the same on every device; drag-and-drop stays out (gated by SB-15).
// Pure and DOM-free so it is testable in Node; app.js reads the slots and
// writes through setSlotValue (full recalculation + identity, PL-006).
//
// A slot state is { inputId, value, recipeId, recipeRaw, recipeEn } — the
// input value plus its PL-006 identity dataset (recipeRaw/recipeEn describe
// a recipe that is not loaded yet).

const SLOT_RE = /^d([1-7])([lc])$/;

// Where a slot sits: { day: 0..6, kind: 'lunch' | 'dinner' }, or null.
export function slotPosition(inputId) {
  const m = SLOT_RE.exec(String(inputId || ''));
  return m ? { day: Number(m[1]) - 1, kind: m[2] === 'l' ? 'lunch' : 'dinner' } : null;
}

const carry = s => ({
  value: s.value || '',
  recipeId: s.value ? (s.recipeId ?? null) : null,
  recipeRaw: s.value ? (s.recipeRaw ?? null) : null,
  recipeEn: s.value ? (s.recipeEn ?? null) : null,
});

// The two writes a swap performs: the source takes the target's meal (or
// becomes empty — a move), the target takes the source's meal. Nothing to do
// when the source is empty, the target is the source, or a slot id is not a
// week slot.
export function swapWrites(source, target) {
  if (!source || !target || source.inputId === target.inputId) return [];
  if (!slotPosition(source.inputId) || !slotPosition(target.inputId)) return [];
  if (!String(source.value || '').trim()) return [];
  return [
    { inputId: source.inputId, ...carry(target) },
    { inputId: target.inputId, ...carry(source) },
  ];
}

// What a click means while a swap is pending: 'cancel' (same slot), 'swap'
// (another filled slot), 'move' (an empty slot) or null (not a slot).
export function swapAction(sourceId, targetId, targetValue) {
  if (!slotPosition(sourceId) || !slotPosition(targetId)) return null;
  if (sourceId === targetId) return 'cancel';
  return String(targetValue || '').trim() ? 'swap' : 'move';
}
