export interface PaperRatioPreset {
  id: string
  label: string
  shortLabel: string
  ratio: number | null // width / height, null = Free
  description: string
}

export const PAPER_RATIOS: PaperRatioPreset[] = [
  {
    id: 'Free',
    label: '자유 비율',
    shortLabel: 'Free',
    ratio: null,
    description: '원본 사진 비율 그대로 사용',
  },
  {
    id: 'Spread 2:1.4',
    label: '몰스킨/한네뮬레 펼침면',
    shortLabel: 'Spread 2:1.4',
    ratio: 2 / 1.4,
    description: '양면 스케치북 가로 파노라마 (1.43 : 1)',
  },
  {
    id: 'F4 / F6',
    label: '수채화 블록 F4 / F6',
    shortLabel: 'F4 / F6',
    ratio: 1.35,
    description: '전통 수채화지 규격 (1.35 : 1)',
  },
  {
    id: 'Traveler 1:1',
    label: '트래블러스 정방형',
    shortLabel: 'Traveler 1:1',
    ratio: 1,
    description: '트래블러스 노트 펼침면 · 스퀘어 (1 : 1)',
  },
  {
    id: 'Postcard',
    label: '엽서 사이즈',
    shortLabel: 'Postcard',
    ratio: 1.48,
    description: '어반스케치 엽서 규격 (1.48 : 1)',
  },
]

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export function cropForRatio(
  width: number,
  height: number,
  paperRatioId: string,
  offsetX = 0,
  offsetY = 0,
): CropRect {
  if (width <= 0 || height <= 0) return { x: 0, y: 0, width: 1, height: 1 }
  const preset = PAPER_RATIOS.find((p) => p.id === paperRatioId)
  const target = preset?.ratio ?? width / height
  const sourceRatio = width / height

  let cropW = width
  let cropH = height
  if (sourceRatio > target) {
    cropW = height * target
  } else {
    cropH = width / target
  }

  const maxShiftX = Math.max(0, (width - cropW) / 2)
  const maxShiftY = Math.max(0, (height - cropH) / 2)
  const clampedOffsetX = Math.max(-1, Math.min(1, offsetX))
  const clampedOffsetY = Math.max(-1, Math.min(1, offsetY))

  return {
    x: (width - cropW) / 2 + clampedOffsetX * maxShiftX,
    y: (height - cropH) / 2 + clampedOffsetY * maxShiftY,
    width: cropW,
    height: cropH,
  }
}
