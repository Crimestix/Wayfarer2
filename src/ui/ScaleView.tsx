/** Skala: Rauten von links nach rechts, eine gewählt – z. B. „Haltung zur Gruppe“. */
import { Settings2 } from 'lucide-react';
import { useState } from 'react';
import { resizeScale, SCALE_MAX_STEPS, SCALE_MIN_STEPS, stepColor, stepLabel, type ScaleData } from '../domain/scale';

export function ScaleView({ data, onChange, wide = false, editable = true }: { data: ScaleData; onChange: (d: ScaleData) => void; wide?: boolean; editable?: boolean }) {
  const [settings, setSettings] = useState(false);
  const n = data.steps.length;
  const color = (i: number) => stepColor(data.from, data.to, i, n);
  const chosen = data.value;

  return (
    <div className={`scale${wide ? ' wide' : ''}`} contentEditable={false}>
      <div className="scale-main">
        <input
          className="scale-title"
          placeholder="Titel der Skala"
          value={data.title}
          readOnly={!editable}
          onChange={(e) => onChange({ ...data, title: e.target.value })}
        />
        <span className="scale-current" style={chosen !== null ? { color: color(chosen) } : undefined}>
          {chosen !== null ? (
            <>
              <Diamond color={color(chosen)} filled size={13} /> <span className="scale-current-name">{stepLabel(data.steps, chosen)}</span>
            </>
          ) : (
            <span className="scale-none">Keine Stufe gewählt</span>
          )}
        </span>
        <span className="scale-diamonds">
          {data.steps.map((_, i) => (
            <button
              key={i}
              type="button"
              className={`scale-step${i === chosen ? ' chosen' : ''}`}
              title={i === chosen ? `${stepLabel(data.steps, i)} – nochmal klicken: keine Wahl` : stepLabel(data.steps, i)}
              disabled={!editable}
              onClick={() => onChange({ ...data, value: i === chosen ? null : i })}
            >
              <Diamond color={color(i)} filled={i === chosen} size={i === chosen ? 15 : 10} />
            </button>
          ))}
        </span>
        {editable && (
          <button type="button" className={`scale-settings-btn${settings ? ' on' : ''}`} title="Stufen und Farben einstellen" onClick={() => setSettings(!settings)}>
            <Settings2 size={14} />
          </button>
        )}
      </div>
      {settings && editable && (
        <div className="scale-settings">
          <div className="scale-settings-row">
            <label>
              Rauten
              <input
                type="number"
                className="input small scale-count"
                min={SCALE_MIN_STEPS}
                max={SCALE_MAX_STEPS}
                value={n}
                onChange={(e) => onChange(resizeScale(data, Number(e.target.value)))}
              />
            </label>
            <label>
              Von
              <input type="color" value={data.from} onChange={(e) => onChange({ ...data, from: e.target.value })} />
            </label>
            <label>
              Bis
              <input type="color" value={data.to} onChange={(e) => onChange({ ...data, to: e.target.value })} />
            </label>
          </div>
          <div className="scale-names">
            {data.steps.map((name, i) => (
              <label key={i} className="scale-name">
                <Diamond color={color(i)} filled={i === chosen} size={10} />
                <input
                  className="input small"
                  placeholder={`Stufe ${i + 1}`}
                  value={name}
                  onChange={(e) => onChange({ ...data, steps: data.steps.map((s, j) => (j === i ? e.target.value : s)) })}
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Diamond({ color, filled, size }: { color: string; filled: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" aria-hidden="true">
      <path d="M5 0.6 9.4 5 5 9.4 0.6 5Z" fill={filled ? color : 'none'} stroke={color} strokeWidth={filled ? 0 : 1.1} strokeOpacity={0.8} />
    </svg>
  );
}
