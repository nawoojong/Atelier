export interface PreviewBuffer {
  pixels: ArrayBuffer
  width: number
  height: number
  naturalWidth: number
  naturalHeight: number
}

const SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true
  return SUPPORTED_EXTENSIONS.test(file.name)
}

/**
 * Decodes a File or Blob at a bounded preview resolution (default max 1080px edge)
 * using createImageBitmap (which respects EXIF orientation in modern browsers).
 */
export async function makePreview(
  source: File | Blob | HTMLImageElement,
  maxEdge = 1080,
): Promise<{ bitmap: ImageBitmap; width: number; height: number }> {
  const bitmap = await createImageBitmap(source)
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  return { bitmap, width, height }
}

/**
 * Rasterizes an HTMLImageElement or ImageBitmap into RGBA ImageData bounded by maxEdge.
 */
export function rasterizeToMaxEdge(
  source: HTMLImageElement | ImageBitmap,
  maxEdge = 1080,
): PreviewBuffer {
  const naturalWidth = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const naturalHeight = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  const scale = maxEdge > 0 ? Math.min(1, maxEdge / Math.max(naturalWidth, naturalHeight)) : 1
  const width = Math.max(1, Math.round(naturalWidth * scale))
  const height = Math.max(1, Math.round(naturalHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    throw new Error('2D canvas context unavailable')
  }
  ctx.drawImage(source, 0, 0, width, height)
  const imageData = ctx.getImageData(0, 0, width, height)

  return {
    pixels: imageData.data.buffer,
    width,
    height,
    naturalWidth,
    naturalHeight,
  }
}

export function imageDataFromBuffer(
  buffer: ArrayBuffer,
  width: number,
  height: number,
): ImageData {
  return new ImageData(new Uint8ClampedArray(buffer), width, height)
}
