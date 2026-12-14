import { Check, Layers2, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useAtelierStore, type InkColor } from '../../store/useAtelierStore'
import { SectionTitle, Slider, Toggle } from '../common/Controls'

const INK_CHOICES: Array<{ id: InkColor; label: string; color: string }> = [
  { id: 'sepia', label: '따뜻한 세피아', color: '#3a2c22' },
  { id: 'charcoal', label: '먹색 차콜', color: '#20211f' },
  { id: 'indigo', label: '인디고 잉크', color: '#223452' },
  { id: 'walnut', label: '호두나무 갈색', color: '#583a2a' },
]

export function LinePanel() {
  const {
    lineMode,
    massSimplifyView,
    simplification,
    lineWeight,
    inkColor,
    ghostPhoto,
    ghostOpacity,
    setLineMode,
    setMassSimplifyView,
    setSimplification,
    setLineWeight,
    setInkColor,
    setGhostPhoto,
    setGhostOpacity,
    resetModeParameters,
  } = useAtelierStore()

  return (
    <>
      <section className="panel-section">
        <SectionTitle icon={<Layers2 size={14} />} title="선의 언어" />
        <div className="line-modes">
          <button
            type="button"
            className={`line-mode ${lineMode === 'pen' && !massSimplifyView ? 'active' : ''}`}
            onClick={() => {
              setMassSimplifyView(false)
              setLineMode('pen')
            }}
          >
            <span className="line-preview pen-preview" />
            <b>클린 펜선 (XDoG)</b>
            <small>강약 있는 드로잉 펜선</small>
            {lineMode === 'pen' && !massSimplifyView && <Check size={14} />}
          </button>
          <button
            type="button"
            className={`line-mode ${lineMode === 'contour' && !massSimplifyView ? 'active' : ''}`}
            onClick={() => {
              setMassSimplifyView(false)
              setLineMode('contour')
            }}
          >
            <span className="line-preview contour-preview" />
            <b>구조 윤곽선 (Contour)</b>
            <small>자잘한 노이즈 완전 제거</small>
            {lineMode === 'contour' && !massSimplifyView && <Check size={14} />}
          </button>
        </div>

        <div className="setting-row mass-toggle-row">
          <div>
            <b>큰 덩어리(Mass) 단순화 뷰</b>
            <small>벽돌·나뭇잎 질감을 뭉개 실루엣만 먼저 확인해요</small>
          </div>
          <Toggle
            checked={massSimplifyView}
            onChange={setMassSimplifyView}
            label="큰 덩어리 단순화 뷰"
          />
        </div>
      </section>

      <section className="panel-section">
        <SectionTitle
          icon={<SlidersHorizontal size={14} />}
          title="선 다듬기"
          right="초기화"
          onRightClick={resetModeParameters}
        />
        <Slider
          label="형태 단순화"
          detail="노이즈 제거"
          value={simplification}
          onChange={setSimplification}
          left="세밀하게"
          right="큰 선만"
        />
        {!massSimplifyView && (
          <>
            <Slider
              label="펜 굵기"
              value={lineWeight}
              onChange={setLineWeight}
              left="세필 0.1"
              right="굵은 펜 0.8"
            />
            <div className="ink-picker">
              <span className="ink-label">잉크 색상</span>
              <div className="ink-options">
                {INK_CHOICES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`ink-chip ${inkColor === c.id ? 'selected' : ''}`}
                    onClick={() => setInkColor(c.id)}
                    title={c.label}
                  >
                    <i style={{ background: c.color }} />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

      {!massSimplifyView && (
        <section className="panel-section ghost-section">
          <div className="setting-row">
            <div>
              <b>원본 사진 겹치기 (Ghost)</b>
              <small>추출된 펜선 아래에 사진을 옅게 깔아 확인해요</small>
            </div>
            <Toggle
              checked={ghostPhoto}
              onChange={setGhostPhoto}
              label="원본 사진 겹치기"
            />
          </div>
          {ghostPhoto && (
            <Slider
              label="원본 사진 투명도"
              value={ghostOpacity}
              onChange={setGhostOpacity}
              suffix="%"
            />
          )}
        </section>
      )}

      <div className="soft-tip">
        <Sparkles size={14} />
        <span>
          <b>펜 선을 다 그릴 필요는 없어요.</b>
          <br />
          단순화 값을 높여 건물 실루엣과 창문 리듬만 먼저 잡아보세요.
        </span>
      </div>
    </>
  )
}
