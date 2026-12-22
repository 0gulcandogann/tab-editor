import { applyEdit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'
import { toScore } from '../../src/import/song'
import { readTextTab } from '../../src/import/textTab'
import { toTextTab } from '../../src/plugins/textTab/textTab'

const staff = (top: Partial<Record<'e' | 'B' | 'G' | 'D' | 'A' | 'E', string>>, width = 17) =>
  (['e', 'B', 'G', 'D', 'A', 'E'] as const).map(n => `${n}|${(top[n] ?? '').padEnd(width, '-')}|`).join('\n')
const read = (text: string) => readTextTab(text)!
/** frets of each beat, 1 = highest string */
const show = (text: string) => read(text).tracks[0]!.bars.map(b => b.beats.map(x => x.rest ? 'r' : x.notes.map(n => `${n.string + 1}/${n.dead ? 'x' : n.fret}`).join('+')).join(' '))
const notes = (text: string) => read(text).tracks[0]!.bars.flatMap(b => b.beats.flatMap(x => x.notes))
const length = (b: { duration: { value: number; dots: number; tuplet?: { n: number; of: number } } }[]) => b.reduce((s, x) => s + [1, 1.5, 1.75][x.duration.dots]! / x.duration.value * (x.duration.tuplet ? x.duration.tuplet.of / x.duration.tuplet.n : 1), 0)

test('a plain staff gives its notes in order, chords together', () => {
  expect(show(staff({ e: '-0---3---12------', B: '-1---0-----------', A: '-3-------------7-' }))).toEqual(['1/0+2/1+5/3 1/3+2/0 1/12 5/7'])
})
test('a one-digit fret under either digit of a two-digit one is one chord', () => {
  expect(show(staff({ D: '-12--10----------', A: '--9---8----------', E: '-10--------------' }))).toEqual(['4/12+5/9+6/10 4/10+5/8'])
})
test('several bars, bar lines double or with repeat dots, no labels', () => {
  const rows = ['|-0-2-|-3---|', '|-----|-----|', '|-----|-----|', '|-----|-----|', '|-----|-----|', '|-----|---3-|']
  expect(show(rows.join('\n'))).toEqual(['1/0 1/2', '1/3 6/3'])
  expect(show(rows.map(r => r.replace(/^\|/, '||').replace(/\|$/, '||')).join('\n'))).toEqual(['1/0 1/2', '1/3 6/3'])
})
test('techniques are read', () => {
  const n = notes(staff({ B: '-5h7p5--7b9r7--7b--5/7\\--/9~--x--(5)--<12>-' }, 48))
  expect(n.map(x => x.fret)).toEqual([5, 7, 5, 7, 7, 5, 7, 9, 0, 5, 12])
  expect(n[0]).toMatchObject({ hammerPull: true }); expect(n[1]).toMatchObject({ hammerPull: true })
  expect(n[3]).toMatchObject({ bend: { semitones: 2, release: true } }); expect(n[4]).toMatchObject({ bend: { semitones: 2 } })
  expect(n[5]).toMatchObject({ slide: 'to-next' }); expect(n[6]).toMatchObject({ slide: 'out' })
  expect(n[7]).toMatchObject({ slideIn: true, vibrato: true }); expect(n[8]).toMatchObject({ dead: true })
  expect(n[9]).toMatchObject({ ghost: true }); expect(n[10]).toMatchObject({ harmonic: true })
})
test('every bar adds up to 4/4, whatever the spacing', () => {
  let seed = 7
  const rnd = (n: number) => (seed = seed * 16807 % 2147483647) % n
  for (let k = 0; k < 200; k++) {
    const width = 8 + rnd(60), line = Array.from({ length: width }, () => '-')
    for (let j = 0; j <= rnd(20); j++) line[rnd(width)] = String(rnd(10))
    // apart, so that they stay single digits
    const text = line.join('').replace(/(\d)(?=\d)/g, '$1').replace(/\d{2,}/g, m => m[0] + '-'.repeat(m.length - 1))
    for (const b of read(staff({ G: text }, width)).tracks[0]!.bars) if (b.beats.length <= 32) expect(length(b.beats), text).toBeCloseTo(1, 6)
  }
})
test('even spacing gives even notes, uneven spacing longer and shorter ones', () => {
  const lengths = (text: string) => read(text).tracks[0]!.bars[0]!.beats.map(b => b.duration.value + '.'.repeat(b.duration.dots))
  expect(lengths(staff({ e: '-0-2-3-5-0-2-3-5' }))).toEqual(Array(8).fill('8'))
  expect(lengths(staff({ e: '0-------2---3---' }, 16))).toEqual(['2', '4', '4'])
})
test('headings, x2, tuning, capo and title are used; lyrics and chords are left out and counted', () => {
  const s = read(['My Song - Some Band', 'Tuning: D A D G B E', 'Capo 2nd fret', '', '[Intro]', staff({ e: '-0---' }), '', 'Chorus x2:', staff({ e: '-3---' }), 'Am        G', 'la la la la', '', 'Verse', staff({ E: '-1---' })].join('\r\n'))
  const { score, notes } = toScore(s, 0)
  expect(score.meta).toEqual({ title: 'My Song', artist: 'Some Band' })
  expect(score.tuning).toEqual([64, 59, 55, 50, 45, 38]); expect(score.capo).toBe(2)
  expect(score.songOrder.map(p => [score.sections.find(x => x.id === p.sectionId)!.name, p.repeat])).toEqual([['Intro', 1], ['Chorus', 2], ['Verse', 1]])
  expect(notes.join(' ')).toMatch(/rhythm is a guess.*2 lines of other text/)
})
test('string names give the tuning when no line does', () => {
  const t = (names: string[]) => read(names.map((n, i) => `${n}|--${i}----|`).join('\n')).tracks[0]!.tuning
  expect(t(['e', 'B', 'G', 'D', 'A', 'E'])).toEqual([64, 59, 55, 50, 45, 40])
  expect(t(['D', 'A', 'F', 'C', 'G', 'C'])).toEqual([62, 57, 53, 48, 43, 36])
  expect(t(['G', 'D', 'A', 'E'])).toEqual([43, 38, 33, 28])
})
test('palm mutes above a staff belong to the notes under them', () => {
  const s = '  PM-----\n' + staff({ E: '-0-0-0-3-5-' })
  expect(read(s).tracks[0]!.bars[0]!.beats.map(b => !!b.palmMute)).toEqual([true, true, true, false, false])
})
test('other dashes, tabs and Windows line ends do not matter', () => {
  expect(show(staff({ e: '-0-2-' }).replace(/-/g, '–').replace(/\n/g, '\r\n').replace(/\|/g, '│'))).toEqual(['1/0 1/2'])
})
test('text without tab gives null, and strange text never throws', () => {
  for (const t of ['', 'Hello\nthere', '---\n---\n---', '- one\n- two\n- three\n- four\n- five', '| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |']) expect(readTextTab(t), t).toBeNull()
  let seed = 3
  const rnd = (n: number) => (seed = seed * 16807 % 2147483647) % n
  for (let k = 0; k < 300; k++) {
    const s = Array.from({ length: 7 }, () => Array.from({ length: 30 }, () => '--------0123579hpbr/\\~()<>x|^ PM'[rnd(33)]).join('')).join('\n'), got = readTextTab(s)
    if (got) toScore(got, 0)
  }
})
test('our own text export comes back with the same notes', () => {
  let score: Score = createScore()
  const id = () => score.measures[0]!.id
  const beats = ['8:3', '8:5', '4:7', '2:12'].map((x, i) => { const [d, f] = x.split(':'); return { id: `b${i}`, rest: false, duration: { value: Number(d) as 8, dots: 0 as const }, notes: [{ string: i, fret: Number(f), ...(i === 1 ? { bend: { semitones: 2 } } : i === 2 ? { vibrato: true } : {}) }] } })
  score = applyEdit(score, { type: 'replaceMeasures', sectionId: score.sections[0]!.id, from: 0, count: 1, pasteId: 'p', measures: [{ id: id(), voices: [{ beats }] }] })
  const back = toScore(read(toTextTab(score)), 0).score
  expect(back.measures[0]!.voices[0]!.beats.filter(b => !b.rest).map(b => b.notes)).toEqual(beats.map(b => b.notes))
  expect(back.sections[0]!.name).toBe('Riff 1'); expect(back.tuning).toEqual(score.tuning)
})
test('signs of other tab writers do not cost a line: = for ringing, [14] harmonics, g for a slur, odd letters', () => {
  const rows = ['e|-5===---7g5-|--2[14]--0-|', 'B|-4===-------|-----------|', 'G|-------w----|--------[7]|', 'D|-----------*|-----------|', 'A|-0==========|-----------|', 'E|------------|--------g0-|']
  expect(show(rows.join('\n'))).toEqual(['1/5+2/4+5/0 r 1/7 1/5', '1/2 1/0+3/7+6/0'])
  const n = notes(rows.join('\n'))
  expect(n.find(x => x.fret === 7 && x.string === 0)).toMatchObject({ hammerPull: true })
  expect(n.find(x => x.fret === 2)).toMatchObject({ harmonic: true })
  expect(n.find(x => x.fret === 7 && x.string === 2)).toMatchObject({ harmonic: true })
})
test('a line of counts or a rule next to a staff is not a string', () => {
  const s = staff({ e: '-3-----5-------' }, 15), more = staff({ B: '-1-----1-------' }, 15)
  expect(show(`${s}\n\n | + |---3---| +\n${more}`)).toEqual(['1/3 1/5', '2/1 2/1'])
  expect(show(`${s}\n\n${more}\n------------------`)).toEqual(['1/3 1/5', '2/1 2/1'])
})
