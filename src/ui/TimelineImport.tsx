/**
 * Fenster „Zeitleiste importieren“ (docs/zeitleiste.md § 5): einfügen, ansehen, übernehmen. Geplant wird in
 * domain/timelineImport, geordnet in domain/timelineImportView, geschrieben in storage/timelineImport.
 */
import { ChevronRight, ClipboardPaste, Search } from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { keyLabel } from '../domain/keys';
import { makeId } from '../domain/pages';
import {
  importSummary, planTimelineImport, readTimelineFile, type ImportDecisions, type ImportRow, type PageChoice, type Side, type TimelineRead,
} from '../domain/timelineImport';
import {
  alreadyText, applyLabel, doneText, groupCheck, importSections, importTargets, nothingToDo, openText, optionText, withSkipped, type AskedRow, type ImportSection, type SectionKey,
} from '../domain/timelineImportView';
import { flushEditors, reloadEditors } from '../editor/flush';
import { runTimelineImport } from '../storage/timelineImport';
import { useApp, useWorkspace, type TimelineImportRequest } from './context';
import { PageSearch } from './Home';
import { Dialog } from './Menu';
import { copyForClaude, revealCards, shownTimeline, undoLastImport } from './timelineImportOps';
import './timelineImport.css';

/** So viele Zeilen zeigt ein Abschnitt zuerst; der Rest kommt auf Wunsch oder über die Suche. */
const FIRST_ROWS = 200;
const SEARCH_FROM = 12;
const MAX_BYTES = 32 * 1024 * 1024;

const ACTION_TEXT: Record<PageChoice['kind'], string> = { page: '', new: 'Neue Seite anlegen', none: 'Nur die Karte, ohne Seite' };
const sameChoice = (a: PageChoice | undefined, b: PageChoice): boolean => a?.kind === b.kind && (a.kind !== 'page' || (b.kind === 'page' && a.id === b.id));

export function TimelineImportDialog({ request, onClose }: { request: TimelineImportRequest; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  // Das Ziel für Einträge ohne Kopf gilt, wie es beim Öffnen war.
  const [open] = useState(() => request.open ?? shownTimeline());
  const [read, setRead] = useState<TimelineRead | null>(() => (request.text ? readTimelineFile(request.text) : null));
  const [decisions, setDecisions] = useState<ImportDecisions>({});
  const [asked, setAsked] = useState<Record<string, AskedRow>>({});
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState<Partial<Record<SectionKey, boolean>>>({ same: true });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const take = (text: string) => {
    if (text.trim() === '') return;
    setRead(readTimelineFile(text));
    setDecisions({});
    setAsked({});
    setQuery('');
    setProblem(null);
  };
  const takeFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) setProblem(`„${file.name}“ ist zu groß.`);
    else {
      try {
        take(await file.text());
      } catch {
        setProblem(`„${file.name}“ lässt sich nicht lesen.`);
      }
    }
  };

  const file = read?.ok ? read.file : null;
  const version = ws.getVersion();
  // Häkchen reagieren sofort; gerechnet wird gleich danach – auch bei tausenden Einträgen.
  const settled = useDeferredValue(decisions);
  // Geht beim Planen etwas schief, bleibt das Programm stehen, wo es ist, und das Fenster sagt es.
  const { plan, failed } = useMemo(
    () => {
      try {
        return { plan: file ? planTimelineImport(file, { pages: ws.all(), calendar: ws.world.calendar, open }, settled, { now: Date.now(), makeId }) : null, failed: null };
      } catch (e) {
        return { plan: null, failed: `Die Zeitleiste lässt sich nicht vorbereiten, es wurde nichts verändert: ${e instanceof Error ? e.message : String(e)}` };
      }
    },
    // `version` steht für den Stand der Welt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [file, settled, version, open, ws],
  );
  const needle = useDeferredValue(query);
  const sections = useMemo(() => (plan ? importSections(plan.rows, asked, needle) : []), [plan, asked, needle]);
  const targets = useMemo(() => (file ? importTargets(ws.all(), ws.tree(), file.page ?? (file.title || 'Zeitleiste'), plan?.target.pageId ?? null) : []), [file, version, ws, plan?.target.pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  const tick = useCallback((ids: string[], on: boolean) => setDecisions((d) => withSkipped(d, ids, on)), []);
  const answer = useCallback((row: ImportRow, choice: PageChoice) => {
    setAsked((a) => (a[row.entry.id] ? a : { ...a, [row.entry.id]: { options: row.options, offers: row.offers, problem: row.problem } }));
    setDecisions((d) => ({ ...d, pages: { ...d.pages, [row.entry.id]: choice } }));
  }, []);
  const side = useCallback((picks: readonly [string, string][], which: Side) => {
    setDecisions((d) => {
      const sides = { ...d.sides };
      for (const [id, key] of picks) sides[id] = { ...sides[id], [key]: which };
      return { ...d, sides };
    });
  }, []);

  const run = async () => {
    if (!file || !plan || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      flushEditors();
      const done = await runTimelineImport(ws, file, open, decisions, { now: Date.now(), makeId });
      for (const p of done.pages) reloadEditors(p.id, { history: false });
      if (done.target.pageId && done.target.tabId) revealCards(app, done.target.pageId, done.target.tabId, done.cards);
      app.notify({
        text: doneText(done),
        undo: () => void undoLastImport(app),
        undone: () => 'Nimmt den Import zurück …',
      });
      onClose();
    } catch (e) {
      setProblem(`Der Import ist gescheitert, es wurde nichts verändert: ${e instanceof Error ? e.message : String(e)}`);
      setBusy(false);
    }
  };

  const openPage = open ? ws.get(open.pageId) : undefined;
  const done = plan !== null && nothingToDo(plan);
  const touched = (decisions.skip?.size ?? 0) > 0 || Object.keys(decisions.pages ?? {}).length > 0 || Object.keys(decisions.sides ?? {}).length > 0;
  const stale = settled !== decisions;

  return (
    <Dialog title="Zeitleiste importieren" onClose={busy ? () => undefined : onClose} width={plan ? 760 : 620} dirty={touched && !busy}>
      <div
        className={`tli${over ? ' is-over' : ''}${plan && !done ? ' preview' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setOver(false);
          void takeFile(e.dataTransfer.files[0]);
        }}
      >
        {!plan && <PasteField read={read} onText={take} onFile={(f) => void takeFile(f)} onPick={() => fileInput.current?.click()} />}
        {plan && done && (
          <div className="tli-done">
            <div className="tli-sum">Alles ist schon da.</div>
            <div className="muted">{alreadyText(plan)}</div>
          </div>
        )}
        {plan && !done && (
          <>
            <div className="tli-top">
              <div className="tli-sum">{plan.work === 0 && plan.counts.question + plan.counts.error === 0 && plan.target.options.length === 0 ? 'Nichts ausgewählt' : importSummary(plan)}</div>
              <label className="tli-target">
                <span className="muted">in</span>
                <select
                  className="input small"
                  aria-label="Ziel"
                  value={plan.target.options.length ? '' : plan.target.newPage ? 'new' : plan.target.newTab ? 'tab' : `${plan.target.pageId}|${plan.target.tabId}`}
                  onChange={(e) => {
                    const t = targets.find((x) => x.key === e.target.value);
                    if (t) setDecisions((d) => ({ ...d, target: t.choice }));
                  }}
                >
                  {plan.target.options.length > 0 && <option value="">Bitte wählen …</option>}
                  {!plan.target.newPage && plan.target.newTab && plan.target.options.length === 0 && (
                    <option value="tab">
                      {plan.target.pageTitle} › {plan.target.tabName} (neuer Reiter)
                    </option>
                  )}
                  {targets.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {plan.rows.length > SEARCH_FROM && (
              <div className="tli-search">
                <Search size={14} />
                <input
                  className="input small"
                  placeholder="Einträge suchen"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Escape' || query === '') return;
                    e.stopPropagation();
                    setQuery('');
                  }}
                />
              </div>
            )}
            <div className={`tli-list${query ? ' searching' : ''}`}>
              <Notes notes={plan.notes} missing={plan.missing} />
              {plan.target.options.length > 0 && (
                <section className="tli-section">
                  <div className="tli-section-head">
                    <span className="tli-section-title">Wohin?</span>
                    <span className="tli-section-note">„{plan.target.pageTitle}“ gibt es mehrmals.</span>
                  </div>
                  <div className="tli-options">
                    {plan.target.options.map((o) => (
                      <Option
                        key={o.id}
                        title={o.title}
                        text={optionText(o)}
                        on={false}
                        onPick={() => {
                          const tabs = ws.get(o.id)?.tabs.filter((t) => t.timeline) ?? [];
                          const tab = tabs.find((t) => t.name === file?.tab) ?? (file?.tab ? undefined : tabs[0]);
                          setDecisions((d) => ({ ...d, target: { kind: 'tab', pageId: o.id, tabId: tab?.id ?? null } }));
                        }}
                      />
                    ))}
                  </div>
                </section>
              )}
              {sections.map((s) => (
                <Section
                  key={s.key}
                  section={s}
                  decisions={decisions}
                  asked={asked}
                  folded={needle.trim() === '' && folded[s.key] === true}
                  onFold={() => setFolded((f) => ({ ...f, [s.key]: f[s.key] !== true }))}
                  onTick={tick}
                  onAnswer={answer}
                  onSide={side}
                />
              ))}
              {sections.length === 0 && <div className="tli-none muted">Nichts gefunden.</div>}
            </div>
          </>
        )}
        {(problem ?? failed) && <p className="tli-problem danger-text">{problem ?? failed}</p>}
        <input
          ref={fileInput}
          type="file"
          hidden
          accept=".json,.txt,.md"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void takeFile(f);
          }}
        />
      </div>
      <div className="dialog-actions tli-actions">
        {plan ? (
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => setRead(null)}>
            Andere Datei
          </button>
        ) : (
          openPage &&
          open && (
            <button type="button" className="ghost-btn" title={`Kopiert „${openPage.title}“ mit Anleitung für Claude`} onClick={() => void copyForClaude(app, openPage, open.tabId)}>
              Für Claude kopieren
            </button>
          )
        )}
        <span className="tli-open muted">{plan && !done ? openText(plan) : ''}</span>
        {done ? (
          <button type="button" className="btn primary" autoFocus onClick={onClose}>
            Schließen
          </button>
        ) : (
          <>
            <button type="button" className="btn" disabled={busy} onClick={onClose}>
              Abbrechen
            </button>
            {plan && (
              <button type="button" className="btn primary" autoFocus disabled={busy || stale || plan.work === 0} onClick={() => void run()}>
                {busy ? 'Übernimmt …' : applyLabel(plan.work)}
              </button>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Der erste Schritt: ein Feld zum Einfügen; darunter, was an der letzten Eingabe nicht stimmte. */
function PasteField({ read, onText, onFile, onPick }: { read: TimelineRead | null; onText: (t: string) => void; onFile: (f: File) => void; onPick: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);
  const errors = read && !read.ok ? read.errors : [];
  return (
    <>
      <div className="tli-drop">
        <textarea
          ref={field}
          aria-label="Zeitleiste hier einfügen"
          value=""
          onChange={(e) => onText(e.target.value)}
          onPaste={(e) => {
            e.preventDefault();
            const f = e.clipboardData.files[0];
            if (f) onFile(f);
            else onText(e.clipboardData.getData('text/plain'));
          }}
        />
        <div className="tli-drop-text">
          <ClipboardPaste size={20} />
          <span>{keyLabel('Mit Strg+V einfügen')}</span>
          <span className="muted">
            oder eine Datei hierher ziehen oder{' '}
            <button type="button" className="tli-link" onClick={onPick}>
              wählen
            </button>
          </span>
        </div>
      </div>
      {errors.length > 0 && (
        <div className="tli-errors" role="alert">
          <div className="tli-errors-head">{errors.length === 1 ? 'Das lässt sich so nicht lesen:' : `${errors.length} Stellen lassen sich so nicht lesen:`}</div>
          <ul>
            {errors.slice(0, 50).map((e, i) => (
              <li key={i}>
                {e.n !== null && (
                  <span className="tli-error-at">
                    Eintrag {e.n}
                    {e.title && ` „${e.title}“`}:{' '}
                  </span>
                )}
                {e.text}
              </li>
            ))}
            {errors.length > 50 && <li>und {errors.length - 50} weitere</li>}
          </ul>
          <div className="muted">Es wurde nichts verändert.</div>
        </div>
      )}
    </>
  );
}

function Notes({ notes, missing }: { notes: string[]; missing: string[] }) {
  const all = missing.length
    ? [...notes, `${missing.length === 1 ? 'Ein Verweis findet' : `${missing.length} Verweise finden`} keine Seite und ${missing.length === 1 ? 'bleibt' : 'bleiben'} als Text stehen: ${missing.slice(0, 5).map((m) => `„${m}“`).join(', ')}${missing.length > 5 ? ' …' : ''}`]
    : notes;
  if (all.length === 0) return null;
  return (
    <ul className="tli-notes">
      {all.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  );
}

interface SectionProps {
  section: ImportSection;
  decisions: ImportDecisions;
  asked: Readonly<Record<string, AskedRow>>;
  folded: boolean;
  onFold: () => void;
  onTick: (ids: string[], on: boolean) => void;
  onAnswer: (row: ImportRow, choice: PageChoice) => void;
  onSide: (picks: readonly [string, string][], side: Side) => void;
}

function Section({ section: s, decisions, asked, folded, onFold, onTick, onAnswer, onSide }: SectionProps) {
  const [limit, setLimit] = useState(FIRST_ROWS);
  const state = groupCheck(s.rows, decisions.skip);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = state === 'some';
  }, [state]);
  const conflicts = s.key === 'conflict' ? s.rows.flatMap((r) => r.conflicts.map((c): [string, string] => [r.entry.id, c.key])) : [];
  const rest = s.rows.length - limit;
  return (
    <section className="tli-section">
      <div className="tli-section-head">
        {s.key !== 'same' && <input ref={box} type="checkbox" aria-label={`${s.title}: alle an oder aus`} checked={state === 'all'} onChange={() => onTick(s.rows.map((r) => r.entry.id), state !== 'all')} />}
        <button type="button" className="tli-fold" aria-expanded={!folded} onClick={onFold}>
          <span className="tli-section-title">{s.title}</span>
          <span className="tli-count">{s.rows.length.toLocaleString('de-DE')}</span>
          <span className="tli-section-note">{s.note}</span>
          <ChevronRight size={14} className={folded ? '' : 'open'} />
        </button>
        {conflicts.length > 1 && !folded && (
          <span className="tli-all">
            <button type="button" className="ghost-btn" onClick={() => onSide(conflicts, 'mine')}>
              Überall meins
            </button>
            <button type="button" className="ghost-btn" onClick={() => onSide(conflicts, 'file')}>
              Überall Datei
            </button>
          </span>
        )}
      </div>
      {!folded && (
        <>
          {s.rows.slice(0, limit).map((r) => (
            <Row
              key={r.entry.id}
              row={r}
              on={!decisions.skip?.has(r.entry.id)}
              asked={asked[r.entry.id]}
              choice={decisions.pages?.[r.entry.id]}
              sides={decisions.sides?.[r.entry.id]}
              onTick={onTick}
              onAnswer={onAnswer}
              onSide={onSide}
            />
          ))}
          {rest > 0 && (
            <button type="button" className="ghost-btn tli-more" onClick={() => setLimit(limit + 1000)}>
              {rest.toLocaleString('de-DE')} weitere zeigen
            </button>
          )}
        </>
      )}
    </section>
  );
}

interface RowProps {
  row: ImportRow;
  on: boolean;
  asked: AskedRow | undefined;
  choice: PageChoice | undefined;
  sides: Readonly<Record<string, Side>> | undefined;
  onTick: (ids: string[], on: boolean) => void;
  onAnswer: (row: ImportRow, choice: PageChoice) => void;
  onSide: (picks: readonly [string, string][], side: Side) => void;
}

const Row = memo(function Row({ row, on, asked, choice, sides, onTick, onAnswer, onSide }: RowProps) {
  const [openRow, setOpenRow] = useState(false);
  const { entry, changes, conflicts } = row;
  const question: AskedRow | null = asked ?? (row.problem !== null ? row : null);
  const expandable = changes.length > 0;
  // Wird eine importierte Seite nur umbenannt, steht der alte Name schon bei den Änderungen.
  const renamed = row.status === 'change' && changes.some((c) => c.key === 'pageTitle');
  const other = row.page && row.page.title !== entry.title && !renamed ? row.page.title : null;
  return (
    <div className={`tli-row${on ? '' : ' off'}`}>
      <div className="tli-line">
        {row.status !== 'same' ? (
          <input type="checkbox" aria-label={entry.title} checked={on} onChange={(e) => onTick([entry.id], e.target.checked)} />
        ) : (
          <span className="tli-nobox" />
        )}
        <button
          type="button"
          className={`tli-name${expandable ? ' can' : ''}`}
          aria-expanded={expandable ? openRow : undefined}
          onClick={() => (expandable ? setOpenRow(!openRow) : row.status !== 'same' && onTick([entry.id], !on))}
        >
          <span className="tli-title">{entry.title}</span>
          {other && question === null && <span className="tli-side">Seite „{other}“</span>}
          {entry.place && <span className="tli-side">{entry.place}</span>}
          {expandable && (
            <span className="tli-side tli-what">
              {changes.map((c) => c.label).join(', ')}
              <ChevronRight size={13} className={openRow ? 'open' : ''} />
            </span>
          )}
        </button>
        <span className="tli-when">{row.when}</span>
      </div>
      {row.hints.map((h) => (
        <div key={h} className="tli-hint">
          {h}
        </div>
      ))}
      {question && on && (
        <div className="tli-ask">
          <div className="tli-ask-text">{question.problem}</div>
          <div className="tli-options">
            {question.options.map((o) => (
              <Option key={o.id} title={o.title} text={optionText(o)} on={sameChoice(choice, { kind: 'page', id: o.id })} onPick={() => onAnswer(row, { kind: 'page', id: o.id })} />
            ))}
            {question.offers
              .filter((k) => k !== 'page')
              .map((k) => {
                const c: PageChoice = k === 'new' ? { kind: 'new' } : { kind: 'none' };
                return <Option key={k} title={ACTION_TEXT[k]} text="" on={sameChoice(choice, c)} onPick={() => onAnswer(row, c)} />;
              })}
          </div>
          {question.offers.includes('page') && question.options.length === 0 && (
            <div className="tli-pick">
              {choice?.kind === 'page' && row.page ? <Option title={row.page.title} text="" on onPick={() => undefined} /> : <PageSearch placeholder="Oder eine vorhandene Seite suchen …" onPick={(p) => onAnswer(row, { kind: 'page', id: p.id })} />}
            </div>
          )}
        </div>
      )}
      {on &&
        conflicts.map((c) => {
          const which = sides?.[c.key] ?? c.side;
          return (
            <div key={c.key} className="tli-versus">
              <span className="tli-versus-label">{c.label}</span>
              <Option title="Deins" text={c.mine || 'leer'} long on={which === 'mine'} onPick={() => onSide([[entry.id, c.key]], 'mine')} />
              <Option title="Datei" text={c.file || 'leer'} long on={which === 'file'} onPick={() => onSide([[entry.id, c.key]], 'file')} />
            </div>
          );
        })}
      {openRow &&
        changes.map((c) => (
          <div key={c.key} className="tli-diff">
            <span className="tli-versus-label">{c.label}</span>
            <div className="tli-old">{c.before || <span className="muted">leer</span>}</div>
            <div className="tli-new">{c.after || <span className="muted">leer</span>}</div>
          </div>
        ))}
    </div>
  );
});

function Option({ title, text, on, long = false, onPick }: { title: string; text: string; on: boolean; long?: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`tli-option${on ? ' on' : ''}${long ? ' long' : ''}`} onClick={onPick}>
      <span className="tli-option-title">{title}</span>
      {text && <span className="tli-option-text">{text}</span>}
    </button>
  );
}
