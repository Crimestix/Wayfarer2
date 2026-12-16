import { describe, expect, it } from 'vitest';
import { B } from './build';
import { campaignRulesMemo, characterDerived, hasCharacterRules, usesBuild } from './campaignRules';
import type { CharEntries } from './charDoc';
import { newPage } from './pages';
import { emptyRule } from './ruleBlocks';
import type { DocNode, Page } from './types';

const ruleDoc = (id: string): DocNode => ({ type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule: { ...emptyRule('class'), hitDie: 10 } } } }] });
const pages = (): Page[] => [
  { ...newPage({ id: 'k', parentId: null, order: 0, now: 1, title: 'Funkenklinge', area: 'rules' }), content: ruleDoc('k-rule') },
  newPage({ id: 'fig', parentId: null, order: 0, now: 1, title: 'Eine Figur', area: 'party' }),
];
const entries = (e: Record<string, unknown>): CharEntries => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, { v: v as never, s: { at: 1, n: 0, by: 'x' } }]));

describe('Regelwerk der Kampagne für den Bogen', () => {
  it('baut nur neu, wenn sich eine Regelseite ändert', () => {
    const memo = campaignRulesMemo();
    const ps = pages();
    const a = memo(ps);
    expect(hasCharacterRules(a)).toBe(true);
    // Eine Änderung an der Figur (anderer Bereich) baut nichts neu.
    const b = memo([ps[0]!, { ...ps[1]!, title: 'Neu' }]);
    expect(b).toBe(a);
    const c = memo([{ ...ps[0]!, title: 'Glutklinge' }, ps[1]!]);
    expect(c).not.toBe(a);
    expect(c.page('k')?.title).toBe('Glutklinge');
  });

  it('Figur ohne Wahlen: keine Ableitung (Bogen von Hand bleibt, wie er ist)', () => {
    const rules = campaignRulesMemo()(pages());
    expect(usesBuild(entries({ name: 'Ohne' }))).toBe(false);
    expect(characterDerived(rules, [], entries({ name: 'Ohne' }))).toBeNull();
    const built = entries({ [B.level(1)]: { cls: 'k', hp: null } });
    expect(usesBuild(built)).toBe(true);
    expect(characterDerived(rules, [], built)?.identity.class).toContain('Funkenklinge');
  });
});
