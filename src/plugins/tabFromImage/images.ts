import type { AiImage } from '../api'

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** The image as PNG, made smaller so its long edge is at most `maxEdge` pixels. */
export async function toPng(blob: Blob, maxEdge = 2000): Promise<AiImage> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(blob)
  } catch {
    throw new Error('This image format cannot be read. Use a PNG or JPEG screenshot.')
  }
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bmp.width * scale))
  canvas.height = Math.max(1, Math.round(bmp.height * scale))
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('The image could not be read.')
  if (png.size > MAX_IMAGE_BYTES) throw new Error('The image is larger than 5 MB, even made smaller.')
  return { mime: 'image/png', data: new Uint8Array(await png.arrayBuffer()) }
}
