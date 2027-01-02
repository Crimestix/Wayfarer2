/**
 * Inhalt der Flächen am Spieltisch. Nichts wird zweimal gebaut: eine Seitenfläche zeigt denselben
 * Editor, dieselben Reiter und dieselben Bausteine wie die Seite im Wiki – was hier geändert wird,
 * ist dort geändert.
 */
import { ArrowLeft, CalendarClock, Check, CircleDashed, Clapperboard, Diamond, FileText, Gauge, Image as ImageIcon, ListPlus, Map as MapIcon, PanelBottom, Play, ScrollText, Square } from 'lucide-react';
import { memo, useState } from 'react';
import { InlineBlockPanel } from '../editor/BlockPanel';
import { PageEditor } from '../editor/Editor';
import { flushEditors } from '../editor/flush';
import { keyLabel } from '../domain/keys';
import { displayTitle, validTab } from '../domain/pages';
import { canPeekBack, isPeek, keepPanel, peekBackStep, setBlocksOpen, setPageBrief, setPageTab, type Panel, type PagePanel } from '../domain/table';
import { sectionOf } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PageIcon } from './icons';
import { PageTabs } from './PageTabs';
import { TimelineView } from './TimelineView';
import { TitleInput } from './PageView';
import { ShowButton } from './Players';
import { HereSection, WaitingScenes } from './WhereWhen';
import { Sidebar } from './Sidebar';
import { TableClock } from './TableClock';
import { TableEvents } from './TableEvents';
import { TableLog } from './TableLog';
import { TableMap } from './TableMap';
import { changePlayState, stopScene } from './storyOps';
import { PlayMark } from './StoryMarks';
import { changeTable, playScene, tableNow } from './tableOps';
import { playStateLabel, storyIcon } from '../domain/story';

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

/** Was in einer Fläche steht. `shown`: liegt sie vorn (eine Fläche hinten im Stapel bleibt stehen, nur ausgeblendet)? */
export const PanelBody = memo(function PanelBody({ panel, shown }: { panel: Panel; shown: boolean }) {
  switch (panel.kind) {
    case 'page':
      return <PagePanelView panel={panel} shown={shown} />;
    case 'map':
      return <TableMap pageId={panel.pageId} tabId={panel.tabId} panel={panel} hostId={panel.id} shown={shown} />;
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

/**
 * Eine Seite: Titel, Reiter, Text und Bausteine. „kurz“ zeigt nur Titel und Bausteine. Eine Seite der Geschichte hat
 * unter dem Titel „Spielen“ – läuft sie schon, „Gespielt“ und „Beenden“. Auf anderen Seiten stehen unter dem Text die
 * Szenen, die dort warten. Die Vorschau hat „Zurück“ zur Seite davor; wer in ihr schreibt oder ihre Karte öffnet, behält sie.
 */
function PagePanelView({ panel, shown }: { panel: PagePanel; shown: boolean }) {
  const ws = useWorkspace();
  const app = useApp();
  const page = ws.get(panel.pageId);
  const [sceneFor, setSceneFor] = useState<string | null>(null);
  if (!page) return null;
  const tab = validTab(page, panel.tabId);
  const mapTab = page.tabs.find((t) => t.id === tab && t.map !== undefined);
  const timelineTab = page.tabs.find((t) => t.id === tab && t.timeline !== undefined);
  const hasBlocks = page.blocks.length > 0;
  const showBlocks = panel.brief || panel.blocksOpen;
  const showMap = mapTab !== undefined && !panel.brief;
  const showTimeline = timelineTab !== undefined && !panel.brief;
  const isScene = tableNow(ws).desk.scene === page.id;
  const canHoldScenes = tab === null && !panel.brief && ['world', 'party', 'bestiary'].includes(sectionOf(page));
  const table = tableNow(ws);
  const peek = isPeek(table, panel.id);
  const back = canPeekBack(table, panel.id);
  const keep = peek ? () => changeTable(ws, (t) => keepPanel(t, panel.id)) : undefined;

  const head = (
    <div className="tp-page-head">
      <div className="tp-title-row">
        {back && (
          <button
            type="button"
            className="icon-btn tp-back"
            title={keyLabel('Zurück zur Seite davor (Alt+←)')}
            onClick={() => {
              flushEditors();
              changeTable(ws, peekBackStep);
            }}
          >
            <ArrowLeft size={16} />
          </button>
        )}
        <TitleInput page={page} compact />
        {canHoldScenes && (
          <button type="button" className="icon-btn tp-toggle" title="Szene anlegen, die hier wartet" onClick={() => setSceneFor(page.id)}>
            <Clapperboard size={15} />
          </button>
        )}
        <ShowButton page={page} />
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
        {!panel.brief && !showMap && !showTimeline && (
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
      {page.story && (
        <div className="tp-page-tools">
          {isScene ? (
            <>
              <span className="tp-running">
                <Play size={13} /> Läuft
              </span>
              {page.playState !== 'played' && (
                <button type="button" className="ghost-btn" title="Die Szene ist zu Ende und kommt aus dem Vorrat (mit Zurücknehmen)" onClick={() => changePlayState(app, page.id, 'played')}>
                  <Check size={14} /> Gespielt
                </button>
              )}
              <button type="button" className="ghost-btn" title="Beenden, ohne am Spielstand etwas zu ändern" onClick={() => stopScene(app, page.id)}>
                <Square size={13} /> Beenden
              </button>
            </>
          ) : (
            <button type="button" className="ghost-btn" title="Diese Szene läuft ab jetzt – der Ort der Gruppe bleibt" onClick={() => playScene(ws, page.id)}>
              <Play size={14} /> Spielen
            </button>
          )}
          {page.playState !== null && (
            <span className="tp-played">
              <PlayMark state={page.playState} /> {playStateLabel(page.playState)}
            </span>
          )}
        </div>
      )}
      {!panel.brief && <PageTabs page={page} current={tab} onSelect={(id) => changeTable(ws, (t) => setPageTab(t, panel.id, id, { keep: page.tabs.some((x) => x.id === id && (x.map !== undefined || x.timeline !== undefined)) }))} />}
    </div>
  );

  if (showMap && mapTab) {
    return (
      <div className="tp-page with-map">
        {head}
        <TableMap pageId={page.id} tabId={mapTab.id} panel={null} hostId={panel.id} shown={shown} />
      </div>
    );
  }
  if (showTimeline && timelineTab?.timeline) {
    return (
      <div className="tp-page with-map">
        {head}
        {shown && <TimelineView key={timelineTab.id} page={page} tabId={timelineTab.id} timeline={timelineTab.timeline} />}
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
              <PageEditor key={`${page.id}:${tab ?? 'main'}`} page={page} tabId={tab} addButton={!panel.brief} onEdit={keep} />
              {tab === null && !page.story && !page.isTemplate && <HereSection page={page} />}
              {tab === null && !page.story && !page.isTemplate && <WaitingScenes key={page.id} page={page} adding={sceneFor === page.id} onAdding={(on) => setSceneFor(on ? page.id : null)} />}
            </article>
          )}
          {showBlocks && (
            <aside className="tp-blocks">
              <Sidebar page={page} onPopOut={app.openBlockPanel ? (blockId) => app.openBlockPanel?.(page.id, blockId) : undefined} />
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
      {page.blocks.some((b) => b.id === blockId) ? <Sidebar page={page} only={blockId} /> : <InlineBlockPanel pageId={page.id} blockId={blockId} />}
      <button type="button" className="ghost-btn tp-block-source" title="Seite dieses Bausteins auf den Tisch legen" onClick={() => app.openPage(page.id)}>
        <PageIcon name={storyIcon(page)} size={14} /> {displayTitle(page)}
      </button>
    </div>
  );
}
