/**
 * Regelbausteine 'item' für magische Gegenstände des SRD 5.2.1 – aus dem öffentlichen Datenstand (Text, Art-Zeile,
 * Einstimmung, Grundgegenstand, Feld „Wirkung“). Rein; benutzt von srdRules.srdRuleBlocks (Übernahme und „Regelbausteine
 * nachtragen“). Tränke und Schriftrollen bekommen keinen Baustein (verbraucht statt getragen).
 */
import { itemBaseOf, itemEffectsFromText, itemNeedsOf, itemRule, type ItemSentence } from './itemText';
import { ABILITY_KEYS, type AbilityKey, type Choice, type Effect, type RuleBlock } from './ruleBlocks';
import type { SrdBlock, SrdInline, SrdMagicItem } from './srdFormat';

const inlineText = (c: readonly SrdInline[]): string => c.map((x) => (typeof x === 'string' ? x : x.text)).join('');
const refsOf = (c: readonly SrdInline[]): { id: string; text: string }[] => c.flatMap((x) => (typeof x === 'object' && x.type === 'ref' ? [{ id: x.id, text: x.text }] : []));

/** Sätze der Absätze (auch in Listen und Kästen), je Satz die Verweise, deren Text in ihm steht. */
export function srdSentences(body: readonly SrdBlock[]): ItemSentence[] {
  const out: ItemSentence[] = [];
  const para = (c: readonly SrdInline[]) => {
    const text = inlineText(c);
    const refs = refsOf(c);
    for (const s of text.split(/(?<=[.!?])\s+/)) {
      const own = refs.filter((r) => s.includes(r.text)).map((r) => r.id);
      out.push(own.length ? { text: s, refs: own } : { text: s });
    }
  };
  // Absätze einer Spielart („**Schutz (selten):** …“ beim Ioun-Stein) gelten nur für sie – nicht für den Gegenstand.
  const variant = (c: readonly SrdInline[]) => {
    const first = c[0];
    return typeof first === 'object' && first.type === 'b' && /\((?:gewöhnlich|ungewöhnlich|selten|sehr selten|legendär|artefakt)\)/i.test(first.text);
  };
  const walk = (b: SrdBlock) => {
    if ((b.type === 'p' || b.type === 'h') && variant(b.c)) return;
    if (b.type === 'p' || b.type === 'h') para(b.c);
    else if (b.type === 'ul' || b.type === 'ol') b.items.forEach((it) => it.forEach(walk));
    else if (b.type === 'note') b.c.forEach(walk);
  };
  body.forEach(walk);
  return out;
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

/** Baustein eines magischen Gegenstands des SRD; null = keiner (Trank, Schriftrolle, nichts Rechenbares). */
export function srdItemRule(e: SrdMagicItem): Extract<RuleBlock, { variant: 'item' }> | null {
  if (e.categoryKey === 'potion' || e.categoryKey === 'scroll') return null;
  const weaponLike = e.categoryKey === 'weapon';
  const armorLike = e.categoryKey === 'armor';
  const found = itemEffectsFromText(srdSentences(e.body), { weaponLike, armorLike });
  const extra: Effect[] = [...effectField(e.effect, found.effects), ...found.unsure.map((u): Effect => ({ t: 'note', text: u }))];
  const table = abilityTableChoice(e.body);
  // Stäbe mit Waffenbonus (Stab des Schlagens +3 …) sind Kampfstäbe: ohne Grundwaffe gäbe es keine Angriffszeile.
  const staffWeapon = e.categoryKey === 'staff' && [...found.effects, ...extra].some((x) => x.t === 'itemWeapon');
  const base = weaponLike || armorLike ? itemBaseOf(e.categoryText, e.base ?? null) : staffWeapon ? { page: QUARTERSTAFF } : null;
  return itemRule(itemNeedsOf(e.attunement), base, found, { effects: extra, choices: table ? [table] : [] });
}
