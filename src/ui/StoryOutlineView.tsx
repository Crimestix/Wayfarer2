/**
 * Gliederung (beim Vorbereiten): die ganze Geschichte von oben nach unten – Akte als Abschnitte, Kapitel darunter,
 * Szenen als ruhige Zeilen mit Kurzfassung, Beteiligten und offenen Fragen. Es sind dieselben Seiten wie im Baum;
 * hier wird nichts eigens gepflegt. Rechts die Ideen: schnell festgehaltene Einfälle, die später in Szenen wandern.
 */
import { ChevronDown, ChevronRight, Ellipsis, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ideaTitle, type Idea } from '../domain/ideas';
import { displayTitle } from '../domain/pages';
import { questionTitle } from '../domain/questions';
import {
  firstChildKind, KIND_ICONS, kindName, oneLineSummary, openQuestionsOf, type OutlineNode, participants, playStateLabel, progressText, sceneTargetFor, storyIcon, storyProgress, storyTree, suggestedChildKind,
} from '../domain/story';
import { applyMove, planMove, sectionOf } from '../domain/tree';
import type { DropPosition, Page, StoryKind } from '../domain/types';
import { flushEditors, registerFlusher } from '../editor/flush';
import { readLocal, useApp, useWorkspace, writeLocal, type Point } from './context';
import { waitOf } from '../domain/waits';
import { WaitButton } from './WhereWhen';
import { addNewIdea, changeIdea, deleteIdea, ideaAsScene, takeIdeaInto } from './ideaOps';
import { PageIcon } from './icons';
import { useAutoHeight } from './useAutoHeight';
import { Menu, type MenuEntry } from './Menu';
import { NewChildInput, PlayMark } from './StoryMarks';
import { changeSummary } from './storyOps';

/** Was gerade gezogen wird: eine Zeile der Gliederung oder eine Idee. */
type Drag = { type: 'row'; id: string } | { type: 'idea'; id: string };

/** Wo gerade abgelegt würde – für die feine Linie (oder die Fläche bei „hinein“). */
interface DropMark {
  id: string;
  position: DropPosition;
}

/** Eigene Kennungen beim Ziehen – nichts davon landet als Text in einem Feld. */
const ROW_DRAG_TYPE = 'application/x-weltwerk-outline';
const IDEA_DRAG_TYPE = 'application/x-weltwerk-idea';

/** So viele Beteiligte stehen in einer Zeile, der Rest als „+N“. */
const MAX_CHIPS = 4;

/** Neue Unterseite, die gerade im Feld getippt wird: unter welcher Seite (null = ganz oben) und welcher Art. */
interface Adding {
  parentId: string | null;
  kind: StoryKind | null;
}

export function StoryOutlineView() {
  const ws = useWorkspace();
  const app = useApp();
  const tree = ws.tree();
  const nodes = useMemo(() => storyTree(tree), [tree]);
  const names = ws.story.kindNames;
  const story = ws.story;

  // Zugeklappte Zweige je Kampagne merken – wie der Baum seine aufgeklappten.
  const collapsedKey = `wf2:outline-collapsed:${ws.store.location}`;
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(readLocal<string[]>(collapsedKey, [])));
  useEffect(() => writeLocal(collapsedKey, [...collapsed]), [collapsedKey, collapsed]);
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const open = (id: string) => setCollapsed((prev) => (prev.has(id) ? new Set([...prev].filter((x) => x !== id)) : prev));

  // Der zuletzt angeklickte Akt: dorthin kommt eine Idee „als Szene“.
  const [selectedAct, setSelectedAct] = useState<string | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [addMenu, setAddMenu] = useState<{ at: Point; parentId: string | null; offered: StoryKind[] } | null>(null);
  const drag = useRef<Drag | null>(null);
  const [drop, setDrop] = useState<DropMark | null>(null);

  const total = useMemo(() => progressText(storyProgress(nodes)), [nodes]);

  const startAdding = (parentId: string | null, kind: StoryKind | null) => {
    if (parentId) open(parentId);
    setAdding({ parentId, kind });
  };

  const positionFor = (e: React.DragEvent<HTMLElement>): DropPosition => {
    const r = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - r.top;
    if (y < r.height * 0.25) return 'before';
    if (y > r.height * 0.75) return 'after';
    return 'inside';
  };

  const dragOver = (page: Page) => (e: React.DragEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || (d.type === 'row' && d.id === page.id)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = d.type === 'idea' ? 'copy' : 'move';
    const position = d.type === 'idea' ? 'inside' : positionFor(e);
    if (drop?.id !== page.id || drop.position !== position) setDrop({ id: page.id, position });
  };

  const dropOn = (page: Page) => (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    const d = drag.current;
    drag.current = null;
    setDrop(null);
    if (!d) return;
    if (d.type === 'idea') {
      takeIdeaInto(app, d.id, page.id);
      return;
    }
    if (d.id === page.id) return;
    const moving = tree.get(d.id);
    // Nur innerhalb der Geschichte – nie in einen anderen Bereich.
    if (!moving || sectionOf(moving) !== 'story') return;
    const position = positionFor(e);
    const plan = planMove(tree, d.id, page.id, position, 'story');
    if (!plan || plan.section !== 'story') return;
    flushEditors();
    ws.put(applyMove(tree, d.id, plan, Date.now()), { immediate: true });
    if (position === 'inside') open(page.id);
  };

  const endDrag = () => {
    drag.current = null;
    setDrop(null);
  };

  /** „+ … anlegen“: zuerst die Art der letzten vorhandenen Unterseite, sonst der Vorschlag zur Art der Elternseite. */
  const addButton = (parentId: string | null, parentKind: StoryKind | null, offered: StoryKind[], siblings: readonly OutlineNode[]) => {
    const first = parentId === null && siblings.length === 0 ? 'act' : firstChildKind(parentKind, siblings.map((n) => n.kind));
    return (
      <div className="ol-add">
        <button type="button" className="ghost-btn" onClick={() => startAdding(parentId, first)}>
          <Plus size={14} /> {first ? `${kindName(names, first)} anlegen` : 'Seite anlegen'}
        </button>
        <button
          type="button"
          className="ghost-btn ol-add-more"
          title="Andere Art anlegen"
          aria-label="Andere Art anlegen"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setAddMenu({ at: { x: r.left, y: r.bottom + 4 }, parentId, offered });
          }}
        >
          <ChevronDown size={14} />
        </button>
        {first !== 'scene' && offered.includes('scene') && (
          <button type="button" className="ghost-btn" title="Titel tippen, Enter – und gleich die nächste. Eine Szene braucht weder Akt noch Kapitel." onClick={() => startAdding(parentId, 'scene')}>
            <Plus size={14} /> {kindName(names, 'scene')} anlegen
          </button>
        )}
      </div>
    );
  };

  const newInput = (parentId: string | null) =>
    adding && adding.parentId === parentId ? (
      <NewChildInput
        key={`new:${parentId ?? 'root'}:${adding.kind ?? 'none'}`}
        placeholder={adding.kind ? `Titel – ${kindName(names, adding.kind)}` : 'Titel der neuen Seite'}
        onCreate={(title) => app.createPage({ parentId, section: 'story', title, storyKind: adding.kind, open: false })}
        onDone={() => setAdding(null)}
      />
    ) : null;

  const renderNode = (node: OutlineNode, actId: string | null): React.ReactNode => {
    const { page, kind } = node;
    const level = kind === 'act' ? 'act' : kind === 'chapter' ? 'chapter' : 'row';
    const ownAct = kind === 'act' ? page.id : actId;
    const isOpen = !collapsed.has(page.id);
    const hasChildren = node.children.length > 0;
    // Akt und Kapitel klappen immer auf (darunter steht „+ … anlegen“); andere nur mit Unterseiten.
    const foldable = hasChildren || level !== 'row';
    const progress = hasChildren ? progressText(node.progress) : '';
    const questions = openQuestionsOf(page, story);
    const who = level === 'row' ? participants(page, (id) => ws.get(id)).world : [];
    const mark = drop?.id === page.id ? ` drop-${drop.position}` : '';
    const selected = kind === 'act' && selectedAct === page.id ? ' is-selected' : '';
    return (
      <div key={page.id} className={`ol-node ol-${level}${node.state ? ` is-${node.state}` : ''}`}>
        <div
          className={`ol-head${mark}${selected}`}
          onPointerDown={() => {
            if (ownAct) setSelectedAct(ownAct);
          }}
          onDragOver={dragOver(page)}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop((d) => (d?.id === page.id ? null : d));
          }}
          onDrop={dropOn(page)}
        >
          {foldable ? (
            <button type="button" className="ol-fold" aria-label={isOpen ? 'Zuklappen' : 'Aufklappen'} aria-expanded={isOpen} onClick={() => toggle(page.id)}>
              <ChevronRight size={14} className={isOpen ? 'open' : ''} />
            </button>
          ) : (
            <span className="ol-fold" />
          )}
          <div className="ol-main">
            <div
              className="ol-line"
              draggable
              title="Ziehen, um die Reihenfolge zu ändern oder unter eine andere Seite zu legen"
              onDragStart={(e) => {
                // Markierter Text in der Auswahl „Wartet bei“ ist keine Zeile.
                if (e.target !== e.currentTarget) return;
                drag.current = { type: 'row', id: page.id };
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(ROW_DRAG_TYPE, page.id);
              }}
              onDragEnd={endDrag}
            >
              <PlayMark state={node.state} size={level === 'row' ? 12 : 13} />
              <PageIcon name={storyIcon(page)} size={level === 'act' ? 17 : level === 'chapter' ? 15 : 14} />
              <button type="button" className="ol-title" title={`${displayTitle(page)} öffnen – ${playStateLabel(node.state)}`} onClick={() => app.openPage(page.id)}>
                {displayTitle(page)}
              </button>
              {kind && <span className="ol-kind">{kindName(names, kind)}</span>}
              {page.playState === null && (kind === 'scene' || waitOf(page) !== null) && <WaitButton page={page} className="ol-wait" sentence />}
              {progress !== '' && <span className="ol-progress">{progress}</span>}
              {questions.length > 0 && (
                <span className="ol-questions" title={questions.map((q) => questionTitle(q)).join('\n')}>
                  {questions.length === 1 ? '1 offene Frage' : `${questions.length} offene Fragen`}
                </span>
              )}
            </div>
            <OutlineSummary page={page} kind={kind} />
            {who.length > 0 && (
              <div className="ol-chips">
                {who.slice(0, MAX_CHIPS).map((p) => (
                  <button key={p.id} type="button" className="ol-chip" onClick={() => app.openPage(p.id)}>
                    <PageIcon name={storyIcon(p)} size={12} /> {displayTitle(p)}
                  </button>
                ))}
                {who.length > MAX_CHIPS && (
                  <span className="ol-chip-more" title={who.slice(MAX_CHIPS).map((p) => displayTitle(p)).join('\n')}>
                    +{who.length - MAX_CHIPS}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        {foldable && isOpen && (
          <div className="ol-children">
            {node.children.map((c) => renderNode(c, ownAct))}
            {newInput(page.id)}
            {level !== 'row' && addButton(page.id, kind, suggestedChildKind(kind), node.children)}
          </div>
        )}
      </div>
    );
  };

  const target = sceneTargetFor(tree, selectedAct);

  return (
    <div className="ol">
      <header className="chron-top">
        <h1 className="chron-heading">Gliederung</h1>
        {total !== '' && <span className="ol-total">{total}</span>}
        <span className="chron-grow" />
        <button type="button" className="ghost-btn" title="Die Arten umbenennen" onClick={() => app.openStoryKindNames()}>
          Namen der Arten …
        </button>
      </header>
      <div className="ol-body">
        <div className="ol-scroll">
          <div className="ol-inner">
            {nodes.length === 0 && !adding ? (
              <div className="ol-empty">
                <p>Noch keine Geschichte.</p>
                <p className="ol-empty-hint">Was am Spielabend passieren könnte, ist eine Szene. Akte und Kapitel sind nur zum Sortieren da.</p>
                <button type="button" className="btn" onClick={() => startAdding(null, 'act')}>
                  <Plus size={14} /> {kindName(names, 'act')} anlegen
                </button>
                <button type="button" className="btn" onClick={() => startAdding(null, 'scene')}>
                  <Plus size={14} /> {kindName(names, 'scene')} anlegen
                </button>
              </div>
            ) : (
              <>
                {nodes.map((n) => renderNode(n, null))}
                {newInput(null)}
                {addButton(null, null, ['act', 'chapter', 'scene'], nodes)}
              </>
            )}
          </div>
        </div>
        <IdeasColumn
          sceneName={kindName(names, 'scene')}
          targetTitle={target ? displayTitle(target) : null}
          onDragIdea={(id) => {
            drag.current = id ? { type: 'idea', id } : null;
            if (!id) setDrop(null);
          }}
          onAsScene={(id) =>
            ideaAsScene(app, id, selectedAct, (parentId) => {
              if (parentId) open(parentId);
            })
          }
        />
      </div>
      {addMenu && (
        <Menu
          at={addMenu.at}
          onClose={() => setAddMenu(null)}
          entries={[
            ...addMenu.offered.map(
              (k): MenuEntry => ({ label: `${kindName(names, k)} anlegen`, icon: <PageIcon name={KIND_ICONS[k]} size={15} />, onSelect: () => startAdding(addMenu.parentId, k) }),
            ),
            { label: 'Seite ohne Art', icon: <PageIcon name="file" size={15} />, onSelect: () => startAdding(addMenu.parentId, null) },
          ]}
        />
      )}
    </div>
  );
}

/** Kurzfassung gleich in der Gliederung schreiben – derselbe Weg wie auf der Seite. */
function OutlineSummary({ page, kind }: { page: Page; kind: StoryKind | null }) {
  const app = useApp();
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoHeight(ref, [page.summary]);
  return (
    <textarea
      ref={ref}
      className={`ol-summary${kind === 'act' ? ' is-act' : ''}`}
      rows={1}
      aria-label={`Kurzfassung – ${displayTitle(page)}`}
      placeholder="Kurzfassung …"
      spellCheck
      value={page.summary}
      onChange={(e) => changeSummary(app, page.id, oneLineSummary(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** Rechte Spalte: Ideen festhalten, ändern, löschen, in eine Seite ziehen oder als Szene anlegen. */
function IdeasColumn({
  sceneName,
  targetTitle,
  onDragIdea,
  onAsScene,
}: {
  sceneName: string;
  /** Akt, in den „Als Szene anlegen“ legt; null = auf die oberste Ebene der Geschichte. */
  targetTitle: string | null;
  onDragIdea: (id: string | null) => void;
  onAsScene: (id: string) => void;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const ideas = ws.story.ideas;
  const [draft, setDraft] = useState('');
  // Der getippte Einfall auch außerhalb von React: Schließen des Fensters oder ein Seitenwechsel (`flushEditors()`)
  // hält ihn fest, ohne dass das Feld erst verlassen werden muss. Vor dem Festhalten geleert – nie doppelt.
  const pending = useRef('');
  const commitDraft = () => {
    const text = pending.current;
    pending.current = '';
    setDraft('');
    if (text.trim() !== '') addNewIdea(app, text);
  };
  const commitRef = useRef(commitDraft);
  commitRef.current = commitDraft;
  useEffect(() => {
    const off = registerFlusher(() => commitRef.current());
    return () => {
      off();
      commitRef.current();
    };
  }, []);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ at: Point; id: string } | null>(null);
  return (
    <aside className="ideas" aria-label="Ideen">
      <div className="ideas-head">
        Ideen{ideas.length > 0 && <span className="ideas-count"> {ideas.length}</span>}
      </div>
      <input
        className="input small ideas-input"
        value={draft}
        placeholder="Einfall festhalten …"
        aria-label="Einfall festhalten"
        onChange={(e) => {
          pending.current = e.target.value;
          setDraft(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft();
          }
        }}
        // Verlassen mit Text hält ihn fest – nichts Getipptes geht verloren.
        onBlur={commitDraft}
      />
      {ideas.length === 0 ? (
        <p className="ideas-empty">Einfälle für später. Auf eine Zeile der Gliederung gezogen, landen sie am Ende ihres Textes.</p>
      ) : (
        <div className="ideas-list">
          {ideas.map((idea) => (
            <IdeaCard
              key={idea.id}
              idea={idea}
              editing={editing === idea.id}
              onEdit={(on) => setEditing(on ? idea.id : null)}
              onDragIdea={onDragIdea}
              onMenu={(at) => setMenu({ at, id: idea.id })}
            />
          ))}
        </div>
      )}
      {menu && (
        <Menu
          at={menu.at}
          align="right"
          onClose={() => setMenu(null)}
          entries={[
            {
              label: `Als ${sceneName} anlegen`,
              icon: <PageIcon name={KIND_ICONS.scene} size={15} />,
              hint: targetTitle ? `in „${targetTitle}“` : 'auf oberster Ebene',
              onSelect: () => onAsScene(menu.id),
            },
            { label: 'Löschen', icon: <Trash2 size={15} />, onSelect: () => deleteIdea(app, menu.id) },
          ]}
        />
      )}
    </aside>
  );
}

function IdeaCard({
  idea,
  editing,
  onEdit,
  onDragIdea,
  onMenu,
}: {
  idea: Idea;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onDragIdea: (id: string | null) => void;
  onMenu: (at: Point) => void;
}) {
  const app = useApp();
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoHeight(ref, [idea.text, editing]);
  const empty = idea.text.trim() === '';
  return (
    <div
      className={`idea${editing ? ' is-editing' : ''}`}
      draggable={!editing}
      title={editing ? undefined : `Auf eine Zeile der Gliederung ziehen – „${ideaTitle(idea.text, 40)}“ kommt ans Ende ihres Textes`}
      onDragStart={(e) => {
        onDragIdea(idea.id);
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData(IDEA_DRAG_TYPE, idea.id);
      }}
      onDragEnd={() => onDragIdea(null)}
    >
      {editing ? (
        <textarea
          ref={ref}
          autoFocus
          className="idea-text-input"
          rows={1}
          aria-label="Idee"
          value={idea.text}
          onChange={(e) => changeIdea(app, idea.id, e.target.value)}
          onFocus={(e) => {
            // Weiterschreiben am Ende, wie bei einem Zettel.
            const end = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(end, end);
          }}
          onBlur={() => onEdit(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <button type="button" className={`idea-text${empty ? ' empty' : ''}`} onClick={() => onEdit(true)}>
          {empty ? 'Leere Idee' : idea.text}
        </button>
      )}
      <button
        type="button"
        className="icon-btn idea-more"
        title="Mehr"
        aria-label="Mehr"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          // Die Spalte steht am rechten Rand: das Menü geht bündig mit dem Knopf nach links auf.
          onMenu({ x: r.right, y: r.bottom + 4 });
        }}
      >
        <Ellipsis size={14} />
      </button>
    </div>
  );
}
