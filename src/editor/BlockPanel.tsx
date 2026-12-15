/**
 * Ein Block aus dem Text einer Seite als eigene Fläche am Spieltisch – derselbe Block, keine Kopie. Geändert wird
 * immer der Text der Seite: ist sie in einem Editor offen, ändert der den Block an Ort und Stelle (Schreibmarke und
 * Rollstand bleiben) und speichert gleich; sonst wird die Seite direkt geändert.
 */
import { inlineBlock, type BlockData } from '../domain/blocks';
import { useWorkspace } from '../ui/context';
import { ScaleView } from '../ui/ScaleView';
import { FieldsBlock, MeterBlock } from '../ui/Sidebar';
import { Rooms } from './Blocks';
import { EncounterBlock } from './EncounterBlock';
import { LevelsBlock } from './LevelsBlock';
import { StatsBlock } from './StatsBlock';
import { writeInlineBlock } from './inlineWrite';

export function InlineBlockPanel({ pageId, blockId }: { pageId: string; blockId: string }) {
  const ws = useWorkspace();
  const page = ws.get(pageId);
  const block = page ? inlineBlock(page, blockId) : undefined;
  if (!page || !block) return <p className="ww-missing">Dieser Block steht nicht mehr auf der Seite.</p>;
  const write = (data: BlockData) => {
    writeInlineBlock(ws, page.id, blockId, data);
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
    case 'stats':
      return (
        <div className="ww-block">
          <StatsBlock stats={block.stats} set={(stats) => write({ ...block, stats })} pageId={page.id} blockId={block.id} />
        </div>
      );
    case 'encounter':
      return (
        <div className="ww-block">
          <EncounterBlock enc={block.enc} set={(enc) => write({ ...block, enc })} at={{ pageId: page.id, blockId: block.id }} />
        </div>
      );
    case 'levels':
      return (
        <div className="ww-block">
          <LevelsBlock levels={block.levels} set={(levels) => write({ ...block, levels })} pageId={page.id} />
        </div>
      );
    default:
      return <p className="ww-missing">Dieser Block lässt sich nicht als Fläche zeigen.</p>;
  }
}
