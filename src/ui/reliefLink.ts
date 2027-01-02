/**
 * Verbindung zu RELIEF für die offene Kampagne: startet den Dienst der Rust-Seite, hält RELIEF auf dem Laufenden und
 * führt seine Wünsche aus. Gelesen wird nur; an der Kampagne ändert sich dadurch nichts.
 */
import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { changeMessages, fullMessage, readCommand, reliefState, RELIEF_VERSION, type ReliefMessage, type ReliefState } from '../domain/reliefBridge';
import { ONLY_IN_APP } from '../storage/projectFile';
import { isTauri } from '../storage/tauriStore';
import type { Workspace } from '../storage/workspace';
import { readLocal, writeLocal, type AppApi } from './context';

/** Wo die RELIEF-Datei auf diesem Rechner liegt (gilt für alle Kampagnen). */
const FILE_KEY = 'wf2:relief-file';
/** Nach so vielen Nachrichten geht wieder ein vollständiger Stand hinaus, damit die Liste nicht endlos wächst. */
const FULL_AFTER = 200;
const DELAY_MS = 300;
const STATUS_MS = 2000;

export type ReliefLinkState = 'off' | 'waiting' | 'connected';

type Send = (message: string, reset: boolean) => Promise<unknown>;

/** Schickt den Stand einer Kampagne: erst ganz, dann nur Änderungen, gesammelt nach kurzer Pause. */
export class ReliefFeed {
  private last: ReliefState | null = null;
  private sent = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private off: (() => void) | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private ws: Workspace, private send: Send) {}

  private state(): ReliefState {
    return reliefState(this.ws.all(), this.ws.world, this.ws.events);
  }

  private post(message: ReliefMessage, reset = false): void {
    this.sent = reset ? 1 : this.sent + 1;
    // Der Reihe nach: eine Änderung darf den Stand, auf dem sie beruht, nie überholen.
    this.chain = this.chain.then(() => this.send(JSON.stringify(message), reset)).catch(() => undefined);
  }

  /** Beginnt mit dem vollständigen Stand; löst auf, sobald er hinausgegangen ist. */
  start(): Promise<unknown> {
    this.stop();
    this.last = this.state();
    this.post(fullMessage(this.ws.store.name, this.last), true);
    this.off = this.ws.subscribe(() => {
      this.timer ??= setTimeout(() => this.update(), DELAY_MS);
    });
    return this.chain;
  }

  private update(): void {
    this.timer = null;
    if (!this.last) return;
    const next = this.state();
    const messages = changeMessages(this.last, next);
    this.last = next;
    if (messages.length === 0) return;
    if (this.sent >= FULL_AFTER) this.post(fullMessage(this.ws.store.name, next), true);
    else for (const m of messages) this.post(m);
  }

  reply(command: string, error?: string): void {
    this.post({ v: RELIEF_VERSION, art: 'antwort', befehl: command, ok: error === undefined, ...(error !== undefined ? { grund: error } : {}) });
  }

  stop(): void {
    this.off?.();
    this.off = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.last = null;
  }
}

async function pickReliefFile(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ title: 'RELIEF-Datei wählen', multiple: false, directory: false, filters: [{ name: 'RELIEF', extensions: ['html'] }] });
  return typeof res === 'string' ? res : null;
}

/** Der Knopf „RELIEF“: `open` startet und zeigt RELIEF, `pick` wählt vorher eine andere Datei. */
export function useRelief(ws: Workspace, app: Pick<AppApi, 'openPage' | 'notify'>): { state: ReliefLinkState; open: () => void; pick: () => void } {
  const [state, setState] = useState<ReliefLinkState>('off');
  const feed = useRef<ReliefFeed | null>(null);
  const busy = useRef(false);
  const api = useRef(app);
  useEffect(() => {
    api.current = app;
  });

  // Wünsche von RELIEF. Eine Seite öffnen heißt auch am Spieltisch nur ansehen (siehe openPage).
  useEffect(() => {
    if (!isTauri()) return undefined;
    let off: (() => void) | undefined;
    let gone = false;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<string>('relief-befehl', (e) => {
          const command = readCommand(e.payload);
          if (!command || !feed.current) return;
          const page = ws.get(command.seite);
          if (!page || page.deletedAt !== null) {
            feed.current.reply(command.id, 'Diese Seite gibt es in Weltwerk nicht mehr.');
            return;
          }
          api.current.openPage(page.id);
          void invoke('window_front');
          feed.current.reply(command.id);
        }),
      )
      .then((fn) => {
        if (gone) fn();
        else off = fn;
      });
    return () => {
      gone = true;
      off?.();
    };
  }, [ws]);

  // Andere Kampagne oder Projektübersicht: die Verbindung endet, RELIEF zeigt „Getrennt“.
  useEffect(
    () => () => {
      if (!feed.current) return;
      feed.current.stop();
      feed.current = null;
      void invoke('relief_stop');
    },
    [ws],
  );

  const running = state !== 'off';
  useEffect(() => {
    if (!running) return undefined;
    const look = () =>
      void invoke<{ running: boolean; connected: boolean }>('relief_status')
        .then((s) => setState(s.running ? (s.connected ? 'connected' : 'waiting') : 'off'))
        .catch(() => undefined);
    const t = setInterval(look, STATUS_MS);
    return () => clearInterval(t);
  }, [running]);

  const show = useCallback(
    async (choose: boolean) => {
      if (!isTauri()) {
        api.current.notify({ text: ONLY_IN_APP });
        return;
      }
      if (busy.current) return;
      busy.current = true;
      try {
        if (!choose && feed.current) {
          const now = await invoke<{ running: boolean; connected: boolean }>('relief_status');
          if (now.connected) {
            // Zwei offene Fenster von RELIEF überschrieben sich gegenseitig die Welt.
            api.current.notify({ text: 'RELIEF ist schon offen und verbunden. Du findest es in deinem Browser.' });
            return;
          }
          if (now.running) {
            await invoke('relief_show');
            return;
          }
        }
        let file = choose ? null : readLocal<string | null>(FILE_KEY, null);
        const start = async (path: string) => {
          await invoke('relief_start', { file: path, key: `${crypto.randomUUID()}${crypto.randomUUID()}` });
          writeLocal(FILE_KEY, path);
        };
        let started = false;
        if (file) {
          try {
            await start(file);
            started = true;
          } catch (e) {
            // Datei verschoben oder gelöscht: gleich neu wählen lassen. Anderes (Anschluss belegt) sagt die Meldung.
            if (!String(e).includes('Datei')) throw e;
          }
        }
        if (!started) {
          file = await pickReliefFile();
          if (!file) return;
          await start(file);
        }
        feed.current?.stop();
        feed.current = new ReliefFeed(ws, (message, reset) => invoke('relief_publish', { message, reset }));
        await feed.current.start();
        setState('waiting');
        await invoke('relief_show');
      } catch (e) {
        api.current.notify({ text: e instanceof Error ? e.message : String(e) });
      } finally {
        busy.current = false;
      }
    },
    [ws],
  );

  return { state, open: useCallback(() => void show(false), [show]), pick: useCallback(() => void show(true), [show]) };
}
