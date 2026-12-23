import { SLOT, tabTop, TAB, type TabLayout } from '../render/tabLayout'

/** How far above the top string a click still means the tab and not the notation. */
const ABOVE_TAB = TAB.stringGap

/**
 * The beat under a point of the score, and the string when the point is in the tab
 * (null in the notation or the technique band). Null outside the bars.
 */
export function hitTest(layout: TabLayout, strings: number, x: number, y: number): { ref: number; beat: number; string: number | null } | null {
  const sys = layout.systems.find((s, i) => y >= s.y && y < (layout.systems[i + 1]?.y ?? layout.height))
  const m = sys?.measures.find(b => x >= b.x && x <= b.x + b.width)
  if (!sys || !m) return null
  const beats = sys.beats.filter(b => b.ref === m.ref)
  if (!beats.length) return null
  // distance to a beat's own box, so a wide beat owns all of its width
  const gap = (b: (typeof beats)[number]) => Math.abs(x - b.x) - b.width / 2
  const hit = beats.reduce((a, b) => (gap(b) < gap(a) ? b : a))
  const row = y - tabTop(sys)
  const string = row < -ABOVE_TAB ? null : Math.max(0, Math.min(strings - 1, Math.round(row / TAB.stringGap)))
  return { ref: hit.ref, beat: hit.beat, string }
}

/** The + under a point of the score (see MeasureBox.slot), and the string at that height. */
export function slotAt(layout: TabLayout, strings: number, x: number, y: number): { ref: number; string: number; bar: boolean } | null {
  for (const sys of layout.systems) {
    const row = y - tabTop(sys)
    if (row < -ABOVE_TAB || row > strings * TAB.stringGap) continue
    const m = sys.measures.find(b => b.slot && Math.abs(x - b.slot.x) <= SLOT / 2 + (b.slot.bar ? 2 : 0))
    if (m) return { ref: m.ref, bar: m.slot!.bar, string: Math.max(0, Math.min(strings - 1, Math.round(row / TAB.stringGap))) }
  }
  return null
}
