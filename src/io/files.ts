import { FILE_EXTENSION } from '../core/format'

/** Where a song lives: a browser file handle, or a path in the desktop app. */
export type FileRef = FileSystemFileHandle | { path: string }

export interface OpenedFile { name: string; text: string; handle?: FileRef }

export interface FileIO {
  /** null when the user cancels */
  /** `extensions`: other file types plugins can import, e.g. ['.txt'] */
  open(extensions?: string[]): Promise<OpenedFile | null>
  /** Writes to `handle` when given, otherwise asks for a name. null when the user cancels. */
  save(text: string, name: string, handle?: FileRef): Promise<{ name: string; handle?: FileRef } | null>
  /** may ask where to put the file (desktop); a rejection is shown as "Could not export" */
  download(blob: Blob, name: string): void | Promise<void>
}

interface PickerWindow {
  showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]>
  showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>
}
interface WritableHandle { createWritable(): Promise<{ write(t: string): Promise<void>; close(): Promise<void> }> }

const TYPES = [{ description: 'tab.editor song', accept: { 'application/json': [FILE_EXTENSION] } }]
const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError'
export const withExt = (name: string) => (name.toLowerCase().endsWith(FILE_EXTENSION) ? name : name + FILE_EXTENSION)

/** File System Access API where the browser has it; upload and download otherwise. */
export function browserFileIO(win: Window = window): FileIO {
  const w = win as Window & PickerWindow & { URL: typeof URL }

  function download(blob: Blob, name: string) {
    const url = w.URL.createObjectURL(blob)
    const a = win.document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => w.URL.revokeObjectURL(url), 1000)
  }

  async function write(handle: FileSystemFileHandle, text: string) {
    const out = await (handle as unknown as WritableHandle).createWritable()
    await out.write(text)
    await out.close()
  }

  return {
    async open(extensions = []) {
      const types = extensions.length
        ? [...TYPES, { description: 'songs from plugins', accept: { 'text/plain': extensions } }]
        : TYPES
      if (w.showOpenFilePicker) {
        try {
          const [handle] = await w.showOpenFilePicker({ types, multiple: false })
          if (!handle) return null
          const file = await handle.getFile()
          return { name: handle.name, text: await file.text(), handle }
        } catch (e) {
          if (isAbort(e)) return null
          throw e
        }
      }
      return new Promise<OpenedFile | null>(resolve => {
        const input = win.document.createElement('input')
        input.type = 'file'
        input.accept = [FILE_EXTENSION, 'application/json', ...extensions].join(',')
        input.addEventListener('cancel', () => resolve(null))
        input.addEventListener('change', () => {
          const file = input.files?.[0]
          if (!file) return resolve(null)
          file.text().then(text => resolve({ name: file.name, text }), () => resolve(null))
        })
        input.click()
      })
    },
    async save(text, name, handle) {
      if (handle && !('path' in handle)) {
        await write(handle, text)
        return { name: handle.name, handle }
      }
      if (w.showSaveFilePicker) {
        try {
          const h = await w.showSaveFilePicker({ suggestedName: withExt(name), types: TYPES })
          await write(h, text)
          return { name: h.name, handle: h }
        } catch (e) {
          if (isAbort(e)) return null
          throw e
        }
      }
      download(new Blob([text], { type: 'application/json' }), withExt(name))
      return { name: withExt(name) }
    },
    download,
  }
}
