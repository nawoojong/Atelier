import {
  Check,
  ChevronRight,
  Compass,
  Crop,
  Eraser,
  Focus,
  Redo2,
  ScanLine,
  Sparkles,
  Undo2,
  WandSparkles,
} from 'lucide-react'
import { PAPER_RATIOS } from '../../constants/paperRatios'
import { DEFAULT_MANUAL_LINES, useAtelierStore, type GuideType } from '../../store/useAtelierStore'
import { SectionTitle, Slider, Toggle } from '../common/Controls'

interface FramePanelProps {
  onUndoInpaint: () => void
  onRedoInpaint: () => void
}

export function FramePanel({ onUndoInpaint, onRedoInpaint }: FramePanelProps) {
  const {
    paperRatio,
    cropOffset,
    straightenDeg,
    guide,
    autoVertical,
    verticalStrength,
    manualVerticalMode,
    showHorizonVP,
    vanishingAnalysis,
    inpaintMode,
    brushSize,
    inpaintUndoCount,
    inpaintRedoCount,
    setPaperRatio,
    setCropOffset,
    setStraightenDeg,
    setGuide,
    setAutoVertical,
    setVerticalStrength,
    setManualVerticalMode,
    setManualLines,
    setShowHorizonVP,
    setInpaintMode,
    setBrushSize,
  } = useAtelierStore()

  const activeRatio = PAPER_RATIOS.find((p) => p.id === paperRatio)

  return (
    <>
      <section className="panel-section">
        <SectionTitle
          icon={<Crop size={14} />}
          title="스케치북 종이 비율"
          badge={activeRatio?.shortLabel}
        />
        <div className="ratio-grid">
          {PAPER_RATIOS.map((preset, i) => (
            <button
              key={preset.id}
              type="button"
              className={`ratio-option ${paperRatio === preset.id ? 'selected' : ''}`}
              onClick={() => setPaperRatio(preset.id)}
              title={preset.description}
            >
              <span className={`ratio-shape ratio-${i}`}>
                <i />
              </span>
              <span>{preset.shortLabel}</span>
              {paperRatio === preset.id && <Check className="ratio-check" size={12} />}
            </button>
          ))}
        </div>
        {paperRatio !== 'Free' && (
          <Slider
            label="프레임 위치 이동"
            value={Math.round(cropOffset.x * 100)}
            min={-100}
            max={100}
            onChange={(v) => setCropOffset({ x: v / 100, y: v / 100 })}
            left="좌/상"
            right="우/하"
            suffix="%"
          />
        )}
        <Slider
          label="수평 회전 맞추기"
          value={straightenDeg}
          min={-15}
          max={15}
          step={0.5}
          onChange={setStraightenDeg}
          left="-15°"
          right="+15°"
          suffix="°"
        />
      </section>

      <section className="panel-section">
        <SectionTitle icon={<ScanLine size={14} />} title="어반스케치 가이드" />
        <div className="segmented guide-selector">
          {(
            [
              { id: 'thirds', label: '3분할' },
              { id: 'fold', label: '제본선' },
              { id: 'reference', label: '기준선 2개' },
              { id: 'none', label: '끄기' },
            ] as Array<{ id: GuideType; label: string }>
          ).map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={guide === id ? 'selected' : ''}
              onClick={() => setGuide(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="guide-note">
          <span className="guide-note-icon">
            <Sparkles size={13} />
          </span>
          <span>
            {guide === 'thirds'
              ? '주요 피사체를 3분할 교차점에 배치해보세요.'
              : guide === 'fold'
                ? '펼침면 중앙 제본선에 인물·건물 중심이 걸리지 않게 피해요.'
                : guide === 'reference'
                  ? '캔버스의 초록 가로·세로 기준선을 직접 드래그해 비례를 가늠하세요.'
                  : '가이드 오버레이가 꺼져 있습니다.'}
          </span>
        </div>
      </section>

      <section className="panel-section">
        <SectionTitle
          icon={<WandSparkles size={14} />}
          title="건물 수직 세우기"
          badge={
            vanishingAnalysis
              ? `기울기 ${vanishingAnalysis.detectedVerticalTiltDeg}°`
              : 'KEYSTONE'
          }
        />
        <div className="correction-card">
          <div className="correction-graphic">
            <div className="building-lines" />
            <div className="correction-arrow">
              <ChevronRight size={14} />
            </div>
            <div className="building-lines straight" />
          </div>
          <div className="correction-copy">
            <b>자동 수직 보정</b>
            <span>3점 투시 기울기를 1·2점 투시로 반듯하게</span>
          </div>
          <Toggle
            checked={autoVertical}
            onChange={setAutoVertical}
            label="자동 건물 수직 보정"
          />
        </div>

        {(autoVertical || manualVerticalMode) && (
          <Slider
            label="수직 보정 강도"
            value={verticalStrength}
            onChange={setVerticalStrength}
            left="원본"
            right="완전 수직"
            suffix="%"
          />
        )}

        <div className="setting-row-spaced">
          <button
            type="button"
            className={`manual-chip ${manualVerticalMode ? 'active' : ''}`}
            onClick={() => setManualVerticalMode(!manualVerticalMode)}
          >
            <Compass size={14} />
            <span>
              {manualVerticalMode ? '수동 2선 핸들 켜짐 (캔버스에서 드래그)' : '기준선 2개로 직접 맞추기'}
            </span>
          </button>
          {manualVerticalMode && (
            <button
              type="button"
              className="mini-reset"
              onClick={() => setManualLines(DEFAULT_MANUAL_LINES)}
            >
              위치 초기화
            </button>
          )}
        </div>
      </section>

      <section className="panel-section">
        <SectionTitle icon={<Focus size={14} />} title="눈높이선 & 소실점" />
        <div className="horizon-control">
          <div className="horizon-mini">
            <span />
            <i />
          </div>
          <div className="horizon-copy">
            <span>눈높이선 · 소실점 표시</span>
            <small>
              {vanishingAnalysis
                ? vanishingAnalysis.vanishingPoints.length > 0
                  ? `소실점 ${vanishingAnalysis.vanishingPoints.length}개 검출됨`
                  : '소실점을 찾지 못했어요'
                : '투시선 분석 중'}
            </small>
          </div>
          <Toggle
            checked={showHorizonVP}
            onChange={setShowHorizonVP}
            label="눈높이선 및 소실점 표시"
          />
        </div>
      </section>

      <section className="panel-section last-section">
        <SectionTitle icon={<Eraser size={14} />} title="화가의 생략 브러시" badge="INPAINT" />
        <div className="setting-row">
          <div>
            <b>전깃줄 · 차량 · 간판 지우기</b>
            <small>지우고 싶은 방해물을 캔버스에서 문지르세요</small>
          </div>
          <Toggle
            checked={inpaintMode}
            onChange={setInpaintMode}
            label="생략 브러시 켜기"
          />
        </div>
        {inpaintMode && (
          <Slider
            label="브러시 굵기"
            value={brushSize}
            min={8}
            max={56}
            onChange={setBrushSize}
            suffix="px"
          />
        )}
        <div className="undo-row">
          <button
            type="button"
            className="undo-btn"
            disabled={inpaintUndoCount === 0}
            onClick={onUndoInpaint}
          >
            <Undo2 size={14} />
            <span>실행 취소 ({inpaintUndoCount})</span>
          </button>
          <button
            type="button"
            className="undo-btn"
            disabled={inpaintRedoCount === 0}
            onClick={onRedoInpaint}
          >
            <Redo2 size={14} />
            <span>다시 실행 ({inpaintRedoCount})</span>
          </button>
        </div>
      </section>
    </>
  )
}
