// @vitest-environment jsdom
import { readImport } from '../../src/import/read'
import { ImportError, toScore, type ImportedSong } from '../../src/import/song'

/** Writes the fields of the old binary files. */
class Writer {
  out: number[] = []
  b(...v: number[]) { this.out.push(...v.map(x => x & 255)); return this }
  i(...v: number[]) { for (const x of v) this.b(x, x >> 8, x >> 16, x >> 24); return this }
  z(n: number) { for (let k = 0; k < n; k++) this.out.push(0); return this }
  fixed(s: string, size: number) { this.b(s.length); for (let k = 0; k < size; k++) this.b(s.charCodeAt(k) || 0); return this }
  t(s: string) { this.i(s.length + 1).b(s.length); for (const c of s) this.b(c.charCodeAt(0)); return this }
}
interface OldNote { string: number; fret: number; type?: number; effects?: (w: Writer) => void }
/** Two bars and one guitar in drop D: the first bar holds `notes` as quarters, the second one whole rest. */
function old(major: 3 | 4 | 5, notes: OldNote[], bars = [[0x43], [0x2c]]): Uint8Array {
  const w = new Writer().fixed(`FICHIER GUITAR PRO v${major}.${major === 5 ? '10' : '00'}`, 30)
  w.t('Song').t('').t('Band'); for (let k = major === 5 ? 6 : 5; k > 0; k--) w.t('')
  w.i(1).t('a notice')
  if (major < 5) w.b(0)
  if (major >= 4) { w.i(0); for (let k = 0; k < 5; k++) w.i(1).i(2).b(65, 66) }
  if (major === 5) { w.z(19).z(30); for (let k = 0; k < 11; k++) w.t('x') }
  w.i(120); if (major === 5) w.b(0).b(0).i(0); else { w.i(0); if (major === 4) w.b(0) }
  w.z(768); if (major === 5) w.z(42)
  w.i(2, 1)
  // bar 1: 3/4 and one sharp; bar 2: played twice, with a marker
  bars.forEach(([f], k) => {
    if (major === 5 && k) w.b(0)
    w.b(f!)
    if (f! & 1) w.b(3); if (f! & 2) w.b(4)
    if (f! & 8) w.b(major === 5 ? 2 : 1)
    if (f! & 32) w.t('Verse').i(255)
    if (f! & 64) w.b(1, 0)
    if (major === 5) { if (f! & 3) w.z(4); w.b(0).b(0) }
  })
  if (major === 5) w.b(0)
  w.b(0).fixed('Lead', 40).i(6, 64, 59, 55, 50, 45, 38, -1).i(1, 1, 2, 24, 2).i(255)
  if (major === 5) w.z(49).t('').t('').b(0)
  const beat = (n: OldNote | null) => {
    if (!n) w.b(0x40, 2, -2, 0)
    else {
      w.b(0, 0, 1 << (7 - n.string)).b(0x20 | (n.effects ? 8 : 0), n.type ?? 1, n.fret)
      if (major === 5) w.b(0)
      n.effects?.(w)
    }
    if (major === 5) w.b(0, 0)
  }
  for (const list of [notes, [null]]) { w.i(list.length); list.forEach(beat); if (major === 5) w.i(0).b(0) }
  return Uint8Array.from(w.out)
}
const beats = (s: ImportedSong) => s.tracks[0]!.bars[0]!.beats.map(b => b.notes[0]!)

test.each([3, 4, 5] as const)('a Guitar Pro %s file opens with its bars, tuning, capo, marker and repeat', async v => {
  const song = await readImport(old(v, [{ string: 1, fret: 3 }, { string: 6, fret: 0 }, { string: 6, fret: 0, type: 2 }])), { score, notes } = toScore(song, 0)
  expect(score.meta).toEqual({ title: 'Song', artist: 'Band' })
  expect([score.tuning, score.capo, score.keySignature]).toEqual([[64, 59, 55, 50, 45, 38], 2, 1])
  expect(beats(song)).toEqual([{ string: 0, fret: 3 }, { string: 5, fret: 0 }, { string: 5, fret: 0, tieFromPrev: true }])
  expect(score.measures.map(m => m.timeSignature)).toEqual([{ num: 3, den: 4 }, { num: 3, den: 4 }])
  expect(score.songOrder.map(p => [score.sections.find(s => s.id === p.sectionId)!.name, p.repeat])).toEqual([['Part 1', 1], ['Verse', 2]])
  expect(notes).toEqual([])
})
test('techniques of version 5 are read', async () => {
  const song = await readImport(old(5, [
    { string: 2, fret: 7, effects: w => w.b(1, 0).b(1).i(100, 3).i(0, 0).b(0).i(30, 100).b(0).i(60, 0).b(0) },
    { string: 2, fret: 5, effects: w => w.b(2 | 8, 2 | 0x40) },
    { string: 2, fret: 5, effects: w => w.b(0x10, 8).b(3, 6, 1, 2, 0).b(1 | 16) },
    { string: 2, fret: 5, type: 3 },
    { string: 2, fret: 12, effects: w => w.b(0, 0x10).b(1) },
  ])), n = beats(song)
  expect(n[0]).toEqual({ string: 1, fret: 7, bend: { semitones: 2, release: true } })
  expect(n[1]).toEqual({ string: 1, fret: 5, hammerPull: true, letRing: true, vibrato: true })
  expect(song.tracks[0]!.bars[0]!.beats[1]!.palmMute).toBe(true)
  expect(n[2]).toEqual({ string: 1, fret: 5, slide: 'to-next', slideIn: true, grace: { fret: 3, slide: true } })
  expect(n[3]).toMatchObject({ dead: true }); expect(n[4]).toMatchObject({ harmonic: true })
  expect(toScore(song, 0).notes).toEqual([])
})
test('a cut-off or damaged file is a clear message', async () => {
  const whole = old(5, [{ string: 1, fret: 3 }])
  for (const n of [40, 200, 900, whole.length - 20]) await expect(readImport(whole.slice(0, n))).rejects.toThrow(ImportError)
  await expect(readImport(Uint8Array.from([1, 0, 2, 0, 3]))).rejects.toThrow('This kind of file cannot be opened')
  await expect(readImport(new TextEncoder().encode('no tab here'))).rejects.toThrow('No tab was found')
})

// ---- the newer files ----
const gpif = (o: { note?: string; track?: string } = {}) => `<?xml version="1.0" encoding="utf-8"?><GPIF><Score><Title><![CDATA[Şarkı]]></Title><Artist>Band</Artist></Score>
<MasterTrack><Tracks>0 1</Tracks></MasterTrack>
<Tracks><Track id="0"><Name>Drums</Name><InstrumentSet><Type>drumKit</Type></InstrumentSet></Track>
<Track id="1"><Name>Lead</Name>${o.track ?? '<Staves><Staff><Properties><Property name="CapoFret"><Fret>1</Fret></Property><Property name="Tuning"><Pitches>38 45 50 55 59 64</Pitches></Property></Properties></Staff></Staves>'}</Track></Tracks>
<MasterBars><MasterBar><Key><AccidentalCount>-2</AccidentalCount></Key><Repeat start="true" end="false" count="0"/><Time>4/4</Time><Bars>9 0</Bars></MasterBar>
<MasterBar><Repeat start="false" end="true" count="3"/><Time>4/4</Time><Section><Letter>A</Letter><Text>Solo</Text></Section><Bars>9 1</Bars></MasterBar></MasterBars>
<Bars><Bar id="0"><Voices>0 -1 -1 -1</Voices></Bar><Bar id="1"><SimileMark>Simple</SimileMark><Voices>-1</Voices></Bar><Bar id="9"><Voices>-1</Voices></Bar></Bars>
<Voices><Voice id="0"><Beats>0 1 0</Beats></Voice></Voices>
<Beats><Beat id="0"><Rhythm ref="0"/><Notes>0</Notes></Beat><Beat id="1"><Rhythm ref="1"/></Beat></Beats>
<Notes><Note id="0">${o.note ?? ''}<Properties><Property name="String"><String>5</String></Property><Property name="Fret"><Fret>7</Fret></Property><Property name="PalmMuted"><Enable/></Property><Property name="Bended"><Enable/></Property><Property name="BendDestinationValue"><Float>50.000000</Float></Property><Property name="Slide"><Flags>4</Flags></Property></Properties></Note></Notes>
<Rhythms><Rhythm id="0"><NoteValue>Eighth</NoteValue><PrimaryTuplet num="3" den="2"/></Rhythm><Rhythm id="1"><NoteValue>Half</NoteValue><AugmentationDot count="1"/></Rhythm></Rhythms></GPIF>`
const utf8 = (s: string) => new TextEncoder().encode(s)
async function zip(name: string, text: string, packed: boolean): Promise<Uint8Array> {
  let data = utf8(text)
  if (packed) {
    const c = new CompressionStream('deflate-raw'), w = c.writable.getWriter(), r = c.readable.getReader(), all: number[] = []
    void w.write(data); void w.close()
    for (;;) { const { done, value } = await r.read(); if (done) break; all.push(...value) }
    data = Uint8Array.from(all)
  }
  const n = [...utf8(name)], w = new Writer(), short = (v: number) => w.b(v, v >> 8), size = utf8(text).length
  w.b(80, 75, 3, 4).z(4); short(packed ? 8 : 0); w.z(8).i(data.length, size); short(n.length); short(0); w.b(...n); w.out.push(...data)
  const dir = w.out.length
  w.b(80, 75, 1, 2).z(6); short(packed ? 8 : 0); w.z(8).i(data.length, size); short(n.length); w.z(12).i(0).b(...n)
  const len = w.out.length - dir
  w.b(80, 75, 5, 6).z(4); short(1); short(1); w.i(len, dir).z(2)
  return Uint8Array.from(w.out)
}
/** The file system of a .gpx, packed as plain bytes only. */
function gpx(text: string): Uint8Array {
  const body = utf8(text), S = 0x1000, count = Math.ceil(body.length / S), fs = new Uint8Array(4 + S * (3 + count)), v = new DataView(fs.buffer)
  fs.set(utf8('BCFS')); const e = 4 + S
  v.setInt32(e, 2, true); fs.set(utf8('score.gpif'), e + 4); v.setInt32(e + 0x8c, body.length, true)
  for (let k = 0; k < count; k++) { v.setInt32(e + 0x94 + 4 * k, 2 + k, true); fs.set(body.slice(k * S, (k + 1) * S), 4 + S * (2 + k)) }
  let bits = ''
  for (let k = 0; k < fs.length; k += 3) { const part = fs.slice(k, k + 3), n = part.length; bits += '0' + (n & 1) + (n >> 1); for (const x of part) bits += x.toString(2).padStart(8, '0') }
  // one copy of earlier output: 4 bytes from 4 back (the length and the distance are written lowest bit first)
  const out = new Writer().b(...utf8('BCFZ')).i(fs.length)
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8 + 16, '0')
  for (let k = 0; k < bits.length; k += 8) out.b(parseInt(bits.slice(k, k + 8), 2))
  return Uint8Array.from(out.out)
}
test.each(['zip', 'packed zip', 'gpx'])('the newer files open: %s', async kind => {
  const file = kind === 'gpx' ? gpx(gpif()) : await zip('Content/score.gpif', gpif(), kind === 'packed zip'), song = await readImport(file)
  expect(song.tracks.map(t => [t.name, t.drums])).toEqual([['Drums', true], ['Lead', false]])
  const { score } = toScore(song, 1)
  expect([score.meta.title, score.tuning, score.capo, score.keySignature]).toEqual(['Şarkı', [64, 59, 55, 50, 45, 38], 1, -2])
  const first = score.measures[0]!.voices[0]!.beats
  expect(first.map(b => [b.duration, b.rest])).toEqual([[{ value: 8, dots: 0, tuplet: { n: 3, of: 2 } }, false], [{ value: 2, dots: 1 }, true], [{ value: 8, dots: 0, tuplet: { n: 3, of: 2 } }, false]])
  expect(first[0]).toMatchObject({ palmMute: true, notes: [{ string: 0, fret: 7, bend: { semitones: 1 }, slide: 'out' }] })
  // the second bar says "as the one before", and both are played three times
  expect(score.measures[1]!.voices[0]!.beats).toHaveLength(3)
  expect(score.songOrder.map(p => score.sections.find(s => s.id === p.sectionId)!.name)).toEqual(['Part 1', 'A Solo', 'Part 1', 'A Solo', 'Part 1', 'A Solo'])
})
test('a file with drums only, a zip without a song and broken XML are clear messages', async () => {
  await expect(readImport(await zip('Content/score.gpif', gpif({ track: '' }), false))).rejects.toThrow('no track with strings')
  await expect(readImport(await zip('word/document.xml', '<x/>', false))).rejects.toThrow('no Guitar Pro song')
  await expect(readImport(await zip('Content/score.gpif', gpif().slice(0, 900), false))).rejects.toThrow(ImportError)
  const packed = await zip('Content/score.gpif', gpif(), true)
  packed.fill(255, 60, 200)
  await expect(readImport(packed)).rejects.toThrow('damaged')
})
test('a small file that grows without end when opened is refused', async () => {
  const many = Array(400).fill('0').join(' ')
  const xml = gpif().replace('<Beats>0 1 0</Beats>', `<Beats>${many}</Beats>`).replace(/<MasterBars>.*<\/MasterBars>/s, `<MasterBars>${'<MasterBar><Time>4/4</Time><Bars>9 0</Bars></MasterBar>'.repeat(2000)}</MasterBars>`)
  await expect(readImport(await zip('Content/score.gpif', xml, true))).rejects.toThrow('too many notes')
}, 20000)

test('grace notes, taps, trills, tremolo picking, pinch harmonics and the whammy bar of the newer files', async () => {
  const prop = (name: string, value = '<Enable/>') => `<Property name="${name}">${value}</Property>`
  const note = (id: number, fret: number, more = '', props = '') => `<Note id="${id}">${more}<Properties>${prop('String', '<String>5</String>')}${prop('Fret', `<Fret>${fret}</Fret>`)}${props}</Properties></Note>`
  const beats = [
    ['<GraceNotes>BeforeBeat</GraceNotes>', 0], ['<Tremolo>1/8</Tremolo>', 1], ['<Whammy originValue="0.000000" middleValue="-150.000000" destinationValue="0.000000"/>', 2],
    [`<Properties>${prop('WhammyBar')}${prop('WhammyBarOriginValue', '<Float>0</Float>')}${prop('WhammyBarMiddleValue', '<Float>-100</Float>')}${prop('WhammyBarDestinationValue', '<Float>-200</Float>')}</Properties>`, 3],
    ['<GraceNotes>BeforeBeat</GraceNotes>', 0],
  ] as const
  const xml = gpif()
    .replace(/<Beats>0 1 0<\/Beats>/, '<Beats>0 1 2 3 4</Beats>')
    .replace(/<Beats><Beat id="0">[\s\S]*?<\/Beats>\n<Notes>[\s\S]*?<\/Notes>\n/, `<Beats>${beats.map(([x, n], i) => `<Beat id="${i}"><Rhythm ref="0"/><Notes>${n}</Notes>${x}</Beat>`).join('')}</Beats>
<Notes>${note(0, 5, '', prop('Slide', '<Flags>1</Flags>'))}${note(1, 7, '', prop('Tapped'))}${note(2, 9, '<Trill>76</Trill>')}${note(3, 3, '', prop('Harmonic') + prop('HarmonicType', '<HType>Pinch</HType>'))}</Notes>\n`)
  const song = await readImport(await zip('Content/score.gpif', xml, false)), bar = song.tracks[1]!.bars[0]!.beats
  expect(bar).toHaveLength(3) // the grace notes are no beats of their own
  expect(bar[0]).toMatchObject({ tremolo: 32, notes: [{ string: 0, fret: 7, tap: true, grace: { fret: 5, slide: true } }] })
  // the string sounds 64, a semitone higher with the capo: 76 is its 11th fret
  expect(bar[1]).toMatchObject({ whammy: { semitones: -3, back: true }, notes: [{ fret: 9, trill: { fret: 11 } }] })
  expect(bar[2]).toMatchObject({ whammy: { semitones: -4 }, notes: [{ fret: 3, pinch: true }] })
  expect(bar[2]!.notes[0]!.harmonic ?? bar[2]!.whammy!.back).toBeUndefined()
  expect([...song.tracks[1]!.leftOut]).toEqual(['grace notes at the end of a bar'])
})
test('the same marks in version 5: tremolo picking, a trill, a pinch harmonic', async () => {
  const song = await readImport(old(5, [
    { string: 2, fret: 7, effects: w => w.b(0, 4).b(3) }, { string: 2, fret: 5, effects: w => w.b(0, 0x20).b(8, 1) }, { string: 2, fret: 5, effects: w => w.b(0, 0x10).b(4) },
  ])), bar = song.tracks[0]!.bars[0]!.beats
  expect(bar[0]!.tremolo).toBe(32)
  expect(bar[1]!.notes[0]).toEqual({ string: 1, fret: 5, trill: { fret: 8 } })
  expect(bar[2]!.notes[0]).toEqual({ string: 1, fret: 5, pinch: true })
})
