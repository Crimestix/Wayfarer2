/**
 * Werte aus der Klassentabelle (Wirkung 'columnValue') und Rettungswurf-SG (Wirkung 'saveDc') am echten SRD-Schnappschuss:
 * Kampfrausch-Schaden, Kampfkunst-Würfel, SG mit wechselndem Attribut – auf Karte und Aktion, gespeicherte Pfade gleich.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { columnCell, deriveCharacter, sheetDerived } from './character';
import type { CharacterFieldSet } from './playerProtocol';
import { reviveRulesIndex } from './rulesClient';
import { buildRulesPackage, rulesLookup, type RulesLookup } from './rulesPackage';
import { reviveEffect } from './ruleBlocks';
import { sheetModel, stampChanges, type CharChanges } from './sheet';
import { featureValue, PLAY, sheetPlay, type SheetPlay } from './sheetPlay';
import { actionsView, playCtx } from './sheetActions';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from './srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from './srdImport';

const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const plan = planSrdImport(snapshot, structure, [], [], 1000);
// Wie in der Spieler-App: das Verzeichnis geht als JSON zum Dienst und wird dort wieder gelesen.
const SRD: RulesLookup = rulesLookup(reviveRulesIndex(JSON.parse(JSON.stringify(buildRulesPackage(plan.pages, { now: 0 }).index)))!.pages);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character');
if (!spec) throw new Error('Feldliste Spielerfigur fehlt');
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);

let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const ch of all) e = mergeEntries(e, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged;
  return e;
}
type Scores = Record<'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha', number>;
const SCORES: Scores = { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 };
function hero(c: string, n: number, scores: Partial<Scores> = {}, more: CharChanges = {}): CharEntries {
  const ch: CharChanges = {};
  for (let i = 0; i < n; i++) ch[B.level(i + 1)] = { cls: cls(c), hp: i === 0 ? null : 6 };
  for (const [k, v] of Object.entries({ ...SCORES, ...scores })) ch[B.abilityBase(k as keyof Scores)] = v;
  return apply({}, ch, more);
}
function play(e: CharEntries): SheetPlay {
  const d = deriveCharacter(SRD, e);
  const sd = sheetDerived(SET.fields, d, SRD);
  return sheetPlay({ model: sheetModel(SET, e, sd), entries: e, derived: sd, rules: SRD });
}
const card = (p: SheetPlay, page: string) => {
  const f = p.features.find((x) => x.page === page);
  if (!f) throw new Error(`Karte ${page} fehlt`);
  return f;
};

describe('Wert aus der Klassentabelle (columnValue)', () => {
  it('Barbar: Schadensbonus des Kampfrauschs auf Stufe 1, 9 und 16 – auf Karte und Bonusaktion', () => {
    for (const [lvl, bonus] of [[1, '+2'], [9, '+3'], [16, '+4']] as const) {
      const p = play(hero('barbarian', lvl));
      expect(card(p, cls('barbarian/rage')).values).toEqual([{ label: 'Schadensbonus', text: bonus, short: `Schadensbonus ${bonus}` }]);
      const act = p.combat.actions.find((a) => a.page === cls('barbarian/rage'));
      expect(act?.activation).toBe('bonus');
      expect(act?.values?.map((v) => v.short)).toEqual([`Schadensbonus ${bonus}`]);
      // Der Zähler bleibt, wo er war.
      expect(act?.uses?.path).toBe(PLAY.uses(cls('barbarian/rage'), 'rage'));
    }
  });

  it('Die zweite Zeile im Reiter Aktionen nennt den Wert', () => {
    const p = play(hero('barbarian', 9));
    const row = actionsView(p, [], playCtx(sheetModel(SET, hero('barbarian', 9), null)), 'all').sections.flatMap((s) => s.rows).find((r) => r.page === cls('barbarian/rage'));
    expect(row?.meta).toContain('Schadensbonus +3');
  });

  it('Mönch: Kampfkunst-Würfel wächst mit der Stufe (W6, W8, W10, W12), auch auf Unglaublicher Stoffwechsel', () => {
    for (const [lvl, die] of [[1, '1W6'], [5, '1W8'], [11, '1W10'], [17, '1W12']] as const) {
      const p = play(hero('monk', lvl));
      expect(card(p, cls('monk/martial-arts')).values?.[0]).toMatchObject({ label: 'Kampfkunst-Würfel', text: die });
    }
    expect(card(play(hero('monk', 2)), cls('monk/uncanny-metabolism')).values?.find((v) => v.label === 'Kampfkunst-Würfel')?.text).toBe('1W6');
  });

  it('Schurke: Hinterhältiger Angriff nach Stufe', () => {
    expect(card(play(hero('rogue', 1)), cls('rogue/sneak-attack')).values?.[0]?.text).toBe('1W6');
    expect(card(play(hero('rogue', 7)), cls('rogue/sneak-attack')).values?.[0]?.text).toBe('4W6');
  });

  it('Spalte über die Kennung ohne Herkunft (eingefügte Unterklasse nennt paste-c-…)', () => {
    expect(columnCell(SRD, [cls('barbarian')], 'paste-c-rage-damage', 9)).toEqual({ text: '+3', name: 'Kampfrausch-Schaden' });
    expect(columnCell(SRD, [cls('barbarian')], 'paste-c-gibt-es-nicht', 9)).toBeNull();
  });

  it('Ohne Spalte ein Hinweis, nichts gesperrt', () => {
    const e = reviveEffect({ t: 'columnValue', column: 'x', label: 'Würfel', die: 6 });
    expect(e).toEqual({ t: 'columnValue', column: 'x', label: 'Würfel', die: 6 });
    expect(reviveEffect({ t: 'columnValue', label: 'ohne Spalte' })).toBeNull();
    expect(reviveEffect({ t: 'columnValue', column: '', label: '' })).toEqual({ t: 'columnValue', column: '', label: '' });
  });
});

describe('Rettungswurf-SG (saveDc)', () => {
  it('Mönch: SG des Betäubenden Schlags = 8 + Wei + ÜB, wechselt mit der Weisheit', () => {
    const low = play(hero('monk', 5, { wis: 12 }));
    expect(card(low, cls('monk/stunning-strike')).values).toEqual([{ label: 'Rettungswurf-SG', text: '12 (Kon-RW)', short: 'SG 12 Kon' }]);
    const high = play(hero('monk', 5, { wis: 18 }));
    expect(card(high, cls('monk/stunning-strike')).values?.[0]?.text).toBe('15 (Kon-RW)');
    expect(high.combat.actions.find((a) => a.page === cls('monk/stunning-strike'))?.values?.[0]?.short).toBe('SG 15 Kon');
  });

  it('Zauber-SG der Klasse: Göttliche Macht fokussieren beim Kleriker (Weisheit)', () => {
    const p = play(hero('cleric', 2, { wis: 16 }));
    expect(card(p, cls('cleric/channel-divinity')).values?.[0]?.text).toBe('13');
  });

  it('Der Bogen rechnet mit eigenen Werten nach (Attribut wechselt)', () => {
    expect(featureValue({ kind: 'dc', page: 'p', block: null, label: 'Rettungswurf-SG', ability: 'dex', value: 13, save: 'con' }, { str: 0, dex: 4, con: 0, int: 0, wis: 0, cha: 0 }, 3).text).toBe('15 (Kon-RW)');
    expect(featureValue({ kind: 'dc', page: 'p', block: null, label: 'Rettungswurf-SG', ability: 'int', value: 13 }, { str: 0, dex: 4, con: 0, int: -1, wis: 0, cha: 0 }, 2).short).toBe('SG 9');
  });

  it('Wiederbeleben: Attribut, Zauber-SG, Wahl und Ziel; Unsinn fällt weg', () => {
    expect(reviveEffect({ t: 'saveDc', ability: 'spell', save: 'wis' })).toEqual({ t: 'saveDc', ability: 'spell', save: 'wis' });
    expect(reviveEffect({ t: 'saveDc', abilityChoice: 'ability', ability: 'foo', save: 'bar', level: 3 })).toEqual({ t: 'saveDc', abilityChoice: 'ability', level: 3 });
  });
});

describe('Zauber: Vorteil auf einen Rettungswurf ist kein Rettungswurf gegen den Zauber', () => {
  const pkg = buildRulesPackage(plan.pages, { now: 0 }).index.pages;
  const spell = (title: string) => pkg.find((p) => p.title === title && p.spell)?.spell;
  it('Hast und Gasförmige Gestalt ohne Rettungswurf, Tiere beschwören mit dem Rettungswurf der Kreaturen', () => {
    expect(spell('Hast')?.save).toBeUndefined();
    expect(spell('Gasförmige Gestalt')?.save).toBeUndefined();
    expect(spell('Tiere beschwören')?.save).toBe('dex');
    expect(spell('Feuerball')?.save).toBe('dex');
  });
});
