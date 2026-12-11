import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { useRef, useState } from 'react';
import { displayTitle } from '../domain/pages';
import { useApp, useWorkspace } from '../ui/context';
import { HoverPreview } from '../ui/HoverPreview';
import { PageIcon } from '../ui/icons';
import { storyIcon } from '../domain/story';

/** Verweis im Text: aktueller Titel, Klick öffnet, Darüberfahren zeigt eine Vorschau. */
export function PageLinkView({ node, selected }: NodeViewProps) {
  const app = useApp();
  const ws = useWorkspace();
  const id = String(node.attrs['id'] ?? '');
  const page = ws.get(id);
  const missing = !page || page.deletedAt !== null;
  const label = page && !missing ? displayTitle(page) : String(node.attrs['label'] || 'Seite fehlt');
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hover, setHover] = useState<DOMRect | null>(null);

  const enter = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(ref.current?.getBoundingClientRect() ?? null), 350);
  };
  const leave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(null), 120);
  };

  return (
    <NodeViewWrapper as="span" className="page-link-outer">
      <span
        ref={ref}
        className={`page-link${missing ? ' missing' : ''}${selected ? ' selected' : ''}`}
        contentEditable={false}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onClick={(e) => {
          e.preventDefault();
          if (page && !missing) app.openPage(page.id);
        }}
        title={missing ? (page ? 'Seite liegt im Papierkorb' : 'Seite gibt es nicht mehr') : undefined}
      >
        {page && <PageIcon name={storyIcon(page)} size={13} className="page-link-icon" />}
        {label}
      </span>
      {hover && page && !missing && <HoverPreview page={page} anchor={hover} onEnter={enter} onLeave={leave} />}
    </NodeViewWrapper>
  );
}
