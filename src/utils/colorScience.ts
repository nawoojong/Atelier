import { WATERCOLOR_PIGMENTS, type WatercolorPigment } from '../constants/watercolorPigments'

export interface LabColor {
  L: number // 0..100
  a: number // ~-128..127
  b: number // ~-128..127
}

export interface PigmentMatch {
  extractedHex: string
  extractedRgb: [number, number, number]
  weightPct: number
  primary: WatercolorPigment
  secondary: WatercolorPigment | null
  deltaE: number
  mixGuide: string
}

function pivotRgb(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function pivotXyz(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116
}

/** Converts sRGB (0..255) to CIE Lab (D65 illuminant). */
export function rgbToLab(r: number, g: number, b: number): LabColor {
  const sr = pivotRgb(r)
  const sg = pivotRgb(g)
  const sb = pivotRgb(b)

  const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047
  const y = (sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750) / 1.00000
  const z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883

  const fx = pivotXyz(x)
  const fy = pivotXyz(y)
  const fz = pivotXyz(z)

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  }
}

export function deltaE76(c1: LabColor, c2: LabColor): number {
  const dL = c1.L - c2.L
  const da = c1.a - c2.a
  const db = c1.b - c2.b
  return Math.sqrt(dL * dL + da * da + db * db)
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

const PIGMENT_LAB_CACHE = WATERCOLOR_PIGMENTS.map((p) => ({
  pigment: p,
  lab: rgbToLab(p.rgb[0], p.rgb[1], p.rgb[2]),
}))

/**
 * Finds the best single pigment or 2-pigment mix in CIE Lab space for a target RGB color.
 * Watercolor artists mix complements (e.g. Ultramarine + Burnt Sienna for transparent gray)
 * rather than reaching for opaque black.
 */
export function matchWatercolorPigment(
  rgb: [number, number, number],
  weightPct: number,
): PigmentMatch {
  const targetLab = rgbToLab(rgb[0], rgb[1], rgb[2])

  let bestSingle = PIGMENT_LAB_CACHE[0]
  let bestSingleDist = Infinity

  for (const entry of PIGMENT_LAB_CACHE) {
    const d = deltaE76(targetLab, entry.lab)
    if (d < bestSingleDist) {
      bestSingleDist = d
      bestSingle = entry
    }
  }

  let bestPair: [WatercolorPigment, WatercolorPigment] | null = null
  let bestPairDist = bestSingleDist

  // Evaluate 70/30 and 50/50 subtractive-like linear mixes in Lab space
  for (let i = 0; i < PIGMENT_LAB_CACHE.length; i++) {
    for (let j = i + 1; j < PIGMENT_LAB_CACHE.length; j++) {
      const p1 = PIGMENT_LAB_CACHE[i]
      const p2 = PIGMENT_LAB_CACHE[j]
      for (const ratio of [0.5, 0.7, 0.3]) {
        const mixLab: LabColor = {
          L: p1.lab.L * ratio + p2.lab.L * (1 - ratio),
          a: p1.lab.a * ratio + p2.lab.a * (1 - ratio),
          b: p1.lab.b * ratio + p2.lab.b * (1 - ratio),
        }
        const d = deltaE76(targetLab, mixLab)
        // Prefer 2-pigment mix only when noticeably closer than single pigment
        if (d + 3.2 < bestPairDist) {
          bestPairDist = d
          bestPair = ratio >= 0.5 ? [p1.pigment, p2.pigment] : [p2.pigment, p1.pigment]
        }
      }
    }
  }

  const primary = bestPair ? bestPair[0] : bestSingle.pigment
  const secondary = bestPair ? bestPair[1] : null
  const finalDelta = bestPair ? bestPairDist : bestSingleDist

  let mixGuide = primary.role
  if (secondary) {
    if (
      (primary.id === 'ultramarine' && secondary.id === 'burnt-sienna') ||
      (primary.id === 'burnt-sienna' && secondary.id === 'ultramarine')
    ) {
      mixGuide = '투명한 어반 쿨그레이 · 건물 그림자 정석 혼색'
    } else if (targetLab.L > 72) {
      mixGuide = `물 비중 높여 맑은 Tea 워시 (${primary.nameKo} + ${secondary.nameKo})`
    } else if (targetLab.L < 38) {
      mixGuide = `물기 적게 진한 Honey 혼색 (${primary.nameKo} + ${secondary.nameKo})`
    } else {
      mixGuide = `${primary.nameKo} 바탕에 ${secondary.nameKo} 소량 조색`
    }
  } else if (targetLab.L > 75) {
    mixGuide = `물을 넉넉히 타서 맑게 깔기 · ${primary.role}`
  }

  return {
    extractedHex: rgbToHex(rgb[0], rgb[1], rgb[2]),
    extractedRgb: rgb,
    weightPct,
    primary,
    secondary,
    deltaE: Math.round(finalDelta * 10) / 10,
    mixGuide,
  }
}
