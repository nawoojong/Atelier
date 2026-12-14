import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  ArrowLeftRight,
  Camera,
  Eraser,
  Eye,
  FileImage,
  Focus,
  Grid2X2,
  ImagePlus,
  Move,
  Plus,
  Sparkles,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { cropForRatio } from '../../constants/paperRatios'
import { PERSPECTIVE_TEST_SAMPLES, type SamplePhotoPreset } from '../../constants/samplePhotos'
import { useAtelierStore } from '../../store/useAtelierStore'
import type { LineSegment } from '../../utils/homography'

interface HybridViewportProps {
  sourceImageEl: HTMLImageElement | null
  baseCanvasEl: HTMLCanvasElement | null // holds inpainted base image at proxy res
  processedData: ImageData | null
  onUploadPhoto: () => void
  onCapturePhoto: () => void
  onSelectSample: (sample: SamplePhotoPreset) => void
  onApplyInpaint: (mask: Uint8Array, width: number, height: number) => void
}

type DragTarget =
  | { kind: 'pan'; startX: number; startY: number; panX: number; panY: number }
  | { kind: 'refX' }
  | { kind: 'refY' }
  | { kind: 'manualPin'; lineIdx: 0 | 1; ptKey: 'p1' | 'p2' }
  | { kind: 'brush'; points: Array<{ x: number; y: number }> }

export function HybridViewport({
  sourceImageEl,
  baseCanvasEl,
  processedData,
  onUploadPhoto,
  onCapturePhoto,
  onSelectSample,
  onApplyInpaint,
}: HybridViewportProps) {
  const {
    image,
    mode,
    zoom,
    pan,
    splitEnabled,
    split,
    originalHold,
    paperRatio,
    cropOffset,
    guide,
    showGuides,
    refLines,
    manualVerticalMode,
    manualLines,
    showHorizonVP,
    vanishingAnalysis,
    inpaintMode,
    brushSize,
    theme,
    setZoom,
    setPan,
    setSplitEnabled,
    setSplit,
    setOriginalHold,
    setShowGuides,
    setRefLines,
    setManualLines,
  } = useAtelierStore()

  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [viewportTick, setViewportTick] = useState(0)
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null)
  const [brushStroke, setBrushStroke] = useState<Array<{ x: number; y: number }>>([])
  const [cursorStagePos, setCursorStagePos] = useState<{ x: number; y: number } | null>(null)
  const [showSampleMenu, setShowSampleMenu] = useState(false)
  const longPressTimerRef = useRef<number | null>(null)
  const longPressActiveRef = useRef(false)

  // Compute current layout geometry of the cropped paper inside the stage
  const getLayout = useCallback(() => {
    const host = hostRef.current
    const imgW = baseCanvasEl?.width ?? sourceImageEl?.naturalWidth ?? 0
    const imgH = baseCanvasEl?.height ?? sourceImageEl?.naturalHeight ?? 0
    if (!host || imgW <= 0 || imgH <= 0) return null

    const rect = host.getBoundingClientRect()
    const w = rect.width
    const h = rect.height
    const crop = cropForRatio(imgW, imgH, paperRatio, cropOffset.x, cropOffset.y)
    const pad = w < 560 ? 32 : 96
    const contain = Math.min(Math.max(40, w - pad) / crop.width, Math.max(40, h - pad) / crop.height)
    const drawW = crop.width * contain * zoom
    const drawH = crop.height * contain * zoom
    const x = (w - drawW) / 2 + pan.x
    const y = (h - drawH) / 2 + pan.y

    return { rect, w, h, imgW, imgH, crop, drawW, drawH, x, y }
  }, [baseCanvasEl, sourceImageEl, paperRatio, cropOffset, zoom, pan])

  useEffect(() => {
    const obs = new ResizeObserver(() => setViewportTick((t) => t + 1))
    if (hostRef.current) obs.observe(hostRef.current)
    const onResize = () => setViewportTick((t) => t + 1)
    window.addEventListener('resize', onResize)
    return () => {
      obs.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // Main Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current
    const layout = getLayout()
    if (!canvas || !layout) return

    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(layout.w * dpr))
    canvas.height = Math.max(1, Math.round(layout.h * dpr))
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.scale(dpr, dpr)
    const { w, h, imgW, imgH, crop, drawW, drawH, x, y } = layout

    // Neutral studio stage background
    ctx.fillStyle = theme === 'light' ? '#e7e4dc' : '#2a2b28'
    ctx.fillRect(0, 0, w, h)

    // Subtle paper card shadow
    ctx.save()
    ctx.shadowColor = theme === 'light' ? 'rgba(30,28,22,0.18)' : 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = 28
    ctx.shadowOffsetY = 10
    ctx.fillStyle = '#faf8f3'
    ctx.fillRect(x - 4, y - 4, drawW + 8, drawH + 8)
    ctx.restore()

    const drawSource = () => {
      if (baseCanvasEl) {
        ctx.drawImage(baseCanvasEl, crop.x, crop.y, crop.width, crop.height, x, y, drawW, drawH)
      } else if (sourceImageEl) {
        ctx.drawImage(sourceImageEl, crop.x, crop.y, crop.width, crop.height, x, y, drawW, drawH)
      }
    }

    const drawProcessed = () => {
      if (!processedData) {
        drawSource()
        return
      }
      const scratch = document.createElement('canvas')
      scratch.width = processedData.width
      scratch.height = processedData.height
      scratch.getContext('2d')?.putImageData(processedData, 0, 0)
      const sx = (crop.x / imgW) * processedData.width
      const sy = (crop.y / imgH) * processedData.height
      const sw = (crop.width / imgW) * processedData.width
      const sh = (crop.height / imgH) * processedData.height
      ctx.drawImage(scratch, sx, sy, sw, sh, x, y, drawW, drawH)
    }

    // Helper: map normalized full-image coordinates [0..1] into current cropped stage coordinates
    const mapNormX = (nx: number) => x + ((nx * imgW - crop.x) / crop.width) * drawW
    const mapNormY = (ny: number) => y + ((ny * imgH - crop.y) / crop.height) * drawH

    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, drawW, drawH)
    ctx.clip()

    if (originalHold) {
      drawSource()
    } else {
      drawProcessed()
    }

    // Before / After Split Curtain
    if (splitEnabled && !originalHold) {
      const cutX = x + (drawW * split) / 100
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, y, cutX - x, drawH)
      ctx.clip()
      drawSource()
      ctx.restore()

      ctx.strokeStyle = 'rgba(255,255,255,0.92)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(cutX, y)
      ctx.lineTo(cutX, y + drawH)
      ctx.stroke()

      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(cutX, y + drawH / 2, 16, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#55574f'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(cutX - 5, y + drawH / 2)
      ctx.lineTo(cutX + 5, y + drawH / 2)
      ctx.stroke()
    }

    // Frame Guides (Thirds / Center Fold / 2 Draggable Reference Lines)
    if (showGuides && mode === 'frame' && guide !== 'none') {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'
      ctx.lineWidth = 1.25
      ctx.setLineDash([6, 6])

      if (guide === 'thirds') {
        for (let i = 1; i < 3; i++) {
          ctx.beginPath()
          ctx.moveTo(x + (drawW * i) / 3, y)
          ctx.lineTo(x + (drawW * i) / 3, y + drawH)
          ctx.stroke()
          ctx.beginPath()
          ctx.moveTo(x, y + (drawH * i) / 3)
          ctx.lineTo(x + drawW, y + (drawH * i) / 3)
          ctx.stroke()
        }
        ctx.setLineDash([])
        ctx.fillStyle = 'rgba(255,255,255,0.92)'
        for (const gx of [1 / 3, 2 / 3]) {
          for (const gy of [1 / 3, 2 / 3]) {
            ctx.beginPath()
            ctx.arc(x + drawW * gx, y + drawH * gy, 4, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      } else if (guide === 'fold') {
        const cx = x + drawW / 2
        ctx.fillStyle = 'rgba(20, 20, 18, 0.14)'
        ctx.fillRect(cx - 8, y, 16, drawH)
        ctx.beginPath()
        ctx.moveTo(cx, y)
        ctx.lineTo(cx, y + drawH)
        ctx.stroke()
        ctx.setLineDash([])
        ctx.fillStyle = 'rgba(255,255,255,0.88)'
        ctx.font = '600 10px "DM Mono", sans-serif'
        ctx.fillText('FOLD', cx + 10, y + 22)
      } else if (guide === 'reference') {
        const rx = x + drawW * refLines.x
        const ry = y + drawH * refLines.y
        ctx.strokeStyle = 'rgba(130, 224, 170, 0.92)'
        ctx.lineWidth = 1.6
        ctx.setLineDash([7, 5])
        ctx.beginPath()
        ctx.moveTo(rx, y)
        ctx.lineTo(rx, y + drawH)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x, ry)
        ctx.lineTo(x + drawW, ry)
        ctx.stroke()
        ctx.setLineDash([])

        // Grab handles
        ctx.fillStyle = '#5bd18e'
        ctx.beginPath()
        ctx.arc(rx, y + 18, 7, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(x + 18, ry, 7, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Live Inpaint Brush Stroke Preview inside image clip
    if (inpaintMode && mode === 'frame' && brushStroke.length > 0) {
      ctx.save()
      ctx.strokeStyle = 'rgba(235, 92, 74, 0.72)'
      ctx.lineWidth = brushSize
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      brushStroke.forEach((pt, idx) => {
        const px = x + pt.x * drawW
        const py = y + pt.y * drawH
        if (idx === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      })
      ctx.stroke()
      ctx.restore()
    }

    ctx.restore() // end clip

    // Horizon Line & Vanishing Points (allowed to extend outside the crop frame!)
    if (mode === 'frame' && showHorizonVP && vanishingAnalysis && !originalHold) {
      ctx.save()
      if (vanishingAnalysis.horizonY !== null) {
        const hy = mapNormY(vanishingAnalysis.horizonY)
        if (hy >= -40 && hy <= h + 40) {
          ctx.strokeStyle = 'rgba(238, 126, 86, 0.85)'
          ctx.lineWidth = 1.6
          ctx.setLineDash([8, 6])
          ctx.beginPath()
          ctx.moveTo(12, hy)
          ctx.lineTo(w - 12, hy)
          ctx.stroke()
          ctx.setLineDash([])

          ctx.fillStyle = 'rgba(238, 126, 86, 0.95)'
          ctx.font = '600 10px "DM Mono", sans-serif'
          ctx.fillText('EYE LEVEL', Math.max(16, x + 8), Math.max(16, hy - 6))
        }
      }

      vanishingAnalysis.guideSegments.forEach((seg) => {
        const vp = vanishingAnalysis.vanishingPoints[seg.vpIndex]
        if (!vp) return
        ctx.strokeStyle =
          seg.vpIndex === 0 ? 'rgba(92, 184, 232, 0.6)' : 'rgba(232, 174, 88, 0.6)'
        ctx.lineWidth = 1.25
        ctx.setLineDash([5, 5])
        ctx.beginPath()
        ctx.moveTo(mapNormX(seg.x1), mapNormY(seg.y1))
        ctx.lineTo(mapNormX(vp.x), mapNormY(vp.y))
        ctx.stroke()
      })

      vanishingAnalysis.vanishingPoints.forEach((vp, idx) => {
        const vx = mapNormX(vp.x)
        const vy = mapNormY(vp.y)
        if (vx >= -80 && vx <= w + 80 && vy >= -80 && vy <= h + 80) {
          ctx.setLineDash([])
          ctx.fillStyle = idx === 0 ? '#5cb8e8' : '#e8ae58'
          ctx.beginPath()
          ctx.arc(vx, vy, 5, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 1.5
          ctx.stroke()
        }
      })
      ctx.restore()
    }

    // Manual 2-Line Vertical Correction Handles
    if (mode === 'frame' && manualVerticalMode && !originalHold) {
      ctx.save()
      manualLines.forEach((seg, idx) => {
        const x1 = mapNormX(seg.p1.x)
        const y1 = mapNormY(seg.p1.y)
        const x2 = mapNormX(seg.p2.x)
        const y2 = mapNormY(seg.p2.y)
        const color = idx === 0 ? '#7ad6a0' : '#73b9f5'

        ctx.strokeStyle = color
        ctx.lineWidth = 2.4
        ctx.beginPath()
        ctx.moveTo(x1, y1)
        ctx.lineTo(x2, y2)
        ctx.stroke()

        for (const [px, py] of [
          [x1, y1],
          [x2, y2],
        ]) {
          ctx.fillStyle = color
          ctx.beginPath()
          ctx.arc(px, py, 8, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = '#1f201d'
          ctx.lineWidth = 2
          ctx.stroke()
        }
      })
      ctx.restore()
    }

    // Active Inpaint Brush Cursor ring
    if (inpaintMode && mode === 'frame' && cursorStagePos) {
      ctx.save()
      ctx.strokeStyle = 'rgba(240, 102, 82, 0.9)'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(cursorStagePos.x, cursorStagePos.y, brushSize / 2, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // Subtle paper dimensions caption
    ctx.fillStyle = theme === 'light' ? 'rgba(55,54,48,0.68)' : 'rgba(220,218,210,0.65)'
    ctx.font = '11px "DM Mono", sans-serif'
    ctx.fillText(
      `${Math.round(crop.width)} × ${Math.round(crop.height)} px`,
      Math.max(14, x),
      Math.min(h - 14, y + drawH + 22),
    )
  }, [
    getLayout,
    baseCanvasEl,
    sourceImageEl,
    processedData,
    originalHold,
    splitEnabled,
    split,
    showGuides,
    mode,
    guide,
    refLines,
    showHorizonVP,
    vanishingAnalysis,
    manualVerticalMode,
    manualLines,
    inpaintMode,
    brushStroke,
    brushSize,
    cursorStagePos,
    theme,
    viewportTick,
  ])

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    if (longPressActiveRef.current) {
      longPressActiveRef.current = false
      setOriginalHold(false)
    }
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!image || e.button !== 0 || splitEnabled) return
    const layout = getLayout()
    if (!layout) return
    const px = e.clientX - layout.rect.left
    const py = e.clientY - layout.rect.top

    const { x, y, drawW, drawH, imgW, imgH, crop } = layout
    const mapNormX = (nx: number) => x + ((nx * imgW - crop.x) / crop.width) * drawW
    const mapNormY = (ny: number) => y + ((ny * imgH - crop.y) / crop.height) * drawH
    const unmapNormX = (sx: number) => ((sx - x) / drawW) * (crop.width / imgW) + crop.x / imgW
    const unmapNormY = (sy: number) => ((sy - y) / drawH) * (crop.height / imgH) + crop.y / imgH

    // 1. Inpaint brush mode
    if (mode === 'frame' && inpaintMode) {
      const nx = Math.max(0, Math.min(1, (px - x) / drawW))
      const ny = Math.max(0, Math.min(1, (py - y) / drawH))
      const pts = [{ x: nx, y: ny }]
      setBrushStroke(pts)
      setDragTarget({ kind: 'brush', points: pts })
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }

    // 2. Manual vertical correction handles hit test
    if (mode === 'frame' && manualVerticalMode) {
      for (const lineIdx of [0, 1] as const) {
        const seg = manualLines[lineIdx]
        for (const ptKey of ['p1', 'p2'] as const) {
          const hx = mapNormX(seg[ptKey].x)
          const hy = mapNormY(seg[ptKey].y)
          if (Math.hypot(px - hx, py - hy) <= 22) {
            setDragTarget({ kind: 'manualPin', lineIdx, ptKey })
            e.currentTarget.setPointerCapture(e.pointerId)
            return
          }
        }
      }
    }

    // 3. Draggable 2 reference lines hit test
    if (mode === 'frame' && showGuides && guide === 'reference') {
      const rx = x + drawW * refLines.x
      const ry = y + drawH * refLines.y
      if (Math.abs(px - rx) <= 18 && py >= y && py <= y + drawH) {
        setDragTarget({ kind: 'refX' })
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
      if (Math.abs(py - ry) <= 18 && px >= x && px <= x + drawW) {
        setDragTarget({ kind: 'refY' })
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
    }

    // 4. Touch long-press original comparison + pan fallback
    if (e.pointerType === 'touch') {
      longPressTimerRef.current = window.setTimeout(() => {
        longPressActiveRef.current = true
        setOriginalHold(true)
      }, 450)
    }

    // Start panning (also used if user drags)
    void unmapNormX
    void unmapNormY
    setDragTarget({ kind: 'pan', startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y })
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const layout = getLayout()
    if (!layout) return
    const px = e.clientX - layout.rect.left
    const py = e.clientY - layout.rect.top
    setCursorStagePos({ x: px, y: py })

    if (!dragTarget) return

    if (dragTarget.kind === 'pan') {
      const dist = Math.hypot(e.clientX - dragTarget.startX, e.clientY - dragTarget.startY)
      if (dist > 6 && longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current)
        longPressTimerRef.current = null
      }
      if (!longPressActiveRef.current) {
        setPan({
          x: dragTarget.panX + (e.clientX - dragTarget.startX),
          y: dragTarget.panY + (e.clientY - dragTarget.startY),
        })
      }
      return
    }

    const { x, y, drawW, drawH, imgW, imgH, crop } = layout

    if (dragTarget.kind === 'refX') {
      setRefLines({ ...refLines, x: (px - x) / drawW })
      return
    }
    if (dragTarget.kind === 'refY') {
      setRefLines({ ...refLines, y: (py - y) / drawH })
      return
    }
    if (dragTarget.kind === 'manualPin') {
      const nx = Math.max(0.02, Math.min(0.98, ((px - x) / drawW) * (crop.width / imgW) + crop.x / imgW))
      const ny = Math.max(0.02, Math.min(0.98, ((py - y) / drawH) * (crop.height / imgH) + crop.y / imgH))
      const next: [LineSegment, LineSegment] = [
        { p1: { ...manualLines[0].p1 }, p2: { ...manualLines[0].p2 } },
        { p1: { ...manualLines[1].p1 }, p2: { ...manualLines[1].p2 } },
      ]
      next[dragTarget.lineIdx][dragTarget.ptKey] = { x: nx, y: ny }
      setManualLines(next)
      return
    }
    if (dragTarget.kind === 'brush') {
      const nx = Math.max(0, Math.min(1, (px - x) / drawW))
      const ny = Math.max(0, Math.min(1, (py - y) / drawH))
      const nextPts = [...dragTarget.points, { x: nx, y: ny }]
      dragTarget.points = nextPts
      setBrushStroke(nextPts)
    }
  }

  const handlePointerUp = () => {
    clearLongPress()
    if (dragTarget?.kind === 'brush' && dragTarget.points.length > 0) {
      const layout = getLayout()
      if (layout) {
        const { imgW, imgH, crop, drawW } = layout
        // Rasterize stroke onto full proxy mask
        const maskCanvas = document.createElement('canvas')
        maskCanvas.width = imgW
        maskCanvas.height = imgH
        const mctx = maskCanvas.getContext('2d')
        if (mctx) {
          mctx.fillStyle = '#000000'
          mctx.fillRect(0, 0, imgW, imgH)
          mctx.strokeStyle = '#ffffff'
          mctx.lineWidth = Math.max(4, (brushSize / Math.max(1, drawW)) * crop.width)
          mctx.lineCap = 'round'
          mctx.lineJoin = 'round'
          mctx.beginPath()
          dragTarget.points.forEach((pt, idx) => {
            const mx = crop.x + pt.x * crop.width
            const my = crop.y + pt.y * crop.height
            if (idx === 0) mctx.moveTo(mx, my)
            else mctx.lineTo(mx, my)
          })
          mctx.stroke()
          const mData = mctx.getImageData(0, 0, imgW, imgH).data
          const maskBytes = new Uint8Array(imgW * imgH)
          for (let i = 0; i < imgW * imgH; i++) {
            maskBytes[i] = mData[i * 4] > 127 ? 255 : 0
          }
          onApplyInpaint(maskBytes, imgW, imgH)
        }
      }
      setBrushStroke([])
    }
    setDragTarget(null)
  }

  // Empty Photo-First Landing State
  if (!image) {
    return (
      <div className="canvas-stage empty-stage" ref={hostRef}>
        <div className="empty-card">
          <div className="empty-badge">
            <Sparkles size={14} />
            <span>URBAN SKETCH &amp; WATERCOLOR ATELIER</span>
          </div>
          <h2>스케치할 현장 사진을 불러오세요</h2>
          <p>
            스마트폰으로 바로 찍거나 사진 파일을 올리면, 원근 보정 · 깔끔한 펜선 추출 ·
            <br />
            투명 수채화 물 농도(Tea · Milk · Honey) 설계도까지 한 번에 준비해 드려요.
          </p>

          <div className="empty-actions">
            <button className="empty-btn primary" onClick={onCapturePhoto}>
              <Camera size={18} />
              <span>카메라로 사진 찍기</span>
            </button>
            <button className="empty-btn secondary" onClick={onUploadPhoto}>
              <Upload size={18} />
              <span>앨범 · 파일에서 선택</span>
            </button>
          </div>

          <div className="empty-drop-hint">
            <ImagePlus size={15} />
            <span>여기에 JPG, PNG, WEBP 사진을 끌어다 놓을 수도 있어요 · 100% 기기 내 로컬 처리</span>
          </div>

          <div className="empty-samples">
            <div className="empty-samples-head">
              <span>투시별 사진 샘플을 선택해 기능 테스트</span>
            </div>
            <div className="sample-grid">
              {PERSPECTIVE_TEST_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="sample-card"
                  onClick={() => onSelectSample(sample)}
                >
                  <img src={sample.thumbnailUrl} alt={`${sample.badge} ${sample.title}`} loading="lazy" />
                  <div className="sample-meta">
                    <span className="sample-badge">{sample.badge}</span>
                    <b>{sample.title}</b>
                    <small>{sample.subtitle}</small>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const modeLabels: Record<string, string> = {
    frame: '구도 · 원근',
    line: '펜선 · 단순화',
    color: '수채화 · 명도',
    review: '비교 · 레슨 시트',
  }

  return (
    <div
      className={`canvas-stage ${inpaintMode && mode === 'frame' ? 'inpaint-cursor' : ''}`}
      ref={hostRef}
      onWheel={(e) => {
        e.preventDefault()
        setZoom(zoom + (e.deltaY < 0 ? 0.08 : -0.08))
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        setCursorStagePos(null)
        if (dragTarget) handlePointerUp()
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvasRef} className="art-canvas" />

      <div className="stage-top-left">
        <span className="view-pill">
          <span className="live-dot" />
          {modeLabels[mode]}
        </span>
        <span className="view-info">
          {image.width} × {image.height} · {Math.round(zoom * 100)}%
        </span>
        {inpaintMode && mode === 'frame' && (
          <span className="view-pill warn-pill">
            <Eraser size={12} /> 전깃줄·방해물 문지르기
          </span>
        )}
      </div>

      <div className="stage-top-right">
        <button
          className={`canvas-chip ${splitEnabled ? 'chip-active' : ''}`}
          onClick={() => setSplitEnabled(!splitEnabled)}
          title="원본과 현재 작업 화면을 좌우로 나누어 비교"
        >
          <ArrowLeftRight size={14} />
          <span>전후 비교</span>
        </button>
        <button
          className={`canvas-chip ${originalHold ? 'chip-active' : ''}`}
          onPointerDown={() => setOriginalHold(true)}
          onPointerUp={() => setOriginalHold(false)}
          onPointerLeave={() => setOriginalHold(false)}
          onPointerCancel={() => setOriginalHold(false)}
          title="누르고 있는 동안 원본 사진 보기"
        >
          <Eye size={14} />
          <span>원본 누르기</span>
        </button>
        {mode === 'frame' && (
          <button
            className={`canvas-chip ${showGuides ? 'chip-active' : ''}`}
            onClick={() => setShowGuides(!showGuides)}
            title="구도 가이드 선 켜기/끄기"
          >
            <Grid2X2 size={14} />
            <span>가이드</span>
          </button>
        )}
      </div>

      {splitEnabled && !originalHold && (
        <div
          className="split-hit"
          onPointerDown={(e) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            const rect = e.currentTarget.getBoundingClientRect()
            setSplit(((e.clientX - rect.left) / rect.width) * 100)
          }}
          onPointerMove={(e) => {
            if (e.buttons) {
              const rect = e.currentTarget.getBoundingClientRect()
              setSplit(((e.clientX - rect.left) / rect.width) * 100)
            }
          }}
        >
          <div className="split-labels">
            <span>원본 PHOTO</span>
            <span>아틀리에 STUDY</span>
          </div>
        </div>
      )}

      <div className="stage-bottom-left">
        <div className="image-chip">
          <span className="image-thumb">
            <FileImage size={15} />
          </span>
          <span>
            <b>{image.name}</b>
            <small>
              {image.width}×{image.height} · {((image.width * image.height) / 1e6).toFixed(1)} MP
            </small>
          </span>
          <button className="tiny-icon" onClick={onUploadPhoto} title="다른 사진으로 교체">
            <Upload size={15} />
          </button>
        </div>
        <button className="add-photo" onClick={onUploadPhoto} title="앨범 · 파일에서 사진 선택">
          <Plus size={15} />
          <span>사진 바꾸기</span>
        </button>
        <button className="camera-photo" onClick={onCapturePhoto} title="카메라로 촬영">
          <Camera size={15} />
          <span>촬영</span>
        </button>
        <div className="sample-switcher-wrap">
          <button
            type="button"
            className="camera-photo"
            onClick={() => setShowSampleMenu((v) => !v)}
            title="1·2·3점 투시 샘플 사진 전환"
          >
            <Sparkles size={15} />
            <span>투시 샘플</span>
          </button>
          {showSampleMenu && (
            <div className="sample-popover">
              {PERSPECTIVE_TEST_SAMPLES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="sample-popover-item"
                  onClick={() => {
                    setShowSampleMenu(false)
                    onSelectSample(sample)
                  }}
                >
                  <img src={sample.thumbnailUrl} alt={sample.title} />
                  <span>
                    <b>
                      {sample.badge} · {sample.title}
                    </b>
                    <small>{sample.subtitle}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="zoom-controls">
        <button onClick={() => setZoom(zoom - 0.15)} title="축소" aria-label="축소">
          <ZoomOut size={16} />
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom(zoom + 0.15)} title="확대" aria-label="확대">
          <ZoomIn size={16} />
        </button>
        <i />
        <button
          onClick={() => {
            setZoom(1)
            setPan({ x: 0, y: 0 })
          }}
          title="화면 맞춤"
          aria-label="화면 맞춤"
        >
          <Focus size={16} />
        </button>
      </div>

      <div className="canvas-hint">
        <Move size={12} />
        <span>드래그 이동 · 휠 확대 · 길게 눌러 원본 비교</span>
      </div>
    </div>
  )
}
