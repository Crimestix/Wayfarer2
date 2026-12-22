/**
 * Ein Block aus dem Text einer Seite als eigene Fläche am Spieltisch – derselbe Block, keine Kopie. Geändert wird
 * immer der Text der Seite: ist sie in einem Editor offen, ändert der den Block an Ort und Stelle (Schreibmarke und
 * Rollstand bleiben) und speichert gleich; sonst wird die Seite direkt geändert.
 */
import { ArrowUpRight } from 'lucide-react';
import { inlineBlock, type BlockData } from '../domain/blocks';
import { displayTitle } from '../domain/pages';
import { frameOf, frameRoles, type FrameRole } from '../domain/statblock';
import { useApp, useWorkspace } from '../ui/context';
import { ScaleView } from '../ui/ScaleView';
import { FieldsBlock, MeterBlock } from '../ui/Sidebar';
import { Rooms } from './Blocks';
import { CharacterBlockView } from './CharacterBlock';
import { RuleBlockView } from './RuleBlock';
import { EncounterBlock } from './EncounterBlock';
import { GroupBlockView } from './GroupBlock';
import { LevelsBlock } from './LevelsBlock';
import { StaticDoc } from './StaticDoc';
import { boundDef, layoutOf } from '../domain/stats';
import { fieldSetsOf } from './fieldSets';
import { StatsBlock } from './StatsBlock';

import { writeInlineBlock } from './inlineWrite';

const ROLE_CLASS: Partial<Record<FrameRole, string>> = { lead: 'wk-lead', heading: 'wk-sec', intro: 'wk-intro', entry: 'wk-entry', cont: 'wk-cont' };

export function InlineBlockPanel({ pageId, blockId }: { pageId: string; blockId: string }) {
  const ws = useWorkspace();
  const app = useApp();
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
    case 'stats': {
      // Im Wertekasten: der ganze Kasten – Werte hier eintragbar, Fähigkeiten zum Lesen (bearbeitet auf der Seite).
      const frame = frameOf(page, blockId);
      if (frame) {
        const roles = frameRoles(frame, layoutOf(block.stats, boundDef(block.stats, fieldSetsOf(ws)))?.sections ?? []);
        return (
          <div className={`wk${app.playing ? ' is-playing' : ''}`}>
            <div className="wk-name">{displayTitle(page)}</div>
            <div className="wk-content">
              <div className="ww-block">
                <StatsBlock stats={block.stats} set={(stats) => write({ ...block, stats })} pageId={page.id} blockId={block.id} framed />
              </div>
              <StaticDoc nodes={(frame.content ?? []).slice(1)} classOf={(i) => ROLE_CLASS[roles[i + 1] ?? 'lead']} />
            </div>
            <div className="wk-foot is-inline">
              <button type="button" className="wk-add" onClick={() => app.openPage(page.id)}>
                Auf der Seite bearbeiten <ArrowUpRight size={13} />
              </button>
            </div>
          </div>
        );
      }
      return (
        <div className="ww-block">
          <StatsBlock stats={block.stats} set={(stats) => write({ ...block, stats })} pageId={page.id} blockId={block.id} startOpen />
        </div>
      );
    }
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
    case 'character':
      return (
        <div className="ww-block">
          <CharacterBlockView block={block} pageId={page.id} />
        </div>
      );
    case 'group':
      return (
        <div className="ww-block">
          <GroupBlockView block={block} pageId={page.id} />
        </div>
      );
    case 'rule':
      return (
        <div className="ww-block">
          <RuleBlockView data={block} set={write} pageId={page.id} />
        </div>
      );
    default:
      return <p className="ww-missing">Dieser Block lässt sich nicht als Fläche zeigen.</p>;
  }
}
