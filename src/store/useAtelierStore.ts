import { create } from 'zustand'
import type { PigmentMatch } from '../utils/colorScience'
import {
  DEFAULT_SKETCH_CORNERS,
  type LineSegment,
  type Point2D,
  type VanishingAnalysis,
} from '../utils/homography'

export type Mode = 'frame' | 'line' | 'color' | 'review'
export type ThemeMode = 'dark' | 'light'
export type GuideType = 'none' | 'thirds' | 'fold' | 'reference'
export type LineMode = 'pen' | 'contour'
export type InkColor = 'sepia' | 'charcoal' | 'indigo' | 'walnut'
export type CompareMode = 'curtain' | 'overlay' | 'redline'
export type SketchAlignMode = 'auto' | 'pins'
export type WorkerStatus = 'loading' | 'ready' | 'fallback' | 'error'

export interface ImageState {
  url: string
  name: string
  width: number
  height: number
}

export interface WatercolorDiagnosis {
  darkRatio: number // 0..1
  avgL: number // 0..100
  contrastSpan: number
  needsLift: boolean
}

export interface ValueZoneStat {
  zone: 0 | 1 | 2 | 3
  label: string
  ko: string
  pct: number
  color: string
  detail: string
}

export const DEFAULT_ZONES: ValueZoneStat[] = [
  { zone: 0, label: 'Paper white', ko: '종이 여백', pct: 10, color: '#f8f5ec', detail: '칠하지 말고 남겨둘 하이라이트' },
  { zone: 1, label: 'Tea', ko: '차 농도', pct: 58, color: '#d9c6a1', detail: '물 90% 맑은 1차 밑색' },
  { zone: 2, label: 'Milk', ko: '우유 농도', pct: 24, color: '#a58768', detail: '중간 톤과 큰 그림자 양감' },
  { zone: 3, label: 'Honey', ko: '꿀 농도', pct: 8, color: '#514238', detail: '물기 적은 마지막 악센트' },
]

export interface AtelierStore {
  // App & Theme
  theme: ThemeMode
  workerStatus: WorkerStatus
  workerMessage: string
  errorBanner: string | null
  mode: Mode

  // Primary Photo
  image: ImageState | null
  sketchImage: ImageState | null

  // Viewport
  zoom: number
  pan: Point2D
  splitEnabled: boolean
  split: number
  originalHold: boolean

  // Mode 1: Frame & Perspective
  paperRatio: string
  cropOffset: Point2D
  straightenDeg: number
  guide: GuideType
  showGuides: boolean
  refLines: Point2D // normalized x (vertical line), y (horizontal eye-level)
  autoVertical: boolean
  verticalStrength: number
  manualVerticalMode: boolean
  manualLines: [LineSegment, LineSegment]
  showHorizonVP: boolean
  vanishingAnalysis: VanishingAnalysis | null
  inpaintMode: boolean
  brushSize: number
  inpaintVersion: number
  inpaintUndoCount: number
  inpaintRedoCount: number

  // Mode 2: Line & Mass
  lineMode: LineMode
  massSimplifyView: boolean
  simplification: number
  lineWeight: number
  inkColor: InkColor
  ghostPhoto: boolean
  ghostOpacity: number

  // Mode 3: Watercolor Vision & Value
  visionEnabled: boolean
  shadowLift: number
  shadowTemp: number // 0 (cool blue-violet) .. 100 (warm gray)
  valuesStep: number // 0=all, 1=Tea, 2=Milk, 3=Honey, 4=Highlight Mask
  showHighlightMask: boolean
  diagnosis: WatercolorDiagnosis | null
  zoneStats: ValueZoneStat[]
  pigments: PigmentMatch[]

  // Mode 4: Review & Educator Sheet
  compareMode: CompareMode
  compareOpacity: number
  sketchAlignMode: SketchAlignMode
  sketchCorners: [Point2D, Point2D, Point2D, Point2D]
  sketchMatchCount: number
  lessonNotes: string

  // Actions
  setTheme: (theme: ThemeMode) => void
  setWorkerStatus: (status: WorkerStatus, message?: string) => void
  setErrorBanner: (message: string | null) => void
  setMode: (mode: Mode) => void
  setImage: (image: ImageState | null) => void
  setSketchImage: (image: ImageState | null) => void
  setZoom: (zoom: number) => void
  setPan: (pan: Point2D) => void
  setSplitEnabled: (enabled: boolean) => void
  setSplit: (split: number) => void
  setOriginalHold: (hold: boolean) => void
  setPaperRatio: (ratio: string) => void
  setCropOffset: (offset: Point2D) => void
  setStraightenDeg: (deg: number) => void
  setGuide: (guide: GuideType) => void
  setShowGuides: (show: boolean) => void
  setRefLines: (lines: Point2D) => void
  setAutoVertical: (enabled: boolean) => void
  setVerticalStrength: (val: number) => void
  setManualVerticalMode: (enabled: boolean) => void
  setManualLines: (lines: [LineSegment, LineSegment]) => void
  setShowHorizonVP: (show: boolean) => void
  setVanishingAnalysis: (analysis: VanishingAnalysis | null) => void
  setInpaintMode: (enabled: boolean) => void
  setBrushSize: (size: number) => void
  setInpaintHistory: (version: number, undoCount: number, redoCount: number) => void
  setLineMode: (mode: LineMode) => void
  setMassSimplifyView: (enabled: boolean) => void
  setSimplification: (val: number) => void
  setLineWeight: (val: number) => void
  setInkColor: (color: InkColor) => void
  setGhostPhoto: (enabled: boolean) => void
  setGhostOpacity: (val: number) => void
  setVisionEnabled: (enabled: boolean) => void
  setShadowLift: (val: number) => void
  setShadowTemp: (val: number) => void
  setValuesStep: (step: number) => void
  setShowHighlightMask: (show: boolean) => void
  setAnalysisResults: (payload: {
    diagnosis?: WatercolorDiagnosis | null
    zoneStats?: ValueZoneStat[]
    pigments?: PigmentMatch[]
    vanishingAnalysis?: VanishingAnalysis | null
  }) => void
  setCompareMode: (mode: CompareMode) => void
  setCompareOpacity: (val: number) => void
  setSketchAlignMode: (mode: SketchAlignMode) => void
  setSketchCorners: (corners: [Point2D, Point2D, Point2D, Point2D]) => void
  setSketchMatchCount: (count: number) => void
  setLessonNotes: (notes: string) => void
  resetModeParameters: () => void
}

const PREF_STORAGE_KEY = 'atelier_preferences_v2'

function loadPersistedPrefs(): Partial<{
  theme: ThemeMode
  paperRatio: string
  inkColor: InkColor
  lessonNotes: string
}> {
  try {
    const raw = localStorage.getItem(PREF_STORAGE_KEY)
    if (!raw) return {}
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

function savePersistedPrefs(patch: Record<string, unknown>) {
  try {
    const current = loadPersistedPrefs()
    localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify({ ...current, ...patch }))
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

const initialPrefs = typeof window !== 'undefined' ? loadPersistedPrefs() : {}

export const DEFAULT_MANUAL_LINES: [LineSegment, LineSegment] = [
  { p1: { x: 0.24, y: 0.16 }, p2: { x: 0.21, y: 0.84 } },
  { p1: { x: 0.76, y: 0.16 }, p2: { x: 0.79, y: 0.84 } },
]

export const useAtelierStore = create<AtelierStore>((set) => ({
  theme: initialPrefs.theme ?? 'dark',
  workerStatus: 'loading',
  workerMessage: 'OpenCV.js 비전 엔진 준비 중…',
  errorBanner: null,
  mode: 'frame',

  image: null,
  sketchImage: null,

  zoom: 1,
  pan: { x: 0, y: 0 },
  splitEnabled: false,
  split: 50,
  originalHold: false,

  paperRatio: initialPrefs.paperRatio ?? 'Free',
  cropOffset: { x: 0, y: 0 },
  straightenDeg: 0,
  guide: 'thirds',
  showGuides: true,
  refLines: { x: 0.5, y: 0.52 },
  autoVertical: false,
  verticalStrength: 72,
  manualVerticalMode: false,
  manualLines: DEFAULT_MANUAL_LINES,
  showHorizonVP: true,
  vanishingAnalysis: null,
  inpaintMode: false,
  brushSize: 22,
  inpaintVersion: 0,
  inpaintUndoCount: 0,
  inpaintRedoCount: 0,

  lineMode: 'pen',
  massSimplifyView: false,
  simplification: 45,
  lineWeight: 50,
  inkColor: initialPrefs.inkColor ?? 'sepia',
  ghostPhoto: false,
  ghostOpacity: 24,

  visionEnabled: true,
  shadowLift: 62,
  shadowTemp: 32, // cool blue-violet leans left
  valuesStep: 0,
  showHighlightMask: false,
  diagnosis: null,
  zoneStats: DEFAULT_ZONES,
  pigments: [],

  compareMode: 'curtain',
  compareOpacity: 60,
  sketchAlignMode: 'pins',
  sketchCorners: DEFAULT_SKETCH_CORNERS,
  sketchMatchCount: 0,
  lessonNotes: initialPrefs.lessonNotes ?? '',

  setTheme: (theme) => {
    savePersistedPrefs({ theme })
    set({ theme })
  },
  setWorkerStatus: (workerStatus, workerMessage) =>
    set((s) => ({ workerStatus, workerMessage: workerMessage ?? s.workerMessage })),
  setErrorBanner: (errorBanner) => set({ errorBanner }),
  setMode: (mode) =>
    set((s) => ({
      mode,
      inpaintMode: false,
      splitEnabled: mode === 'review' ? s.compareMode === 'curtain' : s.splitEnabled,
    })),
  setImage: (image) =>
    set({
      image,
      zoom: 1,
      pan: { x: 0, y: 0 },
      cropOffset: { x: 0, y: 0 },
      straightenDeg: 0,
      inpaintMode: false,
      inpaintVersion: 0,
      inpaintUndoCount: 0,
      inpaintRedoCount: 0,
      vanishingAnalysis: null,
      diagnosis: null,
      zoneStats: DEFAULT_ZONES,
      pigments: [],
      errorBanner: null,
    }),
  setSketchImage: (sketchImage) =>
    set({
      sketchImage,
      sketchCorners: DEFAULT_SKETCH_CORNERS,
      sketchMatchCount: 0,
    }),
  setZoom: (zoom) => set({ zoom: Math.min(4, Math.max(0.5, zoom)) }),
  setPan: (pan) => set({ pan }),
  setSplitEnabled: (splitEnabled) => set({ splitEnabled }),
  setSplit: (split) => set({ split: Math.min(100, Math.max(0, split)) }),
  setOriginalHold: (originalHold) => set({ originalHold }),
  setPaperRatio: (paperRatio) => {
    savePersistedPrefs({ paperRatio })
    set({ paperRatio, cropOffset: { x: 0, y: 0 } })
  },
  setCropOffset: (cropOffset) =>
    set({
      cropOffset: {
        x: Math.max(-1, Math.min(1, cropOffset.x)),
        y: Math.max(-1, Math.min(1, cropOffset.y)),
      },
    }),
  setStraightenDeg: (straightenDeg) =>
    set({ straightenDeg: Math.max(-15, Math.min(15, straightenDeg)) }),
  setGuide: (guide) => set({ guide, showGuides: guide !== 'none' }),
  setShowGuides: (showGuides) => set({ showGuides }),
  setRefLines: (refLines) =>
    set({
      refLines: {
        x: Math.max(0.05, Math.min(0.95, refLines.x)),
        y: Math.max(0.05, Math.min(0.95, refLines.y)),
      },
    }),
  setAutoVertical: (autoVertical) =>
    set((s) => ({
      autoVertical,
      manualVerticalMode: autoVertical ? false : s.manualVerticalMode,
    })),
  setVerticalStrength: (verticalStrength) => set({ verticalStrength }),
  setManualVerticalMode: (manualVerticalMode) =>
    set((s) => ({
      manualVerticalMode,
      autoVertical: manualVerticalMode ? false : s.autoVertical,
    })),
  setManualLines: (manualLines) => set({ manualLines }),
  setShowHorizonVP: (showHorizonVP) => set({ showHorizonVP }),
  setVanishingAnalysis: (vanishingAnalysis) => set({ vanishingAnalysis }),
  setInpaintMode: (inpaintMode) => set({ inpaintMode }),
  setBrushSize: (brushSize) => set({ brushSize }),
  setInpaintHistory: (inpaintVersion, inpaintUndoCount, inpaintRedoCount) =>
    set({ inpaintVersion, inpaintUndoCount, inpaintRedoCount }),
  setLineMode: (lineMode) => set({ lineMode }),
  setMassSimplifyView: (massSimplifyView) => set({ massSimplifyView }),
  setSimplification: (simplification) => set({ simplification }),
  setLineWeight: (lineWeight) => set({ lineWeight }),
  setInkColor: (inkColor) => {
    savePersistedPrefs({ inkColor })
    set({ inkColor })
  },
  setGhostPhoto: (ghostPhoto) => set({ ghostPhoto }),
  setGhostOpacity: (ghostOpacity) => set({ ghostOpacity }),
  setVisionEnabled: (visionEnabled) => set({ visionEnabled }),
  setShadowLift: (shadowLift) => set({ shadowLift }),
  setShadowTemp: (shadowTemp) => set({ shadowTemp }),
  setValuesStep: (valuesStep) => set({ valuesStep }),
  setShowHighlightMask: (showHighlightMask) => set({ showHighlightMask }),
  setAnalysisResults: (payload) =>
    set((s) => ({
      diagnosis: payload.diagnosis !== undefined ? payload.diagnosis : s.diagnosis,
      zoneStats: payload.zoneStats !== undefined ? payload.zoneStats : s.zoneStats,
      pigments: payload.pigments !== undefined ? payload.pigments : s.pigments,
      vanishingAnalysis:
        payload.vanishingAnalysis !== undefined ? payload.vanishingAnalysis : s.vanishingAnalysis,
    })),
  setCompareMode: (compareMode) =>
    set({
      compareMode,
      splitEnabled: compareMode === 'curtain',
    }),
  setCompareOpacity: (compareOpacity) => set({ compareOpacity }),
  setSketchAlignMode: (sketchAlignMode) => set({ sketchAlignMode }),
  setSketchCorners: (sketchCorners) => set({ sketchCorners }),
  setSketchMatchCount: (sketchMatchCount) => set({ sketchMatchCount }),
  setLessonNotes: (lessonNotes) => {
    savePersistedPrefs({ lessonNotes })
    set({ lessonNotes })
  },
  resetModeParameters: () =>
    set((s) => {
      if (s.mode === 'frame') {
        return {
          zoom: 1,
          pan: { x: 0, y: 0 },
          paperRatio: 'Free',
          cropOffset: { x: 0, y: 0 },
          straightenDeg: 0,
          autoVertical: false,
          verticalStrength: 72,
          manualVerticalMode: false,
          manualLines: DEFAULT_MANUAL_LINES,
          inpaintMode: false,
        }
      }
      if (s.mode === 'line') {
        return {
          lineMode: 'pen',
          massSimplifyView: false,
          simplification: 45,
          lineWeight: 50,
          inkColor: 'sepia',
          ghostPhoto: false,
          ghostOpacity: 24,
        }
      }
      if (s.mode === 'color') {
        return {
          visionEnabled: true,
          shadowLift: 62,
          shadowTemp: 32,
          valuesStep: 0,
          showHighlightMask: false,
        }
      }
      return {
        compareMode: 'curtain',
        compareOpacity: 60,
        sketchCorners: DEFAULT_SKETCH_CORNERS,
      }
    }),
}))
