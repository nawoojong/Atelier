import { cropForRatio } from '../constants/paperRatios'
import type { ValueZoneStat } from '../store/useAtelierStore'
import type { PigmentMatch } from './colorScience'
import type { VanishingAnalysis } from './homography'

export interface LessonSheetInput {
  projectName: string
  paperRatio: string
  cropOffset: { x: number; y: number }
  width: number
  height: number
  framedData: ImageData
  lineData: ImageData
  valueMapData: ImageData
  watercolorData: ImageData
  vanishingAnalysis: VanishingAnalysis | null
  zoneStats: ValueZoneStat[]
  pigments: PigmentMatch[]
  notes: string
}

function imageDataToCanvas(data: ImageData): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = data.width
  c.height = data.height
  c.getContext('2d')?.putImageData(data, 0, 0)
  return c
}

function drawCroppedPanel(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  crop: { x: number; y: number; width: number; height: number },
  box: { x: number; y: number; w: number; h: number },
  label: string,
  sublabel: string,
  vanishing?: VanishingAnalysis | null,
) {
  ctx.save()
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#d5d0c4'
  ctx.lineWidth = 2
  ctx.fillRect(box.x, box.y, box.w, box.h)
  ctx.strokeRect(box.x, box.y, box.w, box.h)

  // Header strip inside panel
  ctx.fillStyle = '#2c2d29'
  ctx.font = 'bold 22px Manrope, "Noto Sans KR", sans-serif'
  ctx.fillText(label, box.x + 18, box.y + 34)
  ctx.fillStyle = '#75746b'
  ctx.font = '500 16px "DM Mono", "Noto Sans KR", sans-serif'
  ctx.fillText(sublabel, box.x + 18, box.y + 58)

  const pad = 16
  const innerX = box.x + pad
  const innerY = box.y + 72
  const innerW = box.w - pad * 2
  const innerH = box.h - 72 - pad

  const scale = Math.min(innerW / crop.width, innerH / crop.height)
  const drawW = crop.width * scale
  const drawH = crop.height * scale
  const dx = innerX + (innerW - drawW) / 2
  const dy = innerY + (innerH - drawH) / 2

  ctx.save()
  ctx.beginPath()
  ctx.rect(dx, dy, drawW, drawH)
  ctx.clip()
  ctx.drawImage(
    sourceCanvas,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    dx,
    dy,
    drawW,
    drawH,
  )

  // Optional Horizon & Vanishing Point vectors for Panel 1
  if (vanishing) {
    const mapX = (nx: number) => dx + ((nx * sourceCanvas.width - crop.x) / crop.width) * drawW
    const mapY = (ny: number) => dy + ((ny * sourceCanvas.height - crop.y) / crop.height) * drawH

    if (vanishing.horizonY !== null) {
      const hy = mapY(vanishing.horizonY)
      ctx.strokeStyle = 'rgba(218, 92, 66, 0.85)'
      ctx.lineWidth = 2.5
      ctx.setLineDash([10, 8])
      ctx.beginPath()
      ctx.moveTo(dx, hy)
      ctx.lineTo(dx + drawW, hy)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = 'rgba(218, 92, 66, 0.9)'
      ctx.font = 'bold 16px "DM Mono", sans-serif'
      ctx.fillText('EYE LEVEL', dx + 10, Math.max(dy + 22, hy - 8))
    }

    vanishing.guideSegments.forEach((seg) => {
      const vp = vanishing.vanishingPoints[seg.vpIndex]
      if (!vp) return
      ctx.strokeStyle = seg.vpIndex === 0 ? 'rgba(66, 148, 196, 0.7)' : 'rgba(186, 128, 52, 0.7)'
      ctx.lineWidth = 1.6
      ctx.setLineDash([6, 6])
      ctx.beginPath()
      ctx.moveTo(mapX(seg.x1), mapY(seg.y1))
      ctx.lineTo(mapX(vp.x), mapY(vp.y))
      ctx.stroke()
    })
    ctx.setLineDash([])
  }

  ctx.restore()
  ctx.strokeStyle = '#e0dbd0'
  ctx.lineWidth = 1.5
  ctx.strokeRect(dx, dy, drawW, drawH)
  ctx.restore()
}

/**
 * Generates an A4 Landscape (2480 x 1754 px @ ~210dpi) 5-section Urban Sketch & Watercolor Lesson Sheet.
 */
export function renderLessonSheetCanvas(input: LessonSheetInput): HTMLCanvasElement {
  const sheetW = 2480
  const sheetH = 1754
  const canvas = document.createElement('canvas')
  canvas.width = sheetW
  canvas.height = sheetH

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unavailable')

  // Warm watercolor paper background
  ctx.fillStyle = '#f6f3ec'
  ctx.fillRect(0, 0, sheetW, sheetH)

  // Header bar
  const margin = 64
  ctx.fillStyle = '#232421'
  ctx.font = '700 34px Manrope, "Noto Sans KR", sans-serif'
  ctx.fillText(`ATELIER LESSON SHEET — ${input.projectName || 'Urban Sketch Study'}`, margin, 78)

  ctx.fillStyle = '#6f6e66'
  ctx.font = '500 20px "DM Mono", "Noto Sans KR", sans-serif'
  const dateStr = new Date().toLocaleDateString('ko-KR')
  ctx.fillText(
    `종이 규격: ${input.paperRatio}  ·  ${Math.round(input.width)}×${Math.round(input.height)} px  ·  ${dateStr}`,
    margin,
    112,
  )

  ctx.strokeStyle = '#d3cec2'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(margin, 132)
  ctx.lineTo(sheetW - margin, 132)
  ctx.stroke()

  const crop = cropForRatio(
    input.width,
    input.height,
    input.paperRatio,
    input.cropOffset.x,
    input.cropOffset.y,
  )

  const framedCanvas = imageDataToCanvas(input.framedData)
  const lineCanvas = imageDataToCanvas(input.lineData)
  const valueCanvas = imageDataToCanvas(input.valueMapData)
  const wcCanvas = imageDataToCanvas(input.watercolorData)

  // 2x2 grid on left+center (approx 68% width) + Palette & Notes column on right (approx 30%)
  const gridTop = 156
  const gap = 24
  const rightColW = 640
  const gridW = sheetW - margin * 2 - rightColW - gap
  const panelW = (gridW - gap) / 2
  const panelH = (sheetH - gridTop - margin - gap) / 2

  drawCroppedPanel(
    ctx,
    framedCanvas,
    crop,
    { x: margin, y: gridTop, w: panelW, h: panelH },
    '01. 구도 · 투시 & 눈높이선',
    'COMPOSITION & HORIZON / VANISHING POINT',
    input.vanishingAnalysis,
  )

  drawCroppedPanel(
    ctx,
    lineCanvas,
    crop,
    { x: margin + panelW + gap, y: gridTop, w: panelW, h: panelH },
    '02. 클린 펜 스케치 가이드',
    'STRUCTURAL PEN LINE STUDY',
  )

  const valueSummary = input.zoneStats.map((z) => `${z.label} ${z.pct}%`).join(' · ')
  drawCroppedPanel(
    ctx,
    valueCanvas,
    crop,
    { x: margin, y: gridTop + panelH + gap, w: panelW, h: panelH },
    '03. 물 농도 3단계 명도 맵',
    valueSummary,
  )

  drawCroppedPanel(
    ctx,
    wcCanvas,
    crop,
    { x: margin + panelW + gap, y: gridTop + panelH + gap, w: panelW, h: panelH },
    '04. 맑은 수채화 시선 레퍼런스',
    'WATERCOLOR VISION TRANSLATION',
  )

  // Section 5: Right column (Pigments + Value Legend + Sketching Notes)
  const rx = margin + gridW + gap
  const ry = gridTop
  const rh = sheetH - gridTop - margin
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = '#d5d0c4'
  ctx.lineWidth = 2
  ctx.fillRect(rx, ry, rightColW, rh)
  ctx.strokeRect(rx, ry, rightColW, rh)

  ctx.fillStyle = '#2c2d29'
  ctx.font = 'bold 24px Manrope, "Noto Sans KR", sans-serif'
  ctx.fillText('05. 추천 수채화 팔레트 & 메모', rx + 26, ry + 42)
  ctx.fillStyle = '#75746b'
  ctx.font = '500 16px "DM Mono", sans-serif'
  ctx.fillText('PIGMENT MIXES & TEA · MILK · HONEY NOTES', rx + 26, ry + 68)

  let cursorY = ry + 110
  const pigments = input.pigments.slice(0, 5)
  if (pigments.length === 0) {
    ctx.fillStyle = '#7c7b72'
    ctx.font = '18px "Noto Sans KR", sans-serif'
    ctx.fillText('추출된 팔레트 데이터가 없습니다.', rx + 26, cursorY)
    cursorY += 48
  } else {
    for (const p of pigments) {
      // Swatch circle (extracted color + primary + secondary)
      ctx.fillStyle = p.extractedHex
      ctx.beginPath()
      ctx.arc(rx + 46, cursorY + 18, 20, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#cfc9bc'
      ctx.lineWidth = 1.5
      ctx.stroke()

      const [pr, pg, pb] = p.primary.rgb
      ctx.fillStyle = `rgb(${pr}, ${pg}, ${pb})`
      ctx.beginPath()
      ctx.arc(rx + 74, cursorY + 18, 14, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()

      if (p.secondary) {
        const [sr, sg, sb] = p.secondary.rgb
        ctx.fillStyle = `rgb(${sr}, ${sg}, ${sb})`
        ctx.beginPath()
        ctx.arc(rx + 96, cursorY + 18, 14, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }

      const title = p.secondary
        ? `${p.primary.nameKo} + ${p.secondary.nameKo}`
        : `${p.primary.nameKo} (${p.primary.pigmentCode})`
      ctx.fillStyle = '#252622'
      ctx.font = 'bold 19px "Noto Sans KR", sans-serif'
      ctx.fillText(`${title} · ${p.weightPct}%`, rx + 124, cursorY + 14)

      ctx.fillStyle = '#6f6e66'
      ctx.font = '16px "Noto Sans KR", sans-serif'
      ctx.fillText(p.mixGuide, rx + 124, cursorY + 40)

      cursorY += 84
    }
  }

  // Tea-Milk-Honey quick guide bar
  cursorY += 16
  ctx.strokeStyle = '#e5e0d5'
  ctx.beginPath()
  ctx.moveTo(rx + 26, cursorY)
  ctx.lineTo(rx + rightColW - 26, cursorY)
  ctx.stroke()
  cursorY += 36

  ctx.fillStyle = '#2c2d29'
  ctx.font = 'bold 20px "Noto Sans KR", sans-serif'
  ctx.fillText('채색 순서 요약 (Light → Dark)', rx + 26, cursorY)
  cursorY += 34

  for (const z of input.zoneStats) {
    ctx.fillStyle = z.color
    ctx.fillRect(rx + 26, cursorY - 16, 22, 22)
    ctx.strokeStyle = '#b9b4a8'
    ctx.strokeRect(rx + 26, cursorY - 16, 22, 22)

    ctx.fillStyle = '#2d2e29'
    ctx.font = 'bold 17px "Noto Sans KR", sans-serif'
    ctx.fillText(`${z.ko} (${z.pct}%)`, rx + 60, cursorY)

    ctx.fillStyle = '#6f6e66'
    ctx.font = '15px "Noto Sans KR", sans-serif'
    ctx.fillText(z.detail, rx + 215, cursorY)
    cursorY += 38
  }

  // Ruled Notes area at bottom right
  cursorY += 20
  ctx.fillStyle = '#2c2d29'
  ctx.font = 'bold 20px "Noto Sans KR", sans-serif'
  ctx.fillText('스케치 메모 (Sketching Notes)', rx + 26, cursorY)
  cursorY += 24

  if (input.notes.trim()) {
    ctx.fillStyle = '#3c3d37'
    ctx.font = '18px "Noto Sans KR", sans-serif'
    const lines = input.notes.split('\n').slice(0, 6)
    lines.forEach((line, idx) => {
      ctx.fillText(line.slice(0, 42), rx + 26, cursorY + 30 + idx * 42)
    })
  }

  ctx.strokeStyle = '#ded9cd'
  ctx.lineWidth = 1.5
  for (let ly = cursorY + 40; ly < ry + rh - 36; ly += 42) {
    ctx.beginPath()
    ctx.moveTo(rx + 26, ly)
    ctx.lineTo(rx + rightColW - 26, ly)
    ctx.stroke()
  }

  return canvas
}
