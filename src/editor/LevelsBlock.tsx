/**
 * Baustein „Stufen“ im Text: eine Tabelle nach Stufe mit frei einstellbaren Spalten (Zahl, Text, Verweise auf
 * Seiten). Rechnen und Reparieren tut domain/levels – hier wird nur gezeigt und weitergegeben.
 */
import { ArrowDown, ArrowUp, Plus, Settings, X } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import {
  addCellLink, addColumn, cellLinks, cellOf, cellText, dropOrphanColumn, editColumn, hiddenRows, LEVEL_COLUMN_TYPE_NAMES, moveColumn, offerNewLink, orphanColumns, removeCellLink, removeColumn,
  restoreColumn, setCellText, setLevelRange, shownLevels, type LevelColumn, type LevelColumnType, type LevelLink, type Levels,
} from '../domain/levels';
import { linkLabel } from '../domain/links';
import { displayTitle, makeId } from '../domain/pages';

import { searchPages } from '../domain/search';
import { storyIcon } from '../domain/story';
import { useApp, useWorkspace } from '../ui/context';
import { HoverPreview } from '../ui/HoverPreview';
import { PageIcon } from '../ui/icons';

const TYPES = Object.keys(LEVEL_COLUMN_TYPE_NAMES) as LevelColumnType[];

/** Ein Stufen-Block. `set` fehlt in einer Einbettung (nur ansehen). */
export function LevelsBlock({ levels, set, pageId = null }: { levels: Levels; set?: (l: Levels) => void; pageId?: string | null }) {
  const [config, setConfig] = useState(false);
  const rows = shownLevels(levels);
  const cols = levels.columns;
  return (
    <div className="stats levels">
      <div className="stats-head">
        <input
          className="stats-title"
          placeholder="Stufen"
          value={levels.title}
          readOnly={!set}
          onChange={(e) => set?.({ ...levels, title: e.target.value })}
          aria-label="Titel des Stufen-Blocks"
        />
        {set && (
          <button type="button" className="stats-gear" aria-expanded={config} title="Spalten und Stufen einstellen" aria-label="Spalten und Stufen einstellen" onClick={() => setConfig(!config)}>
            <Settings size={13} />
          </button>
        )}
      </div>
      {cols.length === 0 ? (
        <p className="stats-empty">
          Noch keine Spalten.{' '}
          {set && (
            <button type="button" className="ww-ghost" onClick={() => setConfig(true)}>
              Spalte anlegen
            </button>
          )}
        </p>
      ) : (
        <div className="levels-scroll">
          <table className="levels-table">
            <thead>
              <tr>
                <th className="levels-level">Stufe</th>
                {cols.map((c) => (
                  <th key={c.id}>{c.name || 'Spalte'}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((level) => (
                <tr key={level}>
                  <td className="levels-level">{level}</td>
                  {cols.map((c) => (
                    <td key={c.id} className={c.type === 'refs' ? 'levels-refs' : undefined}>
                      <Cell levels={levels} level={level} column={c} set={set} pageId={pageId} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {config && set && <LevelsConfig levels={levels} set={set} />}
    </div>
  );
}

/** Eine Zelle: Zahl oder Text zum Eintippen, Verweise als Links mit „+“. */
function Cell({ levels, level, column, set, pageId }: { levels: Levels; level: number; column: LevelColumn; set?: (l: Levels) => void; pageId: string | null }) {
  const cell = cellOf(levels, level, column.id);
  if (column.type === 'refs') {
    const links = cellLinks(cell);
    return (
      <span className="levels-links">
        {links.map((l, i) => (
          <span key={l.id} className="levels-link">
            <LinkChip link={l} />
            {l.note && <span className="levels-note">({l.note})</span>}
            {i < links.length - 1 && ', '}
            {set && (
              <button type="button" className="levels-unlink" title="Verweis entfernen" aria-label="Verweis entfernen" onClick={() => set(removeCellLink(levels, level, column.id, l.id))}>
                <X size={11} />
              </button>
            )}
          </span>
        ))}
        {/* Text in einer Verweis-Spalte (z. B. nach dem Wechsel der Art) bleibt sichtbar. */}
        {typeof cell === 'string' || typeof cell === 'number' ? <span>{cellText(cell, column)}</span> : null}
        {set && <AddLink add={(link) => set(addCellLink(levels, level, column.id, link))} parentId={pageId} />}
      </span>
    );
  }
  const text = cellText(cell, column);
  if (!set) return <span>{text}</span>;
  return (
    <input
      key={text}
      className="levels-value"
      defaultValue={text}
      // Breite nach dem Inhalt, damit die Spalte in der Tabelle nicht zu schmal wird.
      size={Math.max(2, text.length)}
      placeholder="–"
      aria-label={`${column.name || 'Spalte'}, Stufe ${level}`}
      inputMode={column.type === 'number' ? 'decimal' : undefined}
      // Verweise in einer Zahlen- oder Textspalte (nach dem Wechsel der Art) werden nicht überschrieben.
      readOnly={Array.isArray(cell)}
      onBlur={(e) => {
        if (e.target.value !== text) set(setCellText(levels, level, column, e.target.value));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

/** Verweis auf eine Seite: aktueller Titel, Klick öffnet, Darüberfahren zeigt eine Vorschau. */
export function LinkChip({ link }: { link: LevelLink }) {
  const app = useApp();
  const ws = useWorkspace();
  const page = ws.get(link.id);
  const missing = !page || page.deletedAt !== null;
  const label = page && !missing ? linkLabel(displayTitle(page), link.label) : link.label || 'Seite fehlt';
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hover, setHover] = useState<DOMRect | null>(null);
  const enter = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(ref.current?.getBoundingClientRect() ?? null), 350);
  };
  const leave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(null), 120);
  };
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={`page-link${missing ? ' missing' : ''}`}
        title={missing ? (page ? 'Seite liegt im Papierkorb' : 'Seite gibt es nicht mehr') : undefined}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onClick={(e) => {
          if (page && !missing) app.openPage(page.id, app.playing && (e.ctrlKey || e.metaKey) ? { beside: true } : undefined);
        }}
      >
        {page && <PageIcon name={storyIcon(page)} size={13} className="page-link-icon" />}
        {label}
      </button>
      {hover && page && !missing && <HoverPreview page={page} anchor={hover} onEnter={enter} onLeave={leave} />}
    </>
  );
}

/**
 * „+“: eine Seite suchen und als Verweis anhängen – oder, ohne passenden Treffer, gleich als Unterseite der Seite mit dem
 * Block anlegen (Geschichte zuerst; gefragt wird wie überall „Leere Seite“ oder Vorlage).
 */
function AddLink({ add, parentId }: { add: (link: LevelLink) => void; parentId: string | null }) {
  const app = useApp();
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const pickRef = useRef<HTMLSpanElement>(null);
  const hits = open && query.trim() !== '' ? searchPages(ws.all(), query, 8) : [];
  const offerNew = parentId !== null && offerNewLink(hits.map((h) => h.page), query);
  const create = () => {
    const title = query.trim();
    const r = pickRef.current?.getBoundingClientRect();
    app.requestNewPage({
      parentId, section: 'world', title, at: { x: r?.left ?? 0, y: r?.bottom ?? 0 }, open: false,
      onCreated: (page) => add({ id: page.id, label: displayTitle(page) }),
    });
  };
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  if (!open)
    return (
      <button type="button" className="levels-add" title="Verweis auf eine Seite hinzufügen" aria-label="Verweis hinzufügen" onClick={() => setOpen(true)}>
        <Plus size={12} />
      </button>
    );
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && hits[0]) {
      e.preventDefault();
      add({ id: hits[0].page.id, label: displayTitle(hits[0].page) });
      close();
    } else if (e.key === 'Enter' && offerNew) {
      e.preventDefault();
      create();
      close();
    }
  };
  return (
    <span className="levels-pick" ref={pickRef}>
      <input autoFocus className="input" value={query} placeholder="Seite suchen …" onChange={(e) => setQuery(e.target.value)} onKeyDown={key} onBlur={() => setTimeout(close, 150)} aria-label="Seite suchen" />
      {(hits.length > 0 || offerNew) && (
        <span className="levels-hits">
          {hits.map((h) => (
            <button
              type="button"
              key={h.page.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                add({ id: h.page.id, label: displayTitle(h.page) });
                close();
              }}
            >
              {displayTitle(h.page)}
            </button>
          ))}
          {offerNew && (
            <button
              type="button"
              className="levels-new"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                create();
                close();
              }}
            >
              <Plus size={12} /> „{query.trim()}“ als Unterseite anlegen
            </button>
          )}
        </span>
      )}
    </span>
  );
}

/** Stufen von–bis, Spalten anlegen und bearbeiten, Zellen ohne Spalte. */
function LevelsConfig({ levels, set }: { levels: Levels; set: (l: Levels) => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<LevelColumnType>('number');
  const nameRef = useRef<HTMLInputElement>(null);
  const hidden = hiddenRows(levels);
  const orphans = orphanColumns(levels);
  const create = () => {
    if (name.trim() === '') return;
    set(addColumn(levels, { name: name.trim(), type }, makeId));
    setName('');
    nameRef.current?.focus();
  };
  const bound = (label: string, value: number, apply: (n: number) => void) => (
    <label>
      {label}{' '}
      <input
        key={value}
        defaultValue={String(value)}
        inputMode="numeric"
        style={{ width: 48 }}
        aria-label={`${label} Stufe`}
        onBlur={(e) => {
          const n = Number(e.target.value.trim());
          if (e.target.value.trim() !== '' && Number.isFinite(n) && n !== value) apply(n);
          else e.target.value = String(value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
  return (
    <div className="stats-config">
      <div className="ww-row">
        {bound('Von', levels.first, (n) => set(setLevelRange(levels, n, levels.last)))}
        {bound('bis', levels.last, (n) => set(setLevelRange(levels, levels.first, n)))}
        {hidden.length > 0 && <small className="stats-hint">Auch gespeichert, gerade nicht gezeigt: Stufe {hidden.join(', ')}</small>}
      </div>
      {levels.columns.map((c, i) => (
        <ColumnEditor
          key={c.id}
          column={c}
          first={i === 0}
          last={i === levels.columns.length - 1}
          change={(ch) => set(editColumn(levels, c.id, ch))}
          move={(dir) => set(moveColumn(levels, c.id, dir))}
          remove={() => set(removeColumn(levels, c.id))}
        />
      ))}
      <div className="ww-row stats-new">
        <input
          ref={nameRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              create();
            }
          }}
          placeholder="Neue Spalte, z. B. Übungsbonus"
          style={{ width: 200 }}
          aria-label="Name der neuen Spalte"
        />
        <select value={type} onChange={(e) => setType(e.target.value as LevelColumnType)} aria-label="Art der neuen Spalte">
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {LEVEL_COLUMN_TYPE_NAMES[t]}
            </option>
          ))}
        </select>
        <button type="button" className="ww-ok" disabled={name.trim() === ''} onClick={create}>
          <Plus size={14} /> Spalte anlegen
        </button>
      </div>
      {orphans.length > 0 && (
        <div className="stats-orphans">
          <small>Nicht mehr in den Spalten</small>
          {orphans.map((o) => (
            <div key={o.id} className="ww-row">
              <span>
                {o.name || 'Spalte'} · {o.count === 1 ? '1 Stufe' : `${o.count} Stufen`}
              </span>
              <button type="button" onClick={() => set(restoreColumn(levels, o.id))}>
                Zurückholen
              </button>
              <button type="button" onClick={() => set(dropOrphanColumn(levels, o.id))}>
                Entfernen
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Eine Spalte bearbeiten; der Name wird beim Verlassen übernommen. */
function ColumnEditor(props: { column: LevelColumn; first: boolean; last: boolean; change: (c: Partial<Omit<LevelColumn, 'id'>>) => void; move: (dir: -1 | 1) => void; remove: () => void }) {
  const { column: c, change } = props;
  return (
    <div className="ww-row stats-field">
      <input
        key={c.name}
        aria-label="Name der Spalte"
        placeholder="Name"
        defaultValue={c.name}
        style={{ width: 160 }}
        onBlur={(e) => {
          if (e.target.value.trim() !== c.name) change({ name: e.target.value.trim() });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <select aria-label="Art der Spalte" value={c.type} onChange={(e) => change({ type: e.target.value as LevelColumnType })}>
        {TYPES.map((t) => (
          <option key={t} value={t}>
            {LEVEL_COLUMN_TYPE_NAMES[t]}
          </option>
        ))}
      </select>
      {c.type === 'number' && (
        <label title="Zeigt „+2“ statt „2“">
          <input type="checkbox" checked={c.sign === true} onChange={(e) => change({ sign: e.target.checked ? true : undefined })} /> mit Vorzeichen
        </label>
      )}
      <span className="stats-tools">
        <button type="button" title="Nach links" disabled={props.first} onClick={() => props.move(-1)}>
          <ArrowUp size={13} />
        </button>
        <button type="button" title="Nach rechts" disabled={props.last} onClick={() => props.move(1)}>
          <ArrowDown size={13} />
        </button>
        <button type="button" title="Spalte entfernen – eingetragene Zellen bleiben erhalten" onClick={props.remove}>
          <X size={13} />
        </button>
      </span>
    </div>
  );
}
