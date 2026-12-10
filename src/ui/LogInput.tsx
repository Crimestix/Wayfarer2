/**
 * Das Eingabefeld der Mitschrift – für die Tastatur gebaut: Enter schreibt die Zeile, Umschalt+Enter bricht um,
 * „/“ am Anfang wählt die Art, „@“ nennt eine Seite. Nichts davon ist Pflicht: wer nur tippt, schreibt eine Notiz.
 */
import { FilePlus, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatClock } from '../domain/calendar';
import { memoryFacts, pageMemory } from '../domain/chronicle';
import { insertMention, mentionAt, pagesAtPlace, parseSlash, slashQuery } from '../domain/logInput';
import { markDef, matchMarks, suggestMarks, type LogMark } from '../domain/logMarks';
import { displayTitle } from '../domain/pages';
import { normalize, searchPages } from '../domain/search';
import { addNote, keepRefs, type LogRef } from '../domain/sessionLog';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { MarkIcon } from './LogLine';
import { logStamp } from './tableOps';

interface Draft {
  text: string;
  mark: LogMark | null;
  refs: LogRef[];
}

const EMPTY_DRAFT: Draft = { text: '', mark: null, refs: [] };

/**
 * Die angefangene, noch nicht abgeschickte Zeile je Kampagne. Sie liegt außerhalb der Fläche, damit sie
 * stehen bleibt, wenn die Mitschrift als Reiter nach hinten rückt oder der Tisch umgeräumt wird.
 */
const drafts = new WeakMap<Workspace, Draft>();

type MentionItem = { kind: 'page'; page: Page; label: string } | { kind: 'create'; title: string };

export function LogInput({ onWritten }: { onWritten: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const [draft, setDraftState] = useState<Draft>(() => drafts.get(ws) ?? EMPTY_DRAFT);
  const setDraft = (next: Draft) => {
    drafts.set(ws, next);
    setDraftState(next);
  };
  const { text, mark, refs } = draft;
  const [caret, setCaret] = useState(text.length);
  /** Text, bei dem die Auswahl mit Esc geschlossen wurde – sie bleibt zu, bis sich der Text ändert. */
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [hints, setHints] = useState<LogMark[]>([]);
  const [focused, setFocused] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const firstHint = useRef<HTMLButtonElement | null>(null);
  const pop = useRef<HTMLDivElement | null>(null);

  const open = closedAt !== text;
  const mention = open ? mentionAt(text, caret) : null;
  const slash = open && mark === null && mention === null ? slashQuery(text) : null;

  const all = ws.all();
  const tree = ws.tree();
  const placeId = ws.world.placeId;
  const mentionQuery = mention?.query ?? null;
  const mentionItems = useMemo<MentionItem[]>(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.trim();
    if (q === '') return pagesAtPlace(tree, placeId).filter((p) => !p.isTemplate).map((page) => ({ kind: 'page', page, label: displayTitle(page) }));
    const pages: MentionItem[] = searchPages(all, q, 12)
      .filter((h) => !h.page.isTemplate && h.snippet === null)
      .slice(0, 7)
      .map((h) => ({ kind: 'page', page: h.page, label: h.alias ?? displayTitle(h.page) }));
    const exact = pages.some((i) => i.kind === 'page' && normalize(i.label) === normalize(q));
    return exact ? pages : [...pages, { kind: 'create', title: q }];
  }, [mentionQuery, all, tree, placeId]);
  const slashItems = useMemo(() => (slash === null ? [] : matchMarks(slash)), [slash]);
  const count = mention !== null ? mentionItems.length : slashItems.length;
  /** Gibt es nur „neu anlegen“, ist nichts vorgewählt: Enter schreibt dann die Zeile und legt nie von selbst eine Seite an. */
  const onlyCreate = mention !== null && mentionItems.length > 0 && mentionItems.every((i) => i.kind === 'create');

  useEffect(() => {
    setActive(onlyCreate ? -1 : 0);
  }, [mentionQuery, slash, onlyCreate]);

  // Die Liste rollt mit der Auswahl mit – auf einer kleinen Fläche passt sie nicht ganz hinein.
  useEffect(() => {
    if (active < 0) return;
    pop.current?.querySelector('.tlog-pop-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Vorschläge für die Art kommen erst, wenn kurz nicht getippt wird.
  useEffect(() => {
    if (mark !== null || text.startsWith('/')) {
      setHints([]);
      return undefined;
    }
    const t = window.setTimeout(() => setHints(suggestMarks(text)), 250);
    return () => window.clearTimeout(t);
  }, [text, mark]);

  // Das Feld wächst mit dem Text.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
    if (pendingCaret.current !== null) {
      el.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  }, [text]);

  const memory = useMemo(
    () =>
      refs
        .slice(-2)
        .reverse()
        .map((r) => ({ ref: r, facts: memoryFacts(pageMemory(ws.log, r.pageId)) }))
        .filter((m) => m.facts.length > 0),
    [refs, ws.log],
  );

  const change = (next: string, at: number) => {
    setDraft({ text: next, mark, refs: keepRefs(next, refs) });
    setCaret(at);
  };

  const pickMark = (m: LogMark) => {
    setDraft({ text: slash !== null ? '' : text, mark: m, refs: slash !== null ? [] : refs });
    setCaret(slash !== null ? 0 : caret);
    field.current?.focus();
  };

  const pickMention = (item: MentionItem) => {
    if (mention === null) return;
    let page: Page;
    let label: string;
    if (item.kind === 'page') {
      page = item.page;
      label = item.label;
    } else {
      page = app.createPage({ parentId: null, section: 'world', title: item.title, open: false });
      label = displayTitle(page);
      // Ohne „Zurücknehmen“: die Meldung soll von selbst gehen und das Eingabefeld nicht verdecken.
      app.notify({ text: `Seite „${label}“ angelegt – noch leer, auf oberster Ebene im Baum.` });
    }
    const next = insertMention(text, mention.from, caret, label);
    pendingCaret.current = next.caret;
    setDraft({ text: next.text, mark, refs: keepRefs(next.text, [...refs.filter((r) => r.pageId !== page.id && r.label !== label), { pageId: page.id, label }]) });
    setCaret(next.caret);
    field.current?.focus();
  };

  const submit = () => {
    const fast = mark === null ? parseSlash(text) : null;
    const body = fast ? fast.text : text;
    if (body.trim() === '') return;
    ws.setLog(addNote(ws.log, logStamp(ws), body, null, { mark: fast ? fast.mark : mark, refs }));
    setDraft(EMPTY_DRAFT);
    setCaret(0);
    setClosedAt(null);
    onWritten();
  };

  const onKeyDown = (ev: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.nativeEvent.isComposing) return;
    const popup = (mention !== null || slash !== null) && count > 0;
    if (popup) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        setActive((i) => (ev.key === 'ArrowDown' ? (i + 1) % count : (Math.max(i, 0) - 1 + count) % count));
        return;
      }
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        setClosedAt(text);
        return;
      }
      // Gibt es nur „neu anlegen“, legt Tab die Seite an – außer ein Vorschlag für die Art ist zu sehen: dann gehört
      // Tab ihm (weiter unten), und eine Seite entsteht nur über Pfeil ab + Enter oder einen Klick.
      const index = ev.key === 'Tab' && active < 0 && hints.length === 0 ? 0 : active;
      if ((ev.key === 'Enter' || ev.key === 'Tab') && !ev.shiftKey && index >= 0) {
        ev.preventDefault();
        if (mention !== null) {
          const item = mentionItems[index];
          if (item) pickMention(item);
        } else {
          const item = slashItems[index];
          if (item) pickMark(item.id);
        }
        return;
      }
    }
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault();
      submit();
    } else if (ev.key === 'Tab' && !ev.shiftKey && hints.length > 0 && firstHint.current) {
      // Tab springt zum ersten Vorschlag; Enter nimmt ihn.
      ev.preventDefault();
      firstHint.current.focus();
    } else if (ev.key === 'Backspace' && mark !== null && ev.currentTarget.selectionStart === 0 && ev.currentTarget.selectionEnd === 0) {
      ev.preventDefault();
      setDraft({ text, mark: null, refs });
    }
  };

  const syncCaret = (ev: React.SyntheticEvent<HTMLTextAreaElement>) => setCaret(ev.currentTarget.selectionStart);
  const placeholder = mark !== null ? markDef(mark).placeholder : 'Was passiert gerade?  „/“ wählt die Art, „@“ nennt eine Seite';
  const alive = (id: string): Page | undefined => {
    const p = ws.get(id);
    return p && p.deletedAt === null ? p : undefined;
  };

  return (
    <div className="tlog-write">
      {mention !== null && (
        <div ref={pop} className="tlog-pop" onMouseDown={(ev) => ev.preventDefault()}>
          <div className="tlog-pop-head">
            {mention.query.trim() === ''
              ? mentionItems.length > 0 ? 'Hier am Ort · weitertippen sucht überall' : 'Weitertippen sucht in allen Seiten'
              : onlyCreate ? 'Noch nicht in der Welt' : 'Verknüpfen mit'}
          </div>
          {mentionItems.map((item, i) =>
            item.kind === 'page' ? (
              <button key={item.page.id} type="button" className={`tlog-pop-item${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pickMention(item)}>
                <PageIcon name={item.page.icon} size={14} />
                <span className="tlog-pop-label">{item.label}</span>
                {item.label !== displayTitle(item.page) && <span className="tlog-pop-hint">{displayTitle(item.page)}</span>}
              </button>
            ) : (
              <button key="create" type="button" className={`tlog-pop-item${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pickMention(item)}>
                <FilePlus size={14} />
                <span className="tlog-pop-label">Neue Seite „{item.title}“ anlegen</span>
                <span className="tlog-pop-hint">{hints.length === 0 ? 'Tab' : 'Pfeil ab, dann Enter'}</span>
              </button>
            ),
          )}
        </div>
      )}
      {slash !== null && (
        <div ref={pop} className="tlog-pop" onMouseDown={(ev) => ev.preventDefault()}>
          <div className="tlog-pop-head">{slashItems.length > 0 ? 'Festhalten als …' : 'Keine Art heißt so – Enter schreibt die Zeile, wie sie ist'}</div>
          {slashItems.map((m, i) => (
            <button key={m.id} type="button" className={`tlog-pop-item${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pickMark(m.id)}>
              <MarkIcon mark={m.id} size={14} />
              <span className="tlog-pop-label">{m.label}</span>
              <span className="tlog-pop-hint">{m.hint}</span>
            </button>
          ))}
        </div>
      )}
      <div className="tlog-entry">
        <span className="tlog-time" title="Weltzeit der neuen Zeile">{formatClock(ws.world.now)}</span>
        {mark !== null && (
          <span className="tlog-mark draft">
            <MarkIcon mark={mark} /> {markDef(mark).label}
            <button type="button" title="Doch nur eine Notiz" onClick={() => { setDraft({ text, mark: null, refs }); field.current?.focus(); }}><X size={12} /></button>
          </span>
        )}
        <textarea
          ref={field}
          className="tlog-input"
          rows={1}
          placeholder={placeholder}
          aria-label="Neue Zeile der Mitschrift"
          value={text}
          onChange={(ev) => change(ev.target.value, ev.target.selectionStart)}
          onKeyDown={onKeyDown}
          onKeyUp={syncCaret}
          onClick={syncCaret}
          onSelect={syncCaret}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
      </div>
      {(refs.length > 0 || hints.length > 0 || memory.length > 0 || (focused && mark !== null)) && (
        <div className="tlog-below">
          {refs.length > 0 && (
            <div className="tlog-below-row">
              <span className="tlog-below-label">Verknüpft mit</span>
              {refs.map((r) => {
                const p = alive(r.pageId);
                return (
                  <span key={r.pageId} className="tlog-page draft">
                    {p && <PageIcon name={p.icon} size={13} />} {r.label}
                    <button type="button" title="Verknüpfung lösen – der Name bleibt im Text" onClick={() => setDraft({ text, mark, refs: refs.filter((x) => x !== r) })}><X size={12} /></button>
                  </span>
                );
              })}
            </div>
          )}
          {memory.map((m) => (
            <div key={m.ref.pageId} className="tlog-below-row tlog-memory">
              <span className="tlog-below-label">{m.ref.label}</span>
              <span>{m.facts.join(' · ')}</span>
            </div>
          ))}
          {hints.length > 0 && (
            <div className="tlog-below-row">
              <span className="tlog-below-label">Festhalten als</span>
              {hints.map((h, i) => (
                <button key={h} ref={i === 0 ? firstHint : undefined} type="button" className="tlog-hint-chip" onClick={() => pickMark(h)}>
                  <MarkIcon mark={h} /> {markDef(h).label}
                </button>
              ))}
            </div>
          )}
          {focused && mark !== null && hints.length === 0 && (
            <div className="tlog-below-row tlog-memory">Enter hält die Zeile als „{markDef(mark).label}“ fest · Rücktaste am Anfang macht wieder eine Notiz</div>
          )}
        </div>
      )}
    </div>
  );
}
