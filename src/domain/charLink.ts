/**
 * Weltwerk ↔ Dienst für Spielerfiguren: was Weltwerk beim Verbinden meldet, was aus dem Ausgang hinausgeht, ob alle
 * Figuren gesichert sind (bevor ein Tisch aufgelöst wird), Beschriftungen für den Verlauf und die Angebote am Spieltisch.
 * Rein – die Verbindung selbst hält ui/playerLink.
 */
import { replaceInlineBlockInPage } from './blocks';
import { parseCharPath, type CharEntries, type Json, type LostValue } from './charDoc';
import { splitEntries } from './charOutbox';
import { addHistory, characterBlock, charPageId, isCharPageId, partyOffers, type CharacterBlock } from './charPage';
import type { PlayerAccount, PushMessage } from './playerProtocol';

export { splitEntries } from './charOutbox';
import { parseBuildPath } from './build';
import { ABILITIES, STATE, COINS } from './sheet';
import type { StatField } from './stats';
import type { Page, SidebarBlock } from './types';

/** Die Figur einer Seite – nur auf ihrer eigenen Seite `pc-<id>` (eine Kopie des Bausteins anderswo zählt nie). */
export function ownCharBlock(page: Page): CharacterBlock | undefined {
  if (!isCharPageId(page.id)) return undefined;
  const b = characterBlock(page);
  return b && charPageId(b.char.id) === page.id ? b : undefined;
}

/** Alle Figuren-Seiten der Kampagne (auch im Papierkorb – sonst entstünde dort eine zweite). */
export function charPages(pages: readonly Page[]): { page: Page; block: CharacterBlock }[] {
  const out: { page: Page; block: CharacterBlock }[] = [];
  for (const page of pages) {
    const block = ownCharBlock(page);
    if (block) out.push({ page, block });
  }
  return out;
}

/** Was Weltwerk schon kennt (für `sync`): Figur → gespeicherter Stand. */
export function knownRevs(pages: readonly Page[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { block } of charPages(pages)) out[block.char.id] = block.char.rev;
  return out;
}

/** Was aus den Ausgängen aller Figuren noch zum Dienst muss. */
export function pendingPushes(pages: readonly Page[]): PushMessage[] {
  const out: PushMessage[] = [];
  for (const { block } of charPages(pages)) {
    if (!block.outbox) continue;
    for (const e of splitEntries(block.outbox)) out.push({ t: 'push', char: block.char.id, e });
  }
  return out;
}

/** Beim Dienst Verdrängtes (Nachricht `lost`) in den Verlauf der Figur – Werte und Seite bleiben, wie sie sind. */
export function withLost(page: Page, lost: readonly LostValue[]): Page {
  const block = ownCharBlock(page);
  if (!block || lost.length === 0) return page;
  const history = addHistory(block.history, lost);
  if (history.length === block.history.length && history.every((h, i) => h === block.history[i])) return page;
  return replaceInlineBlockInPage(page, block.id, { ...block, history }) ?? page;
}

/** Pfade aus dem Ausgang nehmen (der Dienst hat sie abgelehnt; der Wert bleibt auf der Seite). */
export function dropFromOutbox(page: Page, paths: readonly string[]): Page {
  const block = ownCharBlock(page);
  if (!block?.outbox) return page;
  const drop = new Set(paths);
  const left: CharEntries = {};
  for (const [path, entry] of Object.entries(block.outbox)) if (paths.length > 0 && !drop.has(path)) left[path] = entry;
  const next: CharacterBlock = { ...block };
  if (Object.keys(left).length) next.outbox = left;
  else delete next.outbox;
  return replaceInlineBlockInPage(page, block.id, next) ?? page;
}

/**
 * Figuren, die beim Dienst neuer sind als in der Kampagne gespeichert (`server`: Figur → Stand beim Dienst). Leer =
 * alles gesichert, der Tisch darf aufgelöst werden.
 */
export function unsecuredChars(server: Readonly<Record<string, number>>, pages: readonly Page[]): string[] {
  const known = knownRevs(pages);
  return Object.entries(server)
    .filter(([id, rev]) => (known[id] ?? -1) < rev)
    .map(([id]) => id)
    .sort();
}

/**
 * Bilder von Figuren, die noch nicht im Kampagnenordner liegen (`images`: Prüfsumme → Datei; `gone`: beim Dienst nicht
 * mehr vorhanden). Weltwerk holt sie bei jedem Abgleich wieder, bis es klappt – und löscht vorher keinen Tisch.
 */
export function missingCharImages(pages: readonly Page[], images: Readonly<Record<string, string>>, gone: ReadonlySet<string> = new Set()): { page: string; hash: string }[] {
  const out: { page: string; hash: string }[] = [];
  for (const { page, block } of charPages(pages)) {
    const img = block.char.e['img']?.v;
    if (typeof img !== 'string' || !/^[0-9a-f]{64}$/.test(img) || images[img] || gone.has(img)) continue;
    out.push({ page: page.id, hash: img });
  }
  return out;
}

/** Name eines Spielers nach seiner Kennung (leer, wenn unbekannt). */
export function ownerName(accounts: readonly PlayerAccount[], owner: string): string {
  return accounts.find((a) => a.id === owner)?.name ?? '';
}

/** Platz einer neuen Figuren-Seite: hinter allen obersten Seiten (sie steht im Bereich „Gruppe“). */
export function nextRootOrder(pages: readonly Page[]): number {
  let max = 0;
  for (const p of pages) if (p.parentId === null && p.order > max) max = p.order;
  return max + 1;
}

/** Kennung des Bildes einer Figur in der Seitenleiste. */
export const charImageBlockId = (pageId: string): string => `${pageId}-img`;

/**
 * Das Bild der Figur in die Seitenleiste (das erste Bild dort ist auch das Bild am Spieltisch). `file` null = Bild
 * entfernt. Andere Blöcke der Seitenleiste bleiben, wie sie sind.
 */
export function withCharImage(page: Page, file: string | null): Page {
  const id = charImageBlockId(page.id);
  const has = page.blocks.some((b) => b.id === id);
  if (file === null) return has ? { ...page, blocks: page.blocks.filter((b) => b.id !== id) } : page;
  const block: SidebarBlock = { id, kind: 'image', file, caption: '' };
  return { ...page, blocks: has ? page.blocks.map((b) => (b.id === id ? block : b)) : [block, ...page.blocks] };
}

/** Neue Figuren am Spieltisch anbieten: nicht in der Gruppe und noch nicht weggeklickt. Nie selbst aufnehmen. */
export function freshOffers(party: readonly string[], pages: readonly Page[], dismissed: readonly string[]): Page[] {
  const gone = new Set(dismissed);
  return partyOffers(party, pages).filter((p) => !gone.has(p.id));
}

// ---------------------------------------------------------------- Verlauf lesbar

const STATE_LABELS: Record<string, string> = {
  [STATE.tempHp]: 'Temporäre TP',
  [STATE.deathOk]: 'Todesrettungswürfe (Erfolge)',
  [STATE.deathFail]: 'Todesrettungswürfe (Fehlschläge)',
  [STATE.inspiration]: 'Inspiration',
  ...Object.fromEntries(COINS.map((c) => [c.key, c.name])),
};

const ITEM_LABELS: Record<string, string> = { ref: 'Verweis', name: 'Name', qty: 'Menge', eq: 'angelegt', att: 'eingestimmt', note: 'Notiz' };

/** Beschriftung eines Pfades für den Verlauf: „Stärke“, „Inventar · Seil · Menge“ … */
export function pathLabel(path: string, fields: readonly StatField[], e: CharEntries): string {
  const p = parseCharPath(path);
  if (!p) return buildPathLabel(path) ?? path;
  switch (p.kind) {
    case 'name':
      return 'Name';
    case 'image':
      return 'Bild';
    case 'notes':
      return 'Notizen';
    case 'value':
      return fields.find((f) => f.id === p.field)?.name ?? p.field;
    case 'state':
      return STATE_LABELS[p.key] ?? p.key;
    case 'item': {
      const name = e[`inv/${p.item}/name`]?.v;
      return `Inventar · ${typeof name === 'string' && name.trim() ? name.trim() : 'Gegenstand'} · ${ITEM_LABELS[p.key] ?? p.key}`;
    }
  }
}

/** Wahlen des Charakterbaus für den Verlauf („Attribute · Grundwert Stärke“); null = kein Pfad des Charakterbaus. */
export function buildPathLabel(path: string): string | null {
  const b = parseBuildPath(path);
  if (!b) return null;
  const ab = (k: string) => ABILITIES.find((a) => a.key === k)?.label ?? k;
  switch (b.kind) {
    case 'level':
      return `Charakterbau · Klasse auf Stufe ${b.n}`;
    case 'subclass':
      return 'Charakterbau · Unterklasse';
    case 'species':
      return 'Charakterbau · Spezies';
    case 'background':
      return 'Charakterbau · Hintergrund';
    case 'abilityMethod':
      return 'Attribute · Verfahren';
    case 'abilityBase':
      return `Attribute · Grundwert ${ab(b.ability)}`;
    case 'abilityBonus':
      return `Attribute · Zusatzbonus ${ab(b.ability)}`;
    case 'abilityRolls':
      return 'Attribute · Würfe';
    case 'choice':
      return `Charakterbau · Wahl (Stufe ${b.level})`;
    case 'equip':
      return 'Charakterbau · Startausrüstung';
  }
}

/** Ein Wert für den Verlauf als kurzer Text. */
export function valueText(v: Json): string {
  if (v === null) return '(entfernt)';
  if (v === true) return 'ja';
  if (v === false) return 'nein';
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 80)} …` : v || '(leer)';
  if (!Array.isArray(v) && typeof v['cur'] === 'number' && typeof v['max'] === 'number') return `${v['cur']} / ${v['max']}`;
  return JSON.stringify(v).slice(0, 80);
}

/** Wer einen Wert gesetzt hatte: der Spielleiter oder ein Gerät des Spielers. */
export const lostBy = (l: LostValue): string => (l.s.by === 'sl' ? 'Spielleiter' : 'Spieler');
