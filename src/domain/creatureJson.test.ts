import { describe, expect, it } from 'vitest';
import { readCreatures, type CreatureDraft } from './creatureJson';
import { creatureContent, creatureFormFrom, creatureFormOf, planCreatures } from './creaturePage';
import { plainText } from './links';
import { newPage } from './pages';
import type { SrdStructure } from './srdFormat';
import { frameOutline } from './statblock';
import { buildTree } from './tree';

const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0] as SrdStructure;
const form = creatureFormFrom(structure)!;
const one = (x: unknown): CreatureDraft => {
  const r = readCreatures(JSON.stringify(x));
  expect(r.problem).toBeNull();
  expect(r.creatures).toHaveLength(1);
  return r.creatures[0]!;
};
const text = (c: CreatureDraft): string => plainText(creatureContent(c, form, 'x'));

describe('Statblocks aus JSON', () => {
  it('Homebrew-Sammlung mit Auszeichnungen', () => {
    const c = one({
      _meta: { sources: [] },
      monster: [{
        name: 'Moorwurm', source: 'Eigenes', page: 3, size: ['L'], type: { type: 'dragon', tags: ['sumpf'] }, alignment: ['C', 'E'], ac: [{ ac: 15, from: ['natural armor'] }],
        hp: { average: 52, formula: '7d10 + 14' }, speed: { walk: 30, fly: { number: 60, condition: '(hover)' }, canHover: true }, str: 18, dex: 10, con: 14, int: 3, wis: 12, cha: 6,
        save: { con: '+5' }, skill: { perception: '+4', 'sleight of hand': '+2' }, senses: ['darkvision 60 ft.'], passive: 14, resist: ['fire', { resist: ['slashing', 'piercing'], note: 'from nonmagical attacks', cond: true }],
        immune: ['poison'], conditionImmune: ['poisoned'], cr: { cr: '5', lair: '6' }, languages: ['Common'],
        trait: [{ name: 'Schleim', entries: ['Erster {@b Satz}.', { type: 'list', items: ['eins', { type: 'item', name: 'Zwei', entry: 'zwei' }] }] }],
        action: [{ name: 'Biss {@recharge 5}', entries: ['{@atk mw} {@hit 7} to hit. {@h}11 ({@damage 2d6 + 4}) piercing, {@dc 13}, {@condition prone||liegend}.'] }],
        legendaryActions: 2, legendary: [{ name: 'Zuck', entries: ['Er zuckt.'] }],
        spellcasting: [{ name: 'Spellcasting', headerEntries: ['Zaubert.'], will: ['{@spell light}'], daily: { '1e': ['{@spell fog cloud|phb}'], 3: ['{@spell gust}'] }, displayAs: 'action' }],
        hasFluff: true, wunderlich: 'x',
      }],
    });
    expect(c.values).toMatchObject({
      size: 'Groß', type: 'Drache (sumpf)', alignment: 'chaotisch böse', ac: 15, hp: 52, 'hit-dice': '7W10+14', speed: '30 ft., Fliegen 60 ft. (schweben)', str: 18, 'con-save': 5,
      skills: 'Wahrnehmung +4, Fingerfertigkeit +2', senses: 'Dunkelsicht 60 ft.; Passive Wahrnehmung 14', immunities: 'Gift; Vergiftet', cr: '5', xp: 1800, 'xp-lair': 2300,
      resistances: 'Feuer; Hieb, Stich from nonmagical attacks',
    });
    expect(c.typeKey).toBe('dragon');
    const t = text(c);
    expect(t).toContain('Schleim: Erster Satz.');
    expect(t).toContain('Zwei: zwei');
    expect(t).toContain('Biss (Recharge 5–6): Melee Weapon Attack: +7 to hit. Hit: 11 (2d6 + 4) piercing, DC 13, liegend.');
    expect(t).toContain('3/Day: gust');
    expect(t).toContain('1/Day Each: fog cloud');
    expect(t).toContain('Anwendungen legendärer Aktionen: 2.');
    expect(t).toContain('RK: 15 (natural armor)');
    expect(t).toContain('Quelle: Eigenes, S. 3');
    expect(t).not.toMatch(/[{}@]/);
    expect(c.hints).toEqual(['Nicht übernommen: wunderlich']);
  });

  it('Open5e in beiden Fassungen und die 5e-API', () => {
    const v1 = one({
      slug: 'a', name: 'A', size: 'Medium', type: 'humanoid', subtype: 'elf', alignment: 'lawful evil', armor_class: 13, armor_desc: 'leather', hit_points: 9, hit_dice: '2d8', speed: { walk: 30 },
      strength: 10, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, dexterity_save: 4, wisdom_save: null, perception: 2, skills: { stealth: 4 }, damage_immunities: '', condition_immunities: 'charmed, prone',
      senses: 'darkvision 60 ft., passive Perception 12', languages: 'Common', challenge_rating: '1/4', actions: [{ name: 'Stich', desc: 'Sticht.' }], bonus_actions: null, reactions: '', legendary_desc: '', legendary_actions: '', special_abilities: [{ name: 'Leise', desc: 'Ist leise.' }],
    });
    expect(v1.values).toMatchObject({ type: 'Humanoide (elf)', alignment: 'rechtschaffen böse', 'dex-save': 4, skills: 'Heimlichkeit +4', cr: '1/4', xp: 50, immunities: 'Bezaubert, Liegend', senses: 'Dunkelsicht 60 ft., Passive Wahrnehmung 12' });
    expect(Object.keys(v1.sections)).toEqual(['traits', 'actions']);
    expect(v1.hints).toEqual([]);

    const v2 = one({
      key: 'b', name: 'B', size: { name: 'Small', key: 'small' }, type: { name: 'Fiend', key: 'fiend' }, alignment: 'unaligned', armor_class: 12, armor_detail: '', hit_points: 7, hit_dice: '2d6', speed: { walk: 20, unit: 'feet', fly: 40, hover: false },
      ability_scores: { strength: 6, dexterity: 15, constitution: 10, intelligence: 8, wisdom: 9, charisma: 7 }, saving_throws: { dexterity: 4 }, skill_bonuses: { stealth: 4 }, resistances_and_immunities: { damage_immunities: ['fire'], condition_immunities: ['charmed'] },
      languages: { as_string: 'Infernal', data: [] }, challenge_rating_decimal: '1.000', challenge_rating_text: '1', challenge_rating: 1, darkvision_range: 60, passive_perception: 9, modifiers: {},
      actions: [{ name: 'Kratzen', desc: 'K.', action_type: 'ACTION', usage_limits: { type: 'PER_DAY', param: 3 } }, { name: 'Weg', desc: 'W.', action_type: 'REACTION', usage_limits: null }], traits: [{ name: 'T', desc: 'D.' }],
    });
    expect(v2.values).toMatchObject({ size: 'Klein', type: 'Unhold', str: 6, 'dex-save': 4, speed: '20 ft., Fliegen 40 ft.', immunities: 'Feuer; Bezaubert', languages: 'Infernal', cr: '1', senses: 'Dunkelsicht 60 ft.; Passive Wahrnehmung 9' });
    expect(v2.hints).toEqual([]);
    expect(v2.sections.actions!.map((a) => a.name)).toEqual(['Kratzen (3/Day)']);
    expect(v2.sections.reactions!.map((a) => a.name)).toEqual(['Weg']);

    const api = one({
      index: 'c', name: 'C', size: 'Huge', type: 'giant', alignment: 'neutral', armor_class: [{ type: 'natural', value: 17 }], hit_points: 100, hit_dice: '8d12', hit_points_roll: '8d12+48', speed: { walk: '40 ft.', burrow: '10 ft.' },
      strength: 20, dexterity: 8, constitution: 22, intelligence: 5, wisdom: 10, charisma: 6, proficiencies: [{ value: 9, proficiency: { name: 'Saving Throw: CON' } }, { value: 3, proficiency: { name: 'Skill: Perception' } }],
      damage_resistances: ['cold'], condition_immunities: [{ index: 'charmed', name: 'Charmed' }], senses: { darkvision: '60 ft.', passive_perception: 13 }, languages: 'Giant', challenge_rating: 0.5, xp: 101,
      special_abilities: [{ name: 'R', desc: 'r', usage: { type: 'recharge on roll', dice: '1d6', min_value: 5 } }],
    });
    expect(api.values).toMatchObject({ ac: 17, 'hit-dice': '8W12+48', 'con-save': 9, skills: 'Wahrnehmung +3', cr: '1/2', xp: 101, speed: '40 ft., Graben 10 ft.', immunities: 'Bezaubert' });
    expect(api.sections.traits![0]!.name).toBe('R (Recharge 5–6)');
  });

  it('Improved Initiative, auch als gesicherte Sammlung mit Text im Text', () => {
    const c = { Name: 'D', Type: 'Medium humanoid (any race), any alignment', HP: { Value: 11, Notes: '(2d8+2)' }, AC: { Value: 12, Notes: '' }, Speed: ['30 ft.'], Abilities: { Str: 11, Dex: 12, Con: 12, Int: 10, Wis: 10, Cha: 10 }, Saves: [{ Name: 'Dex', Modifier: 3 }], Skills: [], Senses: ['passive Perception 10'], Languages: ['Common'], Challenge: '1/8', Traits: [], Actions: [{ Name: 'Hieb', Content: 'Zeile eins.\nZeile zwei.', Usage: '' }] };
    const got = one({ 'Creatures.x': JSON.stringify(c), Settings: '{"a":1}' });
    expect(got.values).toMatchObject({ size: 'Mittelgroß', type: 'Humanoide (any race)', alignment: 'jede Gesinnung', hp: 11, 'hit-dice': '2W8+2', 'dex-save': 3, cr: '1/8' });
    expect(got.sections.actions![0]!.body).toHaveLength(2);
  });

  it('Tetra-Cube: Rettungswürfe, TP und RK werden gerechnet', () => {
    const c = one({ name: 'E', size: 'large', type: 'beast', tag: '', alignment: 'unaligned', hitDice: 4, armorName: 'natural armor', natArmorBonus: 3, shieldBonus: 0, speed: '30', flySpeed: '0', swimSpeed: '20', burrowSpeed: '0', climbSpeed: '0', strPoints: 16, dexPoints: 14, conPoints: 14, intPoints: 2, wisPoints: 10, chaPoints: 5, darkvision: '60', sthrows: [{ name: 'dex', order: 1 }], skills: [{ name: 'perception', stat: 'wis', note: ' (ex)' }], damagetypes: [{ name: 'cold', note: ' (Resistant)', type: 'r' }], conditions: [], languages: [], cr: '2', isLegendary: false, legendariesDescription: 'unnütz', abilities: [{ name: 'F', desc: 'f' }], actions: [], reactions: [], legendaries: [] });
    expect(c.values).toMatchObject({ ac: 15, hp: 30, 'hit-dice': '4W10+8', 'dex-save': 4, skills: 'Wahrnehmung +4', resistances: 'Kälte', senses: 'Dunkelsicht 60 ft.; Passive Wahrnehmung 14', speed: '30 ft., Schwimmen 20 ft.' });
    expect(c.sections.legendary).toBeUndefined();
    expect(c.sections.traits![0]!.name).toBe('F');
  });

  it('Foundry: Gegenstände werden Merkmale und Aktionen', () => {
    const c = one({
      name: 'G', type: 'npc', system: { abilities: Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((a) => [a, { value: 12, proficient: a === 'wis' ? 1 : 0 }])), attributes: { ac: { flat: 14 }, hp: { max: 20, formula: '3d8 + 6' }, movement: { walk: 30, fly: 0, units: 'ft', hover: false }, senses: { darkvision: 60, units: 'ft' } }, details: { cr: 1, type: { value: 'undead', subtype: '' }, alignment: 'Neutral Evil', biography: { value: '<p>Alt &amp; grau.</p>' } }, traits: { size: 'med', di: { value: ['poison'], custom: '' }, dr: { value: [] }, dv: { value: [] }, ci: { value: ['poisoned'] }, languages: { value: ['common'], custom: '' } }, skills: { ste: { value: 1 } } },
      items: [{ name: 'Kralle', type: 'weapon', system: { description: { value: '<p><strong>Trifft</strong> &Reference[prone] [[/damage 1d6 type=slashing]].</p>' }, activation: { type: 'action' } } }, { name: 'Starr', type: 'feat', system: { description: { value: '<p>Eins.</p><p>Zwei.</p>' }, activation: { type: '' } } }],
    });
    expect(c.values).toMatchObject({ size: 'Mittelgroß', type: 'Untoter', alignment: 'neutral böse', ac: 14, hp: 20, 'wis-save': 3, skills: 'Heimlichkeit +3', immunities: 'Gift; Vergiftet', speed: '30 ft.', senses: 'Dunkelsicht 60 ft.' });
    expect(text(c)).toContain('Kralle: Trifft prone 1d6.');
    expect(text(c)).toContain('Alt & grau.');
    expect(c.sections.traits![0]!.body).toHaveLength(2);
  });

  it('eigene deutsche Datei und Fantasy Statblocks', () => {
    const c = one({ Name: 'H', Größe: 'Groß', Typ: 'Untoter', Gesinnung: 'neutral böse', RK: 14, TP: '45 (6W10+12)', Bewegungsrate: '9 m, Fliegen 12 m', Stärke: 18, Geschicklichkeit: 12, Konstitution: 14, Intelligenz: 6, Weisheit: 10, Charisma: 8, Rettungswürfe: 'Kon +4, Weisheit +2', Fertigkeiten: 'Wahrnehmung +2', Immunitäten: 'Gift; Vergiftet', Sinne: 'Dunkelsicht 18 m', Sprachen: 'keine', HG: '3', Merkmale: { Zäh: 'Steht wieder auf.' }, Aktionen: [{ Name: 'Hieb', Beschreibung: '*Treffer:* 10 (2W6+3) Hiebschaden.' }] });
    expect(c.values).toMatchObject({ type: 'Untoter', hp: 45, 'hit-dice': '6W10+12', speed: '9 m, Fliegen 12 m', 'con-save': 4, 'wis-save': 2, skills: 'Wahrnehmung +2', immunities: 'Gift; Vergiftet', xp: 700 });
    expect(c.typeKey).toBe('undead');
    expect(c.hints).toEqual([]);
    const f = one([{ name: 'I', size: 'Tiny', type: 'ooze', ac: 8, hp: 3, hit_dice: '1d4+1', speed: '10 ft.', stats: [3, 6, 12, 1, 6, 2], saves: [{ constitution: 3 }], skillsaves: [{ stealth: 2 }], cr: 0, traits: [{ name: 'X', desc: 'x' }] }]);
    expect(f.values).toMatchObject({ size: 'Winzig', type: 'Schlick', con: 12, 'con-save': 3, skills: 'Heimlichkeit +2', cr: '0', xp: 10 });
  });

  it('nennt, was nicht geht', () => {
    expect(readCreatures('{oh').problem).toMatch(/^kein gültiges JSON/);
    expect(readCreatures('{"name":"Nur ein Name"}').problem).toBe('kein Statblock darin gefunden');
    expect(readCreatures('[{"name":"Seil","desc":"Lang","cost":1}]').creatures).toEqual([]);
  });

  it('wird eine Seite wie aus dem SRD: gebunden an die Feldliste, unter ihrem Typ', () => {
    const stats = { title: 'Wesen (5E)', define: true as const, def: null, fields: form.fields, values: {}, layout: form.layout! };
    const rules = { ...newPage({ id: 'listen', parentId: null, order: 0, now: 1, area: 'rules' }), content: { type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { id: 'srd521-fs-creature', kind: 'stats', stats } } }] } };
    const group = newPage({ id: 'srd521-group-creatures-undead', parentId: null, order: 0, now: 1, title: 'Untote', area: 'bestiary' });
    const bound = creatureFormOf([rules])!;
    expect(bound.def).toEqual({ page: 'listen', key: 'srd521-fs-creature' });
    const c = one({ name: 'J', type: 'undead', ac: 10, hp: 1, dex: 14, dexterity_save: 2, wis: 10, wisdom_save: 4, actions: [{ name: 'Eins', desc: 'e' }, { name: 'Zwei', desc: 'z' }] });
    const [page] = planCreatures([c], bound, buildTree([rules, group]), () => 'neu', 5);
    expect(page).toMatchObject({ id: 'neu', title: 'J', parentId: 'srd521-group-creatures-undead', area: 'bestiary', order: 0 });
    const frame = page!.content.content![0]!;
    const data = (frame.content![0]!.attrs as { data: { stats: { values: Record<string, unknown>; layout?: unknown } } }).data;
    expect(data.stats.values['srd521-f-hp']).toEqual({ cur: 1, max: 1 });
    // Entspricht der Rettungswurf dem Mod, folgt er ihm; nur der geübte bleibt eingetragen.
    expect(data.stats.values['srd521-f-dex-save']).toBeUndefined();
    expect(data.stats.values['srd521-f-wis-save']).toBe(4);
    expect(data.stats.layout).toBeUndefined();
    expect(frameOutline(frame, bound.layout!.sections)).toHaveLength(1);
  });
});
