// @vitest-environment jsdom
import type { Beat, Note, Score } from '../../src/plugins/api'
import { toTextTab } from '../../src/plugins/textTab/textTab'
import { textTabPlugin } from '../../src/plugins/textTab'
import { createPluginHost } from '../../src/plugins/host'
import { createStore } from '../../src/core/store'
import { applyEdit } from '../../src/core/edits'
import { createScore } from '../../src/core/model'
import { readTextTab } from '../../src/import/textTab'

let n = 0
const beat = (notes: Note[], extra: Partial<Beat> = {}): Beat =>
  ({ id: `b${n++}`, rest: notes.length === 0, duration: { value: 4, dots: 0 }, notes, ...extra })
const rest = () => beat([])
function song(bars: Beat[][], opts: Partial<Score> = {}): Score {
  const measures = bars.map((beats, i) => ({ id: `M${i}`, voices: [{ beats }] }))
  return {
    formatVersion: 1, meta: { title: '', artist: '' }, tuning: [64, 59, 55, 50, 45, 40], capo: 0, keySignature: 0,
    sections: [{ id: 'S', name: 'Riff 1', measureIds: measures.map(m => m.id) }],
    measures, songOrder: [{ id: 'P', sectionId: 'S', repeat: 1 }], ...opts,
  }
}
const tabLines = (text: string) => text.split('\n').filter(l => /^[A-Ga-g]#? ?\|/.test(l))

test('a two-bar riff in standard tuning matches the expected text exactly', () => {
  const s = song([
    [beat([{ string: 5, fret: 0 }]), beat([{ string: 5, fret: 3 }]), beat([{ string: 5, fret: 5 }]), rest()],
    [beat([{ string: 4, fret: 2 }]), beat([{ string: 4, fret: 5 }])],
  ])
  expect(toTextTab(s)).toBe([
    'Tuning: E A D G B E',
    '',
    '[Riff 1]',
    'e|---------|-----|',
    'B|---------|-----|',
    'G|---------|-----|',
    'D|---------|-----|',
    'A|---------|-2-5-|',
    'E|-0-3-5---|-----|',
    '',
  ].join('\n'))
})

test('two-digit frets and techniques keep the strings aligned', () => {
  const s = song([[
    beat([{ string: 0, fret: 12, hammerPull: true }, { string: 1, fret: 3 }]),
    beat([{ string: 0, fret: 7, bend: { semitones: 2 } }, { string: 2, fret: 5, tieFromPrev: true }]),
    beat([{ string: 3, fret: 0, dead: true }, { string: 4, fret: 9, vibrato: true, slide: 'to-next' }]),
  ]])
  const lines = tabLines(toTextTab(s))
  expect(lines).toHaveLength(6)
  expect(new Set(lines.map(l => l.length)).size).toBe(1)
  expect(lines[0]).toBe('e|-12h-7b9-----|')
  expect(lines[1]).toBe('B|-3-----------|')
  expect(lines[2]).toBe('G|-----(5)-----|')
  expect(lines[3]).toBe('D|---------x---|')
  expect(lines[4]).toBe('A|---------9/~-|')
})

test('linked sections print at each placement and repeats show x3', () => {
  const s = song([[beat([{ string: 5, fret: 0 }])]])
  s.songOrder.push({ id: 'P2', sectionId: 'S', repeat: 3 })
  const text = toTextTab(s)
  expect(text.match(/^\[Riff 1\]$/gm)).toHaveLength(1)
  expect(text.match(/^\[Riff 1\] x3$/gm)).toHaveLength(1)
  expect(tabLines(text)).toHaveLength(12)
})

test('palm mute line sits above the muted beats', () => {
  const s = song([[beat([{ string: 5, fret: 0 }], { palmMute: true }), beat([{ string: 5, fret: 0 }], { palmMute: true }), beat([{ string: 5, fret: 3 }])]])
  const lines = toTextTab(s).split('\n')
  const e = lines.indexOf('e|-------|')
  expect(lines[e - 1]).toBe('  PM--')
})

test('7-string tuning prints seven lines; capo and title in the header', () => {
  const s = song([[beat([{ string: 6, fret: 0 }])]], {
    tuning: [64, 59, 55, 50, 45, 40, 35], capo: 2, meta: { title: 'Song', artist: 'Band' },
  })
  const text = toTextTab(s)
  expect(text.startsWith('Song — Band\nTuning: B E A D G B E\nCapo: 2\n\n')).toBe(true)
  const lines = tabLines(text)
  expect(lines.map(l => l[0])).toEqual(['e', 'B', 'G', 'D', 'A', 'E', 'B'])
  expect(lines[6]).toBe('B|-0-|')
})

test('sharp string names are padded so the bars line up', () => {
  const s = song([[beat([{ string: 2, fret: 1 }])]], { tuning: [60, 55, 51, 46, 41, 36] })
  const lines = tabLines(toTextTab(s))
  expect(lines.map(l => l.slice(0, 3))).toEqual(['c |', 'G |', 'D#|', 'A#|', 'F |', 'C |'])
  expect(new Set(lines.map(l => l.length)).size).toBe(1)
})

test('long songs wrap at a barline within the width', () => {
  const s = song(Array.from({ length: 20 }, (_, i) => [beat([{ string: 5, fret: i }])]))
  const text = toTextTab(s, { width: 40 })
  const lines = tabLines(text)
  expect(lines.length).toBeGreaterThan(6)
  expect(lines.length % 6).toBe(0)
  for (const l of lines) { expect(l.length).toBeLessThanOrEqual(40); expect(l.endsWith('|')).toBe(true) }
  expect(text).toContain('-19-|')
})

test('the plugin registers the exporter, command and panel', async () => {
  const store = createStore(song([[beat([{ string: 5, fret: 3 }])]]))
  const notes: string[] = []
  const reports: unknown[] = []
  const host = createPluginHost({ store, getSelection: () => null, report: (_, e) => reports.push(e), notify: m => notes.push(m) })
  await host.activate([textTabPlugin])
  expect(reports).toEqual([])
  expect(host.exporters().map(x => [x.id, x.extension, x.mime])).toEqual([['text-tab.txt', '.txt', 'text/plain']])
  expect(await (await host.runExporter('text-tab.txt'))!.text()).toBe(toTextTab(store.get()))
  // copy
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  await host.runCommand('text-tab.copy')
  expect(writeText).toHaveBeenCalledWith(toTextTab(store.get()))
  expect(notes).toEqual(['Copied as text tab'])
  // live panel
  const el = document.createElement('div')
  const cleanup = host.panels().find(p => p.id === 'text-tab.preview')!.mount(el)
  expect(el.querySelector('pre')!.textContent).toContain('E|-3-|')
  store.apply([{ type: 'setNote', measureId: 'M0', beat: 0, string: 5, fret: 7 }])
  host.emit('scoreChanged')
  expect(el.querySelector('pre')!.textContent).toContain('E|-7-|')
  expect(typeof cleanup).toBe('function')
})

const firstLine = (notes: Parameters<typeof beat>[0]) => tabLines(toTextTab(song([[beat(notes)]])))
const cell = (n: Parameters<typeof beat>[0][number]) => {
  const line = firstLine([n])[n.string]!
  return line.slice(2, -2).replace(/^-|-+$/g, '')
}

test('bends export with target frets: 7b9, 7b8, 7b(¼), 7b10, 7b11, 7b9r7, 7pb9', () => {
  const b = (bend: { semitones: number; release?: boolean; pre?: boolean }) => cell({ string: 0, fret: 7, bend })
  expect(b({ semitones: 2 })).toBe('7b9')
  expect(b({ semitones: 1 })).toBe('7b8')
  expect(b({ semitones: 0.5 })).toBe('7b(¼)')
  expect(b({ semitones: 3 })).toBe('7b10')
  expect(b({ semitones: 4 })).toBe('7b11')
  expect(b({ semitones: 2, release: true })).toBe('7b9r7')
  expect(b({ semitones: 2, pre: true })).toBe('7pb9')
  expect(b({ semitones: 2, pre: true, release: true })).toBe('7pb9r7')
})

test('ghost (5), harmonic <12>, slide in /5, slide out 5\\, slide in then on /5/', () => {
  expect(cell({ string: 0, fret: 5, ghost: true })).toBe('(5)')
  expect(cell({ string: 0, fret: 12, harmonic: true })).toBe('<12>')
  expect(cell({ string: 0, fret: 5, slideIn: true })).toBe('/5')
  expect(cell({ string: 0, fret: 5, slide: 'out' })).toBe('5\\')
  expect(cell({ string: 0, fret: 5, slideIn: true, slide: 'to-next' })).toBe('/5/')
})

test('the rows of a long section are set apart by an empty line', () => {
  let s = createScore()
  for (let i = 0; i < 9; i++) s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: 1, measureId: `m${i}` })
  const body = toTextTab(s, { width: 24 }).split('[')[1]!.split('\n').slice(1), rows = body.join('\n').trimEnd().split('\n\n')
  expect(rows.length).toBeGreaterThan(1)
  for (const r of rows) expect(tabLines(r)).toHaveLength(6)
})

test('grace notes, taps, trills, pinch harmonics, tremolo picking and the bar are written, explained, and read back the same', () => {
  const s = song([[
    beat([{ string: 1, fret: 7, grace: { fret: 5 } }]), beat([{ string: 1, fret: 9, grace: { fret: 12, slide: true } }]), beat([{ string: 1, fret: 12, tap: true }]), beat([{ string: 1, fret: 7, trill: { fret: 9 } }]),
    beat([{ string: 3, fret: 5, pinch: true }]), beat([{ string: 3, fret: 7 }], { tremolo: 32 }), beat([{ string: 3, fret: 7 }], { whammy: { semitones: -3, back: true } }), beat([{ string: 3, fret: 7, vibrato: true }], { whammy: { semitones: -4 } }),
  ]]), text = toTextTab(s)
  expect(text).toContain('g5h7-g12/9-t12-7tr9')
  expect(text).toContain('5ph-7tp32-7w(-1½)r')
  expect(text).toContain('Marks: g5h7 grace note, t12 tap')
  const back = readTextTab(text)!.tracks[0]!.bars[0]!.beats
  expect(back.map(b => b.notes)).toEqual(s.measures[0]!.voices[0]!.beats.map(b => b.notes))
  expect(back.map(b => [b.tremolo, b.whammy])).toEqual(s.measures[0]!.voices[0]!.beats.map(b => [b.tremolo, b.whammy]))
  // a song without them has no such line
  expect(toTextTab(song([[beat([{ string: 0, fret: 1 }])]]))).not.toContain('Marks')
})
test('a bass keeps its octave when its text tab is read again', () => {
  for (const tuning of [[43, 38, 33, 28], [43, 38, 33, 26], [43, 38, 33, 28, 23]]) expect(readTextTab(toTextTab(song([[beat([{ string: 1, fret: 5 }]), beat([{ string: 2, fret: 3 }])]], { tuning })))!.tracks[0]!.tuning).toEqual(tuning)
})

test('marks next to each other are read back as they were', () => {
  const notes: [Partial<Note>, Partial<Beat>?][] = [
    [{ slide: 'to-next' }, { tremolo: 16 }], [{ hammerPull: true }, { tremolo: 32 }], [{ slide: 'to-next' }, { whammy: { semitones: -2, back: true } }], [{ hammerPull: true }, { whammy: { semitones: -4 } }],
    [{ ghost: true, grace: { fret: 5 } }], [{ harmonic: true, grace: { fret: 5 } }], [{ tap: true, grace: { fret: 5, slide: true } }], [{ slideIn: true, grace: { fret: 5 } }], [{ pinch: true, trill: { fret: 9 }, vibrato: true }, { tremolo: 8 }], [{}],
  ]
  const s = song([notes.map(([n, b]) => beat([{ string: 2, fret: 7, ...n }], b))]), back = readTextTab(toTextTab(s))!.tracks[0]!.bars[0]!.beats
  expect(back.map(b => b.notes[0])).toEqual(s.measures[0]!.voices[0]!.beats.map(b => b.notes[0]))
  expect(back.map(b => [b.tremolo, b.whammy])).toEqual(notes.map(([, b]) => [b?.tremolo, b?.whammy]))
})
test('four or five strings are a bass only when they are tuned like one', () => {
  const read = (names: string[]) => readTextTab(names.map(n => `${n}|--3--5--|`).join('\n'))!.tracks[0]!.tuning
  expect(read(['e', 'B', 'G', 'D'])).toEqual([64, 59, 55, 50])
  expect(read(['A', 'E', 'C', 'G'])).toEqual([69, 64, 60, 55])
  expect(read(['D', 'B', 'G', 'D', 'G'])[0]).toBeGreaterThan(55)
  expect(read(['G', 'D', 'A', 'E'])).toEqual([43, 38, 33, 28])
  expect(read(['F', 'C', 'G', 'C'])).toEqual([41, 36, 31, 24])
})
