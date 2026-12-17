/**
 * Zauberwahl (eigener Schritt „Zauber“ im Bau und im Aufstieg, auch auf dem Bogen änderbar; Vorbild D&D Beyond):
 * je Zauberklasse Zaubertricks und vorbereitete bzw. bekannte Zauber aus ihrer Liste, mit Zählern „2/3 gewählt“.
 * Gespeichert wird **nichts Neues**: jede Zauberwahl ist eine Wahl aus den Regelbausteinen (ChoiceFrom 'spells',
 * Pfad `choice/<Quelle>/<Wahl>/<Stufe>`); diese Datei fasst sie je Klasse zusammen und verteilt ein Antippen auf die
 * richtige Wahl. Zu viele sind nur ein Hinweis, nie gesperrt.
 *
 * Liste einer Klasse: Zauberseiten mit `RulesPage.spell.classes` ∋ Klasse (Zeile „Klassen: …“ oder Zauberliste unter
 * der Klasse, rulesPackage) und Grad im Bereich der Wahl.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 4; Feinschliff B5, B6). Besitzer: KERN-B.
 */
import { parseBuildPath } from './build';
import { choiceChanges, highestSlotLevel, type ChoiceState, type Derived } from './character';
import { BOOK_CHOICE, isBookPath, sourceTitle } from './duplicates';
import type { AbilityKey } from './ruleBlocks';
import type { RulesLookup } from './rulesPackage';
import type { CharChanges } from './sheet';

/** Ein Zauber in der Liste des Schritts. */
export interface SpellOption {
  /** Seite des Zaubers (= Kennung der Möglichkeit). */
  id: string;
  title: string;
  /** Grad, 0 = Zaubertrick. */
  level: number;
  /** Schule · Zeitaufwand · Konzentration … (kurz, aus SpellInfo). */
  note?: string;
  /** Gewählt in einer der Wahlen dieses Kontingents; `path` = welche. */
  picked: boolean;
  path: string | null;
  /** Grad mit Plätzen erreicht (Zaubertricks immer); sonst nur ein Hinweis – die UI zeigt standardmäßig nur Erreichbares. */
  reachable: boolean;
  /** Ruhiger Hinweis: „Grad noch nicht erreicht“, „schon bekannt (Elfenabstammung)“, „immer vorbereitet (Domäne)“. */
  hint?: string;
  /** Schon aus einer anderen Quelle da (immer vorbereitet, andere Klasse …): nicht noch einmal wählbar (Bedienhilfe). */
  taken?: string[];
}

/** Ein Kontingent: alle Wahlen einer Art (Zaubertricks bzw. Zauber) einer Gruppe zusammen. */
export interface SpellQuota {
  kind: 'cantrips' | 'spells' | 'book';
  /** 'known' = bekannt (Hexenmeister-Art), 'prepared' = vorbereitet. */
  mode: 'known' | 'prepared';
  picked: number;
  /** Summe der Anzahlen aller Wahlen (Spalte der Klassentabelle bis zur jetzigen Stufe). */
  total: number;
  /** Die Wahlen dahinter (Pfade), nach Stufe. */
  choices: ChoiceState[];
  options: SpellOption[];
}

/** Eine Gruppe im Schritt „Zauber“: eine Zauberklasse oder eine andere Quelle (Spezies, Talent) mit Zauberwahlen. */
export interface SpellGroup {
  /** Klassenseite bzw. Quellseite (eindeutig). */
  key: string;
  classPage: string | null;
  title: string;
  /** Zauberattribut, Zauberangriff, SG (wie im Bogen) – null ohne Attributswerte. */
  ability: AbilityKey | null;
  attack: number | null;
  dc: number | null;
  /** Höchster Grad mit Plätzen dieser Klasse auf ihrer Stufe (highestSlotLevel); null = unbekannt. */
  maxGrade: number | null;
  cantrips: SpellQuota | null;
  spells: SpellQuota | null;
  /** Zauberbuch (Wahl `spellbook`, Magier): steht etwas darin, kommen diese Zauber beim Vorbereiten nach oben, die übrigen
   * tragen „nicht im Zauberbuch“ (wählbar). */
  book: SpellQuota | null;
  /** Immer vorbereitete bzw. gewährte Zauber (Wirkung 'spell', Verweis-Spalte der Unterklasse) – nur lesen. */
  always: { page: string; title: string; level: number; source: string }[];
  hints: string[];
}

/** Ist das eine Zauberwahl (gehört in den Schritt „Zauber“ statt auf die Karte ihres Merkmals)? */
export function isSpellChoice(c: Pick<ChoiceState, 'choice'>): boolean {
  return c.choice.from.from === 'spells';
}

const byLevel = (a: ChoiceState, b: ChoiceState): number => a.level - b.level || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** „Hervorrufung · 1 Aktion · Konzentration“. */
function spellNote(rules: RulesLookup, id: string): string | undefined {
  const s = rules.page(id)?.spell;
  if (!s) return undefined;
  const parts = [s.school, s.castingTime, s.concentration ? 'Konzentration' : undefined, s.ritual ? 'Ritual' : undefined].filter((x): x is string => !!x && x.trim() !== '');
  return parts.length ? parts.join(' · ') : undefined;
}

/** Wohin eine Zauberwahl gehört: zur Klasse (Klasse, Unterklasse, ihre Merkmale) oder zu ihrer eigenen Quelle. */
function groupKey(d: Derived, c: ChoiceState): { key: string; classPage: string | null; owner?: string } {
  if (c.classPage) {
    const cls = d.classes.find((x) => x.page === c.classPage);
    if (cls && (c.source === cls.page || c.source === cls.subclass?.page)) {
      // Zauber mit eigener Nutzung ohne Platz (Mystisches Arkanum: je ein Zauber des 6.–9. Grades, einmal je Langer
      // Rast) sind kein Teil des Kontingents der Klasse: je Wahl eine eigene Gruppe, Grad nach der Wahl.
      if (c.choice.from.from === 'spells' && c.choice.from.uses) return { key: `${cls.page}|${c.choice.id}`, classPage: null, owner: cls.page };
      return { key: cls.page, classPage: cls.page };
    }
  }
  const p = parseBuildPath(c.path);
  const inst = p?.kind === 'choice' ? p.inst : undefined;
  return { key: inst ? `${c.source}|${inst}` : c.source, classPage: null };
}

const pbOf = (level: number): number => 2 + Math.floor((Math.max(1, level) - 1) / 4);

/** Gruppen des Schritts „Zauber“: Klassen in Reihenfolge der Ableitung, dann Spezies/Hintergrund/Talente. */
export function spellGroups(d: Derived, rules: RulesLookup): SpellGroup[] {
  const buckets = new Map<string, { classPage: string | null; source: string; choices: ChoiceState[]; owner?: string }>();
  for (const c of d.choices) {
    if (!isSpellChoice(c)) continue;
    const { key, classPage, owner } = groupKey(d, c);
    const b = buckets.get(key) ?? { classPage, source: c.source, choices: [], ...(owner ? { owner } : {}) };
    b.choices.push(c);
    buckets.set(key, b);
  }
  const classOrder = d.classes.map((c) => c.page);
  // Eigene Gruppen einer Klasse (Arkanum) direkt nach ihrer Klasse, nach Grad.
  const rank = (k: string): number => {
    const b = buckets.get(k)!;
    const i = classOrder.indexOf(b.owner ?? k);
    return (i < 0 ? classOrder.length : i) * 100 + (b.owner ? 1 + (b.choices[0]!.choice.from.from === 'spells' ? (b.choices[0]!.choice.from as { minLevel: number }).minLevel : 0) : 0);
  };
  const keys = [...buckets.keys()].sort((a, b) => rank(a) - rank(b));
  const titles = new Map<string, number>();
  for (const k of keys) {
    const b = buckets.get(k)!;
    const t = b.classPage ? k : sourceTitle(d, b.source, rules);
    titles.set(t, (titles.get(t) ?? 0) + 1);
  }
  const STEP_NAMES: Record<string, string> = { class: 'Klasse', background: 'Hintergrund', species: 'Spezies', base: 'Grundlage', abilities: 'Attribute', equipment: 'Ausrüstung' };

  return keys.map((key): SpellGroup => {
    const b = buckets.get(key)!;
    const cls = b.classPage ? d.classes.find((x) => x.page === b.classPage) ?? null : null;
    const ownerCls = b.owner ? d.classes.find((x) => x.page === b.owner) ?? null : null;
    let title = cls ? cls.title : ownerCls ? b.choices[0]!.choice.label || ownerCls.title : sourceTitle(d, b.source, rules);
    if (!cls && !ownerCls && (titles.get(title) ?? 0) > 1) title = `${title} (${STEP_NAMES[b.choices[0]!.step] ?? b.choices[0]!.step})`;
    const groupPaths = new Set(b.choices.map((c) => c.path));
    const groupSources = new Set<string>(cls ? [cls.page, ...(cls.subclass ? [cls.subclass.page] : [])] : [b.source]);

    // Höchster Grad: aus den Plätzen der Klasse (bzw. der Unterklasse, Drittel-Zauberer), sonst aus den Wahlen.
    let maxGrade: number | null;
    if (cls) {
      maxGrade = highestSlotLevel(rules.page(cls.page)?.levels, cls.level);
      if (maxGrade === null && cls.subclass) maxGrade = highestSlotLevel(rules.page(cls.subclass.page)?.levels, cls.level);
    } else {
      maxGrade = Math.max(...b.choices.map((c) => (c.choice.from.from === 'spells' ? c.choice.from.maxLevel : 0)));
    }

    // Zauberattribut, Angriff, SG.
    const first = b.choices[0]!.choice.from;
    const fromSpells = d.spells.find((s) => s.path !== undefined && groupPaths.has(s.path))?.ability ?? null;
    const own: AbilityKey | null = first.from === 'spells' && first.ability ? first.ability : null;
    const ability: AbilityKey | null = (cls ? cls.spellcasting : null) ?? own ?? (ownerCls ? ownerCls.spellcasting : null) ?? fromSpells;
    const mod = ability ? d.abilities[ability].mod : null;
    const pb = pbOf(d.level);
    const attack = mod === null ? null : pb + mod;
    const dc = mod === null ? null : 8 + pb + mod;

    // Immer Vorbereitetes dieser Gruppe.
    const always = d.spells
      .filter((s) => s.always && groupSources.has(s.source))
      .map((s) => ({ page: s.page, title: rules.page(s.page)?.title ?? s.page, level: rules.page(s.page)?.spell?.level ?? 0, source: sourceTitle(d, s.source, rules) }))
      .filter((x, i, all) => all.findIndex((y) => y.page === x.page) === i)
      .sort((x, y) => x.level - y.level || x.title.localeCompare(y.title, 'de'));

    /** Andere Quellen eines Zaubers (nicht diese Gruppe, nicht das Zauberbuch). */
    const takenBy = (id: string): { titles: string[]; always: boolean } => {
      const src = d.spells.filter((s) => s.page === id && !(s.path !== undefined && groupPaths.has(s.path)) && !isBookPath(s.path));
      return { titles: [...new Set(src.map((s) => sourceTitle(d, s.source, rules)))], always: src.some((s) => s.always) };
    };

    const quota = (kind: SpellQuota['kind'], list: ChoiceState[], book: ReadonlySet<string> | null): SpellQuota | null => {
      if (!list.length) return null;
      const choices = [...list].sort(byLevel);
      const ids: string[] = [];
      const seen = new Set<string>();
      for (const c of choices)
        for (const o of c.options)
          if (!seen.has(o.id)) {
            seen.add(o.id);
            ids.push(o.id);
          }
      const options = ids.map((id): SpellOption => {
        const page = rules.page(id);
        const level = page?.spell?.level ?? 0;
        const holder = choices.find((c) => c.picked.includes(id)) ?? null;
        const reachable = level === 0 || maxGrade === null || level <= maxGrade;
        const o: SpellOption = { id, title: page?.title ?? choices.flatMap((c) => c.options).find((x) => x.id === id)?.label ?? id, level, picked: holder !== null, path: holder?.path ?? null, reachable };
        const note = spellNote(rules, id);
        if (note) o.note = note;
        const hints: string[] = [];
        if (!reachable) hints.push('Grad noch nicht erreicht');
        if (book && level > 0 && !book.has(id)) hints.push('nicht im Zauberbuch');
        if (kind !== 'book') {
          const t = takenBy(id);
          if (t.titles.length) {
            o.taken = t.titles;
            hints.push(`${t.always ? 'immer vorbereitet' : 'schon bekannt'} (${t.titles.join(', ')})`);
          }
        }
        if (hints.length) o.hint = hints.join(' · ');
        return o;
      });
      const inBook = (o: SpellOption): number => (book && o.level > 0 ? (book.has(o.id) ? 0 : 1) : 0);
      // Was die Figur schon aus einer anderen Quelle hat (nicht wählbar), steht am Ende.
      const taken = (o: SpellOption): number => (!o.picked && o.taken?.length ? 1 : 0);
      options.sort((x, y) => taken(x) - taken(y) || inBook(x) - inBook(y) || x.level - y.level || x.title.localeCompare(y.title, 'de'));
      const from = choices[0]!.choice.from;
      return {
        kind,
        mode: from.from === 'spells' ? from.mode : 'known',
        picked: choices.reduce((n, c) => n + new Set(c.picked).size, 0),
        total: choices.reduce((n, c) => n + c.count, 0),
        choices,
        options,
      };
    };

    const bookChoices = b.choices.filter((c) => c.choice.id === BOOK_CHOICE);
    const cantripChoices = b.choices.filter((c) => c.choice.id !== BOOK_CHOICE && c.choice.from.from === 'spells' && c.choice.from.maxLevel === 0);
    const spellChoices = b.choices.filter((c) => c.choice.id !== BOOK_CHOICE && !cantripChoices.includes(c));
    const book = quota('book', bookChoices, null);
    const bookIds = book && bookChoices.some((c) => c.picked.length) ? new Set(bookChoices.flatMap((c) => c.picked)) : null;
    const cantrips = quota('cantrips', cantripChoices, null);
    const spells = quota('spells', spellChoices, bookIds);

    const hints: string[] = [];
    for (const q of [cantrips, spells, book]) {
      if (!q) continue;
      const over = q.picked - q.total;
      const what = q.kind === 'cantrips' ? 'Zaubertricks' : q.kind === 'book' ? 'Zauber im Zauberbuch' : 'Zauber';
      if (over > 0) hints.push(`${title}: ${over} ${what} mehr gewählt als vorgesehen.`);
      for (const o of q.options) if (o.picked && !o.reachable) hints.push(`${o.title}: Grad noch nicht erreicht.`);
    }

    return { key, classPage: cls?.page ?? null, title, ability, attack, dc, maxGrade, cantrips, spells, book, always, hints };
  });
}

/**
 * Einen Zauber an- oder abwählen. Gewählt → aus seiner Wahl entfernen. Sonst → in die erste Wahl mit `missing > 0`
 * (niedrigste Stufe zuerst), sind alle voll, in die letzte (zu viele = Hinweis im Zähler, nie gesperrt).
 */
export function spellToggleChanges(q: Pick<SpellQuota, 'choices'>, spellId: string): CharChanges {
  const holder = q.choices.find((c) => c.picked.includes(spellId));
  if (holder) return choiceChanges(holder.path, holder.picked.filter((x) => x !== spellId));
  const sorted = [...q.choices].sort(byLevel);
  const target = sorted.find((c) => c.missing > 0) ?? sorted[sorted.length - 1];
  if (!target) return {};
  return choiceChanges(target.path, [...target.picked, spellId]);
}

/** „2/3 gewählt“, „3/3 gewählt“, „4/3 gewählt – 1 zu viel“. */
export function quotaText(q: Pick<SpellQuota, 'picked' | 'total'>): string {
  const over = q.picked - q.total;
  return over > 0 ? `${q.picked}/${q.total} gewählt – ${over} zu viel` : `${q.picked}/${q.total} gewählt`;
}

/** Ist das Kontingent voll (für das kurze Gold beim Vollwerden)? */
export const quotaFull = (q: Pick<SpellQuota, 'picked' | 'total'>): boolean => q.total > 0 && q.picked >= q.total;

/** Offene Zauberwahlen (Summe `missing` aller Kontingente) – „!“ am Schritt „Zauber“. */
export function openSpellCount(groups: readonly SpellGroup[]): number {
  return groups.reduce((n, g) => n + [g.cantrips, g.spells, g.book].reduce((m, q) => m + (q ? Math.max(0, q.total - q.picked) : 0), 0), 0);
}
