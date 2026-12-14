import { describe, expect, it } from 'vitest'
import { cropForRatio } from '../src/constants/paperRatios'
import { deltaE76, matchWatercolorPigment, rgbToLab } from '../src/utils/colorScience'
import {
  computeHomographyMatrix,
  computeVerticalRectificationQuad,
} from '../src/utils/homography'

describe('paperRatios & cropForRatio', () => {
  it('crops centered F4 / F6 (1.35:1) and Traveler 1:1 accurately', () => {
    const f4 = cropForRatio(2000, 1000, 'F4 / F6')
    expect(f4.width).toBeCloseTo(1350, 1)
    expect(f4.height).toBe(1000)
    expect(f4.x).toBeCloseTo(325, 1)

    const sq = cropForRatio(1600, 1200, 'Traveler 1:1')
    expect(sq.width).toBe(1200)
    expect(sq.height).toBe(1200)
    expect(sq.x).toBe(200)
  })

  it('respects cropOffset shift within bounds', () => {
    const leftShifted = cropForRatio(2000, 1000, 'Traveler 1:1', -1, 0)
    expect(leftShifted.x).toBe(0)
    const rightShifted = cropForRatio(2000, 1000, 'Traveler 1:1', 1, 0)
    expect(rightShifted.x).toBe(1000)
  })
})

describe('colorScience & pigment matching', () => {
  it('converts sRGB extremes cleanly to CIE Lab', () => {
    const black = rgbToLab(0, 0, 0)
    const white = rgbToLab(255, 255, 255)
    expect(black.L).toBeCloseTo(0, 1)
    expect(white.L).toBeCloseTo(100, 1)
    expect(deltaE76(black, white)).toBeGreaterThan(95)
  })

  it('matches Ultramarine Blue and Burnt Sienna accurately', () => {
    const blueMatch = matchWatercolorPigment([56, 86, 152], 30)
    expect(blueMatch.primary.id).toBe('ultramarine')
    expect(blueMatch.deltaE).toBeLessThan(2)

    const siennaMatch = matchWatercolorPigment([164, 92, 62], 25)
    expect(siennaMatch.primary.id).toBe('burnt-sienna')
    expect(siennaMatch.deltaE).toBeLessThan(2)
  })
})

describe('homography & vertical rectification math', () => {
  it('computes identity homography when src === dst', () => {
    const pts: [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]
    const H = computeHomographyMatrix(pts, pts)
    expect(H[0]).toBeCloseTo(1, 5)
    expect(H[4]).toBeCloseTo(1, 5)
    expect(H[8]).toBeCloseTo(1, 5)
    expect(H[1]).toBeCloseTo(0, 5)
  })

  it('straightens converging vertical edges to parallel x coordinates at 100% strength', () => {
    const quad = computeVerticalRectificationQuad(
      { p1: { x: 0.3, y: 0.2 }, p2: { x: 0.2, y: 0.8 } },
      { p1: { x: 0.7, y: 0.2 }, p2: { x: 0.8, y: 0.8 } },
      1,
    )
    // dst TL and BL share exact same x; dst TR and BR share exact same x
    expect(quad.dst[0].x).toBeCloseTo(quad.dst[3].x, 5)
    expect(quad.dst[1].x).toBeCloseTo(quad.dst[2].x, 5)
  })
})
