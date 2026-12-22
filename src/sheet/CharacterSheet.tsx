/**
 * Der gemeinsame Charakterbogen – derselbe in der Spieler-App (Handy, Tablet) und in Weltwerk (Desktop). Kontextfrei:
 * nur Props, kein Arbeitsbereich, kein Editor, kein Netz. Er zeigt die Feldliste „Spielerfigur“ und meldet jede
 * Änderung als `CharChanges` (Pfad → Wert, null = löschen); stempeln, speichern und senden macht der Gastgeber.
 *
 * Aufbau nach dem Vorbild von D&D Beyond (docs/charakterbau.md, „Bogen wie D&D Beyond“ und „Bogen: Abgleich und
 * Vertrag“): Kopf, oberste Zeile (Attribute, ÜB, Bewegung, Inspiration, TP), links Rettungswürfe/Sinne/Übungen, Mitte
 * Fertigkeiten, rechts Kampfwerte und die Reiter Aktionen, Zauber, Inventar, Merkmale, Hintergrund, Notizen. Auf dem
 * Handy eine Spalte mit Reitern (Grundwerte und Fertigkeiten sind dann eigene Reiter), dazwischen zwei Spalten.
 * Seitenfenster (TP, Rasten, Zustände, Waffe, Zauber, Gegenstand, Merkmal) öffnen über `s.open`.
 *
 * Diese Datei ist nur die Hülle: Modell rechnen (domain/sheet, domain/sheetPlay), Teile anordnen, Reiter und
 * Seitenfenster führen, Würfelergebnis zeigen. Die Teile stehen in parts/ und tabs/ (wem was gehört: siehe Vertrag).
 */
import './sheet.css';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { P, type CharEntries } from '../domain/charDoc';
import type { SheetDerived } from '../domain/character';
import { priceOf, purseChanges, purseOf, purseText, refundChanges, spendCoins, type Purse } from '../domain/coins';
import { unpackChanges } from '../domain/packs';
import type { CharacterFieldSet } from '../domain/playerProtocol';
import { withRuleHpFollow } from '../domain/levelUp';
import type { RulesLookup } from '../domain/rulesPackage';
import { ammoOne, ammoText } from '../domain/ammo';
import { initiativeOffers, type InitiativeOffer } from '../domain/sheetResources';
import { damageChanges, itemChanges, removeItemChanges, sheetModel, valueChanges, withOwnWay, type CharChanges, type RollMode } from '../domain/sheet';
import { critDamage, endConcentrationChanges, healActionChanges, parseDice, rerollD20, rollD20, rollDice, settledChanges, sheetPlay, trackerChanges, undoWithoutConcentration, type D20Roll } from '../domain/sheetPlay';
import { attackRunEnds, concentratingOn } from '../domain/running';
import { castChanges, castDoneText, concentrationHint, ownEntries, withOwnTrackers } from '../domain/sheetActions';
import { castGain, checkDoneChanges, type GainKind, concentrationCheckText, concentrationHeld, concentrationRollMode, damageWithCheck, initiativeRollMode, rollText } from '../domain/sheetRolls';
import { d20Expr, rollLabel } from '../domain/sheetTop';
import { revertChanges } from '../domain/entryDraft';
import { splitHpHints } from '../domain/levelUpButton';
import type { StatField } from '../domain/stats';
import { CombatBox } from './parts/CombatBox';
import { SignMark } from './parts/common';
import { ConditionsPanel } from './parts/ConditionsPanel';
import { Header } from './parts/Header';
import { HpPanel } from './parts/HpPanel';
import { LeftColumn } from './parts/LeftColumn';
import { RulePanel } from './parts/Panel';
import { RestPanel } from './parts/RestPanel';
import { useRollMenu, WayToggle, type OwnWay } from './parts/RollWay';
import { RunControls, RunningLine, underConcentration } from './parts/Running';
import { Skills } from './parts/Skills';
import { TopRow } from './parts/TopRow';
import type { PanelRequest, SheetCtx } from './parts/types';
import { Actions } from './tabs/Actions';
import { AttackPanel } from './tabs/AttackPanel';
import { Background } from './tabs/Background';
import { CoinsPanel } from './tabs/CoinsPanel';
import { FeaturePanel } from './tabs/FeaturePanel';
import { Features } from './tabs/Features';
import { InventoryTab } from './tabs/Inventory';
import { ItemPanel } from './tabs/ItemPanel';
import { Notes } from './tabs/Notes';
import { FormPanel } from './tabs/FormPanel';
import { HealPanel } from './tabs/HealPanel';
import { ResourcePanel } from './tabs/ResourcePanel';
import { SpellbookPanel } from './tabs/SpellbookPanel';
import { SpellPanel } from './tabs/SpellPanel';
import { Spells } from './tabs/Spells';
import { portalRoot } from './parts/portal';

export interface CharacterSheetProps {
  /** Die Feldliste „Spielerfigur“ (bei hello mitgeschickt bzw. aus der Kampagne); null = fehlt. */
  fieldSet: CharacterFieldSet | null;
  /** Die Einträge der Figur (gemischter Stand samt eigener, noch nicht bestätigter Änderungen). */
  entries: CharEntries;
  /** Jede Änderung als Bündel; leere Bündel kommen nie. */
  onChange: (changes: CharChanges) => void;
  /** Adresse eines Bildes zur Prüfsumme (Spieler-App: beim Dienst; Weltwerk: im Kampagnenordner). */
  imageUrl?: (hash: string) => string | null;
  /** Bild wählen (lädt der Gastgeber hoch und meldet dann `imageChanges`). Ohne: kein Knopf. */
  onPickImage?: () => void;
  readOnly?: boolean;
  /** Kennung für neue Gegenstände (Pfadabschnitt, siehe `isItemId`). */
  newId?: () => string;
  /** Hinweis, wenn die Feldliste fehlt (Weltwerk: wo man sie bekommt; Spieler-App: „Der Spielleiter …“). */
  missingHint?: string;
  /**
   * Was der Charakterbau nach dem Regelwerk ergibt (domain/character: sheetDerived); null/fehlt = Bogen von Hand.
   * Eigene Werte gehen immer vor; weicht einer ab, steht unauffällig „Regel: 14“ daneben (Antippen = wieder nach Regel).
   */
  derived?: SheetDerived | null;
  /** „Charakterbau“ öffnen (Assistent); ohne: kein Knopf, offene Wahlen nur als Hinweis. */
  onBuild?: () => void;
  /** „Aufstieg auf Stufe N“ (Spieler-App und Weltwerk, unter Stufe 20); ohne: kein Knopf. */
  onLevelUp?: () => void;
  /** N für den Knopf (levelUp.levelUpTo bzw. Stufe + 1). */
  levelUpTo?: number | null;
  /** Text des Knopfs (domain/levelUpButton); fehlt = „Aufstieg auf Stufe N“. */
  levelUpLabel?: { text: string; short: string };
  /** Das Regelwerk (Verzeichnis) – für Waffen, Zauber und Gegenstände aus dem Inventar; null/fehlt = keins. */
  rules?: RulesLookup | null;
  /** Regeltext einer Seite zeichnen (Spieler-App: aus dem Regelpaket); fehlt = Seitenfenster ohne Text. */
  ruleText?: (pageId: string, section?: string) => ReactNode;
  /** Zufall fürs Würfeln (Tests); Vorgabe Math.random. */
  rand?: () => number;
  /** Die Gruppe (Spieler-App): Knöpfe „In die Gruppe legen“ bei Gegenständen und Münzen; fehlt = keine Knöpfe. */
  group?: SheetGroup;
  /** false = der Bogen ist gerade nicht zu sehen (anderer Bereich der App): seine Meldung geht weg. */
  visible?: boolean;
  /** Nur der Kopf (Fenster der Figur am Spieltisch): TP, Bewegung, Initiative, RK, Zustände und was gerade läuft. */
  head?: boolean;
}

/** Züge in die Gruppe, beim Gastgeber zusammen gespeichert. null = ging nicht; sonst „Rückgängig“ (false = zu spät). */
export interface SheetGroup {
  giveItem: (id: string, qty: number) => (() => boolean) | null;
  giveCoins: (purse: Purse) => (() => boolean) | null;
}

/** Reiter. `basics` und `skills` gibt es nur schmal (breit stehen sie als Spalten daneben). */
type Tab = 'basics' | 'skills' | 'actions' | 'spells' | 'inventory' | 'features' | 'story' | 'notes';
const TABS: { key: Tab; label: string; narrow?: true }[] = [
  { key: 'basics', label: 'Grundwerte', narrow: true },
  { key: 'skills', label: 'Fertigkeiten', narrow: true },
  { key: 'actions', label: 'Aktionen' },
  { key: 'spells', label: 'Zauber' },
  { key: 'inventory', label: 'Inventar' },
  { key: 'features', label: 'Merkmale' },
  { key: 'story', label: 'Hintergrund' },
  { key: 'notes', label: 'Notizen' },
];
const TAB_PANES: Record<Exclude<Tab, 'basics' | 'skills'>, (p: { s: SheetCtx }) => ReactNode> = {
  actions: Actions,
  spells: Spells,
  inventory: InventoryTab,
  features: Features,
  story: Background,
  notes: Notes,
};
/** Zuletzt offener Reiter, auf dem Gerät gemerkt. */
const TAB_KEY = 'weltwerk.bogen.reiter';
const readTab = (): Tab => {
  try {
    const v = localStorage.getItem(TAB_KEY);
    return TABS.find((t) => t.key === v)?.key ?? 'basics';
  } catch {
    return 'basics';
  }
};
const writeTab = (tab: Tab): void => {
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    // Ohne Speicher (privates Fenster) beginnt der Bogen wieder bei den Grundwerten.
  }
};
const PANE_LABELS: Record<Tab, string> = Object.fromEntries(TABS.map((t) => [t.key, t.label])) as Record<Tab, string>;

const randomId = (): string => {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
};

/** So lange bleibt ein Würfelergebnis stehen, mit Knopf länger. */
const ROLL_MS = 6000;
const ROLL_ACTION_MS = 12000;
/** So lange gilt „der letzte Angriff war kritisch“. */
const CRIT_MS = 60000;

/** So lange ist ein neuer Gegenstand im Inventar hervorgehoben. */
const FRESH_MS = 4000;

type ToastButton = { label: string; run: () => void };
/** Höchstens zwei Knöpfe: der letzte ist der Hauptknopf, der erste steht davor. */
const toastButtons = (list: readonly ToastButton[]): Pick<Toast, 'action' | 'more'> => ({
  ...(list.length ? { action: list.length > 1 ? list[1]! : list[0]! } : {}),
  ...(list.length > 1 ? { more: list[0]! } : {}),
});

/** Kleine Meldung unten: Wurf, Zauber oder neuer Gegenstand, mit Grund und höchstens einem Knopf (`more`: ein zweiter davor). */
interface Toast {
  label: string;
  text: string;
  /** „Kritisch“ – hervorgehoben vor dem Wurf. */
  strong?: string;
  note?: string;
  action?: { label: string; run: () => void };
  more?: { label: string; run: () => void };
  /** Neues in der Liste: der Bogen lässt unten Platz, damit die Meldung es nicht verdeckt. */
  room?: true;
}

export function CharacterSheet({ fieldSet, entries, onChange, imageUrl, onPickImage, readOnly = false, newId = randomId, missingHint, derived = null, onBuild, onLevelUp, levelUpTo = null, levelUpLabel, rules = null, ruleText, rand = Math.random, group, visible = true, head = false }: CharacterSheetProps) {
  const m = useMemo(() => sheetModel(fieldSet, entries, derived), [fieldSet, entries, derived]);
  const play = useMemo(() => withOwnTrackers(sheetPlay({ model: m, entries, derived, rules }), ownEntries(entries)), [m, entries, derived, rules]);
  const [tab, setTab] = useState<Tab>(readTab);
  const [panel, setPanel] = useState<PanelRequest | null>(null);
  const [toast, setToast] = useState<(Toast & { n: number }) | null>(null);
  const show = useCallback((t: Toast) => setToast((old) => ({ ...t, n: (old?.n ?? 0) + 1 })), []);
  // Der letzte Angriffswurf war kritisch: bis zum nächsten Angriff (höchstens eine Minute) zählen Schadenswürfel doppelt.
  const critUntil = useRef(0);
  // Vorteil oder Nachteil, selbst gewählt: gilt für den nächsten W20 (Umschalter bzw. langes Drücken).
  const [way, setWay] = useState<OwnWay>(null);
  const wayNow = useRef<OwnWay>(null);
  const chooseWay = useCallback((w: OwnWay) => {
    wayNow.current = w;
    setWay(w);
  }, []);
  const ownMode = (mode: RollMode | undefined): RollMode | undefined => {
    const w = wayNow.current;
    if (w) chooseWay(null);
    return withOwnWay(mode, w);
  };
  const rollMenu = useRollMenu((el, w) => {
    chooseWay(w);
    el.click();
    chooseWay(null);
  });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? ROLL_ACTION_MS : ROLL_MS);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!visible) setToast(null);
  }, [visible]);

  const settle = useCallback(
    (raw: CharChanges): CharChanges => {
      // 0 TP und Zustände, die kampfunfähig machen, beenden die Konzentration; mit ihr endet, was an ihr hängt.
      const c = settledChanges(raw, entries, play, m.hp);
      // Ändert die Änderung den Regelwert der TP (Gegenstand, Talent, Beistand …), folgt eine darauf stehende Höchstzahl.
      return rules && fieldSet ? withRuleHpFollow(rules, fieldSet.fields, entries, c) : c;
    },
    [rules, fieldSet, entries, play, m.hp],
  );
  const commit = useCallback(
    (raw: CharChanges) => {
      if (Object.keys(raw).length) onChange(settle(raw));
    },
    [onChange, settle],
  );
  const close = useCallback(() => setPanel(null), []);
  // „Rückgängig“ einer Meldung wird später angetippt: dann zählt der Stand von dann, nicht der beim Wirken.
  const live = useRef({ hp: m.hp, conditions: play.conditions, onChange, entries, coins: m.coins, commit });
  live.current = { hp: m.hp, conditions: play.conditions, onChange, entries, coins: m.coins, commit };
  const me = useRef(m);
  me.current = m;
  const undoNow = (undo: CharChanges) => live.current.onChange(undoWithoutConcentration(undo, live.current));

  // Neues im Inventar: hervorheben, melden, zurücknehmen lassen; der Listenpreis ist nur ein Angebot (Beute kostet nichts).
  const [fresh, setFresh] = useState<string | null>(null);
  useEffect(() => {
    if (fresh === null) return;
    const t = setTimeout(() => setFresh(null), FRESH_MS);
    return () => clearTimeout(t);
  }, [fresh]);
  const pay = (price: Purse) => {
    const before = purseOf(live.current.coins);
    const paid = spendCoins(before, price);
    if (!paid) return show({ label: '', text: `Dafür reicht dein Geld nicht (${purseText(before)}).` });
    live.current.commit(purseChanges(before, paid));
    show({ label: '', text: `${purseText(price)} bezahlt.`, action: { label: 'Rückgängig', run: () => live.current.commit(refundChanges(before, paid, purseOf(live.current.coins), price)) } });
  };
  const addItem: SheetCtx['addItem'] = (changes, { id, name, qty }) => {
    if (!Object.keys(changes).length) return;
    commit(changes);
    setFresh(id);
    const ref = changes[P.item(id, 'ref')];
    const price = priceOf(typeof ref === 'string' ? rules?.page(ref)?.item?.cost ?? '' : '', qty);
    const enough = price !== null && spendCoins(purseOf(m.coins), price) !== null;
    show({
      label: '',
      room: true,
      text: `${qty > 1 ? `${qty} × ` : ''}${name} ${qty > 1 ? 'liegen' : 'liegt'} jetzt im Inventar.`,
      ...(price && enough ? { more: { label: `${purseText(price)} bezahlen`, run: () => pay(price) } } : {}),
      action: { label: 'Rückgängig', run: () => live.current.commit(removeItemChanges(live.current.entries, id)) },
    });
  };
  const unpack = (id: string) => {
    const name = play.inventory.rows.find((r) => r.item.id === id)?.name ?? '';
    const done = unpackChanges(rules, entries, id, newId);
    if (!done) return;
    const undo = revertChanges(entries, settle(done.changes));
    commit(done.changes);
    setPanel(null);
    setFresh(done.box);
    show({ label: '', room: true, text: `${name} ausgepackt – alles liegt im Behälter „${done.boxName}“.`, action: { label: 'Rückgängig', run: () => undoNow(undo) } });
  };

  // Natürliche 1 und Halblingsglück: noch einmal werfen, das neue Ergebnis gilt (auch eine neue 1).
  const rerollButton = (r: D20Roll, critFrom: number, then: (next: D20Roll) => void) =>
    play.reroll && r.d20 === 1 && !r.again ? [{ label: `${play.reroll}: neu würfeln`, run: () => then(rerollD20(r, rand, critFrom)) }] : [];
  const takeOffer = (o: InitiativeOffer) => {
    if ('row' in o) return setPanel({ kind: 'heal', page: o.row.page ?? '', title: o.row.title });
    const undo = revertChanges(entries, settle(o.plan.changes));
    commit(o.plan.changes);
    show({ label: '', text: `${o.title}: aufgefüllt.`, action: { label: 'Rückgängig', run: () => undoNow(undo) } });
  };

  // Gewürfelte bzw. feste Heilung auf die eigene Figur (Zauber): TP heilen oder temporäre TP, mit „Rückgängig“.
  const gainMe = (kind: GainKind, amount: number) => {
    const now = me.current;
    const c = healActionChanges({ hp: now.hp, death: { ok: now.deathOk, fail: now.deathFail, stable: now.stable }, uses: null, spend: 0, amount, target: 'self', temp: kind === 'temp' });
    const before = live.current.entries;
    if (!Object.keys(c).length) return show({ label: '', text: kind === 'temp' ? `Du hast schon ${now.hp?.temp ?? 0} temporäre TP – der höhere Wert gilt.` : 'Deine TP sind schon voll.' });
    live.current.commit(c);
    show({ label: '', text: kind === 'temp' ? `${amount} temporäre TP.` : `${amount} TP geheilt.`, action: { label: 'Rückgängig', run: () => undoNow(revertChanges(before, c)) } });
  };

  const penalty = play.conditions.d20Penalty;
  const s: SheetCtx = {
    addItem,
    unpack,
    fresh,
    m,
    play,
    fieldSet,
    entries,
    derived,
    rules,
    readOnly,
    commit,
    settle,
    ownMode,
    setValue: (field: StatField, raw: string) => commit(valueChanges(fieldSet, entries, field, raw, derived)),
    newId,
    // Ein neues Fenster räumt die Meldung weg, sonst deckt sie dessen Knöpfe zu.
    open: (r) => {
      setToast(null);
      setPanel(r);
    },
    close,
    roll: (label, expr, dieMin, more = {}) => {
      const e = parseDice(expr);
      if (!e) return null;
      const result = rollDice(e, rand, dieMin);
      const { gain, spend, note } = more;
      const undo = spend ? revertChanges(entries, trackerChanges(spend, spend.used + 1)) : null;
      if (spend) commit(trackerChanges(spend, spend.used + 1));
      const left = spend ? Math.max(0, spend.max - spend.used - 1) : 0;
      show({
        label,
        text: result.text,
        ...(note || spend ? { note: note ?? `${spend!.label}: noch ${left}` } : {}),
        ...(gain && !readOnly && m.hp ? { action: { label: 'Auf mich', run: () => gainMe(gain, result.total) } } : undo ? { action: { label: 'Rückgängig', run: () => undoNow(undo) } } : {}),
      });
      return result;
    },
    d20: (name, bonus, given, more = {}) => {
      const e = parseDice(d20Expr(bonus, penalty) ?? '');
      if (!e) return null;
      const mode = ownMode(given);
      const result = rollD20(e, mode?.way ?? 'normal', rand, 20, mode?.dice);
      // Vorräte, die mit dem Initiativewurf zurückkommen (Unglaublicher Stoffwechsel), bietet die Meldung gleich an.
      const offers = more.initiative && !readOnly ? initiativeOffers(play).map((o) => ({ label: `${o.title}${'row' in o ? ' …' : ''}`, run: () => takeOffer(o) })) : [];
      const tell = (r: D20Roll, text: string) => {
        const buttons = [...rerollButton(r, 20, (next) => tell(next, next.text)), ...offers];
        show({ label: rollLabel(name, penalty), text, ...(mode?.hint ? { note: mode.hint } : {}), ...toastButtons(buttons) });
      };
      tell(result, rollText(result, mode));
      return result;
    },
    attack: (name, bonus, given, more = {}) => {
      const e = parseDice(d20Expr(bonus, penalty) ?? '');
      if (!e) return null;
      const mode = ownMode(given);
      const result = rollD20(e, mode?.way ?? 'normal', rand, more.critFrom, mode?.dice);
      // Was nur für den nächsten Angriff gilt (Zielsicher), ist damit verbraucht.
      const spent = attackRunEnds((play.running ?? []).map((r) => r.run), concentratingOn(entries));
      // Das Geschoss ist fort, auch wenn der Wurf danebengeht.
      const { damage, ammo } = more;
      const shot = ammo && ammo.qty > 0 && !readOnly ? itemChanges(ammo.id, { qty: ammo.qty - 1 }) : null;
      if (!readOnly) commit({ ...spent, ...shot });
      const back = shot ? revertChanges(entries, shot) : null;
      const tell = (r: D20Roll, text: string) => {
        critUntil.current = r.crit ? Date.now() + CRIT_MS : 0;
        const buttons = [
          ...rerollButton(r, more.critFrom ?? 20, (next) => tell(next, next.text)),
          ...(r.crit && damage ? [{ label: `Schaden ${critDamage(damage)}`, run: () => s.attackDamage(name, damage, { crit: true, ...(more.dieMin !== undefined ? { dieMin: more.dieMin } : {}) }) }] : []),
          ...(back && ammo ? [{ label: `${ammoOne(ammo.kind)} zurück`, run: () => live.current.commit(back) }] : []),
        ];
        show({
          label: rollLabel(`${name} – Angriff`, penalty),
          text,
          ...(r.crit ? { strong: 'Kritisch' } : r.miss ? { strong: 'Natürliche 1, daneben' } : {}),
          note: [ammo ? ammoText(ammo.kind, ammo.qty - 1) : '', mode?.hint ?? ''].filter(Boolean).join('; '),
          ...toastButtons(buttons),
        });
      };
      tell(result, rollText(result, mode));
      return result;
    },
    attackDamage: (name, expr, more = {}) => {
      const crit = more.crit === true || Date.now() < critUntil.current;
      return s.roll(`${name} – Schaden${crit ? ' (kritisch)' : ''}`, crit ? critDamage(expr) : expr, more.dieMin);
    },
    cast: (opt, spell, onMe) => {
      const changes = settle(castChanges(opt, spell, onMe));
      const undo = revertChanges(entries, changes);
      const ends = concentrationHint(play, spell, opt.level);
      commit(changes);
      // Heilzauber: gleich würfeln bzw. die feste Zahl nehmen.
      const gain = m.hp ? castGain(spell.row, opt) : null;
      const take: ToastButton | null = !gain ? null : gain.amount !== null ? { label: `Auf mich (${gain.amount})`, run: () => gainMe(gain.kind, gain.amount!) } : gain.expr ? { label: `${gain.text} würfeln`, run: () => s.roll(`${spell.row.title} – ${gain.kind === 'temp' ? 'temporäre TP' : 'Heilung'}`, gain.expr!, undefined, { gain: gain.kind }) } : null;
      show({ ...(take ? { more: take } : {}), label: '', text: castDoneText(opt, spell.row.title), ...(ends ? { note: `${ends}.` } : {}), ...(Object.keys(undo).length ? { action: { label: 'Rückgängig', run: () => undoNow(undo) } } : {}) });
    },
    done: (text, changes) => {
      const all = settle(changes);
      const undo = revertChanges(entries, all);
      commit(all);
      show({ label: '', text, ...(Object.keys(undo).length ? { action: { label: 'Rückgängig', run: () => undoNow(undo) } } : {}) });
    },
    endRun: (title, changes) => {
      const end = settle(changes);
      const undo = revertChanges(entries, end);
      commit(end);
      show({ label: '', text: `${title} beendet.`, action: { label: 'Rückgängig', run: () => undoNow(undo) } });
    },
    damage: (amount, crit) => {
      if (!m.hp || amount <= 0) return;
      commit(damageWithCheck(play, m.hp, amount, damageChanges(m.hp, amount, { ok: m.deathOk, fail: m.deathFail, stable: m.stable }, crit)));
    },
    rand,
  };
  // Eigenen Wert entfernen – der Wert folgt wieder dem Regelwerk.
  if (!readOnly) s.toRule = (field: StatField) => commit({ [P.value(field.id)]: null });
  if (imageUrl) s.imageUrl = imageUrl;
  if (onPickImage) s.onPickImage = onPickImage;
  if (onBuild) s.onBuild = onBuild;
  if (onLevelUp && levelUpTo !== null) {
    s.onLevelUp = onLevelUp;
    s.levelUpTo = levelUpTo;
    if (levelUpLabel) s.levelUpLabel = levelUpLabel;
  }
  if (missingHint !== undefined) s.missingHint = missingHint;
  if (ruleText) s.ruleText = ruleText;
  if (group && !readOnly) {
    const given = (undo: (() => boolean) | null, text: string): boolean => {
      if (!undo) return false;
      setPanel(null);
      show({
        label: '',
        text,
        action: {
          label: 'Rückgängig',
          run: () => {
            if (!undo()) show({ label: '', text: 'Das geht nicht mehr – es hat sich inzwischen etwas geändert.' });
          },
        },
      });
      return true;
    };
    s.toGroup = {
      item: (id, qty, name) => given(group.giveItem(id, qty), `${qty > 1 ? `${qty} × ` : ''}${name} ${qty > 1 ? 'liegen' : 'liegt'} jetzt bei der Gruppe`),
      coins: (purse) => given(group.giveCoins(purse), `${purseText(purse)} in die Gruppenkasse gelegt`),
    };
  }

  const conRow = m.saves.find((a) => a.key === 'con');
  const conSave = parseDice(d20Expr(conRow?.save?.text, penalty) ?? '');
  const rollConcentration = () => {
    const now = play.concentration;
    const check = now?.checks[0];
    if (!now || check === undefined || !conRow || !conSave) return;
    const mode = ownMode(concentrationRollMode(play, conRow))!;
    const result = rollD20(conSave, mode.way, rand, 20, mode.dice);
    const label = rollLabel(`Konzentration, SG ${check}`, penalty);
    const why = mode.hint ? [mode.hint] : [];
    const done = checkDoneChanges(now);
    tell(result, rollText(result, mode), now, {});

    function tell(r: D20Roll, text: string, was: NonNullable<typeof now>, before: CharChanges) {
      // Neu geworfen: erst gilt wieder der Stand vor dem Wurf (`before`), dann das neue Ergebnis.
      const again = rerollButton(r, 20, (next) => tell(next, next.text, was, revertChanges(entries, settle({ ...endConcentrationChanges(), ...done }))));
      if (!concentrationHeld(r, check!)) return lost(was, done, text, again);
      live.current.onChange({ ...before, ...settle(done) });
      show({ label, text, strong: 'hält', ...(why.length ? { note: why[0]! } : {}), ...toastButtons(again) });
    }

    function lost(was: NonNullable<typeof now>, rest: CharChanges, text: string, again: ToastButton[]) {
      const end = settle(endConcentrationChanges());
      // „Rückgängig“ bringt alles zurück, nur den eben geworfenen Rettungswurf nicht.
      const undo = { ...revertChanges(entries, end), ...rest };
      commit(end);
      show({ label, text, strong: 'verloren', note: [`${was.title} endet.`, ...why].join(' '), ...toastButtons([...again, { label: 'Rückgängig', run: () => undoNow(undo) }]) });
    }
  };

  const bodyRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef<HTMLDivElement>(null);
  const pickTab = (key: Tab) => {
    setTab(key);
    writeTab(key);
    // Klebt die Leiste gerade, beginnt der neue Reiter an seinem Anfang statt mitten im Text.
    requestAnimationFrame(() => {
      const bar = stickRef.current;
      const pane = bodyRef.current?.querySelector<HTMLElement>(key === 'basics' ? '.cs-top' : `.cs-pane-${key}`);
      if (!bar || !pane || getComputedStyle(bar).position !== 'sticky') return;
      const { bottom, height } = bar.getBoundingClientRect();
      if (pane.getBoundingClientRect().top >= bottom - 1) return;
      pane.style.scrollMarginTop = `${Math.ceil(height)}px`;
      pane.scrollIntoView({ block: 'start' });
    });
  };

  // Breit gibt es keine Reiter Grundwerte/Fertigkeiten: dann gilt Aktionen.
  const wideTab: Tab = tab === 'basics' || tab === 'skills' ? 'actions' : tab;
  const paneClass = (key: Tab, extra: string) => `cs-pane ${extra}${tab === key ? ' cs-active' : ''}${wideTab === key ? ' cs-wide-active' : ''}`;
  const d = m.derived;
  // Hinweise unten: alles außer dem, was schon in seinem Reiter steht (Inventar, Zauber).
  const inTabs = new Set([...play.inventory.hints, ...play.spells.hints]);
  const hints = [...new Set([...m.hints, ...splitHpHints(d?.hints ?? []).rest, ...play.hints])].filter((h) => !inTabs.has(h));

  return (
    <div className="cs-sheet" lang="de" {...rollMenu.handlers}>
      <div ref={bodyRef} className={`cs-body${tab === 'basics' || head ? '' : ' cs-off-basics'}${toast?.room ? ' cs-toast-room' : ''}${head ? ' cs-head-only' : ''}`}>
        {head && (
          <>
            <TopRow s={s} brief />
            <CombatBox s={s} />
            <RunningLine s={s} />
            <ConcentrationLine s={s} {...(conSave && !readOnly ? { onRoll: rollConcentration } : {})} />
          </>
        )}
        {!head && <Header s={s} />}
        {m.noFieldSet && <p className="cs-notice">{missingHint ?? 'Die Feldliste „Spielerfigur“ fehlt – die Werte erscheinen, sobald es sie gibt.'}</p>}
        {!head && <TopRow s={s} />}

        {!head && <div className="cs-layout">
          <div className="cs-col-a">
            <section className={paneClass('basics', 'cs-area-left')} aria-label="Rettungswürfe, Sinne und Übungen">
              <LeftColumn s={s} />
            </section>
            <section className={paneClass('skills', 'cs-area-skills cs-pane-skills')} aria-label="Fertigkeiten">
              <Skills s={s} />
            </section>
          </div>
          <div className="cs-col-b">
            <CombatBox s={s} />
            {/* Klebt am Handy oben fest: TP, RK und alle Reiter sind immer mit einem Tipp da. */}
            <div ref={stickRef} className="cs-stick">
              <VitalsLine s={s} toggle={<WayToggle way={way} onChange={chooseWay} />} />
              <RunningLine s={s} />
              <ConcentrationLine s={s} {...(conSave && !readOnly ? { onRoll: rollConcentration } : {})} />
              <nav className="cs-tabs" role="tablist" aria-label="Bereiche des Bogens">
                {TABS.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.key}
                    className={`cs-tab cs-tab-${t.key}${t.narrow ? ' cs-tab-narrow' : ''}${tab === t.key ? ' cs-on' : ''}${wideTab === t.key ? ' cs-wide-on' : ''}`}
                    onClick={() => pickTab(t.key)}
                  >
                    {t.label}
                  </button>
                ))}
                <WayToggle way={way} onChange={chooseWay} className="cs-way-wide" />
              </nav>
            </div>
            {(Object.keys(TAB_PANES) as (keyof typeof TAB_PANES)[]).map((key) => {
              const Pane = TAB_PANES[key];
              return (
                <section key={key} className={paneClass(key, `cs-pane-${key}`)} aria-label={PANE_LABELS[key]}>
                  <Pane s={s} />
                </section>
              );
            })}
          </div>
        </div>}

        {!head && hints.length > 0 && (
          <ul className="cs-hints" aria-label="Hinweise">
            {hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        )}
        {/* Über allem (auch über Seitenfenstern und der Leiste der Spieler-App), unten mittig; Antippen geht hindurch. */}
        {toast &&
          createPortal(
            <div className="cs-sheet cs-panel-root cs-roll-root">
              <div key={toast.n} className={`cs-roll${toast.more ? ' cs-roll-two' : ''}`} role="status">
                <span>
                  {toast.label && <span className="cs-roll-label">{toast.label}</span>}
                  {toast.text}
                  {toast.strong && <strong className="cs-roll-strong">{toast.strong}</strong>}
                  {toast.note && <span className="cs-roll-why">{toast.note}</span>}
                </span>
                {toast.more && !readOnly && (
                  <button
                    type="button"
                    className="cs-btn cs-roll-act"
                    onClick={() => {
                      setToast(null);
                      toast.more?.run();
                    }}
                  >
                    {toast.more.label}
                  </button>
                )}
                {toast.action && !(readOnly && toast.action.label === 'Rückgängig') && (
                  <button
                    type="button"
                    className="cs-btn cs-roll-act"
                    onClick={() => {
                      setToast(null);
                      toast.action?.run();
                    }}
                  >
                    {toast.action.label}
                  </button>
                )}
              </div>
            </div>,
            portalRoot(),
          )}
      </div>
      {panel && <PanelView s={s} req={panel} />}
      {rollMenu.node}
    </div>
  );
}

/** Schmale Zeile über den Reitern (nur Handy): TP (Antippen öffnet Heilen und Schaden), RK, Initiative und Zustände. */
function VitalsLine({ s, toggle }: { s: SheetCtx; toggle: ReactNode }) {
  const { m, play } = s;
  const hp = m.hp?.set ? m.hp : null;
  const down = hp !== null && hp.cur <= 0;
  const conditions = play.conditions.active.length + (play.conditions.exhaustion > 0 ? 1 : 0);
  const init = m.singles.initiative?.text;
  const mode = initiativeRollMode(play, m.initiativeAdv);
  return (
    <div className="cs-vitals">
      {m.hp && (
        <button type="button" className={`cs-vital cs-vital-hp${down ? ' cs-danger-text' : ''}`} onClick={() => s.open({ kind: 'hp' })} aria-label={hp ? `Trefferpunkte ${hp.cur} von ${hp.max} – Fenster öffnen` : 'Trefferpunkte eintragen'}>
          <span>TP</span>
          <strong>{hp ? `${hp.cur}/${hp.max}` : '–'}</strong>
          {hp !== null && hp.temp > 0 && <span>+{hp.temp}</span>}
        </button>
      )}
      {m.singles.ac && (
        <span className="cs-vital" aria-label={`Rüstungsklasse ${m.singles.ac.text || 'unbekannt'}`}>
          <span>RK</span>
          <strong>{m.singles.ac.text || '–'}</strong>
        </span>
      )}
      {d20Expr(init) && (
        <button type="button" className="cs-vital" data-d20 onClick={() => s.d20('Initiative', init, mode, { initiative: true })} aria-label={`Initiative ${init ?? ''} – würfeln`}>
          <span>Ini</span>
          <strong>{init}</strong>
          <SignMark mode={mode} />
        </button>
      )}
      {toggle}
      <button type="button" className="cs-vital cs-vital-cond" onClick={() => s.open({ kind: 'conditions' })}>
        {conditions > 0 ? <strong>{conditions === 1 ? '1 Zustand' : `${conditions} Zustände`}</strong> : <span>Zustände</span>}
      </button>
    </div>
  );
}

/** Worauf sich die Figur konzentriert (steht nur da, wenn es etwas gibt); nach Schaden mit dem Rettungswurf dafür. */
function ConcentrationLine({ s, onRoll }: { s: SheetCtx; onRoll?: () => void }) {
  const now = s.play.concentration;
  if (!now) return null;
  const open = now.checks;
  const runs = (s.play.running ?? []).filter((r) => underConcentration(s, r));
  return (
    <div className={`cs-conc${open.length ? ' cs-conc-open' : ''}`} role="status">
      <span className="cs-conc-text">
        {!open.length && <span className="cs-conc-label">Konzentration: </span>}
        {now.page ? (
          <button type="button" className="cs-link" onClick={() => s.open({ kind: 'spell', page: now.page! })}>
            {now.title}
          </button>
        ) : (
          <strong>{now.title}</strong>
        )}
      </span>
      {open.length > 0 &&
        (onRoll ? (
          <button type="button" className="cs-btn cs-conc-roll" data-d20 onClick={onRoll}>
            {concentrationCheckText(open)}
          </button>
        ) : (
          <span>{concentrationCheckText(open)}</span>
        ))}
      {open.length > 0 && !s.readOnly && (
        <button type="button" className="cs-link cs-conc-end" title="Am Tisch geworfen oder nicht nötig" onClick={() => s.commit(checkDoneChanges(now))}>
          Geschafft
        </button>
      )}
      {!open.length && runs.map((r) => <RunControls key={r.run.path} s={s} row={r} />)}
      {!s.readOnly && (
        <button type="button" className="cs-link cs-conc-end cs-conc-stop" onClick={() => s.endRun(now.title, endConcentrationChanges())}>
          Beenden
        </button>
      )}
    </div>
  );
}

/** Das offene Seitenfenster – jede Art hat ihr eigenes Fenster in ihrem Teil. */
function PanelView({ s, req }: { s: SheetCtx; req: PanelRequest }) {
  switch (req.kind) {
    case 'hp':
      return <HpPanel s={s} req={req} />;
    case 'coins':
      return <CoinsPanel s={s} />;
    case 'rest':
      return <RestPanel s={s} req={req} />;
    case 'conditions':
      return <ConditionsPanel s={s} req={req} />;
    case 'attack':
      return <AttackPanel s={s} req={req} />;
    case 'spell':
      return <SpellPanel s={s} req={req} />;
    case 'item':
      return <ItemPanel s={s} req={req} />;
    case 'feature':
      return <FeaturePanel s={s} req={req} />;
    case 'rule':
      return <RulePanel s={s} req={req} />;
    case 'spellbook':
      return <SpellbookPanel s={s} req={req} />;
    case 'form':
      return <FormPanel s={s} req={req} />;
    case 'heal':
      return <HealPanel s={s} req={req} />;
    case 'resource':
      return <ResourcePanel s={s} req={req} />;
  }
}
