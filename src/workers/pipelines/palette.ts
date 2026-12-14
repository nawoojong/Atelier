import type { CV, Mat } from '@techstark/opencv-js'
import { matchWatercolorPigment, type PigmentMatch } from '../../utils/colorScience'
import { withMatScope } from '../memoryGuard'

/**
 * Extracts K dominant colors from the Watercolor-Vision translated RGB image
 * using OpenCV K-Means, then matches each cluster center to real single-pigment
 * watercolor paints in CIE Lab space.
 */
export function extractWatercolorPalette(
  cv: CV,
  rgbMat: Mat,
  k = 6,
): PigmentMatch[] {
  return withMatScope((track) => {
    const maxSampleEdge = 128
    const scale = Math.min(1, maxSampleEdge / Math.max(rgbMat.cols, rgbMat.rows))
    const sw = Math.max(8, Math.round(rgbMat.cols * scale))
    const sh = Math.max(8, Math.round(rgbMat.rows * scale))

    const small = track(new cv.Mat())
    cv.resize(rgbMat, small, new cv.Size(sw, sh), 0, 0, cv.INTER_AREA)

    const nSamples = sw * sh
    const samples = track(new cv.Mat(nSamples, 3, cv.CV_32F))
    const smallData = small.data
    const sampleFloats = samples.data32F

    for (let i = 0; i < nSamples; i++) {
      const p = i * 3
      sampleFloats[p] = smallData[p]
      sampleFloats[p + 1] = smallData[p + 1]
      sampleFloats[p + 2] = smallData[p + 2]
    }

    const clusterCount = Math.min(k, Math.max(2, nSamples))
    const labels = track(new cv.Mat())
    const centers = track(new cv.Mat())
    const criteria = new cv.TermCriteria(
      cv.TermCriteria_EPS + cv.TermCriteria_MAX_ITER,
      12,
      1.0,
    )

    const ppCenters = (cv as unknown as { KMEANS_PP_CENTERS?: number }).KMEANS_PP_CENTERS ?? 2
    cv.kmeans(samples, clusterCount, labels, criteria, 3, ppCenters, centers)

    const counts = new Uint32Array(clusterCount)
    const labelData = labels.data32S
    for (let i = 0; i < nSamples; i++) {
      const lbl = labelData[i]
      if (lbl >= 0 && lbl < clusterCount) counts[lbl]++
    }

    const centerFloats = centers.data32F
    const clusters: Array<{ rgb: [number, number, number]; count: number }> = []
    for (let c = 0; c < clusterCount; c++) {
      const r = Math.max(0, Math.min(255, Math.round(centerFloats[c * 3])))
      const g = Math.max(0, Math.min(255, Math.round(centerFloats[c * 3 + 1])))
      const b = Math.max(0, Math.min(255, Math.round(centerFloats[c * 3 + 2])))
      // Skip near-pure white paper background from pigment swatches if it's >= 244
      if (r > 245 && g > 244 && b > 240 && clusters.length >= 2) continue
      clusters.push({ rgb: [r, g, b], count: counts[c] })
    }

    clusters.sort((a, b) => b.count - a.count)

    const matches: PigmentMatch[] = []
    const seenPigmentPairs = new Set<string>()

    for (const cluster of clusters) {
      const weightPct = Math.max(1, Math.round((cluster.count / nSamples) * 100))
      const match = matchWatercolorPigment(cluster.rgb, weightPct)
      const pairKey = `${match.primary.id}+${match.secondary?.id ?? ''}`
      if (!seenPigmentPairs.has(pairKey)) {
        seenPigmentPairs.add(pairKey)
        matches.push(match)
      }
      if (matches.length >= 5) break
    }

    return matches
  })
}
