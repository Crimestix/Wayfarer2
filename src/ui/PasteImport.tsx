/**
 * „Aus Text übernehmen …“ (UI). Vertrag: docs/einfuege-import.md § 6.
 *
 * Fenster: zuerst das Einfügefeld (Strg+V; liest text/html und text/plain der Zwischenablage, baut mit DOMParser den
 * schlichten Baum), dann links die erkannten Einträge mit Art, Ziel und Hinweisen, rechts die Seite, wie sie wird.
 * Titel, Art, Ziel, Doppel-Wahl und Häkchen sind änderbar; „Anlegen“ = ein `ws.put` nur mit neuen Seiten, Meldung mit
 * „Zurücknehmen“ (Papierkorb) und – war das Regelwerk schon freigegeben – dem Hinweis aufs Neu-Freigeben. Gerechnet
 * wird in src/domain/paste*.ts; hier wird nur gezeigt und gewählt. Kein Speichern vor „Anlegen“, kein Netz.
 *
 * Großimport: statt einzufügen auch „Dateien wählen …“ / „Ordner wählen …“ oder Dateien auf das Feld ziehen
 * (gespeicherte Webseiten, Markdown, Text – siehe bulkFiles.ts und pasteBulk.ts). Ab BULK_VIEW_FROM Einträgen steht über
 * der Liste die Sammelzeile, die Liste zeigt zuerst „Bitte prüfen“ und den Rest eingeklappt nach Art.
 */
import { ChevronLeft, CircleAlert, CornerLeftUp, Info } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BlockData } from '../domain/blocks';
import { keyLabel } from '../domain/keys';
import type { LevelCell, Levels } from '../domain/levels';
import { makeId } from '../domain/pages';
import { ancestors } from '../domain/tree';
import {
  BULK_VIEW_FROM, basketAdd, type BulkFile, bulkDefaultChoices, bulkEntries, bulkSummary, bulkSummaryText, type BulkSummary, pasteDefaultChoices,
} from '../domain/pasteBulk';
import { pasteEntries } from '../domain/pasteEntries';
import { buildPasteContext, entriesToPages } from '../domain/pastePages';
import { pasteParseClip } from '../domain/pasteParse';
import { planPasteImport, undoPasteImport } from '../domain/pastePlan';
import { PASTE_KIND_NAMES, PASTE_KINDS, type InferredField, type PasteChoice, type PasteDraftSet, type PasteEntry, type PasteKind, type PageDraft } from '../domain/pasteTypes';
import {
  chosenDuplicate, chosenTarget, chosenTitle, joinInList, parseTargetKey, pasteCountText, pasteNoticeText, pasteTwins, retypeInList, targetCandidates,
  subclassCount, targetChoices, targetForAllSubclasses, targetKey, willCreate, type PasteChoices,
} from '../domain/pasteView';
import type { RuleBlock } from '../domain/ruleBlocks';
import type { DocNode, ShelfArea } from '../domain/types';
import { flushEditors } from '../editor/flush';
import { RuleBlockView } from '../editor/RuleBlock';
import { StaticDoc } from '../editor/StaticDoc';
import { StatsBlock } from '../editor/StatsBlock';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { Open5ePicker } from './Open5eImport';
import { pickRuleFiles, pickRuleFolder, readDropped, readFileList, toBulkFiles, type RawTextFiles } from './bulkFiles';
import { clipboardTree, readClipboard } from './pasteClipboard';
import { isTauri } from '../storage/tauriStore';
import { usePlayerLink } from './playerLink';

export interface PasteImportProps {
  onClose: () => void;
  /** Vorschlag für das Ziel, wenn aus dem Rechtsklick auf eine Seite geöffnet (Bereich und Elternseite). */
  near?: { area: ShelfArea; parentId: string | null };
  /** Schon eingefügter Inhalt (Hinweis beim Einfügen in eine leere Seite). */
  initial?: { html: string | null; text: string };
  /** Öffnet „Spieler am Tisch“ (für „Regelwerk neu freigeben“ nach dem Anlegen). */
  onOpenPlayers?: () => void;
}

const OTHER = '__other__';

/** Was ein Großimport aus Dateien zusätzlich weiß: Herkunft je Eintrag, Dateien ohne Inhalt, Übersprungenes. */
interface BulkInfo {
  fileOf: Record<string, string>;
  /** Dateien, in denen nichts gefunden wurde. */
  emptyFiles: string[];
  skipped: string[];
  fileCount: number;
}

/** Eine Gruppe der Liste im Großimport. */
interface ListGroup {
  id: string;
  label: string;
  keys: string[];
}

function listGroups(summary: BulkSummary): ListGroup[] {
  const groups: ListGroup[] = [];
  if (summary.review.length) groups.push({ id: 'review', label: 'Bitte prüfen', keys: summary.review });
  for (const k of PASTE_KINDS) {
    const keys = summary.byKind[k];
    if (keys.length) groups.push({ id: k, label: k === 'page' ? 'Seiten' : PASTE_KIND_GROUP[k], keys });
  }
  return groups;
}

const PASTE_KIND_GROUP: Record<PasteKind, string> = {
  class: 'Klassen', subclass: 'Unterklassen', species: 'Spezies', background: 'Hintergründe', feat: 'Talente', spell: 'Zauber', item: 'Gegenstände', page: 'Seiten',
};

function parseClip(clip: { html: string | null; text: string }): PasteEntry[] {
  return pasteEntries(pasteParseClip(clipboardTree(clip.html), clip.text));
}

export function PasteImportDialog({ onClose, near, initial, onOpenPlayers }: PasteImportProps) {
  const app = useApp();
  const ws = useWorkspace();
  const { state: link } = usePlayerLink(ws);
  const [entries, setEntries] = useState<PasteEntry[]>(() => (initial ? parseClip(initial) : []));
  const [choices, setChoices] = useState<PasteChoices>({});
  const [typed, setTyped] = useState('');
  const [empty, setEmpty] = useState(false);
  const [selKey, setSelKey] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  /** Zusammengelegt oder Art umgestellt (eigene Arbeit, die „Anderen Text einfügen“ verwerfen würde). */
  const [edited, setEdited] = useState(false);
  /** Rückfrage vor „Anderen Text einfügen“. */
  const [askAgain, setAskAgain] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Großimport aus Dateien (sonst null). */
  const [bulk, setBulk] = useState<BulkInfo | null>(null);
  /** Fortschritt beim Lesen vieler Dateien. */
  const [loading, setLoading] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  /** Auswahl „Aus Open5e …“ offen. */
  const [open5e, setOpen5e] = useState(false);
  /** Eingeklappte Gruppen der Liste (Großimport). */
  const [ownCollapsed, setCollapsed] = useState<ReadonlySet<string> | null>(null);
  /** Sammelkorb: Herkunft je Eintrag („Einfügung 2“), sobald mehr als einmal eingefügt wurde. */
  const [originOf, setOriginOf] = useState<Record<string, string>>({});
  /** Feld „Weiteren Text dazulegen“ offen. */
  const [adding, setAdding] = useState(false);
  /** Die letzte Einfügung in den Korb brachte nichts. */
  const [addEmpty, setAddEmpty] = useState(false);
  const addField = useRef<HTMLTextAreaElement>(null);

  const reviewing = entries.length > 0;

  // Entwürfe: neu bei jeder Änderung der Einträge (Art umstellen, zusammenlegen). Vorhandene Seiten werden nur gelesen.
  const sets = useMemo<PasteDraftSet[]>(() => {
    const ctx = buildPasteContext(ws.all(), makeId, Date.now(), near);
    return entriesToPages(entries, ctx);
  }, [entries, ws, near]);
  const plan = useMemo(() => planPasteImport(sets, choices, ws.all(), 0), [sets, choices, ws]);
  const twins = useMemo(() => pasteTwins(sets, choices, ws.all()), [sets, choices, ws]);
  const big = sets.length >= BULK_VIEW_FROM;
  const summary = useMemo(() => (big ? bulkSummary(sets, choices, ws.all()) : null), [big, sets, choices, ws]);
  const groups = useMemo(() => (summary ? listGroups(summary) : null), [summary]);
  // Vorgabe: gibt es etwas zu prüfen, sind die Arten darunter eingeklappt; sonst ist alles offen.
  const collapsed: ReadonlySet<string> = ownCollapsed ?? new Set(summary?.review.length ? PASTE_KINDS : []);

  const selIndex = Math.max(0, sets.findIndex((s) => s.entryKey === selKey));
  const sel = sets[selIndex];
  const selEntry = entries[selIndex];

  // Fokus: Einfügefeld, bzw. nach dem Erkennen die Liste der Einträge (Pfeiltasten wirken sofort).
  useEffect(() => {
    if (!reviewing) field.current?.focus();
    else list.current?.focus();
  }, [reviewing]);

  const take = (clip: { html: string | null; text: string }) => {
    const list = parseClip(clip);
    setBulk(null);
    setCollapsed(null);
    setOriginOf({});
    setAdding(false);
    setAddEmpty(false);
    setEmpty(list.length === 0);
    setEntries(list);
    setChoices(pasteDefaultChoices(list.map((e) => e.key), list, [], {}, ws.all(), false));
    setSelKey(list[0]?.key ?? null);
    setDraftId(null);
    setPicking(false);
    setEdited(false);
    setAskAgain(false);
  };

  /** Viele Dateien auf einmal: lesen, gliedern, Vorbelegung (lose Seiten und Doppel im selben Rutsch abgewählt). */
  const takeFiles = async (raw: RawTextFiles | null) => {
    if (!raw) return;
    if (!raw.files.length) {
      setBulk({ fileOf: {}, emptyFiles: [], skipped: raw.skipped, fileCount: 0 });
      setEmpty(true);
      return;
    }
    setLoading(`Lese 0 von ${raw.files.length.toLocaleString('de-DE')} Dateien …`);
    try {
      const files = await toBulkFiles(raw.files, (done, total) => setLoading(`Lese ${done.toLocaleString('de-DE')} von ${total.toLocaleString('de-DE')} Dateien …`));
      await takeBulk(files, raw.skipped);
    } finally {
      setLoading(null);
    }
  };

  /** Gegliederte Dateien (aus Dateien oder aus Open5e) → Einträge und Vorbelegung. */
  const takeBulk = async (files: BulkFile[], skipped: string[]) => {
    setOpen5e(false);
    try {
      setLoading('Erkenne Einträge …');
      await new Promise((r) => setTimeout(r, 0));
      const r = bulkEntries(files);
      const pages = ws.all();
      const firstSets = entriesToPages(r.entries, buildPasteContext(pages, makeId, Date.now(), near));
      const defaults = bulkDefaultChoices(r.entries, firstSets, pages);
      const firstReview = r.entries.length >= BULK_VIEW_FROM ? bulkSummary(firstSets, defaults, pages).review[0] : undefined;
      setBulk({ fileOf: r.fileOf, emptyFiles: r.files.filter((f) => f.entries === 0).map((f) => f.name), skipped, fileCount: files.length });
      setEmpty(r.entries.length === 0);
      setEntries(r.entries);
      setChoices(defaults);
      setSelKey(firstReview ?? r.entries[0]?.key ?? null);
      setDraftId(null);
      setPicking(false);
      setEdited(false);
      setAskAgain(false);
      setCollapsed(null);
    } finally {
      setLoading(null);
    }
  };

  /** Sammelkorb: weiteren eingefügten Text hinten anhängen; Wahlen und Zusammenlegungen bleiben. */
  const addClip = (clip: { html: string | null; text: string }) => {
    const fresh = parseClip(clip);
    setAdding(false);
    setAddEmpty(fresh.length === 0);
    if (!fresh.length) return;
    const r = basketAdd(entries, originOf, fresh, bulk?.fileOf);
    const pages = ws.all();
    const nextSets = entriesToPages(r.entries, buildPasteContext(pages, makeId, Date.now(), near));
    setEntries(r.entries);
    setOriginOf(r.originOf);
    setChoices((c) => pasteDefaultChoices(r.added, r.entries, nextSets, c, pages, true));
    setSelKey(r.added[0] ?? selKey);
    setDraftId(null);
    setPicking(false);
    setEdited(true);
  };

  const again = () => {
    setOriginOf({});
    setAdding(false);
    setAddEmpty(false);
    setBulk(null);
    setCollapsed(null);
    setEntries([]);
    setChoices({});
    setTyped('');
    setEmpty(false);
    setEdited(false);
    setAskAgain(false);
  };

  const setChoice = (key: string, patch: Partial<PasteChoice>) => setChoices((c) => ({ ...c, [key]: { ...c[key], ...patch } }));

  const select = (key: string) => {
    setSelKey(key);
    setDraftId(null);
    setPicking(false);
  };

  const create = () => {
    flushEditors();
    const now = Date.now();
    const done = planPasteImport(sets, choices, ws.all(), now);
    if (!done.pages.length) return;
    // Ein Schritt: nur neue Seiten.
    ws.put(done.pages, { immediate: true });
    const created = new Set(done.created);
    // Elternseiten samt ihren Vorfahren aufklappen, damit die neuen Seiten im Baum sichtbar sind.
    const tree = ws.tree();
    const parents = done.pages.map((p) => p.parentId).filter((id): id is string => id !== null && !created.has(id));
    app.expand([...new Set(parents.flatMap((id) => [id, ...ancestors(tree, id).map((a) => a.id)]))]);
    const released = link.savedRules !== null || Boolean(link.rules);
    const { text, release } = pasteNoticeText(done, released);
    app.notify({
      text,
      undo: () => {
        flushEditors();
        ws.put(undoPasteImport(done.created, (id) => ws.get(id), Date.now()), { immediate: true });
      },
      undone: () => 'Zurückgenommen – die neuen Seiten liegen im Papierkorb.',
      ...(release && onOpenPlayers ? { action: { label: 'Spieler am Tisch …', run: onOpenPlayers } } : {}),
    });
    onClose();
  };

  useEffect(() => {
    if (adding) addField.current?.focus();
  }, [adding]);

  const width = Math.min(1120, Math.max(560, window.innerWidth - 48));

  return (
    <Dialog title="Aus Text übernehmen" onClose={onClose} width={reviewing ? width : 620} dirty={reviewing || typed.trim() !== ''}>
      <div
        className={`paste-import${reviewing ? ' is-review' : ''}`}
        onPaste={(e) => {
          // Im Prüf-Fenster legt Strg+V weiteren Text in den Korb – nicht, wenn gerade in ein Feld geschrieben wird.
          if (!reviewing || askAgain) return;
          const t = e.target;
          if (t !== addField.current && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) return;
          const clip = readClipboard(e.clipboardData);
          if (clip.html === null && clip.text.trim() === '') return;
          e.preventDefault();
          addClip(clip);
        }}
      >
        {reviewing && initial && (
          <p className="dialog-text muted paste-import-note">Der eingefügte Text bleibt auf der Seite stehen, wie er ist – hier entstehen nur neue Seiten dazu.</p>
        )}
        {!reviewing ? (
          <>
            <p className="dialog-text">
              Text auf einer Regel-Webseite oder in einem PDF markieren, kopieren und hier einfügen. Weltwerk erkennt Klassen, Unterklassen, Spezies, Hintergründe,
              Talente, Zauber und Gegenstände – auch mehrere hintereinander – und legt daraus neue Seiten an. Vor dem Anlegen lässt sich alles ändern; vorhandene Seiten
              bleiben, wie sie sind.
            </p>
            <textarea
              ref={field}
              className={`input paste-import-field${open5e ? ' is-small' : ''}`}
              placeholder={`Hier einfügen (${keyLabel('Strg+V')})`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                setDragOver(false);
                if (!e.dataTransfer.files.length) return;
                e.preventDefault();
                void readDropped(e.dataTransfer).then(takeFiles);
              }}
              onPaste={(e) => {
                const clip = readClipboard(e.clipboardData);
                if (clip.html === null && clip.text.trim() === '') return;
                e.preventDefault();
                setTyped(clip.text);
                take(clip);
              }}
            />
            <p className="dialog-text muted paste-import-guide">
              Ganze Kapitel: die Kapitelseiten im Browser mit {keyLabel('Strg+S')} in einen Ordner speichern, dann „Ordner wählen …“. Oder mehrere Stellen
              nacheinander einfügen – im nächsten Schritt legt {keyLabel('Strg+V')} weiteren Text dazu. Was es in der Kampagne schon gibt (auch aus dem SRD),
              wird übersprungen.
            </p>
            <div className={`paste-import-files${dragOver ? ' is-over' : ''}`}>
              <span className="muted">Oder viele auf einmal: gespeicherte Webseiten ({keyLabel('Strg+S')}), Markdown (z. B. ein Obsidian-Ordner) oder Textdateien – auch hierher ziehen.</span>
              <span className="paste-import-files-buttons">
                {isTauri() ? (
                  <>
                    <button type="button" className="btn" disabled={loading !== null} onClick={() => void pickRuleFiles().then(takeFiles)}>
                      Dateien wählen …
                    </button>
                    <button type="button" className="btn" disabled={loading !== null} onClick={() => void pickRuleFolder().then(takeFiles)}>
                      Ordner wählen …
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn" disabled={loading !== null} onClick={() => fileInput.current?.click()}>
                    Dateien wählen …
                  </button>
                )}
                <button type="button" className={`btn${open5e ? ' active' : ''}`} disabled={loading !== null} onClick={() => setOpen5e((v) => !v)}>
                  Aus Open5e …
                </button>
              </span>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept=".html,.htm,.md,.markdown,.txt"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files?.length) void readFileList(files).then(takeFiles);
                  e.target.value = '';
                }}
              />
            </div>
            {open5e && <Open5ePicker busy={loading !== null} onLoaded={(files, skipped) => void takeBulk(files, skipped)} onProgress={setLoading} />}
            {loading && <p className="dialog-text muted paste-import-empty">{loading}</p>}
            {empty && !loading && (
              <p className="dialog-text muted paste-import-empty">
                {bulk ? 'In den Dateien war kein Text zu finden.' : 'Darin war kein Text zu finden.'}
                {bulk?.skipped.length ? ` Übersprungen: ${bulk.skipped.join(', ')}.` : ''}
              </p>
            )}
          </>
        ) : (
          sel &&
          selEntry && (
            <>
            {summary && (
              <div className="paste-import-summary">
                <span>{bulkSummaryText(summary)}</span>
                {bulk && (bulk.emptyFiles.length > 0 || bulk.skipped.length > 0) && (
                  <span className="muted" title={[...bulk.emptyFiles.map((f) => `${f} (nichts gefunden)`), ...bulk.skipped].join('\n')}>
                    {bulk.fileCount.toLocaleString('de-DE')} Dateien gelesen
                    {bulk.emptyFiles.length ? ` · ${bulk.emptyFiles.length} ohne Einträge` : ''}
                    {bulk.skipped.length ? ` · ${bulk.skipped.length} übersprungen` : ''}
                  </span>
                )}
              </div>
            )}
            {(adding || addEmpty) && (
              <div className="paste-import-add">
                {adding && (
                  <textarea
                    ref={addField}
                    className="input paste-import-add-field"
                    placeholder={`Weiteren Text hier einfügen (${keyLabel('Strg+V')}) – er kommt zu den Einträgen dazu`}
                    value=""
                    onChange={() => undefined}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setAdding(false);
                      }
                    }}
                  />
                )}
                {addEmpty && !adding && <span className="muted">Darin war kein Text zu finden – nichts dazugelegt.</span>}
              </div>
            )}
            <div className="paste-import-body">
              <EntryList
                listRef={list}
                sets={sets}
                choices={choices}
                selIndex={selIndex}
                onSelect={select}
                onInclude={(key, include) => setChoice(key, { include })}
                groups={groups}
                collapsed={collapsed}
                onToggleGroup={(id) =>
                  setCollapsed(() => {
                    const next = new Set(collapsed);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                fileOf={bulk?.fileOf}
                originOf={new Set(Object.values(originOf)).size > 1 ? originOf : undefined}
              />
              <div className="paste-import-detail">
                <EntryEdit
                  set={sel}
                  entry={selEntry}
                  index={selIndex}
                  choice={choices[sel.entryKey]}
                  picking={picking}
                  onPicking={setPicking}
                  onChoice={(patch) => setChoice(sel.entryKey, patch)}
                  twin={twins[sel.entryKey]}
                  onAllSubclasses={
                    sel.kind === 'subclass' && subclassCount(sets, sel.entryKey) > 1
                      ? () => setChoices((c) => targetForAllSubclasses(sets, c, sel.entryKey, ws.all()))
                      : undefined
                  }
                  onRetype={(kind) => {
                    const r = retypeInList(entries, choices, sel.entryKey, kind);
                    setEntries(r.entries);
                    setChoices(r.choices);
                    setDraftId(null);
                    setEdited(true);
                  }}
                  onJoin={() => {
                    const r = joinInList(entries, choices, selIndex);
                    setEntries(r.entries);
                    setChoices(r.choices);
                    setSelKey(r.entries[selIndex - 1]?.key ?? null);
                    setDraftId(null);
                    setEdited(true);
                  }}
                />
                {picking ? (
                  <TargetPicker
                    onPick={(target) => {
                      setChoice(sel.entryKey, { target });
                      setPicking(false);
                    }}
                    onCancel={() => setPicking(false)}
                  />
                ) : (
                  <DraftPreview set={sel} title={chosenTitle(sel, choices[sel.entryKey])} draftId={draftId} onDraft={setDraftId} />
                )}
              </div>
            </div>
            </>
          )
        )}
      </div>
      <div className="dialog-actions paste-import-actions">
        {reviewing && askAgain ? (
          <>
            <span className="paste-import-ask">Erkannte Einträge und deine Änderungen verwerfen?</span>
            <button type="button" className="btn" autoFocus onClick={() => setAskAgain(false)}>
              Zurück
            </button>
            <button type="button" className="btn danger" onClick={again}>
              Verwerfen
            </button>
          </>
        ) : reviewing ? (
          <>
            <button type="button" className={`btn${adding ? ' active' : ''}`} onClick={() => setAdding((v) => !v)}>
              Weiteren Text dazulegen ({keyLabel('Strg+V')})
            </button>
            <button
              type="button"
              className="btn paste-import-again"
              onClick={() => (edited || Object.keys(choices).length > 0 ? setAskAgain(true) : again())}
            >
              {bulk ? 'Andere Dateien wählen' : 'Anderen Text einfügen'}
            </button>
            <span className="paste-import-count muted">{pasteCountText(plan)}</span>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" disabled={plan.pages.length === 0} onClick={create}>
              Anlegen
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" className="btn primary" disabled={typed.trim() === '' || loading !== null} onClick={() => take({ html: null, text: typed })}>
              Erkennen
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Liste links

function EntryList(props: {
  listRef: RefObject<HTMLDivElement | null>;
  sets: readonly PasteDraftSet[];
  choices: PasteChoices;
  selIndex: number;
  onSelect: (key: string) => void;
  onInclude: (key: string, include: boolean) => void;
  /** Großimport: Gruppen („Bitte prüfen“, dann nach Art), einklappbar. Ohne: eine schlichte Liste. */
  groups?: ListGroup[] | null;
  collapsed?: ReadonlySet<string>;
  onToggleGroup?: (id: string) => void;
  /** Herkunft je Eintrag (Dateiname) beim Großimport. */
  fileOf?: Record<string, string> | undefined;
  /** Herkunft je Eintrag im Sammelkorb („Einfügung 2“); nur, wenn mehr als einmal eingefügt wurde. */
  originOf?: Record<string, string> | undefined;
}) {
  const ws = useWorkspace();
  const pages = ws.all();
  const { sets, choices, selIndex, onSelect, groups, collapsed } = props;
  const byKey = new Map(sets.map((s) => [s.entryKey, s]));
  const visible: string[] = groups ? groups.flatMap((g) => (collapsed?.has(g.id) ? [] : g.keys)) : sets.map((s) => s.entryKey);
  const selKey = sets[selIndex]?.entryKey;
  return (
    <div
      ref={props.listRef}
      className="paste-import-list"
      role="listbox"
      aria-label="Erkannte Einträge"
      tabIndex={0}
      onKeyDown={(e) => {
        // Leertaste: Häkchen der gewählten Zeile umschalten.
        if (e.key === ' ' && e.target === e.currentTarget) {
          const cur = sets[selIndex];
          if (!cur) return;
          e.preventDefault();
          props.onInclude(cur.entryKey, choices[cur.entryKey]?.include === false);
          return;
        }
        const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        const at = selKey === undefined ? -1 : visible.indexOf(selKey);
        const next = visible[at < 0 ? 0 : at + step];
        if (step === 0 || next === undefined) return;
        e.preventDefault();
        onSelect(next);
      }}
    >
      <div className="paste-import-list-head muted">{sets.length === 1 ? '1 Eintrag erkannt' : `${sets.length.toLocaleString('de-DE')} Einträge erkannt`}</div>
      {groups
        ? groups.map((g) => {
            const open = !collapsed?.has(g.id);
            return (
              <Fragment key={g.id}>
                <button type="button" className={`paste-group${g.id === 'review' ? ' is-review' : ''}`} aria-expanded={open} onClick={() => props.onToggleGroup?.(g.id)}>
                  <ChevronLeft size={13} className={open ? 'is-open' : ''} />
                  <span>{g.label}</span>
                  <span className="muted">{g.keys.length.toLocaleString('de-DE')}</span>
                </button>
                {open && g.keys.map((k) => byKey.get(k)).map((set) => set && row(set))}
              </Fragment>
            );
          })
        : sets.map((set) => row(set))}
    </div>
  );

  function row(set: PasteDraftSet) {
        const i = sets.indexOf(set);
        const choice = choices[set.entryKey];
        const on = willCreate(set, choice, pages);
        const dup = chosenDuplicate(set, choice, pages);
        const hints = set.hints.filter((h) => h.code !== 'duplicate');
        const top = set.drafts[0];
        const subs = set.drafts.length - 1;
        return (
          <div
            key={set.entryKey}
            role="option"
            aria-selected={i === selIndex}
            className={`paste-row${i === selIndex ? ' active' : ''}${on ? '' : ' off'}`}
            onClick={() => onSelect(set.entryKey)}
          >
            <input
              type="checkbox"
              tabIndex={-1}
              checked={choice?.include !== false}
              title={choice?.include === false ? 'Wird nicht angelegt' : 'Wird angelegt'}
              aria-label="Anlegen"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => props.onInclude(set.entryKey, e.target.checked)}
            />
            <PageIcon name={top?.icon ?? 'file-text'} size={15} />
            <span className="paste-row-main">
              <span className="paste-row-title">{chosenTitle(set, choice) || 'Ohne Titel'}</span>
              <span className="paste-row-meta">
                {PASTE_KIND_NAMES[set.kind]}
                {subs > 0 ? ` mit ${subs} ${subs === 1 ? 'Merkmal' : 'Merkmalen'}` : ''} · {chosenTarget(set, choice, pages).label}
              </span>
              {props.fileOf?.[set.entryKey] && <span className="paste-row-meta">aus {props.fileOf[set.entryKey]}</span>}
              {props.originOf?.[set.entryKey] && <span className="paste-row-meta">{props.originOf[set.entryKey]}</span>}
              {dup && (
                <span className="paste-row-hint is-dup">
                  {choice?.onDuplicate === 'new' ? 'Gibt es schon – wird als neue Seite angelegt' : 'Gibt es schon – wird übersprungen'}
                </span>
              )}
              {hints.length > 0 && (
                <span className="paste-row-hint">
                  {hints[0]?.text}
                  {hints.length > 1 ? ` (+${hints.length - 1})` : ''}
                </span>
              )}
            </span>
          </div>
        );
  }
}

// ---------------------------------------------------------------- Kopf rechts: Titel, Art, Ziel, Doppel, Hinweise

function EntryEdit(props: {
  set: PasteDraftSet;
  entry: PasteEntry;
  index: number;
  choice: PasteChoice | undefined;
  picking: boolean;
  onPicking: (v: boolean) => void;
  onChoice: (patch: Partial<PasteChoice>) => void;
  /** Titel eines früheren Eintrags dieses Einfügens mit gleichem Titel im gleichen Bereich. */
  twin: string | undefined;
  onRetype: (kind: PasteKind) => void;
  onJoin: () => void;
  /** Mehrere Unterklassen: dieses Ziel für alle übernehmen (sonst fehlt der Knopf). */
  onAllSubclasses?: (() => void) | undefined;
}) {
  const ws = useWorkspace();
  const pages = ws.all();
  const { set, entry, choice } = props;
  const target = chosenTarget(set, choice, pages);
  const options = targetChoices(set, choice, pages);
  const hints = set.hints.filter((h) => h.code !== 'duplicate');
  const dup = chosenDuplicate(set, choice, pages);
  return (
    <div className="paste-edit">
      <div className="paste-edit-grid">
        <label className="paste-edit-field wide">
          <span className="muted">Titel</span>
          <input
            className="input small"
            value={choice?.title ?? set.drafts[0]?.title ?? ''}
            placeholder={set.drafts[0]?.title || 'Ohne Titel'}
            onChange={(e) => props.onChoice({ title: e.target.value })}
          />
        </label>
        <label className="paste-edit-field">
          <span className="muted">Art</span>
          <select className="input small" value={entry.kind} onChange={(e) => {
              const kind = PASTE_KINDS.find((k) => k === e.target.value);
              if (kind) props.onRetype(kind);
            }}>
            {PASTE_KINDS.map((k) => (
              <option key={k} value={k}>
                {PASTE_KIND_NAMES[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="paste-edit-field wide">
          <span className="muted">Ziel</span>
          <select
            className="input small"
            value={props.picking ? OTHER : targetKey(target)}
            onChange={(e) => {
              if (e.target.value === OTHER) return props.onPicking(true);
              const t = parseTargetKey(e.target.value);
              if (t) props.onChoice({ target: t });
              props.onPicking(false);
            }}
          >
            {options.map((t) => (
              <option key={targetKey(t)} value={targetKey(t)}>
                {t.label}
              </option>
            ))}
            <option value={OTHER}>Andere Stelle …</option>
          </select>
        </label>
      </div>
      {props.onAllSubclasses && (
        <button type="button" className="section-text-btn paste-all-subs" onClick={props.onAllSubclasses}>
          Für alle Unterklassen übernehmen
        </button>
      )}
      {dup && (
        <div className="paste-dup">
          <span>
            Gibt es schon: {dup.where} › {dup.title}
          </span>
          <span className="paste-seg" role="radiogroup" aria-label="Bei gleichem Titel">
            <button type="button" role="radio" aria-checked={choice?.onDuplicate !== 'new'} className={choice?.onDuplicate !== 'new' ? 'on' : ''} onClick={() => props.onChoice({ onDuplicate: 'skip' })}>
              Überspringen
            </button>
            <button type="button" role="radio" aria-checked={choice?.onDuplicate === 'new'} className={choice?.onDuplicate === 'new' ? 'on' : ''} onClick={() => props.onChoice({ onDuplicate: 'new' })}>
              Als neue Seite
            </button>
          </span>
        </div>
      )}
      {(hints.length > 0 || props.twin !== undefined) && (
        <ul className="paste-hints">
          {props.twin !== undefined && (
            <li>
              <Info size={13} />
              <span>„{props.twin}“ steht weiter oben schon einmal – beide werden angelegt, falls nicht abgewählt.</span>
            </li>
          )}
          {hints.map((h, i) => (
            <li key={`${h.code}-${i}`}>
              <Info size={13} />
              <span>
                {h.text}
                {h.at ? <span className="muted"> ({h.at})</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {props.index > 0 && (
        <button type="button" className="section-text-btn paste-join" onClick={props.onJoin}>
          Mit vorherigem zusammenlegen
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- „Andere Stelle …“

function TargetPicker({ onPick, onCancel }: { onPick: (t: { area: ShelfArea; parentId: string | null }) => void; onCancel: () => void }) {
  const ws = useWorkspace();
  const [q, setQ] = useState('');
  const list = useMemo(() => targetCandidates(ws.all(), q), [ws, q]);
  return (
    <div className="paste-picker">
      <div className="paste-picker-head">
        <input
          autoFocus
          className="input small"
          placeholder="Seite suchen – die neue Seite kommt darunter …"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            // Esc schließt nur die Suche, nicht das ganze Fenster.
            e.preventDefault();
            e.nativeEvent.stopImmediatePropagation();
            onCancel();
          }}
        />
        <button type="button" className="btn" onClick={onCancel}>
          Zurück
        </button>
      </div>
      <div className="pick-list">
        {list.map((t) => (
          <button key={targetKey(t)} type="button" className="pick-row" onClick={() => onPick({ area: t.area, parentId: t.parentId })}>
            {t.parentId === null ? <CornerLeftUp size={15} /> : <PageIcon name={ws.get(t.parentId)?.icon ?? 'file-text'} size={15} />}
            <span>{t.parentId === null ? `Oben in „${t.label}“` : (ws.get(t.parentId)?.title ?? t.label)}</span>
            {t.parentId !== null && <span className="pick-path">{t.label}</span>}
          </button>
        ))}
        {list.length === 0 && <p className="dialog-text muted">Nichts gefunden.</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Vorschau rechts

function DraftPreview({ set, title, draftId, onDraft }: { set: PasteDraftSet; title: string; draftId: string | null; onDraft: (id: string | null) => void }) {
  const top = set.drafts[0];
  const draft = (draftId ? set.drafts.find((d) => d.id === draftId) : undefined) ?? top;
  const notes = useMemo(() => ruleNotes(set), [set]);
  if (!draft || !top) return null;
  const isTop = draft === top;
  const subs = set.drafts.filter((d) => d.parentDraft === top.id);
  const fields = draft.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows : []));
  return (
    <div className="paste-preview">
      <div className="paste-preview-label muted">
        {isTop ? (
          'So wird die Seite'
        ) : (
          <button type="button" className="section-text-btn" onClick={() => onDraft(null)}>
            <ChevronLeft size={13} /> {title || 'Ohne Titel'}
          </button>
        )}
      </div>
      <div className="paste-page">
        <div className="paste-page-main">
          <h1 className="paste-page-title">
            <PageIcon name={draft.icon} size={20} /> {isTop ? title || 'Ohne Titel' : draft.title}
          </h1>
          <div className="prose paste-prose">
            <PreviewNodes nodes={draft.content.content ?? []} notes={notes} />
          </div>
          {isTop && subs.length > 0 && (
            <div className="paste-subs">
              <div className="paste-subs-head muted">Unterseiten ({subs.length})</div>
              {subs.map((d) => (
                <button key={d.id} type="button" className="pick-row" onClick={() => onDraft(d.id)}>
                  <PageIcon name={d.icon} size={15} />
                  <span>{d.title}</span>
                  <span className="pick-path">{levelOf(d)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {fields.length > 0 && (
          <aside className="paste-page-side">
            <div className="muted">Seitenleiste</div>
            <dl>
              {fields.map((r) => (
                <Fragment key={r.id}>
                  <dt>{r.name}</dt>
                  <dd>{r.value}</dd>
                </Fragment>
              ))}
            </dl>
          </aside>
        )}
      </div>
    </div>
  );
}

/** Stufe eines Merkmal-Entwurfs zur Anzeige (aus der Reihenfolge Stufe·100 + Index). */
const levelOf = (d: PageDraft): string => {
  const lvl = Math.floor(d.order / 100);
  return lvl > 0 ? `Stufe ${lvl}` : '';
};

/** Unsicher erkannte Felder je Regelbaustein (gleiches Objekt wie im Entwurf). */
function ruleNotes(set: PasteDraftSet): Map<RuleBlock, InferredField[]> {
  const m = new Map<RuleBlock, InferredField[]>();
  const inf = set.inference;
  if (inf.head) m.set(inf.head.rule, inf.head.fields.filter((f) => f.sure === 'unsure'));
  for (const p of inf.parts) m.set(p.rule.rule, p.rule.fields.filter((f) => f.sure === 'unsure'));
  return m;
}

const isBlockData = (x: unknown): x is BlockData => typeof x === 'object' && x !== null && typeof (x as { kind?: unknown }).kind === 'string' && typeof (x as { id?: unknown }).id === 'string';

/** Text der Seite nur zum Lesen: Absätze wie StaticDoc, dazu Tabellen und die Bausteine (Werte, Regel, Stufen). */
function PreviewNodes({ nodes, notes }: { nodes: readonly DocNode[]; notes: Map<RuleBlock, InferredField[]> }) {
  const out: ReactNode[] = [];
  let run: DocNode[] = [];
  const flush = () => {
    if (run.length) out.push(<StaticDoc key={`t${out.length}`} nodes={run} />);
    run = [];
  };
  nodes.forEach((n, i) => {
    if (n.type === 'wwBlock' || n.type === 'table') {
      flush();
      out.push(<PreviewBlock key={`b${i}`} node={n} notes={notes} />);
    } else if (!(n.type === 'paragraph' && !n.content?.length)) run.push(n);
  });
  flush();
  return <>{out}</>;
}

function PreviewBlock({ node, notes }: { node: DocNode; notes: Map<RuleBlock, InferredField[]> }) {
  if (node.type === 'table') {
    return (
      <table className="paste-table">
        <tbody>
          {(node.content ?? []).map((row, r) => (
            <tr key={r}>
              {(row.content ?? []).map((c, k) =>
                c.type === 'tableHeader' ? (
                  <th key={k}>
                    <StaticDoc nodes={c.content ?? []} />
                  </th>
                ) : (
                  <td key={k}>
                    <StaticDoc nodes={c.content ?? []} />
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const data = node.attrs?.['data'];
  if (!isBlockData(data)) return null;
  if (data.kind === 'rule') {
    const unsure = notes.get(data.rule) ?? [];
    return (
      <div className="paste-block">
        <RuleBlockView data={data} />
        {unsure.map((f, i) => (
          <small key={i} className="paste-unsure">
            <CircleAlert size={12} /> {f.label} unsicher{f.quote ? ` – „${f.quote}“` : ''}
          </small>
        ))}
      </div>
    );
  }
  if (data.kind === 'stats') {
    return (
      <div className="paste-block">
        <StatsBlock stats={data.stats} pageId={null} blockId={data.id} />
      </div>
    );
  }
  if (data.kind === 'levels') return <LevelsPreview levels={data.levels} />;
  return null;
}

const cellText = (c: LevelCell | undefined): string =>
  c === undefined ? '' : Array.isArray(c) ? c.map((l) => l.label).join(', ') : typeof c === 'number' ? c.toLocaleString('de-DE') : c;

/** Stufen-Block als schlichte Tabelle (Verweise auf Merkmale zeigen ihren Namen – die Seiten entstehen erst). */
function LevelsPreview({ levels }: { levels: Levels }) {
  const rows = levels.rows.filter((r) => r.level >= levels.first && r.level <= levels.last);
  return (
    <div className="paste-block stats">
      <div className="stats-head">
        <span className="rb-kind">{levels.title || 'Stufen'}</span>
      </div>
      <table className="paste-table">
        <thead>
          <tr>
            <th>Stufe</th>
            {levels.columns.map((c) => (
              <th key={c.id}>{c.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.level}>
              <td>{r.level}</td>
              {levels.columns.map((c) => (
                <td key={c.id}>{cellText(r.cells[c.id])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
