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
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { P, type CharEntries } from '../domain/charDoc';
import type { SheetDerived } from '../domain/character';
import type { CharacterFieldSet } from '../domain/playerProtocol';
import { withRuleHpFollow } from '../domain/levelUp';
import type { RulesLookup } from '../domain/rulesPackage';
import { sheetModel, valueChanges, type CharChanges } from '../domain/sheet';
import { parseDice, rollAdvantage, rollDice, sheetPlay, type RollResult } from '../domain/sheetPlay';
import { ownEntries, withOwnTrackers } from '../domain/sheetActions';
import type { StatField } from '../domain/stats';
import { CombatBox } from './parts/CombatBox';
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
const PANE_LABELS: Record<Tab, string> = Object.fromEntries(TABS.map((t) => [t.key, t.label])) as Record<Tab, string>;

const randomId = (): string => {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
};

/** So lange bleibt ein Würfelergebnis stehen. */
const ROLL_MS = 6000;

export function CharacterSheet({ fieldSet, entries, onChange, imageUrl, onPickImage, readOnly = false, newId = randomId, missingHint, derived = null, onBuild, onLevelUp, levelUpTo = null, rules = null, ruleText, rand = Math.random }: CharacterSheetProps) {
  const m = useMemo(() => sheetModel(fieldSet, entries, derived), [fieldSet, entries, derived]);
  const play = useMemo(() => withOwnTrackers(sheetPlay({ model: m, entries, derived, rules }), ownEntries(entries)), [m, entries, derived, rules]);
  const [tab, setTab] = useState<Tab>('basics');
  const [panel, setPanel] = useState<PanelRequest | null>(null);
  const [roll, setRoll] = useState<{ label: string; result: RollResult; n: number } | null>(null);

  useEffect(() => {
    if (!roll) return;
    const t = setTimeout(() => setRoll(null), ROLL_MS);
    return () => clearTimeout(t);
  }, [roll]);

  const commit = useCallback(
    (c: CharChanges) => {
      if (!Object.keys(c).length) return;
      // Ändert die Änderung den Regelwert der TP (Gegenstand, Talent …), folgt eine darauf stehende Höchstzahl.
      onChange(rules && fieldSet ? withRuleHpFollow(rules, fieldSet.fields, entries, c) : c);
    },
    [onChange, rules, fieldSet, entries],
  );
  const close = useCallback(() => setPanel(null), []);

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
    open: setPanel,
    close,
    roll: (label, expr, adv) => {
      const e = parseDice(expr);
      if (!e) return null;
      const result = adv ? rollAdvantage(e, rand) : rollDice(e, rand);
      setRoll((r) => ({ label, result, n: (r?.n ?? 0) + 1 }));
      return result;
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
  }
  if (missingHint !== undefined) s.missingHint = missingHint;
  if (ruleText) s.ruleText = ruleText;

  // Breit gibt es keine Reiter Grundwerte/Fertigkeiten: dann gilt Aktionen.
  const wideTab: Tab = tab === 'basics' || tab === 'skills' ? 'actions' : tab;
  const paneClass = (key: Tab, extra: string) => `cs-pane ${extra}${tab === key ? ' cs-active' : ''}${wideTab === key ? ' cs-wide-active' : ''}`;
  const d = m.derived;
  // Hinweise unten: alles außer dem, was schon in seinem Reiter steht (Inventar, Zauber).
  const inTabs = new Set([...play.inventory.hints, ...play.spells.hints]);
  const hints = [...new Set([...m.hints, ...(d?.hints ?? []), ...play.hints])].filter((h) => !inTabs.has(h));

  return (
    <div className="cs-sheet" lang="de">
      <div className="cs-body">
        <Header s={s} />
        {m.noFieldSet && <p className="cs-notice">{missingHint ?? 'Die Feldliste „Spielerfigur“ fehlt – die Werte erscheinen, sobald es sie gibt.'}</p>}
        <TopRow s={s} />

        <div className="cs-layout">
          <div className="cs-col-a">
            <section className={paneClass('basics', 'cs-area-left')} aria-label="Rettungswürfe, Sinne und Übungen">
              <LeftColumn s={s} />
            </section>
            <section className={paneClass('skills', 'cs-area-skills')} aria-label="Fertigkeiten">
              <Skills s={s} />
            </section>
          </div>
          <div className="cs-col-b">
            <CombatBox s={s} />
            <nav className="cs-tabs" role="tablist" aria-label="Bereiche des Bogens">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  className={`cs-tab cs-tab-${t.key}${t.narrow ? ' cs-tab-narrow' : ''}${tab === t.key ? ' cs-on' : ''}${wideTab === t.key ? ' cs-wide-on' : ''}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </nav>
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
        {roll &&
          createPortal(
            <div className="cs-sheet cs-panel-root cs-roll-root">
              <div key={roll.n} className="cs-roll" role="status">
                <span className="cs-roll-label">{roll.label}</span>
                {roll.result.text}
              </div>
            </div>,
            document.body,
          )}
      </div>
      {panel && <PanelView s={s} req={panel} />}
    </div>
  );
}

/** Das offene Seitenfenster – jede Art hat ihr eigenes Fenster in ihrem Teil. */
function PanelView({ s, req }: { s: SheetCtx; req: PanelRequest }) {
  switch (req.kind) {
    case 'hp':
      return <HpPanel s={s} req={req} />;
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
