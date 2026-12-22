/**
 * Seitenfenster „Vorrat“ einer Zeile im Reiter Aktionen: eine Nutzung gegen einen Zauberplatz zurückholen (Platz
 * wählen), Zauberplätze bis zu einer Summe zurückholen (Arkane Erholung, Natürliche Erholung, Magische Raffinesse) oder
 * Punkte und Plätze umwandeln (Quelle der Magie). Jede Änderung bleibt mit „Rückgängig“ umkehrbar, solange das Fenster
 * offen ist. Gerechnet wird in domain/sheetResources.
 */
import { useState } from 'react';
import { parseAmount, type CharChanges } from '../../domain/sheet';
import {
  convertSteps, convertToPointsPlan, convertToSlotPlan, recoverDefault, recoverPlan, recoverSlots, refillDefaultSlot, refillPlan, refillSlots, refillVia, slotOptions, undoChanges, type ResourcePlan,
} from '../../domain/sheetResources';
import type { ResourceRow, SlotKey } from '../../domain/sheetPlay';
import { Boxes, restLabel } from '../parts/common';
import { Panel } from '../parts/Panel';
import type { PanelProps, SheetCtx } from '../parts/types';

export function ResourcePanel({ s, req }: PanelProps<'resource'>) {
  const row = (s.play.resources ?? []).find((r) => r.key === req.key);
  const [undo, setUndo] = useState<{ text: string; changes: CharChanges } | null>(null);
  if (!row) {
    return (
      <Panel title={req.title} onClose={s.close}>
        <p className="cs-muted">Diesen Vorrat gibt es auf dem Bogen nicht (mehr).</p>
      </Panel>
    );
  }
  const apply = (plan: ResourcePlan, text: string) => {
    if (!Object.keys(plan.changes).length) return;
    setUndo({ text: [text, ...plan.hints].join(' '), changes: undoChanges(s.entries, plan.changes) });
    s.commit(plan.changes);
  };
  return (
    <Panel title={row.title} onClose={s.close}>
      <div className="cs-rest">
        {row.kind === 'refill' && <RefillBody s={s} row={row} apply={apply} />}
        {row.kind === 'recover' && <RecoverBody s={s} row={row} apply={apply} />}
        {row.kind === 'convert' && <ConvertBody s={s} row={row} apply={apply} />}
        {row.kind === 'initiative' && <p className="cs-muted">Bei der Initiative auffüllen bis {row.refillTo} – Knopf an der Zeile im Reiter Aktionen.</p>}
        {undo && (
          <p className="cs-rest-sum" aria-live="polite">
            {undo.text}{' '}
            <button
              type="button"
              className="cs-btn"
              onClick={() => {
                s.commit(undo.changes);
                setUndo(null);
              }}
            >
              Rückgängig
            </button>
          </p>
        )}
      </div>
    </Panel>
  );
}

type Apply = (plan: ResourcePlan, text: string) => void;

function Hints({ hints }: { hints: readonly string[] }) {
  return (
    <>
      {hints.map((h) => (
        <p key={h} className="cs-rest-hint">
          {h}
        </p>
      ))}
    </>
  );
}

function RefillBody({ s, row, apply }: { s: SheetCtx; row: Extract<ResourceRow, { kind: 'refill' }>; apply: Apply }) {
  const options = refillSlots(row, s.play);
  const [grade, setGrade] = useState<string>(() => String(refillDefaultSlot(row, s.play) ?? options[0]?.grade ?? ''));
  const pick = options.find((o) => String(o.grade) === grade)?.grade ?? null;
  const plan = refillPlan(row, s.play, pick);
  return (
    <>
      <p className="cs-muted">
        {row.target.label}: {row.amount > 1 ? `${row.amount} Nutzungen` : 'eine Nutzung'} zurück gegen {refillVia(row)}.
      </p>
      <Boxes t={row.target} readOnly={s.readOnly} onChange={s.commit} label={`${row.target.label} verbraucht`} />
      {row.slotMin !== undefined && options.length > 0 && (
        <label className="cs-rest-spend">
          <span>Platz</span>
          <select className="cs-field" aria-label="Zauberplatz" value={grade} onChange={(e) => setGrade(e.target.value)}>
            {options.map((o) => (
              <option key={String(o.grade)} value={String(o.grade)}>
                {o.label} ({o.free} frei)
              </option>
            ))}
          </select>
        </label>
      )}
      <Hints hints={plan.hints} />
      {!s.readOnly && (
        <button type="button" className="cs-btn cs-rest-go" disabled={!Object.keys(plan.changes).length} onClick={() => apply(plan, `${row.target.label} zurückgeholt.`)}>
          Zurückholen
        </button>
      )}
    </>
  );
}

function RecoverBody({ s, row, apply }: { s: SheetCtx; row: Extract<ResourceRow, { kind: 'recover' }>; apply: Apply }) {
  const options = recoverSlots(row, s.play);
  const [picks, setPicks] = useState<Partial<Record<SlotKey, number>>>(() => recoverDefault(row, s.play));
  const plan = recoverPlan(row, s.play, picks);
  const set = (g: SlotKey, raw: string) => setPicks({ ...picks, [g]: Math.max(0, parseAmount(raw) ?? 0) });
  return (
    <>
      <p className="cs-muted">
        {row.pact ? `Bis zu ${row.budget} Paktplätze` : `Plätze mit Graden zusammen bis ${row.budget}${row.maxLevel < 9 ? `, keiner über dem ${row.maxLevel}. Grad` : ''}`}
        {row.rest === 'short' ? ' – nach einer Kurzen Rast' : ''}.
      </p>
      {row.uses && row.uses.max > 0 && (
        <div className="cs-rest-head">
          <span className="cs-rest-name">{row.uses.label}</span>
          {row.uses.rest && <span className="cs-muted">{restLabel(row.uses)}</span>}
        </div>
      )}
      {row.uses && row.uses.max > 0 && <Boxes t={row.uses} readOnly={s.readOnly} onChange={s.commit} label={`${row.uses.label} verbraucht`} />}
      {!options.length && <p className="cs-muted">Keine verbrauchten Plätze.</p>}
      {!s.readOnly &&
        options.map((o) => (
          <label key={String(o.grade)} className="cs-rest-spend">
            <span>
              {o.label} ({o.used} verbraucht)
            </span>
            <input className="cs-field cs-num cs-rest-roll" type="text" inputMode="numeric" autoComplete="off" aria-label={`${o.label} zurückholen`} value={String(picks[o.grade] ?? 0)} onChange={(e) => set(o.grade, e.target.value)} />
          </label>
        ))}
      <p className="cs-rest-sum">
        Summe <strong>{plan.total}</strong> von höchstens {row.budget}
      </p>
      <Hints hints={plan.hints} />
      {!s.readOnly && (
        <button type="button" className="cs-btn cs-rest-go" disabled={!Object.keys(plan.changes).length} onClick={() => apply(plan, 'Plätze zurückgeholt.')}>
          Plätze zurückholen
        </button>
      )}
    </>
  );
}

function ConvertBody({ s, row, apply }: { s: SheetCtx; row: Extract<ResourceRow, { kind: 'convert' }>; apply: Apply }) {
  const slots = slotOptions(s.play).filter((o) => o.grade !== 'pact' || s.play.spells.pactLevel > 0);
  const steps = convertSteps(row);
  const left = row.pool ? Math.max(0, row.pool.max - row.pool.used) : 0;
  return (
    <>
      {row.pool && (
        <>
          <div className="cs-rest-head">
            <span className="cs-rest-name">
              {row.pool.label}: {left} von {row.pool.max}
            </span>
          </div>
          <Boxes t={row.pool} readOnly={s.readOnly} onChange={s.commit} label={`${row.pool.label} verbraucht`} />
        </>
      )}
      {!row.oneWay && <h4 className="cs-h">Platz → Punkte</h4>}
      {!row.oneWay && !slots.length && <p className="cs-muted">Keine Zauberplätze auf dem Bogen.</p>}
      {!s.readOnly && !row.oneWay && (
        <div className="cs-rest-spend">
          {slots.map((o) => (
            <button key={String(o.grade)} type="button" className="cs-btn" title={`${o.free} frei`} onClick={() => apply(convertToPointsPlan(row, s.play, o.grade), `${o.label} in ${o.level} ${row.pool?.label ?? 'Punkte'} umgewandelt.`)}>
              {o.label} → +{o.level}
            </button>
          ))}
        </div>
      )}
      {row.uses && <p className="cs-muted">Einmal je Langer Rast{row.uses.used >= row.uses.max ? ' – schon genutzt' : ''}.</p>}
      <h4 className="cs-h">{row.oneWay ? 'In einen Zauberplatz' : 'Punkte → Platz'}</h4>
      {!s.readOnly && (
        <div className="cs-rest-spend">
          {steps.map((x) => (
            <button key={x.level} type="button" className="cs-btn" title={x.hint || undefined} onClick={() => apply(convertToSlotPlan(row, s.play, x.level), `Platz des ${x.level}. Grades erschaffen (−${x.cost}).`)}>
              {x.cost} → {x.level}. Grad{x.hint ? ` (${x.hint})` : ''}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
