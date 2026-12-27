import { describe, expect, it } from 'vitest';
import type { BlockData } from './blocks';
import { B } from './build';
import { mergeEntries, P, type CharEntries } from './charDoc';
import { abilityMethodChanges, chooseClassChanges, choicesAt, deriveCharacter, equipChanges, openChoices } from './character';
import { reviveRuleBlock, SKILL_KEYS, type RuleBlock } from './ruleBlocks';
import { buildRulesPackage, rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import {
  checkSrdLinks, collectSrdRefs, ownSrdIds, SRD_CATEGORIES, SRD_FORMAT, srdNameSlug, srdPageId, validateSrdFile, validateSrdStructure,
  type SrdClass, type SrdEntry, type SrdStructure,
} from './srdFormat';
import { canonical, planSrdImport, srdPageHash, untouchedSinceImport, type SrdSnapshot } from './srdImport';
import { planRuleBackfill, srdRuleBlocks, srdRuleForPage, validateSrdRules } from './srdRules';
import { srdItemRule } from './srdItems';
import { SRD_SUPERSEDED } from './srdSuperseded';
import { SKILLS } from './sheet';
import type { DocNode, Page } from './types';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const structure = byName('structure') as SrdStructure;
const entries = (c: (typeof SRD_CATEGORIES)[number]): SrdEntry[] => (snapshot[c]?.entries ?? []) as SrdEntry[];
const classes = entries('classes') as SrdClass[];
const head = (rules: { rule: RuleBlock; slug?: string }[] | undefined) => rules?.find((r) => r.slug === undefined)?.rule;

describe('Datenstand Format 2: Regelbausteine', () => {
  it('jede Datei ist Format 2 und ohne Probleme, alle Verweise (auch in Bausteinen) haben ein Ziel', () => {
    expect(SRD_FORMAT).toBe(2);
    for (const c of SRD_CATEGORIES) expect(validateSrdFile(byName(c), c)).toEqual([]);
    expect(validateSrdStructure(structure)).toEqual([]);
    expect(validateSrdRules(snapshot)).toEqual([]);
    const known = new Set<string>([...SRD_CATEGORIES.flatMap((c) => entries(c).flatMap(ownSrdIds)), ...[...structure.groups, ...structure.pages, ...structure.fieldSets, ...structure.templates].map((x) => x.id)]);
    const rules = SRD_CATEGORIES.flatMap((c) => entries(c).flatMap((e) => srdRuleBlocks(e).map(() => ({ at: e.id, value: e }))));
    expect(checkSrdLinks(rules, known)).toEqual([]);
  });

  it('alle 12 Klassen: Trefferwürfel, Rettungswürfe, Fertigkeitenwahl (jeder Name zugeordnet), Ausrüstung mit Gold als Zahl', () => {
    expect(classes).toHaveLength(12);
    for (const c of classes) {
      const r = head(c.rules);
      expect(r?.variant, c.id).toBe('class');
      if (r?.variant !== 'class') continue;
      expect(r.hitDie).toBe(c.hitDieSize);
      expect(r.effects).toContainEqual({ t: 'prof', what: 'save', ids: c.saves });
      const skills = r.choices.find((x) => x.id === 'skills');
      expect(skills?.count).toBe(c.skillChoose);
      // „Wähle zwei aus: A, B oder C“: genau so viele Kennungen wie Namen; „… deiner Wahl“ = alle.
      const names = c.skills.includes(':') ? SKILLS.filter((s) => c.skills.includes(s.name)).map((s) => s.key) : [];
      const only = skills?.from.from === 'skills' ? skills.from.only ?? [] : null;
      expect(only && [...only].sort()).toEqual([...names].sort());
      for (const k of only ?? []) expect(SKILL_KEYS).toContain(k);
      expect(r.equipment.length).toBeGreaterThanOrEqual(2);
      expect(r.equipment.every((o) => Number.isInteger(o.gold) && o.gold >= 0)).toBe(true);
      expect(r.equipment.at(-1)?.items).toEqual([]);
      expect(r.spellcasting).toBe(c.spellcasting);
      expect(r.subclassLevel).toBe(3);
      for (const s of c.subclasses) expect(head(s.rules)?.variant, s.id).toBe('subclass');
      for (const f of [...c.features, ...c.subclasses.flatMap((s) => s.features)]) {
        const fr = head(f.rules);
        expect(fr?.variant, f.id).toBe('feature');
        if (fr?.variant === 'feature') expect(fr.levels).toEqual(f.levels);
      }
    }
    const fighter = head(classes.find((c) => c.id.endsWith(':fighter'))?.rules);
    expect(fighter?.variant === 'class' && fighter.equipment.map((o) => o.gold)).toEqual([4, 11, 155]);
    expect(fighter?.effects).toContainEqual({ t: 'prof', what: 'armor', ids: ['light', 'medium', 'heavy', 'shield'] });
    expect(fighter?.effects).toContainEqual({ t: 'prof', what: 'weapon', ids: ['simple', 'martial'] });
  });

  it('wichtige Wahlen der 1. Stufe: Kampfstil, Waffenmeisterschaft, Expertise, Zaubertricks und Zauber über Spalten', () => {
    const feature = (id: string) => {
      const c = classes.find((x) => x.id === `srd-5.2.1:classes:${id.split('/')[0]}`);
      return head([...(c?.features ?? []), ...(c?.subclasses.flatMap((s) => s.features) ?? [])].find((f) => f.id === `srd-5.2.1:classes:${id}`)?.rules);
    };
    expect(feature('fighter/fighting-style')?.choices[0]?.from).toEqual({ from: 'pages', variant: 'feat', featCategory: 'fighting-style' });
    expect(feature('fighter/weapon-mastery')?.choices[0]).toMatchObject({ count: { column: 'weapon-mastery' }, from: { from: 'weapons', mastery: true } });
    expect(feature('rogue/weapon-mastery')?.choices[0]?.count).toBe(2);
    expect(feature('rogue/expertise')?.choices[0]).toMatchObject({ count: 2, from: { from: 'skills', expertise: true } });
    expect(feature('wizard/spellcasting')?.choices.map((c) => [c.id, c.count])).toEqual([['cantrips', { column: 'cantrips' }], ['prepared', { column: 'prepared' }], ['spellbook', { column: 'spellbook' }]]);
    // Zauberbuch: 6 auf Stufe 1, je Stufe 2 dazu (Mangel 4d).
    const wiz = classes.find((x) => x.id === 'srd-5.2.1:classes:wizard')!;
    expect(wiz.table.rows.filter((r) => r.level === 1 || r.level === 20).map((r) => r.cells['spellbook'])).toEqual([6, 44]);
    expect(feature('cleric/spellcasting')?.choices.some((c) => c.id === 'spellbook')).toBe(false);
    expect(feature('paladin/spellcasting')?.choices.find((c) => c.id === 'prepared')?.from).toMatchObject({ minLevel: 1, maxLevel: 5 });
    expect(feature('warlock/eldritch-invocations')?.choices[0]?.from.from === 'list' && feature('warlock/eldritch-invocations')?.choices[0]?.from).toBeTruthy();
    expect(feature('barbarian/unarmored-defense')?.effects).toEqual([{ t: 'acBase', base: 10, abilities: ['dex', 'con'], shield: true }]);
  });

  it('Spezies, Hintergründe und Talente haben ihren Baustein; Merkmale der Spezies werden über ihren Namen gefunden', () => {
    for (const s of entries('species')) {
      if (s.category !== 'species') continue;
      expect(head(s.rules)?.variant, s.id).toBe('species');
      expect(s.rules?.filter((r) => r.slug).map((r) => r.slug)).toEqual(s.traits.map((t) => srdNameSlug(t.name)));
    }
    for (const b of entries('backgrounds')) {
      if (b.category !== 'backgrounds') continue;
      const r = head(b.rules);
      expect(r?.variant === 'background' && r.abilities).toEqual(b.abilities);
      expect(r?.variant === 'background' && r.abilities.length).toBe(3);
      expect(r?.variant === 'background' && r.feat?.page).toBe(b.feat.id);
      expect(r?.effects.find((e) => e.t === 'prof' && e.what === 'skill')).toMatchObject({ ids: expect.arrayContaining([expect.any(String), expect.any(String)]) });
    }
    for (const f of entries('feats')) if (f.category === 'feats') expect(head(f.rules), f.id).toMatchObject({ variant: 'feat', category: f.featCategory, repeatable: f.repeatable });
    const acolyte = head(entries('backgrounds').find((b) => b.id.endsWith(':acolyte'))?.category === 'backgrounds' ? (entries('backgrounds').find((b) => b.id.endsWith(':acolyte')) as { rules?: { rule: RuleBlock }[] }).rules : undefined);
    expect(acolyte?.variant === 'background' && acolyte.feat).toEqual({ page: 'srd-5.2.1:feats:magic-initiate', param: 'srd-5.2.1:classes:cleric' });
    const elf = entries('species').find((s) => s.id.endsWith(':elf'));
    const lineage = elf?.category === 'species' ? elf.rules?.find((r) => r.slug === 'elfische-abstammung')?.rule : undefined;
    expect(lineage?.choices[0]?.from.from === 'list' && lineage.choices[0].from.options.map((o) => o.id)).toEqual(['drow', 'hochelf', 'waldelf']);
  });

  it('auf der Seite: SRD-Kennungen werden Seitenkennungen, Spalten-Schlüssel Spaltenkennungen; reviveRuleBlock(x) = x', () => {
    for (const e of [...entries('classes'), ...entries('species'), ...entries('backgrounds'), ...entries('feats')])
      for (const b of srdRuleBlocks(e)) {
        expect(collectSrdRefs(b.rule).size).toBe(0);
        const { rest, ...again } = reviveRuleBlock(b.rule) ?? { rest: 'x' };
        expect(rest).toBeUndefined();
        expect(canonical(again)).toBe(canonical(b.rule));
      }
    const fighter = classes.find((c) => c.id.endsWith(':fighter'));
    const wm = fighter?.features.find((f) => f.id.endsWith('/weapon-mastery'));
    expect(srdRuleForPage(wm!.rules![0]!.rule).choices[0]?.count).toEqual({ column: 'srd521-c-weapon-mastery' });
    const bg = entries('backgrounds').find((b) => b.id.endsWith(':sage'));
    expect(srdRuleBlocks(bg!)[0]?.rule).toMatchObject({ feat: { page: 'srd521-feats-magic-initiate', param: 'srd521-classes-wizard' } });
  });
});

// ---------------------------------------------------------------- Übernahme und Charakterbau mit dem echten SRD

const plan = planSrdImport(snapshot, structure, [], [], 1000);
const pageById = new Map(plan.pages.map((p) => [p.id, p]));
const lookup = rulesLookup(buildRulesPackage(plan.pages, { now: 0, texts: false }).index.pages);
const blocksOf = (p: Page | undefined): BlockData[] =>
  (p?.content.content ?? []).flatMap((n) => (n.type === 'wwBlock' ? [n.attrs?.['data'] as BlockData] : []));

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}

describe('Übernahme mit Regelbausteinen', () => {
  it('Baustein direkt nach dem Werte-Block, Merkmale der Spezies nach ihrem Absatz', () => {
    const fighter = pageById.get('srd521-classes-fighter');
    expect(blocksOf(fighter).map((b) => b.kind)).toEqual(['stats', 'rule', 'levels']);
    expect(blocksOf(pageById.get('srd521-classes-fighter--weapon-mastery')).map((b) => b.kind)).toEqual(['stats', 'rule']);
    const elf = pageById.get('srd521-species-elf')?.content.content ?? [];
    const i = elf.findIndex((n) => n.type === 'paragraph' && n.content?.[0]?.text === 'Dunkelsicht:');
    expect((elf[i + 1]?.attrs?.['data'] as BlockData | undefined)?.id).toBe('srd521-species-elf-rule-dunkelsicht');
    expect(blocksOf(pageById.get('srd521-template-feat')).map((b) => b.kind)).toEqual(['stats', 'rule']);
  });

  it('Merkmale der Spezies tragen ihren Namen im Regelpaket', () => {
    const elf = lookup.page('srd521-species-elf');
    expect(elf?.rules.slice(1).map((r) => r.title)).toEqual(['Dunkelsicht', 'Elfische Abstammung', 'Feenblut', 'Scharfe Sinne', 'Trance']);
  });

  it('Kämpfer 1 / Mensch / Soldat: alle Wahlen der 1. Stufe da, TP, RK mit Kettenpanzer, Übungen', () => {
    let e = apply({}, { [P.name]: 'Erfundene Testfigur' }, chooseClassChanges({}, 'srd521-classes-fighter'), { [B.species]: 'srd521-species-human', [B.background]: 'srd521-backgrounds-soldier' });
    e = apply(e, abilityMethodChanges(e, 'standard'), {
      [B.abilityBase('str')]: 15, [B.abilityBase('con')]: 14, [B.abilityBase('dex')]: 13, [B.abilityBase('wis')]: 12, [B.abilityBase('int')]: 10, [B.abilityBase('cha')]: 8,
    });
    e = apply(e, { [B.choice('srd521-backgrounds-soldier', 'abilities', 1)]: ['str', 'str', 'con'] });
    e = apply(e, equipChanges(lookup, e, 'srd521-classes-fighter', 'A'));
    const d = deriveCharacter(lookup, e);
    const open = openChoices(d).map((c) => c.path);
    expect(open).toEqual(expect.arrayContaining([
      B.choice('srd521-classes-fighter', 'skills', 1),
      B.choice('srd521-classes-fighter--fighting-style', 'style', 1),
      B.choice('srd521-classes-fighter--weapon-mastery', 'mastery', 1),
      B.choice('srd521-species-human', 'size', 1),
      B.choice('srd521-species-human', 'skillful', 1),
      B.choice('srd521-species-human', 'versatile', 1),
      B.choice('_base', 'languages', 1),
    ]));
    expect(d.choices.find((c) => c.path === B.choice('srd521-classes-fighter--weapon-mastery', 'mastery', 1))?.count).toBe(3);
    const styles = d.choices.find((c) => c.path === B.choice('srd521-classes-fighter--fighting-style', 'style', 1))?.options.map((o) => o.label);
    expect(styles).toEqual(['Bogenschießen', 'Kampf mit großen Waffen', 'Verteidigung', 'Zwei-Waffen-Kampf']);
    expect(d.abilities.str.total).toBe(17);
    expect(d.hp.max).toBe(10 + 2 + 0); // W10 + Kon 15 → +2
    expect(d.values.ac).toBe(16); // Kettenpanzer angelegt
    expect(d.proficiencies.saves).toEqual(['str', 'con']);
    expect(d.proficiencies.skills).toEqual(expect.arrayContaining(['athletics', 'intimidation']));
    // Soldat: Spielset als Wahl einer Variante (Mangel 12).
    const set = d.choices.find((c) => c.path === B.choice('srd521-backgrounds-soldier', 'gaming-set', 1));
    expect(set?.options.map((o) => o.label)).toEqual(['Spielset: Drachenschach', 'Spielset: Drei-Drachen-Ante', 'Spielset: Spielkarten', 'Spielset: Würfel']);
    expect(deriveCharacter(lookup, apply(e, { [set!.path]: ['gaming-set-dice'] })).proficiencies.tools).toContain('gaming-set-dice');
    expect(d.hints.filter((h) => h.includes('fehlt'))).toEqual([]);
    // Verteidigung gewählt: +1 RK mit Rüstung.
    const e2 = apply(e, { [B.choice('srd521-classes-fighter--fighting-style', 'style', 1)]: ['srd521-feats-defense'] });
    expect(deriveCharacter(lookup, e2).values.ac).toBe(17);
  });

  it('Kleriker 1 / Elf (Drow) / Akolyth: Zaubertricks und Zauber, Eingeweihter der Magie mit Klerikerliste, Dunkelsicht 36 m', () => {
    let e = apply({}, chooseClassChanges({}, 'srd521-classes-cleric'), { [B.species]: 'srd521-species-elf', [B.background]: 'srd521-backgrounds-acolyte' });
    e = apply(e, { [B.choice('srd521-species-elf', 'lineage', 1)]: ['drow'] });
    const d = deriveCharacter(lookup, e);
    const cantrips = d.choices.find((c) => c.path === B.choice('srd521-classes-cleric--spellcasting', 'cantrips', 1));
    expect(cantrips?.count).toBe(3);
    expect(cantrips?.options.some((o) => o.label === 'Heilige Flamme')).toBe(true);
    const prepared = d.choices.find((c) => c.path === B.choice('srd521-classes-cleric--spellcasting', 'prepared', 1));
    expect(prepared?.count).toBe(4);
    const grade = (id: string) => lookup.page(id)?.spell?.level ?? 0;
    expect(prepared?.options.filter((o) => grade(o.id) === 1).every((o) => o.hint === undefined)).toBe(true);
    expect(prepared?.options.filter((o) => grade(o.id) > 1).every((o) => o.hint === 'Grad noch nicht erreicht')).toBe(true);
    const mi = choicesAt(d, 'srd521-feats-magic-initiate', 'cantrips', 1)[0];
    expect(mi?.count).toBe(2);
    expect(mi?.options.every((o) => lookup.page(o.id)?.spell?.classes.includes('srd521-classes-cleric'))).toBe(true);
    expect(d.senses).toEqual([{ sense: 'darkvision', meters: 36 }]);
    expect(d.spells.map((s) => s.page)).toContain('srd521-spells-dancing-lights');
    expect(d.choices.some((c) => c.path === B.choice('srd521-classes-cleric--divine-order', 'order', 1))).toBe(true);
  });

  it('Eingeweihter der Magie zweimal (Akolyth und „Vielseitig“): je Mal eigene Wahlen; anderer Hintergrund beginnt leer', () => {
    const MI = 'srd521-feats-magic-initiate';
    let e = apply({}, chooseClassChanges({}, 'srd521-classes-wizard'), { [B.species]: 'srd521-species-human', [B.background]: 'srd521-backgrounds-acolyte' });
    e = apply(e, { [B.choice('srd521-species-human', 'versatile', 1)]: [MI] });
    let d = deriveCharacter(lookup, e);
    const both = choicesAt(d, MI, 'cantrips', 1);
    expect(both.map((c) => c.step).sort()).toEqual(['background', 'species']);
    expect(new Set(both.map((c) => c.path)).size).toBe(2);
    const bg = both.find((c) => c.step === 'background')!;
    const sp = both.find((c) => c.step === 'species')!;
    const [c1, c2] = bg.options.map((o) => o.id);
    e = apply(e, { [bg.path]: [c1!, c2!] });
    d = deriveCharacter(lookup, e);
    expect(d.choices.find((c) => c.path === bg.path)?.missing).toBe(0);
    expect(d.choices.find((c) => c.path === sp.path)?.missing).toBe(2);
    // Hintergrund wechseln: die Kleriker-Zaubertricks gelten nicht mehr (bleiben aber gespeichert).
    e = apply(e, { [B.background]: 'srd521-backgrounds-sage' });
    d = deriveCharacter(lookup, e);
    const sage = choicesAt(d, MI, 'cantrips', 1).find((c) => c.step === 'background');
    expect(sage?.picked).toEqual([]);
    expect(d.orphaned.map((o) => o.path)).toContain(bg.path);
    expect(d.spells.some((s) => s.page === c1)).toBe(false);
  });

  it('Zauber der Unterklasse aus dem Stufen-Block sind stets vorbereitet und keine Karten', () => {
    const e = apply({}, chooseClassChanges({}, 'srd521-classes-cleric'), ...[2, 3].map((n) => ({ [B.level(n)]: { cls: 'srd521-classes-cleric', hp: 5 } })), { [B.subclass('srd521-classes-cleric')]: 'srd521-classes-cleric--life-domain' });
    const d = deriveCharacter(lookup, e);
    expect(d.level).toBe(3);
    expect(d.spells.filter((s) => s.mode === 'prepared').map((s) => s.page)).toEqual(expect.arrayContaining(['srd521-spells-bless', 'srd521-spells-cure-wounds']));
    expect(d.features.some((f) => f.page === 'srd521-spells-bless')).toBe(false);
  });
});

// ---------------------------------------------------------------- Nachtragen

/** Eine Kampagne vor Format 2: dieselben Seiten ohne Regelbausteine (Hash wie damals). */
const strip = (n: DocNode): DocNode => (n.content ? { ...n, content: n.content.filter((c) => !(c.type === 'wwBlock' && (c.attrs?.['data'] as BlockData | undefined)?.kind === 'rule')).map(strip) } : n);
const old = (p: Page): Page => {
  const q = { ...p, content: strip(p.content) };
  return p.origin ? { ...q, origin: { source: p.origin.source, id: p.origin.id, hash: srdPageHash(q) } } : q;
};

describe('Regelbausteine nachtragen', () => {
  const before = plan.pages.map(old);
  const items = planRuleBackfill(before, snapshot, structure, 5);

  it('unveränderte Seiten werden genau so wie bei einer neuen Übernahme, mit neuem Hash', () => {
    const fighter = items.find((i) => i.pageId === 'srd521-classes-fighter');
    expect(fighter?.added).toEqual(['srd521-classes-fighter-rule']);
    for (const id of ['srd521-classes-fighter', 'srd521-species-elf', 'srd521-classes-fighter--weapon-mastery', 'srd521-template-class']) {
      const it = items.find((i) => i.pageId === id);
      expect(canonical(it?.page.content), id).toBe(canonical(pageById.get(id)?.content));
      expect(it && untouchedSinceImport(it.page)).toBe(true);
    }
    expect(items.every((i) => i.page.updatedAt === 5)).toBe(true);
  });

  it('veränderte Seiten: Text bleibt, Baustein kommt dazu, Hash bleibt (weiter „verändert“)', () => {
    const p = before.find((x) => x.id === 'srd521-feats-alert')!;
    const edited: Page = { ...p, content: { ...p.content, content: [...(p.content.content ?? []), { type: 'paragraph', content: [{ type: 'text', text: 'Eigene Notiz.' }] }] } };
    const [it] = planRuleBackfill([edited], snapshot, structure, 5);
    expect(it?.added).toEqual(['srd521-feats-alert-rule']);
    expect(canonical(strip(it!.page.content))).toBe(canonical(edited.content));
    expect(it?.page.origin?.hash).toBe(edited.origin?.hash);
    expect(untouchedSinceImport(it!.page)).toBe(false);
  });

  it('zweiter Lauf ändert nichts; Papierkorb, fremde Seiten und selbst eingefügte Bausteine bleiben unberührt', () => {
    const after = before.map((p) => items.find((i) => i.pageId === p.id)?.page ?? p);
    expect(planRuleBackfill(after, snapshot, structure, 6)).toEqual([]);
    const trashed = { ...before.find((x) => x.id === 'srd521-feats-alert')!, deletedAt: 3 };
    expect(planRuleBackfill([trashed], snapshot, structure, 6)).toEqual([]);
    const own = { ...before.find((x) => x.id === 'srd521-feats-alert')! };
    own.content = { ...own.content, content: [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'eigen', rule: { variant: 'feat', choices: [], effects: [], category: 'origin', prerequisite: '', repeatable: false } } } }, ...(own.content.content ?? [])] };
    expect(planRuleBackfill([own], snapshot, structure, 6)).toEqual([]);
    const { origin, ...foreign } = before.find((x) => x.id === 'srd521-feats-alert')!;
    void origin;
    expect(planRuleBackfill([foreign as Page], snapshot, structure, 6)).toEqual([]);
  });

  it('Zauber mit fester Wirkung („Läuft gerade“): bestehende Kampagnen bekommen den Baustein, bearbeitete bleiben', () => {
    const id = 'srd521-spells-mage-armor';
    const full = pageById.get(id)!;
    const without = before.find((x) => x.id === id)!;
    const [it] = planRuleBackfill([without], snapshot, structure, 5);
    expect(it?.added).toEqual([`${id}-rule`]);
    expect(canonical(it?.page.content)).toBe(canonical(full.content));
    // Vom Spielleiter geändert (RK 14 statt 13) oder gelöscht: bleibt so.
    const visit = (n: DocNode): DocNode => ({ ...n, ...(n.attrs ? { attrs: JSON.parse(JSON.stringify(n.attrs).replace('"base":13', '"base":14')) as DocNode['attrs'] } : {}), ...(n.content ? { content: n.content.map(visit) } : {}) });
    const edited: Page = { ...full, content: visit(full.content) };
    expect(canonical(edited.content)).not.toBe(canonical(full.content));
    expect(planRuleBackfill([edited], snapshot, structure, 6)).toEqual([]);
    expect(planRuleBackfill([{ ...it!.page, content: without.content }], snapshot, structure, 6)).toEqual([]);
    expect(pageById.get('srd521-spells-fireball') && planRuleBackfill([before.find((x) => x.id === 'srd521-spells-fireball')!], snapshot, structure, 5)).toEqual([]);
  });

  it('Klassen-Baustein ohne „Bei Klassenkombination“ bekommt nur dieses Feld', () => {
    const full = pageById.get('srd521-classes-fighter')!;
    const drop = (n: DocNode): DocNode => {
      const data = n.attrs?.['data'] as { kind?: string; rule?: Record<string, unknown> } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.rule?.['variant'] === 'class') {
        const { multiclass: _gone, ...rule } = data.rule;
        void _gone;
        return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...rule, hitDie: 12 } } } };
      }
      return n.content ? { ...n, content: n.content.map(drop) } : n;
    };
    const old: Page = { ...full, content: drop(full.content) };
    const [it] = planRuleBackfill([old], snapshot, structure, 7);
    expect(it?.added).toEqual([]);
    expect(it?.patched).toEqual(['srd521-classes-fighter-rule']);
    const find = (n: DocNode): Record<string, unknown> | null => {
      const data = n.attrs?.['data'] as { kind?: string; rule?: Record<string, unknown> } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.rule?.['variant'] === 'class') return data.rule;
      for (const c of n.content ?? []) {
        const r = find(c);
        if (r) return r;
      }
      return null;
    };
    const rule = find(it!.page.content);
    expect(rule?.['hitDie']).toBe(12);
    expect(rule?.['multiclass']).toEqual({
      requires: ['str', 'dex'], requiresAny: true, minimum: 13, choices: [],
      effects: [{ t: 'prof', what: 'armor', ids: ['light', 'medium', 'shield'] }, { t: 'prof', what: 'weapon', ids: ['martial'] }],
    });
    expect(planRuleBackfill([it!.page], snapshot, structure, 8)).toEqual([]);
  });
});

describe('Regelbausteine nachtragen: frühere Hinweise werden rechenbar (Wachsam, Bogenschießen, Einfallsreich, Durchschnaufen, Handauflegen)', () => {
  /** Wirkungen eines Bausteins auf der Seite setzen (wie eine Kampagne mit älterem Datenstand). */
  const withEffects = (p: Page, blockId: string, effects: unknown[]): Page => {
    const visit = (n: DocNode): DocNode => {
      const data = n.attrs?.['data'] as { kind?: string; id?: string; rule?: Record<string, unknown> } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === blockId) return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...data.rule, effects } } } };
      return n.content ? { ...n, content: n.content.map(visit) } : n;
    };
    return { ...p, content: visit(p.content) };
  };
  const effectsOf = (p: Page, blockId: string): unknown => {
    let out: unknown = null;
    const visit = (n: DocNode) => {
      const data = n.attrs?.['data'] as { kind?: string; id?: string; rule?: Record<string, unknown> } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === blockId) out = data.rule?.['effects'];
      n.content?.forEach(visit);
    };
    visit(p.content);
    return out;
  };
  const cases = [
    { page: 'srd521-feats-alert', block: 'srd521-feats-alert-rule', old: [{ t: 'note', text: 'Übungsbonus auf die Initiative.' }] },
    { page: 'srd521-feats-archery', block: 'srd521-feats-archery-rule', old: [{ t: 'note', text: '+2 auf Angriffswürfe mit Fernkampfwaffen.' }] },
    { page: 'srd521-species-human', block: 'srd521-species-human-rule-einfallsreich', old: [] },
    {
      page: 'srd521-classes-fighter--second-wind',
      block: 'srd521-classes-fighter--second-wind-rule',
      old: [
        { t: 'uses', id: 'second-wind', label: 'Durchschnaufen', count: { column: 'srd521-c-second-wind' }, rest: 'long', shortRegain: 1 },
        { t: 'action', activation: 'bonus', uses: 'second-wind' },
      ],
    },
    {
      page: 'srd521-classes-paladin--lay-on-hands',
      block: 'srd521-classes-paladin--lay-on-hands-rule',
      old: [
        { t: 'uses', id: 'lay-on-hands', label: 'Heilvorrat (TP)', count: { perLevel: 5 }, rest: 'long' },
        { t: 'action', activation: 'bonus', uses: 'lay-on-hands' },
      ],
    },
    { page: 'srd521-classes-rogue--thief--second-story-work', block: 'srd521-classes-rogue--thief--second-story-work-rule', old: [] },
    {
      page: 'srd521-classes-ranger--roving',
      block: 'srd521-classes-ranger--roving-rule',
      old: [{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }, { t: 'note', text: 'Klettern und Schwimmen so schnell wie die Bewegungsrate; nicht in schwerer Rüstung.' }],
    },
  ];

  it('Schauerliche Anrufungen: eine unbearbeitete Liste bekommt die Wirkungen ihrer Möglichkeiten (Stand bis 0.1.26 und danach)', () => {
    const PAGE = 'srd521-classes-warlock--eldritch-invocations';
    const BLOCK = `${PAGE}-rule`;
    const fresh = pageById.get(PAGE)!;
    /** Möglichkeiten wie in einem früheren Stand: `keep` behält Gabe der Tiefen samt Schwimmbewegung (Stand nach 0.1.26). */
    const strip = (p: Page, keep: boolean): Page => {
      const visit = (n: DocNode): DocNode => {
        const data = n.attrs?.['data'] as { kind?: string; id?: string; rule?: { choices?: { from?: { options?: { id: string; effects: unknown[]; choices?: unknown[] }[] } }[] } } | undefined;
        if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === BLOCK) {
          const rule = JSON.parse(JSON.stringify(data.rule)) as typeof data.rule;
          for (const c of rule?.choices ?? [])
            for (const o of c.from?.options ?? []) {
              if (keep && o.id === 'gabe-der-tiefen') o.effects = [{ t: 'speedEqual', mode: 'swim', factor: 1 }];
              else o.effects = [];
              delete o.choices;
              delete (o as { repeatable?: true }).repeatable;
            }
          return { ...n, attrs: { ...n.attrs, data: { ...data, rule } } };
        }
        return n.content ? { ...n, content: n.content.map(visit) } : n;
      };
      return { ...p, content: visit(p.content) };
    };
    for (const keep of [false, true]) {
      expect(canonical(strip(fresh, keep).content)).not.toBe(canonical(fresh.content));
      const [it] = planRuleBackfill([strip(fresh, keep)], snapshot, structure, 9);
      expect(it?.patched).toEqual([BLOCK]);
      expect(canonical(it?.page.content)).toBe(canonical(fresh.content));
      expect(planRuleBackfill([it!.page], snapshot, structure, 10)).toEqual([]);
    }
    // Eine selbst bearbeitete Möglichkeit (hier: Hexensicht mit eigenem Hinweis) verhindert das Ergänzen.
    const own = strip(fresh, false);
    const mark = (n: DocNode): DocNode => {
      const data = n.attrs?.['data'] as { kind?: string; id?: string; rule?: { choices?: { from?: { options?: { id: string; effects: unknown[] }[] } }[] } } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === BLOCK) {
        const rule = JSON.parse(JSON.stringify(data.rule)) as typeof data.rule;
        for (const c of rule?.choices ?? []) for (const o of c.from?.options ?? []) if (o.id === 'hexensicht') o.effects = [{ t: 'note', text: 'eigener Hinweis' }];
        return { ...n, attrs: { ...n.attrs, data: { ...data, rule } } };
      }
      return n.content ? { ...n, content: n.content.map(mark) } : n;
    };
    expect(planRuleBackfill([{ ...own, content: mark(own.content) }], snapshot, structure, 11)).toEqual([]);
  });

  it('unbearbeitete alte Fassung bekommt die neuen Wirkungen, sonst bleibt die Seite gleich; zweiter Lauf ändert nichts', () => {
    for (const c of cases) {
      const fresh = pageById.get(c.page)!;
      const stale = withEffects(fresh, c.block, c.old);
      const [it] = planRuleBackfill([stale], snapshot, structure, 9);
      expect(it?.added, c.page).toEqual([]);
      expect(it?.patched, c.page).toEqual([c.block]);
      expect(canonical(it?.page.content), c.page).toBe(canonical(fresh.content));
      expect(planRuleBackfill([it!.page], snapshot, structure, 10), c.page).toEqual([]);
    }
  });

  it('vom Spielleiter geänderte Bausteine bleiben, wie sie sind', () => {
    for (const c of cases) {
      const fresh = pageById.get(c.page)!;
      const own = withEffects(fresh, c.block, [...c.old, { t: 'note', text: 'Eigene Ergänzung.' }]);
      expect(planRuleBackfill([own], snapshot, structure, 9), c.page).toEqual([]);
      expect(effectsOf(own, c.block)).toEqual([...c.old, { t: 'note', text: 'Eigene Ergänzung.' }]);
    }
    // Von Hand geänderte Aktion (andere Aktivierung) bekommt keine Heilwirkung.
    const sw = pageById.get('srd521-classes-fighter--second-wind')!;
    const swOwn = withEffects(sw, 'srd521-classes-fighter--second-wind-rule', [cases[3]!.old[0], { t: 'action', activation: 'action', uses: 'second-wind' }]);
    expect(planRuleBackfill([swOwn], snapshot, structure, 9)).toEqual([]);
    const alert = pageById.get('srd521-feats-alert')!;
    const changed = withEffects(alert, 'srd521-feats-alert-rule', [{ t: 'note', text: 'Übungsbonus auf die Initiative (selbst eintragen).' }]);
    expect(planRuleBackfill([changed], snapshot, structure, 9)).toEqual([]);
    expect(planRuleBackfill([{ ...withEffects(alert, 'srd521-feats-alert-rule', cases[0]!.old), deletedAt: 4 }], snapshot, structure, 9)).toEqual([]);
  });
});

describe('Mystisches Arkanum (WW-06)', () => {
  const PAGE = 'srd521-classes-warlock--mystic-arcanum';
  const BLOCK = `${PAGE}-rule`;
  const emptied = (p: Page, effects: unknown[] = []): Page => {
    const visit = (n: DocNode): DocNode => {
      const data = n.attrs?.['data'] as { kind?: string; id?: string; rule?: Record<string, unknown> } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === BLOCK) return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...data.rule, effects, choices: [] } } } };
      return n.content ? { ...n, content: n.content.map(visit) } : n;
    };
    return { ...p, content: visit(p.content) };
  };

  it('Datenstand: vier Wahlen (Stufe 11/13/15/17, je ein Grad 6–9 mit eigener Nutzung) und vier Nutzungen', () => {
    const warlock = classes.find((c) => c.id.endsWith(':warlock'))!;
    const rule = warlock.features.find((x) => x.id.endsWith('/mystic-arcanum'))?.rules?.[0]?.rule;
    expect(rule?.choices.map((c) => [c.id, c.at, c.from.from === 'spells' ? [c.from.minLevel, c.from.maxLevel, c.from.uses] : null])).toEqual([
      ['arcanum-6', [11], [6, 6, 'arcanum-6']],
      ['arcanum-7', [13], [7, 7, 'arcanum-7']],
      ['arcanum-8', [15], [8, 8, 'arcanum-8']],
      ['arcanum-9', [17], [9, 9, 'arcanum-9']],
    ]);
    expect(rule?.effects.map((e) => (e.t === 'uses' ? [e.id, e.count, e.rest, e.level] : null))).toEqual([
      ['arcanum-6', 1, 'long', 11],
      ['arcanum-7', 1, 'long', 13],
      ['arcanum-8', 1, 'long', 15],
      ['arcanum-9', 1, 'long', 17],
    ]);
  });

  it('leerer Baustein einer älteren Kampagne wird ergänzt, ein selbst gefüllter bleibt; zweiter Lauf ändert nichts', () => {
    const fresh = pageById.get(PAGE)!;
    const [it] = planRuleBackfill([emptied(fresh)], snapshot, structure, 9);
    expect(it?.patched).toEqual([BLOCK]);
    expect(canonical(it?.page.content)).toBe(canonical(fresh.content));
    expect(planRuleBackfill([it!.page], snapshot, structure, 10)).toEqual([]);
    expect(planRuleBackfill([emptied(fresh, [{ t: 'note', text: 'Eigene Notiz.' }])], snapshot, structure, 9)).toEqual([]);
  });
});

describe('Klassenkombination und Feinschliff im SRD', () => {
  it('jede Klasse hat „Bei Klassenkombination“; Schurke: Fertigkeit, Diebeswerkzeug; Barde: Instrument; Mönch: Ges und Wei', () => {
    for (const c of classes) {
      const r = head(c.rules);
      expect(r?.variant === 'class' && r.multiclass, c.id).toBeTruthy();
    }
    const mc = (slug: string) => {
      const r = head(classes.find((c) => c.id.endsWith(`:${slug}`))?.rules);
      return r?.variant === 'class' ? r.multiclass : undefined;
    };
    expect(mc('rogue')?.effects).toEqual([{ t: 'prof', what: 'armor', ids: ['light'] }, { t: 'prof', what: 'tool', ids: ['thieves-tools'] }]);
    expect(mc('rogue')?.choices.map((c) => c.id)).toEqual(['mc-skills']);
    expect(mc('bard')?.choices.map((c) => c.id)).toEqual(['mc-skills', 'mc-tools']);
    expect(mc('monk')).toMatchObject({ requires: ['dex', 'wis'], requiresAny: false, effects: [] });
    expect(mc('fighter')).toMatchObject({ requires: ['str', 'dex'], requiresAny: true });
  });

  it('Waffenmeisterschaft des Schurken nur Finesse oder Leicht – andere Waffen bleiben mit Hinweis', () => {
    const rogue = classes.find((c) => c.id.endsWith(':rogue'))!;
    const f = rogue.features.find((x) => x.id.endsWith('/weapon-mastery'));
    const choice = f?.rules?.[0]?.rule.choices.find((c) => c.id === 'mastery');
    expect(choice?.from).toMatchObject({ from: 'weapons', mastery: true, properties: ['Finesse', 'Leicht'] });
  });
});

describe('Magische Gegenstände des SRD: Baustein nach dem Werte-Block, wirkt am Bogen', () => {
  const RING = 'srd521-magicItems-ring-of-protection';

  it('Übernahme und Nachtragen setzen den Baustein direkt nach den Werte-Block; Text bleibt, zweiter Lauf leer', () => {
    const page = pageById.get(RING)!;
    const nodes = page.content.content ?? [];
    const at = nodes.findIndex((n) => (n.attrs?.['data'] as BlockData | undefined)?.id === `${RING}-stats`);
    expect((nodes[at + 1]?.attrs?.['data'] as BlockData | undefined)?.id).toBe(`${RING}-rule`);
    const before = old(page);
    const [it] = planRuleBackfill([before], snapshot, structure, 5);
    expect(it?.added).toEqual([`${RING}-rule`]);
    expect(canonical(strip(it!.page.content))).toBe(canonical(before.content));
    expect(planRuleBackfill([it!.page], snapshot, structure, 6)).toEqual([]);
    // Ein eigener Gegenstandsbaustein des Spielleiters wird nie überschrieben oder verdoppelt.
    const own = { ...before, content: { ...before.content, content: [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'eigen', rule: { variant: 'item', needs: 'equipped', base: null, choices: [], effects: [] } } } }, ...(before.content.content ?? [])] } };
    expect(planRuleBackfill([own], snapshot, structure, 6)).toEqual([]);
  });

  it('Ring des Schutzes angelegt und eingestimmt: RK +1; Amulett der Gesundheit: Konstitution 19', () => {
    const e = apply({}, chooseClassChanges({}, 'srd521-classes-fighter'), { [B.abilityBase('dex')]: 12, [B.abilityBase('con')]: 14 });
    const ac = deriveCharacter(lookup, e).values.ac as number;
    const worn = apply(e, { [P.item('r', 'ref')]: RING, [P.item('r', 'name')]: 'Ring des Schutzes', [P.item('r', 'eq')]: true, [P.item('r', 'att')]: true });
    expect(deriveCharacter(lookup, worn).values.ac).toBe(ac + 1);
    const amu = apply(e, { [P.item('a', 'ref')]: 'srd521-magicItems-amulet-of-health', [P.item('a', 'name')]: 'Amulett', [P.item('a', 'eq')]: true, [P.item('a', 'att')]: true });
    expect(deriveCharacter(lookup, amu).abilities.con.total).toBe(19);
  });
});

// ---------------------------------------------------------------- P2: Nutzungen, Aktionen, feste Wirkungen, Merkmalszauber

describe('SRD rechnet mehr: Nutzungen, Aktionsarten, feste Wirkungen und Merkmalszauber', () => {
  const levelsUpTo = (cls: string, to: number): CharChanges[] => Array.from({ length: to - 1 }, (_, i) => ({ [B.level(i + 2)]: { cls, hp: 5 } }));
  const figure = (cls: string, level: number, more: CharChanges = {}): CharEntries => apply({}, chooseClassChanges({}, cls), ...levelsUpTo(cls, level), more);
  const use = (d: ReturnType<typeof deriveCharacter>, id: string) => d.play.uses.find((u) => u.id === id);
  const action = (d: ReturnType<typeof deriveCharacter>, title: string) => d.play.actions.find((a) => a.title === title);

  it('Barbar 14 (Berserker): Vergeltung als Reaktion, Einschüchternde Präsenz einmal je Langer Rast als Bonusaktion, Urwissen als Fertigkeitswahl', () => {
    const BAR = 'srd521-classes-barbarian';
    const d = deriveCharacter(lookup, figure(BAR, 14, { [B.subclass(BAR)]: `${BAR}--path-of-the-berserker` }));
    expect(d.level).toBe(14);
    expect(use(d, 'intimidating-presence')).toMatchObject({ max: 1, rest: 'long' });
    expect(action(d, 'Einschüchternde Präsenz')).toMatchObject({ activation: 'bonus', usesId: 'intimidating-presence' });
    expect(action(d, 'Vergeltung')?.activation).toBe('reaction');
    const primal = choicesAt(d, `${BAR}--primal-knowledge`, 'primal-skill', 3)[0];
    expect(primal?.options.map((o) => o.id).sort()).toEqual(['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival']);
    // Kampfrausch rechnet weiter wie bisher.
    expect(use(d, 'rage')).toMatchObject({ rest: 'long', shortRegain: 1 });
  });

  it('Kleriker 10 (Leben): Göttliche Intervention einmal je Langer Rast, Leben erhalten verbraucht Göttliche Macht, Gesegnete Schläge als Wahl', () => {
    const CLE = 'srd521-classes-cleric';
    const d = deriveCharacter(lookup, figure(CLE, 10, { [B.subclass(CLE)]: `${CLE}--life-domain` }));
    expect(use(d, 'divine-intervention')).toMatchObject({ max: 1, rest: 'long' });
    expect(action(d, 'Göttliche Intervention')).toMatchObject({ activation: 'action', usesId: 'divine-intervention' });
    expect(action(d, 'Leben erhalten')).toMatchObject({ activation: 'action', usesId: 'channel-divinity' });
    expect(use(d, 'channel-divinity')?.max).toBeGreaterThanOrEqual(2);
    const strikes = choicesAt(d, `${CLE}--blessed-strikes`, 'blessed-strikes', 7)[0];
    expect(strikes?.options.map((o) => o.id)).toEqual(['divine-strike', 'potent-spellcasting']);
  });

  it('Druide 10 (Zirkel des Landes): Schutz der Natur gibt Immunität gegen Vergiftet und die Resistenz des gewählten Landes; Nutzungen', () => {
    const DRU = 'srd521-classes-druid';
    const WARD = `${DRU}--circle-of-the-land--natures-ward`;
    let e = figure(DRU, 10, { [B.subclass(DRU)]: `${DRU}--circle-of-the-land` });
    let d = deriveCharacter(lookup, e);
    expect(d.play.defenses).toContainEqual(expect.objectContaining({ kind: 'condition', key: 'poisoned' }));
    expect(d.resist.some((r) => r.damage === 'cold')).toBe(false);
    e = apply(e, { [B.choice(WARD, 'ward', 10)]: ['polares-land'] });
    d = deriveCharacter(lookup, e);
    expect(d.resist).toContainEqual({ damage: 'cold', immune: false });
    expect(use(d, 'natural-recovery')).toMatchObject({ max: 1, rest: 'long' });
    expect(use(d, 'natural-recovery-spell')).toMatchObject({ max: 1, rest: 'long' });
    expect(use(d, 'wild-resurgence')?.max).toBe(1);
    expect(action(d, 'Heiligtum der Natur')).toBeUndefined(); // erst ab Stufe 14
    expect(action(d, 'Wilder Gefährte')).toMatchObject({ activation: 'action', usesId: 'wild-shape' });
  });

  it('Zwerg: Vorteil gegen Vergiftet, Giftresistenz, Steingespür so oft wie der Übungsbonus als Bonusaktion', () => {
    const e = apply({}, chooseClassChanges({}, 'srd521-classes-fighter'), { [B.species]: 'srd521-species-dwarf' });
    const d = deriveCharacter(lookup, e);
    expect(d.play.saveNotes).toContainEqual(expect.objectContaining({ abilities: 'all', text: 'Vorteil gegen den Zustand Vergiftet' }));
    expect(d.resist).toContainEqual({ damage: 'poison', immune: false });
    expect(use(d, 'stonecunning')).toMatchObject({ max: 2, rest: 'long', by: { pb: true } });
    expect(action(d, 'Steingespür')).toMatchObject({ activation: 'bonus', usesId: 'stonecunning' });
  });

  it('Elf (Hochelf) 5: Feenblut, Zauber der 3. und 5. Stufe immer vorbereitet mit je einer Nutzung ohne Platz', () => {
    const WIZ = 'srd521-classes-wizard';
    const e = apply(figure(WIZ, 5), { [B.species]: 'srd521-species-elf' }, { [B.choice('srd521-species-elf', 'lineage', 1)]: ['hochelf'] });
    const d = deriveCharacter(lookup, e);
    expect(d.play.saveNotes).toContainEqual(expect.objectContaining({ text: 'Vorteil gegen den Zustand Bezaubert' }));
    const spell = (slug: string) => d.spells.find((s) => s.page === `srd521-spells-${slug}`);
    expect(spell('detect-magic')?.usesId).toBeDefined();
    expect(spell('misty-step')?.usesId).toBeDefined();
    expect(use(d, 'lineage-3')).toMatchObject({ max: 1, rest: 'long' });
    expect(use(d, 'lineage-5')).toMatchObject({ max: 1, rest: 'long' });
    // Auf Stufe 2 gibt es beides noch nicht.
    const low = deriveCharacter(lookup, apply(figure(WIZ, 2), { [B.species]: 'srd521-species-elf' }, { [B.choice('srd521-species-elf', 'lineage', 1)]: ['hochelf'] }));
    expect(use(low, 'lineage-3')).toBeUndefined();
    expect(low.spells.some((s) => s.page === 'srd521-spells-misty-step')).toBe(false);
  });

  it('Riesische Abstammung: jede Möglichkeit zählt ihre Nutzungen unter eigener Kennung; Talent und Gabe: Eingeweihter der Magie, Schicksal', () => {
    const e = apply({}, chooseClassChanges({}, 'srd521-classes-fighter'), { [B.species]: 'srd521-species-goliath' }, { [B.choice('srd521-species-goliath', 'ancestry', 1)]: ['wolkensprung-wolkenriese'] });
    const d = deriveCharacter(lookup, e);
    expect(use(d, 'giant-cloud')).toMatchObject({ max: 2, by: { pb: true } });
    expect(use(d, 'giant-stone')).toBeUndefined();
    expect(d.play.actions.find((a) => a.usesId === 'giant-cloud')?.activation).toBe('bonus');
    const feat = (slug: string) => {
      const f = entries('feats').find((x) => x.id.endsWith(`:${slug}`));
      return f?.category === 'feats' ? head(f.rules) : undefined;
    };
    const mi = feat('magic-initiate');
    expect(mi?.choices.find((c) => c.id === 'spell')?.from).toMatchObject({ uses: 'magic-initiate' });
    expect(mi?.effects).toContainEqual({ t: 'uses', id: 'magic-initiate', label: 'Ohne Zauberplatz', count: 1, rest: 'long' });
    const fate = feat('boon-of-fate');
    expect(fate?.effects).toContainEqual({ t: 'uses', id: 'improve-fate', label: 'Schicksal verbessern', count: 1, rest: 'short' });
  });

  it('Freigabepaket liefert die neuen Zähler und Aktionen mit (Seiten der Merkmale)', () => {
    const page = lookup.page('srd521-classes-barbarian--path-of-the-berserker--intimidating-presence');
    const effects = page?.rules.flatMap((r) => r.rule.effects) ?? [];
    expect(effects).toContainEqual(expect.objectContaining({ t: 'uses', id: 'intimidating-presence' }));
    expect(effects).toContainEqual(expect.objectContaining({ t: 'action', activation: 'bonus' }));
    const dwarf = lookup.page('srd521-species-dwarf');
    expect(dwarf?.rules.flatMap((r) => r.rule.effects)).toContainEqual(expect.objectContaining({ t: 'uses', id: 'stonecunning' }));
  });
});

describe('Gemerkte frühere Stände (srdSuperseded): Nachtragen ergänzt nur Unbearbeitetes', () => {
  /** SRD-Regelbaustein (Datenstand-Form) zu einem Schlüssel aus srdSuperseded.ts. */
  const srdRuleOf = (key: string): RuleBlock | undefined => {
    const [id, slug] = key.split('#') as [string, string | undefined];
    for (const c of SRD_CATEGORIES)
      for (const e of entries(c)) {
        const all: { id: string; rules?: { rule: RuleBlock; slug?: string }[] }[] = [e, ...(e.category === 'classes' ? [...e.features, ...e.subclasses.flatMap((s) => [s, ...s.features])] : [])];
        const hit = all.find((x) => x.id === id);
        // Gegenstände: Baustein aus Text und Art-Zeile (srdItems), nicht aus dem Datenstand.
        if (hit && e.category === 'magicItems') return srdItemRule(e) ?? undefined;
        if (hit) return hit.rules?.find((r) => r.slug === slug)?.rule;
      }
    return undefined;
  };
  /** Seite mit dem Baustein in einem früheren Stand (wie damals übernommen). */
  const withOld = (key: string, old: { effects: unknown[]; choices: unknown[] }, edit?: (r: Record<string, unknown>) => void): { page: Page; block: string } => {
    const [id, slug] = key.split('#') as [string, string | undefined];
    const pageId = srdPageId(id);
    const block = slug ? `${pageId}-rule-${slug}` : `${pageId}-rule`;
    const srd = srdRuleOf(key)!;
    const rule = srdRuleForPage({ ...srd, effects: old.effects, choices: old.choices } as RuleBlock) as unknown as Record<string, unknown>;
    edit?.(rule);
    const visit = (n: DocNode): DocNode => {
      const data = n.attrs?.['data'] as { kind?: string; id?: string } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === block) return { ...n, attrs: { ...n.attrs, data: { ...data, rule } } };
      return n.content ? { ...n, content: n.content.map(visit) } : n;
    };
    const p = pageById.get(pageId)!;
    // Wie damals übernommen und seitdem nicht angefasst: Prüfsumme passt zum Inhalt.
    const page: Page = { ...p, content: visit(p.content) };
    return { page: page.origin ? { ...page, origin: { ...page.origin, hash: srdPageHash(page) } } : page, block };
  };

  it('ein leerer früherer Stand mit gefülltem Nachfolger: auf einer bearbeiteten Seite bleibt der Baustein leer', () => {
    const key = 'srd-5.2.1:classes:barbarian/path-of-the-berserker/intimidating-presence';
    const states = SRD_SUPERSEDED[key]!;
    expect(states[0]).toEqual({ effects: [], choices: [] });
    const { page, block } = withOld(key, states[0]!);
    // Unberührt seit der Übernahme: wird ergänzt.
    expect(planRuleBackfill([page], snapshot, structure, 9)[0]?.patched).toEqual([block]);
    // Der Spielleiter hat die Seite bearbeitet (z. B. den Baustein selbst geleert): bleibt leer.
    const touched: Page = { ...page, origin: { ...page.origin!, hash: 'anders' } };
    expect(planRuleBackfill([touched], snapshot, structure, 9)[0]?.patched ?? []).not.toContain(block);
    // Ein gefüllter früherer Stand wird auch auf einer bearbeiteten Seite ergänzt.
    const later = withOld(key, states[1]!);
    expect(planRuleBackfill([{ ...later.page, origin: { ...later.page.origin!, hash: 'anders' } }], snapshot, structure, 9)[0]?.patched).toEqual([later.block]);
  });

  it('ein von Hand gelöschter Baustein kommt nicht zurück, ein nie gehabter schon', () => {
    const fresh = [...pageById.values()].find((p) => (p.content.content ?? []).some((n) => (n.attrs?.['data'] as { kind?: string } | undefined)?.kind === 'rule'))!;
    const content = { ...fresh.content, content: (fresh.content.content ?? []).filter((n) => (n.attrs?.['data'] as { kind?: string } | undefined)?.kind !== 'rule') };
    const deleted: Page = { ...fresh, content };
    expect(planRuleBackfill([deleted], snapshot, structure, 9)).toEqual([]);
    const { had, ...origin } = fresh.origin!;
    expect(had?.length).toBeGreaterThan(0);
    const [it] = planRuleBackfill([{ ...deleted, origin }], snapshot, structure, 9);
    expect(it?.added.length).toBeGreaterThan(0);
    expect(planRuleBackfill([{ ...it!.page, content }], snapshot, structure, 10)).toEqual([]);
  });

  it('jeder gemerkte Stand wird ergänzt (genau wie eine neue Übernahme), ein bearbeiteter bleibt; zweiter Lauf ändert nichts', () => {
    const keys = Object.keys(SRD_SUPERSEDED);
    expect(keys.length).toBeGreaterThanOrEqual(60);
    // Alle Fälle in einem Lauf: jede Seite wird für sich geplant, der Aufbau über das ganze SRD geschieht nur einmal.
    const cases = keys.flatMap((key) =>
      SRD_SUPERSEDED[key]!.map((old) => ({
        key,
        ...withOld(key, old),
        // Selbst bearbeitet (eigener Hinweis dazu): bleibt, wie er ist.
        own: withOld(key, old, (r) => {
          r['effects'] = [...(r['effects'] as unknown[]), { t: 'note', text: 'eigener Hinweis' }];
        }).page,
      })),
    );
    const items = planRuleBackfill(cases.map((c) => c.page), snapshot, structure, 9);
    expect(items.map((i) => i.pageId)).toEqual(cases.map((c) => c.page.id));
    cases.forEach(({ key, page, block }, i) => {
      const fresh = canonical(pageById.get(page.id)!.content);
      expect(canonical(page.content), key).not.toBe(fresh);
      expect(items[i]!.patched, key).toEqual([block]);
      expect(canonical(items[i]!.page.content), key).toBe(fresh);
    });
    expect(planRuleBackfill(items.map((i) => i.page), snapshot, structure, 10).map((i) => i.pageId)).toEqual([]);
    expect(planRuleBackfill(cases.map((c) => c.own), snapshot, structure, 9).map((i) => i.pageId)).toEqual([]);
  }, 60_000);

  it('Grundwaffe, die der Datenstand erst später kennt, kommt auf unberührten Seiten dazu', () => {
    const key = 'srd-5.2.1:magicItems:staff-of-withering';
    const srd = srdRuleOf(key)!;
    const { page, block } = withOld(key, { effects: srd.effects, choices: srd.choices }, (r) => {
      r['base'] = null;
    });
    const [it] = planRuleBackfill([page], snapshot, structure, 9);
    expect(it?.patched).toEqual([block]);
    expect(canonical(it?.page.content)).toBe(canonical(pageById.get(page.id)!.content));
    expect(planRuleBackfill([it!.page], snapshot, structure, 10)).toEqual([]);
    expect(planRuleBackfill([{ ...page, origin: { ...page.origin!, hash: 'anders' } }], snapshot, structure, 9)).toEqual([]);
  });

  it('Zauberwirken des Magiers: alte Fassung ohne Zauberbuch bekommt die Wahl, der Stufen-Block die Spalte Zauberbuch', () => {
    const WIZ = 'srd521-classes-wizard';
    const SC = `${WIZ}--spellcasting`;
    const dropBook = (n: DocNode): DocNode => {
      const data = n.attrs?.['data'] as { kind?: string; id?: string; rule?: { choices: { id: string }[] }; levels?: { columns: { id: string }[]; rows: { cells: Record<string, unknown> }[] } } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'rule' && data.id === `${SC}-rule`)
        return { ...n, attrs: { ...n.attrs, data: { ...data, rule: { ...data.rule, choices: data.rule!.choices.filter((c) => c.id !== 'spellbook') } } } };
      if (n.type === 'wwBlock' && data?.kind === 'levels' && data.levels) {
        const levels = JSON.parse(JSON.stringify(data.levels)) as NonNullable<typeof data.levels>;
        levels.columns = levels.columns.filter((c) => c.id !== 'srd521-c-spellbook');
        for (const r of levels.rows) delete r.cells['srd521-c-spellbook'];
        return { ...n, attrs: { ...n.attrs, data: { ...data, levels } } };
      }
      return n.content ? { ...n, content: n.content.map(dropBook) } : n;
    };
    const cls = pageById.get(WIZ)!;
    const sc = pageById.get(SC)!;
    const oldCls = { ...cls, content: dropBook(cls.content) };
    const oldSc = { ...sc, content: dropBook(sc.content) };
    expect(canonical(oldCls.content)).not.toBe(canonical(cls.content));
    const items = planRuleBackfill([oldCls, oldSc], snapshot, structure, 9);
    expect(items.map((i) => i.patched)).toEqual([[`${WIZ}-levels`], [`${SC}-rule`]]);
    expect(canonical(items[0]!.page.content)).toBe(canonical(cls.content));
    expect(canonical(items[1]!.page.content)).toBe(canonical(sc.content));
    expect(planRuleBackfill(items.map((i) => i.page), snapshot, structure, 10)).toEqual([]);
  });
});
