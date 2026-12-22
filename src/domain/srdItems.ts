/**
 * Regelbausteine 'item' für magische Gegenstände des SRD 5.2.1 – aus dem öffentlichen Datenstand (Text, Art-Zeile,
 * Einstimmung, Grundgegenstand, Feld „Wirkung“). Rein; benutzt von srdRules.srdRuleBlocks (Übernahme und „Regelbausteine
 * nachtragen“). Tränke und Schriftrollen bekommen keinen Baustein (verbraucht statt getragen) – nur Heiltränke.
 */
import { itemBaseOf, itemEffectsFromText, itemNeedsOf, itemRule, type ItemSentence } from './itemText';
import { ABILITY_KEYS, type AbilityKey, type Choice, type Effect, type RuleBlock } from './ruleBlocks';
import type { SrdBlock, SrdEquipment, SrdInline, SrdMagicItem } from './srdFormat';

const inlineText = (c: readonly SrdInline[]): string => c.map((x) => (typeof x === 'string' ? x : x.text)).join('');
const refsOf = (c: readonly SrdInline[]): { id: string; text: string }[] => c.flatMap((x) => (typeof x === 'object' && x.type === 'ref' ? [{ id: x.id, text: x.text }] : []));

/** Zaubernamen, die im Datenstand ohne Verweis im Satz stehen (eindeutig, kein gewöhnliches Wort). */
const PLAIN_SPELLS: readonly [string, string][] = [
  ['Person bezaubern', 'srd-5.2.1:spells:charm-person'],
  ['Sprachen verstehen', 'srd-5.2.1:spells:comprehend-languages'],
  ['Tier beherrschen', 'srd-5.2.1:spells:dominate-beast'],
  ['Unsichtbares sehen', 'srd-5.2.1:spells:see-invisibility'],
];

/** Fett am Anfang eines Absatzes: „Schutz (selten):“ → Name und Seltenheit der Spielart; null = keine. */
function variantOf(c: readonly SrdInline[]): { name: string; rarity: string } | null {
  const first = c[0];
  const m = typeof first === 'object' && first.type === 'b' ? /^(.*?)\s*\((gewöhnlich|ungewöhnlich|selten|sehr selten|legendär|artefakt)\)/i.exec(first.text) : null;
  return m ? { name: m[1]!, rarity: m[2]! } : null;
}

/**
 * Sätze der Absätze (auch in Listen und Kästen), je Satz die Verweise, deren Text in ihm steht. Endet ein Satz mit „…
 * der folgenden Zauber … wirken:“, gehören die Zauber der Liste danach zu ihm.
 */
export function srdSentences(body: readonly SrdBlock[]): ItemSentence[] {
  const out: ItemSentence[] = [];
  /** Verweise der Aufzählung hinter dem Absatz, der gerade gelesen wird. */
  let listed: string[] = [];
  const spellsIn = (s: string): string[] => PLAIN_SPELLS.filter(([name]) => s.includes(name)).map(([, id]) => id);
  const para = (c: readonly SrdInline[]) => {
    const text = inlineText(c);
    const refs = refsOf(c);
    for (const s of text.split(/(?<=[.!?])\s+/)) {
      const own = [...new Set([...refs.filter((r) => s.includes(r.text)).map((r) => r.id), ...spellsIn(s), ...(SPELL_LIST.test(s) ? listed : [])])];
      out.push(own.length ? { text: s, refs: own } : { text: s });
    }
  };
  // Absätze einer Spielart („**Schutz (selten):** …“ beim Ioun-Stein) gelten nur für sie – nicht für den Gegenstand.
  const walk = (b: SrdBlock, i: number, all: readonly SrdBlock[]) => {
    const next = all[i + 1];
    listed = next?.type === 'ul' ? next.items.flatMap((it) => it.flatMap((x) => (x.type === 'p' ? [...refsOf(x.c).map((r) => r.id), ...PLAIN_SPELLS.filter(([name]) => inlineText(x.c).startsWith(name)).map(([, id]) => id)] : []))) : [];
    if ((b.type === 'p' || b.type === 'h') && variantOf(b.c)) return;
    if (b.type === 'p' || b.type === 'h') para(b.c);
    else if (b.type === 'ul' || b.type === 'ol') b.items.forEach((it) => it.forEach(walk));
    else if (b.type === 'note') b.c.forEach(walk);
  };
  body.forEach(walk);
  return out;
}

const SPELL_LIST = /\bder folgenden Zauber\b.*\bwirken:\s*$|\bdie folgenden Zauber\b.*\bwirken:\s*$/i;

/** „Furcht (wirkt nur auf Tiere)“ in einer Aufzählung von Zaubern: der Zusatz steht am Zauber. */
function listNotes(body: readonly SrdBlock[], have: readonly Effect[]): Effect[] {
  return body.flatMap((b) => (b.type === 'ul' ? b.items.flat() : [])).flatMap((x): Effect[] => {
    const spell = x.type === 'p' ? refsOf(x.c)[0]?.id : undefined;
    const note = x.type === 'p' ? /\((wirkt nur [^)]+)\)/.exec(inlineText(x.c))?.[1] : undefined;
    const e = have.find((h): h is Extract<Effect, { t: 'spell' }> => h.t === 'spell' && h.spell === spell);
    return e && note ? [{ t: 'spellCast', spell: e.spell, ...(e.uses ? { uses: e.uses } : {}), note }] : [];
  });
}

const SHORT: Record<string, AbilityKey> = { 'stä': 'str', 'ges': 'dex', 'kon': 'con', 'int': 'int', 'wei': 'wis', 'cha': 'cha' };

/**
 * Tabelle „Name | Stä. | …“ (Gürtel der Riesenstärke): je Zeile eine Möglichkeit „Attribut auf Wert“; die Beschriftung ist
 * der Zusatz in Klammern („Hügel“). null = keine solche Tabelle.
 */
function abilityTableChoice(body: readonly SrdBlock[]): Choice | null {
  for (const b of body) {
    if (b.type !== 'table' || !b.head) continue;
    const col = b.head.findIndex((h) => SHORT[inlineText(h).trim().replace(/\.$/, '').toLocaleLowerCase('de')] !== undefined);
    if (col < 1) continue;
    const ability = SHORT[inlineText(b.head[col]!).trim().replace(/\.$/, '').toLocaleLowerCase('de')]!;
    const options = b.rows.flatMap((r, i) => {
      const score = Number(inlineText(r[col] ?? []).trim());
      if (!Number.isInteger(score) || score < 1 || score > 30) return [];
      const name = inlineText(r[0] ?? []).trim();
      const label = /\(([^)]+)\)\s*$/.exec(name)?.[1] ?? name;
      return [{ id: `v${i + 1}`, label: `${label} (${score})`, effects: [{ t: 'abilitySet' as const, ability, score }] }];
    });
    if (options.length >= 2 && (ABILITY_KEYS as readonly string[]).includes(ability)) return { id: 'kind', label: 'Art', count: 1, from: { from: 'list', options } };
  }
  return null;
}

const IOUN_STONE = 'srd-5.2.1:magicItems:ioun-stone';
/** Was der Bogen bei einem Ioun-Stein nicht selbst rechnet: Hinweis an der Sorte. */
const IOUN_NOTES: Record<string, string> = {
  Absorption: 'Hebt als Reaktion Zauber bis zum 4. Grad auf, insgesamt 20 Zaubergrade; danach ist der Stein erloschen',
  'Höhere Absorption': 'Hebt als Reaktion Zauber bis zum 8. Grad auf, insgesamt 20 Zaubergrade; danach ist der Stein erloschen',
  Ernährung: 'Du musst weder essen noch trinken',
  Meisterschaft: 'Übungsbonus +1 – rechnet der Bogen nicht mit',
  Regeneration: 'Jede Stunde 15 Trefferpunkte zurück, sofern du mindestens 1 hast',
  Reserve: 'Speichert bis zu vier Zaubergrade; gespeicherte Zauber kannst du wirken',
};

/** Ioun-Stein: je Spielart eine Möglichkeit mit den Wirkungen aus ihrem Absatz, sonst einem Hinweis. */
function iounChoice(body: readonly SrdBlock[]): Choice {
  const options = body.flatMap((b) => {
    const v = b.type === 'p' ? variantOf(b.c) : null;
    if (b.type !== 'p' || !v) return [];
    const found = itemEffectsFromText(srdSentences([{ ...b, c: b.c.slice(1) }]));
    const note = IOUN_NOTES[v.name];
    const effects: Effect[] = [...found.effects, ...(note ? [{ t: 'note' as const, text: note }] : [])];
    return [{ label: v.name, text: v.rarity.charAt(0).toUpperCase() + v.rarity.slice(1), effects }];
  }).map((o, i) => ({ id: `v${i + 1}`, ...o }));
  return { id: 'kind', label: 'Art', count: 1, from: { from: 'list', options } };
}

/** Zauber und Ladungen, die der Datenstand nur als Fließtext ohne Verweise hat. */
const FLAT_TABLES: Record<string, [string, number][]> = {
  'srd-5.2.1:magicItems:staff-of-fire': [['burning-hands', 1], ['fireball', 3], ['wall-of-fire', 4]],
  'srd-5.2.1:magicItems:staff-of-frost': [['ice-storm', 4], ['wall-of-ice', 4], ['cone-of-cold', 5], ['fog-cloud', 1]],
  'srd-5.2.1:magicItems:rod-of-resurrection': [['heal', 1], ['resurrection', 5]],
};

/**
 * Tabelle „Zauber | Ladungskosten“ (Stäbe, Zauberstäbe): je Zeile der Zauber aus den Ladungen, mit Preis, Grad der
 * Fassung („Version des 5. Grades“) und fester SG. Preis 0 = beliebig oft; „1 Ladung pro Zaubergrad“ = Hinweis.
 */
function chargeSpells(id: string, body: readonly SrdBlock[], have: readonly Effect[]): Effect[] {
  const out: Effect[] = [];
  const add = (spell: string, cost: number, more: { grade?: number; note?: string; dc?: number } = {}) => {
    if ([...have, ...out].some((e) => e.t === 'spell' && e.spell === spell)) return;
    const { dc, ...cast } = more;
    out.push({ t: 'spell', spell, mode: 'known', ...(cost > 0 ? { uses: 'charges' } : {}) });
    if (cost !== 1 || cast.grade || cast.note) out.push({ t: 'spellCast', spell, ...(cost > 0 ? { uses: 'charges' } : {}), ...(cost > 1 ? { cost } : {}), ...cast });
    if (dc) out.push({ t: 'spellDc', spell, dc });
  };
  for (const b of body) {
    if (b.type !== 'table' || !b.head) continue;
    if (inlineText(b.head[0] ?? []).trim() !== 'Zauber' || inlineText(b.head[1] ?? []).trim() !== 'Ladungskosten') continue;
    for (const r of b.rows) {
      const spell = refsOf(r[0] ?? [])[0]?.id;
      const text = inlineText(r[0] ?? []);
      const price = inlineText(r[1] ?? []).trim();
      const n = /^\d+/.exec(price);
      if (!spell || !n) continue;
      const grade = /Version des (\d)\. Grades/.exec(text);
      const dc = /Rettungswurf-SG (\d+)/.exec(text);
      const per = /pro Zaubergrad(?: \(max\. (\d+))?/.exec(price);
      add(spell, Number(n[0]), { ...(grade ? { grade: Number(grade[1]) } : {}), ...(dc ? { dc: Number(dc[1]) } : {}), ...(per ? { note: `1 Ladung je Grad${per[1] ? `, höchstens ${per[1]}` : ''}` } : {}) });
    }
  }
  for (const [slug, cost] of FLAT_TABLES[id] ?? []) add(`srd-5.2.1:spells:${slug}`, cost);
  return out;
}

/** Trinken: 2W4+2 Trefferpunkte als Bonusaktion; ein Stück weniger (character.ts: Gegenstände, die verbraucht werden). */
const drink = (dice: string): Effect | null => {
  const m = /^(\d+)W(\d+)(?:\+(\d+))?$/.exec(dice.replace(/\s+/g, ''));
  return m ? { t: 'healFrom', dice: `${m[1]}W${m[2]}`, ...(m[3] ? { bonus: [Number(m[3])] } : {}), activation: 'bonus', label: 'Trinken' } : null;
};

/** Heiltränke: je Zeile der Tabelle „Trank | Zurückerhaltene TP“ eine Art, zu wählen je Exemplar. */
function potionRule(body: readonly SrdBlock[]): ItemRule | null {
  for (const b of body) {
    if (b.type !== 'table' || !b.head || !/^Zurückerhaltene TP$/.test(inlineText(b.head[1] ?? []).trim())) continue;
    const options = b.rows.flatMap((r, i) => {
      const e = drink(inlineText(r[1] ?? []));
      return e ? [{ id: `v${i + 1}`, label: inlineText(r[0] ?? []).trim(), effects: [e] }] : [];
    });
    if (options.length) return { variant: 'item', needs: 'carried', base: null, choices: [{ id: 'kind', label: 'Art', count: 1, from: { from: 'list', options } }], effects: [] };
  }
  return null;
}

type ItemRule = Extract<RuleBlock, { variant: 'item' }>;

/** Baustein eines Gegenstands der Ausrüstungsliste: nur der Heiltrank rechnet. */
export function srdEquipmentRule(e: SrdEquipment): ItemRule | null {
  if (e.id !== 'srd-5.2.1:equipment:potion-of-healing') return null;
  const dice = /erhält (\d+W\d+\+\d+) Trefferpunkte/.exec(e.body.map((b) => (b.type === 'p' ? inlineText(b.c) : '')).join(' '))?.[1];
  const effect = dice ? drink(dice) : null;
  return effect ? { variant: 'item', needs: 'carried', base: null, choices: [], effects: [effect] } : null;
}

const BOWS = ['longbow', 'shortbow'].map((x) => `srd-5.2.1:equipment:${x}`);
/** Übung und Schadensbonus mit Lang- und Kurzbögen (Armschienen des Bogenschützen) – braucht die Seiten der Waffen. */
function bowBonus(sentences: readonly ItemSentence[]): Effect[] {
  for (const { text } of sentences) {
    const m = /Übung im Umgang mit Lang- und Kurzbögen und erhältst einen Bonus von \+(\d+) auf Schadenswürfe/.exec(text);
    if (m) return [{ t: 'prof', what: 'weapon', ids: [...BOWS] }, { t: 'extraDamage', on: 'ranged', weapons: [...BOWS], amount: Number(m[1]) }];
  }
  return [];
}

/** Feld „Wirkung“ („Angriffswürfe +2; Schadenswürfe +2“) als Rückfall für die Waffe, wenn der Text nichts hergibt. */
function effectField(text: string, have: readonly Effect[]): Effect[] {
  const out: Effect[] = [];
  const part = (re: RegExp) => {
    const m = re.exec(text);
    return m ? Number(m[1]) : null;
  };
  // RK und Rettungswürfe nur aus dem Text (dort mit Bedingungen wie „übertragen“ geprüft).
  const at = part(/Angriffswürfe \+(\d+)/);
  const dm = part(/Schadenswürfe \+(\d+)/);
  if ((at !== null || dm !== null) && !have.some((e) => e.t === 'itemWeapon')) out.push({ t: 'itemWeapon', attack: at ?? 0, damage: dm ?? 0 });
  return out;
}

const QUARTERSTAFF = 'srd-5.2.1:equipment:quarterstaff';
const USED_AS: Record<string, string> = { Kampfstab: QUARTERSTAFF, Streitkolben: 'srd-5.2.1:equipment:mace' };

/** Baustein eines magischen Gegenstands des SRD; null = keiner (Trank, Schriftrolle, nichts Rechenbares). */
export function srdItemRule(e: SrdMagicItem): ItemRule | null {
  if (e.categoryKey === 'potion') return potionRule(e.body);
  if (e.categoryKey === 'scroll') return null;
  const weaponLike = e.categoryKey === 'weapon';
  const armorLike = e.categoryKey === 'armor';
  const sentences = srdSentences(e.body);
  const found = itemEffectsFromText(sentences, { weaponLike, armorLike });
  const extra: Effect[] = [...effectField(e.effect, found.effects), ...bowBonus(sentences), ...chargeSpells(e.id, e.body, found.effects), ...listNotes(e.body, found.effects), ...found.unsure.map((u): Effect => ({ t: 'note', text: u }))];
  const table = e.id === IOUN_STONE ? iounChoice(e.body) : abilityTableChoice(e.body);
  // Stäbe mit Waffenbonus (Stab des Schlagens +3 …) sind Kampfstäbe: ohne Grundwaffe gäbe es keine Angriffszeile.
  const staffWeapon = e.categoryKey === 'staff' && [...found.effects, ...extra].some((x) => x.t === 'itemWeapon');
  // „kann als magischer Kampfstab/Streitkolben verwendet werden“ (Stab der Verkümmerung, Zepter der Herrschaftlichen Macht).
  const usable = sentences.map((x) => /\bkann als magische[rsn]? (\p{L}+) verwendet werden\b/iu.exec(x.text)?.[1]).find((x) => x);
  const usedAs = usable ? USED_AS[usable] : undefined;
  const base = weaponLike || armorLike ? itemBaseOf(e.categoryText, e.base ?? null) : usedAs ? { page: usedAs } : staffWeapon ? { page: QUARTERSTAFF } : null;
  return itemRule(itemNeedsOf(e.attunement), base, found, { effects: extra, choices: table ? [table] : [] });
}
