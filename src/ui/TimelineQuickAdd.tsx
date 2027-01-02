/**
 * Schnellzeile der Zeitleiste (docs/zeitleiste.md § 6): „1204 Fall der Nordfeste“, Enter, nächste. Während des Tippens
 * steht daneben, welches Datum und welche Seite erkannt sind; passende Seiten werden vorgeschlagen. Mehrere eingefügte
 * Zeilen erscheinen als Liste und gehen mit einem Enter hinein. Gerechnet wird in domain/timelineQuick.
 */
import { Plus, TriangleAlert, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CalendarDef } from '../domain/calendar';
import { displayTitle, makeId } from '../domain/pages';
import { storyIcon } from '../domain/story';
import { looksLikeTimeline } from '../domain/timelineFile';
import { addQuickLine, readQuickLine, readQuickLines, replaceTitle, sameCard, suggestPages, withPage, type QuickLine } from '../domain/timelineQuick';
import { formatItemWhen, type PageTimeline } from '../domain/timelineTab';
import { ancestors } from '../domain/tree';
import type { Page } from '../domain/types';
import { useWorkspace } from './context';
import { PageIcon } from './icons';
import './timelineQuick.css';

interface Props {
  cal: CalendarDef;
  timeline: PageTimeline;
  /** Sichtbare Gruppen: die erste nimmt neue Karten auf, solange keine andere gewählt ist. */
  lanes: PageTimeline['lanes'];
  now: number | null;
  change: (fn: (t: PageTimeline) => PageTimeline) => void;
  /** Die neuen Karten zeigen. */
  onAdded: (items: PageTimeline['items']) => void;
  /** Eingefügt wurde eine Zeitleisten-Datei. */
  onFile?: (given: { text?: string; file?: File }) => void;
  /** Steht rechts in der Zeile, solange sie nichts anderes zu sagen hat. */
  idle?: ReactNode;
}

/** So viele Zeilen einer eingefügten Liste stehen höchstens da; eingetragen werden alle. */
const ROWS = 150;

export function TimelineQuickAdd({ cal, timeline, lanes, now, change, onAdded, onFile, idle }: Props) {
  const ws = useWorkspace();
  const pages = ws.all();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  /** Ausdrücklich gewählte Seite; null = ausdrücklich ohne Seite; undefined = was der Titel ergibt. */
  const [choice, setChoice] = useState<string | null | undefined>(undefined);
  const [focus, setFocus] = useState(false);
  const [active, setActive] = useState(-1);
  const [closed, setClosed] = useState(false);
  /** Nach Enter auf eine Zeile, die noch nicht geht: der Grund wird deutlich. */
  const [refused, setRefused] = useState(false);
  const [last, setLast] = useState<{ ids: string[]; text: string } | null>(null);
  const [many, setMany] = useState<string | null>(null);
  const [laneId, setLaneId] = useState<string | null>(null);
  const lane = lanes.find((l) => l.id === laneId)?.id ?? lanes[0]?.id ?? timeline.lanes[0]?.id ?? null;

  const line = useMemo<QuickLine>(() => {
    const read = readQuickLine(cal, text, pages, now);
    if (choice === undefined) return read;
    return withPage(cal, read, choice === null ? null : (ws.get(choice) ?? null), now);
  }, [cal, text, pages, now, choice, ws]);
  const typed = text.trim() !== '';
  const ask = typed && choice === undefined && line.pages.length > 1;
  const linked = line.pages.length === 1 ? line.pages[0] : undefined;
  const offers = useMemo(() => {
    if (!typed || choice !== undefined || linked) return [];
    return ask ? line.pages : suggestPages(pages, line.title);
  }, [typed, choice, linked, ask, line, pages]);
  const options: (Page | null)[] = ask ? [...offers, null] : offers;
  const open = focus && !closed && options.length > 0;
  const there = typed ? sameCard(timeline, line) : undefined;

  const write = (value: string) => {
    setText(value);
    setChoice(undefined);
    setActive(-1);
    setClosed(false);
    setRefused(false);
  };
  /** Trägt Zeilen in einem Schritt ein und merkt sie für „Rückgängig“. */
  const enter = (lines: readonly QuickLine[]) => {
    const ids = lines.map(() => makeId());
    const put = (t: PageTimeline): PageTimeline => lines.reduce((acc, l, i) => addQuickLine(acc, ids[i] as string, l, { laneId: lane }), t);
    const added = put({ ...timeline, items: [] }).items;
    change(put);
    onAdded(added);
    const first = added[0];
    setLast({ ids, text: added.length === 1 && first ? `${formatItemWhen(cal, first)} · ${first.title}` : `${added.length} Ereignisse` });
  };
  const pick = (page: Page | null) => {
    if (page) setText(replaceTitle(line, displayTitle(page)));
    setChoice(page?.id ?? null);
    setActive(-1);
    setRefused(false);
    input.current?.focus();
  };
  const submit = () => {
    if (!typed) return;
    if (ask || line.problem !== null || !line.when) {
      setClosed(false);
      setRefused(true);
      return;
    }
    enter([line]);
    write('');
  };
  const undo = () => {
    if (!last) return;
    const gone = new Set(last.ids);
    change((t) => ({ ...t, items: t.items.filter((i) => !gone.has(i.id)) }));
    setLast(null);
    input.current?.focus();
  };

  // „N“ springt von überall auf der Seite in die Zeile, solange nicht geschrieben wird und kein Fenster offen ist.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('.dialog-backdrop, .tl-dialog-back, .menu')) return;
      const el = input.current;
      if (!el || el.offsetParent === null || el.closest('[hidden]')) return;
      e.preventDefault();
      el.focus();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const pathOf = (p: Page) => ancestors(ws.tree(), p.id).reverse().map(displayTitle).join(' › ');

  return (
    <div className="tl-quick">
      <div className={`tl-quick-row${!typed && !last && idle ? ' idle' : ''}`}>
        <Plus size={15} className="tl-quick-plus" />
        <input
          ref={input}
          className="tl-quick-input"
          value={text}
          placeholder="Jahr und Titel, z. B. „1204 Gründung der Stadt“ – Enter trägt ein"
          title="Ereignis schnell eintragen (N). Auch Zeiträume („1204 bis 1210 …“), Titel vorhandener Seiten und mehrere eingefügte Zeilen."
          aria-label="Ereignis schnell eintragen"
          role="combobox"
          aria-expanded={open}
          onChange={(e) => write(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text/plain');
            const file = Array.from(e.clipboardData.files).find((f) => /\.(?:zip|json)$/i.test(f.name));
            if (onFile && file) {
              e.preventDefault();
              onFile({ file });
              return;
            }
            // Eine Zeitleisten-Datei gehört dem Import, nicht der Zeile.
            if (onFile && looksLikeTimeline(pasted)) {
              e.preventDefault();
              onFile({ text: pasted });
              return;
            }
            if (!/\S[^\S\n]*\r?\n\s*\S/.test(pasted)) return;
            e.preventDefault();
            e.stopPropagation();
            setMany(pasted);
          }}
          onKeyDown={(e) => {
            if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              const n = options.length + 1;
              setActive(((active + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1);
            } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              const chosen = open && active >= 0 ? options[active] : undefined;
              if (chosen !== undefined) pick(chosen);
              else submit();
            } else if (e.key === 'Tab' && !e.shiftKey && open && !ask && options[0]) {
              e.preventDefault();
              pick(options[Math.max(0, active)] ?? null);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              if (open) setClosed(true);
              else if (typed) write('');
              else input.current?.blur();
            } else if (!typed && last && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
              e.preventDefault();
              undo();
            }
          }}
        />
        <div className={`tl-quick-info${refused ? ' refused' : ''}`} aria-live="polite">
          {typed ? (
            <>
              {line.when && <span className="tl-quick-when">{formatItemWhen(cal, line.when)}{line.fromPage && <span className="muted"> von der Seite</span>}</span>}
              {linked && (
                <span className="tl-quick-page">
                  <PageIcon name={storyIcon(linked)} size={13} /> {displayTitle(linked)}
                  <button type="button" className="icon-btn" title="Nicht mit dieser Seite verbinden" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(null)}>
                    <X size={12} />
                  </button>
                </span>
              )}
              {ask ? <span>Welche Seite ist gemeint?</span> : line.problem ? <span>{line.problem}</span> : there ? <span className="muted">steht schon da ({formatItemWhen(cal, there)})</span> : null}
            </>
          ) : last ? (
            <>
              <span className="muted tl-quick-last">Eingetragen: {last.text}</span>
              <button type="button" className="ghost-btn" title="Zuletzt Eingetragenes wieder entfernen (Strg+Z in der leeren Zeile)" onClick={undo}>
                Rückgängig
              </button>
            </>
          ) : (
            idle
          )}
        </div>
        {lanes.length > 1 && (
          <select className="tl-quick-lane" value={lane ?? ''} title="Gruppe für neue Ereignisse" aria-label="Gruppe für neue Ereignisse" onChange={(e) => setLaneId(e.target.value)}>
            {lanes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name || `Gruppe ${timeline.lanes.findIndex((x) => x.id === l.id) + 1}`}
              </option>
            ))}
          </select>
        )}
        {open && (
          <div className="tl-quick-offers" role="listbox">
            {options.map((p, i) => (
              <button
                key={p?.id ?? 'none'}
                type="button"
                role="option"
                aria-selected={i === active}
                className={`tl-quick-offer${i === active ? ' active' : ''}`}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
              >
                {p ? <PageIcon name={storyIcon(p)} size={14} /> : <X size={14} />}
                <span>{p ? displayTitle(p) : 'Ohne Seite'}</span>
                {p && <span className="tl-quick-path">{pathOf(p)}</span>}
              </button>
            ))}
            {!ask && <div className="tl-quick-hint">Tab oder Pfeiltasten verbinden mit der Seite, Enter trägt ohne Seite ein</div>}
          </div>
        )}
      </div>
      {many !== null && (
        <ManyLines
          cal={cal}
          timeline={timeline}
          now={now}
          initial={many}
          pathOf={pathOf}
          onEnter={enter}
          onClose={() => {
            setMany(null);
            input.current?.focus();
          }}
        />
      )}
    </div>
  );
}

interface Row {
  key: number;
  text: string;
  choice: string | null | undefined;
}

/** Mehrere eingefügte Zeilen: erkannt und nachbesserbar. Was noch nicht geht, bleibt nach dem Eintragen stehen. */
function ManyLines({ cal, timeline, now, initial, pathOf, onEnter, onClose }: {
  cal: CalendarDef;
  timeline: PageTimeline;
  now: number | null;
  initial: string;
  pathOf: (p: Page) => string;
  onEnter: (lines: readonly QuickLine[]) => void;
  onClose: () => void;
}) {
  const ws = useWorkspace();
  const pages = ws.all();
  const [rows, setRows] = useState<Row[]>(() => initial.split(/\r\n?|\n/).filter((l) => l.trim() !== '').map((text, key) => ({ key, text: text.trim(), choice: undefined })));
  const go = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  /** Von Hand nachgebessert? Dann verwirft erst das zweite Mal. */
  const [touched, setTouched] = useState(false);
  const [sure, setSure] = useState(false);
  const discard = () => (touched && !sure ? setSure(true) : onClose());
  useEffect(() => go.current?.focus(), []);

  const read = useMemo(() => {
    const lines = readQuickLines(cal, rows.map((r) => r.text || '-').join('\n'), pages, now);
    const cards = new Set(timeline.items.map((i) => `${i.start}|${i.title.trim().toLocaleLowerCase('de')}`));
    const shown = new Set(timeline.items.map((i) => i.pageId).filter((x) => x !== null));
    return rows.map((row, i) => {
      const plain = lines[i] as QuickLine;
      const options = plain.pages;
      const line = row.choice === undefined ? plain : withPage(cal, plain, row.choice === null ? null : (ws.get(row.choice) ?? null), now);
      const ask = line.pages.length > 1;
      const pageId = line.pages.length === 1 ? line.pages[0]?.id : undefined;
      const there = (pageId !== undefined && shown.has(pageId)) || (line.when !== null && cards.has(`${line.when.start}|${line.title.toLocaleLowerCase('de')}`));
      return { row, line, options, ask, there, ready: !ask && !there && line.problem === null };
    });
  }, [cal, rows, pages, now, timeline.items, ws]);
  const ready = read.filter((r) => r.ready);
  const there = read.filter((r) => r.there).length;
  const open = read.length - ready.length - there;
  // Was eine Antwort braucht, steht immer da; der Rest nur, soweit er übersichtlich bleibt.
  const visible = read.length <= ROWS ? read : [...read.filter((r) => !r.ready && !r.there), ...read.filter((r) => r.ready || r.there)].slice(0, ROWS);
  const change = (key: number, patch: Partial<Row>) => {
    setTouched(true);
    setSure(false);
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const enter = () => {
    if (ready.length === 0) return;
    onEnter(ready.map((r) => r.line));
    const rest = read.filter((r) => !r.ready && !r.there).map((r) => r.row);
    if (rest.length === 0) onClose();
    else {
      setRows(rest);
      // Was übrig ist, lässt sich gleich weiter mit der Tastatur nachbessern oder mit Esc verwerfen.
      requestAnimationFrame(() => box.current?.querySelector('input')?.focus());
    }
  };

  return (
    <div
      ref={box}
      className="tl-quick-many"
      role="group"
      aria-label="Eingefügte Zeilen"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          discard();
        } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
          e.preventDefault();
          enter();
        }
      }}
    >
      <div className="tl-quick-lines">
        {visible.map(({ row, line, options, ask, there: known, ready: ok }) => (
          <div key={row.key} className={`tl-quick-line${ok ? '' : known ? ' known' : ' open'}`}>
            <input value={row.text} aria-label="Zeile" onChange={(e) => change(row.key, { text: e.target.value, choice: undefined })} />
            <span className="tl-quick-when">{line.when ? formatItemWhen(cal, line.when) : ''}</span>
            <span className="tl-quick-state">
              {options.length > 1 ? (
                <select value={row.choice === undefined ? '?' : (row.choice ?? '')} aria-label="Welche Seite?" onChange={(e) => change(row.key, { choice: e.target.value === '' ? null : e.target.value })}>
                  {ask && <option value="?">Welche Seite?</option>}
                  {options.map((p) => (
                    <option key={p.id} value={p.id}>
                      {[pathOf(p), displayTitle(p)].filter(Boolean).join(' › ')}
                    </option>
                  ))}
                  <option value="">Ohne Seite</option>
                </select>
              ) : line.problem ? (
                <>
                  <TriangleAlert size={13} /> {line.problem}
                </>
              ) : known ? (
                'steht schon da'
              ) : line.pages[0] ? (
                <>
                  <PageIcon name={storyIcon(line.pages[0])} size={13} /> {displayTitle(line.pages[0])}
                </>
              ) : null}
            </span>
            <button type="button" className="icon-btn" title="Zeile weglassen" onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}>
              <X size={13} />
            </button>
          </div>
        ))}
        {read.length > visible.length && <div className="tl-quick-hint">und {read.length - visible.length} weitere</div>}
      </div>
      <div className="tl-quick-foot">
        {sure && <span role="alert">Deine Nachbesserungen gehen dabei verloren.</span>}
        <span className="muted">{[...(open ? [`${open} noch offen`] : []), ...(there ? [`${there} schon da`] : [])].join(' · ')}</span>
        <span className="tl-grow" />
        <button type="button" className="btn" onClick={discard}>
          {sure ? 'Trotzdem verwerfen' : 'Verwerfen'}
        </button>
        <button ref={go} type="button" className="btn primary" disabled={ready.length === 0} onClick={enter}>
          {ready.length === 1 ? '1 Ereignis eintragen' : `${ready.length} Ereignisse eintragen`}
        </button>
      </div>
    </div>
  );
}
