// @vitest-environment node
import { createRequire } from 'node:module'
import type { CV } from '@techstark/opencv-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { rgbaBufferToMat, withMatScope } from '../src/workers/memoryGuard'
import { applyInpaint } from '../src/workers/pipelines/inpaint'
import { extractCleanPenLines } from '../src/workers/pipelines/lineArt'
import { extractWatercolorPalette } from '../src/workers/pipelines/palette'
import {
  analyzePerspectiveAndVP,
  applyPerspectiveCorrection,
} from '../src/workers/pipelines/perspective'
import { alignUserSketch } from '../src/workers/pipelines/sketchAlign'
import { analyzeAndTranslateWatercolor } from '../src/workers/pipelines/watercolor'

let cv: CV

beforeAll(async () => {
  const require = createRequire(import.meta.url)
  const raw = require('@techstark/opencv-js')
  cv = raw instanceof Promise || typeof raw?.then === 'function' ? await raw : raw
}, 30000)

function makeSyntheticBuildingRgba(w = 160, h = 120): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4
      // Sky at top, dark street at bottom, converging trapezoidal building in center
      const leftEdge = 40 - (y / h) * 14
      const rightEdge = 120 + (y / h) * 14
      if (y < 20) {
        buf[p] = 175; buf[p + 1] = 205; buf[p + 2] = 235; buf[p + 3] = 255
      } else if (x >= leftEdge && x <= rightEdge && y <= 100) {
        // Warm facade with darker window bands
        const isWindow = (y > 35 && y < 50) || (y > 62 && y < 78)
        const inCol = (x > 55 && x < 72) || (x > 88 && x < 105)
        if (isWindow && inCol) {
          buf[p] = 28; buf[p + 1] = 30; buf[p + 2] = 36; buf[p + 3] = 255
        } else {
          buf[p] = 212; buf[p + 1] = 186; buf[p + 2] = 148; buf[p + 3] = 255
        }
      } else {
        // Deep shadow street
        buf[p] = 24; buf[p + 1] = 24; buf[p + 2] = 28; buf[p + 3] = 255
      }
    }
  }
  return buf
}

describe('withMatScope memory guard', () => {
  it('deletes all tracked Mats even if callback throws', () => {
    let deletedCount = 0
    const fakeMat = () => ({
      delete: () => {
        deletedCount++
      },
    })
    expect(() =>
      withMatScope((track) => {
        track(fakeMat())
        track(fakeMat())
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(deletedCount).toBe(2)
  })
})

describe('OpenCV WASM pipelines', () => {
  it('detects building geometry and applies perspective correction', () => {
    const w = 160
    const h = 120
    const pixels = makeSyntheticBuildingRgba(w, h)

    withMatScope((track) => {
      const mat = rgbaBufferToMat(cv, track, pixels, w, h)
      const analysis = analyzePerspectiveAndVP(cv, mat)
      expect(analysis.vanishingAnalysis).toBeDefined()

      const corrected = track(
        applyPerspectiveCorrection(cv, mat, {
          straightenDeg: 3,
          autoVertical: false,
          verticalStrength: 80,
          manualVerticalMode: true,
          manualLines: [
            { p1: { x: 0.25, y: 0.2 }, p2: { x: 0.18, y: 0.85 } },
            { p1: { x: 0.75, y: 0.2 }, p2: { x: 0.82, y: 0.85 } },
          ],
          autoAnalysis: analysis,
        }),
      )
      expect(corrected.cols).toBe(w)
      expect(corrected.rows).toBe(h)
    })
  })

  it('detects vanishing point and horizonY from left and right converging street lines', () => {
    const w = 240
    const h = 180
    const pixels = new Uint8ClampedArray(w * h * 4).fill(235)
    for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255

    const drawLine = (x0: number, y0: number, x1: number, y1: number) => {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(x0 + ((x1 - x0) * s) / steps)
        const y = Math.round(y0 + ((y1 - y0) * s) / steps)
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const px = x + dx
            const py = y + dy
            if (px >= 0 && px < w && py >= 0 && py < h) {
              const p = (py * w + px) * 4
              pixels[p] = 25
              pixels[p + 1] = 25
              pixels[p + 2] = 25
            }
          }
        }
      }
    }

    // Converge toward center VP (120, 90): both left-sloping and right-sloping lines
    drawLine(10, 20, 100, 77)
    drawLine(10, 160, 100, 103)
    drawLine(230, 20, 140, 77)
    drawLine(230, 160, 140, 103)

    withMatScope((track) => {
      const mat = rgbaBufferToMat(cv, track, pixels, w, h)
      const analysis = analyzePerspectiveAndVP(cv, mat)
      expect(analysis.vanishingAnalysis.vanishingPoints.length).toBeGreaterThanOrEqual(1)
      const vp = analysis.vanishingAnalysis.vanishingPoints[0]
      expect(vp.x).toBeGreaterThan(0.4)
      expect(vp.x).toBeLessThan(0.6)
      expect(vp.y).toBeGreaterThan(0.4)
      expect(vp.y).toBeLessThan(0.6)
      expect(analysis.vanishingAnalysis.horizonY).not.toBeNull()
    })
  })

  it('inpaints a clutter mask cleanly via cv.inpaint(INPAINT_TELEA)', () => {
    const w = 80
    const h = 80
    const pixels = new Uint8ClampedArray(w * h * 4)
    const mask = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4
        const isWire = y >= 38 && y <= 40
        pixels[p] = isWire ? 10 : 180
        pixels[p + 1] = isWire ? 10 : 150
        pixels[p + 2] = isWire ? 10 : 120
        pixels[p + 3] = 255
        if (isWire) mask[y * w + x] = 255
      }
    }

    withMatScope((track) => {
      const mat = rgbaBufferToMat(cv, track, pixels, w, h)
      const out = track(applyInpaint(cv, mat, mask, 4))
      const centerIdx = (39 * w + 40) * 4
      // Dark wire pixel (10,10,10) should be filled in close to surrounding (180,150,120)
      expect(out.data[centerIdx]).toBeGreaterThan(120)
    })
  })

  it('extracts clean pen lines and contour lines without crashing', () => {
    const w = 160
    const h = 120
    const pixels = makeSyntheticBuildingRgba(w, h)

    withMatScope((track) => {
      const mat = rgbaBufferToMat(cv, track, pixels, w, h)
      const penOut = track(
        extractCleanPenLines(cv, mat, {
          lineMode: 'pen',
          massSimplifyView: false,
          simplification: 45,
          lineWeight: 55,
          inkColor: 'sepia',
          ghostPhoto: false,
          ghostOpacity: 20,
        }),
      )
      const contourOut = track(
        extractCleanPenLines(cv, mat, {
          lineMode: 'contour',
          massSimplifyView: false,
          simplification: 50,
          lineWeight: 50,
          inkColor: 'indigo',
          ghostPhoto: true,
          ghostOpacity: 25,
        }),
      )
      expect(penOut.cols).toBe(w)
      expect(contourOut.rows).toBe(h)
    })
  })

  it('diagnoses dark shadows, lifts Lab L, computes 100% zone stats, and extracts K-Means pigments', () => {
    const w = 160
    const h = 120
    const pixels = makeSyntheticBuildingRgba(w, h)

    withMatScope((track) => {
      const mat = rgbaBufferToMat(cv, track, pixels, w, h)
      const wc = analyzeAndTranslateWatercolor(cv, mat, {
        visionEnabled: true,
        shadowLift: 75,
        shadowTemp: 25,
        valuesStep: 0,
        showHighlightMask: false,
      })
      track(wc.rgbaMat)
      track(wc.translatedRgbMat)

      expect(wc.diagnosis.needsLift).toBe(true)
      expect(wc.diagnosis.darkRatio).toBeGreaterThan(0.2)

      const totalPct = wc.zoneStats.reduce((sum, z) => sum + z.pct, 0)
      expect(totalPct).toBe(100)

      // Dark bottom corner (10, 110) should be noticeably lifted from RGB 24
      const cornerIdx = (110 * w + 10) * 4
      expect(wc.rgbaMat.data[cornerIdx]).toBeGreaterThan(38)

      const pigments = extractWatercolorPalette(cv, wc.translatedRgbMat, 5)
      expect(pigments.length).toBeGreaterThanOrEqual(2)
      expect(pigments[0].primary.pigmentCode.length).toBeGreaterThan(0)
    })
  })

  it('aligns user sketch via 4-corner perspective and renders redline overlay', () => {
    const w = 120
    const h = 90
    const refPixels = makeSyntheticBuildingRgba(w, h)
    const skPixels = new Uint8ClampedArray(w * h * 4).fill(245)
    for (let x = 20; x < 100; x++) {
      const p = (45 * w + x) * 4
      skPixels[p] = 20; skPixels[p + 1] = 20; skPixels[p + 2] = 20; skPixels[p + 3] = 255
    }

    withMatScope((track) => {
      const refMat = rgbaBufferToMat(cv, track, refPixels, w, h)
      const skMat = rgbaBufferToMat(cv, track, skPixels, w, h)
      const aligned = alignUserSketch(cv, refMat, skMat, {
        alignMode: 'pins',
        corners: [
          { x: 0.05, y: 0.05 },
          { x: 0.95, y: 0.05 },
          { x: 0.95, y: 0.95 },
          { x: 0.05, y: 0.95 },
        ],
        compareMode: 'redline',
        opacity: 80,
      })
      track(aligned.rgbaMat)
      expect(aligned.rgbaMat.cols).toBe(w)
      expect(aligned.rgbaMat.rows).toBe(h)
    })
  })
})
