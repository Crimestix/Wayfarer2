/**
 * Baustein „Spielerfigur“ im Text: der gemeinsame Bogen (src/sheet) als dünne Hülle. Gerechnet wird in domain/sheet,
 * gestempelt, gespeichert und gesendet in ui/playerLink – hier wird nur gezeigt und weitergegeben. Dazu der Verlauf:
 * was beim Abgleich verdrängt wurde, mit „zurückholen“.
 *
 * Aufstieg (Entscheidung 3, Vertrag „Aufstieg, Klassenkombination, Zauber“ § 1): in der Kopfzeile „Aufstieg freigeben
 * bis Stufe [N]“ mit der Zeile „Stufe 3 · Aufstieg freigegeben bis 4“. Der Spielleiter steigt auch selbst auf („Stufe
 * hinzufügen“: Klasse wählen, würfeln oder Wurf eintragen) und nimmt die letzte Stufe zurück. Offene Wahlen der neuen
 * Stufe beantwortet der Spieler in der App.
 */
import '../ui/levelRelease.css';
import { ArrowUpCircle, Dices, History, RotateCcw, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildView, characterLevel, MAX_LEVEL } from '../domain/build';
import { characterDerived } from '../domain/campaignRules';
import { deriveCharacter } from '../domain/character';
import { sameJson, type CharEntries, type Stamp } from '../domain/charDoc';
import { addLevelChanges, hpRollChanges, levelUpClassOptions, releaseChanges, releasedLevel, releaseText, rollHitDie, undoFinishedLevelChanges, withHpFollow } from '../domain/levelUp';
import type { RulesLookup } from '../domain/rulesPackage';
import type { StatField } from '../domain/stats';
import type { CharChanges } from '../domain/sheet';
import { lostBy, ownCharBlock, pathLabel, valueText } from '../domain/charLink';
import { characterFieldSet, characterSetHint, restoreEntries, sheetFieldSet, type CharacterBlock } from '../domain/charPage';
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
export function CharacterBlockView({ block, pageId, readOnly = false }: { block: CharacterBlock; pageId: string | null; readOnly?: boolean }) {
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

  const labelCtx = { history: block.history, pageTitle: (id: string) => ws.get(id)?.title };

  const imageUrl = (hash: string): string | null => {
    const file = state.images[hash];
    return file ? app.imageUrl(file) : null;
  };

  return (
    <div className="char-block">
      <div className="char-head">
        <span className="char-kind">Spielerfigur</span>
        <span className="char-owner">{block.owner ? `Spieler: ${block.owner}` : 'Spieler unbekannt'}</span>
        {waiting > 0 && (
          <span className="char-wait" title="Diese Änderungen sind in der Kampagne gespeichert und gehen hinaus, sobald der Dienst erreichbar ist">
            {waiting === 1 ? '1 Änderung wartet auf den Dienst' : `${waiting} Änderungen warten auf den Dienst`}
          </span>
        )}
        <span className="grow" />
        {editable && <ReleasePicker e={e} onChange={commit} />}
        {editable && level >= 1 && level < MAX_LEVEL && !adding && (
          <button type="button" className="ww-ghost" onClick={() => setAdding(true)} title="Eine Stufe selbst hinzufügen oder die letzte zurücknehmen">
            <ArrowUpCircle size={13} /> Stufe hinzufügen
          </button>
        )}
        {block.history.length > 0 && (
          <button type="button" className="ww-ghost" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)} title="Was beim Abgleich verdrängt wurde">
            <History size={13} /> Verlauf ({block.history.length})
          </button>
        )}
      </div>
      {editable && adding && <AddLevel e={e} rules={rules} fields={fieldSet?.fields ?? []} stamp={() => link.stamp()} onChange={commit} onClose={() => setAdding(false)} />}
      {!own && <p className="char-note">Kopie der Figur „{charName(e) || 'ohne Namen'}“ – sie lebt auf ihrer eigenen Seite in der Gruppe.</p>}
      {historyOpen && (
        <ul className="char-history">
          {block.history.map((l) => {
            const current = e[l.path];
            const same = current !== undefined && sameJson(current.v, l.v);
            return (
              <li key={`${l.path}:${l.s.at}:${l.s.n}:${l.s.by}`}>
                <span className="char-hist-what">{pathLabel(l.path, set?.fields ?? [], e, labelCtx)}</span>
                <span className="char-hist-value">{valueText(l.v)}</span>
                <span className="char-hist-who">
                  {lostBy(l)}, {when(l.s.at)}
                </span>
                {editable && (
                  <button
                    type="button"
                    className="ww-ghost"
                    disabled={same}
                    title={same ? 'Steht gerade so auf dem Bogen' : 'Diesen Wert wieder eintragen (auch beim Spieler)'}
                    onClick={() => pageId && link.commitEntries(pageId, restoreEntries(l, link.stamp(), { history: block.history, entries: e }))}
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
        {...(editable && level >= 1 && level < MAX_LEVEL ? { onLevelUp: () => setAdding(true), levelUpTo: level + 1 } : {})}
      />
    </div>
  );
}

// ---------------------------------------------------------------- Aufstieg: Freigabe und Stufe für den Spielleiter

/**
 * „Aufstieg freigeben bis Stufe [N]“ – ein Auswahlfeld, daneben der Stand („Stufe 3 · Aufstieg freigegeben bis 4“).
 * Auch in „Spieler am Tisch“ (ui/Players) je Figur.
 */
export function ReleasePicker({ e, onChange, compact = false }: { e: CharEntries; onChange: (changes: CharChanges) => void; compact?: boolean }) {
  const n = characterLevel(buildView(e));
  const released = releasedLevel(e);
  const value = released !== null && released > n ? String(released) : '';
  const options = Array.from({ length: Math.max(0, MAX_LEVEL - Math.max(n, 1)) }, (_, i) => Math.max(n, 1) + 1 + i);
  return (
    <span className={`lr-release${value ? ' lr-on' : ''}${compact ? ' lr-compact' : ''}`}>
      <span className="lr-text">{releaseText(e)}</span>
      <select
        className="lr-select"
        value={value}
        aria-label="Aufstieg freigeben bis Stufe"
        title="Bis zu dieser Stufe darf der Spieler in der App selbst aufsteigen"
        disabled={n >= MAX_LEVEL}
        onChange={(ev) => onChange(releaseChanges(ev.target.value === '' ? null : Number(ev.target.value)))}
      >
        <option value="">{value ? 'Freigabe zurückziehen' : 'Aufstieg freigeben …'}</option>
        {options.map((k) => (
          <option key={k} value={k}>
            bis Stufe {k}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Einträge mit der neuen Stufe (für hpRollChanges, das die Stufe in den Einträgen erwartet). */
function withEntry(e: CharEntries, changes: CharChanges, stamp: Stamp): CharEntries {
  const out: CharEntries = { ...e };
  for (const [path, v] of Object.entries(changes)) if (v !== null) out[path] = { v, s: stamp };
  return out;
}

/**
 * „Stufe hinzufügen“ (Spielleiter, ohne Grenze): Klasse wählen (eigene oder weitere), würfeln oder Wurf eintragen,
 * hinzufügen; daneben „Letzte Stufe zurücknehmen“. Offene Wahlen der Stufe beantwortet der Spieler in der App.
 */
function AddLevel({ e, rules, fields, stamp, onChange, onClose }: { e: CharEntries; rules: RulesLookup; fields: readonly StatField[]; stamp: () => Stamp; onChange: (changes: CharChanges) => void; onClose: () => void }) {
  const d = useMemo(() => deriveCharacter(rules, e), [rules, e]);
  const options = useMemo(() => levelUpClassOptions(rules, d), [rules, d]);
  const n = characterLevel(buildView(e));
  const [cls, setCls] = useState(() => options.find((o) => o.group === 'mine')?.page ?? options[0]?.page ?? '');
  const [roll, setRoll] = useState('');
  const [undoAsk, setUndoAsk] = useState(false);
  const opt = options.find((o) => o.page === cls) ?? null;
  const die = opt?.hitDie ?? 0;
  const mine = options.filter((o) => o.group === 'mine');
  const others = options.filter((o) => o.group !== 'mine');
  const rollNum = roll.trim() === '' ? null : Number(roll);
  const add = () => {
    const level = addLevelChanges(e, cls, n + 1);
    if (!Object.keys(level).length) return;
    const hp = rollNum !== null && Number.isFinite(rollNum) ? hpRollChanges(withEntry(e, level, stamp()), n + 1, rollNum) : {};
    // Ein voller TP-Vorrat folgt dem neuen Höchstwert gleich mit (wie „Fertig“ im Aufstieg der App).
    onChange(withHpFollow(rules, fields, e, { ...level, ...hp }));
    setRoll('');
  };
  const last = buildView(e).levels[n - 1];
  const lastTitle = last ? (rules.page(last.cls)?.title ?? last.cls) : '';
  return (
    <div className="lr-add" role="group" aria-label="Stufe hinzufügen">
      <div className="lr-add-row">
        <ArrowUpCircle size={14} className="lr-gold" aria-hidden />
        <span className="lr-add-title">Stufe {n + 1} hinzufügen</span>
        <select className="lr-select" value={cls} aria-label="Klasse" onChange={(ev) => setCls(ev.target.value)}>
          {mine.length > 0 && (
            <optgroup label="Eigene Klassen">
              {mine.map((o) => (
                <option key={o.page} value={o.page}>
                  {o.title} {o.current} → {o.current + 1}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label={mine.length ? 'Weitere Klasse' : 'Klasse'}>
            {others.map((o) => (
              <option key={o.page} value={o.page}>
                {o.title}
              </option>
            ))}
          </optgroup>
        </select>
        <span className="lr-muted">TP-Wurf{die ? ` (W${die})` : ''}</span>
        <input className="lr-roll" inputMode="numeric" placeholder={die ? `1–${die}` : '–'} value={roll} aria-label="TP-Wurf" onChange={(ev) => setRoll(ev.target.value.replace(/[^0-9]/g, '').slice(0, 3))} />
        <button type="button" className="btn small" disabled={die <= 0} onClick={() => setRoll(String(rollHitDie(die, Math.random)))} title="Trefferwürfel würfeln">
          <Dices size={13} /> Würfeln
        </button>
        <button type="button" className="btn small primary" disabled={!cls || n >= MAX_LEVEL} onClick={add}>
          Hinzufügen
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
      {rollNum === null && <span className="lr-muted">Ohne Wurf fehlen die TP dieser Stufe – der Spieler kann ihn in der App nachtragen.</span>}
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
