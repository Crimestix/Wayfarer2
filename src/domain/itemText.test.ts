import { describe, expect, it } from 'vitest';
import { itemEffectsFromText, type ItemSentence } from './itemText';
import { refreshSiblings } from './pasteRefresh';
import { choiceText, effectText, usesName, usesRefText } from './ruleForm';
import type { Effect } from './ruleBlocks';

// Erfundene Gegenstände, Sätze im Aufbau wie bei D&D Beyond bzw. im SRD (keine Buchtexte).
const fx = (...lines: (string | ItemSentence)[]): Effect[] => itemEffectsFromText(lines.map((l) => (typeof l === 'string' ? { text: l } : l))).effects;
const has = (all: Effect[], e: Effect) => expect(all).toContainEqual(e);

describe('itemText: Bewegung, Sinne, Sprachen', () => {
  it('Flug-, Schwimm- und Klettergeschwindigkeit in Fuß, Metern und „gleich deiner Geschwindigkeit“', () => {
    has(fx('While wearing these fins, you have a Swim Speed of 40 feet.'), { t: 'speed', mode: 'swim', meters: 12, op: 'set' });
    has(fx('Solange du den Umhang trägst, hast du eine Fluggeschwindigkeit von 18 Metern.'), { t: 'speed', mode: 'fly', meters: 18, op: 'set' });
    has(fx('While wearing the gloves, you have a Climb Speed equal to your Speed.'), { t: 'speedEqual', mode: 'climb', factor: 1 });
  });
  it('Dunkelsicht, Blindsicht und Telepathie; Sprachen', () => {
    has(fx('While wearing the mask, you have Darkvision out to 60 feet.'), { t: 'sense', sense: 'darkvision', meters: 18 });
    has(fx('While wearing the lenses, you have Darkvision out to 60 feet.', 'If you already have Darkvision, its range increases by 60 feet.'), { t: 'senseAdd', sense: 'darkvision', meters: 18 });
    has(fx({ text: 'Hast du bereits Dunkelsicht, erhöht sich ihre Reichweite um 18 Meter.' }), { t: 'senseAdd', sense: 'darkvision', meters: 18 });
    has(fx('Solange du die Brille trägst, verfügst du über Blindsicht mit einer Reichweite von 3 Metern.'), { t: 'sense', sense: 'blindsight', meters: 3 });
    has(fx('While wearing the circlet, you have telepathy with a range of 30 feet.'), { t: 'sense', sense: 'telepathy', meters: 9 });
    has(fx('While wearing the torque, you can speak and understand Draconic.'), { t: 'prof', what: 'language', ids: ['draconic'] });
  });
});

describe('itemText: Resistenz, Immunität, RK', () => {
  it('Resistenz in Listen und anderer Wortstellung; Immunität gegen Schaden und Zustände', () => {
    has(fx('You have Resistance to Cold and Fire damage while you wear this cloak.'), { t: 'resist', damage: ['cold', 'fire'] });
    has(fx('Solange du die Stiefel trägst, bist du gegen Kälteschaden resistent.'), { t: 'resist', damage: ['cold'] });
    const imm = fx('While wearing this pendant, you have Immunity to Poison damage and the Poisoned condition.');
    has(imm, { t: 'conditionImmune', conditions: ['poisoned'] });
    has(imm, { t: 'resist', damage: ['poison'], immune: true });
  });
  it('Nur auf Zeit oder nach einer Aktion: keine Resistenz', () => {
    expect(fx('As a Magic action, you can gain Resistance to Fire damage for 1 hour.').some((e) => e.t === 'resist')).toBe(false);
  });
  it('RK-Bonus nur ohne Rüstung und Schild; feste RK ohne Rüstung', () => {
    has(fx("While wearing these wraps, you gain a +2 bonus to AC if you're wearing no armor and using no Shield."), { t: 'acBonusUnarmored', amount: 2 });
    has(fx('While wearing the vest, you gain a +1 bonus to AC if you are wearing no armor.'), { t: 'acBonusUnarmored', amount: 1, shieldOk: true });
    has(fx('If you aren’t wearing armor, your base Armor Class is 14 + your Dexterity modifier.'), { t: 'acBase', base: 14, abilities: ['dex'], shield: true });
  });
});

describe('itemText: Aktionen, Morgengrauen, feste SG', () => {
  it('Bonus auf eine Fertigkeit: ohne Bedingung gerechnet, mit Bedingung nur Hinweis; für andere gar nicht', () => {
    has(fx('Solange du die Kappe trägst, hast du einen Bonus von +5 auf Geschicklichkeitswürfe (Heimlichkeit).'), { t: 'checkBonus', on: 'skill', ids: ['stealth'], amount: 5 });
    has(fx('Solange du die Kappe trägst, hast du einen Bonus von +2 auf Stärkewürfe (Athletik), die du ausführst, um zu klettern.'), { t: 'checkBonus', on: 'skill', ids: ['athletics'], amount: 2, hint: true });
    expect(fx('Der Reif gewährt dem Anwender einen Bonus von +5 auf Charismawürfe (Einschüchtern).').some((e) => e.t === 'checkBonus')).toBe(false);
  });
  it('Attributswert steigt auf …; Höchst-TP je Stufe', () => {
    has(fx('Wenn du die Kette trägst, steigt dein Stärkewert auf 20.'), { t: 'abilitySet', ability: 'str', score: 20 });
    has(fx('Wenn du eingestimmt bist, wird dein Trefferpunktemaximum für jede Stufe, die du erreicht hast, um 1 erhöht.'), { t: 'hpPerLevel', amount: 1 });
  });
  it('Magische Aktion / Bonusaktion / Reaktion → je eine Aktion; „einmal bis zum nächsten Morgengrauen“ → Nutzung', () => {
    const e = fx('You can take a Magic action to make the lantern flare.', "Once used, this property can't be used again until the next dawn.");
    has(e, { t: 'uses', id: 'dawn', label: 'Einmal bis zum Morgengrauen', count: 1, rest: 'long' });
    has(e, { t: 'action', activation: 'action', uses: 'dawn' });
    has(fx('As a Bonus Action, you can make the blade shed light.'), { t: 'action', activation: 'bonus' });
    has(fx('Du kannst eine Reaktion ausführen, um den Schlag abzuwehren.'), { t: 'action', activation: 'reaction' });
  });
  it('Eine Ladungszahl mit Würfeln bleibt ein Hinweis, die Aktion hängt an den Ladungen', () => {
    const r = itemEffectsFromText([{ text: 'This rod has 1d4 + 1 charges.' }, { text: 'As a Magic action, you can expend 1 charge to open a door.' }]);
    expect(r.effects.some((e) => e.t === 'uses')).toBe(false);
  });
  it('Rückgewinn der Ladungen: gewürfelt, eine feste Anzahl, alle oder keiner', () => {
    const back = (s: string) => fx('Das Horn hat zunächst zehn Ladungen.', s).find((e) => e.t === 'uses');
    expect(back('Das Horn erhält täglich im Morgengrauen eine verbrauchte Ladung zurück.')).toMatchObject({ count: 10, regain: '1' });
    expect(back('Es erhält täglich im Morgengrauen 1W4+1 verbrauchte Ladungen zurück.')).toMatchObject({ regain: '1W4+1' });
    expect(back('Es erhält täglich im Morgengrauen alle verbrauchten Ladungen zurück.')).toMatchObject({ regain: 'alle' });
    expect(back('Ohne Ladungen ist es ein gewöhnliches Horn.')).not.toHaveProperty('regain');
  });
  it('Zauber mit fester SG: eigene Wirkung neben dem Zauber, mit Nutzung bis zum Morgengrauen', () => {
    const e = fx({ text: 'While holding the staff, you can cast Frostlicht (save DC 15) from it. Once used, this property can’t be used again until the next dawn.', refs: ['frostlicht'] });
    has(e, { t: 'spellDc', spell: 'frostlicht', dc: 15 });
    expect(e.find((x) => x.t === 'spell')).toMatchObject({ t: 'spell', spell: 'frostlicht', mode: 'known' });
    has(fx({ text: 'Du kannst den Zauber Glutpfeil damit wirken (Zauberangriffsbonus von +7).', refs: ['glutpfeil'] }), { t: 'spellDc', spell: 'glutpfeil', attack: 7 });
  });
});

describe('itemText: Vorteil, Zauber-SG, Schaden, Ladungskosten', () => {
  it('Vorteil, Bonus auf Zauber und zusätzlicher Schaden der Waffe', () => {
    has(fx('While wearing this cloak, you have Advantage on Dexterity (Stealth) checks.'), { t: 'advantage', on: 'skill', ids: ['stealth'] });
    const all = itemEffectsFromText([{ text: 'Wenn du mit dieser Waffe triffst, erleidet das Ziel zusätzlich 1W6 Kälteschaden.' }], { weaponLike: true }).effects;
    expect(all).toContainEqual(expect.objectContaining({ t: 'extraDamage', damage: ['cold'] }));
  });
});

describe('Zähler im Text nie als innere Kennung', () => {
  it('„once … until the next dawn“: Aktion zeigt „einmal bis zum Morgengrauen“, nicht „Nutzung dawn“', () => {
    const es = fx('You can take a Magic action to make the bell chime.', 'Once used, this property can’t be used again until the next dawn.');
    const line = es.map((e) => effectText(e, () => null, es)).join(' · ');
    expect(line).not.toMatch(/\bdawn\b/);
    expect(es.some((e) => e.t === 'action' && e.uses === 'dawn')).toBe(true);
    expect(line).toContain('Aktion (einmal bis zum Morgengrauen)');
  });

  it('usesRefText: Zähler mit Namen, Rast-Kennungen, unbekannte Kennung', () => {
    const sib: Effect[] = [{ t: 'uses', id: 'u0', label: 'Laternenglut', count: 2, rest: 'long' }, { t: 'uses', id: 'dawn-2', label: '', count: 3, rest: 'long' }];
    expect(usesRefText('u0', sib)).toBe('Nutzung Laternenglut');
    expect(usesRefText('dawn-2', sib)).toBe('3-mal bis zum Morgengrauen');
    expect(usesRefText('dawn')).toBe('einmal bis zum Morgengrauen');
    expect(usesRefText('short')).toBe('bis zur Kurzen Rast');
    expect(usesRefText('long')).toBe('bis zur Langen Rast');
    expect(usesName('u0', sib)).toBe('Laternenglut');
  });

  it('Vorräte anderer Merkmale deutsch, innere Kennung ohne Zähler neutral – nie „u3“ oder „second-wind“', () => {
    expect(usesRefText('channel-divinity')).toBe('Nutzung Göttliche Macht fokussieren');
    expect(usesRefText('wild-shape')).toBe('Nutzung Tiergestalt');
    expect(usesName('bardic-inspiration')).toBe('Bardische Inspiration');
    expect(usesName('focus')).toBe('Fokuspunkte');
    expect(usesRefText('u3')).toBe('Nutzung dieses Merkmals');
    expect(usesName('u3')).toBe('Nutzung dieses Merkmals');
    const sib: Effect[] = [{ t: 'uses', id: 'u0', label: 'Laternenglut', count: 1, rest: 'long' }];
    const line = effectText({ t: 'refill', target: 'u0', by: { uses: 'second-wind', cost: 1 } }, () => null, sib);
    expect(line).toBe('Nutzung Laternenglut zurückholen gegen 1 × Durchschnaufen');
    // Zauberwahl mit Zähler: Name aus den Nachbarn.
    const pick = choiceText({ id: 'c', label: 'Glutzauber', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'known', uses: 'u0' } }, () => null, [], sib);
    expect(pick).toContain('(Nutzung Laternenglut)');
  });

  it('Vorschau des Nachbesserns: Zähler, der schon im Baustein stand, heißt mit Namen', () => {
    const effects: Effect[] = [
      { t: 'uses', id: 'u3', label: 'Laternenglut', count: 1, rest: 'long' },
      { t: 'refill', target: 'u3', by: { uses: 'second-wind', cost: 1 } },
    ];
    const added = { choices: [], effects: [effects[1]!] };
    const block = { type: 'wwBlock', attrs: { data: { kind: 'rule', id: 'b', rule: { variant: 'feature', levels: [3], choices: [], effects } } } };
    const page = { content: { type: 'doc', content: [{ type: 'paragraph' }, block] }, tabs: [] };
    const sib = refreshSiblings({ page, added });
    expect(effectText(effects[1]!, () => null, sib)).toBe('Nutzung Laternenglut zurückholen gegen 1 × Durchschnaufen');
    // Ohne Baustein auf der Seite: nur das Ergänzte – die Kennung erscheint trotzdem nicht.
    const none = refreshSiblings({ page: { content: { type: 'doc', content: [] }, tabs: [] }, added });
    expect(effectText(effects[1]!, () => null, none)).toBe('Nutzung dieses Merkmals zurückholen gegen 1 × Durchschnaufen');
  });
});
