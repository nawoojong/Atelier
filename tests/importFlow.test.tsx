import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App'
import { useAtelierStore } from '../src/store/useAtelierStore'

// Mock Worker so App renders cleanly in jsdom without spawning real WASM worker
class MockWorker {
  onmessage: ((e: MessageEvent) => void) | null = null
  postMessage = vi.fn((msg: { type: string; id?: number; width?: number; height?: number }) => {
    if (msg.type === 'setBaseImage' && this.onmessage) {
      const buf = new ArrayBuffer((msg.width ?? 1) * (msg.height ?? 1) * 4)
      this.onmessage({
        data: {
          type: 'baseUpdated',
          id: msg.id,
          pixels: buf,
          width: msg.width ?? 1,
          height: msg.height ?? 1,
          version: 0,
          undoCount: 0,
          redoCount: 0,
          vanishingAnalysis: null,
        },
      } as MessageEvent)
    }
  })
  terminate = vi.fn()
}

describe('Photo-first import flow & UI controls', () => {
  beforeEach(() => {
    useAtelierStore.setState({
      image: null,
      sketchImage: null,
      mode: 'frame',
      errorBanner: null,
    })

    vi.stubGlobal('Worker', MockWorker)

    let urlCount = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:mock-${++urlCount}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    // Controllable Image mock for onload / onerror decode testing
    class MockImage {
      naturalWidth = 4032
      naturalHeight = 3024
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      private _src = ''
      get src() {
        return this._src
      }
      set src(val: string) {
        this._src = val
        queueMicrotask(() => {
          if (val.includes('corrupt')) {
            this.onerror?.()
          } else {
            this.onload?.()
          }
        })
      }
    }
    vi.stubGlobal('Image', MockImage)
  })

  it('starts in an empty photo-first state with user-provided 1pt/2pt/3pt samples', () => {
    render(<App />)
    expect(screen.getByText('스케치할 현장 사진을 불러오세요')).toBeInTheDocument()
    expect(screen.getByText('카메라로 사진 찍기')).toBeInTheDocument()
    expect(screen.getByText('앨범 · 파일에서 선택')).toBeInTheDocument()
    expect(screen.getByText('1점 투시')).toBeInTheDocument()
    expect(screen.getByText('2점 투시')).toBeInTheDocument()
    expect(screen.getByText('3점 투시')).toBeInTheDocument()
  })

  it.each([
    ['1점 투시', '중심 골목'],
    ['2점 투시', '코너 카페 거리'],
    ['3점 투시', '고층부 조감 거리'],
  ])('loads the %s photo sample on click', async (badge, title) => {
    render(<App />)
    fireEvent.click(screen.getByText(title))

    await waitFor(() => {
      expect(screen.getAllByText(`${badge} · ${title}`).length).toBeGreaterThan(0)
    })
  })

  it('wires camera input with accept="image/*" and capture="environment"', () => {
    render(<App />)
    const cameraInput = screen.getByLabelText('카메라로 사진 촬영') as HTMLInputElement
    expect(cameraInput).toHaveAttribute('accept', 'image/*')
    expect(cameraInput).toHaveAttribute('capture', 'environment')

    const albumInput = screen.getByLabelText('앨범에서 사진 선택') as HTMLInputElement
    expect(albumInput).toHaveAttribute('accept', 'image/*')
    expect(albumInput).not.toHaveAttribute('capture')
  })

  it('loads a large supported photo, displays its dimensions, and resets input so same file can be reselected', async () => {
    render(<App />)
    const albumInput = screen.getByLabelText('앨범에서 사진 선택') as HTMLInputElement
    const file = new File([new Uint8Array([1, 2, 3])], 'seoul-alley.jpg', { type: 'image/jpeg' })

    fireEvent.change(albumInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getAllByText('seoul-alley').length).toBeGreaterThan(0)
      expect(screen.getAllByText(/4032 × 3024/).length).toBeGreaterThan(0)
    })

    // Input value must be cleared so re-selecting the exact same file triggers onChange
    expect(albumInput.value).toBe('')
  })

  it('keeps the existing photo intact if the user cancels the file dialog (empty files)', async () => {
    render(<App />)
    const albumInput = screen.getByLabelText('앨범에서 사진 선택') as HTMLInputElement
    const file = new File([new Uint8Array([1, 2])], 'cafe.png', { type: 'image/png' })
    fireEvent.change(albumInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getAllByText('cafe').length).toBeGreaterThan(0)
    })

    // Simulate cancel (empty FileList)
    fireEvent.change(albumInput, { target: { files: [] } })
    expect(screen.getAllByText('cafe').length).toBeGreaterThan(0)
  })

  it('shows a clear error banner for unsupported files while keeping the current photo intact', async () => {
    render(<App />)
    const albumInput = screen.getByLabelText('앨범에서 사진 선택') as HTMLInputElement
    const valid = new File([new Uint8Array([1, 2])], 'plaza.jpg', { type: 'image/jpeg' })
    fireEvent.change(albumInput, { target: { files: [valid] } })

    await waitFor(() => {
      expect(screen.getAllByText('plaza').length).toBeGreaterThan(0)
    })

    const bad = new File([new Uint8Array([1, 2])], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(albumInput, { target: { files: [bad] } })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/지원되지 않는 파일 형식/)
    })
    expect(screen.getAllByText('plaza').length).toBeGreaterThan(0)
  })

  it('keeps primary reference photo untouched when uploading a separate user sketch in Review mode', async () => {
    render(<App />)
    const albumInput = screen.getByLabelText('앨범에서 사진 선택') as HTMLInputElement
    const refPhoto = new File([new Uint8Array([1, 2])], 'reference-building.jpg', {
      type: 'image/jpeg',
    })
    fireEvent.change(albumInput, { target: { files: [refPhoto] } })

    await waitFor(() => {
      expect(screen.getAllByText('reference-building').length).toBeGreaterThan(0)
    })

    // Switch to Review tab
    fireEvent.click(screen.getByText('비교 · 출력'))
    const sketchInput = screen.getByLabelText('앨범에서 내 스케치 사진 선택') as HTMLInputElement
    const sketchFile = new File([new Uint8Array([3, 4])], 'my-pencil-sketch.jpg', {
      type: 'image/jpeg',
    })
    fireEvent.change(sketchInput, { target: { files: [sketchFile] } })

    await waitFor(() => {
      expect(screen.getAllByText('my-pencil-sketch').length).toBeGreaterThan(0)
    })
    // Main photo is still reference-building!
    expect(screen.getAllByText('reference-building').length).toBeGreaterThan(0)
  })
})
