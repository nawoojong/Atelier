import type { CV, Mat } from '@techstark/opencv-js'
import type { Point2D } from '../../utils/homography'
import { withMatScope } from '../memoryGuard'

export interface SketchAlignOptions {
  alignMode: 'auto' | 'pins'
  corners: [Point2D, Point2D, Point2D, Point2D] // normalized on sketch image [TL, TR, BR, BL]
  compareMode: 'curtain' | 'overlay' | 'redline'
  opacity: number // 0..100
}

export interface SketchAlignResult {
  rgbaMat: Mat
  matchCount: number
  usedAutoHomography: boolean
}

/**
 * Aligns a user's photographed sketchbook drawing onto the reference photo via:
 * 1) ORB + BFMatcher + RANSAC Homography (when alignMode === 'auto' and enough features match)
 * 2) 4-corner perspective transform (cv.getPerspectiveTransform + cv.warpPerspective)
 * Supports transparent overlay and Redline Check (extracting pen/pencil strokes in crisp vermilion).
 */
export function alignUserSketch(
  cv: CV,
  refRgbaMat: Mat,
  sketchRgbaMat: Mat,
  opts: SketchAlignOptions,
): SketchAlignResult {
  const refW = refRgbaMat.cols
  const refH = refRgbaMat.rows
  const skW = sketchRgbaMat.cols
  const skH = sketchRgbaMat.rows

  return withMatScope((track) => {
    const warpedSketch = track(new cv.Mat())
    let matchCount = 0
    let usedAuto = false

    if (opts.alignMode === 'auto') {
      const refGray = track(new cv.Mat())
      const skGray = track(new cv.Mat())
      cv.cvtColor(refRgbaMat, refGray, cv.COLOR_RGBA2GRAY)
      cv.cvtColor(sketchRgbaMat, skGray, cv.COLOR_RGBA2GRAY)

      const orb = track(new cv.ORB(600))
      const kpRef = track(new cv.KeyPointVector())
      const kpSk = track(new cv.KeyPointVector())
      const desRef = track(new cv.Mat())
      const desSk = track(new cv.Mat())
      const mask = track(new cv.Mat())

      orb.detectAndCompute(refGray, mask, kpRef, desRef)
      orb.detectAndCompute(skGray, mask, kpSk, desSk)

      if (!desRef.empty() && !desSk.empty() && desRef.rows >= 8 && desSk.rows >= 8) {
        const matcher = track(new cv.BFMatcher(cv.NORM_HAMMING, true))
        const matches = track(new cv.DMatchVector())
        matcher.match(desSk, desRef, matches)

        const good: Array<{ skIdx: number; refIdx: number; dist: number }> = []
        for (let i = 0; i < matches.size(); i++) {
          const m = matches.get(i)
          if (m.distance < 62) {
            good.push({ skIdx: m.queryIdx, refIdx: m.trainIdx, dist: m.distance })
          }
        }
        good.sort((a, b) => a.dist - b.dist)
        const top = good.slice(0, 60)
        matchCount = top.length

        if (top.length >= 10) {
          const srcPts: number[] = []
          const dstPts: number[] = []
          for (const g of top) {
            const pSk = kpSk.get(g.skIdx).pt
            const pRef = kpRef.get(g.refIdx).pt
            srcPts.push(pSk.x, pSk.y)
            dstPts.push(pRef.x, pRef.y)
          }
          const srcMat = track(cv.matFromArray(top.length, 1, cv.CV_32FC2, srcPts))
          const dstMat = track(cv.matFromArray(top.length, 1, cv.CV_32FC2, dstPts))
          const inlierMask = track(new cv.Mat())
          const H = track(cv.findHomography(srcMat, dstMat, cv.RANSAC, 5.0, inlierMask))

          if (!H.empty() && H.rows === 3 && H.cols === 3) {
            // Sanity check determinant to avoid degenerate warps
            const hData = H.data64F
            const det = hData[0] * hData[4] - hData[1] * hData[3]
            if (Math.abs(det) > 0.08 && Math.abs(det) < 12) {
              cv.warpPerspective(
                sketchRgbaMat,
                warpedSketch,
                H,
                new cv.Size(refW, refH),
                cv.INTER_LINEAR,
                cv.BORDER_CONSTANT,
                new cv.Scalar(250, 248, 243, 255),
              )
              usedAuto = true
            }
          }
        }
      }
    }

    if (!usedAuto) {
      // 4-Corner Pin Perspective Transform (PLAN.md 4.1.2)
      const srcCoords = opts.corners.flatMap((p) => [p.x * skW, p.y * skH])
      const dstCoords = [0, 0, refW, 0, refW, refH, 0, refH]
      const srcTri = track(cv.matFromArray(4, 1, cv.CV_32FC2, srcCoords))
      const dstTri = track(cv.matFromArray(4, 1, cv.CV_32FC2, dstCoords))
      const H = track(cv.getPerspectiveTransform(srcTri, dstTri))
      cv.warpPerspective(
        sketchRgbaMat,
        warpedSketch,
        H,
        new cv.Size(refW, refH),
        cv.INTER_LINEAR,
        cv.BORDER_CONSTANT,
        new cv.Scalar(250, 248, 243, 255),
      )
    }

    const alpha = Math.max(0, Math.min(1, opts.opacity / 100))
    const out = new cv.Mat(refH, refW, cv.CV_8UC4)
    const refData = refRgbaMat.data
    const outData = out.data

    if (opts.compareMode === 'redline') {
      // Extract user's pen/pencil strokes cleanly via adaptiveThreshold and tint them vermilion red
      const skGray = track(new cv.Mat())
      cv.cvtColor(warpedSketch, skGray, cv.COLOR_RGBA2GRAY)
      const strokeMask = track(new cv.Mat())
      cv.adaptiveThreshold(
        skGray,
        strokeMask,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY_INV,
        15,
        8,
      )
      const maskData = strokeMask.data
      for (let i = 0; i < refW * refH; i++) {
        const p = i * 4
        const stroke = (maskData[i] / 255) * Math.max(0.35, alpha)
        outData[p] = Math.round(refData[p] * (1 - stroke) + 224 * stroke)
        outData[p + 1] = Math.round(refData[p + 1] * (1 - stroke) + 54 * stroke)
        outData[p + 2] = Math.round(refData[p + 2] * (1 - stroke) + 46 * stroke)
        outData[p + 3] = 255
      }
    } else if (opts.compareMode === 'overlay') {
      const skData = warpedSketch.data
      for (let i = 0; i < refW * refH; i++) {
        const p = i * 4
        outData[p] = Math.round(refData[p] * (1 - alpha) + skData[p] * alpha)
        outData[p + 1] = Math.round(refData[p + 1] * (1 - alpha) + skData[p + 1] * alpha)
        outData[p + 2] = Math.round(refData[p + 2] * (1 - alpha) + skData[p + 2] * alpha)
        outData[p + 3] = 255
      }
    } else {
      // Curtain mode returns the warped sketch directly so the split curtain compares Ref vs Sketch
      warpedSketch.copyTo(out)
    }

    return {
      rgbaMat: out,
      matchCount,
      usedAutoHomography: usedAuto,
    }
  })
}
