/**
 * Kopf eines Wertekastens wie im Buch: Unterzeile, Zeilen „RK 17  Initiative +7 (17)“, Raster der Attribute,
 * weitere Zeilen. Werte werden an Ort und Stelle eingetragen (Klick oder Tab, Enter/Tab weiter, Esc verwirft). Was
 * gezeigt wird, rechnet domain/statblock aus – hier wird nur gezeigt und weitergegeben.
 */
import { Plus } from 'lucide-react';
import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { FormulaResult } from '../domain/formula';
import { bookBlank, bookEditText, bookInput, bookOrder, bookView, lifeAdjust, type BookLine, type BookPart, type BookSeg } from '../domain/statblock';
import { valueOf, type Pool, type StatField, type StatLayout, type Stats } from '../domain/stats';
import type { Point } from '../ui/context';
import { Menu, type MenuEntry } from '../ui/Menu';

interface Props {
  layout: StatLayout;
  fields: StatField[];
  stats: Stats;
  results: Record<string, FormulaResult>;
  /** Fehlt beim bloßen Ansehen. */
  commit?: (field: StatField, raw: string | Pool) => void;
  /** Das Feld der Lebenspunkte – am Tisch mit Eingabe „−7“ dahinter. */
  life?: StatField;
  playing: boolean;
  /** Knöpfe oben rechts (Zahnrad …). */
  tools?: ReactNode;
  /** Name des Kastens ändern (fehlt beim bloßen Ansehen). */
  rename?: (title: string) => void;
}

/** Kennung der Bearbeitung des Namens (kein Feld kann so heißen). */
const NAME = '\u0000name';

export function StatsBook({ layout, fields, stats, results, commit, life, playing, tools, rename }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [showAll, setShowAll] = useState(() => bookBlank(layout, fields, stats));
  const [menu, setMenu] = useState<Point | null>(null);
  const spans = useRef(new Map<string, HTMLElement>());
  /** Nach Esc bekommt der Wert den Fokus zurück, ohne sich gleich wieder zu öffnen. */
  const quiet = useRef(false);

  const view = bookView(layout, fields, stats, results, opened, showAll);
  const order = bookOrder(view);

  const finishName = (raw: string | null) => {
    if (raw !== null && raw !== stats.title) rename?.(raw.trim());
    setEditing(null);
  };

  const finish = (field: StatField, raw: string | null, move: -1 | 0 | 1) => {
    const value = valueOf(stats, field);
    if (raw !== null && raw !== bookEditText(field, value)) commit?.(field, bookInput(field, value, raw));
    if (move === 0) {
      setEditing(null);
      if (raw === null) {
        quiet.current = true;
        requestAnimationFrame(() => spans.current.get(field.id)?.focus());
      }
      return;
    }
    const next = order[order.indexOf(field.id) + move];
    setEditing(next ?? null);
  };

  /** Am Tisch: Eingabe „−7“/„+3“ für die Lebenspunkte – am Ende ihrer Zeile, hinter den Trefferwürfeln. */
  const adjust = (f: StatField) =>
    playing &&
    commit && (
      <input
        className="wk-adjust"
        aria-label={`${f.name || 'Lebenspunkte'} ändern`}
        placeholder="±"
        title="Schaden oder Heilung: „−7“ zieht ab, „+3“ zählt dazu, „12“ setzt"
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          const raw = lifeAdjust(f, valueOf(stats, f), e.currentTarget.value);
          if (raw !== null) commit(f, raw);
          e.currentTarget.value = '';
        }}
      />
    );

  /**
   * Ein Wert zum Anklicken: ein Stück Text (kein Knopf), damit er wie im Buch hinter seiner Beschriftung weiterläuft und
   * umbricht. Klick, Enter/Leertaste oder Tab öffnen die Eingabe.
   */
  const clickable = (id: string, className: string, label: string, title: string | undefined, text: string) => (
    <span
      role="button"
      tabIndex={0}
      ref={(el) => {
        if (el) spans.current.set(id, el);
        else spans.current.delete(id);
      }}
      className={className}
      aria-label={label}
      title={title}
      onClick={() => setEditing(id)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        setEditing(id);
      }}
      onFocus={() => {
        if (quiet.current) quiet.current = false;
        else setEditing(id);
      }}
    >
      {text}
    </span>
  );

  const value = (seg: Extract<BookSeg, { t: 'field' }>) => {
    const f = seg.field;
    const shown = seg.empty ? '–' : seg.text;
    const v = valueOf(stats, f);
    const low = f === life && typeof v === 'object' && v.cur <= 0;
    if (seg.calc)
      return (
        <span className={`wk-val is-calc${seg.empty ? ' is-empty' : ''}`} title={seg.hint ?? (f.expr ? `${f.name} = ${f.expr}` : undefined)}>
          {shown}
        </span>
      );
    // Gerechnet aus der Vorgabe (`auto`): eintippen überschreibt, leeren rechnet wieder.
    const derived = v === undefined && !seg.empty;
    if (editing === f.id && commit) return <ValueEdit key={f.id} field={f} initial={bookEditText(f, v)} placeholder={derived ? seg.text : '–'} done={(raw, move) => finish(f, raw, move)} />;
    const cls = `wk-val${seg.empty ? ' is-empty' : ''}${low ? ' wk-low' : ''}`;
    const title = derived && f.auto ? `${f.name}: gerechnet (${f.auto}) – eintippen überschreibt` : f.name || undefined;
    return commit ? clickable(f.id, cls, `${f.name || 'Feld'}: ${shown}`, title, shown) : <span className={cls}>{shown}</span>;
  };

  const segs = (list: readonly BookSeg[]) =>
    list.map((s, i) => <Fragment key={i}>{s.t === 'text' ? <span className="wk-lit">{s.text}</span> : value(s)}</Fragment>);

  /** Zeilen mit `join` hängen sich an die vorige an. */
  const rows = (lines: readonly BookLine[]) => {
    const out: BookLine[][] = [];
    for (const l of lines) {
      const last = out[out.length - 1];
      if (l.join && last) last.push(l);
      else out.push([l]);
    }
    return out;
  };

  const part = (p: BookPart) => {
    if (p.kind === 'subtitle') return <div className="wk-sub">{segs(p.segs)}</div>;
    if (p.kind === 'lines')
      return (
        <div className={`wk-lines${p.rest ? ' wk-rest' : ''}`}>
          {rows(p.lines).map((row, i) => (
            <div className="wk-line" key={i}>
              {row.map((l, j) => (
                <span className="wk-item" key={j}>
                  {l.label && <span className="wk-label">{l.label} </span>}
                  {segs(l.segs)}
                  {life && l.segs.some((s) => s.t === 'field' && s.field === life) && adjust(life)}
                </span>
              ))}
            </div>
          ))}
        </div>
      );
    return (
      <div className="wk-grid">
        {p.halves.map((half, i) => (
          <table className="wk-half" key={i}>
            <thead>
              <tr>
                <th aria-label="Wert" />
                <th />
                {p.heads.map((h, j) => (
                  <th key={j}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {half.map((r, j) => (
                <tr key={j}>
                  <td className="wk-glabel">{r.label}</td>
                  <td className="wk-score">{segs(r.cells.slice(0, 1))}</td>
                  {r.cells.slice(1).map((c, k) => (
                    <td key={k} className={k === 0 ? 'wk-mod' : 'wk-save'}>
                      {segs([c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    );
  };

  const nameShown = editing === NAME || stats.title.trim() !== '';
  const moreEntries: MenuEntry[] = [
    ...(rename && !nameShown ? [{ label: 'Name des Wertekastens', note: 'z. B. für mehrere Wesen auf einer Seite', onSelect: () => setEditing(NAME) } as MenuEntry, 'separator' as const] : []),
    ...view.hidden.map(
      (f): MenuEntry => ({
        label: f.name.trim() || 'Feld',
        onSelect: () => {
          setOpened(new Set([...opened, f.id]));
          setEditing(f.id);
        },
      }),
    ),
    ...(view.hidden.length ? (['separator'] as MenuEntry[]) : []),
    showAll
      ? { label: 'Leere Werte ausblenden', onSelect: () => setShowAll(false) }
      : { label: 'Alle leeren Werte zeigen', onSelect: () => setShowAll(true) },
  ];

  const more = commit && (
    <button
      type="button"
      className="wk-more"
      title="Leere Werte zeigen oder einen Wert hinzufügen"
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setMenu({ x: r.right, y: r.bottom + 4 });
      }}
    >
      <Plus size={12} /> Wert
    </button>
  );

  return (
    <div className="wk-head">
      {nameShown && (
        <div className="wk-name">
          {editing === NAME && rename ? (
            <ValueEdit key="name" field={{ id: NAME, name: 'Name', type: 'text' }} initial={stats.title} placeholder="Name" done={(raw) => finishName(raw)} />
          ) : rename ? (
            clickable(NAME, 'wk-val', `Name: ${stats.title}`, 'Name des Wertekastens', stats.title)
          ) : (
            stats.title
          )}
        </div>
      )}
      {(tools || more) && (
        <span className="wk-tools">
          {more}
          {tools}
        </span>
      )}
      {view.parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && view.parts[i - 1]?.kind !== 'subtitle' && <div className="wk-rule" />}
          {part(p)}
        </Fragment>
      ))}
      {menu && <Menu at={menu} entries={moreEntries} align="right" onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Eingabe an der Stelle des Wertes: Enter/Tab übernimmt und geht weiter, Umschalt+Tab zurück, Esc verwirft. */
function ValueEdit({ field, initial, placeholder = '–', done }: { field: StatField; initial: string; placeholder?: string; done: (raw: string | null, move: -1 | 0 | 1) => void }) {
  const [text, setText] = useState(initial);
  const finished = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const end = (raw: string | null, move: -1 | 0 | 1) => {
    if (finished.current) return;
    finished.current = true;
    done(raw, move);
  };
  const key = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      end(e.currentTarget.value.replace(/\s*\n\s*/g, ' '), e.key === 'Tab' && e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      end(null, 0);
    }
  };
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [text]);
  const width = `${Math.max(3, text.length + 1)}ch`;
  const common = {
    className: 'wk-edit',
    autoFocus: true,
    value: text,
    'aria-label': field.name || 'Feld',
    placeholder,

    onKeyDown: key,
    onBlur: () => end(text, 0),
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.currentTarget.select(),
  };
  if (field.type === 'text')
    return <textarea ref={area} rows={1} {...common} style={{ width: `min(100%, ${width})` }} onChange={(e) => setText(e.target.value)} />;
  return <input {...common} inputMode={field.type === 'number' ? 'decimal' : undefined} style={{ width }} onChange={(e) => setText(e.target.value)} />;
}
