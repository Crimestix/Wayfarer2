/**
 * Baustein „Werte“ im Text: Felder nach einer Feldliste des Spielleiters (oder eigene), Werte direkt eintragen. Rechnen
 * tut domain/stats – hier wird nur gezeigt und weitergegeben. (Im Code heißt die Feldliste „Feldsatz“.)
 */
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronRight, Minus, Plus, Settings, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formulaResults, resultHint, shownValue, type FormulaResult } from '../domain/formula';
import { makeId } from '../domain/pages';
import { characterDerived } from '../domain/campaignRules';
import { charStatsLabel, ownCharBlock } from '../domain/charLink';
import { sheetModel, sheetResults } from '../domain/sheet';
import { bookStatsLabel } from '../domain/rulesRelease';
import {
  addField, bindTo, boundDef, layoutOf, defMissing, editField, fieldSetDoc, fieldSetName, fieldSetUsage, fieldsOf, followersText, lifeField, moveField, newFieldFrom, orphanValues, outOfRange,
  numberDefault, parseBound, parseDefault, removeField,
 removeOrphan, setLifeField, setStatValue, STAT_TYPE_NAMES, toFieldSet, unbind, undoKeepAsSet, valueOf, valueText, type FieldSet, type Pool, type StatField,
  type StatSectionKind, type Stats, type StatType,
} from '../domain/stats';
import { campaignRulesOf } from '../ui/campaignRulesOf';
import { useApp, useWorkspace } from '../ui/context';
import { MeterView } from '../ui/Meter';
import { fieldSetsOf } from './fieldSets';
import { changeInlineBlock } from './inlineWrite';
import { StatsBook } from './StatsBook';

/** Für einen Werte-Block mit Anordnung allein im Text: Abschnitte darunter in einen Wertekasten holen. */
export interface AdoptHost {
  can: (kinds: readonly StatSectionKind[]) => boolean;
  run: (kinds: readonly StatSectionKind[]) => void;
}

/** Nächstes Wertefeld des Blocks (Enter springt weiter wie Tab). */
function focusNext(el: HTMLElement) {
  const all = [...(el.closest('.stats')?.querySelectorAll<HTMLElement>('input[data-stat], textarea[data-stat]') ?? [])];
  all[all.indexOf(el) + 1]?.focus();
}

const refKey = (s: Pick<FieldSet, 'ref'>) => `${s.ref.page}\u0000${s.ref.key}`;

interface StatsBlockProps {
  stats: Stats;
  set?: (s: Stats) => void;
  pageId: string | null;
  blockId: string;
  /** Steht im Rahmen eines Wertekastens (der Rahmen zeichnet Kasten und Abschnitte). */
  framed?: boolean;
  adopt?: AdoptHost;
  /** Ausdrücklich als eigene Fläche geöffnet: Angaben aus dem Buch gleich zeigen. */
  startOpen?: boolean;
}

/**
 * Ein Werte-Block – zugeklappt, wenn er nur wiederholt, was der Regelbaustein derselben Seite trägt (Klasse, Spezies,
 * Hintergrund, Talent) oder der Bogen der Figur daneben: dort wird gerechnet, nicht in ihm. Zuklappen ändert nichts am Inhalt.
 */
export function StatsBlock(props: StatsBlockProps) {
  const ws = useWorkspace();
  const page = props.pageId ? ws.get(props.pageId) : undefined;
  const label = page && !props.framed ? (bookStatsLabel(page, props.stats) ?? charStatsLabel(page, props.blockId)) : null;
  const [open, setOpen] = useState(props.startOpen === true);
  if (label === null) return <StatsView {...props} />;
  return (
    <div className={`stats${open ? ' stats-book-open' : ''}`}>
      <button type="button" className="stats-book" aria-expanded={open} title={open ? 'Zuklappen' : 'Aufklappen'} onClick={() => setOpen(!open)}>
        <ChevronRight size={13} /> {label}
      </button>
      {open && <StatsView {...props} />}
    </div>
  );
}

/**
 * Ein Werte-Block. `set` fehlt in einer Einbettung (nur ansehen). `pageId`/`blockId`: wo der Block steht (für
 * „wird von n benutzt“ und „Als Feldsatz merken“).
 */
function StatsView(props: StatsBlockProps) {
  const { stats, set, pageId, blockId, framed = false, adopt } = props;
  const app = useApp();
  const ws = useWorkspace();
  const sets = fieldSetsOf(ws);
  const latest = useRef({ stats, set });
  latest.current = { stats, set };
  const [config, setConfig] = useState(false);
  const [adding, setAdding] = useState(false);
  const def = boundDef(stats, sets);
  const fields = fieldsOf(stats, def);
  const isSet = stats.define === true;
  const missing = defMissing(stats, sets);
  const life = lifeField(fields);
  // Am Tisch stehen die Lebenspunkte vorn.
  const shown = app.playing && life ? [life, ...fields.filter((f) => f !== life)] : fields;
  const orphans = orphanValues(stats, fields);
  // Gebaute Figur: Rettungswürfe, Fertigkeiten und Initiative wie auf ihrem Bogen – samt Boni aus Gegenständen und Merkmalen.
  const page = pageId ? ws.get(pageId) : undefined;
  const char = page && charStatsLabel(page, blockId) !== null ? ownCharBlock(page)?.char.e : undefined;
  const plain = formulaResults(stats, fields);
  const derived = char ? characterDerived(campaignRulesOf(ws), fields, char) : null;
  const results = char && derived ? sheetResults(plain, sheetModel({ title: '', fields: [...fields], layout: null }, char, derived)) : plain;
  const others = sets.filter((s) => !(pageId && s.ref.page === pageId && s.ref.key === blockId));
  const ownFields = !def && !stats.def;

  const commit = (field: StatField, raw: string | Pool) => set?.(setStatValue(stats, field, raw, def));
  const commitDefault = (field: StatField, raw: string) => set?.(editField(stats, field.id, { dflt: parseDefault(field.type, raw) }));

  /** „Rückgängig“ nimmt nur diese eine Änderung zurück – auf dem jetzigen Stand, später Eingetragenes bleibt. */
  const undo = (fix: (cur: Stats) => Stats) => {
    if (pageId) {
      changeInlineBlock(ws, pageId, blockId, (b) => (b.kind === 'stats' ? { ...b, stats: fix(b.stats) } : null));
      return;
    }
    latest.current.set?.(fix(latest.current.stats));
  };

  /** Eigene Felder als Feldliste auf eine neue Seite im Regelwerk – dieser Block folgt ihr. */
  const keepAsSet = () => {
    if (!set) return;
    const ownFieldsBefore = stats.fields;
    const fieldSet = toFieldSet(stats);
    const key = makeId();
    const page = app.createPage({ parentId: null, section: 'rules', title: stats.title.trim() || 'Werte', open: false });
    ws.update(page.id, (p) => ({ ...p, content: fieldSetDoc(key, fieldSet) }), { immediate: true });
    const ref = { page: page.id, key };
    set(bindTo(stats, { ref, title: fieldSet.title, pageTitle: page.title, inRules: true, fields: fieldSet.fields }));
    app.notify({
      text: `Feldliste „${fieldSet.title.trim() || 'Werte'}“ steht jetzt im Regelwerk.`,
      undo: () => {
        undo((cur) => undoKeepAsSet(cur, ref, ownFieldsBefore));
        app.trashPage(page.id);
      },
    });
  };

  /** Feldliste an oder aus. Aus, während andere ihr folgen: mit Hinweis und „Rückgängig“ (sie behalten ihre Werte). */
  const toggleSet = (on: boolean) => {
    if (!set) return;
    const next: Stats = { ...stats };
    if (on) {
      next.define = true;
      next.def = null;
      set(next);
      return;
    }
    delete next.define;
    const followers = pageId ? fieldSetUsage(ws.all(), { page: pageId, key: blockId }) : 0;
    set(next);
    if (followers > 0) {
      app.notify({
        text: `Keine Feldliste mehr – ${followers === 1 ? 'ein Werte-Block folgte' : `${followers} Werte-Blöcke folgten`} ihr; ihre Werte bleiben.`,
        undo: () => undo((cur) => ({ ...cur, define: true, def: null })),
      });
    }
  };

  const defSelect = set && !isSet && (others.length > 0 || stats.def) && (
    <select
      className="stats-def"
      aria-label="Feldliste"
      value={def ? refKey(def) : stats.def ? 'missing' : ''}
      onChange={(e) => {
        const chosen = others.find((s) => refKey(s) === e.target.value);
        if (chosen) set(bindTo(stats, chosen));
        else if (e.target.value === '') set(unbind(stats, def));
      }}
    >
      {others.map((s) => (
        <option key={refKey(s)} value={refKey(s)}>
          Felder: {fieldSetName(s)}
        </option>
      ))}
      {missing && <option value="missing">Feldliste nicht gefunden</option>}
      <option value="">Eigene Felder</option>
    </select>
  );
  const gear = set && (
    <button type="button" className="stats-gear" aria-expanded={config} title="Felder einstellen" aria-label="Felder einstellen" onClick={() => setConfig(!config)}>
      <Settings size={13} />
    </button>
  );
  const orphanList = orphans.length > 0 && (
    <div className="stats-orphans">
      <small>Nicht mehr in der Feldliste</small>
      {orphans.map((o) => (
        <div key={o.id} className="ww-row">
          <span>
            {o.name || 'Wert'}: {valueText(o.value)}
          </span>
          {set && (
            <button type="button" onClick={() => set(removeOrphan(stats, o.id))}>
              Entfernen
            </button>
          )}
        </div>
      ))}
    </div>
  );
  const configPanel = config && set && (
    <div className="stats-config">
      {(ownFields || isSet) && (
        <>
          {fields.map((f, i) => (
            <FieldEditor
              key={f.id}
              field={f}
              life={f === life}
              hint={resultHint(results[f.id])}
              first={i === 0}
              last={i === fields.length - 1}
              change={(c) => set(editField(stats, f.id, c))}
              setLife={(on) => set(setLifeField(stats, f.id, on))}
              move={(dir) => set(moveField(stats, f.id, dir))}
              remove={() => set(removeField(stats, f.id))}
            />
          ))}
          {!adding && (
            <button type="button" className="ww-ghost" onClick={() => setAdding(true)}>
              <Plus size={14} /> Feld anlegen
            </button>
          )}
          {!def && !stats.def && (
            <label className="stats-switch">
              <input type="checkbox" checked={isSet} onChange={(e) => toggleSet(e.target.checked)} />
              Feldliste – andere Werte-Blöcke können diesen Feldern folgen
            </label>
          )}
          {!isSet && fields.length > 0 && (
            <button type="button" onClick={keepAsSet} title="Legt eine Seite im Regelwerk an; dieser Block folgt ihr dann">
              Als Feldliste im Regelwerk merken
            </button>
          )}
        </>
      )}
      {(def || stats.def) && (
        <div className="ww-row">
          {def && (
            <button type="button" onClick={() => app.openPage(def.ref.page)}>
              <ArrowUpRight size={13} /> Feldliste öffnen
            </button>
          )}
          <small>Die Felder legt die Feldliste fest. „Eigene Felder“ löst die Bindung, die Werte bleiben.</small>
        </div>
      )}
    </div>
  );

  // Wertekasten: Anordnung wie im Buch (aus der Feldliste). Die Feldliste selbst bleibt das Raster ihrer Vorgaben.
  const layout = isSet ? null : layoutOf(stats, def);
  if (layout) {
    const offerAdopt = !framed && set && adopt && adopt.can(layout.sections);
    return (
      <div className={framed ? 'wk-stats' : 'wk-solo'}>
        {offerAdopt && (
          <div className="wk-hint">
            Merkmale, Aktionen … darunter in den Wertekasten holen
            <button type="button" className="ww-ghost" onClick={() => adopt.run(layout.sections)}>
              Holen
            </button>
          </div>
        )}
        {missing && <small className="stats-hint">Feldliste nicht gefunden – die Werte bleiben erhalten.</small>}
        <StatsBook layout={layout} fields={fields} stats={stats} results={results} commit={set ? (f, raw) => commit(f, raw) : undefined} life={life} playing={app.playing === true} tools={gear} rename={set ? (title) => set({ ...stats, title }) : undefined} />

        {(orphanList || configPanel) && (
          <div className="stats wk-config">
            {configPanel && defSelect && <div className="ww-row">{defSelect}</div>}
            {configPanel}
            {adding && <NewField add={(f) => set?.(addField(stats, f, makeId))} done={() => setAdding(false)} />}
            {orphanList}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`stats${isSet ? ' stats-set' : ''}`}>
      <div className="stats-head">
        <input className="stats-title" placeholder="Werte" value={stats.title} readOnly={!set} onChange={(e) => set?.({ ...stats, title: e.target.value })} aria-label="Titel des Werte-Blocks" />
        {defSelect}
        {gear}
      </div>
      {missing && <small className="stats-hint">Feldliste nicht gefunden – die Werte bleiben erhalten.</small>}
      {fields.length === 0 && !adding ? (
        <p className="stats-empty">
          Noch keine Felder.{' '}
          {set && (ownFields || isSet) && (
            <button type="button" className="ww-ghost" onClick={() => setAdding(true)}>
              Feld anlegen
            </button>
          )}
          {!isSet && (
            <span className="stats-tip">Tipp: Ein Werte-Block im Regelwerk kann Feldliste sein – neue Werte-Blöcke folgen dann seinen Feldern.</span>
          )}
        </p>
      ) : (
        <div className="stats-grid">
          {shown.map((f) =>
            isSet ? (
              <DefaultCell key={f.id} field={f} result={results[f.id]} edit={set ? (raw) => commitDefault(f, raw) : undefined} />
            ) : (
              <ValueCell key={f.id} field={f} value={valueOf(stats, f)} result={results[f.id]} life={f === life} commit={set ? (raw) => commit(f, raw) : undefined} />
            ),
          )}
        </div>
      )}
      {adding && set && (
        <NewField
          add={(f) => set(addField(stats, f, makeId))}
          done={() => setAdding(false)}
        />
      )}
      {orphanList}
      {isSet && pageId && <small className="stats-note">Feldliste · {followersText(fieldSetUsage(ws.all(), { page: pageId, key: blockId }))}</small>}
      {configPanel}
    </div>
  );
}

/** Ein Wert: Zahl oder Text zum Eintippen, Vorrat als Balken mit Eingabe „-7“, Rechnung nur zum Ablesen. */
function ValueCell(props: { field: StatField; value: ReturnType<typeof valueOf>; result?: FormulaResult; life: boolean; commit?: (raw: string | Pool) => void }) {
  const { field, value, life, commit } = props;
  const name = <span className={`stats-name${life ? ' stats-life' : ''}`}>{field.name || 'Feld'}</span>;
  if (field.type === 'formula') {
    const shown = shownValue(field, value, props.result);
    return (
      <>
        {name}
        <span className={`stats-value stats-calc${shown.hint ? ' stats-calc-off' : ''}`} title={shown.hint ?? (field.expr ? `= ${field.expr}` : undefined)}>
          {shown.hint ? '–' : shown.text}
        </span>
      </>
    );
  }
  if (field.type === 'pool') {
    const pool = typeof value === 'object' ? value : undefined;
    const key = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (e.currentTarget.value.trim() !== '') commit?.(e.currentTarget.value);
      e.currentTarget.value = '';
      focusNext(e.currentTarget);
    };
    return (
      <>
        {name}
        <span className="stats-pool">
          {pool ? <MeterView style="bar" value={pool.cur} max={pool.max} onSet={() => {}} /> : <span className="stats-unset">noch leer</span>}
          {commit && (
            <>
              {pool && (
                <span className="stats-step">
                  <button type="button" title="Eins weniger" onClick={() => commit({ cur: pool.cur - 1, max: pool.max })}>
                    <Minus size={12} />
                  </button>
                  <button type="button" title="Eins mehr" onClick={() => commit({ cur: pool.cur + 1, max: pool.max })}>
                    <Plus size={12} />
                  </button>
                </span>
              )}
              <input
                data-stat=""
                className="stats-adjust"
                aria-label={field.name || 'Feld'}
                placeholder={pool ? '-7' : '20'}
                title={pool ? '„-7“ zieht ab, „+3“ zählt dazu, „12“ setzt, „12/20“ setzt beides' : 'Höchstwert eintragen (oder „12/20“)'}
                onKeyDown={key}
                onBlur={(e) => {
                  if (e.target.value.trim() !== '') commit(e.target.value);
                  e.target.value = '';
                }}
              />
            </>
          )}
        </span>
      </>
    );
  }
  const text = shownValue(field, value).text;
  const hint = outOfRange(field, value);
  if (field.type === 'text' && commit) {
    return (
      <>
        {name}
        <WrapText text={text} label={field.name || 'Feld'} commit={commit} />
      </>
    );
  }
  return (
    <>
      {name}
      {commit ? (
        <input
          data-stat=""
          key={text}
          className={`stats-value${hint ? ' stats-out' : ''}`}
          defaultValue={text}
          placeholder="–"
          aria-label={field.name || 'Feld'}
          title={hint ?? undefined}
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          onBlur={(e) => {
            if (e.target.value !== text) commit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            focusNext(e.currentTarget);
          }}
        />
      ) : (
        <span className={`stats-value${hint ? ' stats-out' : ''}`} title={hint ?? undefined}>
          {text}
        </span>
      )}
    </>
  );
}

/**
 * Textwert, der umbricht statt abgeschnitten zu werden („Wähle zwei aus: Athletik, …“): wächst mit dem Inhalt,
 * Eingabe bestätigt wie bei den übrigen Feldern (der Wert bleibt eine Zeile).
 */
function WrapText({ text, label, commit }: { text: string; label: string; commit: (raw: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // scrollHeight ohne Rahmen – der Rahmen kommt dazu, sonst bleibt ein Rest verdeckt.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  };
  useLayoutEffect(fit, [text]);
  return (
    <textarea
      ref={ref}
      data-stat=""
      key={text}
      rows={1}
      className="stats-value stats-text"
      defaultValue={text}
      placeholder="–"
      aria-label={label}
      onInput={fit}
      onBlur={(e) => {
        const v = e.target.value.replace(/\s*\n\s*/g, ' ');
        if (v !== text) commit(v);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        focusNext(e.currentTarget);
      }}
    />
  );
}

/** Feld eines Feldsatzes: zeigt die Vorgabe, die neue Seiten ohne eigenen Wert haben – bei einer Rechnung die Rechnung. */
function DefaultCell({ field, result, edit }: { field: StatField; result?: FormulaResult; edit?: (raw: string) => void }) {
  const text = field.dflt === undefined ? '' : String(field.dflt);
  if (field.type === 'formula') {
    // Ergebnis mit den Vorgaben – ein Fehler in der Rechnung fällt so gleich in der Feldliste auf.
    const shown = shownValue(field, undefined, result);
    return (
      <>
        <span className="stats-name">{field.name || 'Feld'}</span>
        <span className={`stats-value stats-calc${shown.hint ? ' stats-calc-off' : ''}`} title={shown.hint ?? (shown.text ? `mit den Vorgaben: ${shown.text}` : undefined)}>
          {field.expr ? `= ${field.expr}` : 'Rechnung fehlt'}
        </span>
      </>
    );
  }
  return (
    <>
      <span className="stats-name">{field.name || 'Feld'}</span>
      {edit ? (
        <input
          data-stat=""
          key={text}
          className="stats-value"
          defaultValue={text}
          aria-label={`Vorgabe für ${field.name || 'Feld'}`}
          placeholder={field.type === 'pool' ? 'Vorgabe (Höchstes)' : 'Vorgabe'}
          onBlur={(e) => {
            if (e.target.value !== text) edit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            focusNext(e.currentTarget);
          }}
        />
      ) : (
        <span className="stats-value">{text}</span>
      )}
    </>
  );
}

const TYPES = Object.keys(STAT_TYPE_NAMES) as StatType[];


/** Neues Feld: Name, Art, wahlweise Min/Max. Enter legt an; die Zeile bleibt offen, der Name hat wieder den Fokus. */
function NewField({ add, done }: { add: (f: Omit<StatField, 'id'>) => void; done: () => void }) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<StatType>('number');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [expr, setExpr] = useState('');
  const submit = () => {
    const f = newFieldFrom(name, type, min, max, expr);
    if (!f) return;
    add(f);
    setName('');
    setType('number');
    setMin('');
    setMax('');
    setExpr('');
    nameRef.current?.focus();
  };
  const key = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape') done();
  };
  return (
    <div className="ww-row stats-new">
      <input ref={nameRef} autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={key} placeholder="Name, z. B. RK" style={{ width: 140 }} aria-label="Name des Feldes" />
      <select value={type} onChange={(e) => setType(e.target.value as StatType)} onKeyDown={key} aria-label="Art des Feldes">
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {STAT_TYPE_NAMES[t]}
          </option>
        ))}
      </select>
      {type === 'formula' && (
        <input value={expr} onChange={(e) => setExpr(e.target.value)} onKeyDown={key} placeholder="z. B. abrunden((Stä - 10) / 2)" aria-label="Rechnung" style={{ width: 200 }} />
      )}
      {(type === 'number' || type === 'pool') && (
        <>
          <input value={min} onChange={(e) => setMin(e.target.value)} onKeyDown={key} placeholder="Min" aria-label="Kleinster Wert" inputMode="decimal" style={{ width: 52 }} />
          <input value={max} onChange={(e) => setMax(e.target.value)} onKeyDown={key} placeholder="Max" aria-label="Größter Wert" inputMode="decimal" style={{ width: 52 }} />
        </>
      )}
      <button type="button" className="ww-ok" disabled={name.trim() === ''} onClick={submit}>
        Anlegen
      </button>
      <button type="button" onClick={done}>
        Fertig
      </button>
    </div>
  );
}

/** Ein Feld bearbeiten; übernommen wird beim Verlassen eines Eingabefeldes. */
function FieldEditor(props: {
  field: StatField;
  life: boolean;
  /** Hinweis zur Rechnung (unbekanntes Feld, Kreis …) – nur zur Info. */
  hint?: string;
  first: boolean;
  last: boolean;
  change: (c: Partial<Omit<StatField, 'id'>>) => void;
  setLife: (on: boolean) => void;
  move: (dir: -1 | 1) => void;
  remove: () => void;
}) {
  const { field: f, change } = props;
  const text = (label: string, value: string, apply: (v: string) => void, width: number) => (
    <input
      key={value}
      aria-label={label}
      placeholder={label}
      defaultValue={value}
      style={{ width }}
      onBlur={(e) => {
        if (e.target.value !== value) apply(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
  return (
    <div className="ww-row stats-field">
      {text('Name', f.name, (v) => change({ name: v.trim() }), 130)}
      <select aria-label="Art" value={f.type} onChange={(e) => change({ type: e.target.value as StatType })}>
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {STAT_TYPE_NAMES[t]}
          </option>
        ))}
      </select>
      {f.type === 'formula' && text('Rechnung', f.expr ?? '', (v) => change({ expr: v.trim() === '' ? undefined : v.trim() }), 200)}
      {(f.type === 'number' || f.type === 'pool') && (
        <>
          {text('Min', f.min === undefined ? '' : String(f.min), (v) => change({ min: parseBound(v) }), 52)}
          {text('Max', f.max === undefined ? '' : String(f.max), (v) => change({ max: parseBound(v) }), 52)}
        </>
      )}
      {f.type === 'number' &&
        // Eine Vorgabe mit „=“ vorn ist eine Rechnung („= [Stä-Mod]“): ohne eigenen Wert zeigt das Feld ihr Ergebnis.
        text('Vorgabe', f.auto ? `= ${f.auto}` : f.dflt === undefined ? '' : String(f.dflt), (v) => change(numberDefault(v)), f.auto ? 150 : 72)}
      {f.type !== 'formula' && f.type !== 'number' && text('Vorgabe', f.dflt === undefined ? '' : String(f.dflt), (v) => change({ dflt: parseDefault(f.type, v) }), 72)}
      {(f.type === 'number' || f.type === 'formula') && (
        <label title="Zeigt „+2“ statt „2“">
          <input type="checkbox" checked={f.sign === true} onChange={(e) => change({ sign: e.target.checked ? true : undefined })} /> mit Vorzeichen
        </label>
      )}
      {(f.type === 'number' || f.type === 'pool') && (
        <label>
          <input type="checkbox" checked={props.life} onChange={(e) => props.setLife(e.target.checked)} /> zählt als Lebenspunkte
        </label>
      )}
      <span className="stats-tools">
        <button type="button" title="Nach oben" disabled={props.first} onClick={() => props.move(-1)}>
          <ArrowUp size={13} />
        </button>
        <button type="button" title="Nach unten" disabled={props.last} onClick={() => props.move(1)}>
          <ArrowDown size={13} />
        </button>
        <button type="button" title="Feld entfernen – eingetragene Werte bleiben erhalten" onClick={props.remove}>
          <X size={13} />
        </button>
      </span>
      {f.type === 'formula' && props.hint && <small className="stats-calc-hint">{props.hint}</small>}
    </div>
  );
}
