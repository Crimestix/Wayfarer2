/**
 * Einfüge-Import: Vorräte zurückholen, Plätze zurückholen, Auffüllen bei der Initiative und Preise von Möglichkeiten
 * (Wirkungen 'refill', 'slotRecovery', 'onInitiative', 'optionAction'). Rein, deutsch und englisch; erkennt nur die
 * festen Satzformeln („unless you expend a spell slot of level 5+“, „es sei denn, du verbrauchst 3 Zaubereipunkte“,
 * „Cost: 2 Sorcery Points“), nie Buchtext. Aufrufer: pasteRules (partRule).
 */
import type { ConvertStep, Effect, LevelAmount, PoolCost, RefillBy } from './ruleBlocks';

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ein: 1, eine: 1, einen: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
};
const numberOf = (raw: string | undefined): number | null => {
  if (raw === undefined) return 1;
  const t = raw.trim().toLowerCase();
  if (/^\d{1,3}$/.test(t)) return Number(t);
  return NUMBER_WORDS[t] ?? null;
};
const NUM = String.raw`(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eine[nr]?|ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)`;

/** Bekannte Vorräte: gedruckter Name (englisch, deutsch) → Kennung der Nutzungen (wie in den SRD-Bausteinen). */
const POOLS: readonly [RegExp, string][] = [
  [/^(?:uses? of )?(?:your )?Rage\b|^(?:Anwendung(?:en)? (?:deine[sr]? |des )?)?Kampfrausch/i, 'rage'],
  [/^(?:uses? of )?(?:your )?Bardic Inspiration\b|^(?:Anwendung(?:en)? (?:deiner |der |von )?)?Bardische[rn]? Inspiration/i, 'bardic-inspiration'],
  [/^(?:uses? of )?(?:your )?Channel Divinity\b|^(?:Anwendung(?:en)? (?:deiner |von )?)?Göttliche[rn]? Macht fokussieren/i, 'channel-divinity'],
  [/^(?:uses? of )?(?:your )?Wild Shape\b|^(?:Anwendung(?:en)? (?:deiner |von )?)?Tiergestalt/i, 'wild-shape'],
  [/^(?:uses? of )?(?:your )?Second Wind\b|^(?:Anwendung(?:en)? (?:deines |von )?)?Durchschnaufen/i, 'second-wind'],
  [/^(?:your )?Superiority Dic?e\b|^Überlegenheitswürfel/i, 'superiority-dice'],
  [/^(?:your )?Sorcery Points?\b|^Zaubereipunkte?/i, 'sorcery-points'],
  [/^(?:your )?Focus Points?\b|^Fokuspunkte?|^Fokuspunkt\b/i, 'focus'],
  [/^(?:uses? of )?(?:your )?(?:the )?Indomitable\b|^(?:Anwendung(?:en)? (?:deiner |von )?)?Unbeugsamkeit/i, 'indomitable'],
  [/^(?:uses? of )?(?:your )?Favored Enemy\b|^(?:Anwendung(?:en)? (?:deines |von )?)?Erzfeind/i, 'favored-enemy'],
];

/** Vorrat, den die gelesene Unterklasse selbst mitbringt („Mercy Dice“, „Rune Points“) – mit der Kennung seiner Nutzungen. */
export interface OwnPool {
  id: string;
  /** Gedruckter Name in der Mehrzahl („Mercy Dice“). */
  name: string;
}

/** „Mercy Dice“ → passt auf „Mercy Die“, „Mercy Dice“ (Einzahl und Mehrzahl) am Anfang des Textes. */
function ownPoolRe(name: string): RegExp {
  const stem = name.replace(/\s+(?:Dice|Die|Points?)$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^(?:expended )?(?:uses? of )?(?:your )?${stem} (?:${/Points?$/.test(name) ? 'Points?' : 'Dic?e'})\\b`, 'i');
}

/** Kennung eines am Satzanfang genannten Vorrats; null = keiner der bekannten. `own` = Vorräte derselben Unterklasse. */
export function poolIdOf(text: string, own: readonly OwnPool[] = []): string | null {
  const t = text.trim();
  return own.find((p) => ownPoolRe(p.name).test(t))?.id ?? POOLS.find(([re]) => re.test(t))?.[1] ?? null;
}

/** Vor dem Verb: der Satz verbraucht nichts („without expending …“) oder nennt es nur als Bedingung („When you expend …“). */
const NOT_SPENT = /\b(?:without|instead of|in place of|rather than|unless you|doesn[’']t|don[’']t|can[’']t|cannot|to avoid|(?:powers|features|options) (?:can )?)\s*$|\b(?:when(?:ever)?|if|each time|once) you\b[^.,;:]*$/i;
/** Der Verbrauch holt eine Nutzung zurück (Wirkung 'refill'), er ist nicht der Preis der Fähigkeit. */
const RESTORES_USE = /\b(?:restore|regain)\b[^.]*?\b(?:your|a|an|one|the|its) (?:expended )?uses?\b|\bwiederherzustellen\b|\bwiederherstellen\b|\bzurück(?:zu)?erh/i;

/**
 * Preis eines Satzes aus einem benannten Vorrat: „you can expend one use of your Channel Divinity“, „by spending 2 Focus
 * Points“, „expend a Mercy Die“, „1 to 5 Sorcery Points“ (der kleinste Betrag), „eine Anwendung von Tiergestalt
 * verbrauchen“. Kein Preis ist, was nur Bedingung („When you expend …“), Ausnahme („without expending …“) oder das
 * Zurückholen einer Nutzung ist. null = keiner genannt.
 */
export function foreignCostOf(text: string, own: readonly OwnPool[] = []): PoolCost | null {
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    if (RESTORES_USE.test(sentence)) continue;
    const en = new RegExp(String.raw`\b(expend|spend|expending|spending|use) ${NUM} (?:or more |to \d+ )?((?:uses? of )?(?:your )?[A-Z][\w’'-]*(?: [A-Za-z][\w’'-]*){0,3})`, 'g');
    for (const m of sentence.matchAll(en)) {
      if (m[1] === 'use' && !/^uses? of /.test(m[3]!)) continue;
      if (NOT_SPENT.test(sentence.slice(0, m.index))) continue;
      const uses = poolIdOf(m[3]!, own);
      const n = numberOf(m[2]);
      if (uses && n !== null && n >= 1) return { uses, n };
    }
    if (!/verbrauch|ausgeb|ausgib|\bgibst\b|einsetz/i.test(sentence) || /\bohne\b|\bstatt\b|\bes sei denn\b|\b(?:wenn|falls|sobald) du\b[^,;:]*?\b(?:verbrauchst|ausgibst|einsetzt)\b/i.test(sentence)) continue;
    const de = new RegExp(String.raw`(?<![\p{L}\d])${NUM} (?:oder mehr |bis \d+ )?((?:Anwendung(?:en)? (?:von |deine[rs]? |der |des )?)?[A-ZÄÖÜ][\p{L}-]*(?: [\p{L}-]+){0,3})`, 'gu');
    for (const m of sentence.matchAll(de)) {
      const uses = poolIdOf(m[2]!, own);
      const n = numberOf(m[1]);
      if (uses && n !== null && n >= 1) return { uses, n };
    }
  }
  return null;
}

/** Nutzung zurückholen: wogegen („unless you expend …“, „es sei denn, du verbrauchst …“, „indem du … verbrauchst“). */
export interface RefillFound {
  by: RefillBy;
  /** Der Satz holt einen fremden Vorrat zurück (Wilde Wiederkehr: „eine Anwendung [von Tiergestalt] wiederherstellen“). */
  target?: string;
  quote: string;
}

const RESTORE = /\b(?:unless you (?:expend|spend)|you (?:can |may )?(?:also )?restore (?:your |a |one )?(?:expended )?uses?\b[^.]*?\bby (?:expending|spending)|regain (?:a |one )?(?:expended )?use (?:of [^.]*?)?by (?:expending|spending)|es sei denn,? du verbrauchst|sofern du nicht|außer du verbrauchst|wiederherstellen,? indem du|wiederherzustellen\b|zum Wiederherstellen verbrauchst|Anwendung wiederherstellen)\b/i;

/** Wogegen eine Nutzung zurückkommt. */
export function parseRefill(sentence: string, own: readonly OwnPool[] = []): RefillFound | null {
  if (!RESTORE.test(sentence)) return null;
  const quote = sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence;
  // Platz: „a spell slot of level 5+“, „a level 3+ spell slot“, „einen Zauberplatz des 5. Grades“, „Paktmagie-Zauberplatz“.
  const pact = /\bPact Magic (?:spell )?slot\b|\bPaktmagie-(?:Zauber)?platz\b/i.test(sentence);
  const lvl =
    /\bspell slot of (?:level )?(\d)(?:\+|\s*or higher)?/i.exec(sentence) ??
    /\blevel (\d)\+? (?:or higher )?spell slot/i.exec(sentence) ??
    /\b(\d)(?:st|nd|rd|th)-level (?:or higher )?spell slot/i.exec(sentence) ??
    /\bZauberplatz (?:ab dem |des |vom )?(\d)\.\s*Grad/i.exec(sentence) ??
    /\bZauberplatz (?:mindestens )?des (\d)\.\s*(?:oder (?:eines )?höheren )?Grades/i.exec(sentence);
  const slot = pact || lvl !== null || /\bspell slot\b|\bZauberplatz\b/i.test(sentence);
  // Fremder Vorrat als Ziel: „… eine Anwendung [von Tiergestalt] wiederherstellen, indem du einen Zauberplatz verbrauchst“.
  const target = /\bkeine Anwendungen von Tiergestalt\b|\bno uses of Wild Shape\b/i.test(sentence) ? 'wild-shape' : undefined;
  // Vorrat: „unless you expend 3 Sorcery Points“, „eine Anwendung deines Kampfrauschs“, „a use of your Rage“.
  const poolEn = new RegExp(String.raw`\b(?:expend|spend|expending|spending) ${NUM}?\s*(?:uses? of )?(?:your )?([A-Z][\w’'-]*(?: [A-Z][\w’'-]*)*)`, 'i').exec(sentence);
  const poolDe = new RegExp(String.raw`\b(?:verbrauchst|verbrauchen|ausgibst) ${NUM}?\s*(?:Anwendung(?:en)? )?(?:deine[sr]? |von |des )?([A-ZÄÖÜ][\wäöüß-]*(?: [a-zäöü]+)?)`, 'u').exec(sentence)
    ?? new RegExp(String.raw`\b${NUM} (?:Anwendung(?:en)? )?(?:deine[sr]? |von )?([A-ZÄÖÜ][\wäöüß-]*(?: [a-zäöü]+)?) (?:zum Wiederherstellen )?verbrauchst`, 'u').exec(sentence);
  if (slot && !(poolEn && poolIdOf(poolEn[2]!, own) && !/slot/i.test(poolEn[2]!))) {
    const min = lvl ? Number(lvl[1]) : 1;
    return { by: pact ? { slotMin: min, pact: true } : { slotMin: Math.min(9, Math.max(1, min)) }, ...(target ? { target } : {}), quote };
  }
  for (const m of [poolEn, poolDe]) {
    if (!m) continue;
    const id = poolIdOf(m[2]!, own) ?? poolIdOf(`${m[2]!} ${sentence.slice((m.index ?? 0) + m[0].length).trim()}`, own);
    const n = numberOf(m[1]);
    if (id && n !== null && n >= 1) return { by: { uses: id, cost: n }, quote };
  }
  return null;
}

/** Plätze zurückholen (Arkane Erholung, Natürliche Erholung, Magische Raffinesse, Mystischer Meister). */
export function parseSlotRecovery(text: string): { upTo: LevelAmount | 'halfMax' | 'all'; maxLevel?: number; rest?: 'short'; pact?: true; quote: string } | null {
  const pact = /\bPact Magic spell slots?\b|\bPaktmagie-Zauberplätze\b/i.test(text);
  const regain = /\b(?:regain|recover|erhältst [^.]*?zurück|zurückerhältst|zurückerhalten)\b/i.test(text);
  if (!regain || !/\bspell slots?\b|\bZauberplätze\b/i.test(text)) return null;
  const quoteOf = (m: RegExpExecArray) => m[0].slice(0, 120);
  const allPact = /\bregain all (?:of )?(?:your )?expended Pact Magic spell slots\b|\berhältst du alle verbrauchten Paktmagie-Zauberplätze zurück\b/i.exec(text);
  if (allPact) return { upTo: 'all', pact: true, quote: quoteOf(allPact) };
  const halfMax = /\b(?:up to )?half (?:of )?your maximum[^.]*?\(round(?:ed)? up\)|\bHälfte deines Maximums \(aufgerundet\)/i.exec(text);
  if (pact && halfMax) return { upTo: 'halfMax', pact: true, quote: quoteOf(halfMax) };
  const half = /\b(?:equal to|no more than|up to) half (?:of )?your [A-Z][\w’'-]* level \(round(?:ed)? up\)|\bHälfte deiner [\p{L}]+stufe entspricht \(aufgerundet\)|\bHälfte deiner [\p{L}]+stufe \(aufgerundet\)/iu.exec(text);
  if (!half) return null;
  const none = /\bnone of (?:the slots|them|these slots|those slots) can be (?:level )?(\d)(?:\+|\s*or higher|(?:st|nd|rd|th) level or higher)?|\bkeine?r? (?:davon|von diesen) (?:darf|kann) (?:den |vom )?(\d)\.\s*Grad|\bkeine?r? (?:der Zauberplätze |von ihnen )?darf den (\d)\.\s*Grad/i.exec(text);
  const short = /\bShort Rest\b|\bkurzen Rast\b/i.test(text);
  return { upTo: 'halfClassLevel', ...(none ? { maxLevel: Math.max(1, Number(none[1] ?? none[2] ?? none[3]) - 1) } : {}), ...(short ? { rest: 'short' as const } : {}), quote: quoteOf(half) };
}

/** Auffüllen bei der Initiative: „When you roll Initiative, you regain … until you have two“. */
export function parseOnInitiative(sentence: string, own: readonly OwnPool[] = []): { target: string | null; refillTo: number | 'all'; quote: string } | null {
  if (!/\broll Initiative\b|\bdie Initiative auswürfelst\b|\bInitiative würfelst\b/i.test(sentence)) return null;
  if (!/\bregain\b|\berhältst [^.]*?zurück\b/i.test(sentence)) return null;
  const quote = sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence;
  const until = new RegExp(String.raw`\buntil you have ${NUM}\b|\bbis du ${NUM}\b`, 'i').exec(sentence);
  const all = /\bregain all (?:expended )?\b|\balle verbrauchten\b/i.test(sentence);
  const n = until ? numberOf(until[1] ?? until[2]) : null;
  const refillTo: number | 'all' | null = n !== null && n >= 1 ? n : all ? 'all' : null;
  if (refillTo === null) return null;
  const m = /\b(?:expended |spent |verbrauchte )?((?:uses? of )?(?:your )?[A-Z][\w’'-]*(?: [A-Z][\w’'-]*)*|Anwendungen [A-ZÄÖÜ][\wäöüß]+ [A-ZÄÖÜ][\wäöüß]+|Fokuspunkte|Zaubereipunkte)/u;
  const tail = /\b(?:regain|erhältst du)\b(.*)$/i.exec(sentence)?.[1] ?? '';
  const hit = m.exec(tail);
  const target = hit ? poolIdOf(hit[1]!.replace(/^Anwendungen /, ''), own) : null;
  return { target, refillTo, quote };
}

/** Preis einer Möglichkeit: „Cost: 2 Sorcery Points“, „Kosten: 1 Zaubereipunkt“, „expend 1 Focus Point to“, „expend a use of Channel Divinity to“. */
export function parseOptionCost(sentence: string, own: readonly OwnPool[] = []): PoolCost | null {
  const cost = new RegExp(String.raw`\b(?:Cost|Kosten)\s*:\s*${NUM}\s+([A-ZÄÖÜ][\wäöüß’'-]*(?: [A-Z][\w’'-]*)*)`, 'iu').exec(sentence);
  const de = new RegExp(String.raw`\b${NUM}\s+(?:Anwendung (?:von |deiner )?)?([A-ZÄÖÜ][\wäöüß-]*(?: [a-zäöü]+)?)\s+(?:verbrauchen|ausgeben)\b`, 'u').exec(sentence);
  for (const m of [cost, de]) {
    if (!m) continue;
    const uses = poolIdOf(m[2]!, own);
    const n = numberOf(m[1]);
    if (uses && n !== null && n >= 0 && n <= 100) return { uses, n };
  }
  return foreignCostOf(sentence, own);
}

/** Wirkung 'refill' aus einem Fund: Ziel = eigene Nutzungen bzw. der genannte fremde Vorrat. */
export function refillEffect(found: RefillFound, ownUses: string | null): Extract<Effect, { t: 'refill' }> | null {
  const target = found.target ?? ownUses;
  if (!target) return null;
  if ('uses' in found.by && found.by.uses === target) return null;
  return { t: 'refill', target, by: found.by };
}

/** Vorrat nach einer Rast teilweise zurück (Zaubereiauffrischung): „… Zaubereipunkte … Hälfte deiner Zaubererstufe (abgerundet)“. */
export function parsePoolRestore(sentence: string): { target: string; amount: LevelAmount } | null {
  const m = /\b(?:regain|recover)[^.]*?\b(Sorcery Points|Focus Points)\b[^.]*?\bhalf your [A-Z][\w’'-]* level \(round(?:ed)? (down|up)\)/i.exec(sentence)
    ?? /\b(Zaubereipunkte|Fokuspunkte)\b[^.]*?\bzurück\b[^.]*?\bHälfte deiner [\p{L}]+stufe \((ab|auf)gerundet\)/iu.exec(sentence);
  if (!m) return null;
  const target = poolIdOf(m[1]!);
  if (!target) return null;
  return { target, amount: /^(?:down|ab)$/i.test(m[2]!) ? 'halfClassLevelDown' : 'halfClassLevel' };
}

/** Platz gegen einen Vorrat (Wilde Wiederkehr): „expend a use of Wild Shape … give yourself a level 1 spell slot“. */
export function parsePoolToSlot(sentence: string): { pool: string; level: number } | null {
  const m = /\bexpend (?:a|one) use of (?:your )?([A-Z][\w’'-]*(?: [A-Z][\w’'-]*)*)[^.]*?\b(?:give yourself|regain|gain) (?:a|one) (?:level (\d)|(\d)(?:st|nd|rd|th)-level) spell slot/i.exec(sentence)
    ?? /\beine Anwendung (?:von |deiner )?([A-ZÄÖÜ][\wäöüß-]*)[^.]*?\bverbrauchen\b[^.]*?\bZauberplatz des (\d)\.\s*Grades\b/u.exec(sentence);
  if (!m) return null;
  const pool = poolIdOf(m[1]!);
  const level = Number(m[2] ?? m[3]);
  return pool && level >= 1 && level <= 9 ? { pool, level } : null;
}

/** Etikett einer Möglichkeit mit Würfelkosten: „Fällen (Kosten: 1W6)“ / „Trip (Cost: 1d6)“ → Name und Kosten. */
export function labelCost(label: string): { name: string; cost: string } | null {
  const m = /^(.+?)\s*\((?:Cost|Kosten)\s*:\s*([^)]+)\)\s*$/i.exec(label.trim());
  return m ? { name: m[1]!.trim(), cost: m[2]!.trim() } : null;
}

/** Einleitung nennt die Möglichkeiten „(beide unten beschrieben)“ / „(described below)“. */
export const DESCRIBED_BELOW = /\((?:[^()]*\s)?(?:unten beschrieben|described below|detailed below)\)/i;

/** Tabelle „Spell Slot Level | Sorcery Point Cost | Min. Sorcerer Level“ (bzw. deutsch) → Umwandlungstabelle. */
export function convertTable(head: readonly string[], rows: readonly (readonly string[])[]): { pool: string; table: ConvertStep[] } | null {
  const h = head.map((x) => x.toLowerCase());
  const lv = h.findIndex((x) => /spell slot level|zauberplatzgrad|platzgrad/.test(x));
  const co = h.findIndex((x) => /point cost|punktekosten|kosten/.test(x));
  if (lv < 0 || co < 0) return null;
  const min = h.findIndex((x) => /\bmin|mindest/.test(x));
  const pool = poolIdOf(head[co]!.replace(/\s*cost$/i, 's').replace(/kosten$/i, '')) ?? (/sorcery|zauberei/i.test(head[co]!) ? 'sorcery-points' : null);
  if (!pool) return null;
  const table: ConvertStep[] = [];
  for (const r of rows) {
    const level = Number((r[lv] ?? '').replace(/\D/g, ''));
    const cost = Number((r[co] ?? '').replace(/\D/g, ''));
    const m = min >= 0 ? Number((r[min] ?? '').replace(/\D/g, '')) : 0;
    if (level >= 1 && level <= 9 && cost >= 0 && cost <= 100 && !table.some((x) => x.level === level)) table.push({ level, cost, ...(m >= 1 && m <= 20 ? { minLevel: m } : {}) });
  }
  return table.length ? { pool, table: table.sort((a, b) => a.level - b.level) } : null;
}
