/// <reference lib="webworker" />
import type { CV, Mat } from '@techstark/opencv-js'
import type {
  CompareMode,
  InkColor,
  LineMode,
  Mode,
  SketchAlignMode,
  ValueZoneStat,
  WatercolorDiagnosis,
} from '../store/useAtelierStore'
import type { PigmentMatch } from '../utils/colorScience'
import type { LineSegment, Point2D, VanishingAnalysis } from '../utils/homography'
import { getCv } from './cvLoader'
import { matToRgbaBuffer, rgbaBufferToMat, withMatScope } from './memoryGuard'
import { applyInpaint } from './pipelines/inpaint'
import { extractCleanPenLines } from './pipelines/lineArt'
import { extractWatercolorPalette } from './pipelines/palette'
import {
  analyzePerspectiveAndVP,
  applyPerspectiveCorrection,
  type AutoPerspectiveResult,
} from './pipelines/perspective'
import { alignUserSketch } from './pipelines/sketchAlign'
import { analyzeAndTranslateWatercolor } from './pipelines/watercolor'

export interface WorkerPipelineParams {
  // Frame
  straightenDeg: number
  autoVertical: boolean
  verticalStrength: number
  manualVerticalMode: boolean
  manualLines: [LineSegment, LineSegment]
  // Line
  lineMode: LineMode
  massSimplifyView: boolean
  simplification: number
  lineWeight: number
  inkColor: InkColor
  ghostPhoto: boolean
  ghostOpacity: number
  // Color
  visionEnabled: boolean
  shadowLift: number
  shadowTemp: number
  valuesStep: number
  showHighlightMask: boolean
  // Review
  compareMode: CompareMode
  compareOpacity: number
  sketchAlignMode: SketchAlignMode
  sketchCorners: [Point2D, Point2D, Point2D, Point2D]
}

export type WorkerRequest =
  | { type: 'init' }
  | {
      type: 'setBaseImage'
      id: number
      pixels: ArrayBuffer
      width: number
      height: number
    }
  | {
      type: 'setSketchImage'
      id: number
      pixels: ArrayBuffer | null
      width: number
      height: number
    }
  | {
      type: 'inpaint'
      id: number
      mask: ArrayBuffer
      width: number
      height: number
      radius: number
    }
  | { type: 'undoInpaint'; id: number }
  | { type: 'redoInpaint'; id: number }
  | {
      type: 'process'
      id: number
      mode: Mode
      params: WorkerPipelineParams
    }
  | {
      type: 'exportBundle'
      id: number
      mode: Mode
      exportTarget: 'single' | 'sheet'
      pixels: ArrayBuffer
      width: number
      height: number
      params: WorkerPipelineParams
    }

export type WorkerResponse =
  | { type: 'status'; status: 'loading' | 'ready' | 'error'; message: string }
  | {
      type: 'result'
      id: number
      mode: Mode
      pixels: ArrayBuffer
      width: number
      height: number
      vanishingAnalysis?: VanishingAnalysis | null
      diagnosis?: WatercolorDiagnosis | null
      zoneStats?: ValueZoneStat[]
      pigments?: PigmentMatch[]
      sketchMatchCount?: number
    }
  | {
      type: 'baseUpdated'
      id: number
      pixels: ArrayBuffer
      width: number
      height: number
      version: number
      undoCount: number
      redoCount: number
      vanishingAnalysis: VanishingAnalysis | null
    }
  | {
      type: 'exportBundleResult'
      id: number
      width: number
      height: number
      singlePixels?: ArrayBuffer
      framedPixels: ArrayBuffer
      linePixels: ArrayBuffer
      valueMapPixels: ArrayBuffer
      watercolorPixels: ArrayBuffer
      vanishingAnalysis: VanishingAnalysis | null
      zoneStats: ValueZoneStat[]
      pigments: PigmentMatch[]
    }
  | { type: 'error'; id?: number; message: string }

const scope = self as DedicatedWorkerGlobalScope

interface CachedImage {
  pixels: Uint8ClampedArray
  width: number
  height: number
}

let baseImage: CachedImage | null = null
let sketchImage: CachedImage | null = null
let undoStack: CachedImage[] = []
let redoStack: CachedImage[] = []
let inpaintVersion = 0
let cachedAutoPerspective: AutoPerspectiveResult | null = null
let cachedPaletteKey = ''
let cachedPigments: PigmentMatch[] = []

function cloneCached(img: CachedImage): CachedImage {
  return { pixels: img.pixels.slice(), width: img.width, height: img.height }
}

async function ensureCv(): Promise<CV> {
  try {
    const cv = await getCv()
    return cv
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'OpenCV WASM 로드 실패'
    scope.postMessage({ type: 'status', status: 'error', message: msg } satisfies WorkerResponse)
    throw err
  }
}

function buildPerspectiveMat(
  cv: CV,
  track: <M extends { delete(): void }>(m: M) => M,
  source: CachedImage,
  params: WorkerPipelineParams,
): Mat {
  const raw = rgbaBufferToMat(cv, track, source.pixels, source.width, source.height)
  const corrected = track(
    applyPerspectiveCorrection(cv, raw, {
      straightenDeg: params.straightenDeg,
      autoVertical: params.autoVertical,
      verticalStrength: params.verticalStrength,
      manualVerticalMode: params.manualVerticalMode,
      manualLines: params.manualLines,
      autoAnalysis: cachedAutoPerspective,
    }),
  )
  return corrected
}

// Kick off WASM loading right away when worker spawns
scope.postMessage({
  type: 'status',
  status: 'loading',
  message: 'OpenCV.js 비전 엔진 로딩 중…',
} satisfies WorkerResponse)

ensureCv()
  .then(() => {
    scope.postMessage({
      type: 'status',
      status: 'ready',
      message: 'OpenCV.js WASM 준비 완료',
    } satisfies WorkerResponse)
  })
  .catch(() => {
    // Error status already posted in ensureCv
  })

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data

  if (msg.type === 'init') {
    await ensureCv()
    return
  }

  try {
    const cv = await ensureCv()

    if (msg.type === 'setBaseImage') {
      baseImage = {
        pixels: new Uint8ClampedArray(msg.pixels),
        width: msg.width,
        height: msg.height,
      }
      undoStack = []
      redoStack = []
      inpaintVersion = 0
      cachedPaletteKey = ''
      cachedPigments = []

      withMatScope((track) => {
        const mat = rgbaBufferToMat(cv, track, baseImage!.pixels, msg.width, msg.height)
        cachedAutoPerspective = analyzePerspectiveAndVP(cv, mat)
      })

      scope.postMessage(
        {
          type: 'baseUpdated',
          id: msg.id,
          pixels: baseImage.pixels.slice().buffer,
          width: msg.width,
          height: msg.height,
          version: inpaintVersion,
          undoCount: 0,
          redoCount: 0,
          vanishingAnalysis: cachedAutoPerspective?.vanishingAnalysis ?? null,
        } satisfies WorkerResponse,
      )
      return
    }

    if (msg.type === 'setSketchImage') {
      sketchImage = msg.pixels
        ? {
            pixels: new Uint8ClampedArray(msg.pixels),
            width: msg.width,
            height: msg.height,
          }
        : null
      return
    }

    if (msg.type === 'inpaint') {
      if (!baseImage) return
      undoStack.push(cloneCached(baseImage))
      if (undoStack.length > 12) undoStack.shift()
      redoStack = []

      const maskBytes = new Uint8Array(msg.mask)
      const updatedBuffer = withMatScope((track) => {
        const mat = rgbaBufferToMat(cv, track, baseImage!.pixels, baseImage!.width, baseImage!.height)
        const inpainted = track(applyInpaint(cv, mat, maskBytes, msg.radius))
        cachedAutoPerspective = analyzePerspectiveAndVP(cv, inpainted)
        return matToRgbaBuffer(cv, track, inpainted)
      })

      baseImage = {
        pixels: new Uint8ClampedArray(updatedBuffer),
        width: baseImage.width,
        height: baseImage.height,
      }
      inpaintVersion++
      cachedPaletteKey = ''

      const outCopy = baseImage.pixels.slice().buffer
      scope.postMessage(
        {
          type: 'baseUpdated',
          id: msg.id,
          pixels: outCopy,
          width: baseImage.width,
          height: baseImage.height,
          version: inpaintVersion,
          undoCount: undoStack.length,
          redoCount: redoStack.length,
          vanishingAnalysis: cachedAutoPerspective?.vanishingAnalysis ?? null,
        } satisfies WorkerResponse,
        [outCopy],
      )
      return
    }

    if (msg.type === 'undoInpaint') {
      const prev = undoStack.pop()
      if (!prev || !baseImage) return
      redoStack.push(cloneCached(baseImage))
      baseImage = prev
      inpaintVersion++
      cachedPaletteKey = ''

      withMatScope((track) => {
        const mat = rgbaBufferToMat(cv, track, baseImage!.pixels, baseImage!.width, baseImage!.height)
        cachedAutoPerspective = analyzePerspectiveAndVP(cv, mat)
      })

      const outCopy = baseImage.pixels.slice().buffer
      scope.postMessage(
        {
          type: 'baseUpdated',
          id: msg.id,
          pixels: outCopy,
          width: baseImage.width,
          height: baseImage.height,
          version: inpaintVersion,
          undoCount: undoStack.length,
          redoCount: redoStack.length,
          vanishingAnalysis: cachedAutoPerspective?.vanishingAnalysis ?? null,
        } satisfies WorkerResponse,
        [outCopy],
      )
      return
    }

    if (msg.type === 'redoInpaint') {
      const next = redoStack.pop()
      if (!next || !baseImage) return
      undoStack.push(cloneCached(baseImage))
      baseImage = next
      inpaintVersion++
      cachedPaletteKey = ''

      withMatScope((track) => {
        const mat = rgbaBufferToMat(cv, track, baseImage!.pixels, baseImage!.width, baseImage!.height)
        cachedAutoPerspective = analyzePerspectiveAndVP(cv, mat)
      })

      const outCopy = baseImage.pixels.slice().buffer
      scope.postMessage(
        {
          type: 'baseUpdated',
          id: msg.id,
          pixels: outCopy,
          width: baseImage.width,
          height: baseImage.height,
          version: inpaintVersion,
          undoCount: undoStack.length,
          redoCount: redoStack.length,
          vanishingAnalysis: cachedAutoPerspective?.vanishingAnalysis ?? null,
        } satisfies WorkerResponse,
        [outCopy],
      )
      return
    }

    if (msg.type === 'process') {
      if (!baseImage) return
      const { id, mode, params } = msg

      const payload = withMatScope((track) => {
        const framed = buildPerspectiveMat(cv, track, baseImage!, params)
        const w = framed.cols
        const h = framed.rows

        let vanishingAnalysis = cachedAutoPerspective?.vanishingAnalysis ?? null
        if (
          mode === 'frame' &&
          (Math.abs(params.straightenDeg) > 0.05 ||
            params.autoVertical ||
            params.manualVerticalMode)
        ) {
          vanishingAnalysis = analyzePerspectiveAndVP(cv, framed).vanishingAnalysis
        }

        if (mode === 'frame') {
          const pixels = matToRgbaBuffer(cv, track, framed)
          return { pixels, width: w, height: h, vanishingAnalysis }
        }

        if (mode === 'line') {
          const lineMat = track(
            extractCleanPenLines(cv, framed, {
              lineMode: params.lineMode,
              massSimplifyView: params.massSimplifyView,
              simplification: params.simplification,
              lineWeight: params.lineWeight,
              inkColor: params.inkColor,
              ghostPhoto: params.ghostPhoto,
              ghostOpacity: params.ghostOpacity,
            }),
          )
          const pixels = matToRgbaBuffer(cv, track, lineMat)
          return { pixels, width: w, height: h, vanishingAnalysis }
        }

        if (mode === 'color') {
          const wc = analyzeAndTranslateWatercolor(cv, framed, {
            visionEnabled: params.visionEnabled,
            shadowLift: params.shadowLift,
            shadowTemp: params.shadowTemp,
            valuesStep: params.valuesStep,
            showHighlightMask: params.showHighlightMask,
          })
          track(wc.rgbaMat)
          track(wc.translatedRgbMat)

          const paletteKey = `${inpaintVersion}:${params.visionEnabled}:${params.shadowLift}:${params.shadowTemp}:${params.straightenDeg}:${params.autoVertical}:${params.verticalStrength}:${params.manualVerticalMode}`
          if (paletteKey !== cachedPaletteKey || cachedPigments.length === 0) {
            cachedPigments = extractWatercolorPalette(cv, wc.translatedRgbMat, 6)
            cachedPaletteKey = paletteKey
          }

          const pixels = matToRgbaBuffer(cv, track, wc.rgbaMat)
          return {
            pixels,
            width: w,
            height: h,
            vanishingAnalysis,
            diagnosis: wc.diagnosis,
            zoneStats: wc.zoneStats,
            pigments: cachedPigments,
          }
        }

        // mode === 'review'
        if (sketchImage) {
          const skMat = rgbaBufferToMat(cv, track, sketchImage.pixels, sketchImage.width, sketchImage.height)
          const aligned = alignUserSketch(cv, framed, skMat, {
            alignMode: params.sketchAlignMode,
            corners: params.sketchCorners,
            compareMode: params.compareMode,
            opacity: params.compareOpacity,
          })
          track(aligned.rgbaMat)
          const pixels = matToRgbaBuffer(cv, track, aligned.rgbaMat)
          return {
            pixels,
            width: w,
            height: h,
            vanishingAnalysis,
            sketchMatchCount: aligned.matchCount,
          }
        }

        // No second sketch uploaded yet: show Watercolor Vision / Redline preview for review comparison
        if (params.compareMode === 'redline') {
          const lineMat = track(
            extractCleanPenLines(cv, framed, {
              lineMode: params.lineMode,
              massSimplifyView: false,
              simplification: params.simplification,
              lineWeight: params.lineWeight,
              inkColor: 'charcoal',
              ghostPhoto: false,
              ghostOpacity: 0,
            }),
          )
          // Overlay extracted pen strokes as crisp redline over framed photo
          const out = track(framed.clone())
          const outD = out.data
          const lineD = lineMat.data
          const alpha = Math.max(0.35, params.compareOpacity / 100)
          for (let i = 0; i < w * h; i++) {
            const p = i * 4
            const darkness = Math.max(0, (240 - lineD[p]) / 210) * alpha
            outD[p] = Math.round(outD[p] * (1 - darkness) + 224 * darkness)
            outD[p + 1] = Math.round(outD[p + 1] * (1 - darkness) + 54 * darkness)
            outD[p + 2] = Math.round(outD[p + 2] * (1 - darkness) + 46 * darkness)
          }
          return { pixels: matToRgbaBuffer(cv, track, out), width: w, height: h, vanishingAnalysis }
        }

        const wc = analyzeAndTranslateWatercolor(cv, framed, {
          visionEnabled: params.visionEnabled,
          shadowLift: params.shadowLift,
          shadowTemp: params.shadowTemp,
          valuesStep: 0,
          showHighlightMask: false,
        })
        track(wc.rgbaMat)
        track(wc.translatedRgbMat)
        return {
          pixels: matToRgbaBuffer(cv, track, wc.rgbaMat),
          width: w,
          height: h,
          vanishingAnalysis,
        }
      })

      scope.postMessage(
        {
          type: 'result',
          id,
          mode,
          pixels: payload.pixels,
          width: payload.width,
          height: payload.height,
          vanishingAnalysis: payload.vanishingAnalysis,
          diagnosis: payload.diagnosis,
          zoneStats: payload.zoneStats,
          pigments: payload.pigments,
          sketchMatchCount: payload.sketchMatchCount,
        } satisfies WorkerResponse,
        [payload.pixels],
      )
      return
    }

    if (msg.type === 'exportBundle') {
      const { id, mode: exportMode, exportTarget, pixels, width, height, params } = msg
      const bundle = withMatScope((track) => {
        const raw = rgbaBufferToMat(cv, track, pixels, width, height)
        const autoAnalysis = analyzePerspectiveAndVP(cv, raw)
        const framed = track(
          applyPerspectiveCorrection(cv, raw, {
            straightenDeg: params.straightenDeg,
            autoVertical: params.autoVertical,
            verticalStrength: params.verticalStrength,
            manualVerticalMode: params.manualVerticalMode,
            manualLines: params.manualLines,
            autoAnalysis,
          }),
        )
        const framedVP = analyzePerspectiveAndVP(cv, framed).vanishingAnalysis

        const lineMat = track(
          extractCleanPenLines(cv, framed, {
            lineMode: params.lineMode,
            massSimplifyView: false,
            simplification: params.simplification,
            lineWeight: params.lineWeight,
            inkColor: params.inkColor,
            ghostPhoto: false,
            ghostOpacity: 0,
          }),
        )

        const valueMapWc = analyzeAndTranslateWatercolor(cv, framed, {
          visionEnabled: params.visionEnabled,
          shadowLift: params.shadowLift,
          shadowTemp: params.shadowTemp,
          valuesStep: 2, // Clear 3-step separation view for lesson sheet
          showHighlightMask: false,
        })
        track(valueMapWc.rgbaMat)
        track(valueMapWc.translatedRgbMat)

        const fullWc = analyzeAndTranslateWatercolor(cv, framed, {
          visionEnabled: params.visionEnabled,
          shadowLift: params.shadowLift,
          shadowTemp: params.shadowTemp,
          valuesStep: 0,
          showHighlightMask: false,
        })
        track(fullWc.rgbaMat)
        track(fullWc.translatedRgbMat)

        const pigments = extractWatercolorPalette(cv, fullWc.translatedRgbMat, 6)

        let singlePixels: ArrayBuffer | undefined
        if (exportTarget === 'single') {
          if (exportMode === 'frame') {
            singlePixels = matToRgbaBuffer(cv, track, framed)
          } else if (exportMode === 'line') {
            const activeLine = track(
              extractCleanPenLines(cv, framed, {
                lineMode: params.lineMode,
                massSimplifyView: params.massSimplifyView,
                simplification: params.simplification,
                lineWeight: params.lineWeight,
                inkColor: params.inkColor,
                ghostPhoto: params.ghostPhoto,
                ghostOpacity: params.ghostOpacity,
              }),
            )
            singlePixels = matToRgbaBuffer(cv, track, activeLine)
          } else if (exportMode === 'color') {
            const activeWc = analyzeAndTranslateWatercolor(cv, framed, {
              visionEnabled: params.visionEnabled,
              shadowLift: params.shadowLift,
              shadowTemp: params.shadowTemp,
              valuesStep: params.valuesStep,
              showHighlightMask: params.showHighlightMask,
            })
            track(activeWc.rgbaMat)
            track(activeWc.translatedRgbMat)
            singlePixels = matToRgbaBuffer(cv, track, activeWc.rgbaMat)
          } else {
            // review mode
            if (sketchImage) {
              const skMat = rgbaBufferToMat(cv, track, sketchImage.pixels, sketchImage.width, sketchImage.height)
              const aligned = alignUserSketch(cv, framed, skMat, {
                alignMode: params.sketchAlignMode,
                corners: params.sketchCorners,
                compareMode: params.compareMode,
                opacity: params.compareOpacity,
              })
              track(aligned.rgbaMat)
              singlePixels = matToRgbaBuffer(cv, track, aligned.rgbaMat)
            } else if (params.compareMode === 'redline') {
              const out = track(framed.clone())
              const outD = out.data
              const lineD = lineMat.data
              const alpha = Math.max(0.35, params.compareOpacity / 100)
              for (let i = 0; i < framed.cols * framed.rows; i++) {
                const p = i * 4
                const darkness = Math.max(0, (240 - lineD[p]) / 210) * alpha
                outD[p] = Math.round(outD[p] * (1 - darkness) + 224 * darkness)
                outD[p + 1] = Math.round(outD[p + 1] * (1 - darkness) + 54 * darkness)
                outD[p + 2] = Math.round(outD[p + 2] * (1 - darkness) + 46 * darkness)
              }
              singlePixels = matToRgbaBuffer(cv, track, out)
            } else {
              singlePixels = matToRgbaBuffer(cv, track, fullWc.rgbaMat)
            }
          }
        }

        return {
          width: framed.cols,
          height: framed.rows,
          singlePixels,
          framedPixels: matToRgbaBuffer(cv, track, framed),
          linePixels: matToRgbaBuffer(cv, track, lineMat),
          valueMapPixels: matToRgbaBuffer(cv, track, valueMapWc.rgbaMat),
          watercolorPixels: matToRgbaBuffer(cv, track, fullWc.rgbaMat),
          vanishingAnalysis: framedVP,
          zoneStats: fullWc.zoneStats,
          pigments,
        }
      })

      const transfers: Transferable[] = [
        bundle.framedPixels,
        bundle.linePixels,
        bundle.valueMapPixels,
        bundle.watercolorPixels,
      ]
      if (bundle.singlePixels) transfers.push(bundle.singlePixels)

      scope.postMessage(
        {
          type: 'exportBundleResult',
          id,
          ...bundle,
        } satisfies WorkerResponse,
        transfers,
      )
    }
  } catch (err) {
    scope.postMessage({
      type: 'error',
      id: 'id' in msg ? msg.id : undefined,
      message: err instanceof Error ? err.message : '이미지 처리 중 오류가 발생했습니다.',
    } satisfies WorkerResponse)
  }
}

export {}
