/**
 * Trefferpunkte (Vorbild): oben im Bogen der Kasten mit Heilen/Schaden und einer Zahl, Aktuell / Höchst und Temporär
 * (Antippen öffnet das TP-Fenster); bei 0 TP stehen dort die Todesrettungswürfe (3 Erfolge, 3 Fehlschläge, Würfeln).
 * Im Fenster: Aktuell, Höchst, Temporär, Heilen/Schaden mit Vorschau der neuen TP, Höchst-TP-Anpassung und Höchst-TP
 * überschreiben. Gerechnet wird in domain/sheet und domain/sheetTop; hier wird nur gezeigt und weitergereicht.
 */
import { useEffect, useState } from 'react';
import { hpTotalChanges } from '../domain/build';
import { advantageText, deathChanges, plainAdvantage, deathSaveRollChanges, healChanges, hpSetChanges, parseAmount, stableChanges, tempHpChanges, type CharChanges, type DeathState, type HpState } from '../domain/sheet';
import { revertChanges } from '../domain/entryDraft';
import { playRollMode, rerollD20, rollD20, zeroHpChanges, zeroHpNow, zeroHpText, type D20Roll, type ZeroHpRow } from '../domain/sheetPlay';
import { derivedHpMax, halfDamage, hpAdjustChanges, hpMaxInfo, hpMaxOverrideChanges, hpPreview, ownDefensesText, parseSigned, resistanceText, signedText } from '../domain/sheetTop';
import { saveRollMode } from '../domain/sheetRolls';
import type { SheetCtx } from './parts/types';
import { SheetInput } from './SheetInput';

const isAmount = (raw: string): boolean => parseAmount(raw) !== null;
const deathOf = (s: SheetCtx): DeathState => ({ ok: s.m.deathOk, fail: s.m.deathFail, stable: s.m.stable });

/** Resistenz der Figur: benannt und als Angebot „Halber Schaden“ – nur, wenn es eine gibt. */
function HalfDamage({ s, n, onDone, crit }: { s: SheetCtx; n: number; onDone: () => void; crit?: boolean }) {
  const text = resistanceText(s.play, ownDefensesText(s.entries));
  if (!text) return null;
  const half = halfDamage(n);
  return (
    <div className="cs-hp-half">
      <span>{text}</span>
      {n > 0 && (
        <button
          type="button"
          className="cs-btn cs-hp-dmg"
          onClick={() => {
            s.damage(half, crit);
            onDone();
          }}
        >
          Halber Schaden: {half}
        </button>
      )}
    </div>
  );
}

/** Kasten in der obersten Zeile. */
export function HpBox({ s }: { s: SheetCtx }) {
  const { m, readOnly } = s;
  const hp = m.hp;
  const [amount, setAmount] = useState('');
  if (!hp) return null;
  const name = hp.field.name.trim() || 'Trefferpunkte';
  const n = parseAmount(amount);

  if (!hp.set) {
    return (
      <section className="cs-hp" aria-label={name}>
        <div className="cs-hp-title">{name}</div>
        {readOnly ? (
          <div className="cs-muted">noch nicht eingetragen</div>
        ) : (
          <label className="cs-hp-first">
            <span>Höchste TP</span>
            <SheetInput className="cs-field cs-num" value="" label="Höchste Trefferpunkte" inputMode="numeric" placeholder="z. B. 12" accept={isAmount} onCommit={(raw) => s.commit(hpSetChanges(hp, { max: parseAmount(raw) ?? 0 }))} />
          </label>
        )}
      </section>
    );
  }

  const heal = () => {
    if (!n) return;
    s.commit(healChanges(hp, n, deathOf(s)));
    setAmount('');
  };
  const hurt = () => {
    if (!n) return;
    s.damage(n);
    setAmount('');
  };
  const down = hp.cur <= 0;
  return (
    <section className={`cs-hp${down ? ' cs-down' : ''}`} aria-label={name}>
      {!readOnly && (
        <div className="cs-hp-quick">
          <button type="button" className="cs-btn cs-hp-heal" disabled={!n} onClick={heal}>
            Heilen
          </button>
          <input
            className="cs-field cs-num cs-hp-amount"
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            aria-label="Menge"
            placeholder="Menge"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => {
              // Enter = Schaden (häufigster Fall am Tisch); Heilen per Knopf.
              if (e.key === 'Enter' && n) {
                e.preventDefault();
                hurt();
              }
            }}
          />
          <button type="button" className="cs-btn cs-hp-dmg" disabled={!n} onClick={hurt}>
            Schaden
          </button>
        </div>
      )}
      {!readOnly && !!n && <HalfDamage s={s} n={n} onDone={() => setAmount('')} />}
      {down ? (
        <>
          <DeathSaves s={s} hp={hp} compact />
          <button type="button" className="cs-link cs-hp-open" onClick={() => s.open({ kind: 'hp' })} aria-label={`${name}: ${hp.cur} von ${hp.max}${hp.temp ? `, ${hp.temp} temporär` : ''} – Fenster öffnen`}>
            {hp.cur} / {hp.max} TP{hp.temp ? ` · ${hp.temp} temp.` : ''}
          </button>
        </>
      ) : (
        <button type="button" className="cs-hp-show" onClick={() => s.open({ kind: 'hp' })} aria-label={`${name}: ${hp.cur} von ${hp.max}${hp.temp ? `, ${hp.temp} temporär` : ''} – Fenster öffnen`}>
          <span className="cs-hp-col">
            <span className="cs-hp-small">Aktuell</span>
            <span className="cs-hp-cur">{hp.cur}</span>
          </span>
          <span className="cs-hp-sep">/</span>
          <span className="cs-hp-col">
            <span className="cs-hp-small">Höchst</span>
            <span className="cs-hp-max">{hp.max}</span>
          </span>
          <span className="cs-hp-col cs-hp-tempcol">
            <span className="cs-hp-small">Temp.</span>
            <span className={`cs-hp-temp${hp.temp ? '' : ' cs-muted'}`}>{hp.temp || '–'}</span>
          </span>
        </button>
      )}
      <div className="cs-hp-title">{down ? 'Todesrettungswürfe' : name}</div>
    </section>
  );
}

/** Todesrettungswürfe: Punkte setzen, würfeln (W20), stabil. */
export function DeathSaves({ s, hp, compact }: { s: SheetCtx; hp: HpState; compact?: boolean }) {
  const { m, readOnly } = s;
  const [last, setLast] = useState<string | null>(null);
  // Natürliche 1 mit Halblingsglück: der Wurf, sein Stand davor und was er änderte – zum neu Würfeln.
  const [one, setOne] = useState<{ result: D20Roll; death: DeathState; undo: CharChanges } | null>(null);
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => {
      setLast(null);
      setOne(null);
    }, 12000);
    return () => clearTimeout(t);
  }, [last]);
  const pen = s.play.conditions.d20Penalty;
  const count = (result: D20Roll, death: DeathState, undo: CharChanges) => {
    const r = result.d20 ?? 1;
    const { changes, outcome } = deathSaveRollChanges(r, death, hp, pen - (result.total - r));
    const all = { ...undo, ...changes };
    setOne(r === 1 && !result.again && s.play.reroll ? { result, death, undo: revertChanges(s.entries, changes) } : null);
    s.commit(all);
    const word = { success: 'Erfolg', failure: 'Fehlschlag', stable: 'stabil', dead: 'tot', revived: 'wieder bei 1 TP' }[outcome];
    setLast(`${result.text}${pen > 0 && r > 1 && r < 20 ? ` − ${pen} = ${result.total - pen}` : ''} – ${word}`);
  };
  const lifts = zeroHpNow(s.play, hp, deathOf(s));
  const lift = (z: ZeroHpRow) => {
    if (!z.save) return s.commit(zeroHpChanges(z, hp, deathOf(s)));
    const row = m.saves.find((a) => a.key === z.save!.ability);
    const r = s.d20(`${z.title}: ${zeroHpText(z)}`, row?.save?.text ?? '+0', row ? saveRollMode(s.play, row) : undefined);
    if (r) s.commit(zeroHpChanges(z, hp, deathOf(s), r.way !== 'fail' && r.total >= z.save.dc));
  };
  const roll = () => {
    // Vorteil (Der Überlebende …): zwei W20, der höhere zählt.
    const mode = s.ownMode(playRollMode(s.play, { kind: 'death', marks: m.deathAdv ?? [] }));
    const result = rollD20({ dice: [{ count: 1, sides: 20 }], bonus: 0 }, mode?.way ?? 'normal', s.rand, 20, mode?.dice);
    count(result, deathOf(s), {});
  };
  const dead = m.deathFail >= 3;
  return (
    <div className={`cs-death${compact ? ' cs-death-compact' : ''}`}>
      {!readOnly && !one &&
        lifts.map((z) => (
          <button key={z.uses.path} type="button" className="cs-btn cs-death-lift" title={z.title} {...(z.save ? { 'data-d20': true } : {})} onClick={() => lift(z)}>
            {z.save ? <span className="cs-death-lift-name">{z.title}: </span> : null}
            {zeroHpText(z)}
          </button>
        ))}
      <DeathRow label="Erfolge" count={m.stable ? 3 : m.deathOk} readOnly={readOnly} onSet={(v) => s.commit({ ...deathChanges('ok', v), ...(m.stable && v < 3 ? stableChanges(false) : {}) })} />
      <DeathRow label="Fehlschläge" count={m.deathFail} danger readOnly={readOnly} onSet={(v) => s.commit(deathChanges('fail', v))} />
      <div className="cs-death-foot">
        {!readOnly && !dead && (
          <button type="button" className="cs-btn" data-d20 onClick={roll} title={m.deathAdv ? advantageText(m.deathAdv) : undefined}>
            {plainAdvantage(m.deathAdv) ? 'Würfeln (Vorteil)' : 'Würfeln'}
          </button>
        )}
        {!readOnly && (
          <button type="button" className={`cs-chip${m.stable ? ' cs-on' : ''}`} aria-pressed={m.stable} onClick={() => s.commit(stableChanges(!m.stable))}>
            Stabil
          </button>
        )}
        {dead && <span className="cs-danger-text">Tot</span>}
        {one && !readOnly && (
          <button type="button" className="cs-btn" onClick={() => count(rerollD20(one.result, s.rand), one.death, one.undo)}>
            {s.play.reroll}: neu würfeln
          </button>
        )}
        {last && (
          <span className="cs-death-last" role="status">
            {last}
          </span>
        )}
      </div>
    </div>
  );
}

function DeathRow({ label, count, danger, readOnly, onSet }: { label: string; count: number; danger?: boolean; readOnly?: boolean; onSet: (n: number) => void }) {
  return (
    <div className="cs-death-row" role="group" aria-label={`Todesrettungswürfe: ${label}`}>
      <span className="cs-death-label">{label}</span>
      {[0, 1, 2].map((i) => (
        <button
          key={i}
          type="button"
          className={`cs-pip${i < count ? (danger ? ' cs-on-danger' : ' cs-on') : ''}`}
          aria-label={`${label} ${i + 1}`}
          aria-pressed={i < count}
          disabled={readOnly}
          onClick={() => onSet(count === i + 1 ? i : i + 1)}
        />
      ))}
    </div>
  );
}

/** Inhalt des TP-Fensters. */
export function HpEditor({ s }: { s: SheetCtx }) {
  const { m, readOnly } = s;
  const hp = m.hp;
  const [amount, setAmount] = useState('');
  const [crit, setCrit] = useState(false);
  const [dropAsk, setDropAsk] = useState(false);
  if (!hp) return <p className="cs-muted">Die Feldliste hat keine Trefferpunkte.</p>;
  const n = parseAmount(amount) ?? 0;
  const pre = hpPreview(hp, n);
  const { base, rule, adjust } = hpMaxInfo(hp, derivedHpMax(s.derived?.values, hp.field.id));
  const ruleWith = rule === null ? null : Math.max(1, rule + adjust);
  // TP-Höchstwert insgesamt (Charakterbau): eine eigene Höchstzahl lässt sich als Regelwert merken.
  const ht = s.derived?.hpTotal ?? null;
  // Nur eine eigene Höchstzahl über der Regel wird angeboten: eine darunter ist meist ein alter Stand, der beim
  // Aufstieg hängen blieb – sie festzuschreiben verlöre die neuen Stufen.
  const offerOwn = !readOnly && ht !== null && base !== null && rule !== null && base > rule;
  const setNum = (key: 'cur' | 'max') => (raw: string) => {
    const v = parseAmount(raw);
    if (v !== null) s.commit(key === 'max' ? hpMaxOverrideChanges(hp, v) : hpSetChanges(hp, { cur: v }, deathOf(s)));
  };
  const down = hp.cur <= 0;
  const done = () => {
    setAmount('');
    setCrit(false);
  };
  const heal = () => {
    s.commit(healChanges(hp, n, deathOf(s)));
    done();
  };
  const hurt = () => {
    s.damage(n, crit);
    done();
  };

  return (
    <div className="cs-hpe">
      <div className="cs-hpe-values">
        <label className="cs-hpe-cell">
          <span className="cs-hp-small">Aktuell</span>
          <SheetInput className={`cs-field cs-num cs-hpe-big${down ? ' cs-danger-text' : ''}`} value={hp.set ? String(hp.cur) : ''} label="Aktuelle Trefferpunkte" inputMode="numeric" readOnly={readOnly} accept={isAmount} onCommit={setNum('cur')} />
        </label>
        <label className="cs-hpe-cell">
          <span className="cs-hp-small">Höchst</span>
          <SheetInput className="cs-field cs-num cs-hpe-big" value={hp.set ? String(hp.max) : ''} label="Höchste Trefferpunkte (überschreiben)" inputMode="numeric" readOnly={readOnly} accept={isAmount} onCommit={setNum('max')} />
        </label>
        <label className="cs-hpe-cell">
          <span className="cs-hp-small">Temporär</span>
          <SheetInput className="cs-field cs-num cs-hpe-big" value={hp.temp ? String(hp.temp) : ''} label="Temporäre Trefferpunkte" inputMode="numeric" placeholder="0" readOnly={readOnly} accept={(raw) => raw.trim() === '' || isAmount(raw)} onCommit={(raw) => s.commit(tempHpChanges(parseAmount(raw) ?? 0))} />
        </label>
      </div>

      {!readOnly && hp.set && (
        <>
          <div className="cs-hpe-change">
            <button type="button" className="cs-btn cs-hp-heal" disabled={!n} onClick={heal}>
              Heilen
            </button>
            <input
              className="cs-field cs-num cs-hp-amount"
              type="text"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              aria-label="Menge"
              placeholder="Menge"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && n) {
                  e.preventDefault();
                  hurt();
                }
              }}
            />
            <button type="button" className="cs-btn cs-hp-dmg" disabled={!n} onClick={hurt}>
              Schaden
            </button>
          </div>
          <HalfDamage s={s} n={n} onDone={done} crit={crit} />
          {n > 0 && (
            <p className="cs-hpe-preview" aria-live="polite">
              Neue TP: geheilt <strong>{pre.heal}</strong> · nach Schaden <strong>{pre.damage}</strong>
              {hp.temp > 0 && ` (temporär bleibt ${pre.temp})`}
            </p>
          )}
          {down && (
            <label className="cs-hpe-crit">
              <input type="checkbox" checked={crit} onChange={(e) => setCrit(e.target.checked)} /> Kritischer Treffer (zwei Fehlschläge)
            </label>
          )}
        </>
      )}

      {hp.set && (down || m.deathOk > 0 || m.deathFail > 0 || m.stable) && (
        <>
          <h3 className="cs-h">Todesrettungswürfe</h3>
          <DeathSaves s={s} hp={hp} />
        </>
      )}

      {hp.set && (
        <>
          <h3 className="cs-h">Höchste Trefferpunkte</h3>
          <div className="cs-hpe-max">
            {rule !== null ? <span className="cs-muted">Nach Regel {rule}</span> : <span className="cs-muted">Ohne Charakterbau</span>}
            {base !== null && base !== rule && <span className="cs-muted">Eigene {base}</span>}
            <label className="cs-hpe-adj">
              <span>Anpassung</span>
              <SheetInput
                className="cs-field cs-num"
                value={adjust ? signedText(adjust) : ''}
                label="Höchst-TP-Anpassung"
                placeholder="±0"
                readOnly={readOnly}
                accept={(raw) => parseSigned(raw) !== null}
                onCommit={(raw) => base !== null && s.commit(hpAdjustChanges(hp, base, parseSigned(raw) ?? 0))}
              />
            </label>
            {rule !== null && ruleWith !== null && hp.max !== ruleWith && !readOnly && (
              <button type="button" className="cs-link cs-hpe-reset" onClick={() => s.commit(hpAdjustChanges(hp, rule, adjust))}>
                Wieder nach Regel ({ruleWith})
              </button>
            )}
          </div>
          {ht && (ht.total || offerOwn) && (
            <div className="cs-hpe-total">
              {ht.total && <span className="cs-muted">Insgesamt eingetragen für Stufe {ht.total.upTo}: {ht.total.max}</span>}
              {offerOwn && base !== null && (
                <button type="button" className="cs-link" onClick={() => s.commit(hpTotalChanges(s.entries, base, ht.bonus))} title="Die eigene Höchstzahl als TP-Höchstwert insgesamt merken: spätere Stufen kommen mit Wurf dazu">
                  Eigene {base} als Höchstwert für Stufe {ht.level} übernehmen
                </button>
              )}
              {!readOnly && ht.total && !dropAsk && (
                <button type="button" className="cs-link" onClick={() => setDropAsk(true)} title="Die gespeicherten Einzelwürfe gelten wieder">
                  Zurück zu den Einzelwürfen
                </button>
              )}
              {!readOnly && ht.total && dropAsk && (
                <span className="cs-hpe-confirm">
                  <span className="cs-muted">{ht.total.max} entfernen? Es gelten wieder die Einzelwürfe.</span>
                  <button
                    type="button"
                    className="cs-link cs-danger-text"
                    onClick={() => {
                      s.commit(hpTotalChanges(s.entries, null));
                      setDropAsk(false);
                    }}
                  >
                    Entfernen
                  </button>
                  <button type="button" className="cs-link" onClick={() => setDropAsk(false)}>
                    Behalten
                  </button>
                </span>
              )}
            </div>
          )}
          <p className="cs-muted cs-hpe-note">„Höchst“ oben überschreibt die Höchstzahl; die Anpassung (z. B. durch einen Zauber) kommt auf die geltende Höchstzahl und bleibt stehen, bis sie wieder 0 ist.</p>
        </>
      )}
    </div>
  );
}
