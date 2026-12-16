import { Extension, type Editor as TiptapEditor } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extensions';
import { PluginKey } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Suggestion from '@tiptap/suggestion';
import {
  ArrowDownToLine, ArrowRightToLine, BedDouble, Columns3, Plus, Rows3, Trash,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { displayTitle, isBlankPage, setTabDoc, tabDoc } from '../domain/pages';
import { pasteNearOf } from '../domain/pasteView';
import { pasteLooksStructured, readClipboard } from '../ui/pasteClipboard';
import { searchPages } from '../domain/search';
import type { DocNode, Page } from '../domain/types';
import { innProblem, looksLikeInnHead } from '../domain/rooms';
import { useApp, type AppApi } from '../ui/context';
import { PageIcon } from '../ui/icons';
import { boundDef, emptyStats, layoutOf, statblockStats, usualFieldSet, type Stats } from '../domain/stats';

import { STATBLOCK } from '../domain/statblock';
import { Statblock } from './Statblock';
import { sectionOf } from '../domain/tree';
import { Column, Columns, convertTable, Smart } from './Blocks';
import { fieldSetsOf } from './fieldSets';
import { filterSlash, slashInsertPos, slashItems, slashSections, type SlashItem } from './commands';
import { DragSelect } from './dragSelect';
import { blockWriteTransaction, ExternalBlocks } from './blockWrite';
import { registerBlockWriter, registerFlusher, registerReloader } from './flush';
import { TextAlignment } from './format';
import { Callout, createImage, KEY_FIX_META, PageLink, QuestionBlock, Scale, Secret, Shortcuts } from './nodes';
import { SelectionToolbar } from './SelectionToolbar';
import { SuggestPopup, SuggestStore } from './suggest';
import { storyIcon } from '../domain/story';

type LinkItem = { kind: 'page'; page: Page; alias?: string | null } | { kind: 'create'; title: string };

function linkItems(app: AppApi, query: string, selfId: string): LinkItem[] {
  const q = query.trim();
  const pages: LinkItem[] = q
    ? searchPages(app.ws.all(), q, 8)
        .filter((h) => h.page.id !== selfId && !h.page.isTemplate)
        .map((h) => ({ kind: 'page', page: h.page, alias: h.alias }))
    : app.ws
        .all()
        .filter((p) => p.deletedAt === null && !p.isTemplate && p.id !== selfId)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 8)
        .map((page) => ({ kind: 'page', page }));
  const exact = pages.some((i) => i.kind === 'page' && i.page.title.trim().toLowerCase() === q.toLowerCase());
  return q && !exact ? [...pages, { kind: 'create', title: q }] : pages;
}

/** Die Tabelle, in der die Schreibmarke steht (als JSON), sonst null. */
function tableAt(editor: TiptapEditor): DocNode | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'table') return $from.node(d).toJSON() as DocNode;
  return null;
}

function imageFiles(list: FileList | null | undefined): File[] {
  return [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
}

/** Der Text einer Seite – immer bearbeitbar, gespeichert wird von selbst. */
/** `tabId` = weiterer Reiter; `null` = Hauptseite. `addButton`: ruhiger Knopf „Block hinzufügen“ unter dem Text. */
export function PageEditor({ page, tabId, addButton = true, onEdit }: { page: Page; tabId: string | null; addButton?: boolean; onEdit?: () => void }) {
  const app = useApp();
  const appRef = useRef(app);
  appRef.current = app;
  // Wer hier zum ersten Mal schreibt (am Tisch: die Vorschau wird dann behalten).
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;
  // Das „/“, das „Block hinzufügen“ gesetzt hat – bleibt die Wahl aus, kommt es wieder weg.
  const blockMenu = useRef<{ from: number; addedParagraph: boolean; chosen: boolean } | null>(null);
  const slashStore = useMemo(() => new SuggestStore<SlashItem>(), []);
  const linkStore = useMemo(() => new SuggestStore<LinkItem>(), []);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<TiptapEditor | null>(null);

  /**
   * Langer Regeltext in eine leere Seite eingefügt: er steht ganz normal da, dazu nur ein Hinweis mit Knopf, der ihn
   * als Seiten übernehmen lässt. Geprüft wird nach dem Einfügen, damit das Einfügen nicht wartet.
   */
  const offerPasteImport = (data: DataTransfer | null) => {
    const app0 = appRef.current;
    const cur = app0.ws.get(page.id);
    if (!app0.openPasteImport || !cur || !isBlankPage(cur) || !editorRef.current?.isEmpty) return;
    const clip = readClipboard(data);
    window.setTimeout(() => {
      if (!pasteLooksStructured(clip)) return;
      // Kein Ziel „unter dieser Seite“: in ihr steht jetzt der Rohtext. Die Vorschläge nach Art gelten (Klassen, Talente …).
      appRef.current.notify({
        text: 'Sieht nach einem Regeltext aus – als Seiten übernehmen?',
        action: { label: 'Als Seiten übernehmen …', run: () => appRef.current.openPasteImport?.({ initial: clip }) },
        soft: true,
      });
    }, 0);
  };

  /** Anordnung als Wertekasten zu einem Werte-Block – aus seiner Feldliste. */
  const layoutFor = (stats: Stats) => layoutOf(stats, boundDef(stats, fieldSetsOf(appRef.current.ws)));

  const { extensions, items } = useMemo(() => {
    const items = slashItems(
      (f) => appRef.current.saveImageFile(f),
      // Auf einer Seite im Regelwerk wird ein neuer Werte-Block gleich zum Feldsatz; sonst folgt er dem einzigen – bei
      // mehreren der Feldliste, der im selben Bereich die meisten Blöcke folgen.
      () => {
        const ws = appRef.current.ws;
        const sets = fieldSetsOf(ws);
        const section = sectionOf(ws.get(page.id) ?? page);
        return emptyStats(sets, section === 'rules', usualFieldSet(sets, ws.all(), section));
      },
      (stats) => layoutFor(stats),
      // „/Wertekasten“: einer Feldliste mit Abschnitten folgen (auch auf Szenen- und Weltseiten), sonst wie „/Werte“.
      () => {
        const ws = appRef.current.ws;
        const sets = fieldSetsOf(ws);
        const section = sectionOf(ws.get(page.id) ?? page);
        const usual = usualFieldSet(sets, ws.all(), section);
        return statblockStats(sets, usual, () => emptyStats(sets, section === 'rules', usual));
      },
      // „/Aus Text übernehmen …“ nur auf Seiten in Regelwerk, Zauber, Gegenstände – Ziel-Vorschlag: unter dieser Seite.
      pasteNearOf(page) && appRef.current.openPasteImport
        ? () => {
            const near = pasteNearOf(appRef.current.ws.get(page.id) ?? page);
            appRef.current.openPasteImport?.(near ? { near } : {});
          }
        : undefined,
    );
    const SlashMenu = Extension.create({
      name: 'slashMenu',
      addProseMirrorPlugins() {
        return [
          Suggestion<SlashItem, SlashItem>({
            editor: this.editor,
            pluginKey: new PluginKey('slashMenu'),
            char: '/',
            startOfLine: false,
            allowSpaces: false,
            items: ({ query }) => filterSlash(items, query),
            command: ({ editor, range, props }) => {
              if (blockMenu.current) blockMenu.current.chosen = true;
              props.run(editor, range);
            },
            render: slashStore.renderer(() => dropUnusedSlash()),
          }),
        ];
      },
    });
    const LinkMenu = Extension.create({
      name: 'linkMenu',
      addProseMirrorPlugins() {
        return [
          Suggestion<LinkItem, LinkItem>({
            editor: this.editor,
            pluginKey: new PluginKey('linkMenu'),
            char: '@',
            allowSpaces: true,
            items: ({ query }) => linkItems(appRef.current, query, page.id),
            command: ({ editor, range, props }) => {
              const target =
                props.kind === 'page'
                  ? props.page
                  : appRef.current.createPage({ parentId: page.isTemplate || page.story ? null : page.id, section: 'world', title: props.title, open: false });
              editor
                .chain()
                .focus()
                .deleteRange(range)
                .insertContent([
                  { type: 'pageLink', attrs: { id: target.id, label: displayTitle(target) } },
                  { type: 'text', text: ' ' },
                ])
                .run();
            },
            render: linkStore.renderer(),
          }),
        ];
      },
    });
    const extensions = [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true },
        heading: { levels: [1, 2, 3] },
      }),
      Placeholder.configure({
        includeChildren: true,
        placeholder: ({ editor: ed, node, pos }) => {
          if (node.type.name === 'detailsSummary') return 'Titel des Aufklappers';
          // Im Wertekasten: Abschnitte und Einträge.
          const inFrame = pos > 0 && pos <= ed.state.doc.content.size && ed.state.doc.resolve(pos).parent.type.name === STATBLOCK;
          if (inFrame && node.type.name === 'heading') return 'Abschnitt';
          if (inFrame) return 'Eintrag: Name, dann „:“ – oder Text';
          if (node.type.name === 'heading') return 'Überschrift';
          // Eine ganz leere Seite nennt die Bausteine beim Namen – der einzige Hinweis, ohne eigene Fläche.
          if (ed.isEmpty && pos === 0) return 'Schreibe los … „/“ öffnet Bausteine wie Skala, Meter, Felder oder Unterkunft, „@“ verweist auf Seiten';
          return 'Schreibe hier … „/“ für Bausteine, „@“ für Verweise';
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: true } }),
      Details.configure({ persist: true, HTMLAttributes: { class: 'details' } }),
      DetailsSummary,
      DetailsContent,
      Secret,
      Callout,
      Scale.configure({ pageId: page.id }),
      Columns,
      Column,
      Statblock.configure({ layoutFor: (stats: Stats) => layoutFor(stats) }),
      Smart.configure({ pageId: page.id }),
      ExternalBlocks,
      QuestionBlock.configure({ pageId: page.id }),
      PageLink,
      createImage((file) => appRef.current.imageUrl(file)),
      TextStyle,
      Color,
      BackgroundColor,
      TextAlignment,
      DragSelect,
      Shortcuts,
      SlashMenu,
      LinkMenu,
    ];
    return { extensions, items };
    // Der Editor entsteht je Seite neu (Schlüssel = Seiten-ID); Erweiterungen bleiben gleich.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Nach „Block hinzufügen“ ohne Wahl: das „/“ (und den dafür angelegten Absatz) wieder entfernen. */
  const dropUnusedSlash = () => {
    const menu = blockMenu.current;
    blockMenu.current = null;
    if (!menu || menu.chosen) return;
    setTimeout(() => {
      const ed = editorRef.current;
      if (!ed || ed.isDestroyed) return;
      const { doc } = ed.state;
      if (menu.from > doc.content.size) return;
      const $at = doc.resolve(menu.from);
      const para = $at.parent;
      if (para.type.name !== 'paragraph' || !/^\/\S*$/.test(para.textContent)) return;
      const start = $at.before();
      const tr = ed.state.tr;
      if (menu.addedParagraph && doc.childCount > 1 && $at.depth === 1) tr.delete(start, start + para.nodeSize);
      else tr.delete(start + 1, start + 1 + para.content.size);
      ed.view.dispatch(tr.setMeta('addToHistory', false));
    }, 0);
  };

  const save = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const ed = editorRef.current;
    if (!pending.current || !ed || ed.isDestroyed) return;
    pending.current = false;
    const content = ed.getJSON() as DocNode;
    appRef.current.ws.update(page.id, (p) => setTabDoc(p, tabId, content));
  };

  const insertImages = (files: File[], pos?: number) => {
    void Promise.all(files.map((f) => appRef.current.saveImageFile(f))).then((names) => {
      const ed = editorRef.current;
      if (!ed || ed.isDestroyed) return;
      const nodes = names.map((file) => ({ type: 'image', attrs: { file } }));
      if (pos !== undefined) ed.chain().focus().insertContentAt(pos, nodes).run();
      else ed.chain().focus().insertContent(nodes).run();
    });
  };

  const editor = useEditor({
    extensions,
    content: tabDoc(page, tabId),
    autofocus: false,
    editorProps: {
      attributes: { class: 'prose', spellcheck: 'true', lang: 'de' },
      handlePaste: (_view, event) => {
        const files = imageFiles(event.clipboardData?.files);
        if (files.length === 0) {
          offerPasteImport(event.clipboardData);
          return false;
        }
        event.preventDefault();
        insertImages(files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = imageFiles(event.dataTransfer?.files);
        if (files.length === 0) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        insertImages(files, pos);
        return true;
      },
    },
    onUpdate: ({ transaction }) => {
      if (onEditRef.current && !transaction.getMeta(KEY_FIX_META)) onEditRef.current();
      pending.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(save, 300);
    },
    onBlur: () => save(),
  });
  editorRef.current = editor;

  useEffect(() => {
    const off = registerFlusher(save);
    return () => {
      save();
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  // Von außen geänderter Text (z. B. eine übernommene Idee): neu laden, ohne ihn gleich wieder zu speichern.
  useEffect(
    () =>
      registerReloader((pageId, opts) => {
        const ed = editorRef.current;
        const cur = appRef.current.ws.get(page.id);
        if (pageId !== page.id || !ed || ed.isDestroyed || !cur) return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        pending.current = false;
        // Von außen (Spieler) nicht in „Rückgängig“ – sonst setzte ein Strg+Z den ganzen Text auf den alten Stand.
        if (opts.history === false) ed.chain().setMeta('addToHistory', false).setContent(tabDoc(cur, tabId), { emitUpdate: false }).run();
        else ed.commands.setContent(tabDoc(cur, tabId), { emitUpdate: false });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor],
  );

  // Ein Block dieser Seite wird als eigene Fläche am Tisch geändert: hier an Ort und Stelle mitändern (statt neu zu laden).
  useEffect(
    () =>
      registerBlockWriter((pageId, blockId, data, opts) => {
        const ed = editorRef.current;
        if (pageId !== page.id || !ed || ed.isDestroyed) return false;
        const tr = blockWriteTransaction(ed.state, blockId, data, opts);
        if (!tr) return false;
        ed.view.dispatch(tr);
        return true;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor],
  );

  /** „Block hinzufügen“: Schreibmarke ans Ende (in einen leeren Absatz) und „/“ – es öffnet sich dasselbe Menü wie beim Tippen. */
  const openBlockMenu = () => {
    if (!editor || editor.isDestroyed) return;
    const { pos, needsParagraph } = slashInsertPos(editor.getJSON() as DocNode, editor.state.doc.content.size);
    const chain = editor.chain().focus();
    if (needsParagraph) chain.insertContentAt(editor.state.doc.content.size, { type: 'paragraph' });
    blockMenu.current = { from: pos, addedParagraph: needsParagraph, chosen: false };
    chain.setTextSelection(pos).insertContent('/').run();
  };

  // Sieht die Tabelle unter der Schreibmarke wie eine Unterkunft aus, wird der Knopf beschriftet.
  const innHead = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const t = ed ? tableAt(ed) : null;
      return t ? looksLikeInnHead(t) : false;
    },
  });

  return (
    <div className="editor">
      <EditorContent editor={editor} />
      {addButton && editor?.isEditable && (
        <button type="button" className="text-add" title="Baustein in den Text einfügen – wie „/“ beim Schreiben" onMouseDown={(e) => e.preventDefault()} onClick={openBlockMenu}>
          <Plus size={14} /> Baustein im Text
        </button>
      )}
      {editor && <SelectionToolbar editor={editor} app={app} selfId={page.id} />}
      {editor && (
        <BubbleMenu
          editor={editor}
          pluginKey="tableMenu"
          shouldShow={({ editor: ed }) => ed.isActive('table')}
          options={{ placement: 'bottom-start', offset: 8 }}
          getReferencedVirtualElement={() => {
            const dom = editor.view.domAtPos(editor.state.selection.from).node;
            const el = (dom instanceof HTMLElement ? dom : dom.parentElement)?.closest('table');
            return el ? { getBoundingClientRect: () => el.getBoundingClientRect() } : null;
          }}
          className="bubble"
        >
          <BubbleButton
            title="Als Unterkunft nutzen – Zimmer werden buchbar"
            onClick={() => {
              const table = tableAt(editor);
              if (!convertTable(editor)) app.notify({ text: (table && innProblem(table)) ?? 'Für eine Unterkunft braucht die Tabelle drei Spalten: Raum, Bestand, Kosten.' });
            }}
          >
            <BedDouble size={15} />
            {innHead && <span className="bubble-label">Als Unterkunft nutzen</span>}
          </BubbleButton>
          <BubbleButton title="Zeile darunter" onClick={() => editor.chain().focus().addRowAfter().run()}><Plus size={13} /><ArrowDownToLine size={14} /></BubbleButton>
          <BubbleButton title="Spalte rechts" onClick={() => editor.chain().focus().addColumnAfter().run()}><Plus size={13} /><ArrowRightToLine size={14} /></BubbleButton>
          <span className="bubble-sep" />
          <BubbleButton title="Zeile löschen" onClick={() => editor.chain().focus().deleteRow().run()}><Rows3 size={15} /><Trash size={12} /></BubbleButton>
          <BubbleButton title="Spalte löschen" onClick={() => editor.chain().focus().deleteColumn().run()}><Columns3 size={15} /><Trash size={12} /></BubbleButton>
          <BubbleButton title="Tabelle löschen" danger onClick={() => editor.chain().focus().deleteTable().run()}><Trash size={15} /></BubbleButton>
        </BubbleMenu>
      )}
      <SuggestPopup
        store={slashStore}
        empty="Kein Baustein gefunden – „/interaktiv“ zeigt alle interaktiven Blöcke"
        sections={(q) => slashSections(items, q)}
        render={(item) => (
          <>
            <item.icon size={16} strokeWidth={1.75} className="suggest-icon" />
            {item.description ? (
              <span className="suggest-text">
                <span className="suggest-title">{item.title}</span>
                <span className="suggest-desc">{item.description}</span>
              </span>
            ) : (
              <span className="suggest-title">{item.title}</span>
            )}
            {item.hint && <kbd className="suggest-hint">{item.hint}</kbd>}
          </>
        )}
      />
      <SuggestPopup
        store={linkStore}
        empty="Seitennamen tippen …"
        render={(item) =>
          item.kind === 'page' ? (
            <>
              <PageIcon name={storyIcon(item.page)} size={15} className="suggest-icon" />
              <span className="suggest-title">
                {item.alias ? (
                  <>
                    {item.alias} <span className="alias-of">→ {displayTitle(item.page)}</span>
                  </>
                ) : (
                  displayTitle(item.page)
                )}
              </span>
            </>
          ) : (
            <>
              <Plus size={15} className="suggest-icon" />
              <span className="suggest-title">
                Neue Seite „{item.title}“ anlegen
              </span>
            </>
          )
        }
      />
    </div>
  );
}

function BubbleButton({ children, onClick, title, active, danger }: { children: React.ReactNode; onClick: () => void; title: string; active?: boolean; danger?: boolean }) {
  return (
    <button type="button" title={title} className={`bubble-btn${active ? ' active' : ''}${danger ? ' danger' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}
