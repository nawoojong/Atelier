import type { CV } from '@techstark/opencv-js'
import cvRaw from '@techstark/opencv-js'

let cvInstance: CV | null = null
let cvPromise: Promise<CV> | null = null

export function getCvSync(): CV | null {
  return cvInstance
}

export async function getCv(): Promise<CV> {
  if (cvInstance) return cvInstance
  if (cvPromise) return cvPromise

  cvPromise = (async () => {
    let candidate: unknown = cvRaw
    if (
      candidate instanceof Promise ||
      (candidate && typeof (candidate as { then?: unknown }).then === 'function')
    ) {
      candidate = await (candidate as Promise<CV>)
    }
    const cvObj = candidate as CV & { onRuntimeInitialized?: () => void }
    if (!cvObj.Mat) {
      await new Promise<void>((resolve) => {
        const prev = cvObj.onRuntimeInitialized
        cvObj.onRuntimeInitialized = () => {
          prev?.()
          resolve()
        }
      })
    }
    cvInstance = cvObj
    return cvObj
  })()

  return cvPromise
}
