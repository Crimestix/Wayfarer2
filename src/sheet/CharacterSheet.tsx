/**
 * Der gemeinsame Charakterbogen – derselbe in der Spieler-App (Handy, Tablet) und in Weltwerk (Desktop). Kontextfrei:
 * nur Props, kein Arbeitsbereich, kein Editor, kein Netz. Er zeigt die Feldliste „Spielerfigur“ und meldet jede
 * Änderung als `CharChanges` (Pfad → Wert, null = löschen); stempeln, speichern und senden macht der Gastgeber.
 *
 * Aufbau nach dem Vorbild von D&D Beyond: Kopf (Bild, Name, Spezies und Klasse, Stufe, EP, Inspiration), Attribute
 * oben, Kennzahlen (ÜB, RK, Initiative, Bewegung), TP-Kasten, darunter die Reiter Fertigkeiten (Rettungswürfe, Sinne,
 * Fertigkeiten), Inventar, Merkmale, Hintergrund und Notizen. Gerechnet wird in domain/sheet.
 */
import './sheet.css';
import { ImagePlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { P, type CharEntries } from '../domain/charDoc';
import type { SheetDerived } from '../domain/character';
import type { CharacterFieldSet } from '../domain/playerProtocol';
import {
  FEATURE_TEXTS,
  IDENTITY,
  inspirationChanges,
  STORY_TEXTS,
  textChanges,
  type TextKey,
  nameChanges,
  notesChanges,
  profChanges,
  profLabel,
  sheetModel,
  valueChanges,
  type AbilityRow,
  type CharChanges,
  type ProfCell,
  type SheetCell,
  type SkillRow,
} from '../domain/sheet';
import type { StatField } from '../domain/stats';
import { HpControl } from './HpControl';
import { Inventory } from './Inventory';
import { SheetInput } from './SheetInput';
import { StatGrid } from './StatGrid';

export interface CharacterSheetProps {
  /** Die Feldliste „Spielerfigur“ (bei hello mitgeschickt bzw. aus der Kampagne); null = fehlt. */
  fieldSet: CharacterFieldSet | null;
  /** Die Einträge der Figur (gemischter Stand samt eigener, noch nicht bestätigter Änderungen). */
  entries: CharEntries;
  /** Jede Änderung als Bündel; leere Bündel kommen nie. */
  onChange: (changes: CharChanges) => void;
  /** Adresse eines Bildes zur Prüfsumme (Spieler-App: beim Dienst; Weltwerk: im Kampagnenordner). */
  imageUrl?: (hash: string) => string | null;
  /** Bild wählen (lädt der Gastgeber hoch und meldet dann `imageChanges`). Ohne: kein Knopf. */
  onPickImage?: () => void;
  readOnly?: boolean;
  /** Kennung für neue Gegenstände (Pfadabschnitt, siehe `isItemId`). */
  newId?: () => string;
  /** Hinweis, wenn die Feldliste fehlt (Weltwerk: wo man sie bekommt; Spieler-App: „Der Spielleiter …“). */
  missingHint?: string;
  /**
   * Was der Charakterbau nach dem Regelwerk ergibt (domain/character: sheetDerived); null/fehlt = Bogen von Hand.
   * Eigene Werte gehen immer vor; weicht einer ab, steht unauffällig „Regel: 14“ daneben (Antippen = wieder nach Regel).
   */
  derived?: SheetDerived | null;
  /** „Charakterbau“ öffnen (Assistent); ohne: kein Knopf, offene Wahlen nur als Hinweis. */
  onBuild?: () => void;
}

type Tab = 'skills' | 'inventory' | 'features' | 'story' | 'notes';
const TABS: { key: Tab; label: string }[] = [
  { key: 'skills', label: 'Fertigkeiten' },
  { key: 'inventory', label: 'Inventar' },
  { key: 'features', label: 'Merkmale' },
  { key: 'story', label: 'Hintergrund' },
  { key: 'notes', label: 'Notizen' },
];

const randomId = (): string => {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
};

export function CharacterSheet({ fieldSet, entries, onChange, imageUrl, onPickImage, readOnly, newId = randomId, missingHint, derived = null, onBuild }: CharacterSheetProps) {
  const m = useMemo(() => sheetModel(fieldSet, entries, derived), [fieldSet, entries, derived]);
  const [tab, setTab] = useState<Tab>('skills');
  const commit = (c: CharChanges) => {
    if (Object.keys(c).length) onChange(c);
  };
  const setValue = (field: StatField, raw: string) => commit(valueChanges(fieldSet, entries, field, raw, derived));
  /** Eigenen Wert entfernen – der Wert folgt wieder dem Regelwerk. */
  const toRule = readOnly ? undefined : (field: StatField) => commit({ [P.value(field.id)]: null });
  const d = m.derived;
  const { singles } = m;
  const name = m.view.name;
  const setText = (key: TextKey, raw: string) => {
    if ((m.texts[key] ?? '') !== raw) commit(textChanges(key, raw));
  };
  const textInput = (key: TextKey, label: string, placeholder: string, multiline = false) => (
    <SheetInput className={`cs-field${multiline ? ' cs-text' : ''}`} value={m.texts[key] ?? ''} label={label} placeholder={placeholder} multiline={multiline} readOnly={readOnly} idleMs={1000} onCommit={(raw) => setText(key, raw)} />
  );
  const picture = m.view.image && imageUrl ? imageUrl(m.view.image) : null;

  return (
    <div className="cs-sheet">
      <div className="cs-body">
        <header className="cs-head">
          <Portrait url={picture} name={name} onPick={readOnly ? undefined : onPickImage} />
          <div className="cs-head-main">
            <SheetInput className="cs-name" value={name} label="Name der Figur" placeholder="Name" readOnly={readOnly} idleMs={800} accept={(raw) => raw.trim() !== ''} onCommit={(raw) => commit(nameChanges(raw.trim()))} />
            <div className="cs-identity">
              {IDENTITY.filter((t) => t.key !== 'background').map((t) => (
                <SheetInput key={t.key} className="cs-field cs-ident" value={m.texts[t.key] ?? ''} label={t.label} placeholder={t.label} readOnly={readOnly} idleMs={1000} onCommit={(raw) => setText(t.key, raw)} />
              ))}
            </div>
            <div className="cs-head-sub">
              {singles.level && (
                <label className="cs-level">
                  <span>Stufe</span>
                  <SheetInput className="cs-field cs-num" value={singles.level.input} label="Stufe" inputMode="numeric" readOnly={readOnly} onCommit={(raw) => setValue(singles.level!.field, raw)} />
                </label>
              )}
              {singles.xp && (
                <label className="cs-level">
                  <span>EP</span>
                  <SheetInput className="cs-field cs-num cs-xp" value={singles.xp.input} label="Erfahrungspunkte" inputMode="numeric" readOnly={readOnly} onCommit={(raw) => setValue(singles.xp!.field, raw)} />
                </label>
              )}
              <button
                type="button"
                className={`cs-chip${m.inspiration ? ' cs-on' : ''}`}
                aria-pressed={m.inspiration}
                disabled={readOnly}
                onClick={() => commit(inspirationChanges(!m.inspiration))}
              >
                Inspiration
              </button>
              {d && d.open > 0 && (
                onBuild && !readOnly ? (
                  <button type="button" className="cs-chip cs-open" onClick={onBuild} title="Im Charakterbau fehlen noch Wahlen">
                    Charakterbau: {d.open === 1 ? '1 offene Wahl' : `${d.open} offene Wahlen`}
                  </button>
                ) : (
                  <span className="cs-chip cs-open cs-static">{d.open === 1 ? '1 offene Wahl' : `${d.open} offene Wahlen`}</span>
                )
              )}
              {onBuild && !readOnly && (!d || d.open === 0) && (
                <button type="button" className="cs-chip" onClick={onBuild}>
                  Charakter bearbeiten
                </button>
              )}
            </div>
          </div>
        </header>

        {m.noFieldSet && <p className="cs-notice">{missingHint ?? 'Die Feldliste „Spielerfigur“ fehlt – die Werte erscheinen, sobald es sie gibt.'}</p>}

        {m.abilities.some((a) => a.score || a.mod) && (
          <section className="cs-abilities" aria-label="Attribute">
            {m.abilities.map((a) => (
              <AbilityTile key={a.key} row={a} readOnly={readOnly} onCommit={setValue} toRule={toRule} />
            ))}
          </section>
        )}

        <section className="cs-stats" aria-label="Kennzahlen">
          <StatTile label={"Übungs\u00adbonus"} cell={singles.pb} readOnly={readOnly} onCommit={setValue} toRule={toRule} />
          <StatTile label={"Rüstungs\u00adklasse"} cell={singles.ac} readOnly={readOnly} onCommit={setValue} toRule={toRule} />
          <StatTile label="Initiative" cell={singles.initiative} readOnly={readOnly} onCommit={setValue} toRule={toRule} />
          <StatTile label="Bewegung" cell={singles.speed} readOnly={readOnly} onCommit={setValue} toRule={toRule} />
        </section>

        {m.hp && <HpControl hp={m.hp} deathOk={m.deathOk} deathFail={m.deathFail} readOnly={readOnly} onChange={commit} />}
        {m.hp?.rule !== undefined && <p className="cs-rule-line">Regel: höchstens {m.hp.rule} TP</p>}


        <div className="cs-panes">
          <nav className="cs-tabs" role="tablist" aria-label="Bereiche des Bogens">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`cs-tab cs-tab-${t.key}${tab === t.key || (tab === 'skills' && t.key === 'inventory') ? ' cs-wide-on' : ''}${tab === t.key ? ' cs-on' : ''}`} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </nav>
          <section className={`cs-pane cs-pane-skills${tab === 'skills' ? ' cs-active' : ''}`} aria-label="Rettungswürfe und Fertigkeiten">
            {m.saves.length > 0 && (
              <>
                <h3 className="cs-h">Rettungswürfe</h3>
                <ul className="cs-list">
                  {m.saves.map((a) => (
                    <ProfRow key={a.key} name={a.label} cell={a.save} prof={a.saveProf} readOnly={readOnly} onToggle={commit} />
                  ))}
                </ul>
              </>
            )}
            {(m.senses.length > 0 || (d?.senses.length ?? 0) > 0) && (
              <>
                <h3 className="cs-h">Sinne</h3>
                <ul className="cs-list">
                  {m.senses.map((x) => (
                    <li key={x.key} className="cs-row">
                      <span className="cs-row-value cs-sense">{x.text}</span>
                      <span className="cs-row-name">{x.label}</span>
                    </li>
                  ))}
                  {d?.senses.map((x) => (
                    <li key={x} className="cs-row">
                      <span className="cs-row-name">{x}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {d && d.defenses.length > 0 && (
              <>
                <h3 className="cs-h">Verteidigung</h3>
                <ul className="cs-list">
                  {d.defenses.map((x) => (
                    <li key={x} className="cs-row">
                      <span className="cs-row-name">{x}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {m.skills.length > 0 && (
              <>
                <h3 className="cs-h">Fertigkeiten</h3>
                <ul className="cs-list">
                  {m.skills.map((s) => (
                    <SkillItem key={s.key} row={s} readOnly={readOnly} onToggle={commit} />
                  ))}
                </ul>
              </>
            )}
            {m.saves.length === 0 && m.skills.length === 0 && <p className="cs-muted cs-empty">Keine Rettungswürfe oder Fertigkeiten in der Feldliste.</p>}
          </section>

          <section className={`cs-pane cs-pane-inventory${tab === 'inventory' ? ' cs-active' : ''}${tab === 'skills' ? ' cs-wide-default' : ''}`} aria-label="Inventar">
            <h3 className="cs-h">Inventar</h3>
            <Inventory items={m.inventory} coins={m.coins} entries={entries} readOnly={readOnly} newId={newId} onChange={commit} />
          </section>

          <section className={`cs-pane cs-pane-features${tab === 'features' ? ' cs-active' : ''}`} aria-label="Merkmale">
            {d && d.features.length > 0 && (
              <>
                <h3 className="cs-h">Aus dem Charakterbau</h3>
                <ul className="cs-list cs-features">
                  {d.features.map((f) => (
                    <li key={`${f.page}:${f.title}:${f.level}`} className="cs-row">
                      <span className="cs-row-name">{f.title}</span>
                      <span className="cs-row-ability">
                        {f.source} · Stufe {f.level}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {d && d.spells.length > 0 && (
              <>
                <h3 className="cs-h">Zauber</h3>
                <ul className="cs-list cs-spells">
                  {d.spells.map((x) => (
                    <li key={x.page} className="cs-row">
                      <span className="cs-row-name">{x.title}</span>
                      <span className="cs-row-ability">{x.mode === 'known' ? 'bekannt' : 'vorbereitet'}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {FEATURE_TEXTS.map((t) => (
              <div key={t.key}>
                <h3 className="cs-h">{t.label}</h3>
                {textInput(t.key, t.label, t.placeholder, true)}
              </div>
            ))}
            <h3 className="cs-h">Übungen und Sprachen</h3>
            <StatGrid
              cells={[singles.proficiencies, singles.languages, singles.size, singles.hitDice, ...m.rest]}
              readOnly={readOnly}
              onCommit={setValue}
              toRule={toRule}
              wide={(c) => c.field.type === 'text' && (c === singles.languages || c === singles.proficiencies || c.text.length > 24)}
            />
          </section>

          <section className={`cs-pane cs-pane-story${tab === 'story' ? ' cs-active' : ''}`} aria-label="Hintergrund">
            <h3 className="cs-h">Hintergrund</h3>
            {textInput('background', 'Hintergrund', 'z. B. Akolyth')}
            {STORY_TEXTS.map((t) => (
              <div key={t.key}>
                <h3 className="cs-h">{t.label}</h3>
                {textInput(t.key, t.label, t.placeholder, t.key !== 'alignment')}
              </div>
            ))}
          </section>

          <section className={`cs-pane cs-pane-notes${tab === 'notes' ? ' cs-active' : ''}`} aria-label="Notizen">
            <h3 className="cs-h">Notizen</h3>
            <SheetInput className="cs-field cs-notes" value={m.view.notes} label="Notizen" placeholder="Eigene Notizen" multiline readOnly={readOnly} idleMs={1000} onCommit={(raw) => commit(notesChanges(raw))} />
          </section>
        </div>

        {(m.hints.length > 0 || (d?.hints.length ?? 0) > 0) && (
          <ul className="cs-hints" aria-label="Hinweise">
            {[...new Set([...m.hints, ...(d?.hints ?? [])])].map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Portrait({ url, name, onPick }: { url: string | null; name: string; onPick?: () => void }) {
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

function AbilityTile({ row, readOnly, onCommit, toRule }: { row: AbilityRow; readOnly?: boolean; onCommit: (f: StatField, raw: string) => void; toRule?: (f: StatField) => void }) {
  const score = row.score;
  return (
    <div className="cs-ability" title={row.score?.hint ?? row.mod?.hint}>
      <span className="cs-ability-label">
        <span className="cs-long">{row.label}</span>
        <span className="cs-short" aria-hidden>
          {row.short}
        </span>
      </span>
      <span className="cs-ability-mod">{row.mod?.text || '–'}</span>
      {score &&
        (score.editable ? (
          <SheetInput className="cs-ability-score" value={score.input} label={row.label} inputMode="numeric" readOnly={readOnly} onCommit={(raw) => onCommit(score.field, raw)} />
        ) : (
          <span className="cs-ability-score">{score.text || '–'}</span>
        ))}
      <RuleNote cell={score} toRule={toRule} />
    </div>
  );
}

function StatTile({ label, cell, readOnly, onCommit, toRule }: { label: string; cell: SheetCell | null; readOnly?: boolean; onCommit: (f: StatField, raw: string) => void; toRule?: (f: StatField) => void }) {
  if (!cell) return null;
  return (
    <div className="cs-stat" title={cell.hint}>
      {cell.editable ? (
        <SheetInput className="cs-stat-value" value={cell.input} label={label} readOnly={readOnly} placeholder="–" onCommit={(raw) => onCommit(cell.field, raw)} />
      ) : (
        <span className="cs-stat-value">{cell.text || '–'}</span>
      )}
      <span className="cs-stat-label">{label}</span>
      <RuleNote cell={cell} toRule={toRule} />
    </div>
  );
}

function ProfDot({ prof, readOnly, onToggle, name }: { prof: ProfCell | null; readOnly?: boolean; onToggle: (c: CharChanges) => void; name: string }) {
  if (!prof) return <span className="cs-dot cs-dot-none" aria-hidden />;
  const cls = prof.level >= 2 ? ' cs-expert' : prof.level === 1 ? ' cs-on' : '';
  return (
    <button
      type="button"
      className={`cs-dot${cls}`}
      aria-label={`${name}: ${profLabel(prof.level)} – umschalten`}
      title={prof.rule !== undefined ? `${profLabel(prof.level)} (Regel: ${profLabel(prof.rule)})` : profLabel(prof.level)}
      disabled={readOnly}
      onClick={() => onToggle(profChanges(prof))}
    />
  );
}

function ProfRow({ name, cell, prof, readOnly, onToggle }: { name: string; cell: SheetCell | null; prof: ProfCell | null; readOnly?: boolean; onToggle: (c: CharChanges) => void }) {
  return (
    <li className="cs-row" title={cell?.hint}>
      <ProfDot prof={prof} readOnly={readOnly} onToggle={onToggle} name={name} />
      <span className="cs-row-name">{name}</span>
      <span className="cs-row-value">{cell?.text || '–'}</span>
    </li>
  );
}

function SkillItem({ row, readOnly, onToggle }: { row: SkillRow; readOnly?: boolean; onToggle: (c: CharChanges) => void }) {
  return (
    <li className="cs-row" title={row.value?.hint}>
      <ProfDot prof={row.prof} readOnly={readOnly} onToggle={onToggle} name={row.name} />
      <span className="cs-row-name">{row.name}</span>
      <span className="cs-row-ability">{row.ability}</span>
      <span className="cs-row-value">{row.value?.text || '–'}</span>
    </li>
  );
}
