/**
 * Ein Feld für das Inventar („Suchen oder dazulegen“): eigene Sachen finden und Gegenstände des Regelwerks vorschlagen.
 * „Langschwert +1“ wird zur magischen Waffe mit eingesetzter Grundwaffe und Bonus; Fassungen eines Gegenstands („Ring
 * der Resistenz Feuer“) werden gleich mitgewählt. Rein – es entstehen nur Pfade, die es schon gibt.
 */
import { P } from './charDoc';
import type { RulesLookup, RulesPage } from './rulesPackage';
import { addItemChanges, type CharChanges } from './sheet';
import { addFromRulesChanges, formatKg, type InventoryRow } from './sheetPlay';
import { nameScore, plainName, searchWords } from './wordSearch';

export interface ItemSuggestion {
  key: string;
  title: string;
  /** „15 GM · 1,5 kg“ bzw. „Magischer Gegenstand“. */
  meta: string;
  /** Der Name passt genau: Enter nimmt diesen Vorschlag statt eines leeren eigenen Gegenstands. */
  exact: boolean;
  /** Änderungen für einen neuen Gegenstand mit dieser Kennung. */
  add: (id: string) => CharChanges;
}

/** Gebräuchliche Namen, die auf keiner Seite stehen → Wort aus dem Seitentitel. */
const COMMON_NAMES: Readonly<Record<string, string>> = { dietrich: 'diebeswerkzeug', dietriche: 'diebeswerkzeug', lockpick: 'diebeswerkzeug', lockpicks: 'diebeswerkzeug' };

const namesOf = (p: RulesPage): string[] => [p.title, ...(p.aliases ?? [])];
const metaOf = (p: RulesPage): string => [p.item?.cost, p.item?.weight !== undefined ? formatKg(p.item.weight) : ''].filter(Boolean).join(' · ') || (p.item?.kind === 'magic' ? 'Magischer Gegenstand' : '');

/** Fassungen eines Gegenstands: Möglichkeiten seiner ersten Listenwahl. */
function variants(p: RulesPage): { choice: string; id: string; label: string }[] {
  for (const { rule } of p.rules) {
    if (rule.variant !== 'item') continue;
    for (const c of rule.choices) if (c.from.from === 'list') return c.from.options.map((o) => ({ choice: c.id, id: o.id, label: o.label }));
  }
  return [];
}

/** Magische Seite „… +n“, deren Grundgegenstand diese Waffe, Rüstung oder dieser Schild ist. */
function plusPage(items: readonly RulesPage[], base: RulesPage, plus: string): { page: RulesPage; choice: string; option: string; pick: boolean } | null {
  const found: { page: RulesPage; choice: string; option: string; pick: boolean }[] = [];
  for (const page of items) {
    for (const { rule } of page.rules) {
      if (rule.variant !== 'item' || !rule.base) continue;
      const pick = 'pick' in rule.base;
      const fits =
        'pick' in rule.base
          ? rule.base.pick === 'weapon'
            ? base.item?.weapon !== undefined
            : rule.base.pick === 'shield'
              ? base.item?.armor?.type === 'shield'
              : base.item?.armor !== undefined && base.item.armor.type !== 'shield'
          : rule.base.page === base.id;
      const v = fits ? variants(page).find((o) => o.label.trim() === plus) : undefined;
      if (v) found.push({ page, choice: v.choice, option: v.id, pick });
    }
  }
  // „Geschoss +1“ nennt als Grundgegenstand auch eine Waffe: die Seite, die Waffe heißt, geht vor.
  return found.find((f) => namesOf(f.page).some((n) => /^(waffe|weapon)\b/i.test(n))) ?? found[0] ?? null;
}

/**
 * Vorschläge aus dem Regelwerk, bester zuerst, höchstens `max`. Unter zwei Zeichen keine; locker Passendes nur, wenn
 * nichts genau passt.
 */
export function itemSuggestions(rules: RulesLookup | null, query: string, max = 8): ItemSuggestion[] {
  const typed = searchWords(query);
  if (!rules || typed.join('').length < 2) return [];
  const words = typed.map((w) => COMMON_NAMES[w] ?? w);
  const items = rules.all().filter((p) => p.item);
  const hits: { s: ItemSuggestion; score: number }[] = [];
  const titled = new Map(items.map((p) => [plainName(p.title), p]));

  const plus = words.find((w) => /^\+[1-9]$/.test(w));
  const rest = words.filter((w) => w !== plus);
  if (plus && rest.length) {
    for (const base of items) {
      const score = base.item?.weapon || base.item?.armor ? nameScore(namesOf(base), rest) : 0;
      const magic = score > 0 ? plusPage(items, base, plus) : null;
      if (!magic) continue;
      const title = `${base.title} ${plus}`;
      hits.push({
        score: score + 10,
        s: {
          key: `${magic.page.id}:${base.id}:${plus}`,
          title,
          meta: 'Magischer Gegenstand',
          exact: score === 5,
          add: (id) => {
            const c = addFromRulesChanges(id, { id: magic.page.id, title });
            return Object.keys(c).length ? { ...c, ...(magic.pick ? { [P.item(id, 'base')]: base.id } : {}), [P.itemPick(id, magic.choice)]: [magic.option] } : c;
          },
        },
      });
    }
  }

  for (const p of items) {
    const score = nameScore(namesOf(p), words);
    // Sammelseite („Heiltränke“): Ihre Fassungen heißen selbst wie Gegenstände, eine davon hat eine eigene Seite. Dann
    // stehen die Gegenstände zur Wahl, nicht die Seite.
    const kinds = variants(p);
    if (kinds.some((v) => titled.has(plainName(v.label)) && plainName(p.title).startsWith(plainName(v.label)))) {
      kinds.forEach((v, i) => {
        const own = titled.get(plainName(v.label));
        const fit = nameScore([v.label], words);
        // „Trank der Heilung“ trifft auch den gewöhnlichen Heiltrank, wenn auch nur locker.
        const best = Math.max(score, fit, own && nameScore(namesOf(own), words) > 0 ? 3 : 0);
        if (best === 0) return;
        const add = (id: string): CharChanges => (own ? addFromRulesChanges(id, own) : { ...addFromRulesChanges(id, { id: p.id, title: v.label }), [P.itemPick(id, v.choice)]: [v.id] });
        hits.push({ score: Math.min(best, fit === 5 ? 5 : 3) - i / 100, s: { key: own ? own.id : `${p.id}:${v.id}`, title: v.label, meta: metaOf(own ?? p), exact: fit === 5, add } });
      });
      continue;
    }
    if (score > 0) hits.push({ score, s: { key: p.id, title: p.title, meta: metaOf(p), exact: score === 5, add: (id) => addFromRulesChanges(id, p) } });
    // Nur mit dem Namen der Fassung ganz getroffen: die Fassung gleich mitwählen.
    if (score >= 2 || words.length < 2) continue;
    for (const v of kinds) {
      const full = `${p.title}: ${v.label}`;
      if (nameScore([full], words) < 2) continue;
      hits.push({
        score: 3,
        s: {
          key: `${p.id}:${v.id}`,
          title: full,
          meta: metaOf(p),
          exact: false,
          add: (id) => {
            const c = addFromRulesChanges(id, { id: p.id, title: full });
            return Object.keys(c).length ? { ...c, [P.itemPick(id, v.choice)]: [v.id] } : c;
          },
        },
      });
    }
  }
  const best = new Map<string, (typeof hits)[number]>();
  for (const h of hits) if (h.score > (best.get(h.s.key)?.score ?? 0)) best.set(h.s.key, h);
  const all = [...best.values()];
  const strict = all.filter((h) => h.score >= 2);
  return (strict.length ? strict : all)
    .sort((a, b) => b.score - a.score || a.s.title.localeCompare(b.s.title, 'de'))
    .slice(0, max)
    .map((h) => h.s);
}

/**
 * Enter im Feld: der genau passende Vorschlag; kennt das Regelwerk gar nichts dazu, ein eigener Gegenstand mit diesem
 * Namen. Gibt es nur ähnliche Vorschläge, passiert nichts – dann wählt der Spieler selbst.
 */
export function submitItemChanges(suggestions: readonly ItemSuggestion[], query: string, id: string): CharChanges {
  const hit = suggestions.find((s) => s.exact);
  if (hit) return hit.add(id);
  return suggestions.length ? {} : addItemChanges(id, query);
}

/** Maße: „50 Fuß Seil“ sind keine 50 Stück. */
const MEASURES = /^(fuß|ft|feet|m|meter|km|cm|kg|g|gramm|kilo|l|ml|liter|pfund|stunden?|tage?|zoll|sm|gm|km|em|pm)$/i;

/** Führende Zahl als Menge lesen: „20 Fackeln“, „20x Fackel“, „3 × Heiltrank“. Sonst Menge 1 und der ganze Text. */
export function countedName(text: string): { qty: number; name: string } {
  const t = text.trim();
  const m = /^(\d{1,5})(\s*x\s+|\s*×\s*|\s+)(\S.*)$/i.exec(t);
  const qty = Number(m?.[1] ?? 0);
  const name = m?.[3] ?? '';
  const measure = m?.[2]?.trim() === '' && MEASURES.test(name.split(/\s/)[0]!);
  return qty < 1 || measure || !/^\p{L}/u.test(name) ? { qty: 1, name: t } : { qty, name };
}

/** Eigene Sachen zur Eingabe: Name (auch der angezeigte, z. B. der Titel der Seite), Art und Notiz, jedes Wort muss vorkommen. */
export function ownItemMatches(row: InventoryRow, query: string): boolean {
  const words = searchWords(query);
  return words.length === 0 || nameScore([`${row.item.name} ${row.name} ${row.kindLabel} ${row.item.note}`], words) >= 2;
}

/** Zählt man davon mehrere (Pfeile, Rationen, Tränke)? Dann stehen − und + auch am Handy in der Zeile. */
export function countable(row: InventoryRow, rules: RulesLookup | null): boolean {
  if (row.item.qty !== 1) return true;
  if (row.isContainer) return false;
  const kind = row.page ? rules?.page(row.page)?.item?.kind : undefined;
  return kind === 'gear';
}
