/**
 * Wirkung 'speedEqual' (Bewegung gleich der Gehbewegung) und Sinn Telepathie: Ableitung, Text, Formular, Wiederbeleben
 * in älteren Fassungen (Unbekanntes bleibt in `rest`), Freigabepaket. Erfundene Welt.
 */
import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { deriveCharacter } from './character';
import { newPage } from './pages';
import { emptyEffect, effectText } from './ruleForm';
import { reviveRuleBlock, type RuleBlock } from './ruleBlocks';
import { buildRulesPackage, rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import type { DocNode, Page } from './types';
import { FULL_WORLD, NEBELVOLK } from './__fixtures__/rulesWorld';

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => {
  for (const c of all) e = mergeEntries(e, stampChanges(c, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
};

const withFeature = (rule: RuleBlock) => rulesLookup(FULL_WORLD.map((p) => (p.id === NEBELVOLK ? { ...p, rules: [...p.rules, { id: 'gabe-x', title: 'Flossenhaut', rule }] } : p)));

describe("Wirkung 'speedEqual'", () => {
  it('rechnet nach der Gehbewegung; doppelt; höhere gesetzte Bewegung derselben Art bleibt', () => {
    const rule: RuleBlock = {
      variant: 'feature',
      levels: [1],
      choices: [],
      effects: [
        { t: 'speed', mode: 'walk', meters: 3, op: 'add' },
        { t: 'speedEqual', mode: 'swim', factor: 1 },
        { t: 'speedEqual', mode: 'climb', factor: 2 },
        { t: 'speed', mode: 'fly', meters: 18, op: 'set' },
        { t: 'speedEqual', mode: 'fly', factor: 1 },
        { t: 'sense', sense: 'telepathy', meters: 18 },
      ],
    };
    const d = deriveCharacter(withFeature(rule), apply({}, { [B.species]: NEBELVOLK }));
    expect(d.speed).toEqual({ walk: 12, swim: 12, climb: 24, fly: 18 });
    expect(d.senses).toContainEqual({ sense: 'telepathy', meters: 18 });
  });

  it('Text und Formular', () => {
    expect(effectText({ t: 'speedEqual', mode: 'swim', factor: 1 })).toBe('Schwimmen gleich Gehbewegung');
    expect(effectText({ t: 'speedEqual', mode: 'fly', factor: 2, level: 6 })).toBe('Fliegen gleich doppelter Gehbewegung (ab Stufe 6)');
    expect(effectText({ t: 'sense', sense: 'telepathy', meters: 36 })).toBe('Telepathie 36 m');
    expect(emptyEffect('speedEqual')).toEqual({ t: 'speedEqual', mode: 'climb', factor: 1 });
  });

  it('Wiederbeleben: bekannte Art bleibt gleich, Unbekanntes (neuere Fassung) bleibt unverändert in rest', () => {
    const rule = { variant: 'feature', levels: [3], choices: [], effects: [{ t: 'speedEqual', mode: 'swim', factor: 2 }, { t: 'kuenftig', wert: 3 }, { t: 'speedEqual', mode: 'burrow', factor: 1 }] };
    const r = reviveRuleBlock(JSON.parse(JSON.stringify(rule)));
    expect(r?.effects).toEqual([{ t: 'speedEqual', mode: 'swim', factor: 2 }]);
    expect(r?.rest?.effects).toEqual([{ t: 'kuenftig', wert: 3 }, { t: 'speedEqual', mode: 'burrow', factor: 1 }]);
    // Eine ältere App liest wieder, was sie aufgehoben hat: nichts geht verloren.
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('Freigabepaket reicht die Art unverändert durch; ohne die Art bleibt das Paket gleich', () => {
    const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
    const mk = (effects: RuleBlock['effects']): Page[] => [
      { ...newPage({ id: 'r', parentId: null, order: 0, now: 1, title: 'Regelwerk', area: 'rules' }) },
      { ...newPage({ id: 'f', parentId: 'r', order: 1, now: 1, title: 'Flossenhaut', area: 'rules' }), content: { type: 'doc', content: [ruleNode('f-rule', { variant: 'feature', levels: [1], choices: [], effects })] } },
    ];
    const before = buildRulesPackage(mk([{ t: 'speed', mode: 'swim', meters: 9, op: 'set' }]), { now: 0 });
    const again = buildRulesPackage(mk([{ t: 'speed', mode: 'swim', meters: 9, op: 'set' }]), { now: 0 });
    expect(JSON.stringify(before.index)).toBe(JSON.stringify(again.index));
    const pack = buildRulesPackage(mk([{ t: 'speedEqual', mode: 'swim', factor: 1 }]), { now: 0 });
    const page = pack.index.pages.find((p) => p.id === 'f');
    expect(page?.rules[0]?.rule.effects).toEqual([{ t: 'speedEqual', mode: 'swim', factor: 1 }]);
  });
});
