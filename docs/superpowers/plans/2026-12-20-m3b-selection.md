# tab.editor M3b — Measure Selection, Copy/Paste and Make Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user can select whole measures from the keyboard and work with the selection:
- copy, cut and paste them;
- delete them;
- turn them into a new section with `Ctrl+G`.

**Architecture:**
- The selection is a measure range in reading order (`Cursor.anchor` plus `Cursor.ref`), not stored in the score.
- Pure helpers in `src/editor/selection.ts` turn the selection and the internal clipboard into named edits.
- Two new edits (`insertMeasures`, `clearMeasure`) and one structural edit (`splitSection`) keep undo, redo and the future plugin API on the single command path.
- The renderer tints selected measures on both staves.

**Tech Stack:** TypeScript, Vitest (jsdom for UI), SVG strings. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-19-tab-editor-design.md`, goal 4 ("Measures can be selected, copied, pasted and deleted") and the editing keys (`Ctrl+G` makes a section from the selection; copy, paste and select-all use the usual shortcuts). M1–M3 are on `main`.

## Global Constraints

- Selection is measure-level: a contiguous range of reading-order refs from `anchor` to `ref`. With no `anchor`, there is no selection.
- The clipboard is internal to the app: a deep copy of `Measure[]`. The system clipboard is not used in M3b.
- Sections are linked. Pasting into, deleting from or splitting a section changes every placement of that section.
- Every section's first measure carries its meter (M3 rule). New sections and new first measures created here must keep that true.
- New ids come from the caller, never from inside `applyEdit`. Pasted measures get ids `${pasteId}.${i}` and beats `${measureId}.${j}`, so pasting the same clip twice never collides.
- SVG uses CSS classes only; the selection tint is `--accent-12`.

## Review Focus

1. **Paste into a linked section, twice:** both pastes show in every placement, and no id collides. *Test: Task 1.*
2. **A selection that holds the same measure twice** (a linked section placed twice inside the range): delete removes each measure once, with no "unknown measure" crash. *Test: Task 2.*
3. **Ctrl+G on a linked section placed twice:** both placements split the same way. Meters are unchanged everywhere. One undo restores the original. *Test: Task 1.*
4. **Deleting or cutting all of a section's measures** leaves one empty measure instead of being refused, and the cursor stays valid. *Test: Task 2.*
5. **Typing or plain arrows collapse the selection,** and `Esc` clears it. A selection never survives an edit that makes its refs invalid. *Test: Task 2.*

---

### Task 1: Edits for inserting, clearing and splitting

**Files:**
- Modify: `src/core/edits.ts`
- Test: `tests/core/selectionEdits.test.ts`

**Interfaces:**
- Produces, as new `Edit` members:
  ```ts
  | { type: 'insertMeasures'; sectionId: string; at: number; pasteId: string; measures: Measure[] }
    // copies of `measures` with ids `${pasteId}.${i}` (beats `${id}.${j}`), inserted at index `at` in the section.
    // A copy at index 0 of the section takes over the section meter, as M3's addMeasure does.
    // Copies keep their own timeSignature fields.
  | { type: 'clearMeasure'; measureId: string }
    // one quarter rest beat (id `${measureId}.0`). The timeSignature field is kept.
  | { type: 'splitSection'; sectionId: string; from: number; to: number; newSectionId: string; restSectionId: string; name: string }
    // measures [from..to] (indices inside the section, inclusive) move to a new section `newSectionId` named `name`.
    // Measures after `to` move to `restSectionId`, named `${old name} (2)`; it is created only when that part is non-empty.
    // Every placement P of the section becomes, in order: P (when measures before `from` remain), then
    // placements `${P.id}.g` (new section) and `${P.id}.r` (rest).
    // When from = 0, P itself is reused for the new section. Each part's first measure gets its meter (sectionMeterAt).
    // The whole section selected (from = 0 and to = last) → RangeError (nothing to split).
    // Any placement of the section with repeat > 1 → RangeError (the split would change what repeats).
  ```

- [ ] **Step 1: Write the failing tests**
```ts
test('insertMeasures copies with deterministic ids; pasting the same clip twice never collides', () => {})
test('insertMeasures into a linked section shows in both placements', () => {})
test('insertMeasures at index 0 keeps the section meter on the new first measure', () => {})
test('clearMeasure leaves one quarter rest and keeps the meter field', () => {})
test('splitSection in the middle: before/new/rest sections and placements, names, ids', () => {})
test('splitSection on a linked section splits every placement the same way; meters unchanged', () => {
  // compare effectiveTimeSig for every ref before/after
})
test('splitSection from 0 reuses the placement id for the new section', () => {})
test('splitSection refuses the whole section and repeated placements', () => {})
```
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): insert, clear and split edits for selections`.

### Task 2: Selection keys and selection-to-edit helpers

**Files:**
- Modify: `src/editor/cursor.ts`, `src/editor/keymap.ts`
- Create: `src/editor/selection.ts`
- Test: `tests/editor/selection.test.ts`, `tests/editor/keymap.test.ts`

**Interfaces:**
- `Cursor` gains `anchor?: number`, a reading-order ref.
- `selection.ts` produces:
  ```ts
  function selectedRange(c: Cursor): { from: number; to: number } | null   // from ≤ to; null without anchor
  function copySelection(score: Score, c: Cursor): Measure[]               // deep copies in reading order; [] without selection
  function deleteSelectionEdits(score: Score, c: Cursor): { edits: Edit[]; cursor: Cursor }
    // each distinct measure once. A section that would lose every measure keeps its first one, cleared (clearMeasure).
    // The cursor goes to the ref before the range (or 0), beat 0, with no anchor.
  function pasteEdits(score: Score, c: Cursor, clip: Measure[], pasteId: string): { edits: Edit[]; cursor: Cursor } | null
    // inserts after the cursor's measure, or replaces the selection when there is one (delete edits first,
    // then insert at the cursor position the deletion left). The cursor goes to the first pasted measure.
    // An empty clip → null.
  function makeSectionEdits(score: Score, c: Cursor, ids: { newSectionId: string; restSectionId: string }, name: string): { edits: Edit[]; cursor: Cursor } | null
    // null unless the selection lies inside one placement and is not the whole section.
    // The cursor goes to the first measure of the new section in the same song position.
  ```
- Keys in `handleKey`:
  - `Shift+←/→` and `Shift+Ctrl+←/→` extend the selection by measure (setting `anchor` from the current ref first).
  - `Ctrl+A` selects all measures. `Esc` clears the selection.
  - With a selection, `Delete`, `Backspace` and `Ctrl+Backspace` apply `deleteSelectionEdits`.
  - `Ctrl+G` applies `makeSectionEdits` with new ids, named `Section N` (the same naming rule as the sidebar's "New section", moved into `selection.ts` as `nextSectionName(score)`). It is unhandled when the result is null.
  - Every other key that moves or edits clears `anchor` (plain arrows, digits, technique keys and so on).
- `Ctrl+C`, `Ctrl+X` and `Ctrl+V` stay in the UI (Task 3), because the clipboard is app state.

- [ ] **Step 1: Write the failing tests**
```ts
// selection.test.ts
test('selectedRange orders anchor and ref', () => {})
test('copySelection deep-copies measures in reading order', () => {})
test('deleteSelectionEdits deletes each distinct measure once (linked section twice in range)', () => {})
test('deleteSelectionEdits on a whole section keeps one cleared measure', () => {})
test('pasteEdits inserts after the cursor; with a selection it replaces it', () => {})
test('makeSectionEdits: null across placements or for the whole section; splits otherwise and moves the cursor', () => {})
// keymap.test.ts
test('Shift+→ twice selects 3 measures; → collapses; Esc clears', () => {})
test('Ctrl+A selects everything', () => {})
test('Delete with a selection deletes the measures', () => {})
test('a digit with a selection collapses it and writes the fret', () => {})
test('Ctrl+G splits and the cursor lands in the new section', () => {})
```
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. The sidebar's naming code moves to `nextSectionName` and is reused there.
- [ ] **Step 4:** Run `npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(editor): measure selection, delete and make-section keys`.

### Task 3: Selection highlight, clipboard keys and status

**Files:**
- Modify: `src/render/tabSvg.ts`, `src/render/notationSvg.ts`, `src/ui/app.ts`, `src/ui/styles.css`
- Test: `tests/render/selection.test.ts`, `tests/ui/app.test.ts`

**Interfaces:**
- Rendering: every selected measure gets a `sel` rect (class `s-sel`) behind it on both staves. The range comes from `selectedRange(cursor)`.
- In `app.ts`, while the keydown target is not an input:
  - `Ctrl+C` stores `copySelection` in an app-level `clipboard`.
  - `Ctrl+X` copies, then applies `deleteSelectionEdits`.
  - `Ctrl+V` applies `pasteEdits` with `pasteId = newId()`.
  - All three are no-ops without a selection (copy and cut) or without a clip (paste).
- The status bar shows `N bars selected` after the position while a selection exists.
- After any store change, `render` drops `anchor` when it no longer points to a valid ref.

- [ ] **Step 1: Write the failing tests**
```ts
test('selected measures are tinted on both staves', () => { /* 2 selected → 4 s-sel rects */ })
test('Ctrl+C then Ctrl+V pastes the bars after the cursor; paste twice works', () => {})
test('Ctrl+X removes the bars and Ctrl+V puts them back elsewhere; one undo per action', () => {})
test('status shows "3 bars selected"', () => {})
test('undo that removes measures drops an invalid selection', () => {})
```
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run build`. Expected: all pass.
- [ ] **Step 5: Manual check.** In `npm run dev`, in both themes:
  - Write a 2-bar riff, select it with `Shift+→`, copy, move on and paste it twice.
  - `Ctrl+G` the pasted bars into a new section, then check the sidebar.
  - Cut a bar and undo.
  - Select across two sections and confirm `Ctrl+G` does nothing.
- [ ] **Step 6:** Commit: `feat(ui): selection highlight and clipboard keys`.
