/**
 * Kampf und Klassenmerkmale am Bogen mit dem echten SRD-Schnappschuss: natürliche 1 neu würfeln, zweite Waffe, zweihändig,
 * Geschosse, Raffinierter Schlag, Betäubender Schlag, Auffüllen bei der Initiative, bei 0 TP stehen bleiben, Odemwaffe,
 * Startwaffen, Erschöpfung nach der Kurzen Rast.
 */
import { describe, expect, it } from 'vitest';
import { ammoFits, ammoInfo, ammoOf, ammoText, weaponAmmo } from './ammo';
import { B } from './build';
import { choiceChanges, deriveCharacter, equipChanges, sheetDerived, type Derived } from './character';
import { mergeEntries, P, viewOf, type CharEntries } from './charDoc';
import { withRuleHpFollow } from './levelUp';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveEffect, type Effect } from './ruleBlocks';
import { effectText, emptyEffect } from './ruleForm';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesPage } from './rulesPackage';
import { damageChanges, deathSaveRollChanges, healChanges, sheetModel, stampChanges, type CharChanges, type SheetModel } from './sheet';
import { actionsView, castChanges, castOptions, playCtx } from './sheetActions';
import { parseDice, rerollD20, rollD20, settledChanges, sheetPlay, shortRestChanges, zeroHpChanges, zeroHpNow, zeroHpText, type AttackRow, type SheetPlay } from './sheetPlay';
import { fillChanges, initiativeOffers, optionUsePlan } from './sheetResources';
import { shortRestPreview } from './sheetTop';
import { startRunChanges } from './running';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const PAGES: RulesPage[] = reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(planSrdImport(snapshot, structure, [], [], 1000).pages, { now: 0 }).index)))!.pages;
const SRD = rulesLookup(PAGES);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const id = (area: string) => (k: string) => srdPageId(`srd-5.2.1:${area}:${k}`);
const cls = id('classes');
const spell = id('spells');
const gear = id('equipment');

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);

type Scores = Partial<Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>>;
/** Figur aus Klassen („monk: 5“), Attributen und Wahlen (Kennung der Wahl → gewählt, der Reihe nach verteilt). */
function hero(classes: Record<string, number>, scores: Scores, picks: Record<string, string[]> = {}, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  let n = 0;
  for (const [c, lv] of Object.entries(classes)) {
    const [k, sub] = c.split('/');
    for (let i = 0; i < lv; i++) ch[B.level(++n)] = { cls: cls(k!), hp: n === 1 ? null : 5 };
    if (sub) ch[B.subclass(cls(k!))] = cls(c);
  }
  for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) ch[B.abilityBase(k)] = scores[k] ?? 10;
  let e = apply({}, ch, more);
  const left = Object.fromEntries(Object.entries(picks).map(([k, v]) => [k, [...v]]));
  for (let round = 0; round < 4; round++) {
    for (const c of deriveCharacter(SRD, e).choices) {
      const want = left[c.choice.id];
      if (!want?.length || c.picked.length) continue;
      e = apply(e, choiceChanges(c.path, want.splice(0, c.count)));
    }
  }
  const open = Object.entries(left).filter(([, v]) => v.length);
  if (open.length) throw new Error(`nicht gewählt: ${JSON.stringify(open)}`);
  return e;
}
const give = (ref: string, more: Record<string, string | number | boolean> = {}, key = ref.slice(-24).replace(/[^a-z0-9]/g, '')): CharChanges => ({
  [P.item(key, 'ref')]: ref, [P.item(key, 'name')]: SRD.page(ref)?.title ?? 'Ding', [P.item(key, 'qty')]: 1, [P.item(key, 'eq')]: true,
  ...Object.fromEntries(Object.entries(more).map(([k, v]) => [`inv/${key}/${k}`, v])),
});
function sheet(e: CharEntries): SheetPlay & { d: Derived; m: SheetModel } {
  const d = deriveCharacter(SRD, e);
  const sd = sheetDerived(SET.fields, d, SRD);
  const m = sheetModel(SET, e, sd);
  return { ...sheetPlay({ model: m, entries: e, derived: sd, rules: SRD }), d, m };
}
/** Speichern wie am Bogen. */
function save(e: CharEntries, changes: CharChanges): CharEntries {
  const p = sheet(e);
  return apply(e, withRuleHpFollow(SRD, SET.fields, e, settledChanges(changes, e, p, p.m.hp)));
}
const use = (e: CharEntries, title: string): CharEntries => {
  const row = sheet(e).combat.actions.find((a) => a.title === title && a.run);
  if (!row) throw new Error(`Aktion ${title} fehlt: ${sheet(e).combat.actions.map((a) => a.title).join(', ')}`);
  return save(e, optionUsePlan(row).changes);
};
const cast = (e: CharEntries, k: string, level?: number, me = false): CharEntries => {
  const p = sheet(e);
  const row = p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === spell(k))!;
  const opts = castOptions(p.spells, row);
  const opt = level === undefined ? opts[0]! : opts.find((o) => o.level === level)!;
  return save(e, castChanges(opt, { row, ownId: null }, me));
};
const species = id('species');
const feat = id('feats');
const alive = { ok: 0, fail: 0, stable: false };
const named = (p: SheetPlay, name: string): AttackRow | undefined => p.combat.attacks.find((a) => a.name === name);
const names = (p: SheetPlay): string[] => p.combat.attacks.map((a) => a.name);
const rowsOf = (p: ReturnType<typeof sheet>) => actionsView(p, [], playCtx(p.m), 'all').sections.flatMap((s) => s.rows);
const line = (p: ReturnType<typeof sheet>, title: string) => {
  const r = rowsOf(p).find((x) => x.title === title);
  if (!r) throw new Error(`Zeile ${title} fehlt: ${rowsOf(p).map((x) => x.title).join(', ')}`);
  return r;
};
/** Zufall aus einer festen Folge von W20-Ergebnissen. */
const dice = (...list: number[]) => () => (list.shift()! - 1) / 20;

describe('Neue Wirkungsarten', () => {
  it('überstehen das Speichern und haben Text und Vorgabe', () => {
    const list: Effect[] = [
      { t: 'd20Reroll' }, { t: 'offhandMod' }, { t: 'usesRefill', uses: 'a', target: 'b', initiative: true }, { t: 'spellDie', spell: 'z', dice: '1W10' },
      { t: 'zeroHp', uses: 'a', hp: { classLevel: 2 }, save: { ability: 'con', dc: 10, step: 5 }, running: 'rage' }, { t: 'zeroHp', uses: 'a', hp: 1 },
      { t: 'optionAction', name: 'Fällen', activation: 'other', save: 'dex', takes: { column: 'c', n: 1 } }, { t: 'extraDamage', on: 'heavy', dice: '1W4' },
      { t: 'extraDamage', on: 'feature', dice: '1W10', damageChoice: 'ancestry' }, { t: 'restGain', rest: 'short', what: 'exhaustion' },
    ];
    for (const e of list) {
      expect(reviveEffect(JSON.parse(JSON.stringify(e)))).toEqual(e);
      expect(effectText(e, (x) => x)).not.toBe('');
      expect(emptyEffect(e.t).t).toBe(e.t);
    }
  });
});

describe('Halblingsglück', () => {
  it('steht am Bogen und wirft nur den zählenden Würfel neu', () => {
    expect(sheet(hero({ rogue: 1 }, {}, {}, { [B.species]: species('halfling') })).reroll).toBe('Halblingsglück');
    expect(sheet(hero({ rogue: 1 }, {}, {}, { [B.species]: species('human') })).reroll).toBeUndefined();
    const e = parseDice('W20+5')!;
    const one = rollD20(e, 'normal', dice(1));
    expect(rerollD20(one, dice(14))).toMatchObject({ d20: 14, total: 19, miss: false, crit: false, again: true });
    expect(rerollD20(one, dice(20))).toMatchObject({ crit: true, total: 25 });
    expect(rerollD20(one, dice(1))).toMatchObject({ d20: 1, total: 6, miss: true, again: true });
    // Nachteil: der andere Würfel bleibt liegen.
    const low = rollD20(e, 'disadvantage', dice(1, 8));
    expect(rerollD20(low, dice(17))).toMatchObject({ d20: 8, total: 13 });
    expect(rerollD20(low, dice(3))).toMatchObject({ d20: 3, total: 8 });
    const high = rollD20(e, 'advantage', dice(1, 1));
    expect(rerollD20(high, dice(12))).toMatchObject({ d20: 12, total: 17 });
  });
});

describe('Zweite Waffe', () => {
  const two = (more: CharChanges = {}) => apply(hero({ fighter: 1 }, { str: 10, dex: 16 }), give(gear('dagger')), give(gear('scimitar')), more);
  it('zwei leichte Waffen: die schwächere als Bonusaktion ohne Modifikator', () => {
    const p = sheet(two());
    const off = p.combat.attacks.filter((a) => a.offhand);
    expect(off).toHaveLength(1);
    expect(off[0]).toMatchObject({ name: 'Dolch (zweite Waffe)', activation: 'bonus', damage: '1W4', toHit: '+5' });
    expect(named(p, 'Dolch')!.damage).toBe('1W4+3');
  });
  it('ein negativer Modifikator bleibt, eine einzelne Waffe hat keine zweite Zeile, zwei gleiche schon', () => {
    const weak = apply(hero({ fighter: 1 }, { str: 8, dex: 8 }), give(gear('dagger'), { qty: 2 }));
    expect(sheet(weak).combat.attacks.find((a) => a.offhand)?.damage).toBe('1W4−1');
    expect(sheet(apply(hero({ fighter: 1 }, {}), give(gear('dagger')))).combat.attacks.some((a) => a.offhand)).toBe(false);
  });
  it('Zwei-Waffen-Kampf zählt den Modifikator, Einkerben gehört zur Aktion', () => {
    const e = apply(hero({ fighter: 1 }, { str: 10, dex: 16 }, { style: [feat('two-weapon-fighting')], mastery: [gear('dagger'), gear('scimitar'), gear('longbow')] }), give(gear('dagger')), give(gear('scimitar')));
    const off = sheet(e).combat.attacks.find((a) => a.offhand)!;
    expect(off).toMatchObject({ damage: '1W4+3', activation: 'action' });
    expect(off.hints[0]).toBe('gehört zur Angriffsaktion, einmal je Zug');
  });
});

describe('Waffen führen', () => {
  it('Langschwert lässt sich zweihändig würfeln, mit dem Mindestwurf des Kampfstils nur dort', () => {
    const e = apply(hero({ fighter: 1 }, { str: 16 }, { style: [feat('great-weapon-fighting')] }), give(gear('longsword')));
    const a = named(sheet(e), 'Langschwert')!;
    expect(a.damage).toBe('1W8+3');
    expect(a.dieMin).toBeUndefined();
    expect(a.more).toEqual([{ label: 'zweihändig', damage: '1W10+3', dieMin: 3 }]);
  });
  it('Zweihandwaffe mit Schild: Hinweis, keine Sperre', () => {
    const e = apply(hero({ fighter: 1 }, { str: 16 }), give(gear('greatsword')), give(gear('shield')));
    expect(named(sheet(e), 'Zweihandschwert')!.hints[0]).toMatch(/braucht zwei Hände/);
    expect(named(sheet(apply(e, { [Object.keys(e).find((k) => k.endsWith('shield/eq'))!]: null })), 'Zweihandschwert')!.hints.join()).not.toMatch(/braucht zwei Hände/);
  });
  it('Startausrüstung: Waffe in der Hand, Schild und Zweihandwaffe nie zusammen', () => {
    for (const c of ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'])
      for (const pick of ['A', 'B']) {
        const e0 = hero({ [c]: 1 }, {});
        const inv = viewOf(apply(e0, equipChanges(SRD, e0, cls(c), pick))).inventory;
        const worn = inv.filter((i) => i.equipped).map((i) => SRD.page(i.ref!)!.item!);
        if (inv.some((i) => i.ref && SRD.page(i.ref)?.item?.weapon)) expect(worn.some((w) => w.weapon), `${c} ${pick}`).toBe(true);
        if (worn.some((w) => w.armor?.type === 'shield')) expect(worn.some((w) => /Zweihändig/.test(w.weapon?.properties ?? '')), `${c} ${pick}`).toBe(false);
      }
  });
});

describe('Geschosse', () => {
  it('Arten nach dem Namen und nach der Waffe', () => {
    expect(['Pfeile', '20 Pfeile', 'Pfeile +1', 'Armbrustbolzen', 'Bolzen', 'Kugeln', 'Pfeile (Blasrohr)', 'Arrows'].map(ammoOf)).toEqual(['arrow', 'arrow', 'arrow', 'bolt', 'bolt', 'bullet', 'needle', 'arrow']);
    expect(['Wurfpfeil', 'Köcher', 'Köcher mit Pfeilen', 'Dolch', 'Pfeilschwanz'].map(ammoOf)).toEqual([null, null, null, null, null]);
    expect([weaponAmmo('Geschosse (Reichweite 24/96, Pfeil), Zweihändig', 'Kurzbogen'), weaponAmmo('Geschosse (Reichweite 9/36, Kugel)', 'Schleuder'), weaponAmmo('Finesse', 'Dolch')]).toEqual(['arrow', 'sling', null]);
    expect(ammoFits('bullet', 'sling')).toBe(true);
    expect(ammoFits('needle', 'arrow')).toBe(false);
    expect(ammoInfo('Pfeile')!.weight * 20).toBeCloseTo(0.5);
    expect([ammoText('arrow', 19), ammoText('arrow', 1), ammoText('bolt', 0)]).toEqual(['noch 19 Pfeile', 'noch 1 Pfeil', 'keine Bolzen mehr']);
  });
  it('Startpfeile haben Seite, Gewicht und Preis; der Bogen kennt ihre Zahl', () => {
    const e0 = hero({ ranger: 1 }, { dex: 16 });
    const e = apply(e0, equipChanges(SRD, e0, cls('ranger'), 'A'));
    const p = sheet(e);
    const row = p.inventory.rows.find((r) => r.name === 'Pfeile')!;
    expect(row).toMatchObject({ page: gear('ammunition'), totalWeight: 0.5, cost: '1 GM je 20' });
    const bow = named(p, 'Langbogen')!;
    expect(bow.ammo).toEqual({ id: row.item.id, kind: 'arrow', qty: 20 });
    expect(bow.hints[0]).toBe('noch 20 Pfeile');
    const none = sheet(apply(e, { [P.item(row.item.id, 'qty')]: 0 }));
    expect(named(none, 'Langbogen')!.hints[0]).toBe('keine Pfeile mehr');
    // Ohne Geschosse im Inventar (alte Figur, nicht gezählt): kein Hinweis.
    expect(named(sheet(apply(hero({ ranger: 1 }, {}), give(gear('longbow')))), 'Langbogen')!.ammo).toBeUndefined();
  });
});

describe('Schurke', () => {
  it('Raffinierter Schlag: SG nur, wo das Ziel würfelt, und ein Knopf mit den übrigen Würfeln', () => {
    const p = sheet(hero({ rogue: 5 }, { dex: 16 }));
    expect(line(p, 'Fällen').meta).toMatch(/SG 14 Ges/);
    expect(line(p, 'Gift').meta).toMatch(/SG 14 Kon/);
    expect(line(p, 'Zurückziehen').meta).not.toMatch(/SG/);
    expect(line(p, 'Fällen').roll).toEqual({ label: 'Hinterhältiger Angriff', dice: '2W6' });
    expect(line(sheet(hero({ rogue: 14 }, { dex: 16 })), 'Lahmlegen')).toMatchObject({ roll: { dice: '1W6' } });
  });
});

describe('Mönch', () => {
  const e = hero({ monk: 5 }, { dex: 16, wis: 14 });
  it('Fokuspunkte einmal mit Kästchen; Betäubender Schlag kostet einen, SG nur dort', () => {
    const p = sheet(e);
    expect(rowsOf(p).filter((r) => r.uses?.path.endsWith('/focus') && !r.usesText)).toHaveLength(1);
    expect(line(p, 'Betäubender Schlag')).toMatchObject({ cost: 1 });
    expect(line(p, 'Betäubender Schlag').meta).toMatch(/SG 13 Kon/);
    for (const t of ['Schlaghagel', 'Geduldige Verteidigung', 'Windschritt']) expect(line(p, t).meta).not.toMatch(/SG/);
  });
  it('Unglaublicher Stoffwechsel füllt die Fokuspunkte und meldet sich beim Initiativewurf', () => {
    expect(initiativeOffers(sheet(e))).toEqual([]);
    const used = save(e, optionUsePlan(sheet(e).combat.actions.find((a) => a.title === 'Betäubender Schlag')!).changes);
    const offers = initiativeOffers(sheet(used));
    expect(offers.map((o) => o.title)).toEqual(['Unglaublicher Stoffwechsel']);
    const row = 'row' in offers[0]! ? offers[0].row : null;
    const focus = (x: CharEntries) => sheet(x).trackers.find((t) => t.path.endsWith('/focus'))!.used;
    expect(focus(used)).toBe(1);
    expect(focus(save(used, fillChanges(row!)))).toBe(0);
  });
});

describe('Barbar und Ork bei 0 TP', () => {
  const rage = (e: CharEntries) => save(e, startRunChanges(sheet(e).runs!.find((r) => r.title === 'Kampfrausch')!));
  const hit = (e: CharEntries, n: number) => save(e, damageChanges(sheet(e).m.hp!, n, alive));
  const base = rage(hero({ barbarian: 11 }, { str: 16, con: 14 }));
  const max = sheet(base).m.hp!.max;
  const raging = (e: CharEntries) => (sheet(e).running ?? []).some((r) => r.title === 'Kampfrausch');
  const offer = (e: CharEntries) => {
    const p = sheet(e);
    return zeroHpNow(p, p.m.hp, { ok: p.m.deathOk, fail: p.m.deathFail, stable: p.m.stable });
  };
  it('Unerbittlicher Kampfrausch: Rettung SG 10, dann 15; Erfolg gibt 22 TP und der Kampfrausch läuft weiter', () => {
    let e = hit(base, max);
    expect(raging(e)).toBe(true);
    const [z] = offer(e);
    expect(zeroHpText(z!)).toBe('Kon-Rettung SG 10 → 22 TP');
    e = save(e, zeroHpChanges(z!, sheet(e).m.hp!, alive));
    expect(sheet(e).m.hp!.cur).toBe(22);
    expect(raging(e)).toBe(true);
    e = hit(e, 22);
    expect(offer(e)[0]!.save!.dc).toBe(15);
    const p = sheet(e);
    expect(sheet(save(e, shortRestChanges({ hp: p.m.hp!, conMod: 2, spend: [], play: p }))).zeroHp?.[0]?.save?.dc ?? 10).toBe(10);
    // Misslungen: der Einsatz zählt, der Kampfrausch endet, die Figur liegt.
    const lost = save(e, zeroHpChanges(offer(e)[0]!, sheet(e).m.hp!, alive, false));
    expect(raging(lost)).toBe(false);
    expect(sheet(lost).m.hp!.cur).toBe(0);
    expect(offer(lost)).toEqual([]);
  });
  it('wer stattdessen den Todesrettungswurf macht oder geheilt wird, verliert den Kampfrausch', () => {
    const e = hit(base, max);
    const hp = sheet(e).m.hp!;
    expect(raging(save(e, deathSaveRollChanges(12, alive, hp).changes))).toBe(false);
    expect(raging(save(e, healChanges(hp, 5, alive)))).toBe(false);
  });
  it('ohne Kampfrausch kein Angebot; bei anderen Zuständen endet er wie bisher', () => {
    const calm = hit(hero({ barbarian: 11 }, { con: 14 }), 999);
    expect(offer(calm)).toEqual([]);
    expect(raging(save(base, { 'st/cond-stunned': true }))).toBe(false);
    // Vor Stufe 11 endet der Kampfrausch mit 0 TP.
    const young = rage(hero({ barbarian: 5 }, { con: 14 }));
    expect(raging(hit(young, 999))).toBe(false);
  });
  it('Durchhaltevermögen: einmal auf 1 TP', () => {
    let e = hit(hero({ fighter: 1 }, {}, {}, { [B.species]: species('orc') }), 10);
    expect(zeroHpText(offer(e)[0]!)).toBe('Durchhaltevermögen: 1 TP');
    e = save(e, zeroHpChanges(offer(e)[0]!, sheet(e).m.hp!, alive));
    expect(sheet(e).m.hp!.cur).toBe(1);
    expect(offer(hit(e, 5))).toEqual([]);
  });
  it('Anhaltender Kampfrausch bietet das Auffüllen bei der Initiative an', () => {
    const e = use(hero({ barbarian: 15 }, {}), 'Kampfrausch');
    const [o] = initiativeOffers(sheet(e));
    expect(o).toMatchObject({ title: 'Kampfrausch auffüllen' });
    const next = save(e, 'plan' in o! ? o.plan.changes : {});
    expect(sheet(next).trackers.find((t) => t.path.endsWith('/rage'))!.used).toBe(0);
    expect(initiativeOffers(sheet(next))).toEqual([]);
  });
});

describe('Waldläufer', () => {
  it('Unermüdlichkeit: Erschöpfung nach der Kurzen Rast, auch in der Vorschau', () => {
    const p = sheet(apply(hero({ ranger: 10 }, {}), { 'st/exhaustion': 2 }));
    expect(p.conditions.exhaustion).toBe(2);
    expect(shortRestChanges({ hp: p.m.hp!, conMod: 0, spend: [], play: p })).toMatchObject({ 'st/exhaustion': 1 });
    expect(shortRestPreview(p)).toContain('Erschöpfung 2 → 1 (Unermüdlichkeit)');
    const young = sheet(apply(hero({ ranger: 9 }, {}), { 'st/exhaustion': 2 }));
    expect(shortRestChanges({ hp: young.m.hp!, conMod: 0, spend: [], play: young })).not.toHaveProperty('st/exhaustion');
  });
  it('Feindestöter: Zeichen des Jägers mit 1W10, am Zauber und solange es läuft', () => {
    const mark = (lv: number) => {
      const e = apply(hero({ ranger: lv }, { dex: 16 }), give(gear('longbow')));
      const page = spell('hunters-mark');
      const p = sheet(cast(e, 'hunters-mark'));
      return { extra: p.combat.attacks.find((a) => a.rider && a.page === page)?.damage, spell: p.spells.levels.flatMap((l) => l.spells).find((x) => x.page === page)?.effect };
    };
    expect(mark(20).extra).toBe('1W10');
    expect(mark(20).spell).toMatch(/1W10/);
    expect(mark(19).extra).toBe('1W6');
  });
});

describe('Volksmerkmale', () => {
  it('Odemwaffe: Schadensart aus der gewählten Abstammung, ohne Wahl ein Hinweis', () => {
    const page = species('dragonborn');
    const e = hero({ fighter: 1 }, {}, {}, { [B.species]: page });
    const breath = (x: CharEntries) => sheet(x).combat.attacks.find((a) => a.name === 'Odemwaffe')!;
    expect(breath(e).damageType).toBe('');
    expect(breath(e).hints.join()).toMatch(/Schadensart nach deiner Wahl/);
    const c = sheet(e).d.choices.find((x) => x.choice.id === 'ancestry')!;
    const blue = c.options.find((o) => /Blau/.test(o.label ?? ''))!;
    expect(breath(apply(e, choiceChanges(c.path, [blue.id])))).toMatchObject({ damageType: 'Blitz' });
  });
  it('Große Gestalt läuft zehn Minuten mit mehr Bewegung', () => {
    const e = hero({ fighter: 5 }, {}, {}, { [B.species]: species('goliath') });
    expect(sheet(use(e, 'Große Gestalt')).d.speed.walk! - sheet(e).d.speed.walk!).toBe(3);
  });
});

describe('Zusatzschaden mit schweren Waffen', () => {
  it('nur bei Waffen mit der Eigenschaft Schwer', () => {
    const pages = PAGES.map((p) => (p.id === feat('great-weapon-fighting') ? { ...p, rules: p.rules!.map((r) => ({ ...r, rule: { ...r.rule, effects: [{ t: 'extraDamage', on: 'heavy', amount: { pb: true }, label: 'Wucht' } as Effect] } })) } : p));
    const rules = rulesLookup(pages as RulesPage[]);
    const e = apply(hero({ fighter: 1 }, { str: 16 }, { style: [feat('great-weapon-fighting')] }), give(gear('greatsword')), give(gear('longsword')));
    const d = deriveCharacter(rules, e);
    const sd = sheetDerived(SET.fields, d, rules);
    const p = sheetPlay({ model: sheetModel(SET, e, sd), entries: e, derived: sd, rules });
    expect([named(p, 'Zweihandschwert')!.damage, named(p, 'Langschwert')!.damage]).toEqual(['2W6+5', '1W8+3']);
    expect(names(p).length).toBeGreaterThan(1);
  });
});
