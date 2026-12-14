import type { CV, Mat } from '@techstark/opencv-js'
import type { InkColor, LineMode } from '../../store/useAtelierStore'
import { withMatScope } from '../memoryGuard'

export interface LineArtOptions {
  lineMode: LineMode
  massSimplifyView: boolean
  simplification: number // 0..100
  lineWeight: number // 0..100
  inkColor: InkColor
  ghostPhoto: boolean
  ghostOpacity: number // 0..100
}

const INK_RGB: Record<InkColor, [number, number, number]> = {
  sepia: [58, 44, 34],
  charcoal: [32, 33, 31],
  indigo: [34, 52, 82],
  walnut: [88, 58, 42],
}

const PAPER_RGB: [number, number, number] = [250, 247, 240]

/**
 * Mass Simplification ("형태 단순화 뷰"):
 * Applies multi-pass edge-preserving bilateral filtering to flatten brick/leaf micro-texture
 * so urban sketchers can see big tonal masses clearly.
 */
export function applyMassSimplification(cv: CV, rgbaMat: Mat, strength: number): Mat {
  const s = Math.max(0, Math.min(1, strength / 100))
  const passes = s > 0.65 ? 3 : 2
  const sigmaColor = 32 + s * 65
  const sigmaSpace = 28 + s * 55

  return withMatScope((track) => {
    let curr = track(new cv.Mat())
    cv.cvtColor(rgbaMat, curr, cv.COLOR_RGBA2RGB)

    for (let i = 0; i < passes; i++) {
      const next = track(new cv.Mat())
      cv.bilateralFilter(curr, next, 7, sigmaColor, sigmaSpace)
      curr = next
    }

    const out = new cv.Mat()
    cv.cvtColor(curr, out, cv.COLOR_RGB2RGBA)
    return out
  })
}

/**
 * Clean Pen Line Extractor ("클린 펜 라인 추출기"):
 * - Mode 'pen': Bilateral pre-smoothing + XDoG / Adaptive Threshold + small speckle cleanup.
 * - Mode 'contour': Bilateral pre-smoothing + Canny + Contour arcLength filtering (eliminates dust/brick noise).
 */
export function extractCleanPenLines(cv: CV, rgbaMat: Mat, opts: LineArtOptions): Mat {
  if (opts.massSimplifyView) {
    return applyMassSimplification(cv, rgbaMat, opts.simplification)
  }

  const simp = Math.max(0, Math.min(1, opts.simplification / 100))
  const weight = Math.max(0, Math.min(1, opts.lineWeight / 100))
  const ink = INK_RGB[opts.inkColor] ?? INK_RGB.sepia

  return withMatScope((track) => {
    const rgb = track(new cv.Mat())
    cv.cvtColor(rgbaMat, rgb, cv.COLOR_RGBA2RGB)

    // Pre-noise suppression via bilateralFilter (preserves architectural edges)
    const smoothRgb = track(new cv.Mat())
    cv.bilateralFilter(rgb, smoothRgb, 9, 45 + simp * 60, 45 + simp * 55)

    const gray = track(new cv.Mat())
    cv.cvtColor(smoothRgb, gray, cv.COLOR_RGB2GRAY)

    // Extra gentle pass if simplification is high
    const cleanGray = track(new cv.Mat())
    if (simp > 0.35) {
      const k = simp > 0.7 ? 5 : 3
      cv.GaussianBlur(gray, cleanGray, new cv.Size(k, k), 0.9 + simp * 0.8)
    } else {
      gray.copyTo(cleanGray)
    }

    const width = rgbaMat.cols
    const height = rgbaMat.rows
    // Line mask: 255 = ink stroke, 0 = paper
    let inkMask: Mat = track(new cv.Mat(height, width, cv.CV_8UC1, new cv.Scalar(0)))

    if (opts.lineMode === 'contour') {
      // Mode B: Canny + Contour Length Filtering (PLAN.md 2.2 Mode B)
      const lowThresh = Math.round(35 + simp * 55)
      const highThresh = Math.round(lowThresh * 2.2)
      const edges = track(new cv.Mat())
      cv.Canny(cleanGray, edges, lowThresh, highThresh, 3, false)

      const contours = track(new cv.MatVector())
      const hierarchy = track(new cv.Mat())
      cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)

      const minArcLen = 8 + simp * 85
      const thickness = weight > 0.68 ? 3 : weight > 0.32 ? 2 : 1
      const white = new cv.Scalar(255)

      for (let i = 0; i < contours.size(); i++) {
        const cnt = track(contours.get(i))
        const len = cv.arcLength(cnt, false)
        if (len >= minArcLen) {
          cv.drawContours(inkMask, contours, i, white, thickness, cv.LINE_AA)
        }
      }
    } else {
      // Mode A: Crisp Pen Line (XDoG / Adaptive Threshold + tiny noise contour removal)
      const blur1 = track(new cv.Mat())
      const blur2 = track(new cv.Mat())
      cv.GaussianBlur(cleanGray, blur1, new cv.Size(3, 3), 0.7 + simp * 0.5)
      cv.GaussianBlur(cleanGray, blur2, new cv.Size(9, 9), 2.2 + simp * 1.4)

      const dog = track(new cv.Mat())
      cv.subtract(blur2, blur1, dog)

      const adaptive = track(new cv.Mat())
      const blockSize = Math.round(7 + simp * 8) | 1 // odd >= 7
      const C = 4 + simp * 7
      cv.adaptiveThreshold(
        cleanGray,
        adaptive,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY_INV,
        Math.max(5, blockSize),
        C,
      )

      // Combine DoG ridges with adaptive dark edges
      const dogThresh = track(new cv.Mat())
      cv.threshold(dog, dogThresh, Math.round(4 + simp * 8), 255, cv.THRESH_BINARY)
      const combined = track(new cv.Mat())
      cv.bitwise_or(adaptive, dogThresh, combined)

      // Remove isolated tiny speckles via contour arcLength filter
      const contours = track(new cv.MatVector())
      const hierarchy = track(new cv.Mat())
      cv.findContours(combined, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)

      const minSpeckleLen = 6 + simp * 42
      const white = new cv.Scalar(255)
      for (let i = 0; i < contours.size(); i++) {
        const cnt = track(contours.get(i))
        if (cv.arcLength(cnt, true) >= minSpeckleLen) {
          cv.drawContours(inkMask, contours, i, white, 1, cv.LINE_8)
        }
      }

      if (weight > 0.55) {
        const kSize = weight > 0.82 ? 3 : 2
        const kernel = track(cv.Mat.ones(kSize, kSize, cv.CV_8UC1))
        const thickened = track(new cv.Mat())
        cv.dilate(inkMask, thickened, kernel)
        inkMask = thickened
      } else if (weight < 0.25) {
        // Keep delicate thin strokes
        const thinned = track(new cv.Mat())
        cv.GaussianBlur(inkMask, thinned, new cv.Size(3, 3), 0.6)
        cv.threshold(thinned, inkMask, 140, 255, cv.THRESH_BINARY)
      }
    }

    // Compose paper + optional ghost photo + ink strokes
    const out = new cv.Mat(height, width, cv.CV_8UC4)
    const outData = out.data
    const srcData = rgbaMat.data
    const maskData = inkMask.data
    const ghostAlpha = opts.ghostPhoto ? Math.max(0, Math.min(1, opts.ghostOpacity / 100)) : 0

    for (let i = 0; i < width * height; i++) {
      const p = i * 4
      const inkAmount = maskData[i] / 255

      let baseR = PAPER_RGB[0]
      let baseG = PAPER_RGB[1]
      let baseB = PAPER_RGB[2]

      if (ghostAlpha > 0) {
        baseR = baseR * (1 - ghostAlpha) + srcData[p] * ghostAlpha
        baseG = baseG * (1 - ghostAlpha) + srcData[p + 1] * ghostAlpha
        baseB = baseB * (1 - ghostAlpha) + srcData[p + 2] * ghostAlpha
      }

      outData[p] = Math.round(baseR * (1 - inkAmount) + ink[0] * inkAmount)
      outData[p + 1] = Math.round(baseG * (1 - inkAmount) + ink[1] * inkAmount)
      outData[p + 2] = Math.round(baseB * (1 - inkAmount) + ink[2] * inkAmount)
      outData[p + 3] = 255
    }

    return out
  })
}
