import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Camera,
  ChevronRight,
  FileImage,
  ImagePlus,
  Layers2,
  RotateCcw,
  ScanLine,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react'
import { useAtelierStore, type CompareMode } from '../../store/useAtelierStore'
import { DEFAULT_SKETCH_CORNERS, type Point2D } from '../../utils/homography'
import { SectionTitle, Slider } from '../common/Controls'

interface ReviewPanelProps {
  onUploadSketch: () => void
  onCaptureSketch: () => void
  onClearSketch: () => void
  onExportLessonSheet: () => void
  isExportingSheet: boolean
}

const CORNER_LABELS = ['좌상', '우상', '우하', '좌하']

export function ReviewPanel({
  onUploadSketch,
  onCaptureSketch,
  onClearSketch,
  onExportLessonSheet,
  isExportingSheet,
}: ReviewPanelProps) {
  const {
    compareMode,
    compareOpacity,
    sketchImage,
    sketchAlignMode,
    sketchCorners,
    sketchMatchCount,
    lessonNotes,
    setCompareMode,
    setCompareOpacity,
    setSketchAlignMode,
    setSketchCorners,
    setLessonNotes,
  } = useAtelierStore()

  const padRef = useRef<HTMLDivElement>(null)
  const [draggingPin, setDraggingPin] = useState<number | null>(null)

  const updatePinFromEvent = (e: ReactPointerEvent<HTMLDivElement>, pinIndex: number) => {
    const pad = padRef.current
    if (!pad) return
    const rect = pad.getBoundingClientRect()
    const nx = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / rect.width))
    const ny = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / rect.height))
    const next = sketchCorners.map((pt, i) => (i === pinIndex ? { x: nx, y: ny } : pt)) as [
      Point2D,
      Point2D,
      Point2D,
      Point2D,
    ]
    setSketchCorners(next)
  }

  return (
    <>
      <section className="panel-section">
        <SectionTitle icon={<ArrowLeftRight size={14} />} title="비교 방식" />
        <div className="review-modes">
          {(
            [
              { id: 'curtain', label: '분할 커튼', icon: ArrowLeftRight },
              { id: 'overlay', label: '투명 겹치기', icon: Layers2 },
              { id: 'redline', label: '레드라인 체크', icon: ScanLine },
            ] as Array<{ id: CompareMode; label: string; icon: typeof ArrowLeftRight }>
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={compareMode === id ? 'selected' : ''}
              onClick={() => setCompareMode(id)}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {compareMode !== 'curtain' && (
          <Slider
            label={compareMode === 'redline' ? '레드라인 진하기' : '스케치 투명도'}
            value={compareOpacity}
            onChange={setCompareOpacity}
            suffix="%"
          />
        )}
      </section>

      <section className="panel-section">
        <SectionTitle
          icon={<ImagePlus size={14} />}
          title="내 스케치 정렬 비교"
          badge={sketchImage ? `${sketchImage.width}×${sketchImage.height}` : undefined}
        />

        {!sketchImage ? (
          <div className="sketch-upload-group">
            <button type="button" className="upload-sketch" onClick={onUploadSketch}>
              <Upload size={17} />
              <span>
                <b>종이 스케치 사진 불러오기</b>
                <small>그린 그림을 올려 원본 구도와 겹쳐 확인해요</small>
              </span>
              <ChevronRight size={15} />
            </button>
            <button type="button" className="upload-sketch-cam" onClick={onCaptureSketch}>
              <Camera size={15} />
              <span>카메라로 내 스케치 바로 촬영하기</span>
            </button>
          </div>
        ) : (
          <div className="sketch-loaded-box">
            <div className="sketch-header-row">
              <span className="sketch-filename">{sketchImage.name}</span>
              <div className="sketch-actions">
                <button type="button" onClick={onUploadSketch} title="다른 스케치 선택">
                  교체
                </button>
                <button type="button" onClick={onClearSketch} title="스케치 제거">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            <div className="segmented align-mode-seg">
              <button
                type="button"
                className={sketchAlignMode === 'pins' ? 'selected' : ''}
                onClick={() => setSketchAlignMode('pins')}
              >
                네 모서리 핀 맞추기
              </button>
              <button
                type="button"
                className={sketchAlignMode === 'auto' ? 'selected' : ''}
                onClick={() => setSketchAlignMode('auto')}
              >
                ORB 자동 정렬 {sketchMatchCount > 0 ? `(${sketchMatchCount})` : ''}
              </button>
            </div>

            {sketchAlignMode === 'pins' && (
              <div className="corner-pin-editor">
                <div
                  className="corner-pin-pad"
                  ref={padRef}
                  onPointerMove={(e) => {
                    if (draggingPin !== null) updatePinFromEvent(e, draggingPin)
                  }}
                  onPointerUp={() => setDraggingPin(null)}
                  onPointerCancel={() => setDraggingPin(null)}
                >
                  <img src={sketchImage.url} alt="내 스케치 모서리 정렬 미리보기" draggable={false} />
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="corner-quad-svg">
                    <polygon
                      points={sketchCorners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                      fill="rgba(224, 82, 62, 0.14)"
                      stroke="#e86452"
                      strokeWidth="1.2"
                    />
                  </svg>
                  {sketchCorners.map((pt, idx) => (
                    <button
                      key={CORNER_LABELS[idx]}
                      type="button"
                      className="corner-pin-handle"
                      style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        e.currentTarget.setPointerCapture(e.pointerId)
                        setDraggingPin(idx)
                      }}
                      title={`${CORNER_LABELS[idx]} 모서리 드래그`}
                    >
                      <span>{idx + 1}</span>
                    </button>
                  ))}
                </div>
                <div className="corner-pin-footer">
                  <small>스케치북 종이의 네 모서리로 핀 1~4를 옮겨주세요.</small>
                  <button
                    type="button"
                    className="mini-reset"
                    onClick={() => setSketchCorners(DEFAULT_SKETCH_CORNERS)}
                  >
                    <RotateCcw size={11} /> 핀 초기화
                  </button>
                </div>
              </div>
            )}

            {sketchAlignMode === 'auto' && (
              <div className="corner-help">
                <span className="corner-icon">⌗</span>
                <span>
                  {sketchMatchCount >= 10
                    ? `ORB 특징점 ${sketchMatchCount}개로 자동 정렬되었어요.`
                    : '연필/펜선은 자동 매칭이 어려울 수 있어요. 잘 맞지 않으면 [네 모서리 핀]을 사용해 주세요.'}
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="panel-section">
        <SectionTitle icon={<FileImage size={14} />} title="교육용 레슨 시트" badge="A4 LANDSCAPE" />
        <div className="lesson-preview">
          <div className="lesson-paper" aria-hidden="true">
            <div />
            <div />
            <div />
            <div />
            <div />
          </div>
          <div className="lesson-copy">
            <b>5단계 A4 워크시트 한 장에 담기</b>
            <small>구도·소실점 · 펜선 · Tea/Milk/Honey · 물감 팔레트 · 메모</small>
          </div>
        </div>
        <textarea
          className="lesson-notes-input"
          rows={3}
          placeholder="수업·스케치 메모를 적어두면 레슨 시트 오른쪽에 함께 인쇄돼요 (예: 하늘은 맑게 비우고 창틀만 Honey로 강조)"
          value={lessonNotes}
          onChange={(e) => setLessonNotes(e.target.value)}
        />
        <button
          type="button"
          className="button-export-full"
          disabled={isExportingSheet}
          onClick={onExportLessonSheet}
        >
          <ArrowDownToLine size={15} />
          <span>{isExportingSheet ? 'A4 레슨 시트 합성 중…' : 'A4 레슨 시트 PNG 다운로드'}</span>
          <ChevronRight size={14} />
        </button>
      </section>

      <div className="soft-tip review-tip">
        <Sparkles size={14} />
        <span>
          <b>레드라인 체크</b>를 켜면 내 펜선이 붉은 선으로 겹쳐 보여 비례가 틀어진 곳을 바로 찾을 수 있어요.
        </span>
      </div>
    </>
  )
}
