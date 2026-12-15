import { describe, expect, it } from 'vitest';
import type { BlockData } from './blocks';
import { formulaResults } from './formula';
import { newPage } from './pages';
import { findFieldSets, boundDef, fieldsOf, lifeOf, type Stats } from './stats';
import { buildTree } from './tree';
import type { DocNode, Page } from './types';
import type {
  SrdBackground, SrdClass, SrdCreature, SrdEquipment, SrdFeat, SrdFile, SrdSpell, SrdStructure,
} from './srdFormat';
import { srdPageId } from './srdFormat';
import { canonical, fnv1a, knownSrdIds, planSrdImport, srdPageHash, srdResultText, untouchedSinceImport, type SrdSnapshot } from './srdImport';

// Aufbau (Feldlisten, Vorlagen, Gliederung) ist Teil des Vertrags; die Einträge hier sind erfunden.
const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0] as SrdStructure;

const file = <C extends keyof SrdSnapshot>(category: C, entries: NonNullable<SrdSnapshot[C]>['entries']): SrdFile<C> =>
  ({ format: 1, source: 'srd-5.2.1', lang: 'de', category, entries }) as SrdFile<C>;

const line = (score: number) => ({ score, mod: Math.floor((score - 10) / 2), save: Math.floor((score - 10) / 2) });

const creature: SrdCreature = {
  id: 'srd-5.2.1:creatures:quickfang', category: 'creatures', name: 'Flinkzahn', nameEn: 'Quickfang', parent: 'srd-5.2.1:group:creatures-beast', order: 0,
  body: [],
  size: 'Klein', sizes: ['small'], type: 'Tier', typeKey: 'beast', alignment: 'Gesinnungslos', ac: 13, initiative: { mod: 3, score: 13 },
  hp: { avg: 9, dice: '2W6+2' }, speed: '12 m',
  abilities: { str: line(8), dex: line(16), con: line(12), int: line(3), wis: line(12), cha: line(6) },
  skills: '', vulnerabilities: '', resistances: '', immunities: '', gear: '', senses: 'Passive Wahrnehmung 11', languages: '',
  cr: '1/4', crValue: 0.25, xp: 50, pb: 2,
  traits: [{ name: 'Rudeltaktik', body: [{ type: 'p', c: ['Erfundener Text mit ', { type: 'ref', id: 'srd-5.2.1:spells:spark', text: 'Funke' }, '.'] }] }],
  actions: [{ name: 'Biss', usage: 'Aufladung 5–6', body: [{ type: 'p', c: ['Platzhalter.'] }, { type: 'p', c: ['Zweiter Absatz.'] }] }],
  bonusActions: [], reactions: [], legendary: null,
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

  it('Wesen: Abschnitte als Überschriften, leere fallen weg; benannter Text fett mit Gebrauch', () => {
    const c = byId(pages, QUICKFANG).content.content ?? [];
    const headings = c.filter((n) => n.type === 'heading').map((n) => n.content?.[0]?.text);
    expect(headings).toEqual(['Merkmale', 'Aktionen']);
    const bite = c.find((n) => n.content?.[0]?.text === 'Biss (Aufladung 5–6):');
    expect(bite?.content?.map((n) => n.text)).toEqual(['Biss (Aufladung 5–6):', ' Platzhalter.']);
    expect(c[0]?.type).toBe('wwBlock');
  });

  it('leere Vorlagen aus denselben Bausteinen, Werte an die Feldliste gebunden, ohne Werte', () => {
    const tpl = byId(pages, 'srd521-template-class');
    expect(tpl).toMatchObject({ isTemplate: true, area: null, parentId: null, title: 'Klasse' });
    const [stats, levels] = blocks(tpl.content);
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
    const edited = { ...p, content: { ...p.content, content: (p.content.content ?? []).map((n) => (n.type === 'wwBlock' ? { ...n, attrs: { data: { ...(n.attrs?.['data'] as object), stats: { ...s, values: { ...s.values, 'srd521-f-ac': 15 } } } } } : n)) } };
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
