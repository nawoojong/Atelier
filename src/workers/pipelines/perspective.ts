import type { CV, Mat } from '@techstark/opencv-js'
import {
  computeVerticalRectificationQuad,
  type LineSegment,
  type Point2D,
  type VanishingAnalysis,
} from '../../utils/homography'
import { withMatScope } from '../memoryGuard'

interface RawSeg {
  x1: number
  y1: number
  x2: number
  y2: number
  len: number
  dx: number
  dy: number
  angleDeg: number // -90..90 relative to horizontal
}

function lineIntersection(a: RawSeg, b: RawSeg): Point2D | null {
  const denom = (a.x1 - a.x2) * (b.y1 - b.y2) - (a.y1 - a.y2) * (b.x1 - b.x2)
  if (Math.abs(denom) < 1e-3) return null
  const detA = a.x1 * a.y2 - a.y1 * a.x2
  const detB = b.x1 * b.y2 - b.y1 * b.x2
  const px = (detA * (b.x1 - b.x2) - (a.x1 - a.x2) * detB) / denom
  const py = (detA * (b.y1 - b.y2) - (a.y1 - a.y2) * detB) / denom
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null
  return { x: px, y: py }
}

function weightedMedian(items: Array<{ val: number; weight: number }>): number {
  if (items.length === 0) return 0
  const sorted = [...items].sort((a, b) => a.val - b.val)
  const total = sorted.reduce((acc, s) => acc + s.weight, 0)
  let running = 0
  for (const item of sorted) {
    running += item.weight
    if (running >= total * 0.5) return item.val
  }
  return sorted[sorted.length - 1].val
}

export interface AutoPerspectiveResult {
  vanishingAnalysis: VanishingAnalysis
  leftSlopeDxPerDy: number
  rightSlopeDxPerDy: number
  hasReliableVerticals: boolean
}

/**
 * Analyzes building verticals, slanted architectural lines, vanishing points,
 * and eye-level horizon line using Canny + HoughLinesP + RANSAC intersection voting.
 */
export function analyzePerspectiveAndVP(cv: CV, rgbaMat: Mat): AutoPerspectiveResult {
  const w = rgbaMat.cols
  const h = rgbaMat.rows

  return withMatScope((track) => {
    const gray = track(new cv.Mat())
    const blurred = track(new cv.Mat())
    const edges = track(new cv.Mat())
    const lines = track(new cv.Mat())

    cv.cvtColor(rgbaMat, gray, cv.COLOR_RGBA2GRAY)
    cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 1.2)
    cv.Canny(blurred, edges, 55, 155, 3, false)

    const minLineLen = Math.max(20, Math.round(Math.min(w, h) * 0.055))
    cv.HoughLinesP(edges, lines, 1, Math.PI / 180, 38, minLineLen, 18)

    const leftVerts: Array<{ val: number; weight: number }> = []
    const rightVerts: Array<{ val: number; weight: number }> = []
    const slanted: RawSeg[] = []

    const data = lines.data32S
    const lineCount = lines.rows > 0 && lines.cols > 0 ? lines.rows * lines.cols : 0
    for (let i = 0; i < lineCount; i++) {
      let x1 = data[i * 4]
      let y1 = data[i * 4 + 1]
      let x2 = data[i * 4 + 2]
      let y2 = data[i * 4 + 3]

      // Orient top-to-bottom for verticals
      if (y1 > y2) {
        ;[x1, x2] = [x2, x1]
        ;[y1, y2] = [y2, y1]
      }
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy)
      if (len < minLineLen) continue

      const absAngleFromVert = Math.abs(Math.atan2(dx, dy) * (180 / Math.PI))
      // Signed undirected angle relative to horizontal in (-90, 90]:
      // keeps both right-sloping (+6..+65) and left-sloping (-65..-6) lines
      const signedHorizDeg = dx === 0 ? 90 : Math.atan(dy / dx) * (180 / Math.PI)

      if (absAngleFromVert <= 20 && Math.abs(dy) > 10) {
        const midX = (x1 + x2) * 0.5
        const slope = dx / dy
        if (midX < w * 0.5) {
          leftVerts.push({ val: slope, weight: len })
        } else {
          rightVerts.push({ val: slope, weight: len })
        }
      } else if (Math.abs(signedHorizDeg) >= 6 && Math.abs(signedHorizDeg) <= 65) {
        slanted.push({ x1, y1, x2, y2, len, dx, dy, angleDeg: signedHorizDeg })
      }
    }

    const leftSlope = leftVerts.length > 0 ? weightedMedian(leftVerts) : 0
    const rightSlope = rightVerts.length > 0 ? weightedMedian(rightVerts) : 0
    const hasReliableVerticals = leftVerts.length >= 2 && rightVerts.length >= 2
    const avgTiltDeg =
      ((Math.abs(Math.atan(leftSlope)) + Math.abs(Math.atan(rightSlope))) * 0.5 * 180) / Math.PI

    // Estimate 1-2 vanishing points from slanted architectural lines via RANSAC voting
    const sortedSlanted = [...slanted].sort((a, b) => b.len - a.len).slice(0, 56)
    const candidates: Array<{ pt: Point2D; score: number; supportSegs: RawSeg[] }> = []

    const maxBound = Math.max(w, h) * 3.5
    for (let i = 0; i < sortedSlanted.length; i++) {
      for (let j = i + 1; j < sortedSlanted.length; j++) {
        const a = sortedSlanted[i]
        const b = sortedSlanted[j]
        const angleDiff = Math.abs(a.angleDeg - b.angleDeg)
        if (Math.min(angleDiff, 180 - angleDiff) < 7) continue
        const inter = lineIntersection(a, b)
        if (!inter) continue
        if (Math.abs(inter.x) > maxBound || Math.abs(inter.y) > maxBound) continue

        // Score how many slanted segments point within ~3.5 deg of this candidate
        let score = 0
        const supportSegs: RawSeg[] = []
        for (const seg of sortedSlanted) {
          const mx = (seg.x1 + seg.x2) * 0.5
          const my = (seg.y1 + seg.y2) * 0.5
          const vx = inter.x - mx
          const vy = inter.y - my
          const vLen = Math.hypot(vx, vy)
          if (vLen < 10) continue
          const cross = Math.abs((seg.dx * vy - seg.dy * vx) / (seg.len * vLen))
          if (cross < 0.065) {
            score += seg.len
            supportSegs.push(seg)
          }
        }
        if (score > minLineLen * 2.0) {
          candidates.push({ pt: inter, score, supportSegs })
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score)

    const vanishingPoints: Point2D[] = []
    const guideSegments: VanishingAnalysis['guideSegments'] = []

    if (candidates.length > 0) {
      const vp1 = candidates[0]
      vanishingPoints.push({ x: vp1.pt.x / w, y: vp1.pt.y / h })
      for (const seg of vp1.supportSegs.slice(0, 5)) {
        guideSegments.push({
          x1: seg.x1 / w,
          y1: seg.y1 / h,
          x2: seg.x2 / w,
          y2: seg.y2 / h,
          vpIndex: 0,
        })
      }

      // Look for a second vanishing point on the opposite side / well-separated
      const minSep = w * 0.35
      const vp2 = candidates.find(
        (c) => Math.hypot(c.pt.x - vp1.pt.x, c.pt.y - vp1.pt.y) > minSep,
      )
      if (vp2 && vp2.score >= vp1.score * 0.35) {
        vanishingPoints.push({ x: vp2.pt.x / w, y: vp2.pt.y / h })
        for (const seg of vp2.supportSegs.slice(0, 5)) {
          guideSegments.push({
            x1: seg.x1 / w,
            y1: seg.y1 / h,
            x2: seg.x2 / w,
            y2: seg.y2 / h,
            vpIndex: 1,
          })
        }
      }
    }

    const horizonY =
      vanishingPoints.length === 2
        ? (vanishingPoints[0].y + vanishingPoints[1].y) * 0.5
        : vanishingPoints.length === 1
          ? vanishingPoints[0].y
          : null

    return {
      vanishingAnalysis: {
        horizonY,
        vanishingPoints,
        detectedVerticalTiltDeg: Math.round(avgTiltDeg * 10) / 10,
        guideSegments,
      },
      leftSlopeDxPerDy: leftSlope,
      rightSlopeDxPerDy: rightSlope,
      hasReliableVerticals,
    }
  })
}

export interface PerspectiveCorrectionOptions {
  straightenDeg: number
  autoVertical: boolean
  verticalStrength: number // 0..100
  manualVerticalMode: boolean
  manualLines: [LineSegment, LineSegment]
  autoAnalysis?: AutoPerspectiveResult | null
}

/**
 * Applies rotation straightening + vertical keystone rectification (auto or manual 2-line)
 * via cv.warpAffine / cv.warpPerspective inside a RAII Mat scope.
 */
export function applyPerspectiveCorrection(
  cv: CV,
  rgbaMat: Mat,
  opts: PerspectiveCorrectionOptions,
): Mat {
  const w = rgbaMat.cols
  const h = rgbaMat.rows
  const needsRotate = Math.abs(opts.straightenDeg) > 0.05
  const strength = Math.max(0, Math.min(1, opts.verticalStrength / 100))
  const needsManual = opts.manualVerticalMode && strength > 0.01
  const needsAuto =
    opts.autoVertical &&
    !opts.manualVerticalMode &&
    strength > 0.01 &&
    opts.autoAnalysis?.hasReliableVerticals

  if (!needsRotate && !needsManual && !needsAuto) {
    return rgbaMat.clone()
  }

  return withMatScope((track) => {
    let working = rgbaMat.clone()
    track(working)

    if (needsRotate) {
      const center = new cv.Point(w / 2, h / 2)
      // Slight scale compensation to prevent empty corners during straightening
      const rad = (Math.abs(opts.straightenDeg) * Math.PI) / 180
      const scaleComp = 1 + Math.sin(rad) * 0.55
      const rotMat = track(cv.getRotationMatrix2D(center, opts.straightenDeg, scaleComp))
      const rotated = track(new cv.Mat())
      cv.warpAffine(
        working,
        rotated,
        rotMat,
        new cv.Size(w, h),
        cv.INTER_LINEAR,
        cv.BORDER_REPLICATE,
      )
      working = rotated
    }

    if (needsManual || needsAuto) {
      let leftLine: LineSegment
      let rightLine: LineSegment

      if (needsManual) {
        ;[leftLine, rightLine] = opts.manualLines
      } else {
        const ls = Math.max(-0.35, Math.min(0.35, opts.autoAnalysis?.leftSlopeDxPerDy ?? 0))
        const rs = Math.max(-0.35, Math.min(0.35, opts.autoAnalysis?.rightSlopeDxPerDy ?? 0))
        leftLine = {
          p1: { x: 0.25 - ls * 0.35, y: 0.15 },
          p2: { x: 0.25 + ls * 0.35, y: 0.85 },
        }
        rightLine = {
          p1: { x: 0.75 - rs * 0.35, y: 0.15 },
          p2: { x: 0.75 + rs * 0.35, y: 0.85 },
        }
      }

      const quad = computeVerticalRectificationQuad(leftLine, rightLine, strength)
      const srcCoords = quad.src.flatMap((p) => [p.x * w, p.y * h])
      const dstCoords = quad.dst.flatMap((p) => [p.x * w, p.y * h])

      const srcTri = track(cv.matFromArray(4, 1, cv.CV_32FC2, srcCoords))
      const dstTri = track(cv.matFromArray(4, 1, cv.CV_32FC2, dstCoords))
      const H = track(cv.getPerspectiveTransform(srcTri, dstTri))
      const warped = track(new cv.Mat())
      cv.warpPerspective(
        working,
        warped,
        H,
        new cv.Size(w, h),
        cv.INTER_LINEAR,
        cv.BORDER_REPLICATE,
      )
      working = warped
    }

    return working.clone()
  })
}
