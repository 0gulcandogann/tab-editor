/** Records a window or a screen the user picks in the system's own dialog. No sound. */
import { MAX_SECONDS } from './source'

export const canRecord = (): boolean =>
  typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'

export interface Recording {
  stop(): void
  /** ends the recording and throws it away */
  discard(): void
}

/** Rejects when the user closes the dialog. Stops by itself when sharing ends or at the time limit. */
export async function record(o: { onStop(blob: Blob): void }): Promise<Recording> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false })
  const release = () => stream.getTracks().forEach(t => t.stop())
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { videoBitsPerSecond: 6_000_000 })
  } catch (e) {
    release()
    throw e
  }
  const parts: Blob[] = []
  let wanted = true
  recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
  recorder.onstop = () => {
    clearTimeout(timer)
    release()
    if (wanted) o.onStop(new Blob(parts, { type: recorder.mimeType }))
    wanted = false
  }
  const stop = () => { if (recorder.state !== 'inactive') recorder.stop() }
  // a second short of the limit, so the result is never refused for its length
  const timer = setTimeout(stop, (MAX_SECONDS - 1) * 1000)
  stream.getVideoTracks()[0]?.addEventListener('ended', stop)
  recorder.start(1000)
  return { stop, discard: () => { wanted = false; stop() } }
}
