import { describe, expect, it } from 'vitest';
import type { BlockData } from './blocks';
import { formulaResults } from './formula';
import { newPage } from './pages';
import { emptyRule } from './ruleBlocks';
import { ENTRY_MARKS, STATBLOCK } from './statblock';
import { findFieldSets, boundDef, fieldsOf, layoutOf, lifeOf, reviveLayout, type Stats } from './stats';
import { buildTree } from './tree';
import type { DocNode, Page } from './types';
import type {
  SrdBackground, SrdClass, SrdCreature, SrdEquipment, SrdFeat, SrdFile, SrdSpell, SrdStructure,
} from './srdFormat';
import { srdPageId } from './srdFormat';
import {
  canonical, fnv1a, knownSrdIds, planSrdImport, srdHasWork, srdPageHash, srdResultText, srdStatLayout, srdTextItemsToDoc, untouchedSinceImport, type SrdSnapshot,
} from './srdImport';

// Aufbau (Feldlisten, Vorlagen, Gliederung) ist Teil des Vertrags; die Einträge hier sind erfunden.
const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0] as SrdStructure;

const file = <C extends keyof SrdSnapshot>(category: C, entries: NonNullable<SrdSnapshot[C]>['entries']): SrdFile<C> =>
  ({ format: 2, source: 'srd-5.2.1', lang: 'de', category, entries }) as SrdFile<C>;

const line = (score: number) => ({ score, mod: Math.floor((score - 10) / 2), save: Math.floor((score - 10) / 2) });

const creature: SrdCreature = {
  id: 'srd-5.2.1:creatures:quickfang', category: 'creatures', name: 'Flinkzahn', nameEn: 'Quickfang', parent: 'srd-5.2.1:group:creatures-beast', order: 0,
  body: [],
  header: 'Kleines Tier, gesinnungslos',
  size: 'Klein', sizes: ['small'], type: 'Tier', typeKey: 'beast', alignment: 'Gesinnungslos', ac: 13, initiative: { mod: 3, score: 13 },
  hp: { avg: 9, dice: '2W6+2' }, speed: '12 m',
  abilities: { str: line(8), dex: line(16), con: line(12), int: line(3), wis: line(12), cha: line(6) },
  skills: '', vulnerabilities: '', resistances: '', immunities: '', gear: '', senses: 'Passive Wahrnehmung 11', languages: '',
  cr: '1/4', crValue: 0.25, xp: 50, pb: 2,
  traits: [{ name: 'Rudeltaktik', body: [{ type: 'p', c: ['Erfundener Text mit ', { type: 'ref', id: 'srd-5.2.1:spells:spark', text: 'Funke' }, '.'] }] }],
  actions: [{ name: 'Biss', usage: 'Aufladung 5–6', body: [{ type: 'p', c: ['Platzhalter.'] }, { type: 'p', c: ['Zweiter Absatz.'] }] }],
  bonusActions: [], reactions: [],
  legendary: {
    intro: [{ type: 'p', c: [{ type: 'b', text: 'Anwendungen legendärer Aktionen:' }, ' 3. Platzhalter.'] }],
    items: [{ name: 'Sprung', body: [{ type: 'p', c: ['Platzhalter.'] }] }],
  },
};

const spell: SrdSpell = {
  id: 'srd-5.2.1:spells:spark', category: 'spells', name: 'Funke', nameEn: 'Spark', parent: 'srd-5.2.1:group:spells-0', order: 0,
  body: [{ type: 'p', c: ['Ein ', { type: 'i', text: 'erfundener' }, ' Zauber.'] }],
  level: 0, school: 'evocation', schoolName: 'Hervorrufung', castingTime: 'Aktion', ritual: false, range: '18 m',
  components: { v: true, s: false, m: false }, componentsText: 'V', duration: 'Unmittelbar', concentration: false,
  classes: ['srd-5.2.1:classes:howler'],
};

const howler: SrdClass = {
  id: 'srd-5.2.1:classes:howler', category: 'classes', name: 'Heuler', nameEn: 'Howler', parent: 'srd-5.2.1:group:classes', order: 0,
  body: [{ type: 'p', c: ['Eine erfundene Klasse.'] }],
  hitDie: 'W8', hitDieSize: 8, primaryAbilityText: 'Charisma', primaryAbilities: ['cha'], saves: ['wis', 'cha'], savesText: 'Weisheit und Charisma',
  skills: 'Wähle zwei aus: …', skillChoose: 2, weapons: '', armor: '', tools: '', equipment: '', spellcasting: 'cha', spellcastingText: 'Charisma',
  multiclass: [{ type: 'p', c: ['Platzhalter für die Klassenkombination.'] }],
  table: {
    title: 'Heulermerkmale', first: 1, last: 20,
    columns: [{ key: 'pb', name: 'Übungsbonus', type: 'number', sign: true }, { key: 'features', name: 'Klassenmerkmale', type: 'refs' }, { key: 'howls', name: 'Heuler-Würfel', type: 'text' }],
    rows: [
      { level: 1, cells: { pb: 2, features: ['srd-5.2.1:classes:howler/howl'], howls: '1W6' } },
      { level: 3, cells: { pb: 2, features: ['srd-5.2.1:classes:howler/howler-subclass'], howls: '—' } },
      { level: 6, cells: { pb: 3, features: [{ id: 'srd-5.2.1:classes:howler/howler-subclass', note: 'zweimal' }] } },
    ],
  },
  features: [
    { id: 'srd-5.2.1:classes:howler/howl', name: 'Heulen', nameEn: 'Howl', levels: [1], order: 0, body: [{ type: 'p', c: ['Platzhalter.'] }] },
    { id: 'srd-5.2.1:classes:howler/howler-subclass', name: 'Heuler-Unterklasse', nameEn: 'Howler Subclass', levels: [3, 6], order: 1, body: [] },
  ],
  subclasses: [
    {
      id: 'srd-5.2.1:classes:howler/moon-path', name: 'Mondpfad', nameEn: 'Moon Path', summary: 'Ein erfundener Pfad', body: [],
      table: { title: 'Mondpfad', first: 3, last: 20, columns: [{ key: 'features', name: 'Merkmale', type: 'refs' }], rows: [{ level: 3, cells: { features: ['srd-5.2.1:classes:howler/moon-path/echo'] } }] },
      features: [{ id: 'srd-5.2.1:classes:howler/moon-path/echo', name: 'Echo', nameEn: 'Echo', levels: [3], order: 0, body: [] }],
    },
  ],
  spellList: { id: 'srd-5.2.1:classes:howler/spell-list', name: 'Zauberliste des Heulers', nameEn: 'Howler Spell List', byLevel: [{ level: 0, spells: ['srd-5.2.1:spells:spark'] }] },
};

const club: SrdEquipment = {
  id: 'srd-5.2.1:equipment:bonestick', category: 'equipment', name: 'Knochenstock', nameEn: 'Bonestick', parent: 'srd-5.2.1:group:equipment-weapons', order: 0,
  body: [], kind: 'weapon', categoryText: 'Einfache Nahkampfwaffe', price: '1 SM', priceCp: 10, weight: '1 kg', weightKg: 1,
  weapon: { martial: false, ranged: false, damage: '1W4 Wucht', propertiesText: 'Leicht', properties: [], masteryText: '', mastery: null },
  effect: '',
};

const feat: SrdFeat = {
  id: 'srd-5.2.1:feats:lucky-paw', category: 'feats', name: 'Glückspfote', nameEn: 'Lucky Paw', parent: 'srd-5.2.1:group:feats-origin', order: 0, body: [],
  featCategory: 'origin', categoryText: 'Herkunftstalent', prerequisite: '', repeatable: false,
};

const background: SrdBackground = {
  id: 'srd-5.2.1:backgrounds:wanderer', category: 'backgrounds', name: 'Wanderer', nameEn: 'Wanderer', parent: 'srd-5.2.1:group:backgrounds', order: 0, body: [],
  abilities: ['dex'], abilitiesText: 'Geschicklichkeit', feat: { id: 'srd-5.2.1:feats:lucky-paw', note: 'Probe' }, skills: 'Heimlichkeit', tool: '', equipment: '',
};

const snapshot: SrdSnapshot = {
  creatures: file('creatures', [creature]),
  spells: file('spells', [spell]),
  classes: file('classes', [howler]),
  equipment: file('equipment', [club]),
  feats: file('feats', [feat]),
  backgrounds: file('backgrounds', [background]),
};

const plan = (existing: Page[] = [], imported: string[] = [], opts = {}, snap = snapshot) => planSrdImport(snap, structure, existing, imported, 1000, opts);
const byId = (pages: Page[], id: string) => {
  const p = pages.find((x) => x.id === id);
  if (!p) throw new Error(`fehlt: ${id}`);
  return p;
};
const blocks = (doc: DocNode): BlockData[] => {
  const out: BlockData[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'wwBlock') out.push(n.attrs?.['data'] as BlockData);
    n.content?.forEach(visit);
  };
  visit(doc);
  return out;
};
const links = (doc: DocNode): string[] => {
  const out: string[] = [];
  const visit = (n: DocNode) => {
    if (n.type === 'pageLink') out.push(String(n.attrs?.['id']));
    n.content?.forEach(visit);
  };
  visit(doc);
  return out;
};
const statsOf = (p: Page): Stats => {
  const b = blocks(p.content).find((x) => x.kind === 'stats');
  if (b?.kind !== 'stats') throw new Error('kein Werte-Block');
  return b.stats;
};

const first = plan();
const pages = first.pages;
const QUICKFANG = srdPageId(creature.id);

describe('Übernahme: Seiten aus dem Datenstand', () => {
  it('legt jede Seite mit fester Kennung, Stelle, Zweitnamen und Herkunft an', () => {
    const p = byId(pages, QUICKFANG);
    expect(p).toMatchObject({ title: 'Flinkzahn', aliases: ['Quickfang'], parentId: 'srd521-group-creatures-beast', area: 'bestiary', isTemplate: false });
    expect(p.origin).toEqual({ source: 'srd-5.2.1', id: creature.id, hash: srdPageHash(p) });
    expect(untouchedSinceImport(p)).toBe(true);
    // Gliederung und Wurzeln sind auch normale Seiten.
    expect(byId(pages, 'srd521-group-root-bestiary')).toMatchObject({ parentId: null, area: 'bestiary', title: 'SRD 5.2.1' });
    expect(byId(pages, 'srd521-group-creatures-beast').parentId).toBe('srd521-group-root-bestiary');
    expect(new Set(pages.map((x) => x.id)).size).toBe(pages.length);
    // Gleiche Eingabe, gleiche Seiten.
    expect(plan().pages).toEqual(pages);
  });

  it('Teile einer Klasse sind Unterseiten: Merkmale, Unterklasse (mit eigenen Merkmalen), Zauberliste', () => {
    const cls = srdPageId(howler.id);
    expect(byId(pages, 'srd521-classes-howler--howl')).toMatchObject({ parentId: cls, order: 0, area: 'rules' });
    expect(byId(pages, 'srd521-classes-howler--moon-path')).toMatchObject({ parentId: cls, order: 1000 });
    expect(byId(pages, 'srd521-classes-howler--moon-path--echo').parentId).toBe('srd521-classes-howler--moon-path');
    expect(byId(pages, 'srd521-classes-howler--spell-list')).toMatchObject({ parentId: cls, order: 2000 });
  });

  it('Art: die genaueste Vorlage – eine Waffe ist „Waffe“, nicht auch „Gegenstand“', () => {
    expect(byId(pages, srdPageId(club.id)).kindIds).toEqual(['srd521-template-weapon']);
    expect(byId(pages, QUICKFANG).kindIds).toEqual(['srd521-template-creature']);
    expect(byId(pages, 'srd521-classes-howler--howl').kindIds).toEqual(['srd521-template-feature']);
    expect(byId(pages, 'srd521-classes-howler--moon-path').kindIds).toEqual(['srd521-template-subclass']);
  });

  it('Werte folgen der Feldliste; TP ist ein Vorrat, den die Begegnung liest', () => {
    const sets = findFieldSets(pages);
    expect(sets.map((s) => s.title)).toContain('Wesen (5E)');
    const stats = statsOf(byId(pages, QUICKFANG));
    const def = boundDef(stats, sets);
    expect(def?.title).toBe('Wesen (5E)');
    expect(stats.def).toEqual({ page: 'srd521-page-field-sets', key: 'srd521-fs-creature' });
    const fields = fieldsOf(stats, def);
    expect(lifeOf(stats, fields)).toMatchObject({ cur: 9, max: 9, pool: true });
    expect(stats.values['srd521-f-ac']).toBe(13);
    expect(stats.values['srd521-f-hit-dice']).toBe('2W6+2');
    // Rechnungen bekommen keinen Wert – sie rechnen: Ges 16 → +3.
    const mod = fields.find((f) => f.id === 'srd521-f-dex-mod');
    expect(mod?.type).toBe('formula');
    expect(stats.values['srd521-f-dex-mod']).toBeUndefined();
    expect(formulaResults(stats, fields)['srd521-f-dex-mod']).toMatchObject({ value: 3 });
    // Ja/Nein als Text, Listen mit „, “.
    expect(statsOf(byId(pages, srdPageId(spell.id))).values['srd521-f-concentration']).toBe('Nein');
    expect(statsOf(byId(pages, 'srd521-classes-howler--howler-subclass')).values['srd521-f-feature-levels']).toBe('3, 6');
  });

  it('Feldlisten stehen als Feldsätze auf einer Seite im Regelwerk', () => {
    const p = byId(pages, 'srd521-page-field-sets');
    expect(p.area).toBe('rules');
    const sets = blocks(p.content);
    expect(sets.map((b) => b.id)).toEqual(structure.fieldSets.map((f) => `srd521-fs-${f.id.split(':')[2]}`));
    expect(sets.every((b) => b.kind === 'stats' && b.stats.define === true && Object.keys(b.stats.values).length === 0)).toBe(true);
  });

  it('Verweise zeigen auf geplante Seiten; Stufen tragen Merkmale als Verweise', () => {
    const ids = new Set(pages.map((p) => p.id));
    for (const p of pages) for (const l of links(p.content)) expect(ids.has(l), `${p.id} → ${l}`).toBe(true);
    expect(first.report.unresolved).toBe(0);
    const levels = blocks(byId(pages, srdPageId(howler.id)).content).find((b) => b.kind === 'levels');
    expect(levels?.kind === 'levels' && levels.levels).toMatchObject({
      title: 'Heulermerkmale', first: 1, last: 20,
      columns: [{ id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true }, { id: 'srd521-c-features', type: 'refs' }, { id: 'srd521-c-howls', type: 'text' }],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'srd521-classes-howler--howl', label: 'Heulen' }], 'srd521-c-howls': '1W6' } },
        // „—“ wird nie gespeichert.
        { level: 3, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'srd521-classes-howler--howler-subclass', label: 'Heuler-Unterklasse' }] } },
        // Zusatz wie gedruckt („Tatendrang (einmalig)“) bleibt am Verweis.
        { level: 6, cells: { 'srd521-c-pb': 3, 'srd521-c-features': [{ id: 'srd521-classes-howler--howler-subclass', label: 'Heuler-Unterklasse', note: 'zweimal' }] } },
      ],
    });
    // Verweiszeilen: Klassen eines Zaubers, Talent eines Hintergrunds, Zauber der Liste.
    const firstLine = (id: string) => byId(pages, id).content.content?.find((n) => n.type === 'paragraph' && n.content?.[0]?.marks?.[0]?.type === 'bold');
    expect(firstLine(srdPageId(spell.id))?.content?.map((n) => n.text ?? n.attrs?.['label'])).toEqual(['Klassen: ', 'Heuler']);
    expect(firstLine(srdPageId(background.id))?.content?.map((n) => n.text ?? n.attrs?.['label'])).toEqual(['Talent: ', 'Glückspfote', ' (Probe)']);
    expect(firstLine('srd521-classes-howler--spell-list')?.content?.map((n) => n.text ?? n.attrs?.['label'])).toEqual(['Zaubertricks: ', 'Funke']);
  });

  it('Wesen: Wertekasten mit Werten und Abschnitten (h3, Reihenfolge der Arten), leere fallen weg; Einträge fett-kursiv', () => {
    const c = byId(pages, QUICKFANG).content.content ?? [];
    expect(c[0]?.type).toBe(STATBLOCK);
    const frame = c[0]?.content ?? [];
    expect(frame[0]?.type).toBe('wwBlock');
    expect((frame[0]?.attrs?.['data'] as BlockData).id).toBe(`${QUICKFANG}-stats`);
    const headings = frame.filter((n) => n.type === 'heading');
    expect(headings.map((n) => [n.attrs?.['level'], n.content?.[0]?.text])).toEqual([[3, 'Merkmale'], [3, 'Aktionen'], [3, 'Legendäre Aktionen']]);
    // Keine alten Überschriften außerhalb, danach nur der Absatz zum Weiterschreiben.
    expect(c.slice(1).map((n) => n.type)).toEqual(['paragraph']);
    const bite = frame.find((n) => n.content?.[0]?.text === 'Biss (Aufladung 5–6):');
    expect(bite?.content?.map((n) => n.text)).toEqual(['Biss (Aufladung 5–6):', ' Platzhalter.']);
    expect(bite?.content?.[0]?.marks).toEqual(ENTRY_MARKS);
    expect(frame[frame.indexOf(bite!) + 1]?.content?.[0]).toEqual({ type: 'text', text: 'Zweiter Absatz.' });
    // Die Einleitung der legendären Aktionen bleibt nur fett (Einleitung, kein Eintrag).
    const intro = frame.find((n) => n.content?.[0]?.text === 'Anwendungen legendärer Aktionen:');
    expect(intro?.content?.[0]?.marks).toEqual([{ type: 'bold' }]);
    // Verweise im Text eines Eintrags bleiben Verweise.
    expect(links(byId(pages, QUICKFANG).content)).toEqual([srdPageId(spell.id)]);
  });

  it('Wesen: Werte für Kopfzeile, Initiativewert und EP im Hort; Anordnung kommt aus der Feldliste', () => {
    const stats = statsOf(byId(pages, QUICKFANG));
    expect(stats.values['srd521-f-header']).toBe('Kleines Tier, gesinnungslos');
    // Der Initiativewert ist 10 + Initiative: er wird nicht gespeichert, sondern gerechnet (folgt der Initiative).
    expect(stats.values['srd521-f-initiative-score']).toBeUndefined();
    expect(formulaResults(stats, stats.fields)['srd521-f-initiative-score']).toEqual({ value: 13 });

    expect(stats.values['srd521-f-xp-lair']).toBeUndefined();
    // Gebundene Blöcke tragen keine Kopie der Anordnung – sie lesen sie über die Feldliste.
    expect(stats.layout).toBeUndefined();
    const sets = findFieldSets(pages);
    const def = boundDef(stats, sets);
    expect(layoutOf(stats, def)?.sections.map((k) => k.key)).toEqual(['traits', 'actions', 'bonusActions', 'reactions', 'legendary', 'mythic', 'lair', 'regional']);
  });

  it('srdStatLayout: Schlüssel werden Kennungen, src fällt weg, übersteht reviveLayout unverändert', () => {
    const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:creature')?.layout;
    expect(spec).toBeDefined();
    const l = srdStatLayout(spec!);
    expect(reviveLayout(l)).toEqual(l);
    expect(JSON.stringify(l)).not.toContain('"src"');
    expect(l.parts[0]).toEqual({ kind: 'subtitle', tpl: [{ first: [[{ f: 'srd521-f-header' }], [{ f: 'srd521-f-size' }, ', ', { f: 'srd521-f-type' }, ', ', { f: 'srd521-f-alignment' }]] }] });
    const grid = l.parts.find((p) => p.kind === 'grid');
    expect(grid?.kind === 'grid' && grid.grid.rows[0]).toEqual({ label: 'Stä', fields: ['srd521-f-str', 'srd521-f-str-mod', 'srd521-f-str-save'] });
    expect(srdStatLayout(spec!)).toEqual(l);
    // Die Feldliste auf ihrer Seite trägt die Anordnung.
    const set = blocks(byId(pages, 'srd521-page-field-sets').content).find((b) => b.id === 'srd521-fs-creature');
    expect(set?.kind === 'stats' && set.stats.layout).toEqual(l);
  });

  it('benannter Text ohne Wertekasten bleibt wie bisher: nur fett (Merkmale einer Spezies)', () => {
    const [n] = srdTextItemsToDoc([{ name: 'Dunkelsicht', body: [{ type: 'p', c: ['Platzhalter.'] }] }], () => undefined);
    expect(n?.content?.[0]).toEqual({ type: 'text', text: 'Dunkelsicht:', marks: [{ type: 'bold' }] });
    const [e] = srdTextItemsToDoc([{ name: 'Biss', usage: '1-mal täglich', body: [] }], () => undefined, { entry: true, end: ':' });
    expect(e).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'Biss (1-mal täglich):', marks: ENTRY_MARKS }] });
  });

  it('Vorlage „Wesen“: leerer Wertekasten mit Merkmale und Aktionen', () => {
    const c = byId(pages, 'srd521-template-creature').content.content ?? [];
    expect(c[0]?.type).toBe(STATBLOCK);
    const frame = c[0]?.content ?? [];
    expect(frame.map((n) => n.type)).toEqual(['wwBlock', 'heading', 'paragraph', 'heading', 'paragraph']);
    expect(frame.filter((n) => n.type === 'heading').map((n) => n.content?.[0]?.text)).toEqual(['Merkmale', 'Aktionen']);
    const b = frame[0]?.attrs?.['data'] as BlockData;
    expect(b.kind === 'stats' && b.stats).toMatchObject({ def: { page: 'srd521-page-field-sets', key: 'srd521-fs-creature' }, values: {} });
  });

  it('leere Vorlagen aus denselben Bausteinen, Werte an die Feldliste gebunden, ohne Werte', () => {
    const tpl = byId(pages, 'srd521-template-class');
    expect(tpl).toMatchObject({ isTemplate: true, area: null, parentId: null, title: 'Klasse' });
    const [stats, rule, levels] = blocks(tpl.content);
    expect(rule).toEqual({ kind: 'rule', id: 'srd521-template-class-rule', rule: emptyRule('class') });
    expect(stats?.kind === 'stats' && stats.stats).toMatchObject({ def: { page: 'srd521-page-field-sets', key: 'srd521-fs-class' }, values: {} });
    expect(stats?.kind === 'stats' && stats.stats.define).toBeUndefined();
    expect(levels?.kind === 'levels' && levels.levels.rows).toEqual([]);
    expect(byId(pages, 'srd521-template-weapon').parentId).toBe('srd521-template-item');
    expect(first.report.byArea.templates).toBe(structure.templates.length);
  });

  it('oberste Seiten kommen hinter das, was im Bereich schon steht', () => {
    const own: Page = { ...newPage({ id: 'eigen', parentId: null, order: 7, now: 0, title: 'Eigene Wesen', area: 'bestiary' }) };
    const p = plan([own]);
    expect(byId(p.pages, 'srd521-group-root-bestiary').order).toBe(8);
    expect(byId(p.pages, 'srd521-group-root-rules').order).toBe(0);
  });
});

describe('Übernahme: erneut übernehmen, ohne etwas zu verlieren', () => {
  it('zweimal hintereinander: nichts zu tun', () => {
    const again = plan(pages, first.imported);
    expect(again.pages).toEqual([]);
    expect(again.report.counts.same).toBe(pages.length);
    expect(again.imported).toEqual(first.imported);
  });

  it('ein Hash bleibt beim Laden gleich, auch wenn der Editor leere Angaben ergänzt', () => {
    const p = byId(pages, QUICKFANG);
    const withNulls = { ...p, content: { ...p.content, content: [...(p.content.content ?? []), { type: 'paragraph', attrs: { textAlign: null } }] } };
    // Ein zusätzlicher Absatz ist eine Änderung …
    expect(untouchedSinceImport(withNulls)).toBe(false);
    // … ein `textAlign: null` oder leere Auszeichnungen sind keine.
    const decorated = JSON.parse(JSON.stringify(p.content).replace(/"type":"paragraph"/g, '"type":"paragraph","attrs":{"textAlign":null},"marks":[]')) as DocNode;
    expect(untouchedSinceImport({ ...p, content: decorated })).toBe(true);
    expect(canonical({ b: 1, a: { attrs: {}, x: null } })).toBe('{"a":{},"b":1}');
    expect(fnv1a('')).toBe('811c9dc5');
    expect(fnv1a('a')).toBe('e40c292c');
  });

  it('frischt Unberührtes auf und lässt Verändertes stehen – Stelle, Ausblenden und Symbol bleiben bei ihm', () => {
    const changed: SrdSnapshot = { ...snapshot, creatures: file('creatures', [{ ...creature, ac: 14 }]), spells: file('spells', [{ ...spell, range: '27 m' }]) };
    const moved = pages.map((p) => {
      if (p.id === QUICKFANG) return { ...p, parentId: 'eigen', order: 99, hidden: true, icon: 'cat' };
      // Eigene Änderung im Text des Zaubers.
      if (p.id === srdPageId(spell.id)) return { ...p, content: { ...p.content, content: [...(p.content.content ?? []), { type: 'paragraph', content: [{ type: 'text', text: 'Meine Notiz' }] }] } };
      return p;
    });
    const r = plan(moved, first.imported, {}, changed);
    expect(r.report.counts).toMatchObject({ updated: 1, edited: 1, new: 0 });
    expect(r.report.edited).toEqual([srdPageId(spell.id)]);
    const fresh = byId(r.pages, QUICKFANG);
    expect(fresh).toMatchObject({ parentId: 'eigen', order: 99, hidden: true, icon: 'cat', updatedAt: 1000 });
    expect(statsOf(fresh).values['srd521-f-ac']).toBe(14);
    expect(untouchedSinceImport(fresh)).toBe(true);
    expect(r.pages.some((p) => p.id === srdPageId(spell.id))).toBe(false);
    expect(srdResultText(r.report.counts)).toContain('1 aktualisiert, 1 unverändert gelassen, weil von dir geändert');
  });

  it('eine entfernte Art kommt beim erneuten Übernehmen nicht wieder', () => {
    const p = byId(pages, QUICKFANG);
    expect(p.kindIds.length).toBeGreaterThan(0);
    const without = pages.map((x) => (x.id === QUICKFANG ? { ...x, kindIds: [] } : x));
    const again = plan(without, first.imported);
    expect(again.pages).toEqual([]);
    expect(again.report.counts.same).toBe(pages.length);
    // Auch beim Auffrischen nach einer Änderung im Datenstand bleibt sie weg.
    const changed: SrdSnapshot = { ...snapshot, creatures: file('creatures', [{ ...creature, ac: 14 }]) };
    const r = plan(without, first.imported, {}, changed);
    expect(byId(r.pages, QUICKFANG).kindIds).toEqual([]);
  });

  it('eine eingetragene Zahl im Werte-Block zählt als Änderung', () => {
    const p = byId(pages, QUICKFANG);
    const s = statsOf(p);
    // Der Werte-Block steht im Wertekasten – die Änderung zählt dort genauso.
    const change = (n: DocNode): DocNode =>
      n.type === 'wwBlock' ? { ...n, attrs: { data: { ...(n.attrs?.['data'] as object), stats: { ...s, values: { ...s.values, 'srd521-f-ac': 15 } } } } } : n.content ? { ...n, content: n.content.map(change) } : n;
    const edited = { ...p, content: change(p.content) };
    expect(untouchedSinceImport(edited)).toBe(false);
  });

  it('Papierkorb bleibt Papierkorb; endgültig Gelöschtes kommt nur auf Wunsch wieder', () => {
    const trashed = pages.map((p) => (p.id === QUICKFANG ? { ...p, deletedAt: 5, deletedRoot: true } : p));
    const r1 = plan(trashed, first.imported);
    expect(r1.report.counts.trashed).toBe(1);
    expect(r1.pages).toEqual([]);

    const gone = pages.filter((p) => p.id !== QUICKFANG && p.id !== 'srd521-group-creatures-beast');
    const r2 = plan(gone, first.imported);
    expect(r2.report.counts.missing).toBe(2);
    expect(r2.pages).toEqual([]);
    const r3 = plan(gone, first.imported, { restoreMissing: true });
    expect(r3.report.counts.restored).toBe(2);
    expect(byId(r3.pages, QUICKFANG).parentId).toBe('srd521-group-creatures-beast');
  });

  it('fehlt die übergeordnete Seite, rückt eine neue Seite zur nächsten vorhandenen hinauf', () => {
    const gone = pages.filter((p) => p.id !== 'srd521-group-creatures-beast');
    const more: SrdSnapshot = { ...snapshot, creatures: file('creatures', [creature, { ...creature, id: 'srd-5.2.1:creatures:mudcrawler', name: 'Moorschleicher', nameEn: 'Mudcrawler' }]) };
    const r = plan(gone, first.imported, {}, more);
    expect(byId(r.pages, 'srd521-creatures-mudcrawler').parentId).toBe('srd521-group-root-bestiary');
    expect(r.imported).toContain('srd-5.2.1:creatures:mudcrawler');
  });

  it('eine eigene Seite mit derselben Kennung wird nie überschrieben', () => {
    const own = { ...newPage({ id: QUICKFANG, parentId: null, order: 0, now: 0, title: 'Mein Flinkzahn' }) };
    const r = plan([own]);
    expect(r.pages.some((p) => p.id === QUICKFANG)).toBe(false);
    expect(r.report.counts.edited).toBe(1);
  });

  it('gemerkte Kennungen: Einstellung und Herkunft der Seiten', () => {
    expect(knownSrdIds(['srd-5.2.1:creatures:x', 3, ''], [byId(pages, QUICKFANG)])).toEqual(['srd-5.2.1:creatures:quickfang', 'srd-5.2.1:creatures:x']);
    expect(knownSrdIds(null, [])).toEqual([]);
  });

  it('der Baum kennt alle Seiten an ihrer Stelle', () => {
    const tree = buildTree(pages);
    expect(tree.children(null, 'bestiary').map((p) => p.id)).toEqual(['srd521-group-root-bestiary']);
    expect(tree.children(null, 'templates').length).toBe(structure.templates.filter((t) => t.parent === null).length);
  });
});

describe('Übernahme: Wesen aus 0.1.12 bekommen den Wertekasten', () => {
  /** Seite in der Form von 0.1.12: Werte-Block oben, dann h2-Abschnitte mit fetten Namen; Prüfsumme dazu passend. */
  const oldForm = (p: Page): Page => {
    const [frame, ...after] = p.content.content ?? [];
    const kids = frame?.type === STATBLOCK ? (frame.content ?? []) : [];
    const flat = kids.map((n): DocNode => {
      if (n.type === 'heading') return { ...n, attrs: { level: 2 } };
      const first = n.content?.[0];
      if (n.type === 'paragraph' && first?.marks?.length === 2) return { ...n, content: [{ ...first, marks: [{ type: 'bold' }] }, ...(n.content ?? []).slice(1)] };
      return n;
    });
    const page = { ...p, content: { ...p.content, content: [...flat, ...after] } };
    return { ...page, origin: { ...p.origin!, hash: srdPageHash(page) } };
  };
  /** Feldlisten-Seite von 0.1.12: ohne Anordnung und ohne die drei neuen Felder. */
  const NEW_FIELDS = ['srd521-f-header', 'srd521-f-initiative-score', 'srd521-f-xp-lair'];
  const oldSets = (p: Page, edit = false): Page => {
    const strip = (n: DocNode): DocNode => {
      const d = n.attrs?.['data'] as BlockData | undefined;
      if (n.type === 'wwBlock' && d?.kind === 'stats') {
        const { layout: _l, ...stats } = d.stats;
        return { ...n, attrs: { data: { ...d, stats: { ...stats, fields: stats.fields.filter((f) => !NEW_FIELDS.includes(f.id)) } } } };
      }
      return n.content ? { ...n, content: n.content.map(strip) } : n;
    };
    const page = { ...p, content: strip(p.content) };
    const stamped = { ...page, origin: { ...p.origin!, hash: srdPageHash(page) } };
    if (!edit) return stamped;
    // Eigene Änderung: ein Feld umbenannt und eine Notiz dazu.
    const rename = (n: DocNode): DocNode => {
      const d = n.attrs?.['data'] as BlockData | undefined;
      if (n.type === 'wwBlock' && d?.kind === 'stats' && d.id === 'srd521-fs-creature')
        return { ...n, attrs: { data: { ...d, stats: { ...d.stats, fields: d.stats.fields.map((f) => (f.id === 'srd521-f-ac' ? { ...f, name: 'Rüstung' } : f)) } } } };
      return n.content ? { ...n, content: n.content.map(rename) } : n;
    };
    const content = rename(stamped.content);
    return { ...stamped, content: { ...content, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Meine Notiz' }] }, ...(content.content ?? [])] } };
  };
  const SETS = 'srd521-page-field-sets';
  const creatureSet = (p: Page) => {
    const b = blocks(p.content).find((x) => x.id === 'srd521-fs-creature');
    if (b?.kind !== 'stats') throw new Error('keine Feldliste');
    return b.stats;
  };

  it('ein unberührtes Wesen und die unberührte Feldliste werden aufgefrischt und gezählt', () => {
    const old = pages.map((p) => (p.id === QUICKFANG ? oldForm(p) : p.id === SETS ? oldSets(p) : p));
    expect(byId(old, QUICKFANG).content.content?.[0]?.type).toBe('wwBlock');
    const r = plan(old, first.imported);
    expect(r.report.counts.updated).toBe(2);
    expect(r.report.statblocks).toBe(1);
    expect(r.report.layoutOffer).toEqual([]);
    expect(byId(r.pages, QUICKFANG).content).toEqual(byId(pages, QUICKFANG).content);
    expect(creatureSet(byId(r.pages, SETS)).layout).toBeDefined();
    // Danach ist alles aktuell.
    const again = plan(old.map((p) => r.pages.find((x) => x.id === p.id) ?? p), r.imported);
    expect(again.pages).toEqual([]);
  });

  it('ein verändertes Wesen bleibt Zeichen für Zeichen, wie es ist', () => {
    const mine = oldForm(byId(pages, QUICKFANG));
    const edited = { ...mine, content: { ...mine.content, content: [...(mine.content.content ?? []), { type: 'paragraph', content: [{ type: 'text', text: 'Meine Notiz' }] }] } };
    const r = plan(pages.map((p) => (p.id === QUICKFANG ? edited : p)), first.imported);
    expect(r.report.counts.edited).toBe(1);
    expect(r.report.edited).toEqual([QUICKFANG]);
    expect(r.report.statblocks).toBe(0);
    expect(r.pages.some((p) => p.id === QUICKFANG)).toBe(false);
  });

  it('eine veränderte Feldliste: Angebot; nur mit Häkchen kommt die Anordnung dazu, alles andere bleibt', () => {
    const mine = oldSets(byId(pages, SETS), true);
    const existing = pages.map((p) => (p.id === SETS ? mine : p));
    const r = plan(existing, first.imported);
    expect(r.report.layoutOffer).toEqual(['Wesen (5E)']);
    expect(r.report.edited).toContain(SETS);
    expect(r.pages.some((p) => p.id === SETS)).toBe(false);
    expect(srdHasWork(r.report.counts)).toBe(false);
    expect(srdHasWork(r.report.counts, r.report.layoutOffer.length)).toBe(true);

    const yes = plan(existing, first.imported, { addLayout: true });
    expect(yes.report.counts.updated).toBe(1);
    expect(yes.report.layoutOffer).toEqual(['Wesen (5E)']);
    const after = byId(yes.pages, SETS);
    // Prüfsumme bleibt alt: die Seite gilt weiter als verändert.
    expect(after.origin).toEqual(mine.origin);
    expect(untouchedSinceImport(after)).toBe(false);
    const set = creatureSet(after);
    expect(set.layout).toEqual(creatureSet(byId(pages, SETS)).layout);
    // Eigene Felder bleiben (Name, Reihenfolge), die drei neuen kommen hinten an.
    const before = creatureSet(mine);
    expect(set.fields.slice(0, before.fields.length)).toEqual(before.fields);
    expect(set.fields.find((f) => f.id === 'srd521-f-ac')?.name).toBe('Rüstung');
    expect(set.fields.slice(before.fields.length).map((f) => f.id).sort()).toEqual([...NEW_FIELDS].sort());
    // Alle anderen Knoten unverändert, auch die Notiz und die übrigen Feldlisten.
    const others = (p: Page) => (p.content.content ?? []).filter((n) => (n.attrs?.['data'] as BlockData | undefined)?.id !== 'srd521-fs-creature');
    expect(others(after)).toEqual(others(mine));
    expect(after.content.content?.[0]).toBe(mine.content.content?.[0]);
    // Ein zweites Mal: nichts mehr anzubieten.
    const again = plan(existing.map((p) => (p.id === SETS ? after : p)), yes.imported, { addLayout: true });
    expect(again.report.layoutOffer).toEqual([]);
    expect(again.pages).toEqual([]);
  });

  it('„Anordnung ergänzen“ bringt ein Feld, das der Spielleiter entfernt hat, nicht zurück', () => {
    const mine = oldSets(byId(pages, SETS), true);
    const drop = (n: DocNode): DocNode => {
      const d = n.attrs?.['data'] as BlockData | undefined;
      if (n.type === 'wwBlock' && d?.kind === 'stats' && d.id === 'srd521-fs-creature')
        return { ...n, attrs: { data: { ...d, stats: { ...d.stats, fields: d.stats.fields.filter((f) => f.id !== 'srd521-f-gear') } } } };
      return n.content ? { ...n, content: n.content.map(drop) } : n;
    };
    const withoutGear = { ...mine, content: drop(mine.content) };
    const yes = plan(pages.map((p) => (p.id === SETS ? withoutGear : p)), first.imported, { addLayout: true });
    const ids = creatureSet(byId(yes.pages, SETS)).fields.map((f) => f.id);
    expect(ids).not.toContain('srd521-f-gear');
    for (const id of NEW_FIELDS) expect(ids).toContain(id);
  });

  it('zählt nur Wesen als „bekommen den Wertekasten“, nicht die Vorlage „Wesen“', () => {
    const TEMPLATE = srdPageId('srd-5.2.1:template:creature');
    const old = pages.map((p) => (p.id === QUICKFANG || p.id === TEMPLATE ? oldForm(p) : p));
    expect(byId(old, TEMPLATE).content.content?.[0]?.type).toBe('wwBlock');
    const r = plan(old, first.imported);
    expect(r.report.counts.updated).toBe(2);
    expect(r.report.statblocks).toBe(1);
  });
});

