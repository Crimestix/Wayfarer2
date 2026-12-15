/** Skala: Rauten von links nach rechts, eine gewählt – z. B. „Haltung zur Gruppe“. */
import { Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { resizeScale, SCALE_MAX_STEPS, SCALE_MIN_STEPS, stepColor, stepLabel, type ScaleData } from '../domain/scale';

export function ScaleView({ data, onChange, wide = false, editable = true }: { data: ScaleData; onChange: (d: ScaleData) => void; wide?: boolean; editable?: boolean }) {
  // Eine frisch eingefügte Skala öffnet gleich zum Einrichten.
  const [editing, setEditing] = useState(() => editable && data.title === '' && data.steps.every((s) => s.trim() === ''));
  const titleRef = useRef<HTMLInputElement>(null);
  // Erst fokussieren, wenn der Editor nach dem Einfügen fertig ist (er holt sich den Fokus ein Bild später zurück).
  // Sonst sieht das Feld fokussiert aus, die Tasten gehen aber in den Text.
  useEffect(() => {
    if (!editing) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true }));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [editing]);
  const n = data.steps.length;
  const color = (i: number) => stepColor(data.from, data.to, i, n);
  const chosen = data.value;

  return (
    <div className={`scale${wide ? ' wide' : ''}${editing ? ' editing' : ''}`} contentEditable={false}>
      <div className="scale-main">
        <span className={`scale-title${data.title.trim() ? '' : ' empty'}`}>{data.title.trim() || 'Skala ohne Titel'}</span>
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
        {editable && !editing && (
          <button type="button" className="scale-edit-btn" title="Titel, Stufen und Farben bearbeiten" onClick={() => setEditing(true)}>
            <Pencil size={13} /> Bearbeiten
          </button>
        )}
      </div>
      {editing && editable && (
        <div className="scale-editor">
          <label className="scale-field">
            <span>Titel</span>
            <input
              className="input"
              placeholder="z. B. Haltung zur Gruppe"
              value={data.title}
              ref={titleRef}
              onChange={(e) => onChange({ ...data, title: e.target.value })}
            />
          </label>
          <div className="scale-editor-row">
            <label className="scale-field">
              <span>Rauten</span>
              <input
                type="number"
                className="input scale-count"
                min={SCALE_MIN_STEPS}
                max={SCALE_MAX_STEPS}
                value={n}
                onChange={(e) => onChange(resizeScale(data, Number(e.target.value)))}
              />
            </label>
            <label className="scale-field">
              <span>Farbe links</span>
              <input type="color" className="scale-color" value={data.from} onChange={(e) => onChange({ ...data, from: e.target.value })} />
            </label>
            <label className="scale-field">
              <span>Farbe rechts</span>
              <input type="color" className="scale-color" value={data.to} onChange={(e) => onChange({ ...data, to: e.target.value })} />
            </label>
          </div>
          <div className="scale-field">
            <span>Stufen (von links nach rechts)</span>
            <div className="scale-names">
              {data.steps.map((name, i) => (
                <label key={i} className="scale-name">
                  <Diamond color={color(i)} filled size={11} />
                  <input
                    className="input"
                    placeholder={`Stufe ${i + 1}`}
                    value={name}
                    onChange={(e) => onChange({ ...data, steps: data.steps.map((s, j) => (j === i ? e.target.value : s)) })}
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="scale-editor-actions">
            <button type="button" className="btn primary" onClick={() => setEditing(false)}>
              Fertig
            </button>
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
