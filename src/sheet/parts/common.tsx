/**
 * Kleine Bausteine, die mehrere Teile des Bogens benutzen: Bild, „Regel: …“, Übungspunkt, Zeilen, Kennzahl, Kästchen
 * eines Zählers (Nutzungen, Plätze, Trefferwürfel), Würfelknopf. Gehört Teil A (Kopf und Grundwerte); die anderen
 * Teile benutzen sie nur.
 */
import { Dices, ImagePlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { profChanges, profLabel, type CharChanges, type ProfCell, type RollMode, type SheetCell } from '../../domain/sheet';
import { rollSign } from '../../domain/sheetRolls';
import { restText, trackerChanges, trackerLeftChanges, type Tracker } from '../../domain/sheetPlay';
import type { StatField } from '../../domain/stats';
import { SheetInput } from '../SheetInput';

export function Portrait({ url, name, onPick }: { url: string | null; name: string; onPick?: () => void }) {
  const inner = url ? <img src={url} alt="" /> : <span className="cs-initial">{name.trim().charAt(0).toUpperCase() || '?'}</span>;
  if (!onPick) return <div className="cs-portrait">{inner}</div>;
  return (
    <button type="button" className="cs-portrait cs-portrait-btn" onClick={onPick} aria-label={url ? 'Bild ändern' : 'Bild wählen'} title={url ? 'Bild ändern' : 'Bild wählen'}>
      {inner}
      {!url && <ImagePlus className="cs-portrait-add" size={14} aria-hidden />}
    </button>
  );
}

/** „Regel: 14“ neben einem eigenen Wert, der vom Regelwerk abweicht – Antippen entfernt den eigenen Wert. */
export function RuleNote({ cell, toRule }: { cell: SheetCell | null | undefined; toRule?: (f: StatField) => void }) {
  if (!cell || cell.rule === undefined) return null;
  const text = `Regel: ${cell.rule || '–'}`;
  if (!toRule) return <span className="cs-rule">{text}</span>;
  return (
    <button type="button" className="cs-rule" title="Eigenen Wert entfernen – der Wert folgt wieder dem Regelwerk" onClick={() => toRule(cell.field)}>
      {text}
    </button>
  );
}

/**
 * Kennzahl (ÜB, Initiative, RK …): großer Wert, Beschriftung darunter. Mit `onRoll` würfelt der Wert beim Antippen;
 * ist der Wert selbst beschreibbar, steht der Würfelknopf klein daneben.
 */
export function StatTile({ label, cell, readOnly, onCommit, toRule, onRoll, className, mark }: { label: string; cell: SheetCell | null; readOnly?: boolean; onCommit: (f: StatField, raw: string) => void; toRule?: (f: StatField) => void; onRoll?: () => void; className?: string; mark?: ReactNode }) {
  if (!cell) return null;
  return (
    <div className={`cs-stat${className ? ` ${className}` : ''}`} title={cell.hint}>
      {cell.editable ? (
        <span className="cs-stat-edit">
          <SheetInput className="cs-stat-value" value={cell.input} label={label} readOnly={readOnly} placeholder="–" onCommit={(raw) => onCommit(cell.field, raw)} />
          {onRoll && cell.text && <RollIcon label={`${label} würfeln`} onRoll={onRoll} />}
        </span>
      ) : onRoll && cell.text ? (
        <button type="button" className="cs-stat-value cs-rollable" data-d20 title={`${label} würfeln`} onClick={onRoll}>
          {cell.text}
        </button>
      ) : (
        <span className="cs-stat-value">{cell.text || '–'}</span>
      )}
      <span className="cs-stat-label">
        {label}
        {mark}
      </span>
      <RuleNote cell={cell} toRule={toRule} />
    </div>
  );
}

/** Zeichen der Wurfart: „V“, „N“, „V/N“, „✕“ (scheitert), mit Stern nur unter einer Bedingung; der Hinweis nennt den Grund. */
export function SignMark({ mode }: { mode: RollMode | undefined }) {
  const sign = rollSign(mode);
  const dice = mode?.way === 'fail' ? [] : mode?.dice ?? [];
  if (!sign && !dice.length) return null;
  return (
    <>
      {sign && (
        <span className={`cs-adv${sign.cond ? ' cs-adv-cond' : ''}`} title={sign.hint} aria-label={sign.hint}>
          {sign.text}
        </span>
      )}
      {dice.map((x) => (
        <span key={x.source} className="cs-adv" title={x.source} aria-label={`${x.minus ? 'minus' : 'plus'} ${x.dice} ${x.source}`}>
          {x.minus ? '−' : '+'}
          {x.dice}
        </span>
      ))}
    </>
  );
}

/** Kleiner Würfelknopf (W20 mit dem gezeigten Bonus). */
export function RollIcon({ label, onRoll }: { label: string; onRoll: () => void }) {
  return (
    <button type="button" className="cs-roll-icon" data-d20 aria-label={label} title={label} onClick={onRoll}>
      <Dices size={14} aria-hidden />
    </button>
  );
}

/** Übungspunkt. Nur mit `edit` („Ändern“ an der Überschrift) ein Knopf – sonst verstellt ein Fehltipp neben dem Würfeln die Übung. */
export function ProfDot({ prof, edit = false, onToggle, name }: { prof: ProfCell | null; edit?: boolean; onToggle: (c: CharChanges) => void; name: string }) {
  if (!prof) return <span className="cs-dot cs-dot-none" aria-hidden />;
  // Halbe Übung (Alleskönner) zeigt einen halben Punkt, sobald das Modell sie liefert (Stufe zwischen 0 und 1).
  const cls = prof.level >= 2 ? ' cs-expert' : prof.level >= 1 ? ' cs-on' : prof.level > 0 ? ' cs-half' : '';
  if (!edit) return <span className={`cs-dot${cls}`} role="img" aria-label={profLabel(prof.level)} title={profLabel(prof.level)} />;
  return (
    <button
      type="button"
      className={`cs-dot${cls}`}
      aria-label={`${name}: ${profLabel(prof.level)} – umschalten`}
      title={prof.rule !== undefined ? `${profLabel(prof.level)} (Regel: ${profLabel(prof.rule)})` : profLabel(prof.level)}
      onClick={() => onToggle(profChanges(prof))}
    />
  );
}

/** Überschrift, deren Übungspunkte sich mit „Ändern“ verstellen lassen. */
export function ProfHead({ title, edit, onEdit }: { title: string; edit: boolean; onEdit?: ((on: boolean) => void) | undefined }) {
  return (
    <div className="cs-headrow">
      <h3 className="cs-h">{title}</h3>
      {onEdit && (
        <button type="button" className="cs-link cs-small" aria-expanded={edit} aria-label={edit ? `${title}: fertig` : `${title}: Übung ändern`} onClick={() => onEdit(!edit)}>
          {edit ? 'Fertig' : 'Ändern'}
        </button>
      )}
    </div>
  );
}

/** Zeile „Punkt · Name · Wert“ (Rettungswürfe); `extra` steht vor dem Wert (Attributskürzel bei Fertigkeiten). */
export function ProfRow({ name, cell, prof, readOnly, onToggle, extra, onRoll }: { name: string; cell: SheetCell | null; prof: ProfCell | null; readOnly?: boolean; onToggle: (c: CharChanges) => void; extra?: ReactNode; onRoll?: () => void }) {
  return (
    <li className="cs-row" title={cell?.hint}>
      <ProfDot prof={prof} edit={!readOnly} onToggle={onToggle} name={name} />
      <span className="cs-row-name">{name}</span>
      {extra}
      {onRoll && cell?.text ? (
        <button type="button" className="cs-row-value cs-rollable" title={`${name} würfeln`} onClick={onRoll}>
          {cell.text}
        </button>
      ) : (
        <span className="cs-row-value">{cell?.text || '–'}</span>
      )}
    </li>
  );
}

/**
 * Kästchen eines Zählers: so viele wie `max`, die ersten `used` gefüllt. Antippen des n-ten setzt „n verbraucht“
 * (noch einmal antippen: eins weniger). Über 20 wird statt Kästchen „übrig / max“ mit − und + gezeigt; die Zahl „übrig“
 * ist ein Eingabefeld (Handauflegen: 78 eintragen statt 22 Mal tippen).
 */
export function Boxes({ t, readOnly, onChange, label }: { t: Tracker; readOnly?: boolean; onChange: (c: CharChanges) => void; label?: string }) {
  const name = label ?? t.label;
  if (t.max > 20) {
    return (
      <span className="cs-boxes cs-boxes-count" role="group" aria-label={name}>
        <button type="button" className="cs-icon" aria-label="eins zurück" disabled={readOnly || t.used <= 0} onClick={() => onChange(trackerChanges(t, t.used - 1))}>
          −
        </button>
        <span className="cs-boxes-n">
          {readOnly ? (
            Math.max(0, t.max - t.used)
          ) : (
            <SheetInput className="cs-field cs-num cs-boxes-left" value={String(Math.max(0, t.max - t.used))} label={`${name}: übrig`} inputMode="numeric" accept={(v) => /^\s*\d{1,6}\s*$/.test(v)} onCommit={(v) => onChange(trackerLeftChanges(t, Number(v.trim())))} />
          )}{' '}
          / {t.max}
        </span>
        <button type="button" className="cs-icon" aria-label="eins verbrauchen" disabled={readOnly} onClick={() => onChange(trackerChanges(t, t.used + 1))}>
          +
        </button>
      </span>
    );
  }
  return (
    <span className="cs-boxes" role="group" aria-label={`${name}: ${Math.min(t.used, t.max)} von ${t.max} verbraucht`}>
      {Array.from({ length: t.max }, (_, i) => (
        <button
          key={i}
          type="button"
          className={`cs-box${i < t.used ? ' cs-on' : ''}`}
          aria-label={`${name} ${i + 1}`}
          aria-pressed={i < t.used}
          disabled={readOnly}
          onClick={() => onChange(trackerChanges(t, t.used === i + 1 ? i : i + 1))}
        />
      ))}
    </span>
  );
}

/** Name der Rast für „□□ / Lange Rast“. */
/** Rast einer Nutzung (mit „n nach Kurzer Rast“, wenn ein Teil schon dann zurückkommt). */
export const restLabel = (t: Tracker | Tracker['rest']): string => restText(t !== null && typeof t === 'object' ? t : { rest: t });
