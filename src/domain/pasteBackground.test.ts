// @vitest-environment jsdom
// WW-02 beim Einfügen: Hintergrund und Talent im selben Text werden verknüpft (in beiden Reihenfolgen), der Zusatz
// „(Klasse)“ wird zur Klasse der Zauberliste, die Startausrüstung wird zu A/B. Alle Namen und Sätze erfunden.
import { describe, expect, it } from 'vitest';
import { blockSources } from './blocks';
import { newPage } from './pages';
import { pasteEntries } from './pasteEntries';
import { htmlTreeFromDom } from './pasteHtml';
import { buildPasteContext, entriesToPages } from './pastePages';
import { pasteParse } from './pasteParse';
import { emptyRule, type RuleBlock } from './ruleBlocks';
import type { DocNode, Page, ShelfArea } from './types';

const BACKGROUND = `
<h2>Lampenwärter</h2>
<p><strong>Ability Scores:</strong> Dexterity, Wisdom, Charisma</p>
<p><strong>Feat:</strong> Steady Hands</p>
<p><strong>Skill Proficiencies:</strong> Perception and Stealth</p>
<p><strong>Tool Proficiency:</strong> Tinker's Tools</p>
<p><strong>Equipment:</strong> <em>Choose A or B:</em> (A) Lantern, 2 Pouches, 9 GP; or (B) 50 GP</p>
<p>You kept the lamps of the harbor burning through every storm.</p>
`;
const FEAT = `
<h2>Steady Hands</h2>
<p><em>Origin Feat</em></p>
<p>You gain the following benefits.</p>
<p><strong><em>Calm Grip.</em></strong> You have Advantage on checks to keep a flame alight in wind.</p>
`;

const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 1, title, area }), ...extra });
const ruleDoc = (rule: RuleBlock): DocNode => ({ type: 'doc', content: [{ type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'r', rule } } }] });

function campaign(): Page[] {
  return [
    page('srd521-group-feats', 'Talente', 'rules'),
    page('srd521-group-backgrounds', 'Hintergründe', 'rules'),
    page('cls-bastler', 'Bastler', 'rules', { aliases: ['Tinkerer'], content: ruleDoc(emptyRule('class')) }),
    page('it-lat', 'Laterne', 'items', { aliases: ['Lantern'] }),
    page('it-beu', 'Beutel', 'items', { aliases: ['Pouch'] }),
  ];
}

const bodyOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;
const setsOf = (html: string, pages: readonly Page[]) => {
  let n = 0;
  const ctx = buildPasteContext(pages, () => `d${++n}`, 100);
  return entriesToPages(pasteEntries(pasteParse(htmlTreeFromDom(bodyOf(html)), '')), ctx);
};
const bgRuleOf = (content: DocNode): RuleBlock | undefined => {
  const p = { ...newPage({ id: 'x', parentId: null, order: 0, now: 1, title: 'x', area: 'rules' }), content };
  const b = blockSources(p).find((x) => x.kind === 'rule' && x.rule.variant === 'background');
  return b && b.kind === 'rule' ? b.rule : undefined;
};
const links = (n: DocNode): string[] => [...(n.type === 'pageLink' && typeof n.attrs?.['id'] === 'string' ? [n.attrs['id']] : []), ...(n.content ?? []).flatMap(links)];

describe('Hintergrund mit Talent im selben Text', () => {
  for (const [name, html] of [['Hintergrund zuerst', BACKGROUND + FEAT], ['Talent zuerst', FEAT + BACKGROUND]] as const) {
    it(`${name}: Baustein und Talent-Zeile zeigen auf den Entwurf des Talents, kein Hinweis „keine Seite“`, () => {
      const sets = setsOf(html, campaign());
      const bg = sets.find((s) => s.kind === 'background')!;
      const feat = sets.find((s) => s.kind === 'feat')!;
      const featId = feat.drafts[0]!.id;
      const rule = bgRuleOf(bg.drafts[0]!.content);
      expect(rule?.variant === 'background' && rule.feat).toEqual({ page: featId });
      expect(links(bg.drafts[0]!.content)).toContain(featId);
      expect(bg.hints.some((h) => h.at === 'feat' && h.code === 'field-missing')).toBe(false);
      // A/B mit verknüpften Gegenständen.
      expect(rule?.variant === 'background' && rule.equipment).toEqual([
        { id: 'A', items: [{ page: 'it-lat', name: 'Laterne', qty: 1 }, { page: 'it-beu', name: 'Beutel', qty: 2 }], gold: 9 },
        { id: 'B', items: [], gold: 50 },
      ]);
    });
  }

  it('„Feat: Name (Klasse)“ mit vorhandener Talentseite: Klasse über den Zweitnamen als Zauberliste', () => {
    const pages = [...campaign(), page('ft-spark', 'Funkenkunde', 'rules', { aliases: ['Spark Adept'], content: ruleDoc({ ...emptyRule('feat'), category: 'origin' } as RuleBlock) })];
    const sets = setsOf(BACKGROUND.replace('Steady Hands', 'Spark Adept (Tinkerer)'), pages);
    const rule = bgRuleOf(sets[0]!.drafts[0]!.content);
    expect(rule?.variant === 'background' && rule.feat).toEqual({ page: 'ft-spark', param: 'cls-bastler' });
  });

  it('ohne Talent im Text und ohne Seite: Hinweis bleibt, nichts verknüpft', () => {
    const sets = setsOf(BACKGROUND, campaign());
    const rule = bgRuleOf(sets[0]!.drafts[0]!.content);
    expect(rule?.variant === 'background' && rule.feat).toBeNull();
    expect(sets[0]!.hints.some((h) => h.at === 'feat' && h.code === 'field-missing')).toBe(true);
  });
});
