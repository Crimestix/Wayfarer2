/**
 * Inhalt der Flächen am Spieltisch. Nichts wird zweimal gebaut: eine Seitenfläche zeigt denselben
 * Editor, dieselben Reiter und dieselben Bausteine wie die Seite im Wiki – was hier geändert wird,
 * ist dort geändert.
 */
import { CalendarClock, CircleDashed, Diamond, FileText, Gauge, Image as ImageIcon, ListPlus, Map as MapIcon, PanelBottom, ScrollText } from 'lucide-react';
import { memo } from 'react';
import { PageEditor } from '../editor/Editor';
import { flushEditors } from '../editor/flush';
import { displayTitle, validTab } from '../domain/pages';
import { blockRef, setBlocksOpen, setPageBrief, setPageTab, type Panel, type PagePanel } from '../domain/table';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { PageTabs } from './PageTabs';
import { TitleInput } from './PageView';
import { HereSection } from './WhereWhen';
import { Sidebar } from './Sidebar';
import { TableClock } from './TableClock';
import { TableEvents } from './TableEvents';
import { TableLog } from './TableLog';
import { TableMap } from './TableMap';
import { changeTable, openOnTable } from './tableOps';
import { storyIcon } from '../domain/story';

/** Symbol einer Fläche für Kopf und Reiter. */
export function PanelIcon({ panel, page, size = 15 }: { panel: Panel; page: Page | undefined; size?: number }) {
  switch (panel.kind) {
    case 'page':
      return page ? <PageIcon name={storyIcon(page)} size={size} /> : <FileText size={size} />;
    case 'map':
      return <MapIcon size={size} />;
    case 'log':
      return <ScrollText size={size} />;
    case 'clock':
      return <CircleDashed size={size} />;
    case 'events':
      return <CalendarClock size={size} />;
    case 'block': {
      const kind = page?.blocks.find((b) => b.id === panel.blockId)?.kind;
      if (kind === 'meter') return <Gauge size={size} />;
      if (kind === 'scale') return <Diamond size={size} />;
      if (kind === 'image') return <ImageIcon size={size} />;
      return <ListPlus size={size} />;
    }
  }
}

/** Was in einer Fläche steht. */
export const PanelBody = memo(function PanelBody({ panel }: { panel: Panel }) {
  switch (panel.kind) {
    case 'page':
      return <PagePanelView panel={panel} />;
    case 'map':
      return <TableMap pageId={panel.pageId} tabId={panel.tabId} panel={panel} hostId={panel.id} />;
    case 'block':
      return <BlockPanelView pageId={panel.pageId} blockId={panel.blockId} />;
    case 'log':
      return <TableLog />;
    case 'clock':
      return <TableClock clockId={panel.clockId} />;
    case 'events':
      return <TableEvents />;
  }
});

/** Eine Seite: Titel, Reiter, Text und Bausteine. „kurz“ zeigt nur Titel und Bausteine. */
function PagePanelView({ panel }: { panel: PagePanel }) {
  const ws = useWorkspace();
  const page = ws.get(panel.pageId);
  if (!page) return null;
  const tab = validTab(page, panel.tabId);
  const mapTab = page.tabs.find((t) => t.id === tab && t.map !== undefined);
  const hasBlocks = page.blocks.length > 0;
  const showBlocks = panel.brief || panel.blocksOpen;
  const showMap = mapTab !== undefined && !panel.brief;

  const head = (
    <div className="tp-page-head">
      <div className="tp-title-row">
        <TitleInput page={page} compact />
        <button
          type="button"
          className={`ghost-btn tp-toggle${panel.brief ? ' on' : ''}`}
          aria-pressed={panel.brief}
          title={panel.brief ? 'Text wieder zeigen' : 'Kurz: nur Titel und Bausteine zeigen'}
          onClick={() => {
            flushEditors();
            changeTable(ws, (t) => setPageBrief(t, panel.id, !panel.brief));
          }}
        >
          kurz
        </button>
        {!panel.brief && !showMap && (
          <button
            type="button"
            className={`icon-btn tp-toggle${panel.blocksOpen ? ' on' : ''}`}
            aria-pressed={panel.blocksOpen}
            title={panel.blocksOpen ? 'Bausteine ausblenden' : 'Bausteine zeigen'}
            onClick={() => changeTable(ws, (t) => setBlocksOpen(t, panel.id, !panel.blocksOpen))}
          >
            <PanelBottom size={16} />
          </button>
        )}
      </div>
      {!panel.brief && <PageTabs page={page} current={tab} onSelect={(id) => changeTable(ws, (t) => setPageTab(t, panel.id, id))} />}
    </div>
  );

  if (showMap && mapTab) {
    return (
      <div className="tp-page with-map">
        {head}
        <TableMap pageId={page.id} tabId={mapTab.id} panel={null} hostId={panel.id} />
      </div>
    );
  }
  return (
    <div className={`tp-page${panel.brief ? ' brief' : ''}`}>
      <div className="tp-scroll">
        {head}
        <div className="tp-page-cols">
          {!panel.brief && (
            <article className="tp-text">
              <PageEditor key={`${page.id}:${tab ?? 'main'}`} page={page} tabId={tab} />
              {tab === null && !page.story && !page.isTemplate && <HereSection page={page} />}
            </article>
          )}
          {showBlocks && (
            <aside className="tp-blocks">
              <Sidebar page={page} onPopOut={(blockId) => openOnTable(ws, blockRef(page.id, blockId))} />
              {panel.brief && !hasBlocks && <p className="tp-hint">Diese Seite hat noch keine Bausteine.</p>}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

/** Ein einzelner Baustein der Seitenleiste einer Seite (Meter, Skala, Felder, Bild). */
function BlockPanelView({ pageId, blockId }: { pageId: string; blockId: string }) {
  const ws = useWorkspace();
  const app = useApp();
  const page = ws.get(pageId);
  if (!page) return null;
  return (
    <div className="tp-block tp-scroll">
      <Sidebar page={page} only={blockId} />
      <button type="button" className="ghost-btn tp-block-source" title="Seite dieses Bausteins auf den Tisch legen" onClick={() => app.openPage(page.id)}>
        <PageIcon name={storyIcon(page)} size={14} /> {displayTitle(page)}
      </button>
    </div>
  );
}
