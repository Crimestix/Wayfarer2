/**
 * Raster „Name: Wert“ für Felder der Feldliste, die der Bogen nicht eigens anordnet (Sprachen, Übungen, EP, eigene
 * Felder des Spielleiters). Rechnungen stehen nur da; alles andere ist direkt beschreibbar.
 */
import type { SheetCell } from '../domain/sheet';
import type { StatField } from '../domain/stats';
import { SheetInput } from './SheetInput';

export interface StatGridProps {
  cells: readonly (SheetCell | null)[];
  onCommit: (field: StatField, raw: string) => void;
  readOnly?: boolean;
  /** Lange Texte (Sprachen, Übungen) über die ganze Breite. */
  wide?: (cell: SheetCell) => boolean;
  /** Eigenen Wert entfernen (folgt dann wieder dem Regelwerk); ohne: „Regel: …“ nur als Text. */
  toRule?: (field: StatField) => void;
}

export function StatGrid({ cells, onCommit, readOnly, wide, toRule }: StatGridProps) {
  const shown = cells.filter((c): c is SheetCell => c !== null);
  if (shown.length === 0) return null;
  return (
    <dl className="cs-grid">
      {shown.map((c) => {
        const name = c.field.name.trim() || 'Wert';
        return (
          <div key={c.field.id} className={`cs-grid-row${wide?.(c) ? ' cs-wide' : ''}`} title={c.hint}>
            <dt>{name}</dt>
            <dd>
              {c.editable ? (
                <SheetInput
                  className="cs-field"
                  value={c.input}
                  label={name}
                  readOnly={readOnly}
                  inputMode={c.field.type === 'number' ? 'decimal' : 'text'}
                  onCommit={(raw) => onCommit(c.field, raw)}
                  placeholder={c.field.type === 'pool' ? 'aktuell / höchstens' : '–'}
                />
              ) : (
                <span className="cs-value">{c.text || '–'}</span>
              )}
              {c.hint && <span className="cs-hint">{c.hint}</span>}
              {c.rule !== undefined &&
                (toRule ? (
                  <button type="button" className="cs-rule" title="Eigenen Wert entfernen – der Wert folgt wieder dem Regelwerk" onClick={() => toRule(c.field)}>
                    Regel: {c.rule || '–'}
                  </button>
                ) : (
                  <span className="cs-rule">Regel: {c.rule || '–'}</span>
                ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
