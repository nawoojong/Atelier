import type { CSSProperties, ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'

export function SectionTitle({
  icon,
  title,
  right,
  badge,
  onRightClick,
}: {
  icon: ReactNode
  title: string
  right?: string
  badge?: string
  onRightClick?: () => void
}) {
  return (
    <div className="section-title">
      <span className="section-icon">{icon}</span>
      <b>{title}</b>
      {badge && <span className="section-badge">{badge}</span>}
      {right && (
        <button type="button" onClick={onRightClick}>
          {right}
          <ChevronRight size={12} />
        </button>
      )}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  )
}

export function Slider({
  label,
  detail,
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  left,
  right,
  suffix = '',
}: {
  label: string
  detail?: string
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  left?: string
  right?: string
  suffix?: string
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(1e-6, max - min)) * 100))
  return (
    <div className="slider-control">
      <div className="slider-label">
        <span>
          {label}
          {detail && <small>{detail}</small>}
        </span>
        <b>
          {value}
          {suffix}
        </b>
      </div>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--range-value': `${pct}%` } as CSSProperties}
      />
      {(left || right) && (
        <div className="slider-ends">
          <span>{left}</span>
          <span>{right}</span>
        </div>
      )}
    </div>
  )
}
