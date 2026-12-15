import { useState } from 'react'
import { ChevronDown, ChevronUp, Layers2, Palette, Sparkles, WandSparkles } from 'lucide-react'
import { useAtelierStore } from '../../store/useAtelierStore'
import { SectionTitle, Slider, Toggle } from '../common/Controls'

export function ColorPanel() {
  const {
    visionEnabled,
    shadowLift,
    shadowTemp,
    valuesStep,
    showHighlightMask,
    diagnosis,
    zoneStats,
    pigments,
    setVisionEnabled,
    setShadowLift,
    setShadowTemp,
    setValuesStep,
    setShowHighlightMask,
  } = useAtelierStore()

  const [showAllPigments, setShowAllPigments] = useState(false)
  const darkPct = diagnosis ? Math.round(diagnosis.darkRatio * 100) : null

  return (
    <>
      <div className={`diagnostic ${diagnosis?.needsLift ? 'is-warning' : 'is-balanced'}`}>
        <span className="diagnostic-icon">
          <Sparkles size={15} />
        </span>
        <span>
          <b>
            {diagnosis?.needsLift
              ? `암부(${darkPct}%)가 깊어 탁해지기 쉬워요`
              : darkPct !== null
                ? `균형 잡힌 명도 분포예요 (암부 ${darkPct}%)`
                : 'CIE Lab 명도 분석 준비됨'}
          </b>
          <small>
            {diagnosis?.needsLift
              ? '맑은 수채화 시선으로 어둠을 투명하게 풀어보세요.'
              : '물 농도 3단계로 채색 순서를 계획해 보세요.'}
          </small>
        </span>
        <Toggle
          checked={visionEnabled}
          onChange={setVisionEnabled}
          label="맑은 수채화 시선 켜기"
        />
      </div>

      <section className="panel-section">
        <SectionTitle
          icon={<WandSparkles size={14} />}
          title="맑은 수채화 시선"
          badge={visionEnabled ? 'ON' : 'OFF'}
        />
        <Slider
          label="암부 구출 (Shadow Lift)"
          detail="Lab L*"
          value={shadowLift}
          onChange={setShadowLift}
          left="원본 어둠"
          right="투명하게"
          suffix="%"
        />
        <Slider
          label="그림자 색감 온도"
          value={shadowTemp}
          onChange={setShadowTemp}
          left="차가운 청보라"
          right="따뜻한 그레이"
        />
        <div className="shadow-tint" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      </section>

      <section className="panel-section value-section">
        <SectionTitle icon={<Layers2 size={14} />} title="물 농도 3단계 설계도" badge="Light → Dark" />
        <div className="zone-stack">
          {zoneStats.map((zone) => {
            const stepTarget = zone.zone === 0 ? 4 : zone.zone
            const active = valuesStep === stepTarget
            return (
              <button
                key={zone.label}
                type="button"
                onClick={() => setValuesStep(active ? 0 : stepTarget)}
                className={`zone-row ${active ? 'zone-active' : ''}`}
              >
                <span className="zone-dot" style={{ background: zone.color }} />
                <span className="zone-name">
                  <b>{zone.label}</b>
                  <small>{zone.ko}</small>
                </span>
                <span className="zone-track">
                  <i style={{ width: `${Math.min(100, zone.pct * 1.4)}%`, background: zone.color }} />
                </span>
                <span className="zone-pct">{zone.pct}%</span>
              </button>
            )
          })}
        </div>

        <div className="step-viewer">
          <button
            type="button"
            className={valuesStep === 0 ? 'selected' : ''}
            onClick={() => setValuesStep(0)}
          >
            전체 합본
          </button>
          <button
            type="button"
            className={valuesStep === 1 ? 'selected' : ''}
            onClick={() => setValuesStep(1)}
          >
            1. Tea
          </button>
          <button
            type="button"
            className={valuesStep === 2 ? 'selected' : ''}
            onClick={() => setValuesStep(2)}
          >
            2. Milk
          </button>
          <button
            type="button"
            className={valuesStep === 3 ? 'selected' : ''}
            onClick={() => setValuesStep(3)}
          >
            3. Honey
          </button>
          <button
            type="button"
            className={`highlight-toggle ${showHighlightMask || valuesStep === 4 ? 'selected' : ''}`}
            onClick={() => {
              if (showHighlightMask || valuesStep === 4) {
                setShowHighlightMask(false)
                if (valuesStep === 4) setValuesStep(0)
              } else {
                setShowHighlightMask(true)
              }
            }}
            title="칠하지 말고 남길 종이 흰 여백 경고 표시"
          >
            ✳ 여백
          </button>
        </div>

        <div className="highlight-note">
          <span>✳</span>
          <span>
            {valuesStep === 1
              ? 'Step 1 (Tea): 종이 여백만 빼고 맑은 1차 밑색을 넓게 한 번에 깔아요.'
              : valuesStep === 2
                ? 'Step 2 (Milk): 건물의 그늘진 면과 큰 덩어리 양감을 얹어주세요.'
                : valuesStep === 3
                  ? 'Step 3 (Honey): 물기 적은 진한 색으로 창틀·그림자 끝만 톡톡 찍어요.'
                  : '분홍색으로 표시된 하이라이트는 물감을 칠하지 말고 종이 그대로 비워두세요.'}
          </span>
        </div>
      </section>

      <section className="panel-section pigment-section">
        <SectionTitle
          icon={<Palette size={14} />}
          title="추천 수채화 물감 (K-Means · ΔE)"
          right={pigments.length > 2 ? (showAllPigments ? '접기' : `전체 ${pigments.length}개`) : undefined}
          onRightClick={() => setShowAllPigments((v) => !v)}
        />

        {pigments.length === 0 ? (
          <div className="pigment-empty">사진 색상을 분석해 물감을 매칭하고 있어요…</div>
        ) : (
          <div className="pigment-list">
            {(showAllPigments ? pigments : pigments.slice(0, 2)).map((p, idx) => (
              <div key={`${p.primary.id}-${idx}`} className="pigment-card">
                <div className="pigment-swatches" title={`원본 추출색 ${p.extractedHex}`}>
                  <i style={{ background: p.extractedHex }} />
                  <i style={{ background: `rgb(${p.primary.rgb.join(',')})` }} />
                  {p.secondary && (
                    <i style={{ background: `rgb(${p.secondary.rgb.join(',')})` }} />
                  )}
                </div>
                <div className="pigment-copy">
                  <b>
                    {p.secondary
                      ? `${p.primary.nameKo} + ${p.secondary.nameKo}`
                      : `${p.primary.nameKo} (${p.primary.pigmentCode})`}
                  </b>
                  <small>
                    비중 {p.weightPct}% · {p.mixGuide}
                  </small>
                </div>
              </div>
            ))}
            {pigments.length > 2 && (
              <button
                type="button"
                className="pigment-expand-btn"
                onClick={() => setShowAllPigments(!showAllPigments)}
              >
                {showAllPigments ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>{showAllPigments ? '주요 2색만 보기' : `나머지 ${pigments.length - 2}개 조색 레시피 더보기`}</span>
              </button>
            )}
          </div>
        )}
      </section>
    </>
  )
}
