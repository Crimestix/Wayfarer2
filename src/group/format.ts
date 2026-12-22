/** Anzeigehilfen der Gruppe: Reihenfolge mit Behältern, kurze Zeilen, Uhrzeiten, „Hat sich etwas geändert?“. Rein. */
import type { CharEntries } from '../domain/charDoc';
import type { GroupItem, GroupNote, GroupQuest } from '../domain/group';
import { formatKg } from '../domain/sheetPlay';

/** Behälter, darunter eingerückt ihr Inhalt. Jeder Gegenstand steht genau einmal da, auch wenn Behälter im Kreis liegen. */
export function nestedItems(items: readonly GroupItem[]): { item: GroupItem; depth: number }[] {
  const out: { item: GroupItem; depth: number }[] = [];
  const seen = new Set<string>();
  const put = (item: GroupItem, depth: number): void => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    out.push({ item, depth });
    for (const x of items) if (x.container === item.id) put(x, depth + 1);
  };
  const ids = new Set(items.map((i) => i.id));
  for (const i of items) if (i.container === null || !ids.has(i.container)) put(i, 0);
  for (const i of items) put(i, 0);
  return out;
}

const count = (n: number): string => String(n).replace('.', ',');

/** „3 × Heiltrank“; einzeln und bei „zu viel genommen“ nur der Name (das sagt der Hinweis). */
export const itemTitle = (i: Pick<GroupItem, 'qty' | 'name'>): string => (i.qty === 1 || i.qty < 0 ? i.name : `${count(i.qty)} × ${i.name}`);

/** Kleine Zeile unter dem Namen. `where` = Name des Behälters, wenn die Liste nicht einrückt (Suche). */
export const itemLine = (i: GroupItem, where = ''): string =>
  [i.kindLabel, where ? `in ${where}` : '', i.carrier ? `bei ${i.carrier}` : '', i.totalWeight > 0 ? formatKg(i.totalWeight) : '', i.cost, i.item.note.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' · ');

/** Kleine Zeile einer Quest: Auftraggeber, Ort, Belohnung – sonst der Anfang des Textes. */
export const questLine = (q: GroupQuest): string => [q.giver && `von ${q.giver}`, q.place, q.reward && `Belohnung: ${q.reward}`].filter(Boolean).join(' · ') || q.text.replace(/\s+/g, ' ').trim().slice(0, 160);

/** Anfang des Textes; ohne Titel steht seine erste Zeile schon oben. */
export const noteLine = (n: GroupNote): string => (n.title || !n.excerpt.startsWith(n.label) ? n.excerpt : n.excerpt.slice(n.label.length).trim());

const two = (n: number): string => String(n).padStart(2, '0');

/** „gerade eben“, „vor 12 Min.“, „14:32“, „gestern 14:32“, „3. 12.“ */
export function whenText(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const d = new Date(at);
  const today = new Date(now);
  const clock = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (at >= day) return clock;
  const before = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime();
  if (at >= before) return `gestern ${clock}`;
  const date = `${d.getDate()}. ${d.getMonth() + 1}.`;
  return d.getFullYear() === today.getFullYear() ? date : `${date} ${d.getFullYear()}`;
}

/**
 * Kennzeichen dessen, was **andere** Geräte geschrieben haben: ändert sich, sobald von ihnen etwas Neues ankommt, nie
 * durch eigene neue Einträge. Leer = von anderen steht nichts da.
 */
export function foreignMark(e: CharEntries, device: string): string {
  let n = 0;
  let sum = 0;
  for (const [path, { s }] of Object.entries(e)) {
    if (s.by === device) continue;
    n += 1;
    const text = `${path}|${s.at}|${s.n}|${s.by}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    // Summe statt Kette: die Reihenfolge der Einträge spielt keine Rolle.
    sum = (sum + h) >>> 0;
  }
  return n === 0 ? '' : `${n}.${sum.toString(36)}`;
}
