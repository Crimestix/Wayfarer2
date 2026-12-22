/**
 * Baustein „Spielerfigur“ im Text: der gemeinsame Bogen (src/sheet) als dünne Hülle. Gerechnet wird in domain/sheet,
 * gestempelt, gespeichert und gesendet in ui/playerLink – hier wird nur gezeigt und weitergegeben. Dazu der Verlauf:
 * was beim Abgleich verdrängt wurde, mit „zurückholen“.
 *
 * Aufstieg: die Stufe stellt der Spieler in der App selbst ein, frei bis 20 wie bei D&D Beyond – ohne Freigabe
 * (Entscheidung 17. 12. 2026; ein gespeichertes `gm/lvl` bleibt stehen, wirkt aber nicht mehr). Der Spielleiter steigt
 * auch selbst auf („Stufe hinzufügen“: eine oder mehrere Stufen auf einmal, Klasse wählen, würfeln, Wurf eintragen oder
 * offen lassen) und nimmt die letzte Stufe zurück. Offene Wahlen der neuen Stufen beantwortet der Spieler in der App.
 */
import '../ui/levelRelease.css';
import { ArrowUpCircle, Dices, History, RotateCcw, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildView, characterLevel, hpTotalChanges, MAX_LEVEL } from '../domain/build';
import { characterDerived } from '../domain/campaignRules';
import { deriveCharacter } from '../domain/character';
import { type CharEntries, type Stamp } from '../domain/charDoc';
import { addLevelChanges, hpRollChanges, levelUpClassOptions, rollHitDie, undoFinishedLevelChanges, withHpFollow } from '../domain/levelUp';
import { addLevelsChanges } from '../domain/levelJump';
import type { RulesLookup } from '../domain/rulesPackage';
import type { StatField } from '../domain/stats';
import type { CharChanges } from '../domain/sheet';
import { historyRows, restoreRow } from '../domain/charHistory';
import { lostBy, ownCharBlock } from '../domain/charLink';
import { characterFieldSet, characterSetHint, sheetFieldSet, type CharacterBlock } from '../domain/charPage';
import { plainText } from '../domain/links';
import { docSection } from '../domain/rulesClient';
import { charName } from '../domain/playerTable';
import { makeId } from '../domain/pages';
import { CharacterSheet } from '../sheet/CharacterSheet';
import { campaignRulesOf } from '../ui/campaignRulesOf';
import { useApp, useWorkspace } from '../ui/context';
import { usePlayerLink } from '../ui/playerLink';
import { useFieldSets } from './fieldSets';

function when(t: number): string {
  return new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Ein Baustein der Figur. `readOnly` in einer Einbettung; eine Kopie auf einer fremden Seite ist immer nur zum Ansehen. */
export function CharacterBlockView({ block, pageId, readOnly = false, head = false }: { block: CharacterBlock; pageId: string | null; readOnly?: boolean; /** Nur der Kopf des Bogens (Fenster der Figur am Spieltisch). */ head?: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const sets = useFieldSets();
  const [historyOpen, setHistoryOpen] = useState(false);
  const page = pageId ? ws.get(pageId) : undefined;
  // Nur auf ihrer eigenen Seite lebt die Figur; eine eingefügte Kopie anderswo ist ein Schnappschuss.
  const own = page !== undefined && ownCharBlock(page)?.id === block.id;
  const editable = own && !readOnly && pageId !== null;
  const set = characterFieldSet(sets);
  const fieldSet = sheetFieldSet(set);
  const e = block.char.e;
  const waiting = block.outbox ? Object.keys(block.outbox).length : 0;
  // Dieselbe Rechnung wie in der Spieler-App – mit dem Regelwerk aus den eigenen Seiten (nicht erst nach der Freigabe).
  const rules = campaignRulesOf(ws);
  const derived = useMemo(() => characterDerived(rules, fieldSet?.fields ?? [], e), [rules, fieldSet, e]);

  const [adding, setAdding] = useState(false);
  const commit = (changes: CharChanges) => {
    if (editable && pageId) link.editChar(pageId, changes);
  };
  const level = characterLevel(buildView(e));

  const labelCtx = { history: block.history, pageTitle: (id: string) => ws.get(id)?.title, rules };

  const imageUrl = (hash: string): string | null => {
    const file = state.images[hash];
    return file ? app.imageUrl(file) : null;
  };

  return (
    <div className="char-block">
      {!head && <div className="char-head">
        <span className="char-kind">Spielerfigur</span>
        <span className="char-owner">{block.owner ? `Spieler: ${block.owner}` : 'Spieler unbekannt'}</span>
        {waiting > 0 && (
          <span className="char-wait" title="Diese Änderungen sind in der Kampagne gespeichert und gehen hinaus, sobald der Dienst erreichbar ist">
            {waiting === 1 ? '1 Änderung wartet auf den Dienst' : `${waiting} Änderungen warten auf den Dienst`}
          </span>
        )}
        <span className="grow" />
        {editable && level >= 1 && level < MAX_LEVEL && !adding && (
          <button type="button" className="ww-ghost" onClick={() => setAdding(true)} title="Eine oder mehrere Stufen selbst hinzufügen oder die letzte zurücknehmen">
            <ArrowUpCircle size={13} /> Stufe hinzufügen
          </button>
        )}
        {block.history.length > 0 && (
          <button type="button" className="ww-ghost" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)} title="Was beim Abgleich verdrängt wurde">
            <History size={13} /> Verlauf ({block.history.length})
          </button>
        )}
      </div>}
      {editable && adding && <AddLevel e={e} rules={rules} fields={fieldSet?.fields ?? []} stamp={() => link.stamp()} onChange={commit} onClose={() => setAdding(false)} />}
      {!own && <p className="char-note">Kopie der Figur „{charName(e) || 'ohne Namen'}“ – sie lebt auf ihrer eigenen Seite in der Gruppe.</p>}
      {historyOpen && (
        <ul className="char-history">
          {historyRows(block.history, set?.fields ?? [], e, labelCtx).map((row) => {
            const l = row.first;
            return (
              <li key={row.key}>
                <span className="char-hist-what">{row.what}</span>
                <span className="char-hist-value" title={row.value}>
                  {row.value}
                </span>
                <span className="char-hist-who">
                  {lostBy(l)}, {when(l.s.at)}
                </span>
                {editable && (
                  <button
                    type="button"
                    className="ww-ghost"
                    disabled={row.same}
                    title={row.same ? 'Steht gerade so auf dem Bogen' : row.lost.length > 1 ? 'Den ganzen Gegenstand wieder eintragen (auch beim Spieler)' : 'Diesen Wert wieder eintragen (auch beim Spieler)'}
                    onClick={() => pageId && link.commitEntries(pageId, restoreRow(row, link.stamp(), { history: block.history, entries: e }))}
                  >
                    <RotateCcw size={12} /> zurückholen
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <CharacterSheet
        fieldSet={fieldSet}
        entries={e}
        readOnly={!editable}
        imageUrl={imageUrl}
        newId={makeId}
        missingHint={characterSetHint(sets) ?? undefined}
        derived={derived}
        rules={rules}
        ruleText={(id, section) => {
          // Regeltext im Seitenfenster: Absätze der Seite (bzw. des Abschnitts) als schlichter Text (Geheimnisse nicht – auch hier nicht).
          const p = ws.get(id);
          const doc = p ? (section ? docSection(p.content, section) : p.content) : null;
          const paras = (doc?.content ?? []).map((n) => plainText(n, { skipSecrets: true }).trim()).filter(Boolean);
          return paras.length ? (
            <div className="cs-rule-text">
              {paras.map((t, i) => (
                <p key={i}>{t}</p>
              ))}
            </div>
          ) : null;
        }}
        onChange={commit}
        head={head}
        {...(editable && !head && level >= 1 && level < MAX_LEVEL ? { onLevelUp: () => setAdding(true), levelUpTo: level + 1 } : {})}
      />
    </div>
  );
}

// ---------------------------------------------------------------- Stufen hinzufügen (Spielleiter)

/** Einträge mit der neuen Stufe (für hpRollChanges, das die Stufe in den Einträgen erwartet). */
function withEntry(e: CharEntries, changes: CharChanges, stamp: Stamp): CharEntries {
  const out: CharEntries = { ...e };
  for (const [path, v] of Object.entries(changes)) if (v !== null) out[path] = { v, s: stamp };
  return out;
}

/**
 * „Stufe hinzufügen“ (Spielleiter): Zielstufe wählen (mehrere Stufen auf einmal, bis 20), Klasse wählen (eigene oder
 * weitere); bei einer Stufe würfeln oder Wurf eintragen, bei mehreren „alle würfeln“ oder offen lassen; hinzufügen.
 * Daneben „Letzte Stufe zurücknehmen“. Offene Wahlen und Würfe der Stufen trägt der Spieler in der App nach.
 */
function AddLevel({ e, rules, fields, stamp, onChange, onClose }: { e: CharEntries; rules: RulesLookup; fields: readonly StatField[]; stamp: () => Stamp; onChange: (changes: CharChanges) => void; onClose: () => void }) {
  const d = useMemo(() => deriveCharacter(rules, e), [rules, e]);
  const options = useMemo(() => levelUpClassOptions(rules, d), [rules, d]);
  const n = characterLevel(buildView(e));
  const [cls, setCls] = useState(() => options.find((o) => o.group === 'mine')?.page ?? options[0]?.page ?? '');
  const [roll, setRoll] = useState('');
  const [rollAll, setRollAll] = useState(true);
  // TP-Höchstwert insgesamt für die Zielstufe (statt der Würfe; der Spieler weiß seine Würfe nicht mehr).
  const [total, setTotal] = useState('');
  const [wantTo, setWantTo] = useState(0);
  const [undoAsk, setUndoAsk] = useState(false);
  // Zielstufe: Vorgabe die nächste; nach dem Hinzufügen wieder die nächste.
  const to = Math.max(n + 1, Math.min(MAX_LEVEL, wantTo));
  const count = to - n;
  const opt = options.find((o) => o.page === cls) ?? null;
  const die = opt?.hitDie ?? 0;
  const mine = options.filter((o) => o.group === 'mine');
  const others = options.filter((o) => o.group !== 'mine');
  const rollNum = roll.trim() === '' ? null : Number(roll);
  const totalNum = total.trim() === '' ? null : Number(total);
  const hasTotal = totalNum !== null && Number.isFinite(totalNum) && totalNum >= 1;
  const targets = Array.from({ length: Math.max(0, MAX_LEVEL - n) }, (_, i) => n + 1 + i);
  const add = () => {
    if (count > 1) {
      const levels = addLevelsChanges(rules, e, cls, count, rollAll && !hasTotal ? Math.random : null);
      if (!Object.keys(levels).length) return;
      const sum = hasTotal ? hpTotalChanges(withEntry(e, levels, stamp()), totalNum) : {};
      onChange(withHpFollow(rules, fields, e, { ...levels, ...sum }));
    } else {
      const level = addLevelChanges(e, cls, n + 1);
      if (!Object.keys(level).length) return;
      const next = withEntry(e, level, stamp());
      const hp = hasTotal ? hpTotalChanges(next, totalNum) : rollNum !== null && Number.isFinite(rollNum) ? hpRollChanges(next, n + 1, rollNum) : {};
      // Ein voller TP-Vorrat folgt dem neuen Höchstwert gleich mit (wie „Fertig“ im Aufstieg der App).
      onChange(withHpFollow(rules, fields, e, { ...level, ...hp }));
    }
    setRoll('');
    setTotal('');
    setWantTo(0);
  };
  const last = buildView(e).levels[n - 1];
  const lastTitle = last ? (rules.page(last.cls)?.title ?? last.cls) : '';
  return (
    <div className="lr-add" role="group" aria-label="Stufe hinzufügen">
      <div className="lr-add-row">
        <ArrowUpCircle size={14} className="lr-gold" aria-hidden />
        <span className="lr-add-title">Stufe {n} →</span>
        <select className="lr-select" value={to} aria-label="Zielstufe" title="Mehrere Stufen auf einmal hinzufügen" onChange={(ev) => setWantTo(Number(ev.target.value))}>
          {targets.map((k) => (
            <option key={k} value={k}>
              Stufe {k}
            </option>
          ))}
        </select>
        <select className="lr-select" value={cls} aria-label="Klasse" onChange={(ev) => setCls(ev.target.value)}>
          {mine.length > 0 && (
            <optgroup label="Eigene Klassen">
              {mine.map((o) => (
                <option key={o.page} value={o.page}>
                  {o.title} {o.current} → {Math.min(MAX_LEVEL, o.current + count)}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={mine.length ? 'Weitere Klasse' : 'Klasse'}>
            {others.map((o) => (
              <option key={o.page} value={o.page}>
                {o.title}
                {count > 1 ? ` ${count}` : ''}
              </option>
            ))}
          </optgroup>
        </select>
        {count > 1 ? (
          <label className="lr-muted lr-check">
            <input type="checkbox" checked={rollAll} disabled={die <= 0} onChange={(ev) => setRollAll(ev.target.checked)} />
            {`Alle ${count} TP-Würfe würfeln${die ? ` (W${die})` : ''}`}
          </label>
        ) : (
          <>
            <span className="lr-muted">TP-Wurf{die ? ` (W${die})` : ''}</span>
            <input className="lr-roll" inputMode="numeric" placeholder={die ? `1–${die}` : '–'} value={roll} aria-label="TP-Wurf" onChange={(ev) => setRoll(ev.target.value.replace(/[^0-9]/g, '').slice(0, 3))} />
            <button type="button" className="btn small" disabled={die <= 0} onClick={() => setRoll(String(rollHitDie(die, Math.random)))} title="Trefferwürfel würfeln">
              <Dices size={13} /> Würfeln
            </button>
          </>
        )}
        <span className="lr-muted">oder TP insgesamt</span>
        <input
          className="lr-roll"
          inputMode="numeric"
          placeholder="–"
          value={total}
          aria-label={`TP-Höchstwert insgesamt auf Stufe ${to}`}
          title={`Höchste TP auf Stufe ${to}, wie auf dem bisherigen Bogen – ersetzt die Würfe bis dahin`}
          onChange={(ev) => setTotal(ev.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
        />
        <button type="button" className="btn small primary" disabled={!cls || n >= MAX_LEVEL} onClick={add}>
          {count > 1 ? `${count} Stufen hinzufügen` : 'Hinzufügen'}
        </button>
        <span className="grow" />
        <button type="button" className="btn small" onClick={onClose}>
          Schließen
        </button>
      </div>
      {opt && (opt.hints.length > 0 || opt.gains.length > 0) && (
        <div className="lr-add-notes">
          {opt.gains.length > 0 && <span>Bei Klassenkombination: {opt.gains.join(' · ')}</span>}
          {opt.hints.map((h) => (
            <span key={h} className="lr-hint">
              {h}
            </span>
          ))}
        </div>
      )}
      {!hasTotal && (count > 1 ? !rollAll || die <= 0 : rollNum === null) && (
        <span className="lr-muted">{count > 1 ? 'Ohne Würfe fehlen die TP dieser Stufen – der Spieler kann sie in der App nachtragen.' : 'Ohne Wurf fehlen die TP dieser Stufe – der Spieler kann ihn in der App nachtragen.'}</span>
      )}
      {n >= 2 && (
        <div className="lr-add-row">
          {undoAsk ? (
            <>
              <span className="lr-muted">
                Stufe {n} ({lastTitle}) zurücknehmen? Ihre Wahlen bleiben gespeichert und gelten wieder, wenn dieselbe Klasse erneut aufsteigt.
              </span>
              <button type="button" className="btn small" onClick={() => setUndoAsk(false)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn small danger"
                onClick={() => {
                  onChange(undoFinishedLevelChanges(rules, fields, e));
                  setUndoAsk(false);
                }}
              >
                Zurücknehmen
              </button>
            </>
          ) : (
            <button type="button" className="btn small" onClick={() => setUndoAsk(true)}>
              <Undo2 size={13} /> Letzte Stufe zurücknehmen
            </button>
          )}
        </div>
      )}
    </div>
  );
}
