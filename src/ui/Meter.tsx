import { Star } from 'lucide-react';
import { arcPath, clampMeter, formatNumber, fraction, polar, sweepOf, symbolClick } from '../domain/meter';
import type { MeterStyle } from '../domain/types';

/** Zeichnet einen Meter; Bewertung und Marken lassen sich direkt anklicken. */
export function MeterView({ style, value, max, onSet }: { style: MeterStyle; value: number; max: number; onSet: (v: number) => void }) {
  const c = clampMeter(value, max, style);
  const f = fraction(c.value, c.max);
  const label = `${formatNumber(c.value)} / ${formatNumber(c.max)}`;

  if (style === 'bar') {
    return (
      <div className="meter-bar" title={label}>
        <div className="meter-bar-fill" style={{ width: `${f * 100}%` }} />
        <span className="meter-bar-text">{label}</span>
      </div>
    );
  }
  if (style === 'rating' || style === 'pips') {
    return (
      <div className={`meter-symbols ${style}`} role="slider" aria-valuenow={c.value} aria-valuemax={c.max} aria-valuemin={0}>
        {Array.from({ length: c.max }, (_, i) => {
          const n = i + 1;
          const on = n <= c.value;
          return (
            <button key={n} type="button" className={`meter-symbol${on ? ' on' : ''}`} onClick={() => onSet(symbolClick(c.value, n))} title={`${n}`}>
              {style === 'rating' ? <Star size={18} strokeWidth={1.6} /> : <span className="pip" />}
            </button>
          );
        })}
      </div>
    );
  }
  const { from, to } = sweepOf(style);
  const end = from + (to - from) * f;
  const viewH = style === 'half' ? 58 : 100;
  const needle = polar(50, 50, 30, end);
  return (
    <div className={`meter-arc ${style}`} title={label}>
      <svg viewBox={`0 0 100 ${viewH}`} aria-hidden>
        <path d={arcPath(50, 50, 40, from, to)} className="meter-track" />
        {f > 0 && <path d={arcPath(50, 50, 40, from, Math.max(from + 0.5, end))} className="meter-fill" />}
        {style === 'gauge' && (
          <>
            <line x1={50} y1={50} x2={needle.x} y2={needle.y} className="meter-needle" />
            <circle cx={50} cy={50} r={3.5} className="meter-hub" />
          </>
        )}
      </svg>
      <span className="meter-arc-text">{label}</span>
    </div>
  );
}
