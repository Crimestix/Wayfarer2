/**
 * Gruppe ↔ Weltwerk-Seite (Vertrag: docs/gruppe.md). Das gemeinsame Dokument der Gruppe steht in Weltwerk auf **einer**
 * Seite mit fester Kennung im Bereich „Gruppe“, im Baustein `group`: die Einträge samt Stempeln, der Tisch, an dem
 * dieser Stand gilt, der Verlauf (Verdrängtes) und der Ausgang.
 *
 * Titel und übriger Text der Seite gehören dem Spielleiter: Sie werden hier nie berührt und gehen nie hinaus. Rein – die
 * Verbindung hält ui/playerLink.
 */
import { inlineBlock, replaceInlineBlockInPage, type BlockData } from './blocks';
import { compareStamp, entriesSince, isStamp, jsonBytes, mergeEntries, reviveCharDoc, reviveEntries, reviveLost, sameJson, type CharEntries, type LostValue, type Stamp } from './charDoc';
import { valueText } from './charLink';
import { lackingAt, splitEntries } from './charOutbox';
import { addHistory } from './charPage';
import { emptyGroup, groupPathLabel, groupView, isBooking, QUEST_STATES } from './group';
import { joinedTexts, textLabel, type TextConflict } from './charTexts';
import { newPage } from './pages';
import type { CharChanges } from './sheet';
import { GROUP_DOC, PUSH_LIMIT, type PushMessage } from './playerProtocol';
import type { RulesLookup } from './rulesPackage';
import type { DocNode, Page } from './types';

export type GroupBlock = Extract<BlockData, { kind: 'group' }>;

/** Feste Kennung der Seite. Andere Seiten tragen Zufallskennungen, `pc-…` (Figuren) oder `srd521-…`. */
export const GROUP_PAGE_ID = GROUP_DOC;
export const GROUP_BLOCK_ID = `${GROUP_PAGE_ID}-stand`;

export const isGroupPageId = (id: string): boolean => id === GROUP_PAGE_ID;

/** Der lebende Stand der Gruppe – nur auf ihrer eigenen Seite; jede Kopie des Bausteins ist ein Schnappschuss. */
export function ownGroupBlock(page: Page | undefined): GroupBlock | undefined {
  if (!page || !isGroupPageId(page.id)) return undefined;
  const b = inlineBlock(page, GROUP_BLOCK_ID);
  return b?.kind === 'group' ? b : undefined;
}

const blockNode = (data: GroupBlock): DocNode => ({ type: 'wwBlock', attrs: { data } });
const freshBlock = (table: string): GroupBlock => ({ kind: 'group', id: GROUP_BLOCK_ID, group: emptyGroup(), table, history: [] });

/** Neue Seite „Gruppe“: der Baustein, darunter ein leerer Absatz für den Spielleiter. */
export function newGroupPage(input: { table: string; order: number; now: number }): Page {
  return {
    ...newPage({ id: GROUP_PAGE_ID, parentId: null, order: input.order, now: input.now, title: 'Gruppe', area: 'party', icon: 'users' }),
    content: { type: 'doc', content: [blockNode(freshBlock(input.table)), { type: 'paragraph' }] },
  };
}

// ---------------------------------------------------------------- Verlauf

/** Ist die Notiz, die Quest oder der Schritt eines Pfades entfernt? */
function isGone(path: string, now: CharEntries): boolean {
  const at = path.slice(0, path.lastIndexOf('/'));
  return ['title', 'text'].every((k) => (now[`${at}/${k}`]?.v ?? null) === null);
}

/**
 * Was davon in den Verlauf gehört: keine Buchungen (die stehen selbst im Verlauf der Gruppe, verdrängte sind Doppel),
 * Häkchen und Anstecker nur, wenn ihr Ganzes entfernt wurde (dann kommen sie mit zurück), und kein Text, der im jetzigen
 * noch ganz enthalten ist (es wurde nur weitergeschrieben).
 */
function worthKeeping(l: LostValue, now: CharEntries): boolean {
  if (isBooking(l.path)) return false;
  if (/\/(pin|done|by)$/.test(l.path) && !isGone(l.path, now)) return false;
  const v = now[l.path]?.v;
  return !(typeof l.v === 'string' && (l.v.trim() === '' || (typeof v === 'string' && v.includes(l.v))));
}

const addLost = (block: GroupBlock, lost: readonly LostValue[]): GroupBlock => {
  const keep = lost.filter((l) => worthKeeping(l, block.group.e));
  return keep.length ? { ...block, history: addHistory(block.history, keep) } : block;
};

// ---------------------------------------------------------------- Schreiben

const withOutbox = (block: GroupBlock, outbox: CharEntries): GroupBlock => {
  const { outbox: _old, ...rest } = block;
  return Object.keys(outbox).length ? { ...rest, outbox } : rest;
};

/** Pfade, deren jetziger Wert nur in Weltwerk steht, weil der Dienst ihn als zu groß ablehnte. */
export const groupStuck = (block: GroupBlock): string[] =>
  Object.entries(block.stuck ?? {}).flatMap(([p, s]) => (block.group.e[p] && compareStamp(block.group.e[p].s, s) === 0 && !(p in (block.outbox ?? {})) ? [p] : []));

const withStuck = (block: GroupBlock, stuck: Record<string, Stamp>): GroupBlock => {
  const { stuck: _old, ...rest } = block;
  return Object.keys(stuck).length ? { ...rest, stuck } : rest;
};

const put = (page: Page, block: GroupBlock): Page => replaceInlineBlockInPage(page, GROUP_BLOCK_ID, block) ?? page;

/**
 * Fehlt der Baustein (gelöscht, Seite geleert), kommt er ans Ende der Hauptseite – der Text davor bleibt. `seen` = der
 * zuletzt geschriebene: An demselben Tisch geht es mit ihm weiter.
 */
export function withGroupBlock(page: Page, table: string, seen: GroupBlock | null = null): Page {
  if (ownGroupBlock(page)) return page;
  const block = seen?.table === table ? seen : freshBlock(table);
  return { ...page, content: { ...page.content, content: [...(page.content.content ?? []), blockNode(block)] } };
}

export interface GroupApplied {
  page: Page;
  /** Hier fehlt etwas dazwischen (Baustein war weg, anderer Tisch, Lücke): den ganzen Stand holen (`sync`). */
  needsFull: boolean;
}

/**
 * Stand vom Dienst einarbeiten. Ganz (`full`): Der Stand gilt ab jetzt an diesem Tisch, und was der Dienst nicht hat,
 * kommt in den Ausgang (Weltwerk kann von einem früheren Tisch mehr mitbringen). In Teilen: Der Stand steigt nur
 * lückenlos – sonst fehlte das Übersprungene auf Dauer.
 */
export function applyGroup(page: Page, m: { rev: number; e: CharEntries; full: boolean }, table: string): GroupApplied {
  const prepared = withGroupBlock(page, table);
  const block = ownGroupBlock(prepared);
  if (!block) return { page, needsFull: false };
  const { merged, lost } = mergeEntries(block.group.e, m.e);
  const gap = !m.full && (block.table !== table || m.rev > block.group.rev + 1);
  const rev = m.full ? m.rev : gap ? block.group.rev : Math.max(block.group.rev, m.rev);
  let next: GroupBlock = { ...block, group: { ...block.group, rev, e: merged } };
  if (m.full) next = withStuck(withOutbox({ ...next, table }, lackingAt(block.group.e, m.e)), {});
  return { page: put(prepared, addLost(next, lost)), needsFull: gap };
}

/**
 * Begrüßung: Der Dienst nennt seinen Stand der Gruppe (`rev`). Hat dieser Tisch noch nichts (oder weniger als zuletzt),
 * geht der ganze eigene Stand in den Ausgang; Verschmelzen ist wiederholbar. Trägt ein anderer Tisch schon etwas, bleibt
 * die Seite: `groupRevAt` meldet dort 0 als bekannt, der ganze Stand kommt, und erst `applyGroup` weiß, was ihm fehlt.
 */
export function groupHello(page: Page | undefined, table: string, rev: number): Page | undefined {
  const block = ownGroupBlock(page);
  if (!page || !block) return page;
  const here = block.table === table;
  if (here && rev >= block.group.rev) {
    // Abgelehntes, das für sich klein genug ist, noch einmal versuchen (die Gruppe kann seither kleiner geworden sein).
    const again: CharEntries = {};
    for (const p of groupStuck(block)) {
      const entry = block.group.e[p];
      if (entry && jsonBytes({ [p]: entry }) <= PUSH_LIMIT) again[p] = entry;
    }
    return Object.keys(again).length ? put(page, withOutbox(block, mergeEntries(block.outbox ?? {}, again).merged)) : page;
  }
  if (!here && rev > 0) return page;
  return put(page, withOutbox({ ...block, table, group: { ...block.group, rev: 0 } }, mergeEntries(block.outbox ?? {}, block.group.e).merged));
}

/** Änderungen des Spielleiters (schon gestempelt): in den Stand und in den Ausgang; Verdrängtes in den Verlauf. */
export function commitGroup(page: Page, entries: CharEntries): Page {
  const block = ownGroupBlock(page);
  if (!block || Object.keys(entries).length === 0) return page;
  const { merged, lost } = mergeEntries(block.group.e, entries);
  const next = withOutbox({ ...block, group: { ...block.group, e: merged } }, mergeEntries(block.outbox ?? {}, entries).merged);
  return put(page, addLost(next, lost));
}

/** Bestätigt: verlässt den Ausgang. Der Stand bleibt – was andere dazwischen änderten, kommt erst mit `char`. */
export function ackGroup(page: Page, acked: Record<string, Stamp>): Page {
  const block = ownGroupBlock(page);
  if (!block?.outbox) return page;
  const stuck = Object.fromEntries(Object.entries(block.stuck ?? {}).filter(([p]) => !(p in acked)));
  return put(page, withStuck(withOutbox(block, entriesSince(block.outbox, acked)), stuck));
}

/** Abgelehnt (zu groß): verlässt den Ausgang, bleibt aber auf der Seite (`groupStuck`). Ohne Pfade gilt es für alles. */
export function refuseGroup(page: Page, paths: readonly string[]): Page {
  const block = ownGroupBlock(page);
  if (!block?.outbox) return page;
  const drop = new Set(paths.length ? paths : Object.keys(block.outbox));
  const stuck = { ...block.stuck };
  const left: CharEntries = {};
  for (const [p, entry] of Object.entries(block.outbox)) {
    if (drop.has(p)) stuck[p] = entry.s;
    else left[p] = entry;
  }
  return put(page, withStuck(withOutbox(block, left), stuck));
}

/** Beim Dienst Verdrängtes in den Verlauf; der Stand bleibt. */
export function groupLost(page: Page, lost: readonly LostValue[]): Page {
  const block = ownGroupBlock(page);
  if (!block) return page;
  const next = addLost(block, lost);
  return next === block || (next.history.length === block.history.length && next.history.every((h, i) => h === block.history[i])) ? page : put(page, next);
}

/**
 * Kam ein älterer Stand auf die Seite (Strg+Z holt den gelöschten Baustein zurück)? `seen` = der zuletzt geschriebene
 * Baustein. Der Stand geht nie zurück: Beide werden verschmolzen, Ausgang und Verlauf bleiben die neueren.
 */
export function keepGroupNewest(page: Page, seen: GroupBlock): Page {
  const block = ownGroupBlock(page);
  if (!block || block === seen || block.table !== seen.table || JSON.stringify(block) === JSON.stringify(seen)) return page;
  const newer = seen.group.rev > block.group.rev || Object.entries(seen.group.e).some(([p, x]) => !block.group.e[p] || compareStamp(x.s, block.group.e[p].s) > 0);
  if (!newer) return page;
  const e = mergeEntries(block.group.e, seen.group.e).merged;
  return put(page, { ...seen, group: { ...seen.group, rev: Math.max(block.group.rev, seen.group.rev), e } });
}

/**
 * Beim Spielleiter offene Texte treffen auf Texte von anderer Stelle, die er beim Schreiben noch nicht kannte: beide
 * untereinander. Nur bei Teilen vom Dienst (`full` nennt auch längst Gesehenes). Leer = nichts zu tun.
 */
export function groupTextJoins(page: Page | undefined, m: { e: CharEntries; full: boolean }): CharChanges {
  const block = ownGroupBlock(page);
  if (!block || m.full) return {};
  const both = Object.entries(block.outbox ?? {}).flatMap(([path, own]): TextConflict[] => {
    const theirs = m.e[path];
    if (!theirs || typeof own.v !== 'string' || typeof theirs.v !== 'string' || theirs.s.by === own.s.by || textLabel(path, block.group.e) === null) return [];
    const mine = compareStamp(own.s, theirs.s) > 0;
    return [{ char: GROUP_DOC, path, mine: mine ? theirs.v : own.v }];
  });
  // Der spätere von beiden steht (oder kommt gleich) auf der Seite, der andere darunter.
  const later = (path: string): string => {
    const [a, b] = [block.outbox?.[path], m.e[path]];
    const v = a && b && compareStamp(b.s, a.s) > 0 ? b.v : a?.v;
    return typeof v === 'string' ? v : '';
  };
  return joinedTexts(both, later).changes;
}

// ---------------------------------------------------------------- Senden und Sichern

/** Stand der Gruppe, der an diesem Tisch in der Kampagne steht (−1 = keiner). */
export function groupRevAt(page: Page | undefined, table: string): number {
  const block = ownGroupBlock(page);
  return block && block.table === table ? block.group.rev : -1;
}

/** Was hinaus muss und nicht schon unterwegs ist (`onWay`: Pfad → Stempel des Gesendeten). */
export function groupPushes(page: Page | undefined, onWay: Record<string, Stamp> = {}): PushMessage[] {
  const outbox = ownGroupBlock(page)?.outbox;
  return outbox ? splitEntries(entriesSince(outbox, onWay)).map((e): PushMessage => ({ t: 'push', char: GROUP_DOC, e })) : [];
}

// ---------------------------------------------------------------- Laden

/** Baustein aus der Zwischenablage; null, wenn sein Stand unlesbar ist. */
export function reviveGroupBlock(raw: unknown): GroupBlock | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const group = reviveCharDoc(r['group']);
  if (typeof r['id'] !== 'string' || r['id'] === '' || group?.id !== GROUP_DOC) return null;
  const history = Array.isArray(r['history']) ? addHistory([], r['history'].map(reviveLost).filter((l): l is LostValue => l !== null)) : [];
  const stuck = typeof r['stuck'] === 'object' && r['stuck'] !== null ? Object.fromEntries(Object.entries(r['stuck']).filter((x): x is [string, Stamp] => isStamp(x[1]))) : {};
  return withStuck(withOutbox({ kind: 'group', id: r['id'], group, table: typeof r['table'] === 'string' ? r['table'] : '', history }, reviveEntries(r['outbox']) ?? {}), stuck);
}

// ---------------------------------------------------------------- Verlauf lesbar

export interface GroupHistoryRow {
  key: string;
  what: string;
  value: string;
  /** Neuestes der Zeile (für „wer, wann“). */
  first: LostValue;
  lost: LostValue[];
  /** Steht gerade alles so da? */
  same: boolean;
}

/** Notiz oder Quest, zu der ein Pfad gehört (Schritte zählen zu ihrer Quest). */
const thingOf = (path: string): string | null => {
  const [head, id] = path.split('/');
  return id && (head === 'note' || head === 'quest') ? `${head}/${id}` : id && head === 'qstep' ? `quest/${id}` : null;
};

/** Verdrängtes zum Lesen und Zurückholen. Eine entfernte Notiz oder Quest ist eine Zeile und kommt als Ganzes zurück. */
export function groupHistoryRows(history: readonly LostValue[], e: CharEntries): GroupHistoryRow[] {
  const used = new Set<LostValue>();
  const text = (v: LostValue['v'] | undefined): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
  const same = (l: LostValue): boolean => e[l.path] !== undefined && sameJson(e[l.path]!.v, l.v);
  const out: GroupHistoryRow[] = [];
  for (const l of history) {
    if (used.has(l)) continue;
    const key = `${l.path}:${l.s.at}:${l.s.n}:${l.s.by}`;
    const thing = thingOf(l.path);
    // Im selben Zug entfernt: derselbe Stempel verdrängte alles.
    const together = thing ? history.filter((x) => !used.has(x) && thingOf(x.path) === thing && x.replacedAt === l.replacedAt) : [];
    const head = together.find((x) => x.path === `${thing}/title`) ?? together.find((x) => x.path === `${thing}/text`);
    const gone = together.length > 0 && together.every((x) => (e[x.path]?.v ?? null) === null);
    const back = together.length > 1 && together.every(same);
    if (head && (gone || back)) {
      for (const x of together) used.add(x);
      out.push({ key, what: thing!.startsWith('note/') ? 'Notiz' : 'Quest', value: `${text(head.v).slice(0, 80) || 'Ohne Titel'} (entfernt)`, first: l, lost: together, same: back });
      continue;
    }
    used.add(l);
    const state = /^quest\/[^/]+\/state$/.test(l.path) ? QUEST_STATES.find((s) => s.key === l.v)?.label : undefined;
    out.push({ key, what: groupPathLabel(l.path, e), value: state ?? valueText(l.v), first: l, lost: [l], same: same(l) });
  }
  return out;
}

// ---------------------------------------------------------------- Als Text

const line = (s: string): string => s.replace(/\s*\n\s*/g, ' ').trim();

/** Die Gruppe als Text (für „Als Text exportieren“), ohne Namen der Spieler. Leer, wenn nichts darin steht. */
export function groupText(e: CharEntries, rules: Pick<RulesLookup, 'page'> | null): string {
  const v = groupView(e, rules);
  const out: string[] = [];
  const named = new Map(v.items.map((i) => [i.id, i.name]));
  if (v.purseValue !== 0) out.push(`**Gruppenkasse:** ${v.purseText}`);
  if (v.items.length) {
    const rows = v.items.map((i) => {
      const box = i.container ? named.get(i.container) : undefined;
      const more = [box ? `in ${box}` : '', i.carrier ? `getragen von ${line(i.carrier)}` : '', line(i.item.note)].filter((x) => x !== '');
      return `- ${i.qty === 1 ? '' : `${String(i.qty).replace('.', ',')} × `}${i.name}${more.length ? ` (${more.join('; ')})` : ''}`;
    });
    out.push(`**Gemeinsames Inventar:**\n${rows.join('\n')}`);
  }
  for (const g of v.questGroups) {
    for (const q of g.quests) {
      const meta = [q.giver && `Auftraggeber: ${line(q.giver)}`, q.place && `Ort: ${line(q.place)}`, q.reward && `Belohnung: ${line(q.reward)}`].filter((x) => x);
      out.push([`**Quest „${line(q.label)}“** (${g.label})${meta.length ? ` – ${meta.join(', ')}` : ''}`, q.text.trim(), q.steps.map((s) => `- [${s.done ? 'x' : ' '}] ${line(s.text)}`).join('\n')].filter((x) => x !== '').join('\n'));
    }
  }
  for (const n of v.notes) out.push([`**Gruppennotiz „${line(n.label)}“**`, n.text.trim()].filter((x) => x !== '').join('\n'));
  return out.join('\n\n');
}
