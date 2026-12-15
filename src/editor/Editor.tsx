import { Extension, type Editor as TiptapEditor } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { BackgroundColor, Color, TextStyle } from '@tiptap/extension-text-style';
import { Placeholder } from '@tiptap/extensions';
import { PluginKey } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Suggestion from '@tiptap/suggestion';
import {
  ArrowDownToLine, ArrowRightToLine, BedDouble, Columns3, Plus, Rows3, Trash,
} from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { displayTitle, setTabDoc, tabDoc } from '../domain/pages';
import { searchPages } from '../domain/search';
import type { DocNode, Page } from '../domain/types';
import { useApp, type AppApi } from '../ui/context';
import { PageIcon } from '../ui/icons';
import { Column, Columns, convertTable, Smart } from './Blocks';
import { filterSlash, slashItems, type SlashItem } from './commands';
import { DragSelect } from './dragSelect';
import { registerFlusher, registerReloader } from './flush';
import { TextAlignment } from './format';
import { Callout, createImage, PageLink, QuestionBlock, Scale, Secret, Shortcuts } from './nodes';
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

function imageFiles(list: FileList | null | undefined): File[] {
  return [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
}

/** Der Text einer Seite – immer bearbeitbar, gespeichert wird von selbst. */
/** `tabId` = weiterer Reiter; `null` = Hauptseite. */
export function PageEditor({ page, tabId }: { page: Page; tabId: string | null }) {
  const app = useApp();
  const appRef = useRef(app);
  appRef.current = app;
  const slashStore = useMemo(() => new SuggestStore<SlashItem>(), []);
  const linkStore = useMemo(() => new SuggestStore<LinkItem>(), []);
  const pending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editorRef = useRef<TiptapEditor | null>(null);

  const extensions = useMemo(() => {
    const items = slashItems((f) => appRef.current.saveImageFile(f));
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
            command: ({ editor, range, props }) => props.run(editor, range),
            render: slashStore.renderer(),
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
    return [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true },
        heading: { levels: [1, 2, 3] },
      }),
      Placeholder.configure({
        includeChildren: true,
        placeholder: ({ node }) => {
          if (node.type.name === 'detailsSummary') return 'Titel des Aufklappers';
          if (node.type.name === 'heading') return 'Überschrift';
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
      Scale,
      Columns,
      Column,
      Smart,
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
    // Der Editor entsteht je Seite neu (Schlüssel = Seiten-ID); Erweiterungen bleiben gleich.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        if (files.length === 0) return false;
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
    onUpdate: () => {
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
      registerReloader((pageId) => {
        const ed = editorRef.current;
        const cur = appRef.current.ws.get(page.id);
        if (pageId !== page.id || !ed || ed.isDestroyed || !cur) return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        pending.current = false;
        ed.commands.setContent(tabDoc(cur, tabId), { emitUpdate: false });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor],
  );

  return (
    <div className="editor">
      <EditorContent editor={editor} />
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
            title="Als Unterkunft nutzen"
            onClick={() => {
              if (!convertTable(editor)) app.notify({ text: 'Für eine Unterkunft braucht die Tabelle drei einfache Spalten (Raum, Bestand, Kosten), eine Kopfzeile und ganze Preise wie „2 SM pro Nacht“.' });
            }}
          >
            <BedDouble size={15} />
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
        empty="Kein Baustein gefunden"
        render={(item) => (
          <>
            <item.icon size={16} strokeWidth={1.75} className="suggest-icon" />
            <span className="suggest-title">{item.title}</span>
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
