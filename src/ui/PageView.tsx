import { ImagePlus, MoveVertical, Replace, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pickImageFile } from '../editor/commands';
import { PageEditor } from '../editor/Editor';
import { mentionedIn } from '../domain/links';
import { displayTitle } from '../domain/pages';
import { ancestors } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace, type Point } from './context';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { Sidebar } from './Sidebar';

export function PageView({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const [iconAt, setIconAt] = useState<Point | null>(null);
  const path = ancestors(ws.tree(), page.id).reverse();

  const addBanner = async () => {
    const f = await pickImageFile();
    if (!f) return;
    const file = await app.saveImageFile(f);
    ws.update(page.id, (p) => ({ ...p, banner: { file, offsetY: p.banner?.offsetY ?? 50 } }), { immediate: true });
  };

  return (
    <div className="page-scroll">
      {page.banner && <BannerView page={page} onReplace={addBanner} />}
      <div className={`page-layout${page.banner ? ' has-banner' : ''}`}>
        <article className="page-main">
          <div className="page-top">
            <nav className="crumbs">
              {page.isTemplate && <span className="badge">Vorlage</span>}
              {path.map((p) => (
                <span key={p.id} className="crumb">
                  <button type="button" onClick={() => app.openPage(p.id)}>{displayTitle(p)}</button>
                  <span className="crumb-sep">›</span>
                </span>
              ))}
            </nav>
            {!page.banner && (
              <button type="button" className="ghost-btn page-add-banner" onClick={() => void addBanner()}>
                <ImagePlus size={14} /> Banner
              </button>
            )}
          </div>
          <div className="title-row">
            <button
              type="button"
              className="title-icon"
              title="Symbol ändern"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setIconAt({ x: r.left, y: r.bottom + 6 });
              }}
            >
              <PageIcon name={page.icon} size={26} />
            </button>
            <TitleInput page={page} />
          </div>
          <PageEditor key={page.id} page={page} />
          <MentionedIn page={page} />
        </article>
        <aside className="page-side">
          <Sidebar page={page} />
        </aside>
      </div>
      {iconAt && (
        <IconPicker at={iconAt} current={page.icon} onPick={(icon) => ws.update(page.id, (p) => ({ ...p, icon }), { immediate: true })} onClose={() => setIconAt(null)} />
      )}
    </div>
  );
}

function TitleInput({ page }: { page: Page }) {
  const app = useApp();
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(resize, [page.title]);
  useEffect(() => {
    if (app.focusTitleFor.current === page.id) {
      app.focusTitleFor.current = null;
      ref.current?.focus();
      ref.current?.select();
    }
  }, [app, page.id]);
  return (
    <textarea
      ref={ref}
      className="title-input"
      rows={1}
      placeholder="Ohne Titel"
      value={page.title}
      spellCheck={false}
      onChange={(e) => app.ws.update(page.id, (p) => ({ ...p, title: e.target.value.replace(/\n/g, ' ') }))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && e.currentTarget.selectionStart === e.currentTarget.value.length)) {
          e.preventDefault();
          const pm = e.currentTarget.closest('.page-main')?.querySelector<HTMLElement>('.ProseMirror');
          pm?.focus();
        }
      }}
    />
  );
}

function BannerView({ page, onReplace }: { page: Page; onReplace: () => Promise<void> }) {
  const app = useApp();
  const banner = page.banner;
  const [dragY, setDragY] = useState<number | null>(null);
  const start = useRef<{ y: number; offset: number; h: number } | null>(null);
  if (!banner) return null;
  const offset = dragY ?? banner.offsetY;

  return (
    <div
      className={`banner${dragY !== null ? ' dragging' : ''}`}
      style={{ backgroundImage: `url("${app.imageUrl(banner.file)}")`, backgroundPositionY: `${offset}%` }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, offset: banner.offsetY, h: e.currentTarget.offsetHeight };
        setDragY(banner.offsetY);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s) return;
        // Nach oben ziehen zeigt den unteren Teil des Bildes.
        const next = Math.min(100, Math.max(0, s.offset - ((e.clientY - s.y) / s.h) * 100));
        setDragY(next);
      }}
      onPointerUp={() => {
        if (start.current && dragY !== null) app.ws.update(page.id, (p) => (p.banner ? { ...p, banner: { ...p.banner, offsetY: Math.round(dragY) } } : p), { immediate: true });
        start.current = null;
        setDragY(null);
      }}
    >
      <div className="banner-tools">
        <span className="banner-hint"><MoveVertical size={13} /> Ziehen zum Verschieben</span>
        <button type="button" onClick={() => void onReplace()}><Replace size={13} /> Ändern</button>
        <button type="button" onClick={() => app.ws.update(page.id, (p) => ({ ...p, banner: null }), { immediate: true })}><X size={13} /> Entfernen</button>
      </div>
    </div>
  );
}

function MentionedIn({ page }: { page: Page }) {
  const app = useApp();
  const ws = useWorkspace();
  const all = ws.all();
  const list = useMemo(() => mentionedIn(all, page.id), [all, page.id]);
  if (list.length === 0) return null;
  return (
    <section className="mentioned">
      <div className="mentioned-title">Wird erwähnt in</div>
      <div className="mentioned-list">
        {list.map((p) => (
          <button key={p.id} type="button" className="mentioned-item" onClick={() => app.openPage(p.id)}>
            <PageIcon name={p.icon} size={14} /> {displayTitle(p)}
          </button>
        ))}
      </div>
    </section>
  );
}

export function EmptyView() {
  return (
    <div className="empty-view">
      <p>Wähle links eine Seite oder lege eine neue an.</p>
      <p className="muted">Strg+K sucht, „/“ im Text zeigt alle Bausteine.</p>
    </div>
  );
}
