/**
 * Bauassistent der Spieler-App nach dem Vorbild D&D Beyond (docs/charakterbau.md Entscheidung 9, Vertrag § 8):
 * oben Bild und Name, darunter die Schrittleiste Einstellungen · 1. Klasse · 2. Hintergrund · 3. Spezies · 4. Attribute ·
 * 5. Zauber · 6. Ausrüstung · Was nun (ohne Zauberwahlen fällt „Zauber“ weg), unten vor/zurück. Jede Eingabe geht sofort
 * als Änderung hinaus (Ausgang wie der Bogen); nichts ist Pflicht, nichts sperrt – offene Wahlen tragen nur ein „!“.
 *
 * Bewegung nach Vertrag F0 (spieler/styles.css): der Inhalt gleitet beim Schrittwechsel ein Stück herein (vorwärts von
 * rechts, zurück von links), Schrittleiste und Fußleiste stehen still; die Markierung unter dem Schritt gleitet mit;
 * nach „… wählen“ geht es an den Anfang des Schritts mit einer kurzen Zeile „Magier gewählt“.
 */
import { Check, ChevronLeft, ChevronRight, Dices, ImagePlus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ABILITY_METHODS, abilityMethodOf, B, buildView, discardOrphanChanges, hpTotalChanges, POINT_BUY_BUDGET, type AbilityMethod } from '../../src/domain/build';
import {
  backgroundAbilitiesPath,
  missingBasics,
  nextStep,
  openByStep,
  openEntries,
  POINT_BUY_OPTIONS,
  prevStep,
  primaryHint,
  profLines,
  rollOptions,
  signed,
  standardArrayChanges,
  standardOptions,
  stepCards,
  stepCount,
  cardGroups,
  switchLossText,
  upcomingCards,
  wizardSteps,
  type OpenEntry,
  type WizardStep,
} from '../../src/domain/buildWizard';
import { switchChanges, switchToChanges, type SwitchKind, type SwitchMemory } from '../../src/domain/switchBack';
import { characterDerived, hasCharacterRules } from '../../src/domain/campaignRules';
import { hpRollChanges, withHpFollow } from '../../src/domain/levelUp';
import { buildLevelRange, hpExtraLines, hpFixedAllChanges, hpRollAllChanges, hpRows } from '../../src/domain/levelJump';
import {
  abilityBonusChanges,
  abilityMethodChanges,
  abilityMethodHints,
  abilityScoreChanges,
  deriveCharacter,
  equipAlreadyOwned,
  equipChanges,
  finishBuildChanges,
  headRule,
  pointBuySpent,
  roll4d6,
  rollsChanges,
  speedText,
  type Derived,
} from '../../src/domain/character';
import { viewOf, type CharEntries } from '../../src/domain/charDoc';
import type { CharacterFieldSet } from '../../src/domain/playerProtocol';
import { inviteImageUrl } from '../../src/domain/playerSession';
import { ABILITY_KEYS, SENSES, type AbilityKey } from '../../src/domain/ruleBlocks';
import { playerRuleLine } from '../../src/domain/rulesClient';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import { ABILITIES, findField, imageChanges, nameChanges, valueChanges, type CharChanges } from '../../src/domain/sheet';
import { spellGroups } from '../../src/domain/spellPick';
import { useBackClose } from '../../src/sheet/backClose';
import { SheetInput } from '../../src/sheet/SheetInput';
import { SpellPicker } from '../../src/sheet/SpellPicker';
import type { LocalChar } from '../charStore';
import type { RulesView } from '../rulesCache';
import type { PlayerInvite } from '../session';
import { Bang, BuildCard, ChoiceField, reducedMotion, rememberCardOpen, RulePicker } from './BuildParts';
import { HpList, JumpEditor } from './LevelJumpParts';
import { PagePreview, PageText } from './RuleText';
import { chooseImage } from './Sheet';

const short = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.short ?? k;
const label = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;

/** So lange steht „Magier gewählt“, dann blendet die Zeile aus. */
const NOTICE_MS = 2000;
/** Würfeln: so lange wechseln die Zahlen, in diesen Schritten (Vertrag F0: etwa 400 ms, 60–80 ms). */
const ROLL_MS = 420;
const ROLL_TICK_MS = 70;

export interface BuildProps {
  invite: PlayerInvite;
  char: LocalChar;
  fieldSet: CharacterFieldSet | null;
  rules: RulesView;
  onChange: (changes: CharChanges) => void;
  /** Zum Bogen (Assistent schließen). */
  onClose: () => void;
  /** Ohne Regelwerk weiter (Bogen von Hand). */
  onSkip: () => void;
  onNotice: (text: string) => void;
}

export function Build(props: BuildProps) {
  useBackClose(props.onClose);
  const { rules } = props;
  if (rules.status !== 'ready' || !rules.lookup) return <NoRules {...props} />;
  if (!hasCharacterRules(rules.lookup)) return <NoRules {...props} empty />;
  return <Wizard {...props} lookup={rules.lookup} />;
}

function NoRules({ rules, onSkip, onClose, empty }: BuildProps & { empty?: boolean }) {
  const loading = !empty && (rules.status === 'loading' || rules.status === 'unknown' || (rules.status === 'ready' && !rules.lookup));
  const text = empty
    ? 'Das freigegebene Regelwerk enthält noch keine Klasse. Der Spielleiter legt sie in Weltwerk mit „/Klasse“ an – auf einer Seite im Bereich Regelwerk – und gibt das Regelwerk neu frei.'
    : rules.status === 'none'
      ? 'Der Spielleiter hat das Regelwerk noch nicht freigegeben. Sobald er es tut, geht der Charakterbau hier weiter.'
      : rules.status === 'error'
        ? rules.error
        : 'Das Regelwerk wird geladen – beim ersten Mal kann das einen Moment dauern, danach liegt es auf dem Gerät.';
  return (
    <section className="center create bw-none anim-in">
      <h1>Charakterbau</h1>
      {loading && (
        <div className="bw-skeleton" aria-hidden>
          <span />
          <span />
          <span />
        </div>
      )}
      <p className="lead">{text}</p>
      {!empty && rules.status === 'error' && (
        <button type="button" className="main-btn" onClick={rules.retry}>
          Noch einmal versuchen
        </button>
      )}
      <button type="button" className={!empty && rules.status === 'error' ? 'text-btn' : 'main-btn'} onClick={onSkip}>
        Ohne Regelwerk weiter
      </button>
      <button type="button" className="text-btn" onClick={onClose}>
        Zum Bogen
      </button>
    </section>
  );
}

function Wizard({ invite, char, fieldSet, rules, lookup, onChange: write, onClose, onNotice }: BuildProps & { lookup: RulesLookup }) {
  const e = char.e;
  const fields = fieldSet?.fields ?? [];
  // Jede Änderung im Bau (Klasse, Spezies, Attribut, Talent …) nimmt die TP gleich mit – nicht erst „Zum Bogen“.
  const onChange = (c: CharChanges) => {
    if (Object.keys(c).length) write(withHpFollow(lookup, fields, e, c));
  };
  const d = useMemo(() => deriveCharacter(lookup, e), [lookup, e]);
  const steps = useMemo(() => wizardSteps(d), [d]);
  const open = useMemo(() => openByStep(d, lookup), [d, lookup]);
  const [wanted, setStep] = useState<WizardStep>('class');
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const [link, setLink] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; n: number; out: boolean } | null>(null);
  // Klasse oder Hintergrund gewechselt und dabei fiel etwas weg: bleibt stehen, bis man es wegtippt – auch nach weiteren
  // Wechseln führt „Rückgängig“ zum Stand vor dem ersten. Wer eine Seite wieder wählt, bekommt ihr Weggefallenes zurück.
  const [undos, setUndos] = useState<Partial<Record<WizardStep, Undo>>>({});
  const left = useRef<Record<SwitchKind, SwitchMemory>>({ class: {}, background: {} });
  const focusCard = useRef<string | null>(null);
  const view = viewOf(e);
  const picture = view.image ? inviteImageUrl(invite, view.image) : null;
  // Fällt „Zauber“ weg (keine Zauberwahlen mehr), gilt der nächste Schritt.
  const step: WizardStep = steps.some((s) => s.key === wanted) ? wanted : (nextStep(wanted) ?? 'done');
  const index = steps.findIndex((s) => s.key === step);

  const stepsRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const bar = stepsRef.current;
    const on = bar?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!bar || !on) return;
    const measure = () => setInd((old) => (old && old.x === on.offsetLeft && old.w === on.offsetWidth ? old : { x: on.offsetLeft, w: on.offsetWidth }));
    measure();
    window.addEventListener('resize', measure);
    // Knöpfe ändern ihre Breite auch ohne Schrittwechsel (das „!“ verschwindet erst am Ende seines Ausblendens).
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    bar.querySelectorAll('button').forEach((b) => ro?.observe(b));
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [step, steps]);

  useEffect(() => {
    // „Was nun“ → Karte: zur Karte scrollen (sie ist schon aufgeklappt); sonst an den Anfang des Schritts.
    const card = focusCard.current;
    focusCard.current = null;
    const el = card ? document.querySelector<HTMLElement>(`[data-card="${CSS.escape(card)}"]`) : null;
    if (el) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 120), behavior: reducedMotion() ? 'auto' : 'smooth' });
    else window.scrollTo({ top: 0 });
    // Der gewählte Schritt bleibt in der Schrittleiste sichtbar (auf dem Handy ist sie breiter als der Schirm).
    const bar = stepsRef.current;
    const on = bar?.querySelector<HTMLElement>('[aria-current="step"]');
    if (on && bar && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [step]);

  // „Magier gewählt“: nach 2 s ausblenden, danach entfernen.
  useEffect(() => {
    if (!notice || notice.out) return;
    const t = window.setTimeout(() => {
      if (reducedMotion()) setNotice(null);
      else setNotice((n) => (n ? { ...n, out: true } : n));
    }, NOTICE_MS);
    return () => window.clearTimeout(t);
  }, [notice]);

  const go = (s: WizardStep | null, card?: string | null) => {
    if (!s) return;
    const to = steps.findIndex((x) => x.key === s);
    setDir(to < index ? 'back' : 'next');
    if (card) {
      rememberCardOpen(card);
      focusCard.current = card;
    }
    setStep(s);
  };
  const picked = (text: string) => {
    window.scrollTo({ top: 0 });
    setNotice((n) => ({ text, n: (n?.n ?? 0) + 1, out: false }));
  };
  // „Bogen“ oben und „Zum Bogen“ unter „Was nun“ tun dasselbe: TP eintragen, Figur als gebaut merken.
  const finish = () => {
    onChange(finishBuildChanges(fields, d, e));
    onClose();
  };

  const setUndo = (kind: SwitchKind, u: Undo | null) => setUndos(({ [kind]: _, ...rest }) => (u ? { ...rest, [kind]: u } : rest));
  /** Klasse oder Hintergrund wechseln; `from` = bisherige Seite. */
  const switchTo = (kind: SwitchKind, from: { page: string; title: string } | null, to: string) => {
    const lost = switchLossText(e, switchChanges(lookup, e, kind, to));
    onChange(switchToChanges(lookup, fields, e, kind, to, left.current[kind][to]));
    if (!from) return;
    left.current[kind] = { ...left.current[kind], [from.page]: e };
    const old = undos[kind];
    if (old) setUndo(kind, old.from.page === to ? null : old);
    else if (lost) setUndo(kind, { from, lost });
  };
  const stepProps: StepProps = { d, e, rules, lookup, onChange, onLink: setLink, onPicked: picked, onSwitch: switchTo, onGo: go };
  const undoKind: SwitchKind | null = step === 'class' || step === 'background' ? step : null;
  const undo = undoKind ? undos[undoKind] : undefined;
  const undoNow = undoKind === 'class' ? d.classes[0] : d.background;
  const body = (() => {
    switch (step) {
      case 'settings':
        return <SettingsStep e={e} onChange={onChange} />;
      case 'class':
        return <ClassStep {...stepProps} keepKey={char.id} />;
      case 'background':
        return <OriginStep variant="background" {...stepProps} />;
      case 'species':
        return <OriginStep variant="species" {...stepProps} />;
      case 'abilities':
        return <AbilitiesStep {...stepProps} fieldSet={fieldSet} />;
      case 'spells':
        return <SpellsStep {...stepProps} />;
      case 'equipment':
        return <EquipmentStep d={d} e={e} lookup={lookup} onChange={onChange} />;
      case 'done':
        return <DoneStep d={d} e={e} lookup={lookup} onChange={onChange} onGo={go} onFinish={finish} />;
    }
  })();

  const prev = prevStep(step, steps);
  const next = nextStep(step, steps);
  return (
    <section className="bw">
      <header className="bw-head">
        <button
          type="button"
          className="bw-portrait"
          aria-label="Bild wählen"
          onClick={() => {
            void chooseImage(invite).then((r) => {
              if (!r) return;
              if ('hash' in r) onChange(imageChanges(r.hash));
              else onNotice(r.error);
            });
          }}
        >
          {picture ? <img src={picture} alt="" /> : <ImagePlus size={20} aria-hidden />}
        </button>
        <div className="bw-head-main">
          <SheetInput
            className="bw-name"
            value={view.name}
            label="Name der Figur"
            placeholder="Name"
            idleMs={800}
            accept={(raw) => raw.trim() !== ''}
            onCommit={(raw) => onChange(nameChanges(raw.trim()))}
          />
          <span className="bw-ident">{[d.identity.species, d.identity.class, d.identity.background].filter(Boolean).join(' · ') || 'Charakterbau'}</span>
        </div>
        <button type="button" className="text-btn bw-to-sheet" onClick={finish}>
          Bogen
        </button>
      </header>

      <nav className="bw-steps" aria-label="Schritte" ref={stepsRef}>
        {steps.map((s) => (
          <button key={s.key} type="button" className={s.key === step ? 'bw-on' : ''} aria-current={s.key === step ? 'step' : undefined} onClick={() => go(s.key)}>
            {s.label}
            {s.key !== 'done' && <Bang show={open[s.key] > 0} />}
          </button>
        ))}
        {ind && <span className="bw-steps-ind" style={{ transform: `translateX(${ind.x}px) scaleX(${ind.w / 100})` }} aria-hidden />}
      </nav>

      <div className="bw-body">
        {notice && (
          <p key={notice.n} className={notice.out ? 'bw-flash anim-out' : 'bw-flash anim-in'} role="status" onAnimationEnd={() => notice.out && setNotice(null)}>
            <Check size={16} aria-hidden /> {notice.text}
          </p>
        )}
        {undo && undoKind && (
          <div className="bw-undo" role="status">
            <span>{`${undoNow?.title ?? 'Neu'} statt ${undo.from.title}: ${undo.lost}`}</span>
            <button
              type="button"
              className="text-btn"
              onClick={() => {
                switchTo(undoKind, undoNow ?? null, undo.from.page);
              }}
            >
              Rückgängig
            </button>
            <button type="button" className="text-btn" onClick={() => setUndo(undoKind, null)}>
              Schließen
            </button>
          </div>
        )}
        <div key={step} className={dir === 'back' ? 'anim-step-back' : 'anim-step'}>
          {body}
        </div>
      </div>

      <footer className="bw-nav">
        <button type="button" className="bw-arrow" disabled={!prev} onClick={() => go(prev)}>
          <ChevronLeft size={18} aria-hidden />
          {steps.find((s) => s.key === prev)?.short ?? ''}
        </button>
        <span className="bw-nav-pos" aria-hidden>
          {stepCount(step, steps)}
        </span>
        <button type="button" className={next === 'done' && open.done === 0 ? 'bw-arrow bw-arrow-main' : 'bw-arrow'} disabled={!next} onClick={() => go(next)}>
          {steps.find((s) => s.key === next)?.short ?? ''}
          <ChevronRight size={18} aria-hidden />
        </button>
      </footer>

      {link && <PagePreview rules={rules} page={link} onLink={setLink} onClose={() => setLink(null)} />}
    </section>
  );
}

/** Ein Wechsel, der sich zurücknehmen lässt: die Seite vor dem ersten Wechsel und was dabei wegfiel. */
interface Undo {
  from: { page: string; title: string };
  lost: string;
}

interface StepProps {
  d: Derived;
  e: CharEntries;
  rules: RulesView;
  lookup: RulesLookup;
  onChange: (ch: CharChanges) => void;
  onLink: (id: string) => void;
  /** Nach „… wählen“: an den Anfang, Zeile „Magier gewählt“. */
  onPicked: (text: string) => void;
  /** Klasse oder Hintergrund wechseln; fällt etwas weg, steht danach der Satz mit „Rückgängig“ da. */
  onSwitch: (kind: SwitchKind, from: { page: string; title: string } | null, to: string) => void;
  onGo: (step: WizardStep, card?: string | null) => void;
}

// ---------------------------------------------------------------- Einstellungen

/** Verfahren der Attribute (vorbelegt Standardreihe, Entscheidung 6). */
function MethodField({ e, onChange }: { e: CharEntries; onChange: (ch: CharChanges) => void }) {
  const method = abilityMethodOf(buildView(e));
  return (
    <label className="bw-field">
      <span>Verfahren der Attribute</span>
      <select value={method} onChange={(ev) => onChange(abilityMethodChanges(e, ev.target.value as AbilityMethod))}>
        {ABILITY_METHODS.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SettingsStep({ e, onChange }: { e: CharEntries; onChange: (ch: CharChanges) => void }) {
  const view = viewOf(e);
  return (
    <div className="bw-step">
      <label className="bw-field">
        <span>Name der Figur</span>
        <SheetInput
          className="bw-num bw-text"
          value={view.name}
          label="Name der Figur"
          placeholder="Name"
          idleMs={800}
          accept={(raw) => raw.trim() !== ''}
          onCommit={(raw) => onChange(nameChanges(raw.trim()))}
        />
      </label>
      <MethodField e={e} onChange={onChange} />
      <p className="quiet">Beides lässt sich jederzeit ändern. Weiter mit „Klasse“.</p>
    </div>
  );
}

// ---------------------------------------------------------------- 1. Klasse

function ClassStep({ d, e, rules, lookup, onChange, onLink, onPicked, onSwitch, onGo, keepKey }: StepProps & { keepKey: string }) {
  const first = d.classes[0] ?? null;
  const [picking, setPicking] = useState(false);
  // Klasse ändern bei einer einzigen Klasse (alle Stufen wechseln mit); mit mehreren über die Stufen-Auswahl.
  const canChange = d.classes.length <= 1;
  const range = useMemo(() => buildLevelRange(e), [e]);
  const hp = useMemo(() => (d.level > 1 ? hpRows(lookup, e, 2, d.level) : []), [lookup, e, d.level]);
  const write = (c: CharChanges) => {
    if (Object.keys(c).length) onChange(c);
  };
  if (!first || (picking && canChange)) {
    return (
      <RulePicker
        rules={rules}
        variant="class"
        current={first?.page ?? null}
        onLink={onLink}
        {...(first ? { onCancel: () => setPicking(false) } : {})}
        onPick={(id) => {
          const title = lookup.page(id)?.title ?? 'Klasse';
          if (id !== first?.page) onSwitch('class', first, id);
          setPicking(false);
          onPicked(`${title} gewählt`);
        }}
      />
    );
  }
  const cards = stepCards(d, 'class', lookup);
  const later = upcomingCards(d, 'class');
  const firstPage = lookup.page(first.page);
  const line = firstPage ? playerRuleLine(firstPage) : '';
  // Ab Stufe 2 nach Stufe gruppiert: „3. Stufe · 1 Wahl offen“, bei Klassenkombination „Stufe 7 · Kämpfer 3“.
  const groups =
    d.level > 1
      ? cardGroups(
          cards,
          buildView(e).levels.map((l) => l.cls),
          (cls) => lookup.page(cls)?.title ?? 'Klasse',
        )
      : [{ key: '', title: '', cards }];
  return (
    <div className="bw-step">
      <div className="bw-chosen">
        <div>
          <h2>{d.classes.map((c) => c.title).join(' · ')}</h2>
          {d.classes.length === 1 && line && <span className="quiet">{line}</span>}
        </div>
        {canChange && (
          <button type="button" className="text-btn" onClick={() => setPicking(true)}>
            Klasse ändern
          </button>
        )}
      </div>

      <div className="bw-stats">
        <div>
          <span>Stufe</span>
          <strong>{d.level}</strong>
        </div>
        <div>
          <span>Höchste TP</span>
          <strong>{d.hp.max || '–'}</strong>
        </div>
        <div>
          <span>Trefferwürfel</span>
          <strong>{d.hp.hitDice || '–'}</strong>
        </div>
      </div>

      {range && <JumpEditor lookup={lookup} e={e} range={range} mode="build" keepKey={keepKey} onWrite={write} onLink={onLink} />}

      {hp.length > 0 && (
        <HpList
          rows={hp}
          onRoll={(levels) => write(hpRollAllChanges(lookup, e, levels, Math.random))}
          onFixed={(levels) => write(hpFixedAllChanges(lookup, e, levels))}
          extra={hpExtraLines(d)}
          onSet={(n, v) => write(hpRollChanges(e, n, v))}
          total={{ total: d.hp.total, level: d.level, current: d.hp.max, onTotal: (max) => write(hpTotalChanges(e, max)) }}
        />
      )}

      {groups.map((g) => {
        const open = g.cards.reduce((n, c) => n + c.open, 0);
        return (
          <div key={g.key} className="bw-cards">
            {g.title && (
              <h3 className="bw-h lj-level-head">
                {g.title}
                {open > 0 && <span className="lj-level-open"> · {open === 1 ? '1 Wahl offen' : `${open} Wahlen offen`}</span>}
              </h3>
            )}
            {g.cards.map((c) => (
              <BuildCard key={c.key} card={c} rules={rules} d={d} onChange={onChange} onLink={onLink} onSpells={() => onGo('spells')} />
            ))}
          </div>
        );
      })}
      {later.length > 0 && (
        <details className="bw-later">
          <summary>Auf höheren Stufen ({later.length})</summary>
          <ul>
            {later.map((f) => (
              <li key={f.key}>
                <button type="button" className="rt-link" onClick={() => onLink(f.page)}>
                  {f.title}
                </button>
                <span className="quiet"> · {f.level}. Stufe</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 2. Hintergrund, 3. Spezies

function OriginStep({ variant, d, rules, lookup, onChange, onLink, onPicked, onSwitch, onGo }: StepProps & { variant: 'background' | 'species' }) {
  const cur = variant === 'background' ? d.background : d.species;
  const [picking, setPicking] = useState(false);
  if (!cur || picking) {
    return (
      <RulePicker
        rules={rules}
        variant={variant}
        current={cur?.page ?? null}
        onLink={onLink}
        {...(cur ? { onCancel: () => setPicking(false) } : {})}
        onPick={(id) => {
          if (id !== cur?.page) {
            if (variant === 'background') onSwitch('background', cur, id);
            else onChange({ [B.species]: id });
          }
          setPicking(false);
          onPicked(`${lookup.page(id)?.title ?? (variant === 'background' ? 'Hintergrund' : 'Spezies')} gewählt`);
        }}
      />
    );
  }
  const page = lookup.page(cur.page);
  const head = headRule(page);
  const line = page ? playerRuleLine(page) : '';
  // Die Attributswerte des Hintergrunds verteilt man in Schritt „Attribute“ (dort steht das Feld).
  const abilitiesPath = variant === 'background' ? backgroundAbilitiesPath(cur.page) : null;
  const abilitiesChoice = abilitiesPath ? d.choices.find((c) => c.path === abilitiesPath) : undefined;
  const cards = stepCards(d, variant, lookup).filter((c) => !(abilitiesPath && c.choices.length === 1 && c.choices[0]!.path === abilitiesPath));
  return (
    <div className="bw-step">
      <div className="bw-chosen">
        <div>
          <h2>{cur.title}</h2>
          {line && <span className="quiet">{line}</span>}
        </div>
        <button type="button" className="text-btn" onClick={() => setPicking(true)}>
          {variant === 'background' ? 'Hintergrund ändern' : 'Spezies ändern'}
        </button>
      </div>
      <div className="bw-split">
        <div className="bw-split-main">
          {variant === 'background' &&
            head &&
            profLines(lookup, head.rule).map((l) => (
              <p key={l} className="bw-line">
                {l}
              </p>
            ))}
          {abilitiesChoice && (
            <button type="button" className="bw-pointer" onClick={() => onGo('abilities')}>
              <span>
                <strong>Attributswerte</strong>
                <span className="quiet"> verteilst du in Schritt „Attribute“{abilitiesChoice.missing > 0 ? ' – noch offen' : ''}</span>
              </span>
              <Bang show={abilitiesChoice.missing > 0} />
              <ChevronRight size={18} aria-hidden />
            </button>
          )}
          {cards.map((c) => (
            <BuildCard key={c.key} card={c} rules={rules} d={d} onChange={onChange} onLink={onLink} onSpells={() => onGo('spells')} />
          ))}
        </div>
        <div className="bw-split-side">
          <PageText rules={rules} page={cur.page} onLink={onLink} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 4. Attribute

function AbilitiesStep({ d, e, lookup, onChange, onLink, fieldSet }: StepProps & { fieldSet: CharacterFieldSet | null }) {
  const v = buildView(e);
  const method: AbilityMethod = abilityMethodOf(v);
  const hints = abilityMethodHints(e);
  const spent = pointBuySpent(v.base);
  const [dice, setDice] = useState<number[][]>([]);
  const [rolling, setRolling] = useState<number[] | null>(null);
  const [rolled, setRolled] = useState(0);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    },
    [],
  );
  const fields = fieldSet?.fields ?? [];
  const sheetD = useMemo(() => (fieldSet ? characterDerived(lookup, fieldSet.fields, e) : null), [lookup, fieldSet, e]);
  const own = viewOf(e).values;
  const bgChoice = d.background ? d.choices.find((c) => c.path === backgroundAbilitiesPath(d.background!.page)) : undefined;
  const primary = primaryHint(d, lookup);

  const roll = () => {
    if (rolling) return;
    if (v.rolls.length && !window.confirm('Neu würfeln? Die bisherigen Würfe werden ersetzt (zugeordnete Werte bleiben stehen).')) return;
    const r = Array.from({ length: 6 }, () => roll4d6(Math.random));
    const done = () => {
      timer.current = null;
      setRolling(null);
      setDice(r.map((x) => x.dice));
      setRolled((n) => n + 1);
      onChange(rollsChanges(r.map((x) => x.total)));
    };
    if (reducedMotion()) return done();
    let t = 0;
    setRolling(Array.from({ length: 6 }, () => 3 + Math.floor(Math.random() * 16)));
    timer.current = window.setInterval(() => {
      t += ROLL_TICK_MS;
      if (t >= ROLL_MS) {
        if (timer.current !== null) window.clearInterval(timer.current);
        done();
      } else setRolling(Array.from({ length: 6 }, () => 3 + Math.floor(Math.random() * 16)));
    }, ROLL_TICK_MS);
  };

  const scoreInput = (k: AbilityKey) => {
    const val = v.base[k];
    const set = (raw: string) => {
      const n = raw === '' ? null : Number(raw);
      onChange(method === 'standard' ? standardArrayChanges(e, k, n) : abilityScoreChanges(e, k, n));
    };
    if (method === 'standard' || method === 'pointbuy' || method === 'roll') {
      const opts = method === 'standard' ? standardOptions(v.base, k, short) : method === 'pointbuy' ? POINT_BUY_OPTIONS : rollOptions(v.rolls, v.base, k);
      return (
        <select value={val ?? ''} onChange={(ev) => set(ev.target.value)} aria-label={label(k)}>
          <option value="">–</option>
          {val !== undefined && !opts.some((o) => o.value === val) && <option value={val}>{val}</option>}
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }
    return (
      <SheetInput
        className="bw-num"
        value={val === undefined ? '' : String(val)}
        label={label(k)}
        inputMode="numeric"
        accept={(raw) => raw.trim() === '' || /^\d{1,2}$/.test(raw.trim())}
        onCommit={(raw) => set(raw.trim())}
      />
    );
  };

  return (
    <div className="bw-step">
      <MethodField e={e} onChange={onChange} />
      {primary && <p className="bw-primary">{primary}</p>}

      {method === 'pointbuy' && (
        <p className="bw-points">
          Verbleibende Punkte <strong>{spent === null ? '–' : POINT_BUY_BUDGET - spent}</strong> / {POINT_BUY_BUDGET}
        </p>
      )}

      {method === 'roll' && (
        <div className="bw-rolls">
          <div className="bw-rolls-row">
            {Array.from({ length: 6 }, (_, i) =>
              rolling ? (
                <span key={`r${i}`} className="bw-num bw-die" aria-hidden>
                  {rolling[i]}
                </span>
              ) : (
                <span key={`v${i}-${rolled}`} className={rolled ? 'bw-die-wrap anim-pop' : 'bw-die-wrap'}>
                  <SheetInput
                    className="bw-num"
                    value={v.rolls[i] === undefined ? '' : String(v.rolls[i])}
                    label={`Wurf ${i + 1}`}
                    inputMode="numeric"
                    accept={(raw) => raw.trim() === '' || /^\d{1,2}$/.test(raw.trim())}
                    onCommit={(raw) => {
                      const next = Array.from({ length: 6 }, (_, j) => (j === i ? (raw.trim() === '' ? null : Number(raw)) : (v.rolls[j] ?? null)));
                      onChange(rollsChanges(next.filter((x): x is number => x !== null)));
                    }}
                  />
                </span>
              ),
            )}
          </div>
          {dice.length > 0 && !rolling && (
            <div className="bw-rolls-row bw-dice" aria-label="Einzelne Würfel">
              {dice.map((ds, i) => (
                <span key={i}>{ds.join(' ')}</span>
              ))}
            </div>
          )}
          <button type="button" className="text-btn bw-roll-btn" disabled={!!rolling} onClick={roll}>
            <Dices size={16} aria-hidden /> {v.rolls.length ? 'Neu würfeln (4W6)' : 'Würfeln (4W6, niedrigster fällt weg)'}
          </button>
          <p className="quiet">Echte Würfe gehen auch: oben eintragen, dann unten zuordnen.</p>
        </div>
      )}

      <div className="bw-scores">
        {ABILITY_KEYS.map((k) => {
          const a = d.abilities[k];
          return (
            <label key={k} className="bw-score">
              <span className="bw-score-label">{label(k)}</span>
              {scoreInput(k)}
              <span className="bw-score-total">
                Gesamt <strong>{a.total ?? '–'}</strong>
                {a.mod !== null && <span className="bw-score-mod">{signed(a.mod)}</span>}
              </span>
            </label>
          );
        })}
      </div>

      {hints.map((h) => (
        <p key={h} className="bw-note">
          {h}
        </p>
      ))}

      {bgChoice && (
        <section className="bw-card bw-card-plain">
          <h3>
            Attributswerte ({d.background!.title}) <Bang show={bgChoice.missing > 0} />
          </h3>
          <ChoiceField c={bgChoice} d={d} rules={lookup} onChange={onChange} onLink={onLink} />
        </section>
      )}

      <h3 className="bw-h">Rechentafel</h3>
      <div className="bw-calcs">
        {ABILITY_KEYS.map((k) => {
          const a = d.abilities[k];
          const field = findField(fields, k, [short(k), label(k)]);
          const ownValue = field ? own[field.id] : undefined;
          const ownText = typeof ownValue === 'number' || typeof ownValue === 'string' ? String(ownValue) : '';
          return (
            <details key={k} className="bw-calc">
              <summary>
                <span>{label(k)}</span>
                <strong>{ownText || (a.total ?? '–')}</strong>
                <span className="quiet bw-calc-mod">{a.mod === null ? '' : signed(a.mod)}</span>
              </summary>
              <dl>
                <div>
                  <dt>Grundwert</dt>
                  <dd>{a.base ?? '–'}</dd>
                </div>
                {a.bonuses.map((b, i) => (
                  <div key={i}>
                    <dt>{b.title}</dt>
                    <dd>{signed(b.amount)}</dd>
                  </div>
                ))}
                {a.other !== 0 && (
                  <div>
                    <dt>Zusatzbonus</dt>
                    <dd>{signed(a.other)}</dd>
                  </div>
                )}
                <div className="bw-calc-sum">
                  <dt>Gesamt (Regel)</dt>
                  <dd>
                    {a.total ?? '–'} {a.total !== null && a.total > a.max ? `(über ${a.max})` : ''}
                  </dd>
                </div>
                {ownText && (
                  <div>
                    <dt>Eigener Wert</dt>
                    <dd>{ownText}</dd>
                  </div>
                )}
              </dl>
              <details className="bw-calc-more">
                <summary>Mehr</summary>
                <dl>
                  <div>
                    <dt>Zusatzbonus</dt>
                    <dd>
                      <SheetInput
                        className="bw-num"
                        value={a.other ? String(a.other) : ''}
                        label={`Zusatzbonus ${label(k)}`}
                        placeholder="0"
                        inputMode="numeric"
                        accept={(raw) => raw.trim() === '' || /^[-+−]?\d{1,2}$/.test(raw.trim())}
                        onCommit={(raw) => onChange(abilityBonusChanges(k, Number(raw.trim().replace('−', '-') || 0)))}
                      />
                    </dd>
                  </div>
                  {field && fieldSet && (
                    <div>
                      <dt>Eigener Wert (statt Regel)</dt>
                      <dd>
                        <SheetInput
                          className="bw-num"
                          value={ownText}
                          label={`${label(k)}: eigener Wert`}
                          placeholder="–"
                          inputMode="numeric"
                          onCommit={(raw) => onChange(valueChanges(fieldSet, e, field, raw.trim(), sheetD))}
                        />
                      </dd>
                    </div>
                  )}
                </dl>
              </details>
            </details>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 5. Zauber

function SpellsStep({ d, rules, lookup, onChange, onLink }: StepProps) {
  const groups = useMemo(() => spellGroups(d, lookup), [d, lookup]);
  return (
    <div className="bw-step">
      <p className="quiet">Je Zauberklasse Zaubertricks und Zauber antippen. Mehr als vorgesehen geht auch – das steht dann als Hinweis da.</p>
      <SpellPicker groups={groups} onChange={onChange} onLink={onLink} text={(page) => <PageText rules={rules} page={page} onLink={onLink} />} />
    </div>
  );
}

// ---------------------------------------------------------------- 6. Ausrüstung

function EquipmentStep({ d, e, lookup, onChange }: { d: Derived; e: CharEntries; lookup: RulesLookup; onChange: (ch: CharChanges) => void }) {
  const view = viewOf(e);
  const gp = view.state['gp'];
  return (
    <div className="bw-step">
      {d.equipment.length === 0 && <p className="quiet">Klasse und Hintergrund geben hier keine Startausrüstung vor.</p>}
      {d.equipment.map((eq) => {
        const owned = eq.pick === null ? equipAlreadyOwned(lookup, e, eq.source) : [];
        return (
        <section key={eq.source} className="bw-card bw-card-plain">
          <h3>
            Startausrüstung: {lookup.page(eq.source)?.title ?? eq.source} <Bang show={eq.pick === null} label="Noch nicht entschieden" />
          </h3>
          {owned.length > 0 && <p className="quiet">Schon im Inventar: {owned.join(', ')} – vielleicht schon von Hand eingetragen? Dann lieber nur das Gold wählen oder später entscheiden.</p>}
          <div className="bw-radios" role="radiogroup">
            {eq.options.map((o) => (
              <label key={o.id} className={eq.pick === o.id ? 'bw-radio bw-on' : 'bw-radio'}>
                <input type="radio" name={`eq-${eq.source}`} checked={eq.pick === o.id} onChange={() => onChange(equipChanges(lookup, e, eq.source, o.id))} />
                <span>{o.label}</span>
              </label>
            ))}
            <label className={eq.pick === null ? 'bw-radio bw-on' : 'bw-radio'}>
              <input type="radio" name={`eq-${eq.source}`} checked={eq.pick === null} onChange={() => onChange(equipChanges(lookup, e, eq.source, null))} />
              <span>Später entscheiden</span>
            </label>
          </div>
        </section>
        );
      })}
      <h3 className="bw-h">Aktuelles Inventar ({view.inventory.length})</h3>
      {view.inventory.length === 0 ? (
        <p className="quiet">Noch nichts im Inventar.</p>
      ) : (
        <ul className="bw-inv">
          {view.inventory.map((it) => (
            <li key={it.id} className="anim-in">
              <span>{it.name || 'Ohne Namen'}</span>
              <span className="quiet">
                {it.qty > 1 ? `× ${it.qty}` : ''}
                {it.equipped ? ' · angelegt' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {typeof gp === 'number' && gp > 0 && <p className="bw-line">Gold: {gp} GM</p>}
      <p className="quiet">Gegenstände und Münzen lassen sich danach im Bogen unter „Inventar“ ändern.</p>
    </div>
  );
}

// ---------------------------------------------------------------- Was nun

function DoneStep({
  d,
  e,
  lookup,
  onChange,
  onGo,
  onFinish,
}: {
  d: Derived;
  e: CharEntries;
  lookup: RulesLookup;
  onChange: (ch: CharChanges) => void;
  onGo: (s: WizardStep, card?: string | null) => void;
  onFinish: () => void;
}) {
  const entries = openEntries(d, lookup);
  const todo = entries.filter((x) => x.step !== null);
  const fixed = entries.filter((x) => x.step === null);
  const basics = missingBasics(d);
  const sense = d.senses.map((s) => `${SENSES.find((x) => x.key === s.sense)?.label ?? s.sense} ${String(s.meters).replace('.', ',')} m`);
  const orphanChanges = discardOrphanChanges(e, d);
  const orphanCount = Object.keys(orphanChanges).length;
  const title = [d.identity.species, d.classes.map((c) => `${c.title} ${c.level}`).join(' · ')].filter(Boolean).join(' ');
  return (
    <div className="bw-step">
      <h2>{title || 'Noch ohne Klasse'}</h2>
      <div className="bw-stats">
        <div>
          <span>TP</span>
          <strong>{d.hp.max || '–'}</strong>
        </div>
        <div>
          <span>RK</span>
          <strong>{typeof d.values.ac === 'number' ? d.values.ac : '–'}</strong>
        </div>
        <div>
          <span>Bewegung</span>
          <strong>{speedText(d.speed) || '–'}</strong>
        </div>
      </div>
      {sense.length > 0 && <p className="bw-line">Sinne: {sense.join(', ')}</p>}
      {todo.length > 0 ? (
        <>
          <h3 className="bw-h">Noch offen ({todo.length})</h3>
          <ul className="bw-open-list">
            {todo.map((x) => (
              <OpenRow key={x.key} x={x} onGo={onGo} />
            ))}
          </ul>
          <p className="quiet">Nichts ist Pflicht – Offenes lässt sich jederzeit nachholen („Charakter bearbeiten“ im Bogen).</p>
        </>
      ) : (
        <p className="bw-line bw-all-done anim-in">
          <Check size={16} aria-hidden /> {basics.length === 0 ? 'Alle Wahlen sind getroffen.' : 'Keine offenen Wahlen.'}
        </p>
      )}
      {fixed.length > 0 && (
        <ul className="bw-fixed">
          {fixed.map((x) => (
            <li key={x.key} className="bw-note">
              {x.text}
            </li>
          ))}
        </ul>
      )}
      {d.hints.length > 0 && (
        <details className="bw-later">
          <summary>Hinweise ({d.hints.length})</summary>
          <ul>
            {d.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </details>
      )}
      {d.orphaned.length > 0 && (
        <div className="bw-orphans">
          <p className="quiet">
            {d.orphaned.length === 1 ? 'Eine frühere Wahl ist gespeichert, gilt gerade aber nicht' : `${d.orphaned.length} frühere Wahlen sind gespeichert, gelten gerade aber nicht`} (z. B. nach einem
            Klassenwechsel). Wählst du wieder wie vorher, gelten sie wieder.
          </p>
          {orphanCount > 0 && (
            <button
              type="button"
              className="text-btn bw-orphans-btn"
              onClick={() => {
                if (!window.confirm(`${orphanCount === 1 ? 'Die alte Wahl' : `Die ${orphanCount} alten Wahlen`} verwerfen? Sie bleiben im Verlauf der Figur und lassen sich dort zurückholen.`)) return;
                onChange(orphanChanges);
              }}
            >
              Alte Wahlen verwerfen
            </button>
          )}
        </div>
      )}
      <div className="bw-actions">
        <button type="button" className="main-btn" onClick={onFinish}>
          Zum Bogen
        </button>
      </div>
      <p className="quiet">Deine Figur sieht der Spielleiter in Weltwerk unter „Gruppe“.</p>
    </div>
  );
}

function OpenRow({ x, onGo }: { x: OpenEntry; onGo: (s: WizardStep, card?: string | null) => void }) {
  return (
    <li>
      <button type="button" className={x.kind === 'duplicate' ? 'bw-row bw-row-dup' : 'bw-row'} onClick={() => x.step && onGo(x.step, x.card)}>
        <span className="bw-row-main">
          <span className="bw-row-title">{x.title}</span>
          <span className="bw-row-sub">{x.sub}</span>
        </span>
        <ChevronRight size={18} aria-hidden />
      </button>
    </li>
  );
}
