import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { stepLabel,stepColor } from '../domain/scale';
import { useWorkspace } from './context';
import { excerpt } from '../domain/links';
import { displayTitle } from '../domain/pages';
import { storyIcon } from '../domain/story';
import { ancestors } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp } from './context';
import { PageIcon } from './icons';

/** Vorschau einer Seite beim Darüberfahren über einen Verweis. */
export function HoverPreview({ page, anchor, onEnter, onLeave }: { page: Page; anchor: DOMRect; onEnter: () => void; onLeave: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const blocks=ws.get(page.id)?.blocks??[];
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: anchor.left, y: anchor.bottom + 6 });
  const path = ancestors(app.ws.tree(), page.id)
    .reverse()
    .map((p) => displayTitle(p))
    .join(' › ');
  const text = excerpt(page.content, 320);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const y = anchor.bottom + 6 + h > window.innerHeight - 8 ? anchor.top - h - 6 : anchor.bottom + 6;
    setPos({ x: Math.max(8, Math.min(anchor.left, window.innerWidth - w - 8)), y: Math.max(8, y) });
  }, [anchor]);

  return createPortal(
    <div ref={ref} className="hover-preview" style={{ left: pos.x, top: pos.y }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {page.banner && <div className="hover-banner" style={{ backgroundImage: `url("${app.imageUrl(page.banner.file)}")`, backgroundPositionY: `${page.banner.offsetY}%` }} />}
      <div className="hover-body">
        {path && <div className="hover-path">{path}</div>}
        <div className="hover-title">
          <PageIcon name={storyIcon(page)} size={16} /> {displayTitle(page)}
        </div>
        {blocks.map(b=>b.kind==='scale'?<div key={b.id} className="ww-hover">
          <small>{b.title} · {b.value===null?'Keine Wahl':stepLabel(b.steps,b.value)}</small>
          <div className="scale-diamonds">{b.steps.map((_,i)=><button type="button" className="scale-step" key={i}
            aria-pressed={i===b.value} title={stepLabel(b.steps,i)} style={{color:stepColor(b.from,b.to,i,b.steps.length)}}
            onMouseDown={e=>e.preventDefault()} onClick={e=>{e.stopPropagation();ws.update(page.id,p=>({...p,blocks:p.blocks.map(x=>x.id===b.id&&x.kind==='scale'?{...x,value:x.value===i?null:i}:x)}))}}>{i===b.value?'◆':'◇'}</button>)}</div>
        </div>:null)}
        {page.summary.trim() !== '' && <div className="hover-summary">{page.summary.trim()}</div>}
        <div className={`hover-text${text ? '' : ' empty'}`}>{text || 'Noch kein Text.'}</div>
      </div>
    </div>,
    document.body,
  );
}
