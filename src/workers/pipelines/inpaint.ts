import type { CV, Mat } from '@techstark/opencv-js'
import { withMatScope } from '../memoryGuard'

/**
 * Clutter Removal Inpainting ("화가의 생략 브러시"):
 * Removes power lines, parked cars, signs, or clutter masked by the user
 * using Telea's Fast Marching inpainting algorithm (cv.inpaint).
 */
export function applyInpaint(
  cv: CV,
  rgbaMat: Mat,
  maskBytes: Uint8Array,
  radius = 5,
): Mat {
  const width = rgbaMat.cols
  const height = rgbaMat.rows
  if (maskBytes.length !== width * height) {
    throw new Error(`Mask size mismatch: expected ${width * height}, got ${maskBytes.length}`)
  }

  return withMatScope((track) => {
    const rgb = track(new cv.Mat())
    cv.cvtColor(rgbaMat, rgb, cv.COLOR_RGBA2RGB)

    const rawMask = track(cv.matFromArray(height, width, cv.CV_8UC1, maskBytes))
    const mask = track(new cv.Mat())
    const kernel = track(cv.Mat.ones(3, 3, cv.CV_8UC1))
    cv.dilate(rawMask, mask, kernel)

    const dstRgb = track(new cv.Mat())
    cv.inpaint(rgb, mask, dstRgb, Math.max(2, radius), cv.INPAINT_TELEA)

    const dstRgba = new cv.Mat()
    cv.cvtColor(dstRgb, dstRgba, cv.COLOR_RGB2RGBA)
    return dstRgba
  })
}
