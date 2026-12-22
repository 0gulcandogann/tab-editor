/** What the AI returns for up to four video frames: every frame's bars on their own, with positions. */
import { AnswerError, BEATS_SCHEMA, UNREADABLE, isBeats, isInt, isObj, obj, type TabAnswer } from '../answer'
import { HOW_TO_READ } from '../prompt'

export interface FrameBar {
  beats: TabAnswer['bars'][number]['beats']
  /** where the bar starts and ends in the picture, 0 = left edge, 1 = right edge */
  left: number
  right: number
  /** the picture's edge cuts the bar off, so notes may be missing */
  cutLeft: boolean
  cutRight: boolean
}
export interface FrameAnswer {
  hasTab: boolean
  readable: boolean
  tuning: string[] | null
  timeSignature: TabAnswer['timeSignature']
  bars: FrameBar[]
  confidence: TabAnswer['confidence']
}

export const FRAMES_SCHEMA: object = obj({
  frames: {
    type: 'array',
    description: 'one entry per image, in the order given',
    items: obj({
      hasTab: { type: 'boolean', description: 'false when the image shows no guitar tab at all' },
      readable: { type: 'boolean', description: 'false when there is tab but it cannot be read reliably' },
      tuning: { type: ['array', 'null'], items: { type: 'string' }, description: 'string names from the highest to the lowest string, if shown' },
      timeSignature: obj({ num: { type: 'integer' }, den: { type: 'integer' } }, true),
      bars: {
        type: 'array',
        items: obj({
          beats: BEATS_SCHEMA,
          left: { type: 'number', description: "x of the bar's left bar line as a fraction of the image width; 0 when it starts before the image" },
          right: { type: 'number', description: "x of the bar's right bar line as a fraction of the image width; 1 when it ends after the image" },
          cutLeft: { type: 'boolean', description: 'the bar starts before the left edge of the image' },
          cutRight: { type: 'boolean', description: 'the bar ends after the right edge of the image' },
        }),
      },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    }),
  },
})

export function parseFrames(raw: unknown, count: number): FrameAnswer[] {
  const fail = (): never => { throw new AnswerError(UNREADABLE) }
  if (!isObj(raw) || !Array.isArray(raw.frames) || raw.frames.length !== count) return fail()
  const place = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fail())
  return raw.frames.map((f: unknown): FrameAnswer => {
    if (!isObj(f) || typeof f.hasTab !== 'boolean' || typeof f.readable !== 'boolean' || !Array.isArray(f.bars)) return fail()
    const ts = f.timeSignature
    return {
      hasTab: f.hasTab,
      readable: f.readable,
      tuning: Array.isArray(f.tuning) && f.tuning.every(t => typeof t === 'string') ? f.tuning as string[] : null,
      timeSignature: isObj(ts) && isInt(ts.num) && isInt(ts.den) ? { num: ts.num, den: ts.den } : null,
      bars: f.bars.map((b: unknown): FrameBar => {
        if (!isObj(b) || !isBeats(b.beats)) return fail()
        return { beats: b.beats, left: place(b.left), right: place(b.right), cutLeft: b.cutLeft === true, cutRight: b.cutRight === true }
      }),
      confidence: f.confidence === 'high' || f.confidence === 'low' ? f.confidence : 'medium',
    }
  })
}

export function buildFramesPrompt(count: number): string {
  return [
    `Read the guitar tab in ${count === 1 ? 'the image' : `each of the ${count} images`} and write it out exactly in the requested JSON format.`,
    `The images are frames of one video, in order. Return exactly ${count} ${count === 1 ? 'entry' : 'entries'} in frames, one per image, and read each image on its own: when the same bar shows in two images, write it in both. Do not join them.`,
    ...HOW_TO_READ,
    'A wide image may be put together from several moments of a scrolling tab: a small step or a change of brightness at a seam is not a bar line and not a note.',
    'Write the bars of an image in reading order: left to right, then the next line. For each bar give the position of its bar lines.',
    'When the edge of the image cuts a bar off, write the notes you can see and set cutLeft or cutRight. A picture that simply ends at a bar line does not cut it.',
    'Tab lines with no notes are not bars. If an image shows no tab (a person playing, a title), set hasTab to false. If the tab is too blurred or hidden to read, set readable to false. Both have no bars.',
    'Set confidence for each image to how sure you are of its frets and rhythm together.',
  ].join('\n')
}
