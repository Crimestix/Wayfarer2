import { mergePage } from '../domain/mergePage';
import { buildPlacements, type PlacementIndex } from '../domain/placements';
import { buildTree, type TreeIndex } from '../domain/tree';
import { EMPTY_WORLD, type World } from '../domain/calendar';
import { EMPTY_EVENTS, type WorldEvent } from '../domain/events';
import { EMPTY_LAYOUT, type Layout } from '../domain/home';
import { EMPTY_LOG, type SessionLog } from '../domain/sessionLog';
import { EMPTY_STORY, questionIndex, type QuestionUse, type StoryData } from '../domain/questions';
import { EMPTY_TABLE, type Table } from '../domain/table';
import { EMPTY_TRANSIT, type TransitData } from '../domain/transit';
import type { Page } from '../domain/types';
import type { CampaignStore } from './store';

export type SaveState = 'saved' | 'pending' | 'saving' | 'error';

/** Schlüssel der Projekt-Einstellungen in der Ablage. */
export type SettingKey = 'world' | 'layout' | 'table' | 'log' | 'events' | 'story' | 'transit';

/**
 * Hält alle Seiten einer Kampagne im Speicher und schreibt Änderungen gesammelt in die Ablage.
 * Jede Änderung ist sofort im Speicher; geschrieben wird kurz danach – oder sofort mit `flush()`.
 */
export class Workspace {
  private pages = new Map<string, Page>();
  private dirty = new Set<string>();
  /** Geänderte Projekt-Einstellungen (Kalender, Startseite …), die noch geschrieben werden müssen. */
  private dirtySettings = new Set<SettingKey>();
  private removed = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();
  private cachedAll: Page[] | null = null;
  private cachedTree: TreeIndex | null = null;
  private cachedPlacements: PlacementIndex | null = null;
  private cachedQuestions: Map<string, QuestionUse[]> | null = null;
  version = 0;
  saveState: SaveState = 'saved';
  lastError: string | null = null;

  constructor(
    readonly store: CampaignStore,
    pages: Page[],
    private delayMs = 400,
    /** Kalender und „heute“ der Welt. */
    public world: World = EMPTY_WORLD,
    /** Startseite und Schnelllinks. */
    public layout: Layout = EMPTY_LAYOUT,
    /** Spieltisch: Flächen, Uhren, gemerkte Aufstellungen. */
    public table: Table = EMPTY_TABLE,
    /** Mitschrift der Spielabende. */
    public log: SessionLog = EMPTY_LOG,
    /** Ereignisse im Kalender der Welt. */
    public events: WorldEvent[] = EMPTY_EVENTS,
    /** Geschichte: Fragen, die an vielen Stellen im Text stehen können. */
    public story: StoryData = EMPTY_STORY,
    /** Liniennetz: benannte Linien für Verbindungen auf allen Karten. */
    public transit: TransitData = EMPTY_TRANSIT,
  ) {
    for (const p of pages) this.pages.set(p.id, p);
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = (): number => this.version;

  /** `pages: false`: an den Seiten hat sich nichts getan – Liste und Baum bleiben, wie sie sind. */
  private emit(pages = true) {
    this.version++;
    if (pages) {
      this.cachedAll = null;
      this.cachedTree = null;
      this.cachedPlacements = null;
      this.cachedQuestions = null;
    }
    for (const fn of this.listeners) fn();
  }

  get(id: string | null | undefined): Page | undefined {
    return id ? this.pages.get(id) : undefined;
  }

  all(): Page[] {
    this.cachedAll ??= [...this.pages.values()];
    return this.cachedAll;
  }

  tree(): TreeIndex {
    this.cachedTree ??= buildTree(this.pages.values());
    return this.cachedTree;
  }

  /** Verweis-Einträge („Erscheint auch unter“), die gerade zu sehen sind. */
  placements(): PlacementIndex {
    this.cachedPlacements ??= buildPlacements(this.pages.values());
    return this.cachedPlacements;
  }

  /** Wo jede Frage im Text steht (Seiten nicht im Papierkorb, alle Reiter). */
  questionUses(id: string): QuestionUse[] {
    this.cachedQuestions ??= questionIndex(this.pages.values());
    return this.cachedQuestions.get(id) ?? [];
  }

  /** Neue oder geänderte Seiten übernehmen. `immediate` schreibt ohne Wartezeit. */
  put(pages: Page[], opts: { immediate?: boolean } = {}): void {
    if (pages.length === 0) return;
    for (const p of pages) {
      this.pages.set(p.id, p);
      this.dirty.add(p.id);
      this.removed.delete(p.id);
    }
    this.schedule(opts.immediate === true);
    this.emit();
  }

  /** Ändert eine Seite über eine Funktion; liefert die neue Fassung. */
  update(id: string, change: (p: Page) => Page, opts: { immediate?: boolean } = {}): Page | undefined {
    const cur = this.pages.get(id);
    if (!cur) return undefined;
    const next = { ...change(cur), updatedAt: Date.now() };
    this.put([next], opts);
    return next;
  }

  /** Endgültig entfernen (nur aus dem Papierkorb heraus). */
  remove(ids: string[]): void {
    for (const id of ids) {
      this.pages.delete(id);
      this.dirty.delete(id);
      this.removed.add(id);
    }
    this.schedule(true);
    this.emit();
  }

  /** Kalender oder „heute“ ändern; wird sofort geschrieben. */
  setWorld(world: World): void {
    this.world = world;
    this.dirtySettings.add('world');
    this.schedule(true);
    this.emit();
  }

  /** Startseite oder Schnelllinks ändern; wird sofort geschrieben. */
  setLayout(layout: Layout): void {
    this.layout = layout;
    this.dirtySettings.add('layout');
    this.schedule(true);
    this.emit();
  }

  /** Spieltisch ändern (Flächen, Uhren, Aufstellungen); wird sofort geschrieben. */
  setTable(table: Table): void {
    if (table === this.table) return;
    this.table = table;
    this.dirtySettings.add('table');
    this.schedule(true);
    this.emit(false);
  }

  /** Mitschrift ändern; wird sofort geschrieben. */
  setLog(log: SessionLog): void {
    if (log === this.log) return;
    this.log = log;
    this.dirtySettings.add('log');
    this.schedule(true);
    this.emit(false);
  }

  /** Ereignisse des Kalenders ändern; wird sofort geschrieben. */
  setEvents(events: WorldEvent[]): void {
    if (events === this.events) return;
    this.events = events;
    this.dirtySettings.add('events');
    this.schedule(true);
    this.emit(false);
  }

  /** Fragen der Geschichte ändern; wird sofort geschrieben. */
  setStory(story: StoryData): void {
    if (story === this.story) return;
    this.story = story;
    this.dirtySettings.add('story');
    this.schedule(true);
    this.emit(false);
  }

  /** Linien des Netzes ändern; wird sofort geschrieben. */
  setTransit(transit: TransitData): void {
    if (transit === this.transit) return;
    this.transit = transit;
    this.dirtySettings.add('transit');
    this.schedule(true);
    this.emit(false);
  }

  private settingValue(key: SettingKey): unknown {
    switch (key) {
      case 'world':
        return this.world;
      case 'layout':
        return this.layout;
      case 'table':
        return this.table;
      case 'log':
        return this.log;
      case 'events':
        return this.events;
      case 'story':
        return this.story;
      case 'transit':
        return this.transit;
    }
  }

  hasUnsaved(): boolean {
    return this.dirty.size > 0 || this.removed.size > 0 || this.dirtySettings.size > 0 || this.saveState === 'saving';
  }

  private setState(s: SaveState, error: string | null = null) {
    if (this.saveState === s && this.lastError === error) return;
    this.saveState = s;
    this.lastError = error;
    this.emit(false);
  }

  private schedule(immediate: boolean) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.saveState !== 'saving') this.setStateQuiet('pending');
    if (immediate) void this.flush();
    else this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  private setStateQuiet(s: SaveState) {
    this.saveState = s;
  }

  /** Schreibt alles Ausstehende. Mehrere Aufrufe laufen nacheinander, nie gleichzeitig. */
  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.chain = this.chain.then(() => this.writeNow());
    return this.chain;
  }

  /**
   * Schreibt viele Seiten ganz oder gar nicht (Zeitleisten-Import). `setting` wird zuerst gesichert – die Sicherung liegt
   * also, bevor sich etwas ändert. Erst wenn die Ablage alles angenommen hat, gelten die Seiten auch im Speicher;
   * scheitert etwas, ist nirgends etwas verändert, und der Fehler wird geworfen. `expected`: die Fassungen, auf denen die
   * Änderung beruht – hat sich inzwischen eine geändert, wird nichts geschrieben.
   */
  async commit(pages: readonly Page[], opts: { setting?: { key: string; value: string }; expected?: readonly Page[] } = {}): Promise<void> {
    await this.flush();
    if (this.saveState === 'error') throw new Error(this.lastError ?? 'Speichern fehlgeschlagen');
    const run = this.chain.then(async () => {
      if ((opts.expected ?? []).some((p) => this.pages.get(p.id) !== p)) throw new Error('Eine der Seiten hat sich gerade geändert. Bitte noch einmal versuchen.');
      const before = new Map(pages.map((p) => [p.id, this.pages.get(p.id)]));
      const { setting } = opts;
      const rest = (): SaveState => (this.dirty.size > 0 || this.removed.size > 0 || this.dirtySettings.size > 0 ? 'pending' : 'saved');
      this.setState('saving');
      let old: string | null = null;
      let saved = false;
      try {
        if (setting) old = await this.store.loadSetting(setting.key);
        saved = true;
        if (setting) await this.store.saveSetting(setting.key, setting.value);
        if (pages.length > 0) await this.store.putPages([...pages]);
      } catch (e) {
        // Die frühere Sicherung gilt wieder; gelingt das nicht, schadet die neue nicht – sie findet nichts zum Zurücknehmen.
        if (setting && saved) await this.store.saveSetting(setting.key, old ?? 'null').catch(() => undefined);
        this.setState(rest());
        throw e instanceof Error ? e : new Error(String(e));
      }
      for (const p of pages) {
        const cur = this.pages.get(p.id);
        const was = before.get(p.id);
        if (cur === was) this.pages.set(p.id, p);
        else if (cur && was) {
          // Während des Schreibens wurde die Seite geändert: beides gilt, im Zweifel das eben von Hand Geänderte.
          this.pages.set(p.id, mergePage(was, p, cur));
          this.dirty.add(p.id);
        }
        // Sonst wurde sie währenddessen endgültig gelöscht – dabei bleibt es.
      }
      this.saveState = rest();
      if (this.saveState === 'pending') this.schedule(false);
      this.emit();
    });
    // Ein Fehler hier darf spätere Schreibvorgänge nicht aufhalten.
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async writeNow(): Promise<void> {
    if (this.dirty.size === 0 && this.removed.size === 0 && this.dirtySettings.size === 0) {
      if (this.saveState !== 'saved' && this.saveState !== 'error') this.setState('saved');
      return;
    }
    const ids = [...this.dirty];
    const gone = [...this.removed];
    const pages = ids.map((id) => this.pages.get(id)).filter((p): p is Page => p !== undefined);
    const settings = [...this.dirtySettings];
    this.dirty.clear();
    this.removed.clear();
    this.dirtySettings.clear();
    this.setState('saving');
    try {
      if (pages.length > 0) await this.store.putPages(pages);
      if (gone.length > 0) await this.store.deletePages(gone);
      for (const key of settings) await this.store.saveSetting(key, JSON.stringify(this.settingValue(key)));
      this.setState(this.dirty.size > 0 || this.removed.size > 0 || this.dirtySettings.size > 0 ? 'pending' : 'saved');
    } catch (e) {
      for (const key of settings) this.dirtySettings.add(key);
      // Nichts geht verloren: alles bleibt vorgemerkt und wird erneut versucht.
      for (const id of ids) if (this.pages.has(id)) this.dirty.add(id);
      for (const id of gone) if (!this.pages.has(id)) this.removed.add(id);
      this.setState('error', e instanceof Error ? e.message : String(e));
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.flush(), 3000);
    }
  }
}
