import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Info, Lightbulb, StickyNote, TriangleExclamationPoint, type LucideIcon } from 'lucide-react';
import { CALLOUT_KINDS, type CalloutKind } from './nodes';

const ICONS: Record<CalloutKind, { icon: LucideIcon; label: string }> = {
  info: { icon: Info, label: 'Hinweis' },
  idea: { icon: Lightbulb, label: 'Idee' },
  note: { icon: StickyNote, label: 'Notiz' },
  danger: { icon: TriangleExclamationPoint, label: 'Gefahr' },
};

export function CalloutView({ node, updateAttributes, editor }: NodeViewProps) {
  const kind = (CALLOUT_KINDS as readonly string[]).includes(String(node.attrs['kind'])) ? (node.attrs['kind'] as CalloutKind) : 'info';
  const { icon: Icon, label } = ICONS[kind];
  const next = CALLOUT_KINDS[(CALLOUT_KINDS.indexOf(kind) + 1) % CALLOUT_KINDS.length] as CalloutKind;
  return (
    <NodeViewWrapper className="callout" data-kind={kind}>
      <button
        type="button"
        className="callout-icon"
        contentEditable={false}
        title={`${label} – klicken für „${ICONS[next].label}“`}
        disabled={!editor.isEditable}
        onClick={() => updateAttributes({ kind: next })}
      >
        <Icon size={17} strokeWidth={1.75} />
      </button>
      <NodeViewContent className="callout-body" />
    </NodeViewWrapper>
  );
}
