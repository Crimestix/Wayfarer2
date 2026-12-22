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
import type { CharacterFieldSet } from '../domain/playerProtocol';
import { withRuleHpFollow } from '../domain/levelUp';
import type { RulesLookup } from '../domain/rulesPackage';
import { damageChanges, sheetModel, valueChanges, type CharChanges } from '../domain/sheet';
import { critDamage, endConcentrationChanges, parseDice, rollD20, rollDice, sheetPlay, undoWithoutConcentration, withConcentrationEnd } from '../domain/sheetPlay';
import { castChanges, castDoneText, concentrationHint, ownEntries, withOwnTrackers } from '../domain/sheetActions';
import { checksAfterUndo, concentrationCheck, concentrationCheckText, concentrationHeld, concentrationRollMode, initiativeRollMode, rollText, type OpenChecks } from '../domain/sheetRolls';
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
import { HealPanel } from './tabs/HealPanel';
import { ResourcePanel } from './tabs/ResourcePanel';
import { SpellbookPanel } from './tabs/SpellbookPanel';
import { SpellPanel } from './tabs/SpellPanel';
import { Spells } from './tabs/Spells';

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
/** So lange gilt „der letzte Angriff war kritisch“ bzw. steht der Rettungswurf für die Konzentration bereit. */
const CRIT_MS = 60000;
const CHECK_MS = 120000;

/** Kleine Meldung unten: Wurf oder Zauber, mit Grund und höchstens einem Knopf. */
interface Toast {
  label: string;
  text: string;
  /** „Kritisch“ – hervorgehoben vor dem Wurf. */
  strong?: string;
  note?: string;
  action?: { label: string; run: () => void };
}

export function CharacterSheet({ fieldSet, entries, onChange, imageUrl, onPickImage, readOnly = false, newId = randomId, missingHint, derived = null, onBuild, onLevelUp, levelUpTo = null, levelUpLabel, rules = null, ruleText, rand = Math.random }: CharacterSheetProps) {
  const m = useMemo(() => sheetModel(fieldSet, entries, derived), [fieldSet, entries, derived]);
  const play = useMemo(() => withOwnTrackers(sheetPlay({ model: m, entries, derived, rules }), ownEntries(entries)), [m, entries, derived, rules]);
  const [tab, setTab] = useState<Tab>(readTab);
  const [panel, setPanel] = useState<PanelRequest | null>(null);
  const [toast, setToast] = useState<(Toast & { n: number }) | null>(null);
  const show = useCallback((t: Toast) => setToast((old) => ({ ...t, n: (old?.n ?? 0) + 1 })), []);
  // Der letzte Angriffswurf war kritisch: bis zum nächsten Angriff (höchstens eine Minute) zählen Schadenswürfel doppelt.
  const critUntil = useRef(0);
  // Schaden während der Konzentration: SG der Rettungswürfe, bis sie geworfen sind (je Schaden einer, der älteste zuerst).
  const [checks, setChecks] = useState<readonly number[]>([]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? ROLL_ACTION_MS : ROLL_MS);
    return () => clearTimeout(t);
  }, [toast]);

  const concentrating = play.concentration?.id ?? null;
  // Andere oder beendete Konzentration: ihre offenen Würfe sind hinfällig – außer „Rückgängig“ bringt sie gerade zurück.
  const restore = useRef<OpenChecks | null>(null);
  useEffect(() => {
    const back = restore.current;
    restore.current = null;
    setChecks(back && back.id === concentrating ? back.open : []);
  }, [concentrating]);
  useEffect(() => {
    if (!checks.length) return;
    const t = setTimeout(() => setChecks([]), CHECK_MS);
    return () => clearTimeout(t);
  }, [checks]);

  const commit = useCallback(
    (raw: CharChanges) => {
      if (!Object.keys(raw).length) return;
      // 0 TP und Zustände, die kampfunfähig machen, beenden die Konzentration.
      const c = withConcentrationEnd(raw, play, m.hp);
      // Ändert die Änderung den Regelwert der TP (Gegenstand, Talent …), folgt eine darauf stehende Höchstzahl.
      onChange(rules && fieldSet ? withRuleHpFollow(rules, fieldSet.fields, entries, c) : c);
    },
    [onChange, rules, fieldSet, entries, play, m.hp],
  );
  const close = useCallback(() => setPanel(null), []);
  // „Rückgängig“ einer Meldung wird später angetippt: dann zählt der Stand von dann, nicht der beim Wirken.
  const live = useRef({ hp: m.hp, conditions: play.conditions, concentrating, onChange });
  live.current = { hp: m.hp, conditions: play.conditions, concentrating, onChange };
  const undoNow = (undo: CharChanges, open: readonly number[]) => {
    const back = undoWithoutConcentration(undo, live.current);
    restore.current = checksAfterUndo(back, live.current.concentrating, open);
    live.current.onChange(back);
  };

  const penalty = play.conditions.d20Penalty;
  const s: SheetCtx = {
    m,
    play,
    fieldSet,
    entries,
    derived,
    rules,
    readOnly,
    commit,
    setValue: (field: StatField, raw: string) => commit(valueChanges(fieldSet, entries, field, raw, derived)),
    newId,
    // Ein neues Fenster räumt die Meldung weg, sonst deckt sie dessen Knöpfe zu.
    open: (r) => {
      setToast(null);
      setPanel(r);
    },
    close,
    roll: (label, expr, dieMin) => {
      const e = parseDice(expr);
      if (!e) return null;
      const result = rollDice(e, rand, dieMin);
      show({ label, text: result.text });
      return result;
    },
    d20: (name, bonus, mode) => {
      const e = parseDice(d20Expr(bonus, penalty) ?? '');
      if (!e) return null;
      const result = rollD20(e, mode?.way ?? 'normal', rand);
      show({ label: rollLabel(name, penalty), text: rollText(result, mode), ...(mode?.hint ? { note: mode.hint } : {}) });
      return result;
    },
    attack: (name, bonus, mode, more = {}) => {
      const e = parseDice(d20Expr(bonus, penalty) ?? '');
      if (!e) return null;
      const result = rollD20(e, mode?.way ?? 'normal', rand, more.critFrom);
      critUntil.current = result.crit ? Date.now() + CRIT_MS : 0;
      const { damage } = more;
      show({
        label: rollLabel(`${name} – Angriff`, penalty),
        text: rollText(result, mode),
        ...(result.crit ? { strong: 'Kritisch' } : result.miss ? { strong: 'Natürliche 1, daneben' } : {}),
        ...(mode?.hint ? { note: mode.hint } : {}),
        ...(result.crit && damage ? { action: { label: `Schaden ${critDamage(damage)}`, run: () => s.attackDamage(name, damage, { crit: true, ...(more.dieMin !== undefined ? { dieMin: more.dieMin } : {}) }) } } : {}),
      });
      return result;
    },
    attackDamage: (name, expr, more = {}) => {
      const crit = more.crit === true || Date.now() < critUntil.current;
      return s.roll(`${name} – Schaden${crit ? ' (kritisch)' : ''}`, crit ? critDamage(expr) : expr, more.dieMin);
    },
    cast: (opt, spell) => {
      const changes = castChanges(opt, spell);
      const undo = revertChanges(entries, changes);
      const ends = concentrationHint(play, spell, opt.level);
      commit(changes);
      show({ label: '', text: castDoneText(opt, spell.row.title), ...(ends ? { note: `${ends}.` } : {}), ...(Object.keys(undo).length ? { action: { label: 'Rückgängig', run: () => undoNow(undo, checks) } } : {}) });
    },
    damage: (amount, crit) => {
      if (!m.hp || amount <= 0) return;
      commit(damageChanges(m.hp, amount, { ok: m.deathOk, fail: m.deathFail, stable: m.stable }, crit));
      const dc = concentrationCheck(play, m.hp, amount);
      if (dc !== null) setChecks((open) => [...open, dc]);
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

  const conRow = m.saves.find((a) => a.key === 'con');
  const conSave = parseDice(d20Expr(conRow?.save?.text, penalty) ?? '');
  const rollConcentration = () => {
    const now = play.concentration;
    const check = checks[0];
    if (!now || check === undefined || !conRow || !conSave) return;
    const mode = concentrationRollMode(play, conRow);
    const result = rollD20(conSave, mode.way, rand);
    const label = rollLabel(`Konzentration, SG ${check}`, penalty);
    const why = mode.hint ? [mode.hint] : [];
    setChecks((open) => open.slice(1));
    if (concentrationHeld(result, check)) return show({ label, text: rollText(result, mode), strong: 'hält', ...(why.length ? { note: why[0]! } : {}) });
    const end = endConcentrationChanges();
    const undo = revertChanges(entries, end);
    commit(end);
    show({ label, text: rollText(result, mode), strong: 'verloren', note: [`${now.title} endet.`, ...why].join(' '), action: { label: 'Rückgängig', run: () => undoNow(undo, checks.slice(1)) } });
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
    <div className="cs-sheet" lang="de">
      <div ref={bodyRef} className={`cs-body${tab === 'basics' ? '' : ' cs-off-basics'}`}>
        <Header s={s} />
        {m.noFieldSet && <p className="cs-notice">{missingHint ?? 'Die Feldliste „Spielerfigur“ fehlt – die Werte erscheinen, sobald es sie gibt.'}</p>}
        <TopRow s={s} />

        <div className="cs-layout">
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
              <VitalsLine s={s} />
              <ConcentrationLine s={s} open={checks} {...(conSave && !readOnly ? { onRoll: rollConcentration } : {})} />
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
        </div>

        {hints.length > 0 && (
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
              <div key={toast.n} className="cs-roll" role="status">
                <span>
                  {toast.label && <span className="cs-roll-label">{toast.label}</span>}
                  {toast.text}
                  {toast.strong && <strong className="cs-roll-strong">{toast.strong}</strong>}
                  {toast.note && <span className="cs-roll-why">{toast.note}</span>}
                </span>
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
            document.body,
          )}
      </div>
      {panel && <PanelView s={s} req={panel} />}
    </div>
  );
}

/** Schmale Zeile über den Reitern (nur Handy): TP (Antippen öffnet Heilen und Schaden), RK, Initiative und Zustände. */
function VitalsLine({ s }: { s: SheetCtx }) {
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
        <button type="button" className="cs-vital" onClick={() => s.d20('Initiative', init, mode)} aria-label={`Initiative ${init ?? ''} – würfeln`}>
          <span>Ini</span>
          <strong>{init}</strong>
          <SignMark mode={mode} />
        </button>
      )}
      <button type="button" className="cs-vital cs-vital-cond" onClick={() => s.open({ kind: 'conditions' })}>
        {conditions > 0 ? <strong>{conditions === 1 ? '1 Zustand' : `${conditions} Zustände`}</strong> : <span>Zustände</span>}
      </button>
    </div>
  );
}

/** Worauf sich die Figur konzentriert (steht nur da, wenn es etwas gibt); nach Schaden mit dem Rettungswurf dafür. */
function ConcentrationLine({ s, open, onRoll }: { s: SheetCtx; open: readonly number[]; onRoll?: () => void }) {
  const now = s.play.concentration;
  if (!now) return null;
  return (
    <div className="cs-conc" role="status">
      <span className="cs-conc-text">
        {!open.length && 'Konzentration: '}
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
          <button type="button" className="cs-btn cs-conc-roll" onClick={onRoll}>
            {concentrationCheckText(open)}
          </button>
        ) : (
          <span>{concentrationCheckText(open)}</span>
        ))}
      {!s.readOnly && (
        <button type="button" className="cs-link cs-conc-end" onClick={() => s.commit(endConcentrationChanges())}>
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
    case 'heal':
      return <HealPanel s={s} req={req} />;
    case 'resource':
      return <ResourcePanel s={s} req={req} />;
  }
}
