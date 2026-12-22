/**
 * Regelpaket auf der Seite der Spieler-App: was vom Dienst kommt, wird hier gelesen und geprüft (Verzeichnis, Stücke),
 * und die Texte werden für Karten zugeschnitten. Rein, ohne Netz und Speicher – das Laden und Aufheben (IndexedDB)
 * steht in spieler/rulesCache.ts.
 *
 * Alles kommt zwar vom Spielleiter, kann aber aus einer älteren oder neueren Fassung von Weltwerk stammen: darum wird
 * jedes Stück wiederbelebt wie eine Datei (Unlesbares fällt weg, nie ein Absturz).
 */
import { formatNumber } from './formula';
import { reviveLevels } from './levels';
import { ABILITY_KEYS, DAMAGE_TYPES, isHeadVariant, joinPrimary, reviveRuleBlock, SENSES, SIZES, type AbilityKey, type DamageType, type RuleBlock } from './ruleBlocks';
import { ABILITIES, SKILLS } from './sheet';
import { RULES_AREAS, RULES_FORMAT, type ItemInfo, type RulesChunk, type RulesIndex, type RulesPage, type RulesRelease, type RulesText, type SpellEffect, type SpellEffectPart, type SpellInfo } from './rulesPackage';
import type { DocNode, ShelfArea } from './types';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
const isHash = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

function reviveItem(raw: unknown): ItemInfo | undefined {
  if (!isObj(raw)) return undefined;
  const kind = raw['kind'];
  if (kind !== 'weapon' && kind !== 'armor' && kind !== 'tool' && kind !== 'gear' && kind !== 'magic') return undefined;
  const out: ItemInfo = { kind };
  if (isNum(raw['weight']) && raw['weight'] >= 0) out.weight = raw['weight'];
  if (typeof raw['cost'] === 'string' && raw['cost'] !== '') out.cost = raw['cost'];
  if (typeof raw['attunement'] === 'boolean') out.attunement = raw['attunement'];
  if (typeof raw['category'] === 'string' && raw['category'] !== '') out.category = raw['category'];
  if (raw['fixedWeight'] === true) out.fixedWeight = true;
  const w = raw['weapon'];
  if (isObj(w) && typeof w['category'] === 'string') {
    out.weapon = {
      category: w['category'] as NonNullable<ItemInfo['weapon']>['category'],
      ranged: w['ranged'] === true,
      mastery: str(w['mastery']),
      damage: str(w['damage']),
      properties: str(w['properties']),
    };
    if (typeof w['masteryPage'] === 'string' && w['masteryPage'] !== '') out.weapon.masteryPage = w['masteryPage'];
  }
  const a = raw['armor'];
  if (isObj(a) && typeof a['type'] === 'string' && isNum(a['base'])) {
    const armor: NonNullable<ItemInfo['armor']> = { type: a['type'] as NonNullable<ItemInfo['armor']>['type'], base: a['base'], dexMax: isNum(a['dexMax']) ? a['dexMax'] : null };
    if (isNum(a['bonus'])) armor.bonus = a['bonus'];
    if (isNum(a['strength'])) armor.strength = a['strength'];
    if (a['stealthDisadvantage'] === true) armor.stealthDisadvantage = true;
    out.armor = armor;
  }
  return out;
}

const isAbilityKey = (x: unknown): x is AbilityKey => typeof x === 'string' && (ABILITY_KEYS as readonly string[]).includes(x);
const isDamageType = (x: unknown): x is DamageType => typeof x === 'string' && DAMAGE_TYPES.some((d) => d.key === x);

/** Zauber-Infos aus dem Verzeichnis (Grad, Klassen, Schule, Zeit, Reichweite … und was der Bogen daraus rechnet). */
function reviveSpell(raw: unknown): SpellInfo | undefined {
  if (!isObj(raw) || !isNum(raw['level'])) return undefined;
  const out: SpellInfo = { level: raw['level'], classes: strs(raw['classes']) };
  for (const k of ['school', 'castingTime', 'range', 'components', 'duration'] as const) {
    const v = raw[k];
    if (typeof v === 'string' && v !== '') out[k] = v;
  }
  if (typeof raw['concentration'] === 'boolean') out.concentration = raw['concentration'];
  if (typeof raw['ritual'] === 'boolean') out.ritual = raw['ritual'];
  if (isNum(raw['concentrationTo'])) out.concentrationTo = raw['concentrationTo'];
  if (raw['attack'] === 'melee' || raw['attack'] === 'ranged') out.attack = raw['attack'];
  if (isAbilityKey(raw['save'])) out.save = raw['save'];
  const e = raw['effect'];
  if (isObj(e) && (e['kind'] === 'damage' || e['kind'] === 'heal' || e['kind'] === 'temp') && typeof e['dice'] === 'string' && e['dice'] !== '') {
    const effect: SpellEffect = { kind: e['kind'], dice: e['dice'] };
    if (isDamageType(e['damage'])) effect.damage = e['damage'];
    if (e['addMod'] === true) effect.addMod = true;
    if (isNum(e['cantripStep']) && e['cantripStep'] > 0) effect.cantripStep = e['cantripStep'];
    if (isNum(e['slotStep']) && Number.isInteger(e['slotStep']) && e['slotStep'] > 0) effect.slotStep = e['slotStep'];
    if (isNum(e['slotFrom']) && Number.isInteger(e['slotFrom']) && e['slotFrom'] >= 0 && e['slotFrom'] <= 9) effect.slotFrom = e['slotFrom'];
    if (isNum(e['slotBonus']) && e['slotBonus'] > 0) effect.slotBonus = e['slotBonus'];
    if (typeof e['label'] === 'string' && e['label'] !== '') effect.label = e['label'];
    if (strs(e['tiers']).length === 4) effect.tiers = strs(e['tiers']);
    const sh = e['shots'];
    if (isObj(sh) && isNum(sh['count']) && sh['count'] >= 1 && (sh['word'] === 'ray' || sh['word'] === 'dart')) {
      effect.shots = { count: Math.floor(sh['count']), word: sh['word'], ...(sh['cantrip'] === true ? { cantrip: true as const } : {}), ...(isNum(sh['slot']) && sh['slot'] > 0 ? { slot: sh['slot'] } : {}) };
    }
    const also = (Array.isArray(e['also']) ? e['also'] : []).flatMap((x): SpellEffectPart[] => {
      if (!isObj(x) || typeof x['dice'] !== 'string' || x['dice'] === '') return [];
      const part: SpellEffectPart = { dice: x['dice'] };
      if (isDamageType(x['damage'])) part.damage = x['damage'];
      if (x['addMod'] === true) part.addMod = true;
      if (isNum(x['slotStep']) && x['slotStep'] > 0) part.slotStep = x['slotStep'];
      if (isNum(x['slotFrom']) && x['slotFrom'] >= 0) part.slotFrom = x['slotFrom'];
      if (typeof x['note'] === 'string' && x['note'] !== '') part.note = x['note'];
      return [part];
    });
    if (also.length) effect.also = also;
    out.effect = effect;
  }
  if (raw['upcastNote'] === true) out.upcastNote = true;
  return out;
}

function revivePage(raw: unknown): RulesPage | null {
  if (!isObj(raw) || typeof raw['id'] !== 'string' || raw['id'] === '') return null;
  const area = raw['area'];
  if (typeof area !== 'string' || !RULES_AREAS.includes(area as ShelfArea)) return null;
  const rules: RulesPage['rules'] = [];
  for (const r of Array.isArray(raw['rules']) ? raw['rules'] : []) {
    if (!isObj(r) || typeof r['id'] !== 'string') continue;
    const rule = reviveRuleBlock(r['rule']);
    if (!rule) continue;
    const entry: { id: string; rule: RuleBlock; title?: string } = { id: r['id'], rule };
    if (typeof r['title'] === 'string' && r['title'] !== '') entry.title = r['title'];
    rules.push(entry);
  }
  const p: RulesPage = {
    id: raw['id'],
    title: str(raw['title']),
    icon: str(raw['icon']),
    parentId: typeof raw['parentId'] === 'string' ? raw['parentId'] : null,
    order: isNum(raw['order']) ? raw['order'] : 0,
    area: area as ShelfArea,
    kindIds: strs(raw['kindIds']),
    rules,
    levels: isObj(raw['levels']) ? reviveLevels(raw['levels']) : null,
  };
  const aliases = strs(raw['aliases']);
  if (aliases.length) p.aliases = aliases;
  if (typeof raw['source'] === 'string' && raw['source'] !== '') p.source = raw['source'];
  if (typeof raw['summary'] === 'string' && raw['summary'] !== '') p.summary = raw['summary'];
  const spell = reviveSpell(raw['spell']);
  if (spell) p.spell = spell;
  const item = reviveItem(raw['item']);
  if (item) p.item = item;
  if (isNum(raw['chunk']) && raw['chunk'] >= 0) p.chunk = Math.floor(raw['chunk']);
  return p;
}

/** Verzeichnis aus dem Dienst lesen; null = keines (falsches Format, kaputt). Kaputte Seiten fallen einzeln weg. */
export function reviveRulesIndex(raw: unknown): RulesIndex | null {
  if (!isObj(raw) || raw['format'] !== RULES_FORMAT || !Array.isArray(raw['pages'])) return null;
  const seen = new Set<string>();
  const pages = raw['pages'].flatMap((x) => {
    const p = revivePage(x);
    if (!p || seen.has(p.id)) return [];
    seen.add(p.id);
    return [p];
  });
  const chunks = (Array.isArray(raw['chunks']) ? raw['chunks'] : []).flatMap((c) => (isObj(c) && isHash(c['hash']) ? [{ hash: c['hash'], bytes: isNum(c['bytes']) ? c['bytes'] : 0 }] : []));
  return { format: RULES_FORMAT, at: isNum(raw['at']) ? raw['at'] : 0, pages, chunks, license: typeof raw['license'] === 'string' ? raw['license'] : null };
}

function reviveDoc(raw: unknown, depth = 0): DocNode | null {
  if (!isObj(raw) || typeof raw['type'] !== 'string' || depth > 60) return null;
  const n: DocNode = { type: raw['type'] };
  if (isObj(raw['attrs'])) n.attrs = raw['attrs'];
  if (typeof raw['text'] === 'string') n.text = raw['text'];
  if (Array.isArray(raw['marks'])) n.marks = raw['marks'].flatMap((m) => (isObj(m) && typeof m['type'] === 'string' ? [{ type: m['type'] }] : []));
  if (Array.isArray(raw['content'])) n.content = raw['content'].flatMap((c) => reviveDoc(c, depth + 1) ?? []);
  return n;
}

/** Ein Textstück lesen; null = keines. */
export function reviveRulesChunk(raw: unknown): RulesChunk | null {
  if (!isObj(raw) || raw['format'] !== RULES_FORMAT || !isObj(raw['texts'])) return null;
  const texts: Record<string, RulesText> = {};
  for (const [id, t] of Object.entries(raw['texts'])) {
    if (!isObj(t)) continue;
    const doc = reviveDoc(t['doc']);
    if (!doc) continue;
    const text: RulesText = { doc };
    if (Array.isArray(t['facts'])) {
      const facts = t['facts'].flatMap((f): [string, string][] => (Array.isArray(f) && typeof f[0] === 'string' && typeof f[1] === 'string' ? [[f[0], f[1]]] : []));
      if (facts.length) text.facts = facts;
    }
    texts[id] = text;
  }
  return { format: RULES_FORMAT, texts };
}

/** Adresse eines Regel-Blobs für einen Spieler (wie Bilder: `?p=<Spieler>&s=<Schlüssel>`). */
export function rulesBlobUrl(i: { table: string; player: string; key: string }, hash: string): string {
  return `/api/t/${encodeURIComponent(i.table)}/regeln/${hash}?p=${encodeURIComponent(i.player)}&s=${encodeURIComponent(i.key)}`;
}

/** Prüfsumme des Stücks, in dem der Text einer Seite steht; null = kein Text. */
export function chunkHashOf(index: RulesIndex, pageId: string): string | null {
  const p = index.pages.find((x) => x.id === pageId);
  if (!p || p.chunk === undefined) return null;
  return index.chunks[p.chunk]?.hash ?? null;
}

/** Blobs, die eine Freigabe braucht und die das Gerät noch nicht hat (Verzeichnis zuerst). */
export function missingBlobs(release: RulesRelease, have: ReadonlySet<string>): string[] {
  return release.blobs.filter((h) => !have.has(h));
}

/** Blobs, die keine der gemerkten Freigaben mehr nennt (dürfen vom Gerät weg). */
export function unusedBlobs(stored: readonly string[], releases: readonly (RulesRelease | null)[]): string[] {
  const keep = new Set(releases.flatMap((r) => r?.blobs ?? []));
  return stored.filter((h) => !keep.has(h));
}

// ---------------------------------------------------------------- Texte für Karten

/** Reiner Text eines Knotens (Verweise mit ihrem Namen). */
export function nodeText(n: DocNode): string {
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'pageLink') return typeof n.attrs?.['label'] === 'string' ? n.attrs['label'] : '';
  return (n.content ?? []).map(nodeText).join(n.type === 'doc' ? '\n' : '');
}

/** Länge des lesbaren Textes (für „Mehr zeigen“ erst ab einer gewissen Länge). */
export const docTextLength = (doc: DocNode): number => nodeText(doc).length;

const cleanTitle = (s: string): string => s.trim().replace(/[:.]+$/, '').trim().toLocaleLowerCase('de');

/** Beginnt ein Absatz mit einem fetten Namen („**Dunkelsicht:** …“)? Dann dieser Name. */
function boldLead(n: DocNode): string | null {
  if (n.type !== 'paragraph') return null;
  const first = n.content?.[0];
  if (!first || first.type !== 'text' || !first.marks?.some((m) => m.type === 'bold')) return null;
  return first.text ?? null;
}

const headingLevel = (n: DocNode): number => (n.type === 'heading' && typeof n.attrs?.['level'] === 'number' ? n.attrs['level'] : 0);

/**
 * Abschnitt einer Seite zu einer eingebetteten Fähigkeit: ab der Überschrift mit diesem Titel bis zur nächsten
 * Überschrift gleicher oder höherer Ebene, oder der Absatz „**Titel:** …“ samt folgender Listen bis zum nächsten
 * fetten Anfang. null = nicht gefunden (dann zeigt die Karte keinen Text statt der ganzen Seite).
 */
export function docSection(doc: DocNode, title: string): DocNode | null {
  const want = cleanTitle(title);
  if (!want) return null;
  const nodes = doc.content ?? [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    const lvl = headingLevel(n);
    if (lvl > 0 && cleanTitle(nodeText(n)) === want) {
      const out: DocNode[] = [];
      for (let j = i + 1; j < nodes.length; j++) {
        const m = nodes[j]!;
        const l = headingLevel(m);
        if (l > 0 && l <= lvl) break;
        out.push(m);
      }
      return out.length ? { type: 'doc', content: out } : null;
    }
    const lead = boldLead(n);
    if (lead !== null && cleanTitle(lead) === want) {
      const out: DocNode[] = [n];
      for (let j = i + 1; j < nodes.length; j++) {
        const m = nodes[j]!;
        if (headingLevel(m) > 0 || boldLead(m) !== null || m.type === 'paragraph') break;
        out.push(m);
      }
      return { type: 'doc', content: out };
    }
  }
  return null;
}

// ---------------------------------------------------------------- Kurzinfo für Spieler

const abilityName = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;

/**
 * Kurzinfo einer Regelseite für Spieler, ausgeschrieben (B7): Klasse „Trefferwürfel W6 · Intelligenz · zaubert“,
 * Spezies „Mittelgroß · 9 m · Dunkelsicht“, Hintergrund „Konstitution, Intelligenz, Weisheit · Arkane Kunde,
 * Geschichte“. Ohne Zählungen („2 Wirkungen“) und ohne Kürzel. Leer = nichts zu sagen (Unterklasse, Talent, Fähigkeit).
 */
export function playerRuleLine(page: Pick<RulesPage, 'rules'>): string {
  const head = page.rules.find((r) => isHeadVariant(r.rule.variant))?.rule;
  if (!head) return '';
  const parts: string[] = [];
  const fixedSkills = (rule: RuleBlock): string[] =>
    rule.effects.flatMap((e) => (e.t === 'prof' && e.what === 'skill' && !e.level ? e.ids : [])).map((id) => SKILLS.find((s) => s.key === id)?.name ?? id);
  switch (head.variant) {
    case 'class':
      parts.push(`Trefferwürfel W${head.hitDie}`);
      if (head.primary.length) parts.push(joinPrimary(head, head.primary.map(abilityName)));
      if (head.spellcasting) parts.push('zaubert');
      break;
    case 'species': {
      if (head.size.length) parts.push(head.size.map((k) => SIZES.find((x) => x.key === k)?.label ?? k).join(' oder '));
      if (head.speed > 0) parts.push(`${formatNumber(head.speed)} m`);
      const senses = new Set<string>();
      for (const r of page.rules) for (const e of r.rule.effects) if (e.t === 'sense') senses.add(SENSES.find((x) => x.key === e.sense)?.label ?? e.sense);
      parts.push(...senses);
      break;
    }
    case 'background': {
      if (head.abilities.length) parts.push(head.abilities.map(abilityName).join(', '));
      const skills = fixedSkills(head);
      if (skills.length) parts.push(skills.join(', '));
      break;
    }
    default:
      return '';
  }
  return parts.filter((x) => x.trim() !== '').join(' · ');
}
