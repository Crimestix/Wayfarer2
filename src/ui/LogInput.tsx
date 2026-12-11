/**
 * Das Eingabefeld der Mitschrift – für die Tastatur gebaut: Enter hält fest, Umschalt+Enter bricht um,
 * „/“ am Anfang wählt die Art, „@“ verknüpft eine Seite. Nichts davon ist Pflicht: wer nur tippt, schreibt eine Notiz.
 * Aufbau wie in Wayfarer 1: gewählte Art über dem Feld, Feld mit Feder und Knopf, darunter Hinweis oder Vorschläge,
 * dann das Gedächtnis und die verknüpften Seiten.
 */
import { CornerDownLeft, Feather, FilePlus, Footprints, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { memoryFacts, pageMemory } from '../domain/chronicle';
import { insertMention, matchesPlaceCommand, mentionAt, pagesAtPlace, pagesNamed, parsePlaceCommand, parseSlash, slashQuery } from '../domain/logInput';
import { markDef, matchMarks, suggestMarks, type LogMark } from '../domain/logMarks';
import { displayTitle } from '../domain/pages';
import { normalize, searchPages } from '../domain/search';
import { addNote, keepRefs, type LogRef } from '../domain/sessionLog';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { MarkIcon } from './LogLine';
import { logStamp, takeBackWorld } from './tableOps';
import { storyIcon } from '../domain/story';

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
  /** „Noch nicht in der Welt“: der Name, der gleich als Seite angelegt wird, und die Stelle des „@…“ im Text. */
  const [creating, setCreating] = useState<{ title: string; from: number; to: number } | null>(null);
  const [popMax, setPopMax] = useState(260);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const firstHint = useRef<HTMLButtonElement | null>(null);
  const pop = useRef<HTMLDivElement | null>(null);
  const createField = useRef<HTMLInputElement>(null);

  const open = closedAt !== text && creating === null;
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
  /** „/ort“ steht in der Auswahl obenan: kein Eintrag der Mitschrift, sondern der Ortswechsel der Gruppe. */
  const slashPlace = slash !== null && matchesPlaceCommand(slash);
  const slashCount = slashItems.length + (slashPlace ? 1 : 0);
  const count = mention !== null ? mentionItems.length : slashCount;
  /** Im Feld steht „/ort …“ – die Eingabetaste wechselt dann den Ort, statt eine Zeile zu schreiben. */
  const placeName = mark === null ? parsePlaceCommand(text) : null;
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

  /** „Ortswechsel“ aus der Auswahl: im Feld steht danach „/ort “, der Name folgt. */
  const pickPlace = () => {
    const next = '/ort ';
    pendingCaret.current = next.length;
    setDraft({ text: next, mark: null, refs: [] });
    setCaret(next.length);
    field.current?.focus();
  };

  /**
   * „/ort Name“ + Eingabetaste: die Gruppe ist jetzt dort (die Zeile dazu schreibt der Tisch von selbst). Geschrieben
   * wird nie die Zeile „/ort …“ – passt der Name zu keiner oder zu mehreren Seiten, bleibt der Text im Feld stehen.
   */
  const movePlace = (name: string) => {
    if (name === '') {
      app.notify({ text: 'Nach „/ort“ fehlt der Name der Seite – oder „@“ tippen und eine auswählen.' });
      return;
    }
    const linked = refs.filter((r) => normalize(r.label) === normalize(name)).map((r) => ws.get(r.pageId)).filter((p): p is Page => p !== undefined && p.deletedAt === null);
    const found = linked.length === 1 ? linked : pagesNamed(all, name);
    const page = found.length === 1 ? found[0] : undefined;
    if (!page) {
      app.notify({ text: found.length === 0 ? `Keine Seite heißt „${name}“. Der Ort der Gruppe bleibt, wie er ist.` : `Mehrere Seiten heißen „${name}“ – mit „@“ die richtige auswählen.` });
      return;
    }
    const before = ws.world.placeId;
    if (before === page.id) app.notify({ text: `Die Gruppe ist schon hier: ${displayTitle(page)}.` });
    else {
      ws.setWorld({ ...ws.world, placeId: page.id });
      app.notify({
        text: `Ort der Gruppe: ${displayTitle(page)}.`,
        undo: () => {
          if (ws.world.placeId === page.id) takeBackWorld(ws, { ...ws.world, placeId: before });
        },
      });
    }
    setDraft(EMPTY_DRAFT);
    setCaret(0);
    setClosedAt(null);
    onWritten();
  };

  /** Den getippten Namen (von `from` bis `to`) durch den Namen der Seite ersetzen und sie verknüpfen. */
  const linkPage = (page: Page, label: string, from: number, to: number) => {
    const next = insertMention(text, from, to, label);
    pendingCaret.current = next.caret;
    setDraft({ text: next.text, mark, refs: keepRefs(next.text, [...refs.filter((r) => r.pageId !== page.id && r.label !== label), { pageId: page.id, label }]) });
    setCaret(next.caret);
    field.current?.focus();
  };

  const pickMention = (item: MentionItem) => {
    if (mention === null) return;
    if (item.kind === 'page') linkPage(item.page, item.label, mention.from, caret);
    // Was es noch nicht gibt, wird erst nach einer Rückfrage angelegt – ohne den Tisch zu verlassen.
    else setCreating({ title: item.title, from: mention.from, to: caret });
  };

  const createNow = () => {
    if (creating === null) return;
    const title = creating.title.replace(/\s+/g, ' ').trim();
    if (title === '') return;
    const page = app.createPage({ parentId: null, section: 'world', title, open: false });
    const label = displayTitle(page);
    // Ohne „Zurücknehmen“: die Meldung soll von selbst gehen und das Eingabefeld nicht verdecken.
    app.notify({ text: `Seite „${label}“ angelegt – noch leer, auf oberster Ebene im Baum.` });
    const { from, to } = creating;
    setCreating(null);
    linkPage(page, label, from, to);
  };
  const cancelCreate = () => {
    setCreating(null);
    field.current?.focus();
  };

  useEffect(() => {
    if (creating !== null) createField.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creating === null]);

  // Die Auswahl klappt nach unten auf und reicht höchstens bis zum unteren Rand der Fläche.
  const popOpen = mention !== null || slash !== null || creating !== null;
  useLayoutEffect(() => {
    if (!popOpen) return;
    const el = box.current;
    const panel = el?.closest('.tlog');
    if (!el || !panel) return;
    setPopMax(Math.max(96, Math.min(300, panel.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom - 10)));
  }, [popOpen, text]);

  /** Festhalten. `as`: die Art eines angeklickten Vorschlags – die Zeile wird dann gleich so festgehalten. */
  const submit = (as?: LogMark) => {
    if (as === undefined && placeName !== null) {
      movePlace(placeName);
      return;
    }
    const fast = as === undefined && mark === null ? parseSlash(text) : null;
    const body = fast ? fast.text : text;
    if (body.trim() === '') return;
    ws.setLog(addNote(ws.log, logStamp(ws), body, null, { mark: as ?? (fast ? fast.mark : mark), refs }));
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
        } else if (slashPlace && index === 0) pickPlace();
        else {
          const item = slashItems[index - (slashPlace ? 1 : 0)];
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
  const placeholder = mark !== null ? `${markDef(mark).placeholder} (@ verknüpft)` : 'Was passiert gerade? (@ verknüpft)';
  const alive = (id: string): Page | undefined => {
    const p = ws.get(id);
    return p && p.deletedAt === null ? p : undefined;
  };

  const popStyle = { maxHeight: popMax };

  return (
    <div className="tlog-write">
      {/* Die gewählte Art steht über dem Feld – daneben nähme sie einer schmalen Fläche die Breite. */}
      {mark !== null && (
        <button type="button" className="tlog-kind" title="Art wieder wegnehmen – dann wird es eine Notiz" onClick={() => { setDraft({ text, mark: null, refs }); field.current?.focus(); }}>
          <MarkIcon mark={mark} size={12} /> {markDef(mark).label}
          <X size={12} aria-label="Art wegnehmen" />
        </button>
      )}
      <div className="tlog-box" ref={box}>
        <Feather className="tlog-quill" size={16} aria-hidden />
        <textarea
          ref={field}
          className="tlog-input"
          rows={1}
          autoFocus
          placeholder={placeholder}
          aria-label="Was passiert gerade?"
          value={text}
          onChange={(ev) => change(ev.target.value, ev.target.selectionStart)}
          onKeyDown={onKeyDown}
          onKeyUp={syncCaret}
          onClick={syncCaret}
          onSelect={syncCaret}
        />
        <button type="button" className="icon-btn tlog-send" title="Festhalten (Eingabetaste)" aria-label="Festhalten" disabled={text.trim() === ''} onClick={() => { submit(); field.current?.focus(); }}>
          <CornerDownLeft size={15} />
        </button>
        {creating !== null && (
          <div className="tlog-pop" style={popStyle}>
            <div className="tlog-pop-head">Noch nicht in der Welt</div>
            <div className="tlog-create">
              <input
                ref={createField}
                className="input"
                aria-label="Name der neuen Seite"
                value={creating.title}
                onChange={(ev) => setCreating({ ...creating, title: ev.target.value })}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter') {
                    ev.preventDefault();
                    createNow();
                  } else if (ev.key === 'Escape') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    cancelCreate();
                  }
                }}
              />
              <div className="tlog-create-actions">
                <span className="tlog-pop-hint">Legt eine leere Seite an, auf oberster Ebene im Baum.</span>
                <button type="button" className="btn" onClick={cancelCreate}>Zurück</button>
                <button type="button" className="btn primary" disabled={creating.title.trim() === ''} onClick={createNow}>Anlegen</button>
              </div>
            </div>
          </div>
        )}
        {mention !== null && (
          <div ref={pop} className="tlog-pop" style={popStyle} onMouseDown={(ev) => ev.preventDefault()}>
            <div className="tlog-pop-head">
              {mention.query.trim() === ''
                ? mentionItems.length > 0 ? 'Hier am Ort · weitertippen sucht überall' : 'Namen tippen – oder einen neuen anlegen'
                : onlyCreate ? 'Noch nicht in der Welt' : 'Verknüpfen mit'}
            </div>
            {mentionItems.map((item, i) =>
              item.kind === 'page' ? (
                <button key={item.page.id} type="button" className={`tlog-pop-item${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pickMention(item)}>
                  <PageIcon name={storyIcon(item.page)} size={14} />
                  <span className="tlog-pop-label">{item.label}</span>
                  {item.label !== displayTitle(item.page) && <span className="tlog-pop-hint">{displayTitle(item.page)}</span>}
                </button>
              ) : (
                <button key="create" type="button" className={`tlog-pop-item${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pickMention(item)}>
                  <FilePlus size={14} />
                  <span className="tlog-pop-label">Neu anlegen: „{item.title}“</span>
                  <span className="tlog-pop-hint">{hints.length === 0 ? 'Tab' : 'Pfeil ab, dann Enter'}</span>
                </button>
              ),
            )}
          </div>
        )}
        {slash !== null && (
          <div ref={pop} className="tlog-pop" style={popStyle} onMouseDown={(ev) => ev.preventDefault()}>
            <div className="tlog-pop-head">{slashCount > 0 ? 'Festhalten als …' : 'Keine Art heißt so – Enter schreibt die Zeile, wie sie ist'}</div>
            {slashPlace && (
              <button type="button" className={`tlog-pop-item${active === 0 ? ' active' : ''}`} onMouseEnter={() => setActive(0)} onClick={pickPlace}>
                <Footprints size={14} />
                <span className="tlog-pop-label">Ortswechsel</span>
                <span className="tlog-pop-hint">Die Gruppe ist jetzt woanders – „/ort Name“</span>
              </button>
            )}
            {slashItems.map((m, j) => {
              const i = j + (slashPlace ? 1 : 0);
              return (
                <button key={m.id} type="button" className={`tlog-pop-item${i === active ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pickMark(m.id)}>
                  <MarkIcon mark={m.id} size={14} />
                  <span className="tlog-pop-label">{m.label}</span>
                  <span className="tlog-pop-hint">{m.hint}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="tlog-quick" aria-live="polite">
        {placeName !== null ? (
          <span className="tlog-hint">Eingabetaste setzt den Ort der Gruppe – der Name muss der einer Seite sein („@“ hilft suchen).</span>
        ) : mark !== null ? (
          <span className="tlog-hint">Eingabetaste hält als „{markDef(mark).label}“ fest. Rücktaste am Anfang nimmt die Art weg.</span>
        ) : hints.length > 0 ? (
          <>
            <span className="tlog-hint">Festhalten als</span>
            {hints.map((h, i) => (
              <button key={h} ref={i === 0 ? firstHint : undefined} type="button" className="tlog-hint-chip" title="Als diese Art festhalten (Tab, dann Eingabetaste). Die Eingabetaste im Feld hält eine Notiz fest." onClick={() => { submit(h); field.current?.focus(); }}>
                {markDef(h).label}
              </button>
            ))}
          </>
        ) : (
          <span className="tlog-hint">„/“ wählt die Art · Eingabetaste hält eine Notiz fest</span>
        )}
      </div>
      {memory.map((m) => (
        <div key={m.ref.pageId} className="tlog-below-row tlog-memory">
          <span className="tlog-hint">{m.ref.label}</span>
          <span>{m.facts.join(' · ')}</span>
        </div>
      ))}
      {refs.length > 0 && (
        <div className="tlog-below-row">
          <span className="tlog-hint">Verknüpft mit</span>
          {refs.map((r) => {
            const p = alive(r.pageId);
            return (
              <span key={r.pageId} className="tlog-page draft">
                {p && <PageIcon name={storyIcon(p)} size={13} />} {r.label}
                <button type="button" title="Verknüpfung lösen – der Name bleibt im Text" aria-label={`Verknüpfung mit ${r.label} lösen`} onClick={() => setDraft({ text, mark, refs: refs.filter((x) => x !== r) })}><X size={12} /></button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
