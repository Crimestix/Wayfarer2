import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { reviveScale } from '../domain/scale';
import { ScaleView } from '../ui/ScaleView';

export function ScaleNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  return (
    <NodeViewWrapper className="scale-node" data-drag-handle="">
      <ScaleView data={reviveScale(node.attrs['scale'])} wide editable={editor.isEditable} onChange={(scale) => updateAttributes({ scale })} />
    </NodeViewWrapper>
  );
}
