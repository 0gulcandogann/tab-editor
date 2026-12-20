/** The instructions sent with the screenshots. The answer's shape is fixed by TAB_SCHEMA. */
export function buildPrompt(imageCount: number): string {
  const frames = imageCount > 1
    ? `There are ${imageCount} images. They are consecutive frames of one riff, in order. Join them in that order. When the bars at the end of one frame appear again at the start of the next (the tab scrolled), count them once; keep repeats that are inside a single frame.`
    : 'There is one image.'
  return [
    'Read the guitar tab shown in the image and write it out exactly in the requested JSON format.',
    frames,
    'Copy the fret numbers and their strings exactly as shown. String 1 is the highest (thinnest) string, the top line of the tab.',
    'If the tab shows string names (for example D A F C G C), return them from the highest string to the lowest as `tuning`; otherwise return null.',
    'If the rhythm is written (note values above the tab, or standard notation), use it. If it is not, infer it from the spacing and prefer even eighth notes.',
    'Mark techniques written on the tab: h = hammer, p = pull, / or \\ = slide, b = bend, ~ = vibrato, x = dead, PM = palm mute.',
    'Never invent bars or notes that are not in the image.',
    'If the image holds no guitar tab, set readable to false and say why in reason.',
    'Set confidence to how sure you are of the frets and the rhythm together.',
  ].join('\n')
}
