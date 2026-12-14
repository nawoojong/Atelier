export interface Point2D {
  x: number
  y: number
}

export interface LineSegment {
  p1: Point2D
  p2: Point2D
}

export interface VanishingAnalysis {
  horizonY: number | null // normalized [0..1] (can extend outside [0, 1])
  vanishingPoints: Point2D[] // normalized coordinates relative to image dimensions
  detectedVerticalTiltDeg: number
  guideSegments: Array<{ x1: number; y1: number; x2: number; y2: number; vpIndex: number }>
}

/**
 * Computes a 3x3 planar homography matrix H mapping 4 source points -> 4 destination points
 * using Gaussian elimination (8-DOF DLT). Returns row-major 9-element array.
 */
export function computeHomographyMatrix(
  src: [Point2D, Point2D, Point2D, Point2D],
  dst: [Point2D, Point2D, Point2D, Point2D],
): number[] {
  const A: number[][] = []
  const b: number[] = []

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x
    const sy = src[i].y
    const dx = dst[i].x
    const dy = dst[i].y

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy])
    b.push(dx)
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy])
    b.push(dy)
  }

  // Solve 8x8 linear system with partial pivoting
  const n = 8
  const M = A.map((row, idx) => [...row, b[idx]])

  for (let col = 0; col < n; col++) {
    let maxRow = col
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[maxRow][col])) {
        maxRow = row
      }
    }
    const tmp = M[col]
    M[col] = M[maxRow]
    M[maxRow] = tmp

    const pivot = M[col][col]
    if (Math.abs(pivot) < 1e-10) {
      return [1, 0, 0, 0, 1, 0, 0, 0, 1]
    }
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot
    }
    for (let row = 0; row < n; row++) {
      if (row === col) continue
      const factor = M[row][col]
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j]
      }
    }
  }

  return [
    M[0][n], M[1][n], M[2][n],
    M[3][n], M[4][n], M[5][n],
    M[6][n], M[7][n], 1,
  ]
}

/**
 * Given two normalized vertical reference lines (left & right building edges),
 * computes 4 source quad corners and 4 rectified destination corners so both edges become truly vertical.
 */
export function computeVerticalRectificationQuad(
  leftLine: LineSegment,
  rightLine: LineSegment,
  strength: number, // 0..1
): { src: [Point2D, Point2D, Point2D, Point2D]; dst: [Point2D, Point2D, Point2D, Point2D] } {
  const orderTopBottom = (seg: LineSegment): [Point2D, Point2D] =>
    seg.p1.y <= seg.p2.y ? [seg.p1, seg.p2] : [seg.p2, seg.p1]

  const [lt, lb] = orderTopBottom(leftLine)
  const [rt, rb] = orderTopBottom(rightLine)

  // Extend each line to y = 0.1 and y = 0.9 for stable quad anchors
  const evalAtY = (top: Point2D, bot: Point2D, targetY: number): Point2D => {
    const dy = bot.y - top.y
    if (Math.abs(dy) < 1e-4) return { x: top.x, y: targetY }
    const t = (targetY - top.y) / dy
    return { x: top.x + (bot.x - top.x) * t, y: targetY }
  }

  const yTop = 0.12
  const yBot = 0.88

  const sTL = evalAtY(lt, lb, yTop)
  const sBL = evalAtY(lt, lb, yBot)
  const sTR = evalAtY(rt, rb, yTop)
  const sBR = evalAtY(rt, rb, yBot)

  // Average x of each segment keeps building width balanced while removing keystone convergence
  const targetLeftX = (sTL.x + sBL.x) / 2
  const targetRightX = (sTR.x + sBR.x) / 2

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t

  const dTL = { x: lerp(sTL.x, targetLeftX, strength), y: yTop }
  const dBL = { x: lerp(sBL.x, targetLeftX, strength), y: yBot }
  const dTR = { x: lerp(sTR.x, targetRightX, strength), y: yTop }
  const dBR = { x: lerp(sBR.x, targetRightX, strength), y: yBot }

  return {
    src: [sTL, sTR, sBR, sBL],
    dst: [dTL, dTR, dBR, dBL],
  }
}

export const DEFAULT_SKETCH_CORNERS: [Point2D, Point2D, Point2D, Point2D] = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
]
