/**
 * Leiste beim Markieren von Text, wie in LegendKeeper: Absatzart, Auszeichnung, Verknüpfen
 * (Seite oder Weblink), Farbe und Hervorhebung, Ausrichtung, Formatierung entfernen.
 */
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, Check, ChevronDown, Code, Globe, Italic, Link2, Link2Off, Plus, RemoveFormatting, Strikethrough, Underline,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keyLabel } from '../domain/keys';
import { displayTitle } from '../domain/pages';
import { searchPages } from '../domain/search';
import type { Page } from '../domain/types';
import type { AppApi } from '../ui/context';
import { PageIcon } from '../ui/icons';
import { HIGHLIGHTS, looksLikeUrl, normalizeUrl, TEXT_COLORS, type TextAlign } from './format';
import { storyIcon } from '../domain/story';

type Panel = 'type' | 'link' | 'color' | 'align' | null;

interface BlockType {
  id: string;
  label: string;
  isActive: (e: Editor) => boolean;
  apply: (e: Editor) => void;
}

const BLOCK_TYPES: BlockType[] = [
  { id: 'text', label: 'Text', isActive: (e) => e.isActive('paragraph'), apply: (e) => e.chain().focus().clearNodes().run() },
  { id: 'h1', label: 'Überschrift 1', isActive: (e) => e.isActive('heading', { level: 1 }), apply: (e) => e.chain().focus().clearNodes().setHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Überschrift 2', isActive: (e) => e.isActive('heading', { level: 2 }), apply: (e) => e.chain().focus().clearNodes().setHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Überschrift 3', isActive: (e) => e.isActive('heading', { level: 3 }), apply: (e) => e.chain().focus().clearNodes().setHeading({ level: 3 }).run() },
  { id: 'bullet', label: 'Aufzählung', isActive: (e) => e.isActive('bulletList'), apply: (e) => e.chain().focus().clearNodes().toggleBulletList().run() },
  { id: 'ordered', label: 'Nummerierte Liste', isActive: (e) => e.isActive('orderedList'), apply: (e) => e.chain().focus().clearNodes().toggleOrderedList().run() },
  { id: 'task', label: 'Aufgabenliste', isActive: (e) => e.isActive('taskList'), apply: (e) => e.chain().focus().clearNodes().toggleTaskList().run() },
  { id: 'quote', label: 'Zitat', isActive: (e) => e.isActive('blockquote'), apply: (e) => e.chain().focus().clearNodes().toggleBlockquote().run() },
  { id: 'code', label: 'Code-Block', isActive: (e) => e.isActive('codeBlock'), apply: (e) => e.chain().focus().clearNodes().toggleCodeBlock().run() },
];

/** Listen und Zitat zuerst, weil darin auch ein Absatz steckt. */
const DETECT_ORDER = ['task', 'bullet', 'ordered', 'quote', 'code', 'h1', 'h2', 'h3', 'text'];

function currentType(e: Editor): BlockType | undefined {
  for (const id of DETECT_ORDER) {
    const t = BLOCK_TYPES.find((b) => b.id === id);
    if (t?.isActive(e)) return t;
  }
  return undefined;
}

export function SelectionToolbar({ editor, app, selfId }: { editor: Editor; app: AppApi; selfId: string }) {
  const [panel, setPanel] = useState<Panel>(null);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      href: String(e.getAttributes('link')['href'] ?? ''),
      color: String(e.getAttributes('textStyle')['color'] ?? ''),
      highlight: String(e.getAttributes('textStyle')['backgroundColor'] ?? ''),
      align: (e.isActive({ textAlign: 'center' }) ? 'center' : e.isActive({ textAlign: 'right' }) ? 'right' : 'left') as TextAlign,
      type: currentType(e)?.id ?? 'text',
    }),
  });

  useEffect(() => {
    const close = () => setPanel(null);
    editor.on('selectionUpdate', close);
    return () => void editor.off('selectionUpdate', close);
  }, [editor]);

  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  const run = (f: () => void) => {
    f();
    setPanel(null);
  };
  const type = BLOCK_TYPES.find((b) => b.id === s.type);
  const AlignIcon = s.align === 'center' ? AlignCenter : s.align === 'right' ? AlignRight : AlignLeft;

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="textMenu"
      shouldShow={({ editor: ed, from, to }) => from !== to && ed.isEditable && !ed.isActive('pageLink') && !ed.isActive('wwBlock') && ed.state.selection.$from.parent.isTextblock && !ed.isActive('scale') && !ed.isActive('question') && !ed.isActive('image') && !ed.isActive('table')}
      options={{ placement: 'top-start', offset: 8, flip: true }}
      className="bubble sel-bar"
    >
      <div className="sel-group">
        <BarButton title="Absatzart ändern" wide active={panel === 'type'} onClick={() => toggle('type')}>
          <span className="sel-type">{type?.label ?? 'Text'}</span>
          <ChevronDown size={13} />
        </BarButton>
        {panel === 'type' && (
          <div className="sel-panel sel-list">
            {BLOCK_TYPES.map((b) => (
              <button key={b.id} type="button" className={`sel-item${b.id === s.type ? ' on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => run(() => b.apply(editor))}>
                <span>{b.label}</span>
                {b.id === s.type && <Check size={14} />}
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="bubble-sep" />
      <BarButton title="Fett (Strg+B)" active={s.bold} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={15} /></BarButton>
      <BarButton title="Kursiv (Strg+I)" active={s.italic} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={15} /></BarButton>
      <BarButton title="Unterstrichen (Strg+U)" active={s.underline} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline size={15} /></BarButton>
      <BarButton title="Durchgestrichen (Strg+Umschalt+S)" active={s.strike} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={15} /></BarButton>
      <BarButton title="Code (Strg+E)" active={s.code} onClick={() => editor.chain().focus().toggleCode().run()}><Code size={15} /></BarButton>
      <span className="bubble-sep" />
      <div className="sel-group">
        <BarButton title="Verknüpfen: Seite oder Weblink" active={s.link || panel === 'link'} onClick={() => toggle('link')}><Link2 size={15} /></BarButton>
        {panel === 'link' && <LinkPanel editor={editor} app={app} selfId={selfId} href={s.href} onDone={() => setPanel(null)} />}
      </div>
      <div className="sel-group">
        <BarButton title="Farbe und Hervorhebung" active={panel === 'color'} onClick={() => toggle('color')}>
          <span className="sel-color-icon" style={{ background: s.highlight || undefined }}>
            <Baseline size={15} style={{ color: s.color || undefined }} />
          </span>
          <ChevronDown size={12} />
        </BarButton>
        {panel === 'color' && <ColorPanel editor={editor} color={s.color} highlight={s.highlight} />}
      </div>
      <div className="sel-group">
        <BarButton title="Ausrichtung" active={panel === 'align'} onClick={() => toggle('align')}>
          <AlignIcon size={15} />
          <ChevronDown size={12} />
        </BarButton>
        {panel === 'align' && (
          <div className="sel-panel sel-row">
            {(
              [
                ['left', AlignLeft, 'Links (Strg+Umschalt+L)'],
                ['center', AlignCenter, 'Mittig (Strg+Umschalt+E)'],
                ['right', AlignRight, 'Rechts (Strg+Umschalt+R)'],
              ] as const
            ).map(([a, Icon, title]) => (
              <BarButton key={a} title={title} active={s.align === a} onClick={() => run(() => editor.chain().focus().setTextAlign(a).run())}>
                <Icon size={15} />
              </BarButton>
            ))}
          </div>
        )}
      </div>
      <span className="bubble-sep" />
      <BarButton title="Formatierung entfernen" onClick={() => editor.chain().focus().unsetAllMarks().run()}><RemoveFormatting size={15} /></BarButton>
    </BubbleMenu>
  );
}

function BarButton({ children, onClick, title, active, wide }: { children: ReactNode; onClick: () => void; title: string; active?: boolean; wide?: boolean }) {
  return (
    <button
      type="button"
      title={keyLabel(title)}
      className={`bubble-btn${active ? ' active' : ''}${wide ? ' wide' : ''}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ColorPanel({ editor, color, highlight }: { editor: Editor; color: string; highlight: string }) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return (
    <div className="sel-panel sel-colors">
      <div className="sel-colors-head">Schrift</div>
      <div className="sel-swatches">
        <Swatch title="Standard" on={!color} onPick={() => editor.chain().focus().unsetColor().run()}>
          <span className="sel-swatch-a">A</span>
        </Swatch>
        {TEXT_COLORS.map((c) => (
          <Swatch key={c.value} title={c.name} on={same(color, c.value)} onPick={() => editor.chain().focus().setColor(c.value).run()}>
            <span className="sel-swatch-a" style={{ color: c.value }}>A</span>
          </Swatch>
        ))}
        <CustomColor title="Eigene Schriftfarbe" value={color || '#c9a227'} onPick={(v) => editor.chain().focus().setColor(v).run()} />
      </div>
      <div className="sel-colors-head">Hervorhebung</div>
      <div className="sel-swatches">
        <Swatch title="Keine" on={!highlight} onPick={() => editor.chain().focus().unsetBackgroundColor().run()}>
          <span className="sel-swatch-none" />
        </Swatch>
        {HIGHLIGHTS.map((c) => (
          <Swatch key={c.value} title={c.name} on={same(highlight, c.value)} onPick={() => editor.chain().focus().setBackgroundColor(c.value).run()}>
            <span className="sel-swatch-bg" style={{ background: c.value }} />
          </Swatch>
        ))}
        <CustomColor title="Eigene Hervorhebung" value={highlight.slice(0, 7) || '#c9a227'} onPick={(v) => editor.chain().focus().setBackgroundColor(`${v}55`).run()} />
      </div>
    </div>
  );
}

function Swatch({ children, title, on, onPick }: { children: ReactNode; title: string; on: boolean; onPick: () => void }) {
  return (
    <button type="button" title={title} className={`sel-swatch${on ? ' on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={onPick}>
      {children}
    </button>
  );
}

function CustomColor({ title, value, onPick }: { title: string; value: string; onPick: (v: string) => void }) {
  return (
    <label className="sel-swatch sel-custom" title={title}>
      <Plus size={13} />
      <input type="color" value={value} onChange={(e) => onPick(e.target.value)} />
    </label>
  );
}

type LinkChoice = { kind: 'url'; url: string } | { kind: 'page'; page: Page } | { kind: 'create'; title: string } | { kind: 'remove' };

/** Verknüpfen wie in LegendKeeper: Seite suchen, neue Seite anlegen oder eine Webadresse eintragen. */
function LinkPanel({ editor, app, selfId, href, onDone }: { editor: Editor; app: AppApi; selfId: string; href: string; onDone: () => void }) {
  const selected = useMemo(() => {
    const { from, to } = editor.state.selection;
    return editor.state.doc.textBetween(from, to, ' ').trim();
  }, [editor]);
  const [query, setQuery] = useState(href || selected);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const choices = useMemo<LinkChoice[]>(() => {
    const q = query.trim();
    const out: LinkChoice[] = [];
    if (q && looksLikeUrl(q)) out.push({ kind: 'url', url: normalizeUrl(q) });
    const found = q ? searchPages(app.ws.all(), q, 7).map((h) => h.page).filter((p) => !p.isTemplate) : [];
    const hits = found.filter((p) => p.id !== selfId).slice(0, 6);
    out.push(...hits.map((page) => ({ kind: 'page' as const, page })));
    const exact = found.some((p) => displayTitle(p).trim().toLowerCase() === q.toLowerCase());
    if (q && !exact && !looksLikeUrl(q)) out.push({ kind: 'create', title: q });
    if (href) out.push({ kind: 'remove' });
    return out;
  }, [query, app, selfId, href]);

  const pick = (c: LinkChoice) => {
    const chain = editor.chain().focus();
    if (c.kind === 'url') chain.extendMarkRange('link').setLink({ href: c.url }).run();
    else if (c.kind === 'remove') chain.extendMarkRange('link').unsetLink().run();
    else {
      const target = c.kind === 'page' ? c.page : app.createPage({ parentId: app.ws.get(selfId)?.isTemplate === false && app.ws.get(selfId)?.story === false ? selfId : null, section: 'world', title: c.title, open: false });
      chain.insertContent({ type: 'pageLink', attrs: { id: target.id, label: displayTitle(target) } }).run();
    }
    onDone();
  };

  return (
    <div className="sel-panel sel-link">
      <input
        ref={input}
        className="input small"
        placeholder="Seite suchen oder Webadresse eintragen …"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, choices.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const c = choices[active];
            if (c) pick(c);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            editor.commands.focus();
            onDone();
          }
        }}
      />
      {choices.length > 0 && (
        <div className="sel-list">
          {choices.map((c, i) => (
            <button key={i} type="button" className={`sel-item${i === active ? ' on' : ''}`} onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
              {c.kind === 'url' && (
                <>
                  <Globe size={14} /> <span className="sel-item-text">Weblink: {c.url}</span>
                </>
              )}
              {c.kind === 'page' && (
                <>
                  <PageIcon name={storyIcon(c.page)} size={14} /> <span className="sel-item-text">{displayTitle(c.page)}</span>
                </>
              )}
              {c.kind === 'create' && (
                <>
                  <Plus size={14} /> <span className="sel-item-text">Neue Seite „{c.title}“</span>
                </>
              )}
              {c.kind === 'remove' && (
                <>
                  <Link2Off size={14} /> <span className="sel-item-text">Weblink entfernen</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {!query.trim() && <p className="sel-note">Tippe einen Seitennamen oder eine Adresse wie beispiel.de.</p>}
    </div>
  );
}
