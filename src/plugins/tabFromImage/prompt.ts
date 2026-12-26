import { HOW_TO_WRITE } from './beatText'

/** How to read tab, the same for screenshots and video frames. */
export const HOW_TO_READ = [
  'Copy the fret numbers and their strings exactly as shown. String 1 is the highest (thinnest) string, the top line of the tab.',
  'If the tab shows string names (for example D A F C G C), return them from the highest string to the lowest as `tuning`; otherwise return null.',
  'If the rhythm is written (note values above the tab, or standard notation), use it. If it is not, infer it from the spacing and prefer even eighth notes.',
  'Mark techniques written on the tab: h = hammer, p = pull, / or \\ between two notes = slide, a slide line before a note = slide in, after the last note = slide out, ~ or a wavy line = vibrato, x = dead, PM / P.M. = palm mute, a number in parentheses = ghost, or tied when an arc leads to it from the same fret, a number in <> or marked N.H. = harmonic, P.H. = pinch harmonic, T above a note = tapped, tr with a wavy line = trill (the other fret is the small number in brackets), slashes through a stem = tremolo picking, a small number right before a note = grace note.',
  'For a bend, copy the amount written over its arrow: 1/4, 1/2, full, 1 1/2 (written 3/2) or 2 (a bend written as 7b9 is full, 7b8 is 1/2). An arrow that goes up and back down is released; an arrow straight up from the number is bent before it is played.',
  'Never invent bars or notes that are not in the image.',
  ...HOW_TO_WRITE,
]

/** The instructions sent with the screenshots. The answer's shape is fixed by TAB_SCHEMA. */
export function buildPrompt(imageCount: number): string {
  const frames = imageCount > 1
    ? `There are ${imageCount} images. They are consecutive frames of one riff, in order. Join them in that order. When the bars at the end of one frame appear again at the start of the next (the tab scrolled), count them once; keep repeats that are inside a single frame.`
    : 'There is one image.'
  return [
    'Read the guitar tab shown in the image and write it out exactly in the requested JSON format.',
    frames,
    ...HOW_TO_READ,
    'If the image holds no guitar tab, set readable to false and say why in reason.',
    'Set confidence to how sure you are of the frets and the rhythm together.',
  ].join('\n')
}
