/**
 * Rasten (Vorbild, Regeln SRD 5.2.1). Kurze Rast: Trefferwürfel je Klasse ausgeben (Kästchen, „W10+2“), in der App
 * würfeln oder das echte Ergebnis eintragen, Vorschau der Heilung, dazu was mit der Kurzen Rast zurückkommt; erst
 * „Kurze Rast beenden“ schreibt. Lange Rast: Vorschau, was zurückgesetzt wird (TP, alle Trefferwürfel, Plätze,
 * Nutzungen, temporäre TP, Todesrettungswürfe, Erschöpfung −1), dann bestätigen.
 */
import { useState } from 'react';
import { longRestChanges, restHpHint, rollDice, shortRestChanges } from '../../domain/sheetPlay';
import { abilityMod, hitDiceRows, hitDieText, longRestPreview, readRolls, shortRestPreview, shortRestPreviewHeal, type HitDiceRow } from '../../domain/sheetTop';
import { Boxes } from './common';
import { Panel } from './Panel';
import type { PanelProps, SheetCtx } from './types';

export function RestPanel({ s, req }: PanelProps<'rest'>) {
  const long = req.rest === 'long';
  return (
    <Panel title={long ? 'Lange Rast' : 'Kurze Rast'} onClose={s.close}>
      {long ? <LongRest s={s} /> : <ShortRest s={s} />}
    </Panel>
  );
}

const classTitle = (s: SheetCtx) => (page: string): string => s.derived?.play?.classes.find((c) => c.page === page)?.title ?? s.rules?.page(page)?.title ?? '';

function ShortRest({ s }: { s: SheetCtx }) {
  const { m, play, readOnly } = s;
  const con = abilityMod(m, 'con');
  const rows = hitDiceRows(play, classTitle(s));
  // Je Klasse die Felder der ausgegebenen Würfel (Text, damit man auch das echte Ergebnis eintragen kann).
  const [spend, setSpend] = useState<Record<string, string[]>>({});
  const rollsOf = (r: HitDiceRow): number[] => readRolls(spend[r.classPage] ?? [], r.die);
  const all = rows.flatMap(rollsOf);
  const pre = shortRestPreviewHeal(all, con, m.hp);
  const back = shortRestPreview(play, m.inspiration);

  const setCount = (r: HitDiceRow, n: number) => {
    const cur = spend[r.classPage] ?? [];
    const next = Math.max(0, Math.min(r.left, n));
    setSpend({ ...spend, [r.classPage]: next > cur.length ? [...cur, ...Array.from({ length: next - cur.length }, () => '')] : cur.slice(0, next) });
  };
  const setRoll = (r: HitDiceRow, i: number, raw: string) => {
    const cur = [...(spend[r.classPage] ?? [])];
    cur[i] = raw;
    setSpend({ ...spend, [r.classPage]: cur });
  };
  const rollAll = (r: HitDiceRow) => {
    const cur = spend[r.classPage] ?? [];
    setSpend({ ...spend, [r.classPage]: cur.map((x) => (x.trim() ? x : String(rollDice({ dice: [{ count: 1, sides: r.die }], bonus: 0 }, s.rand).total))) });
  };
  const finish = () => {
    s.commit(shortRestChanges({ hp: m.hp, conMod: con, spend: rows.map((r) => ({ classPage: r.classPage, rolls: rollsOf(r) })), play, death: { ok: m.deathOk, fail: m.deathFail, stable: m.stable }, inspired: m.inspiration }));
    s.close();
  };

  return (
    <div className="cs-rest">
      <p className="cs-muted">Trefferwürfel ausgeben: je Würfel Wurf + Konstitution (mindestens 1) TP zurück.</p>
      {restHpHint(m.hp) && <p className="cs-rest-hint">{restHpHint(m.hp)}</p>}
      {rows.length === 0 && <p className="cs-muted">Keine Trefferwürfel bekannt – im Bogen „Trefferwürfel“ eintragen (z. B. „3W10“).</p>}
      {rows.map((r) => {
        const fields = spend[r.classPage] ?? [];
        const t = play.hitDice.find((h) => h.classPage === r.classPage);
        return (
          <section key={r.classPage} className="cs-rest-class" aria-label={r.label}>
            <div className="cs-rest-head">
              <span className="cs-rest-name">{r.label}</span>
              <span className="cs-muted">
                {hitDieText(r.die, con)} · übrig {r.left} von {r.max}
              </span>
            </div>
            {t && <Boxes t={t} readOnly={readOnly} onChange={s.commit} label={`Trefferwürfel ${r.label} verbraucht`} />}
            {!readOnly && (
              <div className="cs-rest-spend">
                <span>Ausgeben</span>
                <button type="button" className="cs-icon" aria-label="einen weniger" disabled={fields.length === 0} onClick={() => setCount(r, fields.length - 1)}>
                  −
                </button>
                <span className="cs-rest-n">{fields.length}</span>
                <button type="button" className="cs-icon" aria-label="einen mehr" disabled={fields.length >= r.left} onClick={() => setCount(r, fields.length + 1)}>
                  +
                </button>
                {fields.length > 0 && (
                  <button type="button" className="cs-btn" onClick={() => rollAll(r)}>
                    Würfeln
                  </button>
                )}
              </div>
            )}
            {fields.length > 0 && (
              <div className="cs-rest-rolls">
                {fields.map((v, i) => (
                  <input
                    key={i}
                    className="cs-field cs-num cs-rest-roll"
                    type="text"
                    inputMode="numeric"
                    enterKeyHint="done"
                    autoComplete="off"
                    aria-label={`Wurf ${i + 1} (W${r.die})`}
                    placeholder={`W${r.die}`}
                    value={v}
                    onChange={(e) => setRoll(r, i, e.target.value)}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      {all.length > 0 && (
        <p className="cs-rest-sum" aria-live="polite">
          Heilung <strong>{pre.heal}</strong>
          {pre.to !== null && m.hp && (
            <>
              {' '}
              · TP {m.hp.cur} → <strong>{pre.to}</strong>
            </>
          )}
        </p>
      )}
      {rows.some((r) => (spend[r.classPage] ?? []).length > rollsOf(r).length) && <p className="cs-muted">Würfel ohne Ergebnis werden nicht ausgegeben.</p>}

      {back.length > 0 && (
        <>
          <h3 className="cs-h">Kommt außerdem zurück</h3>
          <ul className="cs-rest-list">
            {back.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </>
      )}

      {!readOnly && (
        <button type="button" className="cs-btn cs-rest-go" onClick={finish}>
          Kurze Rast beenden
        </button>
      )}
    </div>
  );
}

function LongRest({ s }: { s: SheetCtx }) {
  const changes = longRestChanges({ hp: s.m.hp, play: s.play, entries: s.entries });
  const list = longRestPreview(changes, s.m.hp, s.play);
  return (
    <div className="cs-rest">
      {restHpHint(s.m.hp) && <p className="cs-rest-hint">{restHpHint(s.m.hp)}</p>}
      <p className="cs-muted">Nach mindestens 8 Stunden Rast (Regeln SRD 5.2.1). Das wird zurückgesetzt:</p>
      {list.length ? (
        <ul className="cs-rest-list">
          {list.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : (
        <p>Nichts zurückzusetzen – alles ist voll.</p>
      )}
      {!s.readOnly && (
        <button
          type="button"
          className="cs-btn cs-rest-go"
          onClick={() => {
            s.commit(changes);
            s.close();
          }}
        >
          Lange Rast beenden
        </button>
      )}
    </div>
  );
}
