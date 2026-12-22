/** Klasse und Hintergrund wechseln und zurück: Würfe, Startausrüstung, Gold und TP kommen wieder. Erfundene Welt. */
import { describe, expect, it } from 'vitest';
import { DORNENPFAD, FULL_WORLD, STURMRUFER, WAECHTER } from './__fixtures__/rulesWorld';
import { B, buildView } from './build';
import { deriveCharacter, equipChanges } from './character';
import { mergeEntries, P, type CharEntries } from './charDoc';
import { withHpFollow } from './levelUp';
import { rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';
import type { StatField } from './stats';
import { switchToChanges } from './switchBack';

const rules = rulesLookup(FULL_WORLD);
const FIELDS: StatField[] = [{ id: 'tp', name: 'TP', type: 'pool' }];
const HP = P.value('tp');
let t = 0;
const apply = (e: CharEntries, c: CharChanges): CharEntries => mergeEntries(e, stampChanges(c, { at: ++t, n: 0, by: 'g1' })).merged;
const live = (e: CharEntries) => Object.fromEntries(Object.entries(e).flatMap(([k, x]) => (x.v === null ? [] : [[k, x.v]])));
const pack = (page: string) => rules.page(page)!.rules.flatMap((r) => (r.rule.variant === 'class' ? r.rule.equipment : []))[0]!.id;
/** Wechsel wie im Bau: TP folgen. */
const go = (e: CharEntries, page: string, left?: CharEntries): CharEntries => apply(e, withHpFollow(rules, FIELDS, e, switchToChanges(rules, FIELDS, e, 'class', page, left)));

function start(): CharEntries {
  let e = apply({}, { ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [B.level(n), { cls: STURMRUFER, hp: n > 1 ? 4 : null }])), [B.abilityBase('con')]: 14, [P.state('gp')]: 7 });
  e = apply(e, equipChanges(rules, e, STURMRUFER, pack(STURMRUFER)));
  const max = deriveCharacter(rules, e).hp.max;
  return apply(e, { [HP]: { cur: max - 5, max } });
}

describe('Klasse wechseln und zurück', () => {
  it('A → B → C → A und A → B → A stellen alles genau wieder her', () => {
    const a = start();
    const b = go(a, WAECHTER);
    expect(buildView(b).levels.map((l) => l.hp)).toEqual([null, null, null, null, null]);
    expect(live(go(b, STURMRUFER, a))).toEqual(live(a));
    expect(live(go(go(b, DORNENPFAD), STURMRUFER, a))).toEqual(live(a));
  });

  it('schwer verletzt: weder geschenkte noch verlorene TP nach dem Hin und Her', () => {
    let a = start();
    a = apply(a, { [HP]: { cur: 2, max: deriveCharacter(rules, a).hp.max } });
    const b = go(a, WAECHTER);
    expect(b[HP]?.v).toMatchObject({ cur: 1 });
    expect(live(go(b, STURMRUFER, a))).toEqual(live(a));
  });

  it('auch die zwischendurch gewählte Klasse bekommt ihre Würfe und ihr Gold wieder', () => {
    const a = start();
    let b = go(a, WAECHTER);
    b = apply(b, equipChanges(rules, b, WAECHTER, pack(WAECHTER)));
    b = apply(b, { [B.level(2)]: { cls: WAECHTER, hp: 9 } });
    const again = go(go(b, STURMRUFER, a), WAECHTER, b);
    expect(buildView(again).levels).toEqual(buildView(b).levels);
    expect(again[P.state('gp')]?.v).toEqual(b[P.state('gp')]?.v);
  });

  it('was seitdem dazukam, bleibt: Gold, Attribute, entfernte Stufen; TP-Höchstwert rechnet neu', () => {
    const a = start();
    let b = go(a, WAECHTER);
    b = apply(b, { [P.state('gp')]: Number(b[P.state('gp')]?.v ?? 0) + 10, [B.level(5)]: null });
    const con = { [B.abilityBase('con')]: 8 };
    b = apply(b, withHpFollow(rules, FIELDS, b, con));
    const back = go(b, STURMRUFER, a);
    expect(back[P.state('gp')]?.v).toBe(Number(a[P.state('gp')]?.v) + 10);
    expect(buildView(back).levels.map((l) => l.hp)).toEqual([null, 4, 4, 4]);
    const max = deriveCharacter(rules, back).hp.max;
    expect(max).toBeLessThan(deriveCharacter(rules, a).hp.max);
    expect(back[HP]?.v).toEqual({ cur: Math.max(1, max - 5), max });
  });
});
