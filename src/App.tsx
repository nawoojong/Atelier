import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Aperture,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Crop,
  Download,
  FileImage,
  ImagePlus,
  Moon,
  Palette,
  Pencil,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react'
import { HybridViewport } from './components/canvas/HybridViewport'
import { ColorPanel } from './components/panels/ColorPanel'
import { FramePanel } from './components/panels/FramePanel'
import { LinePanel } from './components/panels/LinePanel'
import { ReviewPanel } from './components/panels/ReviewPanel'
import { cropForRatio } from './constants/paperRatios'
import type { SamplePhotoPreset } from './constants/samplePhotos'
import { useAtelierStore, type Mode } from './store/useAtelierStore'
import { imageDataFromBuffer, isSupportedImageFile, rasterizeToMaxEdge } from './utils/imageProxy'
import { renderLessonSheetCanvas } from './utils/lessonSheet'
import type { WorkerPipelineParams, WorkerResponse } from './workers/opencv.worker'

const TABS: Array<{ id: Mode; number: string; label: string; sub: string; icon: typeof Crop }> = [
  { id: 'frame', number: '01', label: '구도 · 원근', sub: 'FRAME', icon: Crop },
  { id: 'line', number: '02', label: '펜선 · 형태', sub: 'LINE', icon: Pencil },
  { id: 'color', number: '03', label: '수채화 · 명도', sub: 'COLOR', icon: Palette },
  { id: 'review', number: '04', label: '비교 · 출력', sub: 'REVIEW', icon: ArrowLeftRight },
]

function App() {
  const store = useAtelierStore()
  const {
    theme,
    workerStatus,
    workerMessage,
    errorBanner,
    mode,
    image,
    sketchImage,
    splitEnabled,
    paperRatio,
    straightenDeg,
    autoVertical,
    verticalStrength,
    manualVerticalMode,
    manualLines,
    inpaintVersion,
    lineMode,
    massSimplifyView,
    simplification,
    lineWeight,
    inkColor,
    ghostPhoto,
    ghostOpacity,
    visionEnabled,
    shadowLift,
    shadowTemp,
    valuesStep,
    showHighlightMask,
    compareMode,
    compareOpacity,
    sketchAlignMode,
    sketchCorners,
    setTheme,
    setWorkerStatus,
    setErrorBanner,
    setMode,
    setImage,
    setSketchImage,
    setSplitEnabled,
    setInpaintHistory,
    setAnalysisResults,
    setSketchMatchCount,
    resetModeParameters,
  } = store

  const workerRef = useRef<Worker | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const cameraFileRef = useRef<HTMLInputElement>(null)
  const sketchFileRef = useRef<HTMLInputElement>(null)
  const sketchCameraRef = useRef<HTMLInputElement>(null)

  const sourceImageElRef = useRef<HTMLImageElement | null>(null)
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const sketchImageElRef = useRef<HTMLImageElement | null>(null)

  const [processed, setProcessed] = useState<ImageData | null>(null)
  const [isDrop, setIsDrop] = useState(false)
  const [processingLabel, setProcessingLabel] = useState('사진을 불러와 시작하세요')
  const [showExport, setShowExport] = useState(false)
  const [exportDone, setExportDone] = useState(false)
  const [isExportingSheet, setIsExportingSheet] = useState(false)
  const [showHelp, setShowHelp] = useState(false)

  const processIdRef = useRef(0)
  const exportModeRef = useRef<'single' | 'sheet'>('single')
  const imageLoadIdRef = useRef(0)
  const sketchLoadIdRef = useRef(0)
  const objectUrlRef = useRef<string | null>(null)
  const sketchObjectUrlRef = useRef<string | null>(null)

  const buildPipelineParams = useCallback((): WorkerPipelineParams => ({
    straightenDeg,
    autoVertical,
    verticalStrength,
    manualVerticalMode,
    manualLines,
    lineMode,
    massSimplifyView,
    simplification,
    lineWeight,
    inkColor,
    ghostPhoto,
    ghostOpacity,
    visionEnabled,
    shadowLift,
    shadowTemp,
    valuesStep,
    showHighlightMask,
    compareMode,
    compareOpacity,
    sketchAlignMode,
    sketchCorners,
  }), [
    straightenDeg,
    autoVertical,
    verticalStrength,
    manualVerticalMode,
    manualLines,
    lineMode,
    massSimplifyView,
    simplification,
    lineWeight,
    inkColor,
    ghostPhoto,
    ghostOpacity,
    visionEnabled,
    shadowLift,
    shadowTemp,
    valuesStep,
    showHighlightMask,
    compareMode,
    compareOpacity,
    sketchAlignMode,
    sketchCorners,
  ])

  const triggerDownload = useCallback((canvas: HTMLCanvasElement, filename: string) => {
    const link = document.createElement('a')
    link.download = filename
    link.href = canvas.toDataURL('image/png')
    link.click()
  }, [])

  // Initialize OpenCV Web Worker
  useEffect(() => {
    const worker = new Worker(new URL('./workers/opencv.worker.ts', import.meta.url), {
      type: 'module',
    })
    workerRef.current = worker

    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data

      if (msg.type === 'status') {
        setWorkerStatus(msg.status, msg.message)
        return
      }

      if (msg.type === 'error') {
        setErrorBanner(msg.message)
        setIsExportingSheet(false)
        setProcessingLabel('처리 오류')
        return
      }

      if (msg.type === 'baseUpdated') {
        const imgData = imageDataFromBuffer(msg.pixels, msg.width, msg.height)
        const canvas = document.createElement('canvas')
        canvas.width = msg.width
        canvas.height = msg.height
        canvas.getContext('2d')?.putImageData(imgData, 0, 0)
        baseCanvasRef.current = canvas

        setInpaintHistory(msg.version, msg.undoCount, msg.redoCount)
        setAnalysisResults({ vanishingAnalysis: msg.vanishingAnalysis })
        setProcessingLabel('미리보기 준비됨')
        return
      }

      if (msg.type === 'result') {
        if (msg.id !== processIdRef.current) return
        setProcessed(imageDataFromBuffer(msg.pixels, msg.width, msg.height))
        setAnalysisResults({
          vanishingAnalysis: msg.vanishingAnalysis,
          diagnosis: msg.diagnosis,
          zoneStats: msg.zoneStats,
          pigments: msg.pigments,
        })
        if (typeof msg.sketchMatchCount === 'number') {
          setSketchMatchCount(msg.sketchMatchCount)
        }
        setProcessingLabel('실시간 반영됨')
        return
      }

      if (msg.type === 'exportBundleResult') {
        setIsExportingSheet(false)
        const stateSnap = useAtelierStore.getState()
        const framedData = imageDataFromBuffer(msg.framedPixels, msg.width, msg.height)
        const lineData = imageDataFromBuffer(msg.linePixels, msg.width, msg.height)
        const valueMapData = imageDataFromBuffer(msg.valueMapPixels, msg.width, msg.height)
        const watercolorData = imageDataFromBuffer(msg.watercolorPixels, msg.width, msg.height)

        if (exportModeRef.current === 'sheet') {
          const sheetCanvas = renderLessonSheetCanvas({
            projectName: stateSnap.image?.name ?? 'Urban Sketch',
            paperRatio: stateSnap.paperRatio,
            cropOffset: stateSnap.cropOffset,
            width: msg.width,
            height: msg.height,
            framedData,
            lineData,
            valueMapData,
            watercolorData,
            vanishingAnalysis: msg.vanishingAnalysis,
            zoneStats: msg.zoneStats,
            pigments: msg.pigments,
            notes: stateSnap.lessonNotes,
          })
          triggerDownload(
            sheetCanvas,
            `atelier-lesson-${stateSnap.image?.name ?? 'study'}.png`,
          )
        } else {
          const activeData = msg.singlePixels
            ? imageDataFromBuffer(msg.singlePixels, msg.width, msg.height)
            : stateSnap.mode === 'line'
              ? lineData
              : stateSnap.mode === 'color'
                ? stateSnap.valuesStep > 0
                  ? valueMapData
                  : watercolorData
                : framedData

          const crop = cropForRatio(
            msg.width,
            msg.height,
            stateSnap.paperRatio,
            stateSnap.cropOffset.x,
            stateSnap.cropOffset.y,
          )
          const srcCanvas = document.createElement('canvas')
          srcCanvas.width = msg.width
          srcCanvas.height = msg.height
          srcCanvas.getContext('2d')?.putImageData(activeData, 0, 0)

          const out = document.createElement('canvas')
          out.width = Math.max(1, Math.round(crop.width))
          out.height = Math.max(1, Math.round(crop.height))
          out
            .getContext('2d')
            ?.drawImage(srcCanvas, crop.x, crop.y, crop.width, crop.height, 0, 0, out.width, out.height)

          triggerDownload(out, `atelier-${stateSnap.mode}-${stateSnap.image?.name ?? 'study'}.png`)
        }
        setExportDone(true)
        window.setTimeout(() => {
          setExportDone(false)
          setShowExport(false)
        }, 1600)
      }
    }

    return () => {
      worker.terminate()
    }
  }, [
    setAnalysisResults,
    setErrorBanner,
    setInpaintHistory,
    setSketchMatchCount,
    setWorkerStatus,
    triggerDownload,
  ])

  // Cleanup Blob URLs on unmount
  useEffect(
    () => () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      if (sketchObjectUrlRef.current) URL.revokeObjectURL(sketchObjectUrlRef.current)
    },
    [],
  )

  const loadPrimaryFromSrc = useCallback(
    (url: string, displayName: string, isBlobUrl: boolean) => {
      const loadId = ++imageLoadIdRef.current
      const img = new Image()

      img.onload = () => {
        if (loadId !== imageLoadIdRef.current) {
          if (isBlobUrl) URL.revokeObjectURL(url)
          return
        }
        if (objectUrlRef.current && objectUrlRef.current !== url) {
          URL.revokeObjectURL(objectUrlRef.current)
        }
        objectUrlRef.current = isBlobUrl ? url : null
        sourceImageElRef.current = img
        setProcessed(null)
        setErrorBanner(null)

        setImage({
          url,
          name: displayName,
          width: img.naturalWidth,
          height: img.naturalHeight,
        })
        setProcessingLabel(`${img.naturalWidth} × ${img.naturalHeight} px`)

        // Rasterize to 1080px preview proxy and send to OpenCV worker
        try {
          const proxy = rasterizeToMaxEdge(img, 1080)
          const previewCanvas = document.createElement('canvas')
          previewCanvas.width = proxy.width
          previewCanvas.height = proxy.height
          previewCanvas
            .getContext('2d')
            ?.putImageData(
              imageDataFromBuffer(proxy.pixels.slice(0), proxy.width, proxy.height),
              0,
              0,
            )
          baseCanvasRef.current = previewCanvas

          const id = ++processIdRef.current
          workerRef.current?.postMessage(
            {
              type: 'setBaseImage',
              id,
              pixels: proxy.pixels,
              width: proxy.width,
              height: proxy.height,
            },
            [proxy.pixels],
          )
        } catch {
          setErrorBanner('이미지를 캔버스에 준비하지 못했습니다.')
        }
      }

      img.onerror = () => {
        if (isBlobUrl) URL.revokeObjectURL(url)
        if (loadId === imageLoadIdRef.current) {
          setErrorBanner('사진을 열지 못했습니다. 손상되었거나 지원되지 않는 이미지 파일입니다.')
        }
      }

      img.src = url
    },
    [setErrorBanner, setImage],
  )

  const loadPrimaryPhoto = useCallback(
    (file?: File) => {
      if (!file) return
      if (!isSupportedImageFile(file)) {
        setErrorBanner('지원되지 않는 파일 형식입니다. JPG, PNG, WEBP 또는 카메라 사진을 선택해 주세요.')
        return
      }
      const url = URL.createObjectURL(file)
      const cleanName = file.name.replace(/\.[^.]+$/, '') || '현장 사진'
      loadPrimaryFromSrc(url, cleanName, true)
    },
    [loadPrimaryFromSrc, setErrorBanner],
  )

  const loadSamplePhoto = useCallback(
    (sample: SamplePhotoPreset) => {
      loadPrimaryFromSrc(sample.url, `${sample.badge} · ${sample.title}`, false)
    },
    [loadPrimaryFromSrc],
  )

  const loadSketchPhoto = useCallback(
    (file?: File) => {
      if (!file) return
      if (!isSupportedImageFile(file)) {
        setErrorBanner('스케치 사진은 JPG, PNG, WEBP 등 이미지 파일만 불러올 수 있습니다.')
        return
      }

      const loadId = ++sketchLoadIdRef.current
      const url = URL.createObjectURL(file)
      const img = new Image()

      img.onload = () => {
        if (loadId !== sketchLoadIdRef.current) {
          URL.revokeObjectURL(url)
          return
        }
        if (sketchObjectUrlRef.current && sketchObjectUrlRef.current !== url) {
          URL.revokeObjectURL(sketchObjectUrlRef.current)
        }
        sketchObjectUrlRef.current = url
        sketchImageElRef.current = img

        setSketchImage({
          url,
          name: file.name.replace(/\.[^.]+$/, '') || '내 스케치',
          width: img.naturalWidth,
          height: img.naturalHeight,
        })

        try {
          const proxy = rasterizeToMaxEdge(img, 1080)
          const id = ++processIdRef.current
          workerRef.current?.postMessage(
            {
              type: 'setSketchImage',
              id,
              pixels: proxy.pixels,
              width: proxy.width,
              height: proxy.height,
            },
            [proxy.pixels],
          )
        } catch {
          setErrorBanner('스케치 사진을 불러오는 중 오류가 발생했습니다.')
        }
      }

      img.onerror = () => {
        URL.revokeObjectURL(url)
        if (loadId === sketchLoadIdRef.current) {
          setErrorBanner('스케치 이미지를 디코딩하지 못했습니다.')
        }
      }

      img.src = url
    },
    [setErrorBanner, setSketchImage],
  )

  const clearSketchPhoto = useCallback(() => {
    if (sketchObjectUrlRef.current) {
      URL.revokeObjectURL(sketchObjectUrlRef.current)
      sketchObjectUrlRef.current = null
    }
    sketchImageElRef.current = null
    setSketchImage(null)
    workerRef.current?.postMessage({
      type: 'setSketchImage',
      id: ++processIdRef.current,
      pixels: null,
      width: 0,
      height: 0,
    })
  }, [setSketchImage])

  // Trigger OpenCV preview processing on parameter/mode changes (throttled ~75ms)
  useEffect(() => {
    if (!image || !workerRef.current) return
    const timer = window.setTimeout(() => {
      const id = ++processIdRef.current
      setProcessingLabel('OpenCV 분석 중…')
      workerRef.current?.postMessage({
        type: 'process',
        id,
        mode,
        params: buildPipelineParams(),
      })
    }, 75)
    return () => window.clearTimeout(timer)
  }, [image, mode, inpaintVersion, sketchImage, buildPipelineParams])

  const handleApplyInpaint = useCallback((mask: Uint8Array, width: number, height: number) => {
    if (!workerRef.current) return
    const id = ++processIdRef.current
    setProcessingLabel('방해물 지우는 중…')
    const buf = mask.buffer.slice(0)
    workerRef.current.postMessage(
      {
        type: 'inpaint',
        id,
        mask: buf,
        width,
        height,
        radius: 6,
      },
      [buf],
    )
  }, [])

  const handleUndoInpaint = useCallback(() => {
    workerRef.current?.postMessage({ type: 'undoInpaint', id: ++processIdRef.current })
  }, [])

  const handleRedoInpaint = useCallback(() => {
    workerRef.current?.postMessage({ type: 'redoInpaint', id: ++processIdRef.current })
  }, [])

  const startExport = useCallback(
    (target: 'single' | 'sheet') => {
      const worker = workerRef.current
      const baseCanvas = baseCanvasRef.current
      const srcImg = sourceImageElRef.current
      if (!worker || (!baseCanvas && !srcImg)) return

      exportModeRef.current = target
      if (target === 'sheet') setIsExportingSheet(true)

      // Use high-res proxy (max 2200px for memory-safe export; or baseCanvas if already inpainted)
      let pixels: ArrayBuffer
      let width: number
      let height: number

      if (inpaintVersion > 0 && baseCanvas) {
        const ctx = baseCanvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return
        pixels = ctx.getImageData(0, 0, baseCanvas.width, baseCanvas.height).data.buffer
        width = baseCanvas.width
        height = baseCanvas.height
      } else if (srcImg) {
        const exportMax = target === 'sheet' ? 1600 : 2400
        const buf = rasterizeToMaxEdge(srcImg, exportMax)
        pixels = buf.pixels
        width = buf.width
        height = buf.height
      } else {
        return
      }

      const id = ++processIdRef.current
      const currentMode = useAtelierStore.getState().mode
      worker.postMessage(
        {
          type: 'exportBundle',
          id,
          mode: currentMode,
          exportTarget: target,
          pixels,
          width,
          height,
          params: buildPipelineParams(),
        },
        [pixels],
      )
    },
    [buildPipelineParams, inpaintVersion],
  )

  const currentTabIndex = TABS.findIndex((t) => t.id === mode)

  return (
    <main
      className="app-shell"
      data-theme={theme}
      onDragOver={(e) => {
        e.preventDefault()
        setIsDrop(true)
      }}
      onDragLeave={() => setIsDrop(false)}
      onDrop={(e) => {
        e.preventDefault()
        setIsDrop(false)
        loadPrimaryPhoto(e.dataTransfer.files[0])
      }}
    >
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Aperture size={19} strokeWidth={1.7} />
          </div>
          <span>ATELIER</span>
          <i>/</i>
          <span className="brand-caption">URBAN SKETCH STUDIO</span>
        </div>

        <div className="project-title">
          <span className={`project-dot ${image ? 'has-photo' : ''}`} />
          <span>{image?.name ?? '사진을 선택해 시작하세요'}</span>
        </div>

        <div className="top-actions">
          <button
            type="button"
            className="icon-button"
            title={theme === 'dark' ? '화지 밝은 테마(Warm Paper Gray)로 전환' : '화실 다크 테마(Neutral Charcoal)로 전환'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="테마 전환"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <button
            type="button"
            className="icon-button top-help"
            title="도움말 및 단축 안내"
            onClick={() => setShowHelp((v) => !v)}
            aria-label="도움말"
          >
            <CircleHelp size={17} />
          </button>
          <span className="separator" />
          <button
            type="button"
            className="button-quiet"
            disabled={!image}
            onClick={() => setSplitEnabled(!splitEnabled)}
          >
            <ArrowLeftRight size={15} />
            <span>{splitEnabled ? '비교 끄기' : '전후 비교'}</span>
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={!image}
            onClick={() => {
              setShowExport(true)
              setExportDone(false)
            }}
          >
            <Download size={15} />
            <span>내보내기</span>
          </button>
        </div>
      </header>

      <nav className="workflow" aria-label="작업 단계">
        <div className="workflow-inner">
          {TABS.map(({ id, number, label, sub, icon: Icon }, index) => (
            <button
              key={id}
              type="button"
              className={`workflow-step ${mode === id ? 'active' : ''} ${
                index < currentTabIndex ? 'completed' : ''
              }`}
              onClick={() => setMode(id)}
            >
              <span className="step-icon">
                <Icon size={17} strokeWidth={1.65} />
              </span>
              <span className="step-copy">
                <small>
                  {number} · {sub}
                </small>
                <b>{label}</b>
              </span>
              {index !== TABS.length - 1 && <ChevronRight className="step-chevron" size={15} />}
            </button>
          ))}
        </div>

        <div className="workflow-meta">
          <span className={`wasm-pill status-${workerStatus}`}>
            <i />
            {workerStatus === 'ready'
              ? 'OpenCV WASM 준비됨'
              : workerStatus === 'loading'
                ? '비전 엔진 로딩 중…'
                : workerMessage}
          </span>
        </div>
      </nav>

      {errorBanner && (
        <div className="error-banner" role="alert">
          <AlertCircle size={15} />
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} aria-label="오류 닫기">
            <X size={15} />
          </button>
        </div>
      )}

      <section className="workspace">
        <div className="stage-wrapper">
          <HybridViewport
            sourceImageEl={sourceImageElRef.current}
            baseCanvasEl={baseCanvasRef.current}
            processedData={processed}
            onUploadPhoto={() => fileRef.current?.click()}
            onCapturePhoto={() => cameraFileRef.current?.click()}
            onSelectSample={loadSamplePhoto}
            onApplyInpaint={handleApplyInpaint}
          />
          {isDrop && (
            <div className="drop-overlay">
              <ImagePlus size={28} />
              <b>여기에 사진을 놓으세요</b>
              <span>JPG · PNG · WEBP · HEIC</span>
            </div>
          )}
        </div>

        <aside className="control-panel">
          <div className="panel-scroll">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">
                  STEP {TABS[currentTabIndex]?.number} <span>·</span> {TABS[currentTabIndex]?.sub}
                </div>
                <h1>
                  {mode === 'frame'
                    ? '프레임 · 원근 정리'
                    : mode === 'line'
                      ? '클린 펜선 · 덩어리'
                      : mode === 'color'
                        ? '투명 수채화 시선'
                        : '내 스케치 비교 · 시트'}
                </h1>
                <p>
                  {mode === 'frame'
                    ? '스케치북 비율에 맞추고 건물 수직과 방해물을 정리해요.'
                    : mode === 'line'
                      ? '자잘한 질감을 덜어내고 펜으로 그릴 핵심 구조선을 추출해요.'
                      : mode === 'color'
                        ? '어둠을 투명하게 밝히고 Tea·Milk·Honey 3단계로 설계해요.'
                        : '그린 스케치를 사진과 겹쳐 확인하고 A4 레슨 시트를 저장해요.'}
                </p>
              </div>
            </div>

            {!image ? (
              <div className="panel-empty-hint">
                <p>왼쪽 캔버스에서 사진을 먼저 촬영하거나 불러오면 이 단계의 도구가 활성화됩니다.</p>
              </div>
            ) : (
              <>
                {mode === 'frame' && (
                  <FramePanel
                    onUndoInpaint={handleUndoInpaint}
                    onRedoInpaint={handleRedoInpaint}
                  />
                )}
                {mode === 'line' && <LinePanel />}
                {mode === 'color' && <ColorPanel />}
                {mode === 'review' && (
                  <ReviewPanel
                    onUploadSketch={() => sketchFileRef.current?.click()}
                    onCaptureSketch={() => sketchCameraRef.current?.click()}
                    onClearSketch={clearSketchPhoto}
                    onExportLessonSheet={() => startExport('sheet')}
                    isExportingSheet={isExportingSheet}
                  />
                )}
              </>
            )}

            <div className="panel-bottom">
              <span>
                <span className="ready-dot" /> {processingLabel}
              </span>
              {image && (
                <button type="button" onClick={resetModeParameters}>
                  <RotateCcw size={13} /> 현재 탭 초기화
                </button>
              )}
            </div>
          </div>

          <div className="panel-footer">
            <button
              type="button"
              className="footer-back"
              disabled={currentTabIndex === 0}
              onClick={() => setMode(TABS[Math.max(0, currentTabIndex - 1)].id)}
            >
              <ChevronLeft size={15} /> 이전
            </button>
            <button
              type="button"
              className="footer-next"
              onClick={() => {
                if (mode === 'review') {
                  if (image) {
                    setShowExport(true)
                    setExportDone(false)
                  }
                } else {
                  setMode(TABS[Math.min(TABS.length - 1, currentTabIndex + 1)].id)
                }
              }}
            >
              {mode === 'review'
                ? '내보내기'
                : `${TABS[Math.min(TABS.length - 1, currentTabIndex + 1)].label}로`}
              <ChevronRight size={15} />
            </button>
          </div>
        </aside>
      </section>

      <footer className="statusbar">
        <span className="status-left">
          <span className="connection-dot" /> 기기 내 오프라인 처리
          <span className="footer-divider" />
          {image ? `${image.width} × ${image.height} px` : '사진 미선택'}
          <span className="footer-divider" />
          미리보기 프록시 1080 px
        </span>
        <span className="status-right">
          <span>
            ATELIER STUDIO <b>·</b> OpenCV WASM
          </span>
        </span>
      </footer>

      {/* Hidden Photo & Camera Inputs */}
      <input
        ref={fileRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        aria-label="앨범에서 사진 선택"
        onChange={(e) => {
          const selected = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          loadPrimaryPhoto(selected)
        }}
      />
      <input
        ref={cameraFileRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="카메라로 사진 촬영"
        onChange={(e) => {
          const selected = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          loadPrimaryPhoto(selected)
        }}
      />
      <input
        ref={sketchFileRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        aria-label="앨범에서 내 스케치 사진 선택"
        onChange={(e) => {
          const selected = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          loadSketchPhoto(selected)
        }}
      />
      <input
        ref={sketchCameraRef}
        className="visually-hidden"
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="카메라로 내 스케치 촬영"
        onChange={(e) => {
          const selected = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          loadSketchPhoto(selected)
        }}
      />

      {showExport && (
        <div className="modal-backdrop" onClick={() => setShowExport(false)}>
          <section className="export-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close" onClick={() => setShowExport(false)}>
              ×
            </button>
            <div className="export-icon">
              <Download size={21} />
            </div>
            {exportDone ? (
              <>
                <h2>저장했어요</h2>
                <p>작업 결과를 고해상도 PNG 파일로 내보냈습니다.</p>
                <button
                  type="button"
                  className="button-primary modal-action"
                  onClick={() => setShowExport(false)}
                >
                  <Check size={15} /> 완료
                </button>
              </>
            ) : (
              <>
                <span className="eyebrow">EXPORT ATELIER STUDY</span>
                <h2>어떤 형태로 저장할까요?</h2>
                <p>현재 보고 있는 뷰를 고해상도로 저장하거나 5단계 A4 레슨 시트를 생성할 수 있어요.</p>
                <div className="export-options">
                  <span>
                    <FileImage size={16} /> 종이 규격: {paperRatio}
                  </span>
                  <span>
                    {image?.width} × {image?.height} px
                  </span>
                </div>
                <button
                  type="button"
                  className="button-primary modal-action"
                  onClick={() => startExport('single')}
                >
                  <Download size={15} /> 현재 화면 고해상도 PNG 저장
                </button>
                <button
                  type="button"
                  className="button-quiet modal-action-secondary"
                  disabled={isExportingSheet}
                  onClick={() => startExport('sheet')}
                >
                  <FileImage size={15} />{' '}
                  {isExportingSheet ? 'A4 레슨 시트 합성 중…' : '5단계 A4 레슨 시트 PNG 저장'}
                </button>
                <button
                  type="button"
                  className="button-quiet modal-cancel"
                  onClick={() => setShowExport(false)}
                >
                  취소
                </button>
              </>
            )}
          </section>
        </div>
      )}

      {showHelp && (
        <div className="modal-backdrop" onClick={() => setShowHelp(false)}>
          <section className="export-modal help-modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close" onClick={() => setShowHelp(false)}>
              ×
            </button>
            <span className="eyebrow">ATELIER GUIDE</span>
            <h2>어반스케치 작업 팁</h2>
            <ul className="help-list">
              <li>
                <b>길게 눌러 원본 비교:</b> 캔버스 우측 상단 [원본 누르기] 또는 터치 길게 누르기로 원본 사진을 즉시 비교해요.
              </li>
              <li>
                <b>수직 세우기:</b> 올려다본 건물 사진은 [구도 · 원근]에서 자동 수직 보정 또는 수동 2선 핸들을 켜보세요.
              </li>
              <li>
                <b>Tea → Milk → Honey:</b> [수채화 · 명도]에서 여백 경고(✳)를 켜두면 하이라이트를 실수로 덮지 않아요.
              </li>
              <li>
                <b>테마 전환:</b> 상단 해/달 아이콘으로 화실 다크 / 화지 라이트 배경을 전환해 색감 왜곡 없이 감상하세요.
              </li>
            </ul>
            <button
              type="button"
              className="button-primary modal-action"
              onClick={() => setShowHelp(false)}
            >
              확인
            </button>
          </section>
        </div>
      )}
    </main>
  )
}

export default App
