import { describe, expect, it } from 'vitest';
import { isCharPath, mergeEntries, type CharEntries } from './charDoc';
import { stampChanges, type CharChanges } from './sheet';
import {
  actionsView,
  addOwnChanges,
  castChanges,
  castOptions,
  damageRollExpr,
  defaultCast,
  effectAt,
  effectParts,
  quickCast,
  shownCastLevel,
  upcastHint,
  hitRollExpr,
  OWN,
  ownAbilityChanges,
  ownAttackRow,
  ownChanges,
  ownEntries,
  removeOwnChanges,
  spellCandidates,
  spellNotes,
  spellsView,
  castTimeShort,
  spellMeta,
  withOwnTrackers,
  type PlayCtx,
} from './sheetActions';
import { shortRestChanges } from './sheetPlay';
import { EMPTY_PLAY, type AttackRow, type SheetPlay, type SpellRow, type SpellsModel, type Tracker } from './sheetPlay';
import { rulesLookup, type RulesPage } from './rulesPackage';

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}

const CTX: PlayCtx = { mods: { str: 3, dex: 2, con: 1, int: 0, wis: -1, cha: 4 }, pb: 3, level: 5 };

const atk = (name: string, more: Partial<AttackRow> = {}): AttackRow => ({
  itemId: null, page: null, name, kindLabel: 'Nahkampfwaffe', activation: 'action', range: '1,5 m', toHit: '+6', save: null,
  damage: '1W8+3', damageType: 'Hieb', properties: [], mastery: null, masteryPage: null, proficient: true, hints: [], ...more,
});
const tr = (path: string, max: number, used = 0, rest: Tracker['rest'] = 'long'): Tracker => ({ path, label: path, max, used, rest });
const spell = (page: string, level: number, more: Partial<SpellRow> = {}): SpellRow => ({
  page, title: page, level, school: 'Hervorrufung', castingTime: '1 Aktion', activation: 'action', range: '36 m', components: 'V, G',
  duration: 'Unmittelbar', concentration: false, ritual: false, mode: 'prepared', source: 'Magier', toHit: null, save: null, effect: '', uses: null, ...more,
});

function playWith(p: Partial<SheetPlay>): SheetPlay {
  return { ...EMPTY_PLAY, ...p };
}

describe('Würfeln beim Antippen', () => {
  it('Treffer wird W20 + Bonus, Erschöpfung zieht ab; SG ist nicht würfelbar', () => {
    expect(hitRollExpr('+5')).toBe('W20+5');
    expect(hitRollExpr('−1')).toBe('W20-1');
    expect(hitRollExpr('+2', 2)).toBe('W20');
    expect(hitRollExpr('+1', 4)).toBe('W20-3');
    expect(hitRollExpr('SG 13 Ges')).toBeNull();
    expect(hitRollExpr(null)).toBeNull();
  });

  it('Schaden nur mit Würfeln', () => {
    expect(damageRollExpr('1W8+3')).toBe('1W8+3');
    expect(damageRollExpr('2W6 Feuer')).toBe('2W6');
    expect(damageRollExpr('1W8−1')).toBe('1W8−1');
    expect(damageRollExpr('4')).toBeNull();
    expect(damageRollExpr('')).toBeNull();
  });
});

describe('Eigene Einträge von Hand', () => {
  it('Pfade bestehen die Prüfung des Dienstes', () => {
    for (const k of ['kind', 'name', 'text', 'act', 'range', 'abil', 'prof', 'hit', 'dmg', 'dmod', 'lvl', 'school', 'time', 'dur', 'comp', 'conc', 'rit', 'uses', 'rest'] as const) {
      expect(isCharPath(OWN.part('a1B2_c-3', k)), k).toBe(true);
    }
    expect(isCharPath(OWN.uses('a1B2_c-3'))).toBe(true);
  });

  it('Attribut wählen: Übungsbonus und Modifikator kommen beim ersten Mal mit; ausgeschaltet bleibt aus', () => {
    let e = apply({}, addOwnChanges('k1', 'attack', 'Klaue', { dmg: '1W6 stich' }), addOwnChanges('a1', 'action', 'Trick'));
    const own = (id: string) => ownEntries(e).find((o) => o.id === id)!;
    e = apply(e, ownAbilityChanges(own('k1'), 'str'));
    expect(own('k1')).toMatchObject({ ability: 'str', proficient: true, damageMod: true });
    e = apply(e, ownChanges('k1', { prof: false }), ownAbilityChanges(own('k1'), 'dex'));
    expect(own('k1')).toMatchObject({ ability: 'dex', proficient: false, damageMod: true });
    expect(ownAbilityChanges(own('a1'), 'str')).toEqual({ 'own/a1/abil': 'str' });
    expect(ownAttackRow(own('k1'), { mods: { str: 3, dex: 1, con: 0, int: 0, wis: 0, cha: 0 }, pb: 2 } as Parameters<typeof ownAttackRow>[1]).damageType).toBe('Stich');
  });

  it('anlegen, ändern, lesen, entfernen', () => {
    expect(addOwnChanges('x', 'attack', '  ')).toEqual({});
    expect(addOwnChanges('bad id', 'attack', 'Klaue')).toEqual({});
    let e = apply({}, addOwnChanges('k1', 'attack', ' Klaue ', { abil: 'str', prof: true, dmg: '1W6 Hieb', dmod: true, range: '1,5 m' }));
    e = apply(e, addOwnChanges('z1', 'spell', 'Funkenregen', { lvl: 2, time: 'Bonusaktion', hit: 'save-dex', dmg: '2W6 Feuer', conc: true, uses: 2, rest: 'short' }));
    e = apply(e, addOwnChanges('a1', 'action', 'Wachsam', { act: 'reaction', text: 'Erste Zeile\nZweite' }));
    const own = ownEntries(e);
    expect(own.map((o) => o.id)).toEqual(['k1', 'a1', 'z1']);
    const k = own[0]!;
    expect(k).toMatchObject({ kind: 'attack', name: 'Klaue', ability: 'str', proficient: true, activation: 'action', damageMod: true, uses: null });
    const z = own[2]!;
    expect(z).toMatchObject({ level: 2, activation: 'bonus', concentration: true, usesMax: 2, rest: 'short' });
    expect(z.uses).toMatchObject({ path: 'use/_own/z1', max: 2, used: 0, rest: 'short' });
    expect(own[1]!.activation).toBe('reaction');

    // Leere Texte und false werden gelöscht, Zahlen begrenzt, leerer Name bleibt stehen.
    expect(ownChanges('k1', { range: '  ', prof: false, lvl: 12, uses: '0', name: '' })).toEqual({ 'own/k1/range': null, 'own/k1/prof': null, 'own/k1/lvl': 9, 'own/k1/uses': null });
    expect(ownChanges('k1', { abil: 'xyz', act: 'bonus', rest: 'nie' })).toEqual({ 'own/k1/abil': null, 'own/k1/act': 'bonus', 'own/k1/rest': null });

    e = apply(e, { [OWN.uses('z1')]: 1 });
    const rm = removeOwnChanges(e, 'z1');
    expect(rm['use/_own/z1']).toBeNull();
    expect(rm['own/z1/kind']).toBeNull();
    expect(Object.keys(rm).every((p) => p.includes('z1'))).toBe(true);
    e = apply(e, rm);
    expect(ownEntries(e).map((o) => o.id)).toEqual(['k1', 'a1']);
  });
});

describe('Reiter Aktionen', () => {
  const play = playWith({
    combat: {
      attacksPerAction: 2,
      attacks: [atk('Langschwert'), atk('Feuerpfeil', { activation: 'bonus', kindLabel: 'Zaubertrick', toHit: '+7' })],
      actions: [
        { page: 'f-rage', title: 'Kampfrausch', activation: 'bonus', source: 'Barbar', uses: tr('use/f/rage', 3, 1) },
        { page: 'f-wind', title: 'Zweiter Atem', activation: 'bonus', source: 'Kämpfer', uses: null },
        { page: 'r-dash', title: 'Spurt', activation: 'action', source: '', uses: null },
        { page: 'r-opp', title: 'Gelegenheitsangriff', activation: 'reaction', source: '', uses: null },
      ],
    },
  });
  let e = apply({}, addOwnChanges('k1', 'attack', 'Klaue', { abil: 'str', prof: true, dmg: '1W6 Hieb', dmod: true, uses: 1 }));
  e = apply(e, addOwnChanges('a1', 'action', 'Wachsam', { act: 'reaction' }));
  const own = ownEntries(e);

  it('Alle: Abschnitte je Aktivierung, eigene Angriffe gerechnet', () => {
    const v = actionsView(play, own, CTX, 'all');
    expect(v.attacksPerAction).toBe(2);
    expect(v.sections.map((s) => s.activation)).toEqual(['action', 'bonus', 'reaction']);
    const action = v.sections[0]!;
    expect(action.attacks.map((a) => a.row.name)).toEqual(['Langschwert', 'Klaue']);
    expect(action.attacks[1]!.row).toMatchObject({ toHit: '+6', damage: '1W6+3', damageType: 'Hieb', kindLabel: 'Eigener Angriff' });
    expect(action.attacks[1]!.index).toBeNull();
    expect(action.attacks[0]!.index).toBe(0);
    expect(action.basic.map((b) => b.title)).toEqual(['Spurt']);
    expect(v.sections[1]!.attacks.map((a) => a.row.name)).toEqual(['Feuerpfeil']);
    expect(v.sections[1]!.rows.map((r) => r.title)).toEqual(['Kampfrausch', 'Zweiter Atem']);
    expect(v.sections[2]!.rows.map((r) => r.title)).toEqual(['Wachsam']);
    expect(v.sections[2]!.rows[0]!.meta).toBe('von Hand');
    expect(v.sections[1]!.rows[0]!.meta).toBe('Barbar');
    expect(v.sections[2]!.basic.map((r) => r.title)).toEqual(['Gelegenheitsangriff']);
  });

  it('Filter Angriff, Bonusaktion, Begrenzt', () => {
    const a = actionsView(play, own, CTX, 'attack');
    expect(a.sections.flatMap((s) => s.attacks.map((x) => x.row.name))).toEqual(['Langschwert', 'Klaue', 'Feuerpfeil']);
    expect(a.sections.every((s) => s.rows.length === 0 && s.basic.length === 0)).toBe(true);
    const b = actionsView(play, own, CTX, 'bonus');
    expect(b.sections.map((s) => s.activation)).toEqual(['bonus']);
    const l = actionsView(play, own, CTX, 'limited');
    expect(l.sections.flatMap((s) => s.rows.map((r) => r.title))).toEqual(['Klaue', 'Kampfrausch']);
    expect(actionsView(playWith({}), [], CTX, 'other').empty).toBe(true);
  });

  it('eigener Angriff ohne Attribut: Text als Treffer bzw. SG', () => {
    const e2 = apply({}, addOwnChanges('b1', 'attack', 'Atem', { hit: 'SG 14 Kon', dmg: '4W6 Feuer' }), addOwnChanges('b2', 'attack', 'Stachel', { hit: '+4', dmg: '1W4' }));
    const v = actionsView(playWith({}), ownEntries(e2), CTX, 'attack');
    const rows = v.sections[0]!.attacks.map((a) => a.row);
    expect(rows.find((r) => r.name === 'Atem')).toMatchObject({ toHit: null, save: 'SG 14 Kon', damage: '4W6', damageType: 'Feuer' });
    expect(rows.find((r) => r.name === 'Stachel')).toMatchObject({ toHit: '+4', damage: '1W4' });
  });
});

describe('Reiter Zauber', () => {
  const model: SpellsModel = {
    casting: [{ classPage: 'c-wiz', title: 'Magier', ability: 'int', mod: '+3', attack: '+6', dc: '14' }],
    levels: [
      { level: 0, spells: [spell('Feuerpfeil', 0, { toHit: '+6', effect: '2W10 Feuer' })], slots: null },
      { level: 1, spells: [spell('Magisches Geschoss', 1), spell('Alarm', 1, { ritual: true, castingTime: '1 Minute', activation: 'other' })], slots: tr('slot/1', 4, 1) },
      { level: 2, spells: [], slots: tr('slot/2', 3, 3) },
      { level: 3, spells: [spell('Feuerball', 3, { save: 'SG 14 Ges', effect: '8W6 Feuer', school: 'Hervorrufung' })], slots: tr('slot/3', 2) },
    ],
    pact: tr('slot/pact', 2, 0, 'short'),
    pactLevel: 3,
    hints: [],
  };
  const e = apply({}, addOwnChanges('z1', 'spell', 'Funkenregen', { lvl: 2, hit: 'save-dex', dmg: '2W6 Feuer' }), addOwnChanges('z2', 'spell', 'Lichtstrahl', { lvl: 1, hit: 'atk', abil: 'cha' }));
  const own = ownEntries(e);

  it('Gruppen je Grad mit Plätzen, Paktmagie am Grad, eigene Zauber gerechnet', () => {
    const v = spellsView(model, own, CTX, { query: '', level: 'all' });
    expect(v.levels).toEqual([0, 1, 2, 3]);
    expect(v.total).toBe(6);
    expect(v.groups.find((g) => g.level === 3)?.pact?.path).toBe('slot/pact');
    const two = v.groups.find((g) => g.level === 2)!;
    expect(two.spells[0]!.row).toMatchObject({ title: 'Funkenregen', save: 'SG 14 Ges', effect: '2W6 Feuer', mode: 'own' });
    const one = v.groups.find((g) => g.level === 1)!;
    expect(one.spells.map((s) => s.row.title)).toEqual(['Alarm', 'Lichtstrahl', 'Magisches Geschoss']);
    expect(one.spells[1]!.row.toHit).toBe('+7');
  });

  it('Suche und Gradfilter', () => {
    expect(spellsView(model, own, CTX, { query: 'feuer', level: 'all' }).groups.flatMap((g) => g.spells.map((s) => s.row.title))).toEqual(['Feuerpfeil', 'Feuerball']);
    const v = spellsView(model, own, CTX, { query: '', level: 2 });
    expect(v.groups.map((g) => g.level)).toEqual([2]);
    expect(v.shown).toBe(1);
    expect(spellsView(model, own, CTX, { query: 'nichts', level: 'all' }).groups).toEqual([]);
  });

  it('Wirken: Gradwahl ab dem Grad, Paktmagie, Ritual; ohne freien Platz bleibt es möglich', () => {
    const geschoss = model.levels[1]!.spells[0]!;
    const opts = castOptions(model, geschoss);
    // Paktmagie kommt mit der Kurzen Rast zurück: bei gleichem Grad steht sie vor dem Zauberplatz.
    expect(opts.map((o) => o.key)).toEqual(['slot1', 'slot2', 'pact', 'slot3']);
    expect(opts.find((o) => o.key === 'slot2')?.free).toBe(0);
    expect(defaultCast(opts)?.key).toBe('slot1');
    expect(castChanges(opts[0]!)).toEqual({ 'slot/1': 2 });
    expect(castChanges(opts[1]!)).toEqual({ 'slot/2': 4 });
    expect(castOptions(model, model.levels[0]!.spells[0]!).map((o) => o.key)).toEqual(['free']);
    expect(castChanges(castOptions(model, model.levels[0]!.spells[0]!)[0]!)).toEqual({});
    const alarm = model.levels[1]!.spells[1]!;
    expect(castOptions(model, alarm).map((o) => o.key)).toContain('ritual');
    expect(castOptions(model, spell('Wunsch', 9))).toEqual([]);
    const withUses = spell('Nebelschritt', 2, { uses: tr('use/f/mist', 1) });
    expect(castOptions(model, withUses)[0]).toMatchObject({ key: 'uses', free: 1 });
  });

  it('Höherer Grad: Wirkung folgt der Wahl, nach dem Verbrauch bleibt der verbrauchte Grad (WW-03)', () => {
    const slots: SpellsModel['levels'] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => ({ level: g, spells: [], slots: tr(`slot/${g}`, 1, g === 9 ? 1 : 0) }));
    const upcast: Record<number, string> = {};
    for (let g = 2; g <= 9; g++) upcast[g] = `Heilung ${2 * g}W8+2`;
    const heal = spell('Lindernde Hand', 1, { effect: 'Heilung 2W8+2', upcast });
    const druid: SpellsModel = { ...model, levels: slots, pact: null, pactLevel: 0 };
    const opts = castOptions(druid, heal);
    // Grad 9 gewählt und verbraucht (1/1): die Wahl bleibt, gewürfelt wird mit 18W8+2.
    expect(opts.find((o) => o.key === 'slot9')?.free).toBe(0);
    const lv = shownCastLevel(opts, 'slot9', 9, heal.level);
    expect(lv).toBe(9);
    expect(effectAt(heal, lv)).toBe('Heilung 18W8+2');
    expect(damageRollExpr(effectParts(effectAt(heal, lv)).dice)).toBe('18W8+2');
    expect(effectAt(heal, 2)).toBe('Heilung 4W8+2');
    expect(effectAt(heal, 1)).toBe('Heilung 2W8+2');
    // Ohne Wahl: Vorschau auf dem ersten freien Platz; nach dem Wirken bleibt der Grad, auch wenn er jetzt 0 frei hat.
    expect(shownCastLevel(opts, null, null, 1)).toBe(1);
    const after = castOptions({ ...druid, levels: slots.map((l) => (l.level === 1 ? { ...l, slots: tr('slot/1', 1, 1) } : l)) }, heal);
    expect(shownCastLevel(after, null, null, 1)).toBe(2);
    expect(shownCastLevel(after, 'slot1', 1, 1)).toBe(1);
    // Paktmagie, Ritual und eigene Nutzung
    const pact = castOptions({ ...druid, levels: [], pact: tr('slot/pact', 2), pactLevel: 5 }, heal);
    expect(shownCastLevel(pact, 'pact', null, 1)).toBe(5);
    expect(effectAt(heal, 5)).toBe('Heilung 10W8+2');
    const rit = spell('Wächterlicht', 1, { ritual: true });
    expect(shownCastLevel(castOptions(druid, rit), 'ritual', null, 1)).toBe(1);
    const own = spell('Nebelschritt', 2, { uses: tr('use/f/mist', 1) });
    expect(shownCastLevel(castOptions(druid, own), 'uses', null, 2)).toBe(2);
    // Ohne Würfel je Grad: Grundwirkung und Hinweis nur mit upcastNote
    const missile = spell('Funkenhagel', 1, { effect: '1W4+1 Energie', upcastNote: true });
    expect(effectAt(missile, 4)).toBe('1W4+1 Energie');
    expect(upcastHint(missile, 4)).toBe(true);
    expect(upcastHint(missile, 1)).toBe(false);
    expect(upcastHint(heal, 9)).toBe(false);
  });

  it('Wirken in der Liste: erste freie Möglichkeit, sonst keine (Zaubertrick, nichts frei)', () => {
    const geschoss = model.levels[1]!.spells[0]!;
    expect(quickCast(model, geschoss)?.key).toBe('slot1');
    expect(quickCast(model, model.levels[0]!.spells[0]!)).toBeNull();
    expect(quickCast(model, spell('Wunsch', 9))).toBeNull();
    expect(quickCast(model, spell('Nebelschritt', 2, { uses: tr('use/f/mist', 1) }))?.key).toBe('uses');
  });

  it('Hinweise und Zeit kurz', () => {
    expect(spellNotes(spell('x', 1, { duration: 'Konzentration, bis zu 1 Minute', concentration: true, ritual: true, components: 'V' }))).toEqual(['Konzentration, bis zu 1 Minute', 'Ritual', 'V']);
    expect(spellNotes(spell('x', 3, { duration: 'Unmittelbar', components: 'V, G, M (eine Kugel aus Pech)' }))).toEqual(['Unmittelbar', 'V, G, M']);
    expect(spellMeta(spell('x', 1, { mode: 'own', source: 'von Hand' }))).toBe('von Hand');
    expect(spellMeta(spell('x', 1, { mode: 'always', source: 'Lichtdomäne' }))).toBe('immer vorbereitet · Lichtdomäne');
    expect(spellMeta(spell('x', 1))).toBe('Magier');
    expect(castTimeShort(spell('x', 1, { castingTime: '1 Minute', activation: 'other' }))).toBe('1 Minute');
    expect(castTimeShort(spell('x', 1, { castingTime: 'Reaktion, die du ausführst …', activation: 'reaction' }))).toBe('Reaktion');
  });

  it('Zauber aus dem Regelwerk dazunehmen: Suche ohne Vorhandene', () => {
    const page = (id: string, title: string, level: number): RulesPage => ({ id, title, icon: '', parentId: null, order: 0, area: 'rules', kindIds: [], rules: [], levels: null, spell: { level, classes: [] } });
    const rules = rulesLookup([page('s1', 'Feuerball', 3), page('s2', 'Feuerpfeil', 0), page('s3', 'Schild', 1), { ...page('x', 'Feuerstein', 0), spell: undefined }]);
    expect(spellCandidates(rules, 'feuer', new Set(['s1'])).map((p) => p.id)).toEqual(['s2']);
    expect(spellCandidates(rules, 'f', new Set())).toEqual([]);
    expect(spellCandidates(null, 'feuer', new Set())).toEqual([]);
  });
});

describe('Wirkung in Würfel und Art', () => {
  it('Schaden und Heilung', async () => {
    const { effectParts } = await import('./sheetActions');
    expect(effectParts('3W6 Feuer')).toEqual({ dice: '3W6', type: 'Feuer' });
    expect(effectParts('Heilung 1W8+3')).toEqual({ dice: '1W8+3', type: 'Heilung' });
    expect(effectParts('Licht')).toEqual({ dice: '', type: 'Licht' });
  });
});

describe('withOwnTrackers', () => {
  it('nimmt Nutzungen eigener Einträge in die Rasten auf', () => {
    let e: CharEntries = {};
    e = apply(e, addOwnChanges('k1', 'action', 'Kampfschrei', { uses: 2, rest: 'short' }), { [OWN.uses('k1')]: 2 });
    const play: SheetPlay = withOwnTrackers({ ...EMPTY_PLAY, trackers: [tr('use/x/a', 1, 1, 'short')] }, ownEntries(e));
    expect(play.trackers.map((t) => t.path)).toEqual(['use/x/a', OWN.uses('k1')]);
    const c = shortRestChanges({ hp: null, conMod: 0, spend: [], play });
    expect(c[OWN.uses('k1')]).toBeNull();
    expect(c['use/x/a']).toBeNull();
    expect(withOwnTrackers(EMPTY_PLAY, [])).toBe(EMPTY_PLAY);
  });
});
