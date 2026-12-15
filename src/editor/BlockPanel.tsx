/**
 * Ein Block aus dem Text einer Seite als eigene Fläche am Spieltisch – derselbe Block, keine Kopie. Geändert wird
 * immer der Text der Seite: ist sie in einem Editor offen, ändert der den Block an Ort und Stelle (Schreibmarke und
 * Rollstand bleiben) und speichert gleich; sonst wird die Seite direkt geändert.
 */
import { inlineBlock, replaceInlineBlockInPage, type BlockData } from '../domain/blocks';
import { useWorkspace } from '../ui/context';
import { ScaleView } from '../ui/ScaleView';
import { FieldsBlock, MeterBlock } from '../ui/Sidebar';
import { Rooms } from './Blocks';
import { flushEditors, reloadEditors, writeBlockInEditors } from './flush';

export function InlineBlockPanel({ pageId, blockId }: { pageId: string; blockId: string }) {
  const ws = useWorkspace();
  const page = ws.get(pageId);
  const block = page ? inlineBlock(page, blockId) : undefined;
  if (!page || !block) return <p className="ww-missing">Dieser Block steht nicht mehr auf der Seite.</p>;
  const write = (data: BlockData) => {
    if (writeBlockInEditors(page.id, blockId, data)) {
      flushEditors();
      return;
    }
    flushEditors();
    ws.update(page.id, (p) => replaceInlineBlockInPage(p, blockId, data) ?? p, { immediate: true });
    reloadEditors(page.id);
  };
  switch (block.kind) {
    case 'fields':
      return (
        <div className="sidebar">
          <section className="side-block fields">
            <FieldsBlock block={block} onChange={write} />
          </section>
        </div>
      );
    case 'meter':
      return (
        <div className="sidebar">
          <section className="side-block meter">
            <MeterBlock block={block} onChange={write} />
          </section>
        </div>
      );
    case 'scale':
      return (
        <div className="sidebar">
          <section className="side-block scale">
            <ScaleView data={block} onChange={(d) => write({ ...block, ...d })} />
          </section>
        </div>
      );
    case 'inn':
      return (
        <div className="ww-block">
          <Rooms inn={block.inn} set={(inn) => write({ ...block, inn })} />
        </div>
      );
    default:
      return <p className="ww-missing">Dieser Block lässt sich nicht als Fläche zeigen.</p>;
  }
}
