import { describe, expect, it } from 'vitest';
import { B } from './build';
import { mergeEntries, type CharEntries } from './charDoc';
import { choiceChanges, chooseClassChanges, deriveCharacter } from './character';
import { buildRulesPackage, rulesLookup, type RulesPage } from './rulesPackage';
import { SRD_CATEGORIES, type SrdStructure } from './srdFormat';
import { planSrdImport, type SrdSnapshot } from './srdImport';
import { stampChanges, type CharChanges } from './sheet';
import { isSpellChoice, openSpellCount, quotaFull, quotaText, spellGroups, spellToggleChanges, type SpellGroup, type SpellQuota } from './spellPick';
import { STURMRUFER, LEUCHTTURM, GELEHRTER, EINGEWEIHTER, SRD_LIKE_WORLD } from './__fixtures__/rulesWorld';
import { GEZEITEN, MONDHUETER, MH_ZAUBERWIRKEN, RS_ZAUBERBUCH, RS_ZAUBERWIRKEN, RUNENSCHREIBER, SPELL_WORLD } from './__fixtures__/spellWorld';

const rules = rulesLookup([...SPELL_WORLD, ...SRD_LIKE_WORLD]);
let t = 0;
function apply(e: CharEntries, ...all: CharChanges[]): CharEntries {
  for (const changes of all) e = mergeEntries(e, stampChanges(changes, { at: ++t, n: 0, by: 'g1' })).merged;
  return e;
}
const levels = (cls: string, from: number, to: number): CharChanges => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [B.level(from + i), { cls, hp: 4 }]));
const groups = (e: CharEntries): SpellGroup[] => spellGroups(deriveCharacter(rules, e), rules);
const group = (e: CharEntries, key: string): SpellGroup => {
  const g = groups(e).find((x) => x.key === key);
  if (!g) throw new Error(`Gruppe ${key} fehlt`);
  return g;
};

const CANTRIPS_1 = B.choice('tw-himmelsgabe', 'zaubertricks', 1);
const CANTRIPS_4 = B.choice('tw-himmelsgabe', 'zaubertricks', 4);

describe('Sturmrufer 4: Zaubertricks aus der Spalte, Antippen verteilt auf die Wahlen', () => {
  const base = apply({}, chooseClassChanges({}, STURMRUFER), levels(STURMRUFER, 2, 4));

  it('eine Gruppe mit Zaubertricks 0/3 aus zwei Wahlen (Stufe 1 ×2, Stufe 4 ×1)', () => {
    const g = group(base, STURMRUFER);
    expect(g).toMatchObject({ classPage: STURMRUFER, title: 'Sturmrufer', ability: 'wis', spells: null, book: null, maxGrade: null });
    expect(g.cantrips).toMatchObject({ kind: 'cantrips', mode: 'known', picked: 0, total: 3 });
    expect(g.cantrips!.choices.map((c) => `${c.level}×${c.count}`)).toEqual(['1×2', '4×1']);
    expect(g.cantrips!.options.map((o) => o.title)).toEqual(['Funkenflug', 'Wetterleuchten', 'Windstoß']);
    expect(quotaText(g.cantrips!)).toBe('0/3 gewählt');
    expect(openSpellCount(groups(base))).toBe(3);
  });

  it('Antippen füllt erst Stufe 1, dann 4, dann „zu viel“ (gespeichert, nur Hinweis); Abwählen trifft den richtigen Pfad', () => {
    let e = base;
    const tap = (id: string): CharChanges => spellToggleChanges(group(e, STURMRUFER).cantrips!, id);
    expect(tap('tw-funkenflug')).toEqual({ [CANTRIPS_1]: ['tw-funkenflug'] });
    e = apply(e, tap('tw-funkenflug'));
    e = apply(e, tap('tw-windstoss'));
    expect(tap('sw-wetterleuchten')).toEqual({ [CANTRIPS_4]: ['sw-wetterleuchten'] });
    e = apply(e, tap('sw-wetterleuchten'));
    let g = group(e, STURMRUFER);
    expect(quotaText(g.cantrips!)).toBe('3/3 gewählt');
    expect(quotaFull(g.cantrips!)).toBe(true);
    expect(openSpellCount([g])).toBe(0);
    expect(g.cantrips!.options.find((o) => o.id === 'sw-wetterleuchten')).toMatchObject({ picked: true, path: CANTRIPS_4 });
    // Abwählen: aus Stufe 1.
    expect(tap('tw-windstoss')).toEqual({ [CANTRIPS_1]: ['tw-funkenflug'] });
    // Ein vierter (es gibt nur drei; zum Prüfen ein Zauber eines anderen Grades aus der Liste): in die letzte Wahl.
    const extra = spellToggleChanges(g.cantrips!, 'tw-donnerruf');
    expect(extra).toEqual({ [CANTRIPS_4]: ['sw-wetterleuchten', 'tw-donnerruf'] });
    e = apply(e, extra);
    g = group(e, STURMRUFER);
    expect(quotaText(g.cantrips!)).toBe('4/3 gewählt – 1 zu viel');
    expect(g.hints).toEqual(['Sturmrufer: 1 Zaubertricks mehr gewählt als vorgesehen.']);
    // Das letzte abwählen macht die Wahl leer (Grabstein).
    expect(spellToggleChanges({ choices: g.cantrips!.choices.filter((c) => c.level === 4).map((c) => ({ ...c, picked: ['x'] })) }, 'x')).toEqual({ [CANTRIPS_4]: null });
  });

  it('zwei Wahlen mit verschiedenen Listen: die engste freie zuerst; sonst rückt ein Gewählter weiter; Zähler je Wahl', () => {
    const c = group(base, STURMRUFER).cantrips!.choices[0]!;
    const make = (path: string, count: number, ids: string[], picked: string[] = []) => ({ ...c, path, count, picked, missing: Math.max(0, count - picked.length), options: ids.map((id) => ({ id, label: id })) });
    const wide = (picked: string[] = []) => make('choice/x/weit/1', 1, ['a', 'b', 'c'], picked);
    const narrow = (picked: string[] = []) => make('choice/x/eng/1', 1, ['a', 'b'], picked);
    expect(spellToggleChanges({ choices: [wide(), narrow()] }, 'a')).toEqual({ 'choice/x/eng/1': ['a'] });
    expect(spellToggleChanges({ choices: [wide(['a']), narrow()] }, 'c')).toEqual({ 'choice/x/weit/1': ['c'], 'choice/x/eng/1': ['a'] });
    // Beim Abwählen rückt Überzähliges nach – auch über eine dritte Wahl.
    expect(spellToggleChanges({ choices: [wide(['a', 'c']), narrow(['b'])] }, 'b')).toEqual({ 'choice/x/weit/1': ['c'], 'choice/x/eng/1': ['a'] });
    expect(spellToggleChanges({ choices: [make('choice/x/eins/1', 1, ['a', 'b'], ['a', 'b']), make('choice/x/zwei/1', 1, ['b', 'c'], ['c']), make('choice/x/drei/1', 1, ['c', 'd'], ['d'])] }, 'd')).toEqual({ 'choice/x/eins/1': ['a'], 'choice/x/zwei/1': ['b'], 'choice/x/drei/1': ['c'] });
    // Nichts lässt sich verschieben: zu viel, aber die andere Wahl bleibt offen – der Zähler sagt beides.
    expect(spellToggleChanges({ choices: [wide(['c']), make('choice/x/fremd/1', 1, ['z'])] }, 'b')).toEqual({ 'choice/x/weit/1': ['c', 'b'] });
    expect(quotaText({ picked: 2, total: 2, open: 1 })).toBe('2/2 gewählt – 1 offen, 1 zu viel');
    expect(quotaFull({ total: 2, open: 1 })).toBe(false);
  });

  it('Zauberwahlen stehen nicht auf den Karten, sondern im Schritt „Zauber“', () => {
    const d = deriveCharacter(rules, base);
    expect(d.choices.filter(isSpellChoice).map((c) => c.path)).toEqual([CANTRIPS_1, CANTRIPS_4]);
  });

  it('ohne Zauberwahlen keine Gruppe', () => {
    expect(groups(apply({}, chooseClassChanges({}, 'tw-srd-waechter')))).toEqual([]);
    expect(groups({})).toEqual([]);
  });
});

describe('Runenschreiber 1 (wie Magier): Zaubertricks und vorbereitete Zauber zählen, Zauberbuch', () => {
  const base = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [B.abilityBase('int')]: 16 });
  const PREP = B.choice(RS_ZAUBERWIRKEN, 'prepared', 1);
  const BOOK = B.choice(RS_ZAUBERBUCH, 'spellbook', 1);

  it('Zaubertricks 0/3, Zauber 0/4 vorbereitet, Zauberbuch 0/6; SG und Angriff aus Int', () => {
    const g = group(base, RUNENSCHREIBER);
    expect(g.cantrips).toMatchObject({ picked: 0, total: 3, mode: 'known' });
    expect(g.spells).toMatchObject({ picked: 0, total: 4, mode: 'prepared' });
    expect(g.book).toMatchObject({ kind: 'book', picked: 0, total: 6 });
    expect(g).toMatchObject({ ability: 'int', attack: 5, dc: 13, maxGrade: 1 });
    expect(g.cantrips!.options.map((o) => o.title)).toEqual(['Froststich', 'Geisterhand', 'Lichtfunke', 'Tintenklecks']);
    expect(openSpellCount([g])).toBe(13);
  });

  it('Grade über den Plätzen: nicht erreichbar, nur ein Hinweis; Erreichbares zuerst nach Grad', () => {
    const g = group(base, RUNENSCHREIBER);
    const nebel = g.spells!.options.find((o) => o.id === 'sw-nebelschritt');
    expect(nebel).toMatchObject({ level: 2, reachable: false, hint: 'Grad noch nicht erreicht' });
    expect(g.spells!.options.filter((o) => o.level === 1).every((o) => o.reachable)).toBe(true);
    expect(g.spells!.options.find((o) => o.id === 'sw-schildrune')?.note).toBe('Bannmagie · 1 Reaktion');
    expect(g.spells!.options.find((o) => o.id === 'sw-schlafsand')?.note).toBe('Konzentration');
    // Stufe 3: Plätze 2. Grades.
    const g3 = group(apply(base, levels(RUNENSCHREIBER, 2, 3)), RUNENSCHREIBER);
    expect(g3.maxGrade).toBe(2);
    expect(g3.spells!.options.find((o) => o.id === 'sw-nebelschritt')?.reachable).toBe(true);
    expect(g3.spells!.total).toBe(6);
  });

  it('mit Zauberbuch: Zauber aus dem Buch stehen beim Vorbereiten oben, die übrigen mit Hinweis (wählbar)', () => {
    const e = apply(base, { [BOOK]: ['sw-schildrune', 'sw-federfall'] });
    const g = group(e, RUNENSCHREIBER);
    expect(g.book!.picked).toBe(2);
    const ids = g.spells!.options.map((o) => o.id);
    expect(ids.slice(0, 2)).toEqual(['sw-federfall', 'sw-schildrune']);
    expect(g.spells!.options.find((o) => o.id === 'sw-runenpfeil')?.hint).toBe('nicht im Zauberbuch');
    expect(g.spells!.options.find((o) => o.id === 'sw-schildrune')?.hint).toBeUndefined();
    // Vorbereiten eines Zaubers aus dem Buch: kein „schon bekannt“.
    expect(g.spells!.options.find((o) => o.id === 'sw-schildrune')?.taken).toBeUndefined();
    const prep = apply(e, spellToggleChanges(g.spells!, 'sw-schildrune'));
    expect(prep[PREP]?.v).toEqual(['sw-schildrune']);
    expect(group(prep, RUNENSCHREIBER).spells!.picked).toBe(1);
  });
});

describe('Mondhüter (wie Kleriker): vorbereitete Zauber, immer Vorbereitetes der Unterklasse', () => {
  it('Stufe 1: Zaubertricks 3, vorbereitet 4, höchster Grad 1', () => {
    const g = group(apply({}, chooseClassChanges({}, MONDHUETER)), MONDHUETER);
    expect(g.cantrips).toMatchObject({ total: 3 });
    expect(g.spells).toMatchObject({ total: 4, mode: 'prepared' });
    expect(g.maxGrade).toBe(1);
    expect(g.always).toEqual([]);
    expect(g.spells!.choices.map((c) => c.path)).toEqual([B.choice(MH_ZAUBERWIRKEN, 'prepared', 1)]);
  });

  it('Stufe 3 mit Pfad der Gezeiten: Mondlicht immer vorbereitet (nur lesen), in der Liste nicht noch einmal (taken)', () => {
    const e = apply({}, chooseClassChanges({}, MONDHUETER), levels(MONDHUETER, 2, 3), { [B.subclass(MONDHUETER)]: GEZEITEN });
    const g = group(e, MONDHUETER);
    expect(g.always).toEqual([{ page: 'sw-mondlicht', title: 'Mondlicht', level: 1, source: 'Pfad der Gezeiten' }]);
    expect(g.spells!.options.find((o) => o.id === 'sw-mondlicht')).toMatchObject({ taken: ['Pfad der Gezeiten'], hint: 'immer vorbereitet (Pfad der Gezeiten)' });
    expect(g.spells!.total).toBe(6);
    expect(g.spells!.choices.map((c) => `${c.level}×${c.count}`)).toEqual(['1×4', '2×1', '3×1']);
  });

  it('Zauber einer anderen Klasse sind „schon bekannt (…)“', () => {
    // Runenschreiber 1 + Mondhüter 1 (Klassenkombination): Lichtfunke steht in beiden Listen.
    const CR = B.choice(RS_ZAUBERWIRKEN, 'cantrips', 1);
    const e = apply({}, chooseClassChanges({}, RUNENSCHREIBER), { [B.level(2)]: { cls: MONDHUETER, hp: 5 } }, { [CR]: ['sw-lichtfunke'] });
    const all = groups(e);
    expect(all.map((g) => g.key)).toEqual([RUNENSCHREIBER, MONDHUETER]);
    const mh = all[1]!;
    expect(mh.cantrips!.options.find((o) => o.id === 'sw-lichtfunke')).toMatchObject({ taken: ['Runenschreiber'], hint: 'schon bekannt (Runenschreiber)' });
    expect(all[0]!.cantrips!.options.find((o) => o.id === 'sw-lichtfunke')?.taken).toBeUndefined();
    // Nicht Wählbares steht am Ende der Liste.
    expect(mh.cantrips!.options[mh.cantrips!.options.length - 1]!.id).toBe('sw-lichtfunke');
  });
});

describe('Andere Quellen: Talent mit Zauberwahlen', () => {
  it('Eingeweihter (über den Hintergrund Gelehrter, Liste des Sturmrufers): eigene Gruppe nach den Klassen', () => {
    const e = apply({}, chooseClassChanges({}, STURMRUFER), { [B.background]: GELEHRTER });
    const all = groups(e);
    expect(all.map((g) => g.title)).toEqual(['Sturmrufer', 'Eingeweihter']);
    const ew = all[1]!;
    expect(ew.classPage).toBeNull();
    expect(ew.cantrips).toMatchObject({ total: 2 });
    expect(ew.spells).toMatchObject({ total: 1, mode: 'prepared' });
    expect(ew.maxGrade).toBe(1);
    expect(ew.key.startsWith(`${EINGEWEIHTER}|`)).toBe(true);
    expect(ew.cantrips!.options.map((o) => o.id)).toEqual(expect.arrayContaining(['tw-funkenflug', 'tw-windstoss']));
  });

  it('Leuchtturmwärter ohne Zauberwahlen: nur die Klasse', () => {
    const e = apply({}, chooseClassChanges({}, STURMRUFER), { [B.background]: LEUCHTTURM });
    expect(groups(e).map((g) => g.key)).toEqual([STURMRUFER]);
  });
});

// ---------------------------------------------------------------- Echter Schnappschuss (SRD 5.2.1)

describe('SRD 5.2.1: Magier, Kleriker und alle Zauberklassen', () => {
  const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
  const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];
  const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
  const plan = planSrdImport(snapshot, byName('structure') as SrdStructure, [], [], 1000);
  const srd = rulesLookup(buildRulesPackage(plan.pages, { now: 0, texts: false }).index.pages);
  const srdGroups = (e: CharEntries) => spellGroups(deriveCharacter(srd, e), srd);

  it('Magier 1: Zaubertricks 0/3, vorbereitete Zauber 0/4, höchster Grad 1; das Talent des Weisen als eigene Gruppe', () => {
    const e = apply({}, chooseClassChanges({}, 'srd521-classes-wizard'), { [B.background]: 'srd521-backgrounds-sage', [B.abilityBase('int')]: 15 });
    const [g, ...rest] = srdGroups(e);
    expect(rest.map((x) => `${x.title}:${x.cantrips?.total}/${x.spells?.total}`)).toEqual(['Eingeweihter der Magie:2/1']);
    expect(rest[0]!.cantrips!.options.every((o) => srd.page(o.id)?.spell?.classes.includes('srd521-classes-wizard'))).toBe(true);
    expect(g).toMatchObject({ title: 'Magier', ability: 'int', attack: 4, dc: 12, maxGrade: 1 });
    expect(quotaText(g!.cantrips!)).toBe('0/3 gewählt');
    expect(quotaText(g!.spells!)).toBe('0/4 gewählt');
    expect(g!.spells!.mode).toBe('prepared');
    expect(g!.cantrips!.options.every((o) => o.level === 0)).toBe(true);
    expect(g!.spells!.options.filter((o) => o.reachable).every((o) => o.level === 1)).toBe(true);
    expect(g!.spells!.options.some((o) => !o.reachable)).toBe(true);
    // Antippen wie im Schritt: erst drei Zaubertricks, dann ist die Wahl voll.
    let x = e;
    for (const o of g!.cantrips!.options.slice(0, 3)) x = apply(x, spellToggleChanges(srdGroups(x)[0]!.cantrips!, o.id));
    expect(quotaText(srdGroups(x)[0]!.cantrips!)).toBe('3/3 gewählt');
  });

  it('Kleriker 1: 3 Zaubertricks, 4 vorbereitete; Kleriker 3 mit Lebensdomäne: Domänenzauber immer vorbereitet', () => {
    const g1 = srdGroups(apply({}, chooseClassChanges({}, 'srd521-classes-cleric')))[0]!;
    expect(g1.cantrips!.total).toBe(3);
    expect(g1.spells).toMatchObject({ total: 4, mode: 'prepared' });
    expect(g1.cantrips!.options.some((o) => o.title === 'Heilige Flamme')).toBe(true);
    const e3 = apply({}, chooseClassChanges({}, 'srd521-classes-cleric'), levels('srd521-classes-cleric', 2, 3), { [B.subclass('srd521-classes-cleric')]: 'srd521-classes-cleric--life-domain' });
    const g3 = srdGroups(e3)[0]!;
    expect(g3.maxGrade).toBe(2);
    expect(g3.always.map((a) => a.page)).toEqual(expect.arrayContaining(['srd521-spells-bless', 'srd521-spells-cure-wounds']));
    expect(g3.spells!.options.find((o) => o.id === 'srd521-spells-bless')?.taken).toEqual(['Domäne des Lebens']);
  });

  it('jede Zauberklasse hat auf Stufe 5 eine Gruppe mit nichtleerer Liste aus ihrer Klasse', () => {
    const casters = srd.withVariant('class').filter((p) => p.rules.some((r) => r.rule.variant === 'class' && r.rule.spellcasting));
    expect(casters.map((p) => p.title).sort()).toEqual(['Barde', 'Druide', 'Hexenmeister', 'Kleriker', 'Magier', 'Paladin', 'Waldläufer', 'Zauberer']);
    for (const cls of casters) {
      const g = srdGroups(apply({}, chooseClassChanges({}, cls.id), levels(cls.id, 2, 5))).find((x) => x.classPage === cls.id);
      expect(g, cls.title).toBeDefined();
      const opts = [...(g!.cantrips?.options ?? []), ...(g!.spells?.options ?? [])];
      expect(opts.length, cls.title).toBeGreaterThan(5);
      expect(opts.every((o) => srd.page(o.id)?.spell?.classes.includes(cls.id)), cls.title).toBe(true);
      expect(g!.maxGrade, cls.title).toBeGreaterThanOrEqual(1);
    }
  });

  // Ohne neu abzuleiten: das Kontingent, wie es nach den Änderungen dasteht.
  const after = (q: SpellQuota, ch: CharChanges): SpellQuota => ({ ...q, choices: q.choices.map((c) => (c.path in ch ? { ...c, picked: (ch[c.path] as string[] | null) ?? [] } : c)) });
  const held = (q: SpellQuota): string[] => q.choices.flatMap((c) => c.picked).sort();
  const over = (q: SpellQuota): number => q.choices.reduce((n, c) => n + Math.max(0, c.picked.length - c.count), 0);
  const quotas = (gs: SpellGroup[]) => gs.flatMap((g) => [g.cantrips, g.spells, g.book].filter((q): q is SpellQuota => q !== null).map((q) => ({ key: `${g.key}|${q.kind}`, q })));

  it('Zauber tauschen, jede Zauberklasse, Stufe 1 bis 20: voll, eins mehr, eines weg – nichts offen, nichts zu viel, kein Zauber verloren', () => {
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    let split = 0;
    for (const cls of srd.withVariant('class').filter((p) => p.rules.some((r) => r.rule.variant === 'class' && r.rule.spellcasting)))
      for (let n = 1; n <= 20; n++) {
        let e = apply({}, chooseClassChanges({}, cls.id), n > 1 ? levels(cls.id, 2, n) : {});
        // Anrufungen und Merkmale mit eigenen Zauberwahlen (Pakt des Buches, Wundertäter, Magier der Natur) dazu.
        const once = new Set<string>();
        for (const c of deriveCharacter(srd, e).choices) {
          if (c.choice.from.from !== 'list') continue;
          const extra = c.choice.from.options.find((o) => o.choices?.some((x) => x.from.from === 'spells' && !x.from.owned));
          if (!extra || c.picked.length || once.has(extra.id)) continue;
          once.add(extra.id);
          e = apply(e, choiceChanges(c.path, [extra.id]));
        }
        const done: CharChanges = {};
        for (const { key, q: start } of quotas(srdGroups(e))) {
          const at = `${cls.title} ${n} ${key}`;
          const ids = start.options.map((o) => o.id);
          let q = start;
          const want = new Set<string>();
          const tap = (id: string): void => {
            const ch = spellToggleChanges(q, id);
            q = after(q, ch);
            Object.assign(done, ch);
            if (!want.delete(id)) want.add(id);
            expect(held(q), at).toEqual([...want].sort());
          };
          const settled = (): void => expect([want.size, over(q)], at).toEqual([q.total, 0]);
          // Zufällig füllen, damit alte und neue Wahlen gemischt voll werden.
          for (const id of ids.map((x) => [rnd(1e6), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, q.total)) tap(id);
          settled();
          if (want.size === ids.length) continue;
          const other = (): string => ids.filter((x) => !want.has(x))[rnd(ids.length - want.size)]!;
          const mine = (): string => [...want][rnd(want.size)]!;
          for (let i = 0; i < 12; i++) {
            const old = mine();
            tap(other());
            tap(old);
            settled();
          }
          // Zwei mehr und zwei weg; dann in der anderen Reihenfolge.
          if (ids.length >= want.size + 2 && want.size >= 2) {
            const olds = [...want].slice(0, 2);
            tap(other());
            tap(other());
            olds.forEach(tap);
            settled();
          }
          tap(mine());
          tap(other());
          settled();
          if (q.choices.length > 1) split++;
        }
        // Gespeichert und neu abgeleitet: auch die Zähler des Schritts sagen „voll“.
        const gs = srdGroups(apply(e, done));
        for (const { key, q } of quotas(gs)) expect(quotaText(q), `${cls.title} ${n} ${key}`).toBe(`${q.total}/${q.total} gewählt`);
        expect(deriveCharacter(srd, apply(e, done)).choices.filter((c) => isSpellChoice(c) && c.missing > 0)).toEqual([]);
      }
    expect(split).toBeGreaterThan(100);
  }, 60_000);

  it('Pakt des Buches: eigenes Kontingent, Tauschen bleibt darin', () => {
    const cls = 'srd521-classes-warlock';
    let e = apply({}, chooseClassChanges({}, cls), levels(cls, 2, 5));
    const inv = deriveCharacter(srd, e).choices.find((c) => c.choice.id === 'invocations')!;
    e = apply(e, choiceChanges(inv.path, ['pakt-des-buches']));
    const tome = () => srdGroups(e).find((g) => g.title === 'Pakt des Buches')!;
    for (const kind of ['cantrips', 'spells'] as const) {
      const ids = tome()[kind]!.options.map((o) => o.id);
      const total = tome()[kind]!.total;
      for (const id of [...ids.slice(0, total + 1), ids[0]!]) e = apply(e, spellToggleChanges(tome()[kind]!, id));
      expect(quotaText(tome()[kind]!)).toBe(`${total}/${total} gewählt`);
    }
    expect(quotaText(srdGroups(e)[0]!.cantrips!)).toMatch(/^0\//);
  });

  it('schon so gespeichert (eine Wahl zu voll, eine leer): zählt als voll, das nächste Antippen räumt auf', () => {
    const cls = 'srd521-classes-bard';
    const e = apply({}, chooseClassChanges({}, cls), levels(cls, 2, 3));
    const q0 = srdGroups(e)[0]!.spells!;
    expect(q0.choices.length).toBeGreaterThan(1);
    const ids = q0.options.slice(0, q0.total).map((o) => o.id);
    const wrong = apply(e, choiceChanges(q0.choices[0]!.path, ids));
    const g = srdGroups(wrong)[0]!;
    expect(quotaText(g.spells!)).toBe(`${q0.total}/${q0.total} gewählt`);
    expect(quotaFull(g.spells!)).toBe(true);
    expect(deriveCharacter(srd, wrong).choices.filter((c) => c.choice.id === 'prepared' && c.missing > 0)).toEqual([]);
    // Gespeichertes bleibt, bis jemand tippt.
    expect(g.spells!.choices[0]!.picked).toEqual(ids);
    const fixed = srdGroups(apply(wrong, spellToggleChanges(g.spells!, ids[0]!)))[0]!.spells!;
    expect(held(fixed)).toEqual(ids.slice(1).sort());
    expect([over(fixed), fixed.open]).toEqual([0, 1]);
  });
});

describe('Mystisches Arkanum: eigene Gruppen je Grad 6–9, nicht im Kontingent der Klasse (WW-06)', () => {
  const SB = 'sb-siegelbinder';
  const ARK = 'sb-siegel-arkanum';
  const PACT = 'sb-paktzauber';
  const pg = (p: Partial<RulesPage> & Pick<RulesPage, 'id' | 'title'>): RulesPage => ({ icon: 'file', parentId: null, order: 0, area: 'rules', kindIds: [], rules: [], levels: null, ...p });
  const grades = [[6, 11], [7, 13], [8, 15], [9, 17]] as const;
  const world: RulesPage[] = [
    pg({
      id: SB,
      title: 'Siegelbinder',
      rules: [{ id: `${SB}-rule`, rule: { variant: 'class', hitDie: 8, primary: ['cha'], spellcasting: 'cha', subclassLevel: 3, effects: [], choices: [], equipment: [] } }],
      levels: {
        title: 'Siegelbinder',
        first: 1,
        last: 20,
        columns: [
          { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
          { id: 'srd521-c-prepared', name: 'Vorbereitete Zauber', type: 'number' },
          { id: 'srd521-c-pact-slots', name: 'Zauberplätze', type: 'number' },
          { id: 'srd521-c-slot-level', name: 'Grad der Plätze', type: 'number' },
        ],
        rows: Array.from({ length: 20 }, (_, i) => ({
          level: i + 1,
          cells: {
            'srd521-c-pact-slots': 2,
            'srd521-c-slot-level': Math.min(5, Math.ceil((i + 1) / 2)),
            ...(i === 0 ? { 'srd521-c-prepared': 2, 'srd521-c-features': [{ id: PACT, label: 'Paktzauber' }] } : {}),
            ...(i === 10 ? { 'srd521-c-features': [{ id: ARK, label: 'Siegel-Arkanum' }] } : {}),
          },
        })),
      },
    }),
    pg({ id: PACT, title: 'Paktzauber', parentId: SB, rules: [{ id: `${PACT}-rule`, rule: { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'prepared', label: 'Vorbereitete Zauber', count: { column: 'srd521-c-prepared' }, from: { from: 'spells', minLevel: 1, maxLevel: 5, mode: 'prepared' } }] } }] }),
    pg({
      id: ARK,
      title: 'Siegel-Arkanum',
      parentId: SB,
      rules: [{
        id: `${ARK}-rule`,
        rule: {
          variant: 'feature',
          levels: [11, 13, 15, 17],
          choices: grades.map(([g, at]) => ({ id: `arcanum-${g}`, label: `Arkanum (${g}. Grad)`, count: 1, at: [at], from: { from: 'spells' as const, minLevel: g, maxLevel: g, mode: 'known' as const, uses: `arcanum-${g}` } })),
          effects: grades.map(([g, at]) => ({ t: 'uses' as const, id: `arcanum-${g}`, label: `Arkanum ${g}. Grad`, count: 1, rest: 'long' as const, level: at })),
        },
      }],
    }),
    ...[1, 5, 6, 7, 8, 9].map((g) => pg({ id: `sb-zauber-${g}`, title: `Siegel ${g}`, area: 'spells', spell: { level: g, classes: [SB] } })),
  ];
  const r = rulesLookup(world);
  const at = (n: number): CharEntries => apply({}, chooseClassChanges({}, SB), levels(SB, 2, n));
  const gs = (e: CharEntries) => spellGroups(deriveCharacter(r, e), r);

  it('Stufe 10: keine eigene Gruppe; Stufe 11: „Arkanum (6. Grad)“ mit einem Zauber des 6. Grades, erreichbar', () => {
    expect(gs(at(10)).map((g) => g.key)).toEqual([SB]);
    const g11 = gs(at(11));
    expect(g11.map((g) => g.key)).toEqual([SB, `${SB}|arcanum-6`]);
    const ark = g11[1]!;
    expect(ark).toMatchObject({ title: 'Arkanum (6. Grad)', ability: 'cha', classPage: null, maxGrade: 6 });
    expect(ark.spells).toMatchObject({ total: 1, picked: 0 });
    expect(ark.spells!.options.map((o) => [o.id, o.reachable])).toEqual([['sb-zauber-6', true]]);
    // Auch die Wahl selbst nennt keinen „Grad noch nicht erreicht“ (Arkanum braucht keinen Platz).
    const choice = deriveCharacter(r, at(11)).choices.find((c) => c.choice.id === 'arcanum-6');
    expect(choice?.options.map((o) => [o.id, o.hint])).toEqual([['sb-zauber-6', undefined]]);
    // Das Kontingent der Klasse bleibt bei Grad 1–5.
    expect(g11[0]!.spells!.options.map((o) => o.level)).toEqual([1, 5]);
    expect(openSpellCount(g11)).toBe(g11[0]!.spells!.total + 1);
  });

  it('Stufe 17: vier Gruppen; gewählter Zauber hat seine eigene Nutzung (1 je Langer Rast)', () => {
    const e17 = at(17);
    expect(gs(e17).map((g) => g.key)).toEqual([SB, ...grades.map(([g]) => `${SB}|arcanum-${g}`)]);
    const picked = apply(e17, spellToggleChanges(gs(e17)[1]!.spells!, 'sb-zauber-6'));
    const d = deriveCharacter(r, picked);
    expect(d.spells.find((s) => s.page === 'sb-zauber-6')?.usesId).toBe('arcanum-6');
    expect(d.play.uses.filter((u) => u.id.startsWith('arcanum-')).map((u) => [u.id, u.max, u.rest])).toEqual(grades.map(([g]) => [`arcanum-${g}`, 1, 'long']));
  });
});
