/**
 * Kopf des Bogens (Vorbild): Bild, Name, Zeile „Geschlecht · Spezies · Klasse“ (Geschlecht aus den Eigenschaften im
 * Reiter Hintergrund), Stufe und EP, Charakterbau (offene Wahlen), „Aufstieg auf Stufe N“ (nach Freigabe), Kurze Rast und
 * Lange Rast (je ein Seitenfenster).
 *
 * Stufe: Hat die Figur Regeln (Klassen aus dem Charakterbau), steht sie als Anzeige mit allen Klassen („Magier 3 ·
 * Kämpfer 1“); eintragen von Hand geht über „eigener Wert“ (dann „Regel: 4“ daneben, Antippen = wieder nach Regel).
 * Ohne Regeln bleibt das freie Feld.
 */
import './Header.css';
import { ArrowUpCircle, Coffee, Moon } from 'lucide-react';
import { Fragment, useState } from 'react';
import { IDENTITY, nameChanges, textChanges, type TextKey } from '../../domain/sheet';
import { PLAY } from '../../domain/sheetPlay';
import { SheetInput } from '../SheetInput';
import { Portrait, RuleNote } from './common';
import type { PartProps } from './types';

export function Header({ s }: PartProps) {
  const { m, readOnly } = s;
  const { singles } = m;
  const d = m.derived;
  const name = m.view.name;
  const picture = m.view.image && s.imageUrl ? s.imageUrl(m.view.image) : null;
  const genderRaw = s.entries[PLAY.trait('gender')]?.v;
  const gender = typeof genderRaw === 'string' ? genderRaw.trim() : '';
  const setText = (key: TextKey, raw: string) => {
    if ((m.texts[key] ?? '') !== raw) s.commit(textChanges(key, raw));
  };
  return (
    <header className="cs-head">
      <Portrait url={picture} name={name} onPick={readOnly ? undefined : s.onPickImage} />
      <div className="cs-head-main">
        <SheetInput className="cs-name" value={name} label="Name der Figur" placeholder="Name" readOnly={readOnly} idleMs={800} accept={(raw) => raw.trim() !== ''} onCommit={(raw) => s.commit(nameChanges(raw.trim()))} />
        <div className="cs-identity">
          {gender && <span className="cs-gender">{gender}</span>}
          {IDENTITY.filter((t) => t.key !== 'background').map((t, i) => (
            <Fragment key={t.key}>
              {(i > 0 || gender) && (
                <span className="cs-ident-sep" aria-hidden>
                  ·
                </span>
              )}
              <SheetInput className="cs-field cs-ident" value={m.texts[t.key] ?? ''} label={t.label} placeholder={t.label} readOnly={readOnly} idleMs={1000} onCommit={(raw) => setText(t.key, raw)} />
            </Fragment>
          ))}
        </div>
        <div className="cs-head-sub">
          <LevelCell s={s} />
          {singles.xp && (
            <label className="cs-level">
              <span>EP</span>
              <SheetInput className="cs-field cs-num cs-xp" value={singles.xp.input} label="Erfahrungspunkte" inputMode="numeric" readOnly={readOnly} onCommit={(raw) => s.setValue(singles.xp!.field, raw)} />
            </label>
          )}
          {d && d.open > 0 &&
            (s.onBuild && !readOnly ? (
              <button type="button" className="cs-chip cs-open" onClick={s.onBuild} title="Im Charakterbau fehlen noch Wahlen">
                Charakterbau: {d.open === 1 ? '1 offene Wahl' : `${d.open} offene Wahlen`}
              </button>
            ) : (
              <span className="cs-chip cs-open cs-static">{d.open === 1 ? '1 offene Wahl' : `${d.open} offene Wahlen`}</span>
            ))}
          {s.onBuild && !readOnly && (!d || d.open === 0) && (
            <button type="button" className="cs-chip" onClick={s.onBuild}>
              Charakter bearbeiten
            </button>
          )}
          {s.onLevelUp && s.levelUpTo !== undefined && !readOnly && (
            <button type="button" className="cs-chip cs-levelup" onClick={s.onLevelUp}>
              <ArrowUpCircle size={15} aria-hidden />
              Aufstieg auf Stufe {s.levelUpTo}
            </button>
          )}
        </div>
      </div>
      {!readOnly && (
        <div className="cs-rests">
          <button type="button" className="cs-btn" onClick={() => s.open({ kind: 'rest', rest: 'short' })}>
            <Coffee size={15} aria-hidden />
            Kurze Rast
          </button>
          <button type="button" className="cs-btn" onClick={() => s.open({ kind: 'rest', rest: 'long' })}>
            <Moon size={15} aria-hidden />
            Lange Rast
          </button>
        </div>
      )}
    </header>
  );
}

/** Stufe im Kopf: mit Regeln Anzeige mit allen Klassen, sonst (oder als eigener Wert) das freie Feld. */
function LevelCell({ s }: PartProps) {
  const { m, readOnly } = s;
  const cell = m.singles.level;
  const d = m.derived;
  const classes = d?.play?.classes ?? [];
  const [own, setOwn] = useState(false);
  const classText = classes.map((c) => `${c.title} ${c.level}`).join(' · ');
  // Steht die Klasse schon in der Zeile darüber („Zwerg · Magier 2 / Kämpfer 1“), nicht noch einmal neben der Stufe.
  const classShown = (m.texts.class ?? '').trim() !== '';
  const mismatch = d?.hints.find((h) => h.startsWith('Stufe im Bogen')) ?? null;
  const hasOwn = cell?.rule !== undefined;
  if (classes.length > 0 && !hasOwn && !own) {
    return (
      <span className="cs-level cs-level-rule">
        <span>Stufe</span>
        <strong className="cs-level-n">{cell?.text || d?.play?.level || ''}</strong>
        {!classShown && <span className="cs-level-classes">{classText}</span>}
        {cell && !readOnly && (
          <button type="button" className="cs-level-own" onClick={() => setOwn(true)} title="Stufe von Hand eintragen (der Charakterbau rechnet weiter mit den Klassen)">
            eigener Wert
          </button>
        )}
        {mismatch && <span className="cs-level-hint">{mismatch}</span>}
      </span>
    );
  }
  if (!cell) return classText ? <span className="cs-level cs-level-rule"><span className="cs-level-classes">{classText}</span></span> : null;
  return (
    <span className="cs-level cs-level-rule">
      <label className="cs-level">
        <span>Stufe</span>
        <SheetInput className="cs-field cs-num" value={cell.input} label="Stufe" inputMode="numeric" readOnly={readOnly} onCommit={(raw) => { s.setValue(cell.field, raw); setOwn(false); }} />
      </label>
      <RuleNote cell={cell} toRule={s.toRule} />
      {classText && <span className="cs-level-classes">{classText}</span>}
      {mismatch && <span className="cs-level-hint">{mismatch}</span>}
    </span>
  );
}
