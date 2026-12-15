import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { reviveScale } from '../domain/scale';
import { ScaleView } from '../ui/ScaleView';
import { PopOut } from './PopOut';

export function ScaleNodeView({ node, updateAttributes, editor, extension }: NodeViewProps) {
  const scale = reviveScale(node.attrs['scale']);
  const pageId = (extension.options as { pageId?: string | null }).pageId ?? null;
  return (
    <NodeViewWrapper className="scale-node" data-drag-handle="">
      <PopOut pageId={pageId} blockId={scale.key} />
      <ScaleView data={scale} wide editable={editor.isEditable} onChange={(next) => updateAttributes({ scale: next })} />
    </NodeViewWrapper>
  );
}
