/**
 * Aufstiegsassistent der Spieler-App (Vorbild D&D Beyond) über **mehrere Stufen auf einmal** (Wunsch 16. 12. 2026):
 * Schritte Klasse (Zielstufe frei bis 20, Verteilung auf Klassen, „Klasse hinzufügen“) · Trefferpunkte (alle
 * Stufen in einer Liste, „Alle würfeln“, echter Wurf) · Merkmale (je Stufe eine aufklappbare Gruppe mit den Karten,
 * Unterklasse, Attributswerterhöhung/Talent) · Zauber (src/sheet/SpellPicker je Klasse) · Zusammenfassung. „Abbrechen“
 * nimmt nach einer Rückfrage den ganzen Sprung zurück. Rechnet nicht (domain/levelJump, domain/levelUp). Die neuen Stufen
 * des ersten Schritts sind ein Entwurf und werden erst beim Weitergehen geschrieben; danach gilt jede Eingabe sofort. Eine
 * Stufe allein ist einfach ein Sprung um eins.
 *
 * Bewegung nach F0 (docs/charakterbau.md, „Feinschliff“): Schrittwechsel `.anim-step`/`.anim-step-back` (nur der Inhalt),
 * Zähler `.anim-pop`, „!“ verschwindet mit `.anim-out`, Gruppen klappen mit `.anim-fold`, Würfel rollen etwa 400 ms.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“; „Mehrere Stufen auf einmal“, 2b).
 */
import '../levelup.css';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildView, hpTotalChanges } from '../../src/domain/build';
import { choiceChanges, deriveCharacter, type ChoiceState, type Derived } from '../../src/domain/character';
import type { CharEntries } from '../../src/domain/charDoc';
import { finishLevelUpChanges, hpRollChanges, LEVEL_UP_STEPS, withHpFollow, type LevelUpStep } from '../../src/domain/levelUp';
import { hpExtraLines, hpFixedAllChanges, hpRollAllChanges, hpRows, levelJumpPlan, openingJumpChanges, undoJumpChanges, type JumpLevel, type LevelJumpPlan, type LevelRange } from '../../src/domain/levelJump';
import { mergeDraft, withChanges } from '../../src/domain/entryDraft';
import type { CharacterFieldSet } from '../../src/domain/playerProtocol';
import { playerRuleLine } from '../../src/domain/rulesClient';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import type { CharChanges } from '../../src/domain/sheet';
import { spellGroups } from '../../src/domain/spellPick';
import { useBackClose } from '../../src/sheet/backClose';
import { PulseCount, SpellPicker } from '../../src/sheet/SpellPicker';
import type { LocalChar } from '../charStore';
import type { RulesView } from '../rulesCache';
import { BuildCard } from './BuildParts';
import { HpList, JumpEditor } from './LevelJumpParts';
import { PagePreview, PageText } from './RuleText';

export interface LevelUpProps {
  char: LocalChar;
  rules: RulesView;
  /** Rahmen beim Öffnen (levelJump.levelUpRange): base = Stufen, die schon standen; bis `max` wählbar. */
  range: LevelRange;
  onChange: (changes: CharChanges) => void;
  /** Fertig bzw. abgebrochen (nach undoJumpChanges) – zurück zum Bogen. */
  onClose: () => void;
  /** Die ersten neuen Stufen werden jetzt geschrieben (der Gastgeber merkt sich die Ausgangsstufe). */
  onStart: () => void;
  /** Zurück-Taste: zum Bogen, der Aufstieg bleibt zum Fortsetzen. */
  onLeave: () => void;
  /** Feldliste „Spielerfigur“ – für „Fertig“ (volle TP folgen dem neuen Höchstwert). */
  fieldSet?: CharacterFieldSet | null;
}

const reducedMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

export function LevelUp(props: LevelUpProps) {
  useBackClose(props.onLeave);
  const lookup = props.rules.lookup;
  if (!lookup) {
    return (
      <section className="center create lu-none">
        <h1>Aufstieg auf Stufe {props.range.base + 1}</h1>
        <p className="lead">Das Regelwerk wird geladen … Ohne Regelwerk geht der Aufstieg nicht – der Bogen bleibt von Hand beschreibbar.</p>
        <button type="button" className="text-btn" onClick={props.onClose}>
          Zum Bogen
        </button>
      </section>
    );
  }
  return <Wizard {...props} lookup={lookup} />;
}

const levelsText = (from: number, to: number): string => (from === to ? `Stufe ${to}` : `Stufen ${from}–${to}`);

function Wizard({ char, rules, range, onChange, onClose, onStart, fieldSet, lookup }: LevelUpProps & { lookup: RulesLookup }) {
  // Vorgabe beim Öffnen: eine neue Stufe in der Klasse von `lvl/<base>` (nicht, wenn eine vorhandene Stufe nur ihren
  // TP-Wurf nachträgt); die Zielstufe stellt der Spieler im Schritt Klasse frei bis 20 ein (wie D&D Beyond).
  const [draft, setDraft] = useState<CharChanges>(() => openingJumpChanges(char.e, range));
  const e = useMemo(() => withChanges(char.e, draft), [char.e, draft]);
  const fields = fieldSet?.fields ?? [];
  const { base, max } = range;
  const now = buildView(e).levels.length;
  const started = buildView(char.e).levels.length > base;
  const from = Math.min(range.from, base + 1);
  const hasPlan = now >= from;
  const canClass = max > base;
  const d = useMemo(() => deriveCharacter(lookup, e), [lookup, e]);
  const jump = useMemo<LevelJumpPlan | null>(() => (hasPlan ? levelJumpPlan(lookup, e, from, now) : null), [hasPlan, lookup, e, from, now]);
  const write = (c: CharChanges) => {
    if (Object.keys(c).length) onChange(withHpFollow(lookup, fields, char.e, c));
  };
  // Schritt Klasse: noch nichts geschrieben → Entwurf; ein schon angefangener Aufstieg ändert sich sofort.
  const writeLevels = (c: CharChanges) => (started ? write(c) : setDraft((old) => mergeDraft(char.e, old, c)));

  const [step, setStep] = useState<LevelUpStep>(canClass && range.from > base ? 'class' : 'hp');
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const [link, setLink] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const steps = (jump?.steps ?? LEVEL_UP_STEPS.filter((s) => s.key !== 'spells').map((s) => ({ ...s, open: 0 }))).filter((s) => s.key !== 'class' || canClass);
  const index = Math.max(0, steps.findIndex((s) => s.key === step));
  const current = steps[index]?.key ?? 'class';
  useEffect(() => {
    if (current !== step) setStep(current);
  }, [current, step]);

  // Nach jedem Schrittwechsel an den Anfang (Schrittleiste: der gewählte Schritt bleibt sichtbar).
  const stepsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const bar = stepsRef.current;
    const on = bar?.querySelector<HTMLElement>('[aria-current="step"]');
    if (on && bar) bar.scrollTo({ left: bar.scrollLeft + on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [current]);

  const go = (key: LevelUpStep) => {
    const i = steps.findIndex((s) => s.key === key);
    if (i < 0 || key === current) return;
    if (Object.keys(draft).length) {
      onStart();
      write(draft);
      setDraft({});
    }
    setDir(i > index ? 'next' : 'back');
    setStep(key);
  };
  const prev = steps[index - 1] ?? null;
  const next = steps[index + 1] ?? null;

  // Stand beim Öffnen schon alles (vom Spielleiter angelegt oder früher angefangen), schließt „Abbrechen“ nur.
  const cancel = () => {
    if (started) onChange(undoJumpChanges(lookup, fields, e, base));
    onClose();
  };
  const finish = () => {
    const done = finishLevelUpChanges(fields, d, e);
    if (Object.keys(done).length) onChange(done);
    onClose();
  };

  const body = (() => {
    switch (current) {
      case 'class':
        return <ClassStep lookup={lookup} e={e} range={range} keepKey={char.id} onWrite={writeLevels} onLink={setLink} />;
      case 'hp':
        return <HpStep lookup={lookup} e={e} from={from} to={now} jump={jump} onWrite={write} />;
      case 'features':
        return jump ? <FeatureStep jump={jump} d={d} rules={rules} onChange={write} onLink={setLink} /> : null;
      case 'spells':
        return jump ? <SpellStep jump={jump} d={d} rules={rules} lookup={lookup} onChange={write} onLink={setLink} /> : null;
      case 'summary':
        return jump ? <SummaryStep jump={jump} steps={steps} classes={d.classes.map((c) => `${c.title} ${c.level}`).join(' · ')} onGo={go} /> : null;
    }
  })();

  const ident = d.classes.map((c) => `${c.title} ${c.level}`).join(' · ');
  return (
    <section className="bw lu">
      <header className="bw-head lu-head">
        <div className="bw-head-main">
          <span className="lu-title">Aufstieg auf Stufe {Math.max(now, base)}</span>
          <span className="bw-ident">{ident || 'Klasse wählen'}</span>
        </div>
        {asking ? (
          <span className="lu-ask anim-in">
            <span>{levelsText(base + 1, now)} zurücknehmen?</span>
            <button type="button" className="text-btn" onClick={() => setAsking(false)}>
              Nein
            </button>
            <button type="button" className="text-btn lu-ask-yes" onClick={cancel}>
              Ja
            </button>
          </span>
        ) : (
          <button type="button" className="text-btn bw-to-sheet" onClick={() => (started ? setAsking(true) : onClose())}>
            Abbrechen
          </button>
        )}
      </header>

      <nav className="bw-steps lu-steps" aria-label="Schritte" ref={stepsRef}>
        {steps.map((s, i) => (
          <button key={s.key} type="button" className={s.key === current ? 'bw-on' : ''} aria-current={s.key === current ? 'step' : undefined} disabled={!hasPlan && s.key !== 'class'} onClick={() => go(s.key)}>
            <span className="lu-step-n">{i + 1}</span>
            {s.label}
            {s.key !== 'summary' && <Bang open={s.open} />}
          </button>
        ))}
      </nav>

      <div className="bw-body lu-body">
        <div key={current} className={dir === 'next' ? 'anim-step' : 'anim-step-back'}>
          {body}
        </div>
      </div>

      <footer className="bw-nav lu-nav">
        <button type="button" className="bw-arrow" disabled={!prev} onClick={() => prev && go(prev.key)}>
          <ChevronLeft size={18} aria-hidden />
          {prev?.label ?? ''}
        </button>
        {next ? (
          <button type="button" className="bw-arrow lu-next" disabled={!hasPlan} onClick={() => go(next.key)}>
            {next.label}
            <ChevronRight size={18} aria-hidden />
          </button>
        ) : (
          <button type="button" className="main-btn lu-done" onClick={finish}>
            Fertig – zum Bogen
          </button>
        )}
      </footer>

      {link && <PagePreview rules={rules} page={link} onLink={setLink} onClose={() => setLink(null)} />}
    </section>
  );
}

// ---------------------------------------------------------------- Kleinigkeiten

/** „!“ an einem Schritt; wird es erfüllt, blendet es kurz aus (`.anim-out`), statt einfach zu verschwinden. */
function Bang({ open }: { open: number }) {
  const [leaving, setLeaving] = useState(false);
  const was = useRef(open);
  useEffect(() => {
    if (was.current > 0 && open === 0) {
      setLeaving(true);
      const t = window.setTimeout(() => setLeaving(false), 200);
      was.current = open;
      return () => window.clearTimeout(t);
    }
    was.current = open;
    return undefined;
  }, [open]);
  if (open > 0)
    return (
      <span className="bw-bang" aria-label={open === 1 ? '1 offen' : `${open} offen`}>
        !
      </span>
    );
  if (leaving)
    return (
      <span className="bw-bang anim-out" aria-hidden>
        !
      </span>
    );
  return null;
}

/** Zähler „1/2 gewählt“ wie in der Zauberwahl (PulseCount: `.anim-pop`, kurz gold, wenn er voll wird). */
function Counter({ done, total, label }: { done: number; total: number; label: string }) {
  return <PulseCount text={`${label} ${done}/${total}`} full={total > 0 && done >= total} className="lu-count" />;
}

// ---------------------------------------------------------------- 1. Klasse (Stufen)

function ClassStep({ lookup, e, range, keepKey, onWrite, onLink }: { lookup: RulesLookup; e: CharEntries; range: LevelRange; keepKey: string; onWrite: (c: CharChanges) => void; onLink: (id: string) => void }) {
  return (
    <div className="bw-step lu-step">
      <h2>Auf welche Stufe?</h2>
      <p className="bw-summary">
        Stell die Zielstufe ein und verteile die neuen Stufen auf deine Klassen – oder nimm eine weitere Klasse dazu. Alles lässt sich hier jederzeit ändern; die
        Wahlen jeder Stufe folgen unter „Merkmale“.
      </p>
      <JumpEditor lookup={lookup} e={e} range={range} mode="levelup" keepKey={keepKey} onWrite={onWrite} onLink={onLink} />
    </div>
  );
}

// ---------------------------------------------------------------- 2. Trefferpunkte

function HpStep({ lookup, e, from, to, jump, onWrite }: { lookup: RulesLookup; e: CharEntries; from: number; to: number; jump: LevelJumpPlan | null; onWrite: (c: CharChanges) => void }) {
  const rows = useMemo(() => hpRows(lookup, e, from, to), [lookup, e, from, to]);
  const d = useMemo(() => deriveCharacter(lookup, e), [lookup, e]);
  const hpLine = jump?.summary.find((s) => s.startsWith('TP '));
  return (
    <div className="bw-step lu-step">
      <h2>Trefferpunkte</h2>
      <HpList
        rows={rows}
        title={rows.length === 1 ? 'Wurf' : `${rows.length} Würfe`}
        onRoll={(levels) => onWrite(hpRollAllChanges(lookup, e, levels, Math.random))}
        onFixed={(levels) => onWrite(hpFixedAllChanges(lookup, e, levels))}
        extra={hpExtraLines(d)}
        onSet={(n, v) => onWrite(hpRollChanges(e, n, v))}
        total={{ total: d.hp.total, level: d.level, current: d.hp.max, onTotal: (max) => onWrite(hpTotalChanges(e, max)) }}
      />
      {hpLine && <p className="bw-line">{hpLine}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 3. Merkmale

const isOpenChoice = (c: ChoiceState): boolean => c.missing > 0 && !c.choice.optional;

/** Unterklasse setzen: choiceChanges schreibt unter `sub/<Klasse>` die Kennung als Text. */
const subclassChanges = (c: ChoiceState, id: string | null): CharChanges => choiceChanges(c.path, id ? [id] : []);

function SubclassPick({ c, rules, onChange, onLink }: { c: ChoiceState; rules: RulesView; onChange: (ch: CharChanges) => void; onLink: (id: string) => void }) {
  const picked = c.picked[0] ?? null;
  return (
    <section className="lu-panel lu-sub">
      <div className="lu-sub-head">
        <h3 className="bw-h">Unterklasse</h3>
        <Bang open={isOpenChoice(c) ? 1 : 0} />
      </div>
      {c.options.length === 0 && <p className="quiet">Das Regelwerk hat für diese Klasse noch keine Unterklasse.</p>}
      <ul className="lu-list">
        {c.options.map((o) => {
          const p = o.page ? rules.lookup?.page(o.page) : null;
          const info = (p ? p.summary || playerRuleLine(p) : '') || o.note || '';
          const on = o.id === picked;
          return (
            <li key={o.id} className={`lu-class${on ? ' lu-on' : ''}`}>
              <button type="button" className="bw-row lu-class-row" aria-pressed={on} onClick={() => onChange(subclassChanges(c, on ? null : o.id))}>
                <span className="bw-row-main">
                  <span className="bw-row-title">{o.label}</span>
                  {info && <span className="lu-sub-info">{info}</span>}
                  {o.hint && <span className="lu-hint">{o.hint}</span>}
                </span>
                {on && <span className="lu-check anim-pop">gewählt</span>}
              </button>
              {o.page && (
                <button type="button" className="rt-link lu-look" onClick={() => onLink(o.page!)}>
                  Ansehen
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function LevelGroup({ l, d, rules, onChange, onLink, single }: { l: JumpLevel; d: Derived; rules: RulesView; onChange: (c: CharChanges) => void; onLink: (id: string) => void; single: boolean }) {
  const [open, setOpen] = useState(() => single || l.open > 0);
  const plan = l.plan;
  const sub = plan.subclass;
  const cards = plan.cards.filter((c) => !(sub && c.builtin && c.choices.length === 1 && c.choices[0]?.path === sub.path));
  const empty = cards.length === 0 && !sub;
  return (
    <section className={`lj-group${l.open > 0 ? ' lj-group-open' : ''}`}>
      <button type="button" className="lj-group-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
        <span className="lj-group-title">{l.heading}</span>
        {l.open > 0 ? (
          <span className="lj-group-sub lj-group-due">
            {l.open} <span className="lj-due-word">{l.open === 1 ? 'Wahl' : 'Wahlen'} </span>offen
          </span>
        ) : (
          <span className="lj-group-sub">{empty ? 'nichts zu wählen' : `${cards.length} ${cards.length === 1 ? 'Merkmal' : 'Merkmale'}`}</span>
        )}
        <Bang open={l.open} />
      </button>
      <div className="anim-fold" data-open={open || undefined}>
        <div className="lj-group-body">
          {plan.multiclass && plan.cls && (
            <div className="lu-panel">
              <h3 className="bw-h">{plan.cls.title} als weitere Klasse</h3>
              <p className="bw-line">{plan.multiclass.gains.join(' · ')}</p>
              {plan.multiclass.hints.map((h) => (
                <p key={h} className="lu-hint">
                  {h}
                </p>
              ))}
            </div>
          )}
          {sub && <SubclassPick c={sub} rules={rules} onChange={onChange} onLink={onLink} />}
          {empty && <p className="quiet">Auf dieser Stufe kommt kein neues Merkmal dazu – nur Trefferpunkte{plan.summary.some((s) => s.startsWith('Übungsbonus') && s.includes('→')) ? ' und Übungsbonus' : ''}.</p>}
          <div className="lu-cards">
            {cards.map((card) => (
              <BuildCard key={card.key} card={card} rules={rules} d={d} onChange={onChange} onLink={onLink} gainsShown={plan.multiclass !== null} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function FeatureStep({ jump, d, rules, onChange, onLink }: { jump: LevelJumpPlan; d: Derived; rules: RulesView; onChange: (c: CharChanges) => void; onLink: (id: string) => void }) {
  const all = jump.levels.flatMap((l) => [...l.plan.choices, ...(l.plan.subclass ? [l.plan.subclass] : [])]).filter((c) => !c.choice.optional);
  const done = all.filter((c) => !isOpenChoice(c)).length;
  return (
    <div className="bw-step lu-step">
      <div className="lu-step-head">
        <h2>{jump.levels.length === 1 ? 'Neu auf dieser Stufe' : `Neu auf den Stufen ${jump.from}–${jump.to}`}</h2>
        {all.length > 0 && <Counter done={done} total={all.length} label="Wahlen" />}
      </div>
      <div className="lj-groups">
        {jump.levels.map((l) => (
          <LevelGroup key={l.level} l={l} d={d} rules={rules} onChange={onChange} onLink={onLink} single={jump.levels.length === 1} />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 4. Zauber

function SpellStep({ jump, d, rules, lookup, onChange, onLink }: { jump: LevelJumpPlan; d: Derived; rules: RulesView; lookup: RulesLookup; onChange: (c: CharChanges) => void; onLink: (id: string) => void }) {
  const groups = useMemo(() => spellGroups(d, lookup), [d, lookup]);
  const total = jump.newSpells.reduce((n, c) => n + c.count, 0);
  const picked = jump.newSpells.reduce((n, c) => n + Math.max(0, c.count - c.missing), 0);
  return (
    <div className="bw-step lu-step">
      <div className="lu-step-head">
        <h2>Zauber</h2>
        {total > 0 && <Counter done={picked} total={total} label="Neu" />}
      </div>
      <p className="bw-summary">Die ganze Liste jeder Klasse – oben stehen die Zähler, auch für das, was die neuen Stufen bringen.</p>
      {jump.spellClasses.map((cls) => (
        <section key={cls} className="lj-spells">
          {jump.spellClasses.length > 1 && <h3 className="bw-h">{d.classes.find((c) => c.page === cls)?.title ?? lookup.page(cls)?.title ?? cls}</h3>}
          <SpellPicker groups={groups} only={cls} onChange={onChange} onLink={onLink} text={(page) => <PageText rules={rules} page={page} onLink={onLink} />} />
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- 5. Zusammenfassung

function SummaryStep({ jump, steps, classes, onGo }: { jump: LevelJumpPlan; steps: LevelJumpPlan['steps']; classes: string; onGo: (s: LevelUpStep) => void }) {
  const open = steps.filter((s) => s.key !== 'summary' && s.open > 0);
  const hints = jump.hints.filter((h) => !h.startsWith('Wurf '));
  const groups = jump.levels.filter((l) => l.open > 0);
  return (
    <div className="bw-step lu-step">
      <h2>{levelsText(jump.from, jump.to)}</h2>
      {classes && <p className="lu-sum-class">{classes}</p>}
      <ul className="lu-sum">
        {jump.summary.map((s, i) => (
          <li key={s} className="anim-in" style={{ animationDelay: `calc(var(--dur-fast) * ${Math.min(i, 6) / 4})` }}>
            {s}
          </li>
        ))}
      </ul>
      {open.length > 0 && (
        <>
          <h3 className="bw-h">Noch offen</h3>
          <ul className="lu-open">
            {open.map((s) => (
              <li key={s.key}>
                <button type="button" className="lu-open-row" onClick={() => onGo(s.key)}>
                  <span className="bw-bang">!</span>
                  {s.key === 'hp' ? (s.open === 1 ? 'Trefferpunkte: 1 Wurf fehlt' : `Trefferpunkte: ${s.open} Würfe fehlen`) : `${s.label}: ${s.open === 1 ? '1 offene Wahl' : `${s.open} offene Wahlen`}`}
                  <ChevronRight size={16} aria-hidden />
                </button>
              </li>
            ))}
            {groups.length > 1 &&
              groups.map((l) => (
                <li key={l.level}>
                  <button type="button" className="lu-open-row lj-open-level" onClick={() => onGo('features')}>
                    {l.heading}: {l.open === 1 ? '1 Wahl' : `${l.open} Wahlen`}
                    <ChevronRight size={16} aria-hidden />
                  </button>
                </li>
              ))}
          </ul>
          <p className="bw-line">Du kannst trotzdem fertig werden – Offenes findest du im Bogen unter „Charakter bearbeiten“, fehlende TP-Würfe am Knopf „TP würfeln“.</p>
        </>
      )}
      {hints.length > 0 && (
        <ul className="lu-hints">
          {hints.map((h) => (
            <li key={h} className="lu-hint">
              {h}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
