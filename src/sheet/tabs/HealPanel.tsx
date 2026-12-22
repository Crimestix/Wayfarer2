/**
 * Seitenfenster „Heilen“ einer Aktion mit Heilwirkung (Durchschnaufen, Handauflegen, Vorrat aus Würfeln, Trefferwürfel
 * ausgeben) bzw. temporären TP (der höhere Wert gilt): Menge bzw.
 * Würfel wählen, in der App würfeln oder das echte Ergebnis eintragen, dann „Auf mich anwenden“ (verbraucht und heilt
 * die eigenen TP) oder „Anderes Ziel“ (verbraucht nur). Die Kästchen bleiben daneben von Hand änderbar. Gerechnet wird
 * in domain/sheetPlay (healPlan, healActionChanges) und domain/sheetTop (hpPreview).
 */
import { useState } from 'react';
import { parseAmount } from '../../domain/sheet';
import { CONDITIONS, healActionChanges, healDefaultCount, healFixedFor, healHalfText, healPlan, healResult, parseDice, rollDice, type ConditionKey } from '../../domain/sheetPlay';
import { fillChanges } from '../../domain/sheetResources';
import { hpPreview } from '../../domain/sheetTop';
import { Boxes, restLabel } from '../parts/common';
import { Panel } from '../parts/Panel';
import type { PanelProps } from '../parts/types';

const conditionLabel = (k: ConditionKey): string => CONDITIONS.find((c) => c.key === k)?.label ?? k;

export function HealPanel({ s, req }: PanelProps<'heal'>) {
  const all = s.play.combat.actions.filter((x) => x.page === req.page && x.heal);
  const a = all.find((x) => x.title === req.title) ?? all[0];
  const hp = s.m.hp;
  const heal = a?.heal;
  const hitDice = s.play.hitDice;
  // Trefferwürfel ausgeben: zuerst die Klasse mit den meisten übrigen Würfeln.
  const [hdClass, setHdClass] = useState(() => [...hitDice].sort((x, y) => y.max - y.used - (x.max - x.used))[0]?.classPage ?? '');
  const hd = heal?.mode === 'hitDie' ? hitDice.find((x) => x.classPage === hdClass) ?? hitDice[0] ?? null : null;
  const uses = heal?.mode === 'hitDie' ? hd : a?.uses ?? null;
  const [count, setCount] = useState(() => (heal ? String(healDefaultCount(heal, uses, hp)) : '1'));
  const known = hp && hp.set ? hp : null;
  const fixed = heal ? healFixedFor(heal, known) : null;
  const [result, setResult] = useState(fixed !== null ? String(fixed) : '');
  const [rolled, setRolled] = useState('');
  const [cure, setCure] = useState<ConditionKey | null>(null);
  if (!a || !heal) {
    return (
      <Panel title={req.title} onClose={s.close}>
        <p className="cs-muted">Diese Aktion hat keine Heilwirkung (mehr).</p>
      </Panel>
    );
  }

  const n = parseAmount(count) ?? 0;
  const plan = healPlan(heal, uses, n, cure !== null, hd?.die);
  const amount = heal.mode === 'points' ? n : parseAmount(result) ?? 0;
  const left = uses ? Math.max(0, uses.max - uses.used) : null;
  const unit = heal.mode === 'dice' ? `W${heal.sides}` : heal.mode === 'points' ? 'TP' : heal.mode === 'hitDie' && hd ? `W${hd.die}` : '';
  const needsResult = heal.mode !== 'points' && parseAmount(result) === null;
  const temp = heal.mode === 'temp';
  const halfText = healHalfText(heal, known, amount);
  const tempNow = hp?.temp ?? 0;
  const preview = temp ? null : hp && hp.set && amount > 0 ? hpPreview(hp, amount).heal : null;

  // Göttlicher Funke: statt Heilung auch Schaden – Arten und Rettungswurf stehen am Knopf.
  const hurt = a.values?.find((v) => v.damage && v.roll);
  const others = heal.mode === 'roll' && heal.others === true;
  const throwIt = (type: string, expr: string, note?: string) => {
    s.close();
    s.roll(`${a.title} – ${type}`, expr, undefined, { ...(uses ? { spend: uses } : {}), ...(note ? { note } : {}) });
  };

  const roll = () => {
    const expr = plan.expr ? parseDice(plan.expr) : null;
    if (!expr) return;
    const r = rollDice(expr, s.rand);
    setResult(String(healResult(heal, r.total, known)));
    setRolled(r.text);
  };
  const applyTo = (target: 'self' | 'other') => {
    s.commit({ ...healActionChanges({ hp, death: { ok: s.m.deathOk, fail: s.m.deathFail, stable: s.m.stable }, uses, spend: plan.spend, amount, target, cure, temp, consume: a.consume ?? null }), ...fillChanges(a) });
    s.close();
  };
  // Feste Heilung einer anderen Kreatur (Höchste Heilung): nichts zu würfeln, nur verbrauchen.
  const healOther = () => {
    s.close();
    s.done(`${a.title}: ${fixed} TP für das Ziel.`, healActionChanges({ hp, death: { ok: s.m.deathOk, fail: s.m.deathFail, stable: s.m.stable }, uses, spend: plan.spend, amount: fixed ?? 0, target: 'other', cure: null, temp: false, consume: null }));
  };

  return (
    <Panel title={a.title} sub={a.source || undefined} onClose={s.close}>
      <div className="cs-rest">
        <p className="cs-muted">
          {heal.mode === 'roll'
            ? `Heilt ${others ? 'eine andere Kreatur um ' : ''}${heal.formula} TP${heal.min ? ` (mindestens ${heal.min})` : ''}${heal.maxed ? ` (${heal.maxed}: höchste Würfelwerte)` : ''}${heal.cost > 1 ? ` und verbraucht ${heal.cost} Nutzungen` : ''}.`
            : heal.mode === 'temp'
              ? `Temporäre TP: ${heal.formula}${heal.min ? ` (mindestens ${heal.min})` : ''}${heal.cost > 1 ? `, verbraucht ${heal.cost} Nutzungen` : ''}. Sie addieren sich nicht – der höhere Wert gilt.`
            : heal.mode === 'hitDie'
              ? `Einen Trefferwürfel ausgeben und würfeln${heal.bonus ? ` (${heal.bonus > 0 ? '+' : '−'}${Math.abs(heal.bonus)})` : ''}; das Ergebnis wird geheilt.`
            : heal.mode === 'points'
              ? 'Heilt so viele TP, wie du aus dem Vorrat nimmst.'
              : `Würfel aus dem Vorrat (W${heal.sides}) ausgeben${heal.perUse !== null ? `, je Einsatz höchstens ${heal.perUse}` : ''}; das Ergebnis wird geheilt.`}
        </p>
        {a.option && a.text && <p>{a.text}</p>}

        {heal.mode === 'hitDie' && hitDice.length > 1 && (
          <label className="cs-rest-spend">
            <span>Trefferwürfel</span>
            <select className="cs-field" aria-label="Trefferwürfel der Klasse" value={hd?.classPage ?? ''} onChange={(e) => setHdClass(e.target.value)}>
              {hitDice.map((x) => (
                <option key={x.classPage} value={x.classPage}>
                  W{x.die} ({Math.max(0, x.max - x.used)} übrig{s.rules?.page(x.classPage)?.title ? ` · ${s.rules.page(x.classPage)!.title}` : ''})
                </option>
              ))}
            </select>
          </label>
        )}

        {uses && uses.max > 0 && (
          <div className="cs-rest-head">
            <span className="cs-rest-name">
              Übrig {left} von {uses.max}
              {unit ? ` ${unit}` : ''}
            </span>
            {uses.rest && <span className="cs-muted">{restLabel(uses)}</span>}
          </div>
        )}
        {uses && uses.max > 0 && <Boxes t={uses} readOnly={s.readOnly} onChange={s.commit} label={`${a.title} verbraucht`} />}

        {!s.readOnly && (heal.mode === 'points' || heal.mode === 'dice') && (
          <label className="cs-rest-spend">
            <span>{heal.mode === 'points' ? 'Menge (TP)' : 'Würfel'}</span>
            <button type="button" className="cs-icon" aria-label="einen weniger" disabled={n <= 0} onClick={() => setCount(String(Math.max(0, n - 1)))}>
              −
            </button>
            <input className="cs-field cs-num cs-rest-roll" type="text" inputMode="numeric" enterKeyHint="done" autoComplete="off" aria-label={heal.mode === 'points' ? 'Menge in TP' : 'Anzahl Würfel'} value={count} onChange={(e) => setCount(e.target.value)} />
            <button type="button" className="cs-icon" aria-label="einen mehr" onClick={() => setCount(String(n + 1))}>
              +
            </button>
          </label>
        )}

        {!s.readOnly && heal.mode === 'points' && heal.cure && (
          <div className="cs-rest-spend" role="group" aria-label="Zustand entfernen">
            {heal.cure.conditions.map((k) => (
              <label key={k} className="cs-hpe-crit">
                <input type="checkbox" checked={cure === k} onChange={(e) => {
                    setCure(e.target.checked ? k : null);
                    // Zustand entfernen kostet seine Punkte; die Menge dazu beginnt bei 0 (sonst Heilung + Kosten).
                    if (e.target.checked) setCount('0');
                  }}
                /> {conditionLabel(k)} entfernen ({heal.cure!.cost})
              </label>
            ))}
          </div>
        )}

        {!s.readOnly && !others && heal.mode !== 'points' && (
          <div className="cs-rest-spend">
            <span>Ergebnis</span>
            <input className="cs-field cs-num cs-rest-roll" type="text" inputMode="numeric" enterKeyHint="done" autoComplete="off" aria-label={temp ? 'Temporäre TP' : 'Geheilte TP'} placeholder="–" value={result} onChange={(e) => setResult(e.target.value)} />
            {plan.expr && (
              <button type="button" className="cs-btn" onClick={roll}>
                {plan.expr} würfeln
              </button>
            )}
          </div>
        )}
        {rolled && <p className="cs-muted">{rolled}</p>}
        {halfText && <p className="cs-rest-hint">{halfText}</p>}

        {(a.fills ?? []).map((t) => (
          <p key={t.path} className="cs-muted">
            {t.label}: danach wieder alle {t.max}
          </p>
        ))}

        {plan.hints.map((h) => (
          <p key={h} className="cs-rest-hint">
            {h}
          </p>
        ))}

        {!s.readOnly && !others && (
          <p className="cs-rest-sum" aria-live="polite">
            {a.consume ? 'Verbraucht 1 Stück' : 'Verbraucht '}
            {!a.consume && <strong>{plan.spend}</strong>}
            {amount > 0 && !temp && (
              <>
                {' '}
                · heilt <strong>{amount}</strong>
              </>
            )}
            {amount > 0 && temp && (
              <>
                {' '}
                · temporäre TP {tempNow} → <strong>{Math.max(tempNow, amount)}</strong>
                {amount <= tempNow ? ' (bleiben, der höhere Wert gilt)' : ''}
              </>
            )}
            {preview !== null && hp && (
              <>
                {' '}
                · TP {hp.cur} → <strong>{preview}</strong>
              </>
            )}
          </p>
        )}

        {!s.readOnly && others && plan.expr && (
          <button type="button" className="cs-btn cs-rest-go" onClick={() => throwIt('Heilung', plan.expr!)}>
            Heilen: {plan.expr} würfeln
          </button>
        )}
        {!s.readOnly && others && !plan.expr && fixed !== null && (
          <button type="button" className="cs-btn cs-rest-go" onClick={healOther}>
            Heilen: {fixed} TP
          </button>
        )}
        {!s.readOnly && others && hurt && (
          <>
            <h4 className="cs-h">Oder Schaden: {hurt.damage!.save}</h4>
            <div className="cs-rest-spend">
              {hurt.damage!.types.map((t) => (
                <button key={t} type="button" className="cs-btn" onClick={() => throwIt(t, hurt.roll!.expr, hurt.damage!.save)}>
                  {hurt.roll!.expr} {t}
                </button>
              ))}
            </div>
          </>
        )}
        {!s.readOnly && !others && (
          <>
            <button type="button" className="cs-btn cs-rest-go" disabled={needsResult && cure === null} title={needsResult ? 'Erst würfeln oder das Ergebnis eintragen' : undefined} onClick={() => applyTo('self')}>
              {a.consume ? 'Selbst trinken' : 'Auf mich anwenden'}
            </button>
            <button type="button" className="cs-btn" onClick={() => applyTo('other')} title="Verbraucht nur – die eigenen TP bleiben">
              {a.consume ? 'Jemand anderes trinkt' : a.option ? 'Nur verbrauchen' : 'Anderes Ziel (nur verbrauchen)'}
            </button>
          </>
        )}
      </div>
    </Panel>
  );
}
