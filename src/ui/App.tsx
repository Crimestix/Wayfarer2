import { reviveWorld } from '../domain/calendar';
import { reviveEvents } from '../domain/events';
import { reviveLayout } from '../domain/home';
import { reviveStory } from '../domain/questions';
import { reviveTransit } from '../domain/transit';
import { reviveLog } from '../domain/sessionLog';
import { reviveTable } from '../domain/table';
import { useCallback, useEffect, useState } from 'react';
import { flushEditors } from '../editor/flush';
import { prepareLkImport, runLkImport } from '../import/runImport';
import { BrowserStore } from '../storage/browserStore';
import type { CampaignStore, RecentCampaign } from '../storage/store';
import { importProject, isTauri, pickProjectFile, TauriStore } from '../storage/tauriStore';
import { Workspace } from '../storage/workspace';
import { readLocal, writeLocal } from './context';
import { playerLinkFor } from './playerLink';
import { Shell, type Theme } from './Shell';
import { pickFolder, StartScreen, type ImportState } from './StartScreen';

const RECENT_KEY = 'wf2:recent';
const THEME_KEY = 'wf2:theme';
const PREVIEW_KEY = 'wf2:preview-open';

function joinPath(parent: string, name: string): string {
  const sep = parent.includes('\\') ? '\\' : '/';
  const safe = name.replace(/[<>:"/\\|?*]/g, '').trim();
  return parent.endsWith(sep) ? `${parent}${safe}` : `${parent}${sep}${safe}`;
}

/** Gespeicherte Projekt-Einstellung lesen; eine beschädigte Angabe verhindert nie das Öffnen. */
async function loadSetting(store: CampaignStore, key: string): Promise<unknown> {
  try {
    const raw = await store.loadSetting(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [theme, setTheme] = useState<Theme>(() => readLocal<Theme>(THEME_KEY, 'dark'));
  const [recent, setRecent] = useState<RecentCampaign[]>(() => readLocal<RecentCampaign[]>(RECENT_KEY, []));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [importState, setImportState] = useState<ImportState | null>(null);

  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    writeLocal(THEME_KEY, theme);
  }, [theme]);

  const remember = useCallback((store: CampaignStore) => {
    if (!isTauri()) return;
    setRecent((list) => {
      const next = [{ dir: store.location, name: store.name, openedAt: Date.now() }, ...list.filter((r) => r.dir !== store.location)].slice(0, 8);
      writeLocal(RECENT_KEY, next);
      return next;
    });
  }, []);

  const start = useCallback(
    async (open: () => Promise<CampaignStore>) => {
      setBusy(true);
      setError(null);
      try {
        const store = await open();
        const pages = await store.loadPages();
        const world = reviveWorld(await loadSetting(store, 'world'));
        const layout = reviveLayout(await loadSetting(store, 'layout'), pages);
        const table = reviveTable(await loadSetting(store, 'table'));
        const log = reviveLog(await loadSetting(store, 'log'));
        const events = reviveEvents(await loadSetting(store, 'events'));
        const story = reviveStory(await loadSetting(store, 'story'));
        const transit = reviveTransit(await loadSetting(store, 'transit'));
        setWs(new Workspace(store, pages, undefined, world, layout, table, log, events, story, transit));
        remember(store);
        if (!isTauri()) writeLocal(PREVIEW_KEY, true);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [remember],
  );

  /** LegendKeeper-Sicherung → neue Kampagne. Erst prüfen, dann Ordner wählen, dann anlegen. */
  const importLk = useCallback(async (file: File) => {
    setError(null);
    let store: CampaignStore | null = null;
    try {
      const prepared = await prepareLkImport(new Uint8Array(await file.arrayBuffer()));
      const name = file.name.replace(/\.lk$/i, '').trim() || 'LegendKeeper';
      const parent = await pickFolder(`Wo soll die Kampagne „${name}“ liegen?`);
      if (!parent) return;
      setBusy(true);
      setImportState({ phase: 'working', done: 0, total: 0 });
      store = await TauriStore.create(joinPath(parent, name), name);
      const outcome = await runLkImport(store, prepared, (done, total) => setImportState({ phase: 'working', done, total }));
      await store.close();
      setImportState({ phase: 'done', outcome, dir: store.location });
    } catch (e) {
      setImportState(null);
      if (store) await store.close().catch(() => undefined);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  /** Projektdatei (.weltwerk) → neuer Projektordner → öffnen wie gewohnt. Ein vorhandenes Projekt wird nie überschrieben. */
  const openProjectFile = useCallback(async () => {
    setError(null);
    try {
      const file = await pickProjectFile();
      if (!file) return;
      const parent = await pickFolder('Wo soll das Projekt liegen? (neuer oder leerer Ordner)');
      if (!parent) return;
      await start(async () => TauriStore.open(await importProject(file, parent)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [start]);

  // Beim Start die zuletzt benutzte Kampagne wieder öffnen.
  useEffect(() => {
    const last = readLocal<RecentCampaign[]>(RECENT_KEY, [])[0];
    if (isTauri() && last) void start(() => TauriStore.open(last.dir));
    else if (!isTauri() && readLocal(PREVIEW_KEY, false)) void start(() => BrowserStore.open());
    else setBusy(false);
  }, [start]);

  // Nie Daten verlieren: vor dem Schließen alles schreiben.
  useEffect(() => {
    if (!ws) return;
    if (isTauri()) {
      let off: (() => void) | undefined;
      let cancelled = false;
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) =>
        getCurrentWindow()
          .onCloseRequested(async () => {
            flushEditors();
            // Änderungen des Spielleiters an Figuren gehen sonst erst nach 700 ms in den Ausgang – vorher sichern.
            playerLinkFor(ws).captureNow();
            await ws.flush();
          })
          .then((fn) => {
            if (cancelled) fn();
            else off = fn;
          }),
      );
      return () => {
        cancelled = true;
        off?.();
      };
    }
    const before = (e: BeforeUnloadEvent) => {
      flushEditors();
      playerLinkFor(ws).captureNow();
      void ws.flush();
      if (ws.hasUnsaved()) e.preventDefault();
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [ws]);

  const leave = async () => {
    if (!ws) return;
    flushEditors();
    await ws.flush();
    await ws.store.close();
    if (!isTauri()) writeLocal(PREVIEW_KEY, false);
    setWs(null);
  };

  if (ws) {
    return <Shell key={ws.store.location} ws={ws} theme={theme} onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} onLeave={() => void leave()} />;
  }
  return (
    <StartScreen
      recent={recent}
      error={error}
      busy={busy}
      onOpenDir={(dir) => void start(() => TauriStore.open(dir))}
      onCreate={(parent, name) => void start(() => TauriStore.create(joinPath(parent, name), name))}
      onPreview={() => void start(() => BrowserStore.open())}
      importState={importState}
      onImportFile={(file) => void importLk(file)}
      onOpenProjectFile={() => void openProjectFile()}
      onImportOpen={(dir) => {
        setImportState(null);
        void start(() => TauriStore.open(dir));
      }}
      onForget={(dir) =>
        setRecent((list) => {
          const next = list.filter((r) => r.dir !== dir);
          writeLocal(RECENT_KEY, next);
          return next;
        })
      }
    />
  );
}
