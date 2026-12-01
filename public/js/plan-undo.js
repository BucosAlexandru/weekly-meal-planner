// PL-004 (owner decision D13, mockup approved 2026-11-30): multi-step undo
// for the week planner. Pure and DOM-free so it is testable in Node; app.js
// owns the slot reads/writes. A step is
//   { label: string, entries: [{ inputId, prevValue, prevRecipeId, prevRecipeRaw, prevRecipeEn }] }
// i.e. what every slot it touched looked like BEFORE the change. The stack
// lives in page memory only (nothing is stored) — the mockup: "Istoricul de
// pași trăiește doar cât e deschisă pagina".

export const UNDO_MAX_STEPS = 10;

export function createUndoStack(max = UNDO_MAX_STEPS) {
  const limit = Math.max(1, Math.floor(Number(max)) || UNDO_MAX_STEPS);
  let steps = [];
  return {
    // Returns true when the step was recorded. A step that touches no slot
    // (nothing to restore) is ignored so the counter never shows a no-op.
    push(step) {
      if (!step || !Array.isArray(step.entries) || !step.entries.length) return false;
      steps.push({ label: String(step.label || ''), entries: step.entries.map(e => ({ ...e })) });
      if (steps.length > limit) steps = steps.slice(steps.length - limit); // the oldest leaves
      return true;
    },
    pop() { return steps.length ? steps.pop() : null; },
    peek() { return steps.length ? steps[steps.length - 1] : null; },
    size() { return steps.length; },
    clear() { steps = []; },
  };
}

// Keep only the entries whose slot actually changed between the "before"
// snapshot and the current state (current: inputId → { value, recipeId }).
// Lets Generate push one step that restores exactly what it overwrote, and
// nothing at all when it changed nothing.
export function changedEntries(before, current) {
  if (!Array.isArray(before)) return [];
  return before.filter(e => {
    const now = current && current[e.inputId];
    if (!now) return false;
    return (now.value ?? '') !== (e.prevValue ?? '') || (now.recipeId || null) !== (e.prevRecipeId || null);
  });
}

// Ctrl+Z / ⌘Z must not hijack text editing (the picker search, the email
// field, any contenteditable). target: the keydown event target.
export function isTextEditingTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

// The undo shortcut: Ctrl+Z on Windows/Linux, ⌘Z on Mac; Shift (redo in most
// apps) and Alt are excluded — V2 has no redo (owner, mockup approval).
export function isUndoShortcut(e) {
  if (!e || e.shiftKey || e.altKey) return false;
  if (!(e.ctrlKey || e.metaKey)) return false;
  return String(e.key || '').toLowerCase() === 'z';
}
