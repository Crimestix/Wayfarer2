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
import { choiceChanges, highestSlotLevel, type ChoiceState, type Derived } from './character';
import { isBookPath, sourceTitle } from './duplicates';
import { ABILITY_KEYS, type AbilityKey } from './ruleBlocks';
import type { RulesLookup } from './rulesPackage';
import { normalize } from './search';
import { balancePicks, byChoiceLevel, byNarrow, freeSlots, spellGroupKey, spellQuotaKind } from './spellBalance';
import type { CharChanges } from './sheet';

/** Ein Zauber in der Liste des Schritts. */
export interface SpellOption {
  /** Seite des Zaubers (= Kennung der Möglichkeit). */
  id: string;
  title: string;
  /** Grad, 0 = Zaubertrick. */
  level: number;
  /** Zweitnamen der Seite (englischer Name) für die Suche; fehlt = keine. */
  aliases?: string[];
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
  /** Noch offene Plätze, je Wahl gezählt: Überzähliges einer anderen Wahl füllt sie nur, wenn die offene es anbietet. */
  open: number;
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

/**
 * Ist das eine Zauberwahl (gehört in den Schritt „Zauber“ statt auf die Karte ihres Merkmals)? Wahlen, die nur einen
 * schon bekannten Zauber benennen (`owned`: Qualvoller Strahl), sind keine: sie stehen als Auswahlfeld auf ihrer Karte.
 */
export function isSpellChoice(c: Pick<ChoiceState, 'choice'>): boolean {
  return c.choice.from.from === 'spells' && !c.choice.from.owned;
}

/** „Hervorrufung · 1 Aktion · Konzentration“. */
function spellNote(rules: RulesLookup, id: string): string | undefined {
  const s = rules.page(id)?.spell;
  if (!s) return undefined;
  const parts = [s.school, s.castingTime, s.concentration ? 'Konzentration' : undefined, s.ritual ? 'Ritual' : undefined].filter((x): x is string => !!x && x.trim() !== '');
  return parts.length ? parts.join(' · ') : undefined;
}

const pbOf = (level: number): number => 2 + Math.floor((Math.max(1, level) - 1) / 4);

/** Gruppen des Schritts „Zauber“: Klassen in Reihenfolge der Ableitung, dann Spezies/Hintergrund/Talente. */
export function spellGroups(d: Derived, rules: RulesLookup): SpellGroup[] {
  const buckets = new Map<string, { classPage: string | null; source: string; choices: ChoiceState[]; owner?: string; title?: string }>();
  for (const c of d.choices) {
    if (!isSpellChoice(c)) continue;
    const { key, classPage, owner, title } = spellGroupKey(d.classes, c, rules);
    const b = buckets.get(key) ?? { classPage, source: c.source, choices: [], ...(owner ? { owner } : {}), ...(title ? { title } : {}) };
    b.choices.push(c);
    buckets.set(key, b);
  }
  const chosenPaths = new Set([...buckets.values()].flatMap((b) => b.choices.map((c) => c.path)));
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
    let title = cls ? cls.title : ownerCls ? b.title ?? (b.choices[0]!.choice.label || ownerCls.title) : sourceTitle(d, b.source, rules);
    if (!cls && !ownerCls && (titles.get(title) ?? 0) > 1) title = `${title} (${STEP_NAMES[b.choices[0]!.step] ?? b.choices[0]!.step})`;
    const groupPaths = new Set(b.choices.map((c) => c.path));
    const groupSources = new Set<string>(cls ? [cls.page, ...(cls.subclass ? [cls.subclass.page] : [])] : [b.source]);

    const alwaysGroup = b.choices.every((c) => c.choice.from.from === 'spells' && c.choice.from.always === true);

    // Höchster Grad: aus den Plätzen der Klasse (bzw. der Unterklasse, Drittel-Zauberer), sonst aus den Wahlen.
    let maxGrade: number | null;
    if (cls) {
      maxGrade = highestSlotLevel(rules.page(cls.page)?.levels, cls.level);
      if (maxGrade === null && cls.subclass) maxGrade = highestSlotLevel(rules.page(cls.subclass.page)?.levels, cls.level);
    } else {
      maxGrade = Math.max(...b.choices.map((c) => (c.choice.from.from === 'spells' ? c.choice.from.maxLevel : 0)));
      // Immer vorbereitete Zauber werden mit den Plätzen der Klasse gewirkt – höher als diese geht nicht.
      const slotTop = ownerCls && alwaysGroup ? highestSlotLevel(rules.page(ownerCls.page)?.levels, ownerCls.level) : null;
      if (slotTop !== null) maxGrade = Math.min(maxGrade, slotTop);
    }

    // Zauberattribut, Angriff, SG.
    const first = b.choices[0]!.choice.from;
    const fromSpells = d.spells.find((s) => s.path !== undefined && groupPaths.has(s.path))?.ability ?? null;
    const own: AbilityKey | null = first.from === 'spells' && first.ability ? first.ability : null;
    // Attribut selbst gewählt (Eingeweihter der Magie, Erbe): die Wahl gilt, auch bevor ein Zauber gewählt ist.
    const abilityChoice = first.from === 'spells' ? first.abilityChoice : undefined;
    const pickedAbility = abilityChoice === undefined ? undefined : d.choices.find((c) => c.choice.id === abilityChoice && c.card === b.choices[0]!.card && c.classPage === b.choices[0]!.classPage)?.picked[0];
    const chosen = ABILITY_KEYS.find((k) => k === pickedAbility) ?? null;
    const ability: AbilityKey | null = (cls ? cls.spellcasting : null) ?? chosen ?? (abilityChoice === undefined ? null : fromSpells) ?? own ?? (ownerCls ? ownerCls.spellcasting : null) ?? fromSpells;
    const mod = ability ? d.abilities[ability].mod : null;
    const pb = pbOf(d.level);
    const attack = mod === null ? null : pb + mod;
    const dc = mod === null ? null : 8 + pb + mod;

    // Immer Vorbereitetes dieser Gruppe.
    const always = d.spells
      .filter((s) => s.always && groupSources.has(s.source) && !(s.path !== undefined && chosenPaths.has(s.path)) && !(ownerCls && (alwaysGroup || b.title !== undefined)))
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
      const choices = [...list].sort(byChoiceLevel);
      const settled = balancePicks(choices);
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
        if (page?.aliases?.length) o.aliases = [...page.aliases];
        const hints: string[] = [];
        if (!reachable) hints.push('Grad noch nicht erreicht');
        if (book && level > 0 && !book.has(id)) hints.push('nicht im Zauberbuch');
        if (kind !== 'book') {
          const t = takenBy(id);
          if (t.titles.length) {
            o.taken = t.titles;
            const free = holder && t.always && !alwaysGroup ? ' – hier abwählen, der Platz wird frei' : '';
            hints.push(`${t.always ? 'immer vorbereitet' : 'schon bekannt'} (${t.titles.join(', ')})${free}`);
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
        open: choices.reduce((n, c) => n + Math.max(0, freeSlots({ count: c.count, picked: settled.get(c.path) ?? c.picked })), 0),
        choices,
        options,
      };
    };

    const bookChoices = b.choices.filter((c) => spellQuotaKind(c) === 'book');
    const cantripChoices = b.choices.filter((c) => spellQuotaKind(c) === 'cantrips');
    const spellChoices = b.choices.filter((c) => spellQuotaKind(c) === 'spells');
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
 * Einen Zauber an- oder abwählen. Gewählt → aus seiner Wahl entfernen. Sonst → in die engste freie Wahl, die diesen
 * Zauber anbietet (wenigste Möglichkeiten, dann niedrigste Stufe), ohne freie in die letzte passende. Danach rückt
 * Überzähliges in offene Wahlen, die es anbieten: beim Tauschen (erst der neue, dann der alte) bleibt so nichts offen und
 * nichts zu viel. Was keinen Platz findet, ist nur ein Hinweis im Zähler, nie gesperrt.
 */
export function spellToggleChanges(q: Pick<SpellQuota, 'choices'>, spellId: string): CharChanges {
  const all = [...q.choices].sort(byChoiceLevel);
  let target = all.find((c) => c.picked.includes(spellId));
  let picked: string[];
  if (target) picked = target.picked.filter((x) => x !== spellId);
  else {
    const offering = all.filter((c) => c.options.some((o) => o.id === spellId));
    const sorted = offering.length ? offering : all;
    target = sorted.filter((c) => freeSlots(c) > 0).sort(byNarrow)[0] ?? sorted[sorted.length - 1];
    if (!target) return {};
    picked = [...target.picked, spellId];
  }
  const { path } = target;
  const moved = balancePicks(all.map((c) => (c.path === path ? { ...c, picked } : c)));
  return Object.assign({}, ...[...new Map([[path, picked], ...moved])].map(([p, list]) => choiceChanges(p, list))) as CharChanges;
}

/** Passt ein Zauber zur Suche? Titel oder Zweitname („Fireball“), ohne Groß-/Kleinschreibung und Umlautpunkte. */
export function spellOptionMatches(o: Pick<SpellOption, 'title' | 'aliases'>, query: string): boolean {
  const q = normalize(query.trim());
  return q === '' || [o.title, ...(o.aliases ?? [])].some((t) => normalize(t).includes(q));
}

/** „2/3 gewählt“, „3/3 gewählt“, „4/3 gewählt – 1 zu viel“; verteilt auf ungleiche Wahlen auch „5/5 gewählt – 1 offen, 1 zu viel“. */
export function quotaText(q: Pick<SpellQuota, 'picked' | 'total' | 'open'>): string {
  const over = q.picked - q.total + q.open;
  const notes = [over > 0 && q.open > 0 ? `${q.open} offen` : '', over > 0 ? `${over} zu viel` : ''].filter(Boolean);
  return `${q.picked}/${q.total} gewählt${notes.length ? ` – ${notes.join(', ')}` : ''}`;
}

/** Ist das Kontingent voll (für das kurze Gold beim Vollwerden)? */
export const quotaFull = (q: Pick<SpellQuota, 'total' | 'open'>): boolean => q.total > 0 && q.open === 0;

/** Offene Zauberwahlen (Summe `open` aller Kontingente) – „!“ am Schritt „Zauber“. */
export function openSpellCount(groups: readonly SpellGroup[]): number {
  return groups.reduce((n, g) => n + [g.cantrips, g.spells, g.book].reduce((m, q) => m + (q?.open ?? 0), 0), 0);
}
