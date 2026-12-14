import type { CV, Mat } from '@techstark/opencv-js'

export type TrackFn = <M extends { delete(): void }>(mat: M) => M

export function withMatScope<T>(fn: (track: TrackFn) => T): T {
  const allocated: Array<{ delete(): void }> = []
  const track: TrackFn = <M extends { delete(): void }>(mat: M): M => {
    allocated.push(mat)
    return mat
  }
  try {
    return fn(track)
  } finally {
    for (let i = allocated.length - 1; i >= 0; i--) {
      try {
        allocated[i].delete()
      } catch {
        // Ignore already-deleted Mat instances
      }
    }
  }
}

export function rgbaBufferToMat(
  cv: CV,
  track: TrackFn,
  pixels: ArrayBuffer | Uint8ClampedArray,
  width: number,
  height: number,
): Mat {
  const view = pixels instanceof Uint8ClampedArray ? pixels : new Uint8ClampedArray(pixels)
  return track(cv.matFromArray(height, width, cv.CV_8UC4, view))
}

export function matToRgbaBuffer(cv: CV, track: TrackFn, mat: Mat): ArrayBuffer {
  let rgba = mat
  if (mat.channels() === 3) {
    rgba = track(new cv.Mat())
    cv.cvtColor(mat, rgba, cv.COLOR_RGB2RGBA)
  } else if (mat.channels() === 1) {
    rgba = track(new cv.Mat())
    cv.cvtColor(mat, rgba, cv.COLOR_GRAY2RGBA)
  }
  const copy = new Uint8ClampedArray(rgba.data)
  return copy.buffer
}
