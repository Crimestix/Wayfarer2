/**
 * Was ein magischer Gegenstand bewirkt, gelesen aus seinem Regeltext (deutsch wie im SRD 5.2.1, englisch wie in den
 * gängigen Online-Quellen) – für den SRD-Baustein (domain/srdItems) und den Einfüge-Import (domain/pasteRules). Rein.
 *
 * Erkannt werden nur feste Satzbauarten; alles andere bleibt Text (nie geraten). Was halb passt (Bedingung „sofern du
 * keine Rüstung trägst“, Würfel als Anzahl der Ladungen), wird ein Hinweis zum Nachtragen.
 */
import { CONDITION_TYPES, DAMAGE_TYPES, LANGUAGES, type AbilityKey, type Activation, type Choice, type ConditionKey, type DamageType, type Effect, type ItemBase, type ItemNeeds, type RuleBlock, type SenseKey, type SpeedMode } from './ruleBlocks';
import { SKILLS } from './sheet';

/** Ein Satz des Textes, mit den Seiten, auf die er verweist (Zauber im SRD). */
export interface ItemSentence {
  text: string;
  refs?: string[];
}

export interface ItemTextResult {
  effects: Effect[];
  choices: Choice[];
  /** Halb Erkanntes zum Nachtragen („Bonus auf die RK nur ohne Rüstung“). */
  unsure: string[];
}

const NUMBER_WORDS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4, fünf: 5, five: 5, sechs: 6, six: 6, sieben: 7, seven: 7,
  acht: 8, eight: 8, neun: 9, nine: 9, zehn: 10, ten: 10, elf: 11, eleven: 11, zwölf: 12, twelve: 12, fünfzehn: 15, fifteen: 15, achtzehn: 18,
  zwanzig: 20, twenty: 20, dreißig: 30, thirty: 30, fünfzig: 50, fifty: 50,
};
const numberOf = (w: string): number | null => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w.toLocaleLowerCase('de')] ?? null);

const ABILITY_WORDS: [RegExp, AbilityKey][] = [
  [/^(?:stärke|strength)/i, 'str'],
  [/^(?:geschicklichkeit|dexterity)/i, 'dex'],
  [/^(?:konstitution|constitution)/i, 'con'],
  [/^(?:intelligenz|intelligence)/i, 'int'],
  [/^(?:weisheit|wisdom)/i, 'wis'],
  [/^(?:charisma)/i, 'cha'],
];
const abilityOf = (w: string): AbilityKey | null => ABILITY_WORDS.find(([re]) => re.test(w.trim()))?.[1] ?? null;

const DAMAGE_EN: Record<string, DamageType> = {
  acid: 'acid', bludgeoning: 'bludgeoning', cold: 'cold', fire: 'fire', force: 'force', lightning: 'lightning', necrotic: 'necrotic',
  piercing: 'piercing', poison: 'poison', psychic: 'psychic', radiant: 'radiant', slashing: 'slashing', thunder: 'thunder',
};
/** Schadensart aus „Feuer“, „Feuerschaden“, „fire“. */
export function damageOf(w: string): DamageType | null {
  const t = w.trim().toLocaleLowerCase('de').replace(/schaden$/, '');
  return DAMAGE_EN[t] ?? DAMAGE_TYPES.find((d) => d.label.toLocaleLowerCase('de') === t)?.key ?? null;
}

/** Würfelangabe deutsch: „1d6 + 1“ → „1W6+1“. */
const diceDe = (s: string): string => s.replace(/\s+/g, '').replace(/d/gi, 'W');

/** Wahl „+1/+2/+3“ (Bonus nach Seltenheit) mit der Wirkung je Stufe. */
export function bonusChoice(effect: (n: number) => Effect): Choice {
  return { id: 'bonus', label: 'Bonus', count: 1, from: { from: 'list', options: [1, 2, 3].map((n) => ({ id: `plus${n}`, label: `+${n}`, effects: [effect(n)] })) } };
}

/** Wahl einer Schadensart (Ring der Resistenz …). */
export function damageChoice(): Choice {
  return { id: 'damage', label: 'Schadensart', count: 1, from: { from: 'list', options: DAMAGE_TYPES.map((d) => ({ id: d.key, label: d.label, effects: [{ t: 'resist', damage: [d.key] }] })) } };
}

/** Meter aus einer gedruckten Zahl: Fuß (englisch) werden umgerechnet (ft / 5 × 1,5), Zahlwörter gelesen. */
function metersOf(raw: string, feet: boolean): number | null {
  const t = raw.trim().replace(',', '.');
  const n = /^\d+(?:\.\d+)?$/.test(t) ? Number(t) : numberOf(t);
  if (n === null || !(n > 0)) return null;
  return feet ? Math.round((n / 5) * 1.5 * 10) / 10 : n;
}

/**
 * Reichweite einer Telepathie in Metern: „telepathy with a range of 30 feet“, „telepathy out to 60 feet“, „speak
 * telepathically … within 30 feet“, „Telepathie mit einer Reichweite von 9 Metern“, „telepathisch … im Umkreis von 18 m“.
 * Gemeinsam für Gegenstände und eingefügte Merkmale.
 */
export function telepathyMetersOf(s: string): number | null {
  const en = /\btelepath(?:y|ically)\b[^.]*?\b(?:range of|out to|within|up to) (\d+|[a-z]+) (?:feet|foot|ft)\b/i.exec(s);
  if (en) return metersOf(en[1]!, true);
  const de = /(?<![\p{L}])(?:Telepathie|telepathisch)(?![\p{L}])[^.]*?(?:Reichweite von|im Umkreis von|innerhalb von|auf bis zu|bis zu) (\d+(?:[.,]\d+)?|\p{L}+) ?(?:Metern|Meter|m)(?![\p{L}])/iu.exec(s);
  if (de) return metersOf(de[1]!, false);
  return null;
}

const SPEED_WORD: [RegExp, SpeedMode][] = [
  [/^(?:flug|fly|flying)$/i, 'fly'],
  [/^(?:schwimm|swim|swimming)$/i, 'swim'],
  [/^(?:kletter|climb|climbing)$/i, 'climb'],
  [/^(?:grab|burrow|burrowing)$/i, 'burrow'],
];
const speedOf = (w: string): SpeedMode | null => SPEED_WORD.find(([re]) => re.test(w.trim()))?.[1] ?? null;

const SENSE_WORD: [RegExp, SenseKey][] = [
  [/Dunkelsicht|Darkvision/i, 'darkvision'],
  [/Blindsicht|Blindsight/i, 'blindsight'],
  [/Erschütterungssinn|Tremorsense/i, 'tremorsense'],
  [/Wahrer Blick|Truesight/i, 'truesight'],
];

/** Schadensarten deutsch am Wortanfang („Hieb-, Stich- und Wuchtschaden“, „psychischen Schaden“). */
const DAMAGE_STEMS: [string, DamageType][] = [
  ['hieb', 'slashing'], ['stich', 'piercing'], ['wucht', 'bludgeoning'], ['feuer', 'fire'], ['kälte', 'cold'], ['säure', 'acid'],
  ['blitz', 'lightning'], ['gift', 'poison'], ['schall', 'thunder'], ['energie', 'force'], ['nekrot', 'necrotic'], ['psych', 'psychic'],
  ['gleißend', 'radiant'],
];
function damagesIn(clause: string): DamageType[] {
  const out: DamageType[] = [];
  for (const w of clause.toLocaleLowerCase('de').split(/[^a-zäöüß]+/)) {
    const d = DAMAGE_EN[w] ?? DAMAGE_STEMS.find(([stem]) => w.startsWith(stem))?.[1];
    if (d && !out.includes(d)) out.push(d);
  }
  return out;
}
const CONDITION_EN: Record<string, ConditionKey> = {
  blinded: 'blinded', charmed: 'charmed', deafened: 'deafened', frightened: 'frightened', grappled: 'grappled', incapacitated: 'incapacitated',
  invisible: 'invisible', paralyzed: 'paralyzed', petrified: 'petrified', poisoned: 'poisoned', prone: 'prone', restrained: 'restrained',
  stunned: 'stunned', unconscious: 'unconscious',
};
function conditionsIn(clause: string): ConditionKey[] {
  const out: ConditionKey[] = [];
  for (const w of clause.toLocaleLowerCase('de').split(/[^a-zäöüß]+/)) {
    const c = CONDITION_EN[w] ?? CONDITION_TYPES.find((x) => x.label.toLocaleLowerCase('de') === w)?.key;
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

const LANGUAGE_EN: Record<string, string> = {
  common: 'common', draconic: 'draconic', dwarvish: 'dwarvish', elvish: 'elvish', giant: 'giant', gnomish: 'gnomish', goblin: 'goblin',
  halfling: 'halfling', orc: 'orc', abyssal: 'abyssal', celestial: 'celestial', 'deep speech': 'deep-speech', druidic: 'druidic',
  infernal: 'infernal', primordial: 'primordial', sylvan: 'sylvan', undercommon: 'undercommon',
};
function languagesIn(list: string): string[] {
  const out: string[] = [];
  for (const raw of list.split(/\s*(?:,|\band\b|\bor\b|\bund\b|\boder\b)\s*/i)) {
    const w = raw.replace(/^(?:the|die|das)\s+/i, '').trim().toLocaleLowerCase('de');
    const k = LANGUAGE_EN[w] ?? LANGUAGES.find((l) => l.label.toLocaleLowerCase('de') === w)?.key;
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** Zeitweise oder erst nach einer Aktivierung („eine Stunde lang“, „for 1 hour“, „um … zu werden“): keine Dauerwirkung. */
const TEMPORARY = /\b(?:Stunden? lang|Minuten? lang|Runden? lang|nächsten (?:zehn |\d+ )?(?:Minuten|Stunden)|zu werden|zu erhalten|zu verfügen|bis zum Ende|for (?:1|one|an?|\d+|up to \d+) (?:minute|hour|round)s?|until the (?:end|start) of|to become|to gain|to give yourself|Sensor|sensor)\b/i;
/** Eine Aktivierung im Satz (dann gilt die Wirkung nur danach). */
const ACTIVATED = /\b(?:magische Aktion|Magie-Aktion|Bonusaktion|Reaktion|Magic action|Bonus Action|Reaction|Ladung|charge)/i;
/** Zeitweise Gegenstände (Aktivierung mit Dauer): Bewegungen gelten nur, wenn der Satz vom Tragen spricht. */
const TIMED_ITEM = /\b(?:Stunden? lang|Stunde vergangen|Minuten? lang|for (?:1|one|an?|\d+) (?:minute|hour)s?|hour passes|until (?:1|one) hour)\b/i;
const WORN = /\b(?:trägst|hältst|angelegt|while (?:wearing|holding)|wear(?:ing)? (?:this|these|it)|hold(?:ing)? (?:this|it))\b|^\p{L}[\p{L} -]{0,30}:\s/iu;
/** Eigenschaften einer einzelnen Spielart („Feuer: …“ beim Ring der Elementarherrschaft) gelten nicht für jedes Exemplar. */
const ELEMENT_LABEL = /^(?:Erde|Feuer|Luft|Wasser|Earth|Fire|Air|Water):\s/i;

/** Aktionsart einer Aktivierung, die der Träger ausführt („kannst du eine magische Aktion ausführen“, „As a Magic action“). */
function activationOf(s: string): Activation | null {
  const hits: { at: number; a: Activation }[] = [];
  const find = (re: RegExp, a: Activation) => {
    const m = re.exec(s);
    if (m) hits.push({ at: m.index, a });
  };
  if (/\b(?:kannst du|du kannst|Du kannst)\b/.test(s)) {
    find(/\b(?:eine|als) (?:magische Aktion|Magie-Aktion|Aktion „Magie“)/i, 'action');
    find(/\b(?:eine|als) Bonusaktion\b/i, 'bonus');
    find(/\b(?:eine|als) Reaktion\b/i, 'reaction');
  }
  if (/\byou can\b|\bAs an? (?:Magic action|Bonus Action|Reaction)\b/i.test(s)) {
    find(/\b(?:take|use|As) an? Magic action\b/i, 'action');
    find(/\b(?:take|use|As) an? Bonus Action\b/i, 'bonus');
    find(/\b(?:take|use|As) an? Reaction\b/i, 'reaction');
  }
  // „… bis du eine Bonusaktion ausführst, um … zu beenden“ / „until you take a Bonus Action to end it“: beendet nur.
  const end = /\b(?:bis du|until you)\b/i.exec(s);
  const real = hits.filter((h) => !end || h.at < end.index);
  real.sort((a, b) => a.at - b.at);
  return real[0]?.a ?? null;
}

/** Einmal bis zum nächsten Morgengrauen (ohne Ladungen): Anzahl der Nutzungen; null = kein solcher Satz. */
function dawnOnce(s: string): number | null {
  if (!/\berst (?:ab dem|im) nächsten Morgengrauen (?:erneut|wieder)\b|\bcan(?:'t|’t|not) (?:be used|use (?:it|this property)|cast (?:it|this spell)|do so) (?:again|this way again)[^.]*?until the next dawn\b|\buntil the next dawn\b[^.]*\b(?:can't|can’t|cannot)\b/i.test(s)) return null;
  const n = /\b(?:Wurden|Nachdem|after|once)\s+(zwei|drei|vier|fünf|two|three|four|five|\d+)\b/i.exec(s);
  return n ? numberOf(n[1]!) ?? 1 : 1;
}

/**
 * Wirkungen aus den Sätzen eines Gegenstandstextes. `weaponLike`: der Gegenstand ist eine Waffe (dann gilt ein Bonus auf
 * Angriff und Schaden nur für sie); `armorLike`: eine Rüstung oder ein Schild.
 *
 * Erkannt (deutsch wie im SRD, englisch wie bei D&D Beyond): RK, Rettungswürfe, Attribut auf Wert, magische Waffe,
 * Resistenz und Immunität (auch in Aufzählungen, Zustände), Bewegung (N m bzw. gleich der Bewegungsrate), Sinne und
 * Telepathie, Sprachen, Aktivierung als Aktion/Bonusaktion/Reaktion, Ladungen, „einmal bis zum nächsten Morgengrauen“,
 * RK ohne Rüstung (Bonus bzw. Grundwert) und Zauber mit fester SG bzw. festem Angriffsbonus. Zeitweises bleibt weg.
 */
export function itemEffectsFromText(sentences: readonly ItemSentence[], opts: { weaponLike?: boolean; armorLike?: boolean } = {}): ItemTextResult {
  const effects: Effect[] = [];
  const choices: Choice[] = [];
  const unsure: string[] = [];
  const has = (t: Effect['t']) => effects.some((e) => e.t === t);
  let chargesId: string | null = null;
  // „Der Bonus hängt von der Seltenheit ab“ steht oft im nächsten Satz.
  const whole = sentences.map((x) => x.text).join(' ');
  const byRarity = /Seltenheit|\brarity\b/i.test(whole);
  const timedItem = TIMED_ITEM.test(whole) && ACTIVATED.test(whole);
  /** Aktionen (je Art eine) und ob ihr Satz Ladungen nennt – die Nutzung hängt erst nach dem Lesen aller Sätze daran. */
  const actions: { activation: Activation; charges: boolean; dawn: string | null; heal: { dice: string; bonus: number } | null }[] = [];
  /** Nutzungen „einmal bis zum Morgengrauen“ ohne Ladungen: Kennung, Anzahl, Zauber des Satzes. */
  const dawns: { id: string; count: number; spells: string[] | 'all' | null }[] = [];
  /** Feste SG bzw. fester Angriffsbonus je Zauber; `'*'` = für alle Zauber des Gegenstands. */
  const fixed = new Map<string, { dc?: number; attack?: number }>();
  /** Zauber, deren Satz Ladungen nennt, bevor die Anzahl der Ladungen steht („expend 1 charge to cast …“ vor „has 7 charges“). */
  const charged = new Set<string>();
  /** Was der vorige Satz gewährt hat (Zauber oder Aktion) – „Wurde diese Eigenschaft verwendet …“ bezieht sich darauf. */
  let last: { spells: string[] } | { action: Activation } | null = null;
  /** Zauber, dessen Grad mit den Ladungen steigt (Zauberstab der Feuerbälle). */
  let steps: { spell: string; most: number | null; grade: number | null; more: boolean } | null = null;
  const push = (e: Effect) => {
    if (!effects.some((x) => JSON.stringify(x) === JSON.stringify(e))) effects.push(e);
  };
  for (const { text, refs } of sentences) {
    const s = text.replace(/\s+/g, ' ').replace(/[’‘]/g, "'").trim();
    if (!s) continue;
    // Beispiele, übertragbare Boni, Wirkungen auf andere oder gegen einen einzelnen Angriff: nichts Festes.
    if (/\b(?:Beispiel|könntest|übertragen|ignoriert|auslösenden|Verbündeten|for example|transfer|ignores|triggering|allies)\b/i.test(s)) continue;
    if (ELEMENT_LABEL.test(s)) continue;
    const conditional = /\b(?:gegen (?:Fern|Nah)kampf\p{L}*|sofern|solange du keine|falls du keine|wenn du keine|if you (?:aren't|are not|wear no)|while you (?:wear no|aren't wearing|are not wearing)|unless|against (?:ranged|melee))\b/iu.test(s);
    const temporary = TEMPORARY.test(s);
    const aboutYou = /\b(?:du|dir|dich|deine?[nrms]?)\b/i.test(s) || /\byou\b|\byour\b/i.test(s);

    // Rüstungsklasse ohne Rüstung: Bonus („sofern du keine Rüstung trägst und keinen Schild verwendest“) bzw. Grundwert
    // („beträgt deine Basis-Rüstungsklasse 15 plus deinen Geschicklichkeitsmodifikator“).
    const noArmor = /\b(?:keine Rüstung trägst|no armor|aren't wearing armor|are not wearing armor|not wearing any armor)\b/i.test(s);
    const noShield = /\b(?:keinen Schild|no Shield|aren't wielding a Shield|not using a Shield)\b/i.test(s);
    const baseDe = /beträgt deine (?:Basis-)?(?:Rüstungsklasse|RK) (\d+)(?: plus deinen? (\p{L}+?)(?:modifikator|-Modifikator))?/iu.exec(s);
    const baseEn = /your (?:base )?(?:Armor Class|AC) (?:is|equals|becomes) (\d+)(?: (?:\+|plus) your (\w+) modifier)?/i.exec(s);
    const base = baseDe ?? baseEn;
    if (base && noArmor && !temporary) {
      const ab = base[2] ? abilityOf(base[2]) : null;
      if (!has('acBase')) effects.push({ t: 'acBase', base: Number(base[1]), abilities: ab ? [ab] : [], shield: !noShield });
    } else if (base && aboutYou && !/\b(?:mindestens|at least|can't be less|kann nicht unter)\b/i.test(s)) {
      unsure.push(`RK ${base[1]} nur unter einer Bedingung – bitte selbst prüfen`);
    }

    // Rüstungsklasse (und Rettungswürfe): „Bonus von +1 auf deine Rüstungsklasse und (auf) deine Rettungswürfe“.
    const acDe = /Bonus von \+(\d+) auf (?:deine |die )?(?:Rüstungsklasse|RK)\b/i.exec(s);
    const acEn = /\+(\d+) bonus to (?:your )?(?:Armor Class|AC)\b/i.exec(s);
    const ac = acDe ?? acEn;
    if (ac) {
      if (noArmor && !temporary && !/\b(?:gegen (?:Fern|Nah)kampf|against (?:ranged|melee))/i.test(s)) {
        if (!has('acBonusUnarmored')) effects.push(noShield ? { t: 'acBonusUnarmored', amount: Number(ac[1]) } : { t: 'acBonusUnarmored', amount: Number(ac[1]), shieldOk: true });
      } else if (conditional || temporary) unsure.push(`RK +${ac[1]} nur unter einer Bedingung – bitte selbst prüfen`);
      else if (!has('acBonus')) effects.push({ t: 'acBonus', amount: Number(ac[1]) });
      if (!conditional && /(?:Rüstungsklasse|RK),? (?:und )?(?:auf )?(?:deine |alle )?Rettungswürfe|(?:Armor Class|AC),? (?:and )?(?:all )?saving throws/i.test(s) && !has('saveBonus')) effects.push({ t: 'saveBonus', abilities: 'all', amount: Number(ac[1]) });
    } else {
      const sv = /Bonus von \+(\d+) auf (?:deine |alle )?Rettungswürfe/i.exec(s) ?? /\+(\d+) bonus to (?:all )?(?:of your )?saving throws/i.exec(s);
      if (sv && !has('saveBonus')) effects.push({ t: 'saveBonus', abilities: 'all', amount: Number(sv[1]) });
    }
    // RK nach Seltenheit (Rüstung/Schild +1, +2 oder +3).
    if (opts.armorLike && !ac && byRarity && /Bonus auf (?:deine )?Rüstungsklasse|weiteren Bonus auf deine Rüstungsklasse|bonus to (?:your )?(?:Armor Class|AC)\b/i.test(s) && !choices.some((c) => c.id === 'bonus')) choices.push(bonusChoice((n) => ({ t: 'acBonus', amount: n })));

    // Attribut auf Wert: „beträgt dein Konstitutionswert 19“ / „Your Constitution score is 19“.
    const setDe = /beträgt dein (\p{L}+?)wert (\d{1,2})\b/iu.exec(s) ?? /dein (\p{L}+?)wert (?:beträgt|ist|wird|ändert sich auf|steigt auf) (\d{1,2})\b/iu.exec(s) ?? /\bsteigt dein (\p{L}+?)wert auf (\d{1,2})\b/iu.exec(s);
    const setEn = /your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) score (?:is|becomes|changes to|increases to) (\d{1,2})\b/i.exec(s);
    const set = setDe ?? setEn;
    if (set) {
      const k = abilityOf(set[1]!);
      if (k && !effects.some((e) => e.t === 'abilitySet' && e.ability === k)) effects.push({ t: 'abilitySet', ability: k, score: Number(set[2]) });
    }

    // Attribut höher: „Dein Konstitutionswert wird um 2 erhöht (auf höchstens 20)“.
    // „wird dein Stärkewert um 2 erhöht“ (Handbücher) ist eine einmalige Steigerung durch Lesen, keine Wirkung des Tragens.
    const upDe = /\bdein (\p{L}+?)wert (?:wird|ist) um (\d) erhöht,? \(?(?:auf|bis) höchstens (\d+)/iu.exec(s) ?? /\bist dein (\p{L}+?)wert um (\d) erhöht,? \(?(?:auf|bis) höchstens (\d+)/iu.exec(s);
    const upEn = /\byour (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?: score)? increases by (\d),? (?:to|up to) a maximum of (\d+)/i.exec(s);
    const up = upDe ?? upEn;
    const upKey = up ? abilityOf(up[1]!) : null;
    if (up && upKey && !temporary) push({ t: 'ability', ability: upKey, amount: Number(up[2]), max: Number(up[3]) });

    // TP-Höchstwert je Stufe: „wird dein Trefferpunktemaximum außerdem für jede Stufe, die du erreicht hast, um 1 erhöht“.
    const hpUp = /\bdein Trefferpunktemaximum (?:außerdem )?für jede (?:deiner Stufen|Stufe, die du erreicht hast), um (\d) erhöht/i.exec(s) ?? /\byour Hit Point maximum increases by (\d) for each level you have attained/i.exec(s);
    if (hpUp && !temporary && !has('hpPerLevel')) push({ t: 'hpPerLevel', amount: Number(hpUp[1]) });

    // Bonus auf eine Fertigkeit: „Bonus von +5 auf Geschicklichkeitswürfe (Fingerfertigkeit)“; mit einer Bedingung dahinter
    // („…, die du ausführst, um zu klettern“) nur ein Hinweis.
    const skill = /\bBonus von \+(\d+) auf \p{L}+würfe \(([^)]+)\)(,? (?:die|wenn|falls|um) [^.]+)?/iu.exec(s) ?? /\+(\d+) bonus to \w+ \(([^)]+)\) checks( (?:that|made|to|while) [^.]+)?/i.exec(s);
    const skillIds = skill ? skill[2]!.split(/\s*(?:,|\bund\b|\boder\b|\band\b|\bor\b)\s*/i).map(skillOf).filter((x): x is string => x !== null) : [];
    if (skill && skillIds.length && aboutYou && !temporary && !ACTIVATED.test(s)) push({ t: 'checkBonus', on: 'skill', ids: skillIds, amount: Number(skill[1]), ...(skill[3] || conditional ? { hint: true as const } : {}) });

    // Attributs- und Rettungswürfe zusammen (Glücksstein); Zauberangriffe und Zauber-SG.
    const luck = /Bonus von \+(\d+) auf Attributs-? und Rettungswürfe/i.exec(s) ?? /\+(\d+) bonus to ability checks and saving throws/i.exec(s);
    if (luck && !conditional && !temporary) {
      push({ t: 'checkBonus', on: 'ability', amount: Number(luck[1]) });
      if (!has('saveBonus')) push({ t: 'saveBonus', abilities: 'all', amount: Number(luck[1]) });
    }
    if (aboutYou && !temporary && !ACTIVATED.test(s)) {
      const both = /Zauberrettungswurf-SG und dein Zauberangriffsbonus (?:werden|sind) (?:jeweils )?um (\d+) erhöht/i.exec(s) ?? /spell save DC and spell attack (?:bonus|modifier) each increase by (\d+)/i.exec(s);
      const atkOnly = /Bonus von \+(\d+) auf (?:[^.]*? und )?(?:deine )?Zauberangriffswürfe/i.exec(s) ?? /\+(\d+) bonus to (?:[^.]*?\b)?spell attack rolls/i.exec(s);
      const dcToo = both ?? (atkOnly && /Zauberrettungswurf-SG|sav(?:e|ing throw) DCs?\b/i.test(s) ? atkOnly : null);
      const n = both ?? atkOnly;
      if (n) push({ t: 'spellBonus', to: 'attack', amount: Number(n[1]) });
      if (dcToo) push({ t: 'spellBonus', to: 'dc', amount: Number(dcToo[1]) });
      if (!n && byRarity && /Bonus auf Zauberangriffswürfe|bonus to spell attack rolls/i.test(s) && !choices.some((c) => c.id === 'bonus')) choices.push(bonusChoice((k) => ({ t: 'spellBonus', to: 'attack', amount: k })));
      if (!/\((?:nur|only) /i.test(s)) for (const e of advantagesIn(s)) push(e);
    }

    // Waffe: zusätzlicher Schaden bei einem Treffer, weitere Eigenschaften, andere Schadensart.
    if (opts.weaponLike) {
      const ex = /zusätzlich (\d+)\s*W\s*(\d+) ([^.,(]*?)Schaden\b/i.exec(s.replace(/(\p{L})schaden\b/giu, '$1 Schaden')) ?? /\bextra (\d+)d(\d+) (\w*) ?damage\b/i.exec(s);
      const cond = ex ? hitCondition(s) : null;
      if (ex && cond !== null && !effects.some((e) => e.t === 'extraDamage' && (e.note ?? '') === cond)) {
        const giants = /\((\d+\s*[Wwd]\s*\d+)[^)]*(?:Riese|Giant)/i.exec(s);
        const note = [cond, giants ? `gegen Riesen ${diceDe(giants[1]!)}` : ''].filter(Boolean).join('; ');
        const ds = damagesIn(ex[3] ?? '');
        push({ t: 'extraDamage', on: 'item', dice: `${Number(ex[1])}W${Number(ex[2])}`, ...(ds.length ? { damage: ds } : {}), ...(note ? { note } : {}) });
      }
      const prop = /mit der Eigenschaft (Finesse|Leicht|Weitreichend)\b/i.exec(s) ?? /with the (Finesse|Light|Reach) property/i.exec(s);
      const thrown = /Wurfwaffe mit einer (?:Grund|Normal)reichweite von (\d+|\p{L}+) Metern und einer Maximalreichweite von (\d+|\p{L}+) Metern/iu.exec(s) ?? /Thrown property with a normal range of (\d+) feet and a long range of (\d+) feet/i.exec(s);
      const near = thrown ? metersOf(thrown[1]!, /feet/i.test(thrown[0])) : null;
      const far = thrown ? metersOf(thrown[2]!, /feet/i.test(thrown[0])) : null;
      const props = [prop ? ({ light: 'Leicht', reach: 'Weitreichend' } as Record<string, string>)[prop[1]!.toLowerCase()] ?? prop[1]! : '', near && far ? `Wurfwaffe (Reichweite ${near}/${far})` : ''].filter(Boolean).join(', ');
      const other = /\b(\p{L}+) Schaden statt \p{L}+/iu.exec(s) ?? /(?<!\p{L})(\p{L}+)- statt \p{L}+schaden\b/iu.exec(s) ?? /\b(\w+) damage instead of (?:\w+ damage|its normal)/i.exec(s);
      const kind = other ? damagesIn(other[1]!)[0] : undefined;
      if (props || kind) {
        const old = effects.find((e): e is Extract<Effect, { t: 'weaponTraits' }> => e.t === 'weaponTraits');
        if (old) {
          if (props) old.properties = [old.properties, props].filter(Boolean).join(', ');
          if (kind) old.damage = kind;
        } else effects.push({ t: 'weaponTraits', ...(props ? { properties: props } : {}), ...(kind ? { damage: kind } : {}) });
      }
    }

    // Magische Waffe: fester Bonus oder nach Seltenheit.
    const wDe = /Bonus von \+(\d+) auf (?:deine )?Angriffs- und Schadenswürfe(?! deiner waffenlosen)/i.exec(s);
    const wEn = /\+(\d+) bonus to attack (?:rolls )?and damage rolls(?! (?:made with|of) your Unarmed)/i.exec(s);
    const w = wDe ?? wEn;
    if (w && opts.weaponLike !== false && !has('itemWeapon')) effects.push({ t: 'itemWeapon', attack: Number(w[1]), damage: Number(w[1]) });
    else if (!w && byRarity && /Bonus auf Angriffs- und Schadenswürfe|bonus to attack (?:rolls )?and damage rolls/i.test(s) && !choices.some((c) => c.id === 'bonus')) choices.push(bonusChoice((n) => ({ t: 'itemWeapon', attack: n, damage: n })));

    // Resistenz und Immunität: „bist du gegen Hieb-, Stich- und Wuchtschaden resistent“, „gegen den Zustand Vergiftet
    // sowie gegen Giftschaden immun“, „You have Resistance to Fire and Cold damage“, „Immunity to the Poisoned condition“.
    if (/gegen eine Schadensart resistent|resistance to one damage type|Resistance to one (?:type of damage|damage type) of your choice/i.test(s)) {
      if (!choices.some((c) => c.id === 'damage')) choices.push(damageChoice());
    } else if (aboutYou && !conditional && !temporary && !ACTIVATED.test(s)) {
      for (const cl of defenseClauses(s)) {
        const immune = /immun|Immunity|immune/i.test(cl.kind);
        if (cl.condition) {
          const cs = conditionsIn(cl.text);
          if (immune && cs.length && !effects.some((e) => e.t === 'conditionImmune' && cs.every((c) => e.conditions.includes(c)))) effects.push({ t: 'conditionImmune', conditions: cs });
        }
        const ds = cl.damage ? damagesIn(cl.text) : [];
        const fresh = ds.filter((d) => !effects.some((e) => e.t === 'resist' && e.damage.includes(d) && (e.immune === true) === immune));
        if (fresh.length) effects.push(immune ? { t: 'resist', damage: fresh, immune: true } : { t: 'resist', damage: fresh });
      }
    }

    // Bewegung: „hast du eine Schwimmbewegungsrate von zwölf Metern“, „Kletterbewegungsrate in Höhe deiner Bewegungsrate“,
    // „you have a Fly Speed of 60 feet“, „a Climb Speed equal to your Speed“, „your Speed increases by 10 feet“.
    if (aboutYou && !conditional && !temporary && !/\b(?:bereits|already|des Besens|seine|its)\b/i.test(s) && (!timedItem || WORN.test(s))) {
      for (const m of s.matchAll(/\b(Flug|Schwimm|Kletter|Grab)(?:bewegungsrate|geschwindigkeit) von (\d+(?:,\d+)?|\p{L}+) (?:Metern|Meter|m)\b/giu)) {
        const mode = speedOf(m[1]!);
        const meters = metersOf(m[2]!, false);
        if (mode && meters) push({ t: 'speed', mode, meters, op: 'set' });
      }
      for (const m of s.matchAll(/\b(Fly|Swim|Climb|Burrow)(?:ing)? Speed of (\d+) (?:feet|ft)/gi)) {
        const mode = speedOf(m[1]!);
        const meters = metersOf(m[2]!, true);
        if (mode && meters) push({ t: 'speed', mode, meters, op: 'set' });
      }
      const eqDe = /\b(Flug|Schwimm|Kletter)bewegungsrate(?: und (?:eine )?(Flug|Schwimm|Kletter)bewegungsrate)? in Höhe (?:von )?deiner (doppelten )?Bewegungsrate/iu.exec(s);
      const eqEn = /\b(Fly|Swim|Climb) Speed(?: and (?:a )?(Fly|Swim|Climb) Speed)? equal to (twice )?your (?:walking )?Speed/i.exec(s);
      const eq = eqDe ?? eqEn;
      if (eq) {
        for (const w2 of [eq[1], eq[2]]) {
          const mode = w2 ? speedOf(w2) : null;
          if (mode === 'fly' || mode === 'swim' || mode === 'climb') push({ t: 'speedEqual', mode, factor: eq[3] ? 2 : 1 });
        }
      }
      const walkSet = /\bhast du eine Bewegungsrate von (\d+|\p{L}+) (?:Metern|Meter)/iu.exec(s) ?? /\byour (?:walking )?Speed (?:becomes|is) (\d+) feet/i.exec(s);
      if (walkSet) {
        const meters = metersOf(walkSet[1]!, /feet/i.test(walkSet[0]));
        if (meters) push({ t: 'speed', mode: 'walk', meters, op: 'set' });
      }
      const walkAdd = /\bdeine Bewegungsrate (?:ist )?um (\d+|\p{L}+) (?:Metern|Meter|m) (?:erhöht|höher)|\bdeine Bewegungsrate (?:erhöht sich|steigt) um (\d+|\p{L}+) (?:Metern|Meter|m)/iu.exec(s) ?? /\byour (?:walking )?Speed increases by (\d+) feet/i.exec(s);
      if (walkAdd) {
        const meters = metersOf((walkAdd[1] ?? walkAdd[2])!, /feet/i.test(walkAdd[0]));
        if (meters) push({ t: 'speed', mode: 'walk', meters, op: 'add' });
      }
    }

    // Sinne und Telepathie: „Du hast Dunkelsicht und Wahrer Blick, jeweils mit einer Reichweite von 36 Metern“, „gibt dir
    // Dunkelsicht auf bis zu 18 Meter“, „You have Darkvision with a range of 60 feet“, „Telepathie mit einer Reichweite von
    // neun Metern“, „you can speak telepathically to any creature within 30 feet“.
    if (aboutYou && !conditional && !temporary && !/\b(?:bereits|already|erhöht|increases)\b/i.test(s)) {
      const sees = /\b(?:Du hast|hast du|gibt dir|verleiht dir|erhältst du|verfügst du über|you have|you gain|grants you|gives you)\b/i.test(s);
      const range = /(?:Reichweite von|auf bis zu|bis zu) (\d+(?:,\d+)?|\p{L}+) (?:Metern|Meter|m)\b/iu.exec(s) ?? /(?:range of|out to|within) (\d+) (?:feet|ft)/i.exec(s);
      const meters = range ? metersOf(range[1]!, /feet|ft/i.test(range[0])) : null;
      if (sees && meters) {
        for (const [re, sense] of SENSE_WORD) if (re.test(s)) push({ t: 'sense', sense, meters });
      }
      const teleMeters = telepathyMetersOf(s) ?? meters;
      if (teleMeters && /\bTelepathie\b|\btelepathy\b|\b(?:speak|communicate) telepathically\b/i.test(s) && /\b(?:verfügst du|Du hast|hast du|you have|you can)\b/i.test(s)) push({ t: 'sense', sense: 'telepathy', meters: teleMeters });
    }

    // „Hast du schon Dunkelsicht, erhöht sich ihre Reichweite um 18 Meter“ / „its range increases by 60 feet“.
    const farther = aboutYou && !temporary ? /(?:erhöht|steigt)(?: \p{L}+)* um (\d+|\p{L}+) (?:Metern?|m)(?!\p{L})/iu.exec(s) ?? /range (?:\w+ )*increases by (\d+) (?:feet|ft)/i.exec(s) : null;
    const moreMeters = farther && /Reichweite|Sichtweite|\brange\b/i.test(s) ? metersOf(farther[1]!, /feet|ft/i.test(farther[0])) : null;
    if (moreMeters) for (const [re, sense] of SENSE_WORD) if (re.test(s)) push({ t: 'senseAdd', sense, meters: moreMeters });

    // Sprachen: „du kannst Abyssisch verstehen und sprechen“, „you can speak and understand Abyssal“.
    const langDe = /\b(?:du kannst|kannst du) ([\p{L} ,]+?) (?:verstehen und sprechen|sprechen und verstehen|sprechen, lesen und schreiben)\b/iu.exec(s);
    const langEn = /\byou can (?:speak and understand|understand and speak|speak, read, and write|read, write, and speak) ([\w ,]+?)(?:[.,;]|$)/i.exec(s);
    const lang = langDe ?? langEn ?? /^(?:\p{L}+: )?Du sprichst (\p{Lu}\p{L}+)[.]?$/u.exec(s);
    if (lang && !temporary) {
      const ids = languagesIn(lang[1]!);
      if (ids.length) push({ t: 'prof', what: 'language', ids });
    }

    // Ohne Satz zum Rückgewinn bleibt `regain` leer: diese Ladungen kommen nie zurück (domain/character).
    // Ladungen: „hat sieben Ladungen“ / „has 7 charges“; zurück „täglich im Morgengrauen 1W6+1“ / „regains 1d6 + 1 … at dawn“.
    const chDe = /\bhat (?:zunächst |anfangs )?(\d+|\p{L}+) Ladungen\b/iu.exec(s) ?? /\bhaben (\d+|\p{L}+) Ladungen\b/iu.exec(s);
    const chEn = /\b(?:has|starts with) (\d+|\w+) charges\b/i.exec(s);
    const ch = chDe ?? chEn;
    const count = ch ? numberOf(ch[1]!) : null;
    if (ch && count === null && /\d+\s*[WwDd]\s*\d+/.test(s)) unsure.push('Anzahl der Ladungen gewürfelt – bitte selbst eintragen');
    if (count !== null && chargesId === null) {
      chargesId = 'charges';
      effects.push({ t: 'uses', id: chargesId, label: 'Ladungen', count, rest: 'long' });
    }
    const rg = /Morgengrauen (\d+\s*[Ww]\s*\d+(?:\s*\+\s*\d+)?) verbrauchte Ladungen/i.exec(s) ?? /regains (\d+\s*d\s*\d+(?:\s*\+\s*\d+)?) expended charges/i.exec(s);
    const all = /Morgengrauen alle verbrauchten Ladungen|regains all expended charges/i.test(s);
    // Feste Anzahl: „erhält täglich im Morgengrauen eine verbrauchte Ladung zurück“, „regains 1 expended charge daily at dawn“.
    const few = /Morgengrauen (\d+|\p{L}+) verbrauchten? Ladung(?:en)? zurück/iu.exec(s) ?? /regains (\d+|\w+) expended charges? (?:daily|each day)/i.exec(s);
    const fewCount = !rg && !all && few ? numberOf(few[1]!) : null;
    if (rg || all || fewCount !== null) {
      const u = effects.find((e): e is Extract<Effect, { t: 'uses' }> => e.t === 'uses' && e.id === chargesId);
      if (u && !u.regain) u.regain = rg ? diceDe(rg[1]!) : all ? 'alle' : String(fewCount);
    }

    // Aktivierung: „kannst du eine magische Aktion ausführen“, „As a Bonus Action, you can …“ – je Art eine Aktion.
    const act = activationOf(s);
    if (act) {
      const old = actions.find((a) => a.activation === act);
      const charges = /\bLadung|\bcharges?\b/i.test(s);
      const h = /\bum (\d+)\s*W\s*(\d+)(?:\s*\+\s*(\d+))? Trefferpunkte zurückzuerhalten|\bregain (\d+)d(\d+)(?:\s*\+\s*(\d+))? Hit Points/i.exec(s);
      const heal = h ? { dice: `${h[1] ?? h[4]}W${h[2] ?? h[5]}`, bonus: Number(h[3] ?? h[6] ?? 0) } : null;
      if (!old) actions.push({ activation: act, charges, dawn: null, heal });
      else if (charges) old.charges = true;
    }

    // Feste SG bzw. fester Angriffsbonus: „(Rettungswurf-SG 15)“, „(save DC 15)“, „+7 to hit“, „Zauberangriffsbonus von +7“.
    const dc = /Rettungswurf-SG (\d+)|\bsave DC (\d+)|\bspell save DC (?:is |of )?(\d+)/i.exec(s);
    const atk = /\(\+(\d+) auf Treffer\)/i.exec(s) ?? /Zauberangriffsbonus von \+(\d+)|\+(\d+) (?:to hit|bonus to (?:its |the )?(?:spell )?attack rolls?)|spell attack (?:bonus|modifier) (?:is |of )?\+(\d+)/i.exec(s);
    if ((dc || atk) && !/\b(?:deinen|dein|your) (?:Zauberrettungswurf-SG|spell save DC)\b/i.test(s)) {
      const v: { dc?: number; attack?: number } = {};
      if (dc) v.dc = Number(dc[1] ?? dc[2] ?? dc[3]);
      if (atk) v.attack = Number(atk[1] ?? atk[2] ?? atk[3]);
      const targets = refs?.length ? refs : /\b(?:Zauber|spells?|gewirkt|cast)\b/i.test(s) ? ['*'] : [];
      for (const t of targets) fixed.set(t, { ...fixed.get(t), ...v });
    }

    // Zauber aus dem Gegenstand: „… den Zauber <Verweis> (damit) zu wirken“ – nur mit Verweis auf eine Zauberseite.
    // Ohne das Wort „Zauber“ nur, wenn der Träger wirkt („kannst du Ausspähung damit wirken“) – nicht „auf … gewirkt“.
    if (refs?.length && (/Zauber\b.*\bwirken|\bcast\b/i.test(s) || (/\b(?:kannst du|du kannst)\b/i.test(s) && /\bwirken\b/i.test(s)))) {
      for (const r of refs) {
        if (effects.some((e) => e.t === 'spell' && e.spell === r)) continue;
        const sp: Effect = { t: 'spell', spell: r, mode: 'known' };
        if (chargesId) sp.uses = chargesId;
        else if (/\bLadung|\bcharges?\b/i.test(s)) charged.add(r);
        effects.push(sp);
        // „drei Ladungen verbrauchen, um den Zauber … zu wirken“ / „expend 3 charges to cast …“ – nur bei einem Zauber im Satz.
        const m = refs.length === 1 && !/\b(?:bis zu|höchstens|up to|no more than|or more)\b/i.test(s) ? (/\b(\p{L}+|\d+) (?:seiner |ihrer )?Ladungen (?:zu )?verbrauch/iu.exec(s) ?? /\bexpend (\w+) (?:of (?:its|the \w+'s) )?charges\b/i.exec(s)) : null;
        const cost = m ? numberOf(m[1]!) : null;
        if (sp.uses && cost !== null && cost !== 1) effects.push({ t: 'spellCast', spell: r, uses: sp.uses, cost });
      }
      last = { spells: [...refs] };
      // „bis zu drei Ladungen verbrauchen, um den Zauber … zu wirken“, „mindestens eine Ladung“ (null = alle).
      const most = /\b(?:bis zu|up to|no more than) (\p{L}+|\d+) (?:Ladungen|charges)\b/iu.exec(s);
      if (refs.length === 1 && (most || /\bmindestens eine Ladung\b|\b(?:1|one) or more charges\b/i.test(s))) steps = { spell: refs[0]!, most: most ? numberOf(most[1]!) : null, grade: null, more: false };
    } else if (act) last = { action: act };
    // „Mit einer Ladung wirkst du den Zauber auf dem 3. Grad. Du kannst den Zaubergrad mit jeder weiteren Ladung … um eins
    // erhöhen.“
    if (steps) {
      // (Die Sätze enden an jedem Punkt, auch an dem von „3. Grad“.)
      const g = /\bMit einer Ladung wirkst du den Zauber auf dem (\d)\./i.exec(s) ?? /\bFor (?:1|one) charge, you cast the level (\d) version\b/i.exec(s);
      if (g) steps.grade = Number(g[1]);
      if (/\bZaubergrad mit jeder weiteren? Ladung\b[^.]*\bum eins erhöhen\b/i.test(s) || /\b(?:spell'?s? )?level by (?:1|one) for each additional charge\b/i.test(s)) steps.more = true;
    }

    // Einmal bis zum nächsten Morgengrauen (ohne Ladungen): eigene Nutzung – für die Zauber des Satzes („einer der
    // Zauber“: alle), sonst für die Aktion dieses Satzes bzw. die Eigenschaft davor (Zauber oder Aktion).
    const dawn = dawnOnce(s);
    if (dawn !== null) {
      const id = dawns.length ? `dawn-${dawns.length + 1}` : 'dawn';
      const own = refs?.length ? [...refs] : /\bZauber\b|\bspells?\b/i.test(s) ? 'all' : null;
      const link = own ? null : act ?? (last && 'action' in last ? last.action : null);
      dawns.push({ id, count: dawn, spells: own ?? (!act && last && 'spells' in last ? last.spells : null) });
      const target = link ? actions.find((x) => x.activation === link && x.dawn === null) : undefined;
      if (target && !(last && 'spells' in last && !act)) target.dawn = id;
    }
  }

  if (chargesId) for (const e of effects) if (e.t === 'spell' && !e.uses && charged.has(e.spell)) e.uses = chargesId;
  // Mehr Ladungen, höherer Grad: je Anzahl eine Möglichkeit.
  const rise = steps as { spell: string; most: number | null; grade: number | null; more: boolean } | null;
  const pool = effects.find((e): e is Extract<Effect, { t: 'uses' }> => e.t === 'uses' && e.id === chargesId);
  if (rise && rise.more && rise.grade && chargesId && !effects.some((e) => e.t === 'spellCast' && e.spell === rise.spell)) {
    const most = Math.min(rise.most ?? (typeof pool?.count === 'number' ? pool.count : 1), 10 - rise.grade);
    for (let n = 1; n <= most; n++) effects.push({ t: 'spellCast', spell: rise.spell, uses: chargesId, ...(n > 1 ? { cost: n } : {}), grade: rise.grade + n - 1 });
  }
  // Nutzungen bis zum Morgengrauen: Zauber ohne Ladungen bekommen je eine eigene, sonst eine für die Eigenschaft.
  const spellsNoUses = effects.filter((e): e is Extract<Effect, { t: 'spell' }> => e.t === 'spell' && !e.uses);
  for (const d of dawns) {
    if (d.spells) {
      const list = d.spells === 'all' ? spellsNoUses : spellsNoUses.filter((e) => (d.spells as string[]).includes(e.spell));
      list.forEach((sp, i) => {
        const id = list.length === 1 ? d.id : `${d.id}-${i + 1}`;
        if (sp.uses) return;
        effects.push({ t: 'uses', id, label: 'Einmal bis zum Morgengrauen', count: d.count, rest: 'long' });
        sp.uses = id;
      });
      if (list.length) continue;
    }
    if (chargesId && !actions.some((a) => a.dawn === d.id)) continue;
    effects.push({ t: 'uses', id: d.id, label: 'Einmal bis zum Morgengrauen', count: d.count, rest: 'long' });
  }
  const firstDawn = effects.find((e): e is Extract<Effect, { t: 'uses' }> => e.t === 'uses' && e.id.startsWith('dawn') && !effects.some((x) => x.t === 'spell' && x.uses === e.id));
  for (const a of actions) {
    const e: Effect = a.heal ? { t: 'healFrom', dice: a.heal.dice, ...(a.heal.bonus ? { bonus: [a.heal.bonus] } : {}), activation: a.activation } : { t: 'action', activation: a.activation };
    const uses = a.dawn && effects.some((x) => x.t === 'uses' && x.id === a.dawn) ? a.dawn : a.charges && chargesId ? chargesId : !chargesId && firstDawn ? firstDawn.id : chargesId;
    if (uses) e.uses = uses;
    effects.push(e);
  }
  // Feste SG: als eigene Wirkung je Zauber (ältere Spieler-Apps zeigen weiter die SG der Figur).
  const all = fixed.get('*');
  for (const sp of effects.filter((e): e is Extract<Effect, { t: 'spell' }> => e.t === 'spell')) {
    const v = { ...all, ...fixed.get(sp.spell) };
    if (v.dc === undefined && v.attack === undefined) continue;
    const e: Effect = { t: 'spellDc', spell: sp.spell };
    if (v.dc !== undefined) e.dc = v.dc;
    if (v.attack !== undefined) e.attack = v.attack;
    effects.push(e);
  }
  return { effects, choices, unsure };
}

/** Fertigkeit aus ihrem Namen (deutsch wie im SRD, englisch wie in den Kennungen). */
function skillOf(name: string): string | null {
  const t = name.trim().toLocaleLowerCase('de');
  const slug = t.replace(/\s+/g, '-');
  return SKILLS.find((k) => k.name.toLocaleLowerCase('de') === t || k.key === slug)?.key ?? null;
}

/** Vorteil, den der Träger hat: „bist du bei Geschicklichkeitswürfen (Heimlichkeit) im Vorteil“, „Advantage on …“. */
function advantagesIn(s: string): Extract<Effect, { t: 'advantage' }>[] {
  const m = /\b(?:bist du|du bist) (?:immer )?bei ([^.]*?) im Vorteil(?:, ((?:die|sofern|solange|wenn) [^.]+))?/iu.exec(s) ?? /\byou have Advantage on ([^.]*?)(?: (that [^.]+|while [^.]+|made to [^.]+))?(?:[.;]|$)/i.exec(s);
  if (!m) return [];
  const what = m[1]!;
  const note = m[2]?.trim();
  const out: Extract<Effect, { t: 'advantage' }>[] = [];
  const add = (on: Extract<Effect, { t: 'advantage' }>['on'], ids?: string[], n = note) => out.push({ t: 'advantage', on, ...(ids ? { ids } : {}), ...(n ? { note: n } : {}) });
  if (/\bInitiative/i.test(what)) add('initiative');
  const skills = [...what.matchAll(/\p{L}+(?:würfen| ) ?\(([^)]+)\)/giu)].flatMap((x) => x[1]!.split(/\s*(?:,|\bund\b|\boder\b|\band\b|\bor\b)\s*/i)).map(skillOf).filter((x): x is string => x !== null);
  if (skills.length) add('skill', [...new Set(skills)]);
  // Rettungswürfe: „gegen Zauber …“, „zum Vermeiden …“ ist die Bedingung; ohne sie gilt der Vorteil immer.
  const save = /\b(?:(\p{L}+?)rettungswürfen|Rettungswürfen|(\w+)? ?saving throws)\b ?(.*)$/iu.exec(what);
  if (save && !skills.length) {
    const ab = abilityOf(save[1] ?? save[2] ?? '');
    const cond = [save[3]?.trim(), note].filter(Boolean).join(', ');
    add('save', ab ? [ab] : undefined, cond || undefined);
  }
  return out;
}

/** Bedingung für zusätzlichen Schaden einer Waffe; '' = bei jedem Treffer, null = unklar (dann nur Text). */
function hitCondition(s: string): string | null {
  const foes: [RegExp, string][] = [
    [/Unhold[^.]*Untot|Fiend[^.]*Undead|Undead[^.]*Fiend/i, 'gegen Unholde und Untote'], [/\bUntote|\bUndead/i, 'gegen Untote'], [/\bUnhold|\bFiend/i, 'gegen Unholde'],
    [/\bDrache|\bDragon/i, 'gegen Drachen'], [/\bErzfeind|\bsworn enemy/i, 'gegen deinen Erzfeind'],
  ];
  const plain = s.replace(/\([^)]*\)/g, '');
  if (/misslingt|Fehlschlag|\bfail|Ladung|\bcharge|\broll a 20|\b20 (?:auf|on)\b|Reaktion|Reaction/i.test(plain)) return null;
  const foe = foes.find(([re]) => re.test(plain));
  if (foe) return foe[1];
  if (/\bRiesen?\b|\bGiants?\b/i.test(plain)) return 'gegen Riesen';
  if (/\bFlammen\b|\bbrenn|\bablaze|\bflames?\b|\bburning/i.test(plain)) return 'solange die Waffe brennt';
  if (/Fernkampfangriff|ranged attack/i.test(plain)) return 'bei Fernkampfangriffen (geworfen)';
  const cond = /\b(?:Wenn|falls|sofern|When(?:ever)?|if)\b[^,]*/i.exec(plain)?.[0];
  if (!cond || /^(?:Wenn du|When(?:ever)? you)\b[^,]*\b(?:Waffe|weapon)\b/i.test(cond)) return '';
  return null;
}

/** Teilsätze mit Resistenz bzw. Immunität: der Text zwischen „gegen“ und „resistent/immun“ bzw. nach „Resistance to“. */
function defenseClauses(s: string): { kind: string; text: string; damage: boolean; condition: boolean }[] {
  const out: { kind: string; text: string; damage: boolean; condition: boolean }[] = [];
  const bad = /\b(?:im Vorteil|im Nachteil|Rettungsw\p{L}*|Bonus|Angriffsw\p{L}*)\b/iu;
  // Deutsch: „gegen … resistent“ / „gegen … immun“ – vom frühesten „gegen“, das kein anderes Satzglied einschließt.
  let from = 0;
  for (const k of s.matchAll(/\b(resistent|immun)\b/giu)) {
    const at = k.index ?? 0;
    const starts = [...s.slice(from, at).matchAll(/\bgegen\b/giu)].map((g) => from + (g.index ?? 0));
    const start = starts.find((i) => !bad.test(s.slice(i, at)));
    if (start !== undefined) {
      const text = s.slice(start + 5, at);
      out.push({ kind: k[1]!, text, damage: /schaden|Schadens/i.test(text), condition: /Zustand|Zustände/i.test(text) });
    }
    from = at + k[0].length;
  }
  // „Resistenz gegen Kälteschaden“ (ohne „resistent“).
  for (const m of s.matchAll(/\b(Resistenz|Immunität) gegen ([^.;:]*?schaden)\b/giu)) out.push({ kind: m[1]!, text: m[2]!, damage: true, condition: false });
  // Englisch: „Resistance to …“, „Immunity to …“, „immune to …“, „resistant to …“ bis zum nächsten solchen Wort.
  const en = [...s.matchAll(/\b(Resistance|Immunity|immune|resistant) to\b/gi)];
  en.forEach((m, i) => {
    const start = (m.index ?? 0) + m[0].length;
    const end = Math.min(en[i + 1]?.index ?? s.length, ...[';', ' while ', ' if ', ' unless '].map((x) => (s.indexOf(x, start) < 0 ? s.length : s.indexOf(x, start))));
    const text = s.slice(start, end);
    out.push({ kind: m[1]!, text, damage: /\bdamage\b/i.test(text), condition: /\bconditions?\b/i.test(text) });
  });
  return out;
}

/** Bedingung aus der Art-Zeile: Einstimmung → angelegt und eingestimmt, sonst angelegt. */
export const itemNeedsOf = (attunement: boolean): ItemNeeds => (attunement ? 'attuned' : 'equipped');

/** Grundgegenstand aus der Kategorie: „Waffe (beliebige …)“ / „Weapon (any …)“ → wählbar; ein Name → wählbar mit Hinweis. */
export function itemBaseOf(category: string, fixed: string | null): ItemBase | null {
  if (fixed) return { page: fixed };
  if (/^\s*(?:waffe|weapon)\b/i.test(category)) return { pick: 'weapon' };
  if (/^\s*(?:rüstung|armor|armour)\s*\((?:schild|shield)\)/i.test(category)) return { pick: 'shield' };
  if (/^\s*(?:rüstung|armor|armour)\b/i.test(category)) return { pick: 'armor' };
  return null;
}

/** Fertiger Baustein; null = nichts Rechenbares (dann bleibt der Gegenstand reiner Text). */
export function itemRule(needs: ItemNeeds, base: ItemBase | null, found: ItemTextResult, extra: { effects?: Effect[]; choices?: Choice[] } = {}): Extract<RuleBlock, { variant: 'item' }> | null {
  const effects = [...found.effects, ...(extra.effects ?? [])];
  const choices = [...found.choices, ...(extra.choices ?? [])].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  if (!effects.length && !choices.length && !base) return null;
  return { variant: 'item', needs, base, choices, effects };
}

