import type { CV, Mat } from '@techstark/opencv-js'
import type { ValueZoneStat, WatercolorDiagnosis } from '../../store/useAtelierStore'
import { withMatScope } from '../memoryGuard'

export interface WatercolorOptions {
  visionEnabled: boolean
  shadowLift: number // 0..100
  shadowTemp: number // 0 (cool blue-violet) .. 100 (warm gray)
  valuesStep: number // 0=composite, 1=Tea, 2=Milk, 3=Honey, 4=Highlight Warning
  showHighlightMask: boolean
}

export interface WatercolorResult {
  rgbaMat: Mat
  translatedRgbMat: Mat // kept for palette K-Means extraction (caller tracks/deletes)
  diagnosis: WatercolorDiagnosis
  zoneStats: ValueZoneStat[]
}

/**
 * Analyzes CIE Lab luminance histogram, applies transparent Watercolor Vision
 * (Shadow Lift + Transparent Shadow Tint + gentle bilateral wash smoothing),
 * and generates adaptive Paper White -> Tea -> Milk -> Honey 3-step value maps.
 */
export function analyzeAndTranslateWatercolor(
  cv: CV,
  rgbaMat: Mat,
  opts: WatercolorOptions,
): WatercolorResult {
  const width = rgbaMat.cols
  const height = rgbaMat.rows
  const totalPixels = width * height

  return withMatScope((track) => {
    const rgb = track(new cv.Mat())
    cv.cvtColor(rgbaMat, rgb, cv.COLOR_RGBA2RGB)

    const lab = track(new cv.Mat())
    cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab)

    // 1. Diagnose original CIE Lab L histogram (OpenCV 8U Lab: L_8u = L_std * 2.55)
    const labData = lab.data
    const hist = new Uint32Array(256)
    let sumL = 0
    let darkCount = 0

    for (let i = 0; i < totalPixels; i++) {
      const l8 = labData[i * 3]
      hist[l8]++
      sumL += l8
      if (l8 < 64) {
        // L_std < 25
        darkCount++
      }
    }

    const darkRatio = darkCount / Math.max(1, totalPixels)
    const avgL = (sumL / Math.max(1, totalPixels)) * (100 / 255)

    // Find 5th and 95th percentiles for contrast span
    let cum = 0
    let p5 = 0
    let foundP5 = false
    let p95 = 255
    for (let v = 0; v < 256; v++) {
      cum += hist[v]
      if (cum >= totalPixels * 0.05 && !foundP5) {
        p5 = v
        foundP5 = true
      }
      if (cum >= totalPixels * 0.95) {
        p95 = v
        break
      }
    }
    const contrastSpan = (p95 - p5) * (100 / 255)
    const needsLift = darkRatio >= 0.2 || contrastSpan >= 65

    const diagnosis: WatercolorDiagnosis = {
      darkRatio: Math.round(darkRatio * 1000) / 1000,
      avgL: Math.round(avgL * 10) / 10,
      contrastSpan: Math.round(contrastSpan * 10) / 10,
      needsLift,
    }

    // 2. Apply Watercolor Vision Shadow Lift + Transparent Shadow Tint
    const liftAmt = opts.visionEnabled ? Math.max(0, Math.min(1, opts.shadowLift / 100)) : 0
    const tempNorm = (opts.shadowTemp - 50) / 50 // -1 (cool blue-violet) .. +1 (warm gray/sepia)

    if (liftAmt > 0.01) {
      // Precompute 256-entry non-linear Shadow Lift LUT on L_8u
      const lLut = new Uint8Array(256)
      const floor8 = 32 * 2.55 + liftAmt * (13 * 2.55) // lift crushed blacks toward L_std 32..45
      for (let v = 0; v < 256; v++) {
        const norm = v / 255
        // Smooth gamma + black floor lift preserving bright paper whites
        const lifted = Math.pow(norm, 1 - liftAmt * 0.34) * 255
        const floorBlend = (1 - norm) * (1 - norm) * floor8 * liftAmt * 0.65
        lLut[v] = Math.min(252, Math.round(lifted + floorBlend * (1 - norm * 0.6)))
      }

      for (let i = 0; i < totalPixels; i++) {
        const idx = i * 3
        const origL = labData[idx]
        labData[idx] = lLut[origL]

        // Apply transparent shadow tint primarily to dark/mid-shadow pixels (L_8u < 140)
        if (origL < 145) {
          const shadowWeight = Math.pow((145 - origL) / 145, 1.3) * liftAmt
          if (tempNorm < 0) {
            // Cool Ultramarine + Alizarin blue-violet transparency
            const coolStrength = -tempNorm * shadowWeight
            labData[idx + 1] = Math.min(255, Math.max(0, Math.round(labData[idx + 1] + coolStrength * 7)))
            labData[idx + 2] = Math.min(255, Math.max(0, Math.round(labData[idx + 2] - coolStrength * 16)))
          } else {
            // Warm Burnt Sienna / Umber gray transparency
            const warmStrength = tempNorm * shadowWeight
            labData[idx + 1] = Math.min(255, Math.max(0, Math.round(labData[idx + 1] + warmStrength * 6)))
            labData[idx + 2] = Math.min(255, Math.max(0, Math.round(labData[idx + 2] + warmStrength * 10)))
          }
        }
      }
    }

    // Convert Lab -> RGB and apply soft wash smoothing
    const translatedRawRgb = track(new cv.Mat())
    cv.cvtColor(lab, translatedRawRgb, cv.COLOR_Lab2RGB)

    const translatedRgbMat = new cv.Mat()
    if (opts.visionEnabled) {
      cv.bilateralFilter(translatedRawRgb, translatedRgbMat, 7, 28, 28)
    } else {
      translatedRawRgb.copyTo(translatedRgbMat)
    }

    // 3. Tea -> Milk -> Honey Value Map using smoothed L channel & quantile thresholds
    const smoothLab = track(new cv.Mat())
    cv.cvtColor(translatedRgbMat, smoothLab, cv.COLOR_RGB2Lab)
    const channels = track(new cv.MatVector())
    cv.split(smoothLab, channels)
    const lChannel = track(channels.get(0))
    const blurredL = track(new cv.Mat())
    cv.GaussianBlur(lChannel, blurredL, new cv.Size(9, 9), 2.4)

    const blurredData = blurredL.data
    const lHist = new Uint32Array(256)
    for (let i = 0; i < totalPixels; i++) {
      lHist[blurredData[i]]++
    }

    // Quantile boundaries targeting watercolor structure:
    // Zone 3 Honey (darkest ~8%), Zone 2 Milk (~24%), Zone 1 Tea (~58%), Zone 0 Paper White (~10%)
    const findQuantile = (q: number): number => {
      const target = totalPixels * q
      let acc = 0
      for (let v = 0; v < 256; v++) {
        acc += lHist[v]
        if (acc >= target) return v
      }
      return 255
    }

    const tHoney = Math.max(24, Math.min(108, findQuantile(0.08)))
    const tMilk = Math.max(tHoney + 16, Math.min(168, findQuantile(0.32)))
    const tPaper = Math.max(tMilk + 22, Math.min(244, findQuantile(0.90)))

    const counts = [0, 0, 0, 0]
    const zoneMap = new Uint8Array(totalPixels)
    for (let i = 0; i < totalPixels; i++) {
      const l = blurredData[i]
      let z: 0 | 1 | 2 | 3
      if (l >= tPaper) z = 0
      else if (l >= tMilk) z = 1
      else if (l >= tHoney) z = 2
      else z = 3
      zoneMap[i] = z
      counts[z]++
    }

    const pct = (idx: number) => Math.round((counts[idx] / Math.max(1, totalPixels)) * 100)
    // Adjust sum cleanly to 100%
    const p0 = pct(0)
    const p2 = pct(2)
    const p3 = pct(3)
    const p1 = Math.max(0, 100 - p0 - p2 - p3)

    const zoneStats: ValueZoneStat[] = [
      { zone: 0, label: 'Paper white', ko: '종이 여백', pct: p0, color: '#f8f5ec', detail: '칠하지 말고 남겨둘 하이라이트' },
      { zone: 1, label: 'Tea', ko: '차 농도', pct: p1, color: '#d9c6a1', detail: '물 90% 맑은 1차 밑색' },
      { zone: 2, label: 'Milk', ko: '우유 농도', pct: p2, color: '#a58768', detail: '중간 톤과 큰 그림자 양감' },
      { zone: 3, label: 'Honey', ko: '꿀 농도', pct: p3, color: '#514238', detail: '물기 적은 마지막 악센트' },
    ]

    // 4. Render output RGBA based on valuesStep + showHighlightMask
    const outRgbaMat = new cv.Mat(height, width, cv.CV_8UC4)
    const out = outRgbaMat.data
    const srcRgb = translatedRgbMat.data
    const highlightOverlay = opts.showHighlightMask || opts.valuesStep === 4

    for (let i = 0; i < totalPixels; i++) {
      const p4 = i * 4
      const p3Idx = i * 3
      const z = zoneMap[i]
      let r = srcRgb[p3Idx]
      let g = srcRgb[p3Idx + 1]
      let b = srcRgb[p3Idx + 2]

      if (opts.valuesStep === 1) {
        // Step 1: Paint Tea everywhere EXCEPT Paper White (Zone 0)
        if (z === 0) {
          r = 251; g = 249; b = 243
        } else {
          // Soft luminous Tea wash retaining gentle local hue
          r = Math.round(r * 0.35 + 225 * 0.65)
          g = Math.round(g * 0.35 + 206 * 0.65)
          b = Math.round(b * 0.35 + 172 * 0.65)
        }
      } else if (opts.valuesStep === 2) {
        // Step 2: Tea base already down, focus on Milk shapes (Zone 2 & 3)
        if (z === 0) {
          r = 251; g = 249; b = 243
        } else if (z === 1) {
          r = Math.round(r * 0.25 + 236 * 0.75)
          g = Math.round(g * 0.25 + 226 * 0.75)
          b = Math.round(b * 0.25 + 206 * 0.75)
        } else {
          // Rich Milk mid-shadow wash
          r = Math.round(r * 0.55 + 158 * 0.45)
          g = Math.round(g * 0.55 + 132 * 0.45)
          b = Math.round(b * 0.55 + 106 * 0.45)
        }
      } else if (opts.valuesStep === 3) {
        // Step 3: Fade light & mid tones, highlight crisp Honey accents (Zone 3)
        if (z === 3) {
          r = Math.round(r * 0.55 + 64 * 0.45)
          g = Math.round(g * 0.55 + 50 * 0.45)
          b = Math.round(b * 0.55 + 42 * 0.45)
        } else {
          r = Math.round(r * 0.25 + 242 * 0.75)
          g = Math.round(g * 0.25 + 239 * 0.75)
          b = Math.round(b * 0.25 + 231 * 0.75)
        }
      }

      if (highlightOverlay && z === 0) {
        // Neon magenta Paper-White reservation warning overlay
        r = Math.round(r * 0.3 + 238 * 0.7)
        g = Math.round(g * 0.3 + 78 * 0.7)
        b = Math.round(b * 0.3 + 166 * 0.7)
      }

      out[p4] = r
      out[p4 + 1] = g
      out[p4 + 2] = b
      out[p4 + 3] = 255
    }

    return {
      rgbaMat: outRgbaMat,
      translatedRgbMat,
      diagnosis,
      zoneStats,
    }
  })
}
