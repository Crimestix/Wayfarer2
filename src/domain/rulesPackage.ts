/**
 * Regelpaket: was die Spieler-App vom Regelwerk des Spielleiters bekommt – nur auf Knopfdruck („Regelwerk für Spieler
 * freigeben“). Aus den Seiten der Bereiche Regelwerk, Zauber und Gegenstände; nie Papierkorb, nie „für Spieler
 * ausgeblendet“ (samt Unterseiten), nie Geheimnisse (`secret`-Knoten), nie Bestiarium, Geschichte, Welt oder Gruppe.
 *
 * Aufbau: ein **Inhaltsverzeichnis** (`RulesIndex`: alle Seiten mit Titel, Baum, Arten, Regelbausteinen, Stufen-Blöcken,
 * Zauber- und Gegenstandsangaben – alles, was der Charakterbau rechnet) und **Textstücke** (`RulesChunk`: der lesbare
 * Text je Seite). Jedes Stück und das Verzeichnis werden als JSON mit gzip gepackt und unter der SHA-256-Prüfsumme der
 * gepackten Bytes beim Dienst abgelegt (`regeln/<hash>`, wie Bilder). Die App holt nur, was ihr fehlt, und hebt alles in
 * IndexedDB auf (offline).
 *
 * Gemessen am 16. 12. 2026 (SRD 5.2.1, Bereiche Regelwerk + Zauber + Gegenstände, 1.361 Seiten): Text als TipTap-JSON
 * roh 3,19 MB, gzip 0,43 MB (Regelwerk allein 1,42 MB / 0,22 MB). Mit RULES_CHUNK_LIMIT also drei Stücke zu je
 * etwa 150 KB gepackt, dazu das Verzeichnis (geschätzt 0,3–0,5 MB roh, unter 0,1 MB gepackt).
 *
 * Dieselbe Funktion liefert in Weltwerk das Verzeichnis für die Ableitung (CharacterBlock rechnet wie die App).
 * Diese Datei: Typen, Grenzen und Signaturen. Vertrag in docs/charakterbau.md („Vertrag Charakterbau“).
 */
import { blockSources } from './blocks';
import { reviveLevels, type Levels } from './levels';
import { isEmptyDoc, pageDocs } from './pages';
import { DAMAGE_TYPES, duplicateChoiceIds, isHeadVariant, reviveRuleBlockData, RULE_VARIANT_NAMES, type AbilityKey, type ArmorKey, type DamageType, type EquipOption, type RuleBlock, type WeaponCategory } from './ruleBlocks';
import { normalize } from './search';
import { equipKey, equipOptionsFromText } from './pasteEquip';
import { playerRuleLine } from './rulesClient';
import { fixedSpell } from './spellFixes';
import { cantripStepOf, germanDice, slotBonusOf, slotStepOf, spellShotsOf, SPELL_UPGRADE_HEAD, type SpellShots } from './spellUpgrade';
import { srdFieldId } from './srdFormat';
import type { StatField, Stats, StatValue } from './stats';
import type { DocNode, Page, ShelfArea } from './types';

export const RULES_FORMAT = 1 as const;

/** Bereiche, deren Seiten ins Paket gehen. */
export const RULES_AREAS: readonly ShelfArea[] = ['rules', 'spells', 'items'];

/** Höchstens so viele Bytes (JSON, roh, UTF-8) je Textstück; das Verzeichnis darf ebenso groß sein. */
export const RULES_CHUNK_LIMIT = 1_500_000;
/** Höchstens so viele Bytes (gepackt) nimmt der Dienst je `regeln/<hash>` an. */
export const RULES_BLOB_LIMIT = 1_000_000;
/** Höchstens so viele Regel-Blobs je Tisch; beim Freigeben löscht der Dienst alle, die das neue Verzeichnis nicht nennt. */
export const RULES_BLOB_COUNT = 40;
/** MIME-Art der Blobs beim Hochladen (gzip-gepacktes JSON). */
export const RULES_BLOB_TYPE = 'application/gzip';

// ---------------------------------------------------------------- Verzeichnis

/** Waffe oder Rüstung, gelesen aus dem Werte-Block der Gegenstandsseite (Feldlisten Waffe/Rüstung des SRD). */
export interface ItemInfo {
  /** 'magic' = magischer Gegenstand (Feld „Seltenheit“ im Werte-Block). */
  kind: 'weapon' | 'armor' | 'tool' | 'gear' | 'magic';
  /** Gewicht je Stück in kg (Feld „Gewicht“: „0,5 kg“, „125 g“); fehlt = unbekannt („Variiert“). */
  weight?: number;
  /** Preis wie gedruckt („15 GM“). */
  cost?: string;
  /** Braucht Einstimmung (Feld „Einstimmung“ beginnt mit „Ja“). */
  attunement?: boolean;
  /** Kategorie eines magischen Gegenstands wie gedruckt – sagt, welche Grundgegenstände passen (domain/itemBase). */
  category?: string;
  /** Behälter mit festem Gewicht (`weight`): der Inhalt zählt nicht mit. */
  fixedWeight?: true;
  weapon?: {
    category: WeaponCategory;
    ranged: boolean;
    /** Name der Meisterschaft wie auf der Seite („Plagen“) und die Regelseite dazu, wenn verlinkt. */
    mastery: string;
    masteryPage?: string;
    damage: string;
    properties: string;
  };
  /** RK wie im Buch: „11 + GES-Modifikator“ → base 11, dexMax null; „(max. 2)“ → 2; „16“ → dexMax 0; Schild: bonus. */
  armor?: { type: ArmorKey; base: number; dexMax: number | null; bonus?: number; strength?: number; stealthDisadvantage?: boolean };
}

/**
 * Zauber, gelesen aus dem Werte-Block (Feldliste „Zauber“: Grad, Schule, Zeitaufwand, Reichweite, Komponenten,
 * Wirkungsdauer, Konzentration, Ritual) und – nur wo der Text es eindeutig sagt – Angriff, Rettungswurf und Wirkung.
 * Alles außer Grad und Klassen ist freiwillig (ältere Pakete und eigene Zauber ohne Felder): fehlt es, zeigt der Bogen
 * nichts statt zu raten.
 */
export interface SpellInfo {
  level: number;
  classes: string[];
  school?: string;
  castingTime?: string;
  range?: string;
  components?: string;
  duration?: string;
  concentration?: boolean;
  /** Konzentration nur bis zu diesem Platzgrad, darüber keine („ab dem 5. Grad keine Konzentration“ → 4). */
  concentrationTo?: number;
  ritual?: boolean;
  /** „Nahkampf-Zauberangriff“ / „Fernkampf-Zauberangriff“ im Text. */
  attack?: 'melee' | 'ranged';
  /** „…rettungswurf“ im Text (das erste genannte Attribut). */
  save?: AbilityKey;
  /** Erste Würfelangabe für Schaden bzw. Heilung im Text (ohne „Verwenden von Zauberplätzen höheren Grades“). */
  effect?: SpellEffect;
  /** Höhergrad- oder Aufwertungs-Absatz da, aber nichts daraus lesbar (mehr Ziele, Dauer …) – der Bogen weist auf den Text hin. */
  upcastNote?: true;
}

/** Weiterer Teil der Wirkung („… und 5W6 gleißenden Schaden“). Ohne `note` zur selben Zeit wie der erste Teil. */
export interface SpellEffectPart {
  dice: string;
  damage?: DamageType;
  addMod?: boolean;
  slotStep?: number;
  slotFrom?: number;
  /** Eigener Wurf zu anderer Zeit oder unter anderer Bedingung („am Ende des nächsten Zugs“, „Ges-Rettungswurf“). */
  note?: string;
}

export interface SpellEffect {
  /** 'temp' = temporäre TP. */
  kind: 'damage' | 'heal' | 'temp';
  /** „1W10“, „8W6“, „1W4+1“; fester Betrag „70“. */
  dice: string;
  /** Schadensart (nur bei Schaden, wenn genannt). */
  damage?: DamageType;
  /** „plus deinem Zauberwirken-Attributsmodifikator“. */
  addMod?: boolean;
  /** Zaubertrick, dessen Würfel mit der Stufe wachsen (5., 11., 17.): so viele Würfel je Stufe dazu. */
  cantripStep?: number;
  /** Höherer Grad: so viele Würfel derselben Art je Grad über `slotFrom` dazu („um 2W8 je Grad über dem 1.“). */
  slotStep?: number;
  /** Grad, ab dem `slotStep` zählt („über dem N.“); fehlt = Grad des Zaubers. */
  slotFrom?: number;
  /** Höherer Grad: fester Betrag je Grad dazu („5 zusätzliche temporäre TP“). */
  slotBonus?: number;
  /** Mehrere Strahlen bzw. Geschosse, jedes mit diesen Würfeln. */
  shots?: SpellShots;
  /** Zaubertrick mit wechselndem Würfel: Würfel ab Stufe 1, 5, 11, 17 ('' = noch keine). Geht vor `dice`. */
  tiers?: string[];
  /** Beschriftung statt der Schadensart („Waffenschaden“). */
  label?: string;
  /** Weitere Teile der Wirkung. */
  also?: SpellEffectPart[];
}

/** Eine Seite im Verzeichnis. Kein Text (der steht im Stück `chunk`). */
export interface RulesPage {
  id: string;
  title: string;
  icon: string;
  parentId: string | null;
  /** Reihenfolge unter Geschwistern (wie im Baum). */
  order: number;
  area: ShelfArea;
  kindIds: string[];
  aliases?: string[];
  /** Herkunft (Page.origin.source), z. B. 'srd-5.2.1' – Gruppe „Regelwerk“ statt „Eigenes“ in den Listen der App. */
  source?: string;
  /** Kurzfassung der Seite (Page.summary), wenn vorhanden – für Listenzeilen. */
  summary?: string;
  /**
   * Alle Regelbausteine der Seite in Textreihenfolge (Kennung des Blocks + Inhalt, wiederbelebt). `title` = Text der
   * letzten Überschrift vor dem Baustein (Name eingebetteter Fähigkeiten, z. B. Merkmale einer Spezies).
   */
  rules: { id: string; rule: RuleBlock; title?: string }[];
  /** Erster Stufen-Block der Seite (Klasse/Unterklasse). */
  levels: Levels | null;
  /** Zauber: Grad (0 = Zaubertrick) und Klassen (Seitenkennungen) aus Zeile „Klassen:“ und Zauberlisten der Klassen. */
  spell?: SpellInfo;
  item?: ItemInfo;
  /** Index in `RulesIndex.chunks`; fehlt = kein Text. */
  chunk?: number;
}

export interface RulesIndex {
  format: typeof RULES_FORMAT;
  /** Zeitpunkt des Packens (ms). */
  at: number;
  pages: RulesPage[];
  /** Textstücke in Reihenfolge; `hash` = SHA-256 (hex) der gepackten Bytes, `bytes` = gepackte Größe. */
  chunks: { hash: string; bytes: number }[];
  /** Seite „Lizenz und Herkunft“ (geht immer mit), wenn es sie gibt. */
  license: string | null;
}

/** Lesbarer Text einer Seite: Dokumentbaum ohne Geheimnisse und Blöcke (siehe playerDoc); Werte als Zeilen. */
export interface RulesText {
  doc: DocNode;
  /** Werte des Werte-Blocks als „Name: Wert“ (Grad, Schule, Reichweite …) – für Zauber- und Gegenstandskarten. */
  facts?: [string, string][];
}

export interface RulesChunk {
  format: typeof RULES_FORMAT;
  texts: Record<string, RulesText>;
}

/** Was der Dienst sich merkt und bei hello / Nachricht 'rules' schickt. */
export interface RulesRelease {
  /** SHA-256 (hex) des gepackten Verzeichnisses (`regeln/<index>`). */
  index: string;
  /** Freigegeben am (ms). */
  at: number;
  /** Seiten im Paket und Summe der gepackten Bytes (Verzeichnis + Stücke) – Anzeige „Regelwerk 1.361 Seiten, 0,5 MB“. */
  pages: number;
  bytes: number;
  /** Alle Blobs dieser Freigabe (Verzeichnis zuerst, dann die Stücke) – der Dienst löscht beim Freigeben alle anderen. */
  blobs: string[];
}

// ---------------------------------------------------------------- Bauen

export interface RulesBuild {
  /** Verzeichnis ohne Prüfsummen der Stücke (die entstehen erst beim Packen, siehe withChunkHashes). */
  index: Omit<RulesIndex, 'chunks'>;
  chunks: RulesChunk[];
  /** Ruhige Hinweise vor der Freigabe („Klasse „X“: Trefferwürfel fehlt“, „Seite „Y“ zu groß, Text gekürzt“). */
  hints: string[];
  /** Fester Fingerabdruck des Inhalts (unabhängig von `at`) – gleich = nichts geändert seit der letzten Freigabe. */
  fingerprint: string;
}

/**
 * Das Paket aus den Seiten der Kampagne. Rein und deterministisch: gleiche Seiten → gleiches JSON (außer `at`).
 * - Seiten: Bereich in RULES_AREAS, nicht im Papierkorb, nicht Vorlage, weder sie noch ein Vorfahr `playerHidden`.
 *   Die Seite „Lizenz und Herkunft“ geht immer mit (außer im Papierkorb).
 * - Text: playerDoc(Hauptseite) + Textreiter (je Reiter eine Überschrift mit seinem Namen); Kartenreiter fehlen.
 * - Regelbausteine über reviveRuleBlock; Stufen-Block über reviveLevels; Zauber/Gegenstand aus dem Werte-Block.
 * - Stücke: Seiten in Baumreihenfolge, ein Stück bis RULES_CHUNK_LIMIT; eine einzelne zu große Seite wird gekürzt
 *   (mit Hinweis), nie ganz weggelassen.
 * - `texts: false`: nur das Verzeichnis (chunks leer, keine `chunk`-Angaben) – für die Ableitung in Weltwerk, schnell.
 * - `limit`: Grenze je Stück (nur für Tests; Vorgabe RULES_CHUNK_LIMIT).
 */
export function buildRulesPackage(pages: readonly Page[], opts: { now: number; texts?: boolean; limit?: number }): RulesBuild {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const get = (id: string) => byId.get(id);
  const included = pages.filter((p) => isPlayerVisible(p, get));
  const inSet = new Set(included.map((p) => p.id));
  const hints: string[] = [];

  // Nächster mitgenommener Vorfahr (die Lizenzseite kann unter einer ausgeblendeten Seite stehen).
  const parentOf = (p: Page): string | null => {
    let id = p.parentId;
    const seen = new Set<string>();
    while (id !== null && !seen.has(id)) {
      seen.add(id);
      if (inSet.has(id)) return id;
      id = byId.get(id)?.parentId ?? null;
    }
    return null;
  };

  // Baumreihenfolge: Geschwister nach Reihenfolge, Titel, Kennung; Unerreichtes (Kreise) am Ende nach Kennung.
  const kids = new Map<string | null, Page[]>();
  const parents = new Map<string, string | null>();
  for (const p of included) {
    const parent = parentOf(p);
    parents.set(p.id, parent);
    const list = kids.get(parent) ?? [];
    list.push(p);
    kids.set(parent, list);
  }
  const sibling = (a: Page, b: Page) => a.order - b.order || cmp(a.title, b.title) || cmp(a.id, b.id);
  for (const list of kids.values()) list.sort(sibling);
  const ordered: Page[] = [];
  const reached = new Set<string>();
  const walk = (parent: string | null) => {
    for (const p of kids.get(parent) ?? []) {
      if (reached.has(p.id)) continue;
      reached.add(p.id);
      ordered.push(p);
      walk(p.id);
    }
  };
  walk(null);
  for (const p of [...included].sort((a, b) => cmp(a.id, b.id))) if (!reached.has(p.id)) ordered.push(p);

  // Regelbausteine, Stufen-Block und Werte je Seite.
  const rulesOf = new Map<string, RulesPage['rules']>();
  for (const p of ordered) {
    const rules = pageRules(p);
    rulesOf.set(p.id, rules);
    const heads = rules.filter((r) => isHeadVariant(r.rule.variant));
    if (heads.length > 1) hints.push(`„${titleOf(p)}“: mehrere Kopf-Bausteine (${heads.map((h) => RULE_VARIANT_NAMES[h.rule.variant]).join(', ')}) – es zählt nur der erste.`);
    const dup = duplicateChoiceIds(rules.map((r) => r.rule));
    if (dup.length) hints.push(`„${titleOf(p)}“: Wahlen mit gleicher Kennung (${dup.join(', ')}) – sie teilen sich ihre Antworten.`);
  }
  const isClass = (id: string | null) => id !== null && (rulesOf.get(id) ?? []).some((r) => r.rule.variant === 'class');
  const classByName = new Map<string, string>();
  for (const p of ordered) {
    if (!isClass(p.id)) continue;
    for (const n of [p.title, ...p.aliases]) if (n.trim() !== '' && !classByName.has(normalize(n.trim()))) classByName.set(normalize(n.trim()), p.id);
  }

  completeTextRules(ordered, rulesOf, classByName, hints);

  // Zauber: Klassen aus der Zeile „Klassen:“ der Zauberseite und aus den Zauberlisten (Unterseite einer Klasse).
  const spellClasses = new Map<string, Set<string>>();
  const addClass = (spell: string, cls: string) => {
    const set = spellClasses.get(spell) ?? new Set<string>();
    set.add(cls);
    spellClasses.set(spell, set);
  };
  for (const p of ordered) {
    const parent = p.parentId;
    if (parent !== null && isClass(parent) && normalize(p.title.trim()).startsWith(normalize('Zauberliste'))) {
      for (const id of linkIds(pageDocs(openPage(p)))) addClass(id, parent);
    }
    if (p.area === 'spells') {
      const docs = pageDocs(openPage(p));
      for (const cls of labelLinks(docs, 'Klassen')) addClass(p.id, cls);
      // „Klassen: Barde, Magier“ ohne Verweis: Namen (oder Zweitnamen) der Klassenseiten.
      for (const name of labelNames(docs, 'Klassen')) {
        const cls = classByName.get(normalize(name));
        if (cls) addClass(p.id, cls);
      }
    }
  }

  const out: RulesPage[] = [];
  const textOf = new Map<string, RulesText>();
  for (const p of ordered) {
    const stats = firstStats(p);
    const levelsBlock = blockSources(openPage(p)).find((b) => b.kind === 'levels');
    const rp: RulesPage = {
      id: p.id,
      title: p.title,
      icon: p.icon,
      parentId: parents.get(p.id) ?? null,
      order: p.order,
      area: p.area ?? 'rules',
      kindIds: [...p.kindIds],
      rules: rulesOf.get(p.id) ?? [],
      levels: levelsBlock && levelsBlock.kind === 'levels' ? reviveLevels(levelsBlock.levels) : null,
    };
    if (p.aliases.length) rp.aliases = [...p.aliases];
    if (p.origin?.source) rp.source = p.origin.source;
    if (p.summary.trim() !== '') rp.summary = p.summary.trim();
    else {
      // Regelseite mit Kopf-Baustein ohne eigene Kurzfassung: Kurzinfo für Spieler (Liste und Kopf im Bauassistenten).
      const line = playerRuleLine(rp);
      if (line) rp.summary = line;
    }
    if (p.area === 'spells' && stats) {
      const level = numberOf(statValue(stats, 'spell-level', ['Grad']));
      if (level === null) hints.push(`Zauber „${titleOf(p)}“: Grad fehlt – er erscheint in keiner Auswahl.`);
      else {
        rp.spell = { level, classes: [...(spellClasses.get(p.id) ?? [])].sort(cmp), ...spellFacts(stats), ...spellMechanics(pageDocs(openPage(p)), p.origin?.id ?? p.id) };
        if (!rp.spell.classes.length) hints.push(`Zauber „${titleOf(p)}“ gehört zu keiner Klasse (Zeile „Klassen: @Klasse“ auf der Seite oder eine Unterseite „Zauberliste …“ der Klasse) – er erscheint nur in Wahlen ohne Klasse.`);
      }
    } else if (p.area === 'spells' && !kids.has(p.id) && pageRules(p).length === 0) {
      // Seite ohne Unterseiten im Bereich Zauber, aber ohne Werte-Block: wohl ein Zauber ohne Zauber-Vorlage.
      hints.push(`Zauber „${titleOf(p)}“: kein Werte-Block mit „Grad“ (Zauber-Vorlage) – er erscheint in keiner Auswahl.`);
    }
    if (p.area === 'items' && stats) rp.item = itemInfo(stats, pageDocs(openPage(p)));
    out.push(rp);
    if (opts.texts !== false) {
      const text = pageText(p, inSet, stats);
      if (text) textOf.set(p.id, text);
    }
  }
  // Stücke.
  const limit = opts.limit ?? RULES_CHUNK_LIMIT;
  const chunks: RulesChunk[] = [];
  if (opts.texts !== false) {
    const overhead = byteLength(JSON.stringify({ format: RULES_FORMAT, texts: {} }));
    let cur: Record<string, RulesText> = {};
    let size = overhead;
    let count = 0;
    for (const rp of out) {
      let text = textOf.get(rp.id);
      if (!text) continue;
      const entry = (t: RulesText) => byteLength(JSON.stringify(rp.id)) + 1 + byteLength(JSON.stringify(t)) + 1;
      if (overhead + entry(text) > limit) {
        text = shorten(text, (t) => overhead + entry(t) <= limit);
        hints.push(`„${rp.title}“: Text zu lang für die Spieler-App – gekürzt.`);
      }
      const n = entry(text);
      if (count > 0 && size + n > limit) {
        chunks.push({ format: RULES_FORMAT, texts: cur });
        cur = {};
        size = overhead;
        count = 0;
      }
      cur[rp.id] = text;
      size += n;
      count++;
      rp.chunk = chunks.length;
    }
    if (count > 0) chunks.push({ format: RULES_FORMAT, texts: cur });
  }

  const license = included.find(isLicense)?.id ?? null;
  const fingerprint = hashText(JSON.stringify({ pages: out, chunks, license }));
  return { index: { format: RULES_FORMAT, at: opts.now, pages: out, license }, chunks, hints, fingerprint };
}

/** Das Verzeichnis mit den Prüfsummen und Größen der gepackten Stücke (in derselben Reihenfolge). */
export function withChunkHashes(index: Omit<RulesIndex, 'chunks'>, chunks: readonly { hash: string; bytes: number }[]): RulesIndex {
  return { ...index, chunks: chunks.map((c) => ({ hash: c.hash, bytes: c.bytes })) };
}

/** Knoten, die zu den Spielern dürfen (alles andere – Geheimnis, Blöcke, Skalen, Fragen, Bilder, Unbekanntes – fällt weg). */
const PLAYER_NODES: ReadonlySet<string> = new Set([
  'doc', 'paragraph', 'heading', 'text', 'hardBreak', 'horizontalRule', 'blockquote', 'codeBlock',
  'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem',
  'table', 'tableRow', 'tableHeader', 'tableCell',
  'details', 'detailsSummary', 'detailsContent', 'callout', 'wwColumns', 'wwColumn',
]);
/** Hüllen, deren Inhalt bleibt (Wertekasten: der Werte-Block darin fällt weg, die Abschnitte bleiben). */
const UNWRAP_NODES: ReadonlySet<string> = new Set(['wwStatblock']);
/** Hüllen, die ohne Inhalt keinen Sinn haben. */
const DROP_EMPTY: ReadonlySet<string> = new Set(['table', 'tableRow', 'bulletList', 'orderedList', 'taskList', 'wwColumns']);
/** Knoten, die Inhalt brauchen (sonst ein leerer Absatz). */
const NEED_BLOCK: ReadonlySet<string> = new Set(['doc', 'listItem', 'taskItem', 'tableCell', 'tableHeader', 'blockquote', 'details', 'detailsContent', 'callout', 'wwColumn']);
const PLAYER_MARKS: ReadonlySet<string> = new Set(['bold', 'italic']);

/**
 * Text für Spieler: ohne `secret` (auch verschachtelt), ohne `wwBlock` und Skalen, ohne Kommentare/Markierungen außer
 * fett und kursiv; Seitenverweise (`pageLink`) bleiben mit `{id, label}` – zeigen sie auf eine Seite außerhalb des
 * Pakets, werden sie zu schlichtem Text. `known` = Kennungen der Seiten im Paket. Es bleibt nur, was ausdrücklich
 * erlaubt ist (unbekannte Knoten fallen weg) – so geht nie aus Versehen etwas Neues hinaus.
 */
export function playerDoc(doc: DocNode, known: ReadonlySet<string>): DocNode {
  const cleaned = cleanNode(doc, known);
  const root = cleaned[0];
  if (root && root.type === 'doc') return root;
  return { type: 'doc', content: cleaned.length ? cleaned : [{ type: 'paragraph' }] };
}

function cleanNode(n: DocNode, known: ReadonlySet<string>): DocNode[] {
  if (n.type === 'pageLink') {
    const id = n.attrs?.['id'];
    const label = typeof n.attrs?.['label'] === 'string' ? n.attrs['label'] : '';
    if (typeof id === 'string' && known.has(id)) return [{ type: 'pageLink', attrs: { id, label } }];
    return label !== '' ? [{ type: 'text', text: label }] : [];
  }
  if (n.type === 'text') {
    if (!n.text) return [];
    const marks = (n.marks ?? []).filter((m) => PLAYER_MARKS.has(m.type)).map((m) => ({ type: m.type }));
    return [marks.length ? { type: 'text', text: n.text, marks } : { type: 'text', text: n.text }];
  }
  const kids = mergeTexts((n.content ?? []).flatMap((c) => cleanNode(c, known)));
  if (UNWRAP_NODES.has(n.type)) return kids;
  if (!PLAYER_NODES.has(n.type)) return [];
  if (DROP_EMPTY.has(n.type) && kids.length === 0) return [];
  const out: DocNode = { type: n.type };
  if (n.attrs && Object.keys(n.attrs).length) out.attrs = { ...n.attrs };
  if (kids.length) out.content = kids;
  else if (NEED_BLOCK.has(n.type)) out.content = [{ type: 'paragraph' }];
  return [out];
}

/** Gleich ausgezeichnete Nachbarn werden eins (aus einem Verweis wird Text neben Text). */
function mergeTexts(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) {
      out[out.length - 1] = { ...last, text: `${last.text ?? ''}${n.text ?? ''}` };
    } else out.push(n);
  }
  return out;
}

const LICENSE_ORIGIN = 'srd-5.2.1:page:license';
const LICENSE_PAGE = 'srd521-page-license';
const isLicense = (p: Page): boolean => p.origin?.id === LICENSE_ORIGIN || p.id === LICENSE_PAGE;

/**
 * Darf diese Seite zu den Spielern (Bereich, Papierkorb, Vorlage, playerHidden bei ihr oder einem Vorfahren)? Die
 * Seite „Lizenz und Herkunft“ geht immer mit, solange sie nicht im Papierkorb liegt.
 */
export function isPlayerVisible(page: Page, get: (id: string) => Page | undefined): boolean {
  if (page.isTemplate || page.story || page.area === null || !RULES_AREAS.includes(page.area)) return false;
  const license = isLicense(page);
  const seen = new Set<string>();
  let p: Page | undefined = page;
  while (p && !seen.has(p.id)) {
    seen.add(p.id);
    if (p.deletedAt !== null || p.isTemplate) return false;
    if (p.playerHidden && !license) return false;
    p = p.parentId === null ? undefined : get(p.parentId);
  }
  return true;
}

// ---------------------------------------------------------------- Lesen der Seiten (intern)

/** Ein Knoten ohne Geheimnisse (`secret`, auch verschachtelt); null = selbst ein Geheimnis. */
function withoutSecrets(n: DocNode): DocNode | null {
  if (n.type === 'secret') return null;
  if (!n.content) return n;
  const kids = n.content.map(withoutSecrets).filter((c): c is DocNode => c !== null);
  return kids.length === n.content.length && kids.every((k, i) => k === n.content![i]) ? n : { ...n, content: kids };
}

const openCache = new WeakMap<Page, Page>();

/**
 * Die Seite, wie das Paket sie liest: Text und Reiter ohne Geheimnisse. Bausteine, Überschriften, Verweise und Werte in
 * einem Geheimnis gehen so nie hinaus (gemerkt je Seite – gleiche Seite, gleicher Stand, gleiches Ergebnis).
 */
function openPage(p: Page): Page {
  const hit = openCache.get(p);
  if (hit) return hit;
  const content = withoutSecrets(p.content) ?? { type: 'doc', content: [] };
  const tabs = p.tabs.map((t) => {
    const c = withoutSecrets(t.content) ?? { type: 'doc', content: [] };
    return c === t.content ? t : { ...t, content: c };
  });
  const out = content === p.content && tabs.every((t, i) => t === p.tabs[i]) ? p : { ...p, content, tabs };
  openCache.set(p, out);
  return out;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const titleOf = (p: Pick<Page, 'title'>): string => p.title.trim() || 'Ohne Titel';

function plain(n: DocNode): string {
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'pageLink') return typeof n.attrs?.['label'] === 'string' ? n.attrs['label'] : '';
  return (n.content ?? []).map(plain).join('');
}

/** „**Name:** …“ – Absatz eines benannten Textes (Merkmal einer Spezies): der fette Name ohne „:“, sonst null. */
function boldLabel(n: DocNode): string | null {
  const first = n.type === 'paragraph' ? n.content?.[0] : undefined;
  if (first?.type !== 'text' || !(first.marks ?? []).some((m) => m.type === 'bold')) return null;
  const t = (first.text ?? '').trim();
  return t.endsWith(':') && t.length > 1 ? t.slice(0, -1).trim() : null;
}

/**
 * Regelbausteine im Text in Reihenfolge (ohne die in Geheimnissen – so, wie sie zu den Spielern gehen), mit der letzten Überschrift davor – oder dem Namen eines benannten Absatzes
 * („**Dunkelsicht:** …“), wenn der näher davor steht (so tragen eingebettete Merkmale einer Spezies ihren Namen).
 */
export function pageRules(p: Page): RulesPage['rules'] {
  const out: RulesPage['rules'] = [];
  let heading = '';
  const visit = (n: DocNode) => {
    if (n.type === 'heading') heading = plain(n).trim();
    const label = boldLabel(n);
    if (label) heading = label;
    if (n.type === 'wwBlock') {
      const data = reviveRuleBlockData(n.attrs?.['data']);
      if (data) {
        const { rest, gone, ...rule } = data.rule;
        void rest;
        void gone;
        const entry: RulesPage['rules'][number] = { id: data.id, rule };
        if (heading !== '') entry.title = heading;
        out.push(entry);
      }
    }
    n.content?.forEach(visit);
  };
  pageDocs(openPage(p)).forEach(visit);
  return out;
}

function firstStats(p: Page): Stats | null {
  const b = blockSources(openPage(p)).find((x) => x.kind === 'stats');
  return b && b.kind === 'stats' ? b.stats : null;
}

function statField(stats: Stats, key: string, names: readonly string[]): StatField | undefined {
  const id = srdFieldId(key);
  const wanted = new Set(names.map((n) => normalize(n)));
  return stats.fields.find((f) => f.id === id) ?? stats.fields.find((f) => wanted.has(normalize(f.name.trim())));
}

function statValue(stats: Stats, key: string, names: readonly string[]): StatValue | undefined {
  const f = statField(stats, key, names);
  return f ? stats.values[f.id] ?? f.dflt : undefined;
}

const textValue = (v: StatValue | undefined): string => (v === undefined ? '' : typeof v === 'object' ? `${v.cur} / ${v.max}` : String(v).trim());

function numberOf(v: StatValue | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const m = v.match(/-?\d+/);
    return m ? Number(m[0]) : null;
  }
  return null;
}

/** Kopf-Baustein (der erste) aus den Bausteinen einer Seite und seine Stelle. */
function headAt(rules: RulesPage['rules']): number {
  return rules.findIndex((r) => isHeadVariant(r.rule.variant));
}

/**
 * Was ein eingefügter Hintergrund (oder eine Klasse; Regelbaustein `<Seite>-rule`, nie ein von Hand eingefügter) nur
 * als Text hat, kommt ins Paket – nie in die Seite:
 * - Talent: Baustein ohne Talent, aber Zeile „Talent: Name“ / „Feat: Name“ → Verweis darin oder eindeutige Seite mit
 *   Talent-Baustein (Titel oder Zweitname). Ein gesetztes Talent bleibt immer; fehlt nur die Klasse der Zauberliste
 *   und nennt die Zeile „(Druide)“ eine eindeutige Klasse, kommt sie dazu.
 * - Startausrüstung: Baustein ohne Möglichkeiten, Wert „Ausrüstung“ lesbar („(A) … (B) …“) → Möglichkeiten mit den
 *   Gegenstandsseiten (Titel oder Zweitname). Gepflegte Möglichkeiten bleiben.
 * Was sich nicht auflösen lässt, steht als ruhiger Hinweis bei der Freigabe.
 */
function completeTextRules(ordered: readonly Page[], rulesOf: Map<string, RulesPage['rules']>, classByName: ReadonlyMap<string, string>, hints: string[]): void {
  const featNames = new Map<string, string[]>();
  const isFeat = new Set<string>();
  const itemNames = new Map<string, { id: string; title: string }[]>();
  for (const p of ordered) {
    const rules = rulesOf.get(p.id) ?? [];
    const h = headAt(rules);
    if (h >= 0 && rules[h]!.rule.variant === 'feat') {
      isFeat.add(p.id);
      for (const n of new Set([p.title, ...p.aliases].map(equipKey).filter(Boolean))) featNames.set(n, [...(featNames.get(n) ?? []), p.id]);
    }
    if (p.area === 'items' && firstStats(p)) {
      for (const n of new Set([p.title, ...p.aliases].map(equipKey).filter(Boolean))) itemNames.set(n, [...(itemNames.get(n) ?? []), { id: p.id, title: p.title }]);
    }
  }
  const findItem = (name: string) => {
    const hits = itemNames.get(equipKey(name)) ?? [];
    return hits.length === 1 ? hits[0]! : null;
  };
  for (const p of ordered) {
    const rules = rulesOf.get(p.id) ?? [];
    const at = headAt(rules);
    const head = at >= 0 ? rules[at]! : undefined;
    if (!head || (head.rule.variant !== 'background' && head.rule.variant !== 'class')) continue;
    // Nur Bausteine des Einfüge-Imports (`<Seite>-rule`): ein von Hand gebauter, absichtlich leerer bleibt leer.
    if (head.id !== `${p.id}-rule`) continue;
    const rule = head.rule;
    let next: RuleBlock | null = null;
    if (rule.variant === 'background') {
      const docs = pageDocs(openPage(p));
      const line = labelText(docs, ['Talent', 'Feat']);
      if (line) {
        const name = line.text.replace(/\s*\([^)]*\)\s*$/, '').trim();
        const inner = /\(([^)]*)\)\s*$/.exec(line.text)?.[1]?.trim() ?? '';
        const param = inner ? classByName.get(normalize(inner)) : undefined;
        if (rule.feat === null) {
          const linked = line.links.filter((id) => isFeat.has(id));
          const byName = featNames.get(equipKey(name)) ?? [];
          const page = linked.length === 1 ? linked[0]! : linked.length === 0 && byName.length === 1 ? byName[0]! : null;
          if (page) next = { ...rule, feat: param ? { page, param } : { page } };
          else if (name) hints.push(byName.length > 1
            ? `Hintergrund „${titleOf(p)}“: Talent „${name}“ gibt es mehrfach im Regelwerk – im Baustein wählen.`
            : `Hintergrund „${titleOf(p)}“: Talent „${name}“ nicht im Regelwerk gefunden – Seite anlegen oder im Baustein wählen.`);
        } else if (rule.feat.param === undefined && param) next = { ...rule, feat: { page: rule.feat.page, param } };
      }
    }
    if (rule.equipment.length === 0) {
      const stats = firstStats(p);
      const text = stats ? textValue(statValue(stats, 'starting-equipment', ['Ausrüstung', 'Startausrüstung', 'Anfangsausrüstung', 'Starting Equipment', 'Equipment'])) : '';
      if (text) {
        const r = equipOptionsFromText(text, findItem);
        if (r.options.length) {
          next = { ...(next ?? rule), equipment: r.options } as RuleBlock;
          if (r.unsure.length) hints.push(`${RULE_VARIANT_NAMES[rule.variant]} „${titleOf(p)}“: Startausrüstung ohne Gegenstandsseite (nur Name): ${r.unsure.join(', ')}.`);
        }
      }
    }
    if (next) rulesOf.set(p.id, rules.map((r, i) => (i === at ? { ...r, rule: next! } : r)));
  }
}

export interface TextCompletion {
  feat?: { page: string; param?: string };
  equipment?: EquipOption[];
}

/**
 * Was das Paket für einen Kopf-Baustein (Hintergrund, Klasse) aus dem Seitentext ergänzt hat, der Baustein selbst aber
 * nicht hat – für „Aus dem Text: … – Übernehmen“ im Formular. Nichts = null. Rein; schreibt nichts.
 */
export function textCompletion(rule: RuleBlock, blockId: string, page: RulesPage | undefined): TextCompletion | null {
  const packed = page?.rules.find((r) => r.id === blockId)?.rule;
  if (!packed || packed.variant !== rule.variant || (rule.variant !== 'background' && rule.variant !== 'class')) return null;
  const out: TextCompletion = {};
  if (rule.variant === 'background' && packed.variant === 'background' && packed.feat && (rule.feat === null || (rule.feat.page === packed.feat.page && rule.feat.param === undefined && packed.feat.param !== undefined))) out.feat = packed.feat;
  if ((packed.variant === 'background' || packed.variant === 'class') && rule.equipment.length === 0 && packed.equipment.length) out.equipment = packed.equipment;
  return out.feat || out.equipment ? out : null;
}

/** Text und Verweise des Absatzes „<label>: …“ (erstes passendes Etikett; Verweise zählen mit ihrem Namen). */
function labelText(docs: readonly DocNode[], labels: readonly string[]): { text: string; links: string[] } | null {
  const want = new Set(labels.map((l) => normalize(l)));
  let found: { text: string; links: string[] } | null = null;
  const visit = (n: DocNode) => {
    if (found) return;
    if (n.type === 'paragraph') {
      const text = plain(n);
      const i = text.indexOf(':');
      if (i > 0 && want.has(normalize(text.slice(0, i).trim()))) found = { text: text.slice(i + 1).trim(), links: linkIds([n]) };
      return;
    }
    n.content?.forEach(visit);
  };
  docs.forEach(visit);
  return found;
}

/** Kennungen aller Seitenverweise in den Texten (in Reihenfolge, ohne Doppel). */
function linkIds(docs: readonly DocNode[]): string[] {
  const out: string[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'pageLink' && typeof n.attrs?.['id'] === 'string' && !out.includes(n.attrs['id'])) out.push(n.attrs['id']);
    n.content?.forEach(visit);
  };
  docs.forEach(visit);
  return out;
}

/** Verweise eines Absatzes, der mit „<label>:“ beginnt (Verweiszeile wie „Klassen: Barde, Druide“). */
function labelLinks(docs: readonly DocNode[], label: string): string[] {
  const want = normalize(label);
  const out: string[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'paragraph') {
      const first = n.content?.[0];
      const head = first?.type === 'text' ? normalize((first.text ?? '').trim().replace(/:$/, '').trim()) : '';
      if (head === want) for (const id of linkIds([n])) if (!out.includes(id)) out.push(id);
      return;
    }
    n.content?.forEach(visit);
  };
  docs.forEach(visit);
  return out;
}

/**
 * Namen ohne Verweis in einem Absatz „<label>: A, B und C“ (Text außerhalb von Verweisen, getrennt an Komma,
 * Semikolon, „und“, „oder“). Für Zauberseiten, auf denen die Klassen nur als Text stehen.
 */
function labelNames(docs: readonly DocNode[], label: string): string[] {
  const want = normalize(label);
  const out: string[] = [];
  const plain = (n: DocNode): string => (n.type === 'text' ? n.text ?? '' : n.type === 'pageLink' ? ',' : (n.content ?? []).map(plain).join(''));
  const visit = (n: DocNode) => {
    if (n.type === 'paragraph') {
      const text = plain(n);
      const i = text.indexOf(':');
      if (i > 0 && normalize(text.slice(0, i).trim()) === want) {
        for (const part of text.slice(i + 1).split(/,|;|\s+und\s+|\s+oder\s+/)) {
          const name = part.trim().replace(/[.]+$/, '').trim();
          if (name && !out.includes(name)) out.push(name);
        }
      }
      return;
    }
    n.content?.forEach(visit);
  };
  docs.forEach(visit);
  return out;
}

function itemInfo(stats: Stats, docs: readonly DocNode[]): ItemInfo {
  const info = itemKindInfo(stats, docs);
  const weight = weightKg(textValue(statValue(stats, 'weight', ['Gewicht'])));
  if (weight !== null) info.weight = weight;
  const cost = textValue(statValue(stats, 'price', ['Preis', 'Kosten']));
  if (cost !== '') info.cost = cost;
  if (/^ja\b/i.test(textValue(statValue(stats, 'attunement', ['Einstimmung'])))) info.attunement = true;
  if (info.kind === 'magic') {
    const category = textValue(statValue(stats, 'item-category', ['Kategorie'])).trim();
    if (category !== '') info.category = category;
    const fixed = fixedWeightKg(docs.map(plain).join(' '));
    if (fixed !== null) {
      info.weight = weight ?? fixed;
      info.fixedWeight = true;
    }
  }
  return info;
}

/** „wiegt unabhängig von seinem Inhalt 2,5 Kilogramm“, „ohne jemals mehr als ein Kilogramm zu wiegen“, „weighs 5 pounds, regardless of its contents“ → kg; sonst null. */
export function fixedWeightKg(text: string): number | null {
  const de = /wiegt unabhängig von seinem Inhalt (?:immer |stets )?(\d+(?:,\d+)?|ein(?:en)?) ?(?:Kilogramm|kg)\b/i.exec(text) ?? /ohne jemals mehr als (\d+(?:,\d+)?|ein) ?(?:Kilogramm|kg) zu wiegen/i.exec(text);
  if (de) return /^ein/i.test(de[1]!) ? 1 : Number(de[1]!.replace(',', '.'));
  const en = /weighs (\d+(?:\.\d+)?) (?:pounds?|lb\.?),? (?:regardless of|no matter) (?:its|the|what)/i.exec(text) ?? /never weighs more than (\d+(?:\.\d+)?) (?:pounds?|lb)/i.exec(text);
  return en ? Number(en[1]) / 2 : null;
}

/** „0,5 kg“ → 0.5, „125 g“ → 0.125, „2 kg“ → 2; „Variiert“, leer → null. */
export function weightKg(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|g)\b/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]!.replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return m[2]!.toLowerCase() === 'g' ? n / 1000 : n;
}

function itemKindInfo(stats: Stats, docs: readonly DocNode[]): ItemInfo {
  const category = textValue(statValue(stats, 'item-category', ['Kategorie']));
  const ac = statField(stats, 'armor-ac', ['RK']);
  const mastery = statField(stats, 'mastery', ['Meisterschaft']);
  const damage = statField(stats, 'damage', ['Schaden']);
  if (mastery || damage) {
    const masteryText = textValue(statValue(stats, 'mastery', ['Meisterschaft']));
    const weapon: NonNullable<ItemInfo['weapon']> = {
      category: /kriegs/i.test(category) ? 'martial' : 'simple',
      ranged: /fernkampf/i.test(category),
      mastery: masteryText,
      damage: textValue(statValue(stats, 'damage', ['Schaden'])),
      properties: textValue(statValue(stats, 'properties', ['Eigenschaften'])),
    };
    if (masteryText !== '') {
      const want = normalize(masteryText);
      let page: string | undefined;
      const visit = (n: DocNode) => {
        if (page) return;
        if (n.type === 'pageLink' && typeof n.attrs?.['id'] === 'string' && normalize(String(n.attrs['label'] ?? '').trim()) === want) page = n.attrs['id'];
        n.content?.forEach(visit);
      };
      docs.forEach(visit);
      if (page) weapon.masteryPage = page;
    }
    return { kind: 'weapon', weapon };
  }
  if (ac) {
    const acText = textValue(statValue(stats, 'armor-ac', ['RK']));
    const type: ArmorKey = /schild/i.test(category) ? 'shield' : /mittel/i.test(category) ? 'medium' : /schwer/i.test(category) ? 'heavy' : 'light';
    const n = numberOf(acText) ?? 0;
    const armor: NonNullable<ItemInfo['armor']> =
      type === 'shield'
        ? { type, base: 0, dexMax: 0, bonus: Math.abs(n) || 2 }
        : { type, base: n, dexMax: /ges|dex/i.test(acText) ? (acText.match(/max\.?\s*(\d+)/i) ? Number(acText.match(/max\.?\s*(\d+)/i)![1]) : null) : 0 };
    const strength = numberOf(statValue(stats, 'strength', ['Stärke']));
    if (strength !== null && strength > 0) armor.strength = strength;
    const stealth = textValue(statValue(stats, 'stealth', ['Nachteil auf Heimlichkeit']));
    if (/nachteil|^ja$|^x$/i.test(stealth)) armor.stealthDisadvantage = true;
    return { kind: 'armor', armor };
  }
  // Nur mit eingetragener Seltenheit – die Feldliste „Gegenstand“ kann das Feld auch für gewöhnliche Ausrüstung haben.
  if (textValue(statValue(stats, 'rarity', ['Seltenheit'])).trim() !== '') return { kind: 'magic' };
  return { kind: /werkzeug|ausrüstung \(werkzeug\)/i.test(category) ? 'tool' : 'gear' };
}

/** Werte des Zauber-Werte-Blocks (nur, was dasteht). */
function spellFacts(stats: Stats): Omit<SpellInfo, 'level' | 'classes'> {
  const out: Omit<SpellInfo, 'level' | 'classes'> = {};
  const text = (key: string, names: string[]) => textValue(statValue(stats, key, names));
  const school = text('school', ['Schule']);
  if (school) out.school = school;
  const time = text('casting-time', ['Zeitaufwand', 'Zeit']);
  if (time) out.castingTime = time;
  const range = text('range', ['Reichweite']);
  if (range) out.range = range;
  const comp = text('components', ['Komponenten']);
  if (comp) out.components = comp;
  const dur = text('duration', ['Wirkungsdauer', 'Dauer']);
  if (dur) out.duration = dur;
  const yes = (v: string): boolean | null => (/^(ja|x|true)$/i.test(v) ? true : /^(nein|false|-|–)$/i.test(v) ? false : null);
  const conc = yes(text('concentration', ['Konzentration']));
  if (conc !== null) out.concentration = conc;
  else if (/^konzentration/i.test(dur)) out.concentration = true;
  const rit = yes(text('ritual', ['Ritual']));
  if (rit !== null) out.ritual = rit;
  else if (/ritual/i.test(time)) out.ritual = true;
  return out;
}

const SAVE_WORDS: readonly [RegExp, AbilityKey][] = [
  [/stärke-?(?:ret|rw)/i, 'str'],
  [/geschicklichkeits?-?(?:ret|rw)/i, 'dex'],
  [/konstitutions?-?(?:ret|rw)/i, 'con'],
  [/intelligenz-?(?:ret|rw)/i, 'int'],
  [/weisheits?-?(?:ret|rw)/i, 'wis'],
  [/charisma-?(?:ret|rw)/i, 'cha'],
  [/\bstrength saving throw/i, 'str'],
  [/\bdexterity saving throw/i, 'dex'],
  [/\bconstitution saving throw/i, 'con'],
  [/\bintelligence saving throw/i, 'int'],
  [/\bwisdom saving throw/i, 'wis'],
  [/\bcharisma saving throw/i, 'cha'],
];

/** Vor bzw. nach einem Rettungswurf: ein Vorteil oder Bonus darauf, kein Rettungswurf gegen den Zauber. */
const SAVE_BOOST_BEFORE = /(?:\bvorteil|\bnachteil|\bbonus|\+\s*\d+|\badvantage|\bdisadvantage)\b[^.;]{0,30}$/i;
const SAVE_BOOST_AFTER = /^\S*\s+(?:im (?:vor|nach)teil|with (?:dis)?advantage)\b/i;

/** Schadensarten nach Wortstamm („Feuerschaden“, „gleißenden Schaden“). */
const DAMAGE_STEMS: readonly [string, DamageType][] = DAMAGE_TYPES.map((d) => [normalize(d.label), d.key]);

function damageTypeOf(word: string): DamageType | undefined {
  const w = normalize(word);
  return DAMAGE_STEMS.find(([stem, key]) => w.startsWith(stem) || w === key)?.[1];
}

/**
 * Angriff, Rettungswurf und Wirkung eines Zaubers aus seinem Text – nur aus dem Teil vor „Verwenden von Zauberplätzen
 * höheren Grades“ bzw. „Zaubertrick-Aufwertung“; was sich nicht eindeutig lesen lässt, bleibt leer (Hinweis-Modus:
 * dann zeigt der Bogen keine Zahl, der Text gilt). `id` = Kennung der Seite bzw. ihrer Herkunft: SRD-Zauber, die sich
 * nicht aus dem Satzbau lesen lassen, stehen in domain/spellFixes.
 */
export function spellMechanics(docs: readonly DocNode[], id = ''): Pick<SpellInfo, 'attack' | 'save' | 'effect' | 'upcastNote' | 'concentrationTo'> {
  const paras: string[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'paragraph' || n.type === 'heading') {
      paras.push(plain(n).trim());
      return;
    }
    n.content?.forEach(visit);
  };
  docs.slice(0, 1).forEach(visit);
  const upgradeAt = paras.findIndex((t) => SPELL_UPGRADE_HEAD.test(t));
  // Englische Würfel („4d6“) lesen sich wie deutsche („4W6“).
  const main = germanDice((upgradeAt >= 0 ? paras.slice(0, upgradeAt) : paras).join(' '));
  const upgrade = upgradeAt >= 0 ? paras.slice(upgradeAt).join(' ') : '';
  const out: ReturnType<typeof spellMechanics> = {};
  if (/nahkampf-zauberangriff|melee spell attack/i.test(main)) out.attack = 'melee';
  else if (/fernkampf-zauberangriff|ranged spell attack/i.test(main)) out.attack = 'ranged';
  let firstSave = Infinity;
  for (const [re, k] of SAVE_WORDS) {
    // Vorteil, Bonus oder +N auf einen Rettungswurf (Hast: „bei Geschicklichkeitsrettungswürfen im Vorteil“) ist eine
    // Wirkung auf das Ziel, kein Rettungswurf gegen den Zauber.
    for (const m of main.matchAll(new RegExp(re.source, 'gi'))) {
      if (m.index >= firstSave) break;
      if (SAVE_BOOST_BEFORE.test(main.slice(Math.max(0, m.index - 40), m.index)) || SAVE_BOOST_AFTER.test(main.slice(m.index, m.index + m[0].length + 40))) continue;
      firstSave = m.index;
      out.save = k;
      break;
    }
  }
  const dmgDe = /(\d+W\d+(?:\s*\+\s*\d+)?)\s+([A-Za-zÄÖÜäöüß]+?)(?:schaden|en schaden|e[nr]? schaden)\b/i.exec(main) ?? /(\d+W\d+(?:\s*\+\s*\d+)?)\s+([A-Za-zÄÖÜäöüß]+)\s+schaden/i.exec(main);
  const dmgEn = DAMAGE_EN.exec(main);
  // Nur wenn sonst nichts passt: „Feuerschaden (psychischer Schaden) in Höhe von 3W6 plus …“ bzw. „3W8 Schaden der gewählten Art“ (ohne Art).
  const amount = dmgDe || dmgEn ? null : /([A-Za-zÄÖÜäöüß]+?)\s?schaden\s+in\s+höhe\s+von\s+(\d+W\d+(?:\s*\+\s*\d+)?)(\s+plus\s+deinem\s+zauberwirken-attributsmodifikator)?/i.exec(main) ?? AMOUNT_EN.exec(main);
  const bare = dmgDe || dmgEn || amount ? null : /(\d+W\d+(?:\s*\+\s*\d+)?)\s+schaden\b/i.exec(main);
  const dmg = dmgDe && (!dmgEn || dmgDe.index <= dmgEn.index) ? dmgDe : dmgEn ?? amount ?? bare;
  const heal =
    /(\d+W\d+(?:\s*\+\s*\d+)?)(\s+plus\s+deinem\s+zauberwirken-attributsmodifikator)?[^.]{0,60}?trefferpunkt|trefferpunkt[^.]{0,80}?(\d+W\d+(?:\s*\+\s*\d+)?)(\s+plus\s+deinem\s+zauberwirken-attributsmodifikator)?/i.exec(main) ??
    /regains?[^.]{0,60}?hit points?[^.]{0,40}?(\d+W\d+(?:\s*\+\s*\d+)?)(\s*(?:plus|\+)\s*your\s+spellcasting\s+ability\s+modifier)?/i.exec(main);
  const temp = dmg ? null : /(\d+W\d+(?:\s*\+\s*\d+)?)\s+(?:temporäre\s+trefferpunkte|temporary\s+hit\s+points)/i.exec(main);
  const healFirst = heal && !/trefferpunktemaximum|hit point maximum/i.test(heal[0]) && (!dmg || heal.index < dmg.index) && /zurück|erhält|wiederher|regain/i.test(main.slice(heal.index, heal.index + 200));
  // Feste Heilung („das 70 Trefferpunkte zurückerhält“), nur ohne jede Würfelangabe.
  const flat = dmg || heal || temp ? null : /\b(\d{2,3})\s+trefferpunkte\s+zurück/i.exec(main) ?? /\bregains?\s+(\d{2,3})\s+hit\s+points/i.exec(main);
  if (temp) out.effect = { kind: 'temp', dice: temp[1]!.replace(/\s+/g, '') };
  else if (flat) out.effect = { kind: 'heal', dice: flat[1]! };
  else if (healFirst && heal) {
    const dice = (heal[1] ?? heal[3] ?? '').replace(/\s+/g, '');
    if (dice) out.effect = { kind: 'heal', dice, ...(heal[2] || heal[4] ? { addMod: true } : {}) };
  } else if (dmg) {
    const dice = (dmg === amount ? dmg[2]! : dmg[1]!).replace(/\s+/g, '');
    const type =
      dmg === dmgEn ? DAMAGE_TYPES.find((d) => d.key === dmg[2]!.toLowerCase())?.key : dmg === amount ? damageTypeOf(dmg[1]!) : dmg === bare ? undefined : damageTypeOf(dmg[2]!);
    out.effect = { kind: 'damage', dice, ...(type ? { damage: type } : {}), ...(dmg === amount && dmg[3] ? { addMod: true } : {}) };
    const step = cantripStepOf(upgrade, dice);
    if (step !== null) out.effect.cantripStep = step;
    const second = dmg === dmgDe || dmg === dmgEn ? secondPart(main.slice(dmg.index + dmg[0].length), upgrade) : null;
    if (second) out.effect.also = [second];
    const shots = spellShotsOf(main, upgrade);
    if (shots) out.effect.shots = shots;
  }
  // Höherer Grad: Würfel je Grad nur bei derselben Würfelart, sonst gilt der Text (Hinweis am Bogen).
  if (out.effect && out.effect.cantripStep === undefined) {
    const type = out.effect.damage;
    const slot = slotStepOf(upgrade, out.effect.dice, (seg) => namesDamage(seg, type) ?? true);
    if (slot) {
      out.effect.slotStep = slot.step;
      out.effect.slotFrom = slot.from;
    }
    const bonus = out.effect.kind === 'damage' ? null : slotBonusOf(upgrade);
    if (bonus !== null) out.effect.slotBonus = bonus;
  }
  const fix = id === '' ? null : fixedSpell(id, paras.join(' '));
  if (fix) {
    if (fix.attack) out.attack = fix.attack;
    if (fix.save === null) delete out.save;
    else if (fix.save) out.save = fix.save;
    if (fix.effect === null) delete out.effect;
    else if (fix.effect) out.effect = structuredClone(fix.effect);
    if (fix.concentrationTo !== undefined) out.concentrationTo = fix.concentrationTo;
  }
  if (upgrade !== '' && !spellScales(out.effect)) out.upcastNote = true;
  return out;
}

/** Wächst die Wirkung lesbar mit Grad bzw. Stufe? */
function spellScales(e: SpellEffect | undefined): boolean {
  return e !== undefined && (e.cantripStep !== undefined || e.slotStep !== undefined || e.slotBonus !== undefined || e.shots !== undefined || e.tiers !== undefined || (e.also ?? []).some((x) => x.slotStep !== undefined));
}

/** Nennt ein Satz diese Schadensart? null = er nennt gar keine („der Schaden“). */
function namesDamage(sentence: string, type: DamageType | undefined): boolean | null {
  const words = normalize(sentence).split(/[^a-z]+/);
  const named = DAMAGE_TYPES.filter((d) => words.some((w) => w.startsWith(normalize(d.label)) || w === d.key));
  return named.length === 0 ? null : named.some((d) => d.key === type);
}

/**
 * Der zweite Teil gleich hinter dem ersten: „… und 5W6 gleißenden Schaden“ (derselbe Wurf) bzw. „… sowie 2W4
 * Säureschaden am Ende seines nächsten Zugs“ (später, eigener Wurf).
 */
function secondPart(rest: string, upgrade: string): SpellEffectPart | null {
  const m = /^\s*(?:und|sowie|and|plus)\s+(?:(?:weitere|zusätzliche|another|an additional)\s+)?(\d+W\d+(?:\s*\+\s*\d+)?)\s+([A-Za-zÄÖÜäöüß]+?)\s?(?:schaden|damage)\b(\s+(?:am\s+Ende|at\s+the\s+end))?/i.exec(rest);
  if (!m) return null;
  const type = damageTypeOf(m[2]!) ?? DAMAGE_TYPES.find((d) => d.key === m[2]!.toLowerCase())?.key;
  if (!type) return null;
  const later = m[3] !== undefined;
  const out: SpellEffectPart = { dice: m[1]!.replace(/\s+/g, ''), damage: type };
  if (later) out.note = 'am Ende des nächsten Zugs';
  const slot = slotStepOf(upgrade, out.dice, (seg) => (later ? /später|both|beide|jede/i.test(seg) : namesDamage(seg, type) === true));
  if (slot) {
    out.slotStep = slot.step;
    out.slotFrom = slot.from;
  }
  return out;
}

/** „Force damage equal to 1d8 plus your spellcasting ability modifier“. */
const AMOUNT_EN = new RegExp(String.raw`\b(${DAMAGE_TYPES.map((d) => d.key).join('|')})\s+damage\s+equal\s+to\s+(\d+W\d+(?:\s*\+\s*\d+)?)(\s+plus\s+your\s+spellcasting\s+ability\s+modifier)?`, 'i');

/** Englische Schadensangabe („taking 4d6 Fire damage“, nach germanDice: „4W6 Fire damage“). */
const DAMAGE_EN = new RegExp(String.raw`(\d+W\d+(?:\s*\+\s*\d+)?)\s+(${DAMAGE_TYPES.map((d) => d.key).join('|')})\s+damage\b`, 'i');

/** Lesbarer Text einer Seite (Hauptseite + Textreiter) und die Werte als Zeilen; null = nichts zu lesen. */
function pageText(p: Page, known: ReadonlySet<string>, stats: Stats | null): RulesText | null {
  const main = playerDoc(p.content, known);
  const content: DocNode[] = isEmptyDoc(main) ? [] : [...(main.content ?? [])];
  for (const t of p.tabs) {
    if (t.map || t.timeline) continue;
    const doc = playerDoc(t.content, known);
    if (isEmptyDoc(doc)) continue;
    content.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t.name.trim() || 'Reiter' }] }, ...(doc.content ?? []));
  }
  const facts: [string, string][] = [];
  if (stats) {
    for (const f of stats.fields) {
      if (f.type === 'formula') continue;
      const text = textValue(stats.values[f.id] ?? f.dflt);
      if (text !== '' && f.name.trim() !== '') facts.push([f.name.trim(), text]);
    }
  }
  if (!content.length && !facts.length) return null;
  const text: RulesText = { doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] } };
  if (facts.length) text.facts = facts;
  return text;
}

/** Zu großen Text kürzen: hintere Abschnitte weg, bis er passt; ein Hinweis am Ende. */
function shorten(text: RulesText, fits: (t: RulesText) => boolean): RulesText {
  const note: DocNode = { type: 'paragraph', content: [{ type: 'text', text: '… (gekürzt – den ganzen Text hat der Spielleiter)', marks: [{ type: 'italic' }] }] };
  const nodes = [...(text.doc.content ?? [])];
  while (nodes.length) {
    nodes.pop();
    const t: RulesText = { ...text, doc: { type: 'doc', content: [...nodes, note] } };
    if (fits(t)) return t;
  }
  const bare: RulesText = { doc: { type: 'doc', content: [note] } };
  return fits(bare) ? bare : { doc: { type: 'doc', content: [{ type: 'paragraph' }] } };
}

const encoder = new TextEncoder();
const byteLength = (s: string): number => encoder.encode(s).length;

/** Feste Prüfsumme eines Textes (zwei 53-Bit-Läufe, hex) – nur zum Wiedererkennen, nicht zum Schutz. */
function hashText(s: string): string {
  const run = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
  };
  return run(1) + run(2);
}

// ---------------------------------------------------------------- Nachschlagen (Ableitung, Assistent)

/** Schneller Zugriff auf das Verzeichnis – in Weltwerk wie in der App dieselbe Gestalt. */
export interface RulesLookup {
  page(id: string): RulesPage | undefined;
  /** Unterseiten in Baumreihenfolge. */
  children(id: string): RulesPage[];
  /** Alle Seiten mit einem Kopf-Baustein dieser Variante (Klassen, Spezies …), nach Titel. */
  withVariant(variant: RuleBlock['variant']): RulesPage[];
  /** Alle Seiten, die diese Art (Vorlagen-Kennung) tragen – genau diese Kennung, nach Titel. */
  ofKind(kind: string): RulesPage[];
  all(): readonly RulesPage[];
}

export function rulesLookup(pages: readonly RulesPage[]): RulesLookup {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const kids = new Map<string, RulesPage[]>();
  for (const p of pages) {
    if (p.parentId === null) continue;
    const list = kids.get(p.parentId) ?? [];
    list.push(p);
    kids.set(p.parentId, list);
  }
  for (const list of kids.values()) list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'de'));
  const byTitle = (a: RulesPage, b: RulesPage) => a.title.localeCompare(b.title, 'de');
  return {
    page: (id) => byId.get(id),
    children: (id) => kids.get(id) ?? [],
    withVariant: (variant) => pages.filter((p) => p.rules.some((r) => r.rule.variant === variant)).sort(byTitle),
    ofKind: (kind) => pages.filter((p) => p.kindIds.includes(kind)).sort(byTitle),
    all: () => pages,
  };
}
