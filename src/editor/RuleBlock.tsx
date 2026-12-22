/**
 * Regelbaustein im Text (Klasse, Unterklasse, Spezies, Hintergrund, Talent, Fähigkeit): was die Seite für den
 * Charakterbau in der Spieler-App bedeutet. Lesemodus = Kopfangaben und eine Zeile, was er in der App bewirkt; das Zahnrad öffnet das Formular – nur
 * Auswahllisten, Zahlen und Seitenwahl, nie Code. Der Seitentext darum bleibt der Regeltext, den die Spieler lesen.
 *
 * Gerechnet, benannt und geprüft wird in domain/ruleForm (und domain/ruleBlocks) – hier wird nur gezeigt und
 * weitergegeben. Vertrag in docs/charakterbau.md („Vertrag Charakterbau“ §2, §6).
 */
import { Plus, Settings, X } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { blockSources } from '../domain/blocks';
import type { Levels } from '../domain/levels';
import { displayTitle, makeId } from '../domain/pages';
import { ruleAppView } from '../domain/rulesRelease';
import {
  ABILITY_OPTIONS, CHOICE_SOURCES, valueColumns, EFFECT_TYPES, emptyChoiceFrom, featureCardTitles, headProf, levelListText, listedChoices, listedEffects, metersInput, newChoice, newOptionId,
  nextEquipId, parseLevelList, parseMeters, parseWhole, PROF_KIND_NAMES, profOptions, retypeEffect, ruleHints, setHeadProf, setSkillsChoice, skillsChoice, withNames, type TitleOf,
} from '../domain/ruleForm';
import {
  ACTIVATIONS, ARMOR_TRAINING, ATTACK_GROUPS, SPELL_BONUS_TARGETS, STYLE_WEAPONS, HEAL_MODES, ITEM_BASE_KINDS, ITEM_NEEDS, CHOICE_SOURCE_NAMES, CONDITION_TYPES, DAMAGE_TYPES, RESTS, REST_GAINS, WEAPON_GROUPS, EFFECT_NAMES, emptyMulticlass, FEAT_CATEGORIES, LANGUAGES, RULE_VARIANT_NAMES, reviveRuleBlockData, SENSES, SIZES, SPEED_EQUAL_MODES, SPEED_MODES, SPELL_SCHOOLS, TOOLS, WEAPON_CATEGORIES,
  isHeadVariant, CHECK_TARGETS, ROLL_TARGETS, RUN_UNTILS, RUN_PICKS, ATTACK_MODE_GROUPS, ROLL_DIE_TARGETS,
  type AbilityKey, type BonusAmount, type DamageType, type CheckAmount, type CheckTarget, type CountScale, type RollTarget, type Choice, type ChoiceFrom, type ChoiceOption, type ChoiceSource, type Effect, type EffectType, type EquipOption, type FeatCategory, type ProfKind, type RuleBlock, type RuleBlockData,
  type Activation, type GainSpec, type HealSpec, type HealTerm, type ItemBaseKind, type ItemNeeds, type MulticlassRule, type RuleVariant, type SizeKey, type UsesCount,
} from '../domain/ruleBlocks';
import { isPlayerVisible, pageRules as playerPageRules, textCompletion } from '../domain/rulesPackage';
import { equipLabel } from '../domain/character';
import { bonusChoice } from '../domain/itemText';
import { campaignRulesOf } from '../ui/campaignRulesOf';
import { withGone } from '../domain/ruleGone';
import { ruleNames } from '../domain/ruleNames';
import { searchPages } from '../domain/search';
import { SKILLS } from '../domain/sheet';
import { ancestors, type TreeIndex } from '../domain/tree';
import type { Page, ShelfArea } from '../domain/types';
import { useWorkspace } from '../ui/context';
import { LinkChip } from './LevelsBlock';

type Rule = RuleBlockData['rule'];

const SKILL_OPTIONS = SKILLS.map((s) => ({ key: s.key, label: s.name }));
const PROF_KINDS = Object.keys(PROF_KIND_NAMES) as ProfKind[];
const VARIANTS = Object.keys(RULE_VARIANT_NAMES) as RuleVariant[];

/** Ein Regelbaustein. `set` fehlt in einer Einbettung (nur ansehen). */
export function RuleBlockView({ data, set, pageId = null }: { data: RuleBlockData; set?: (d: RuleBlockData) => void; pageId?: string | null }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const rule = data.rule;
  const title = withNames((id) => {
    const p = ws.get(id);
    return p && p.deletedAt === null ? displayTitle(p) : null;
  }, () => ruleNames(campaignRulesOf(ws)));
  const page = pageId ? ws.get(pageId) : undefined;
  const ctx = page ? ruleContext(ws.tree(), page, data.id, (id) => ws.get(id)) : null;
  const hints = ctx ? ruleHints(data.id, rule, ctx) : [];
  const view = ruleAppView(rule, ctx, { title, columns: ctx?.columns ?? [], template: page?.isTemplate === true });
  const change = (next: RuleBlock) => set?.({ ...data, rule: { ...withGone(rule, next), ...(rule.rest ? { rest: rule.rest } : {}) } });
  return (
    <div className="stats rb">
      <div className="stats-head">
        <span className="rb-kind">{RULE_VARIANT_NAMES[rule.variant]}</span>
        <span className="rb-summary">{view.head}</span>
        {set && (
          <button type="button" className="stats-gear" aria-expanded={open} title="Regelbaustein bearbeiten" aria-label="Regelbaustein bearbeiten" onClick={() => setOpen(!open)}>
            <Settings size={13} />
          </button>
        )}
      </div>
      <small className={`rb-app${view.counts ? '' : ' is-off'}`}>{view.line}</small>
      {!open && view.list.length > 0 && (
        <ul className="rb-lines">
          {view.list.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      {open && set && pageId && (rule.variant === 'background' || rule.variant === 'class') && <FromText rule={rule} blockId={data.id} pageId={pageId} title={title} set={change} />}
      {open && set && <RuleForm rule={rule} set={change} title={title} columns={ctx?.columns ?? []} />}
      {open && hints.filter((h) => h !== view.line).map((h) => (
        <small key={h} className="stats-hint">
          {h}
        </small>
      ))}
      {rule.rest && <small className="stats-hint">Enthält Teile aus einer neueren Fassung von Weltwerk – sie bleiben erhalten.</small>}
    </div>
  );
}

/**
 * „Aus dem Text: …“ – was das Regelpaket aus dem Seitentext liest (Talent, Startausrüstung), der Baustein aber nicht
 * hat. Es zählt für die Spieler schon; „Übernehmen“ schreibt es erst auf Klick fest in den Baustein.
 */
function FromText({ rule, blockId, pageId, title, set }: { rule: Rule; blockId: string; pageId: string; title: TitleOf; set: (r: RuleBlock) => void }) {
  const ws = useWorkspace();
  const add = textCompletion(rule, blockId, campaignRulesOf(ws).page(pageId));
  if (!add) return null;
  const parts: string[] = [];
  if (add.feat) parts.push(`Talent ${title(add.feat.page) ?? '?'}${add.feat.param ? ` (Zauberliste ${title(add.feat.param) ?? '?'})` : ''}`);
  if (add.equipment) parts.push(`Startausrüstung ${add.equipment.map((o) => equipLabel(o, (id) => title(id) ?? undefined)).join(' oder ')}`);
  const take = () => {
    let next: RuleBlock = rule;
    if (add.feat && next.variant === 'background') next = { ...next, feat: add.feat };
    if (add.equipment && (next.variant === 'background' || next.variant === 'class')) next = { ...next, equipment: add.equipment };
    set(next);
  };
  return (
    <div className="stats-hint ww-row">
      <span>Aus dem Text (gilt für die Spieler schon): {parts.join(' · ')}</span>
      <button type="button" className="ww-ghost" onClick={take}>
        Übernehmen
      </button>
    </div>
  );
}

/**
 * Umgebung der Seite: Bausteine darauf, Quelle darüber, Spalten der Stufen-Blöcke (Seite und Vorfahren), ob die Seite
 * zu den Spielern geht, ob der Baustein in einem Geheimnis steht und welchen Namen seine Karte bekommt.
 */
function ruleContext(tree: TreeIndex, page: Page, blockId: string, get: (id: string) => Page | undefined) {
  const rulesOf = (p: Page) =>
    blockSources(p).flatMap((b) => {
      if (b.kind !== 'rule') return [];
      const r = reviveRuleBlockData(b);
      return r ? [{ id: r.id, rule: r.rule as RuleBlock }] : [];
    });
  const chain = [page, ...ancestors(tree, page.id)];
  const pageRules = rulesOf(page);
  const heads = chain.map((p) => (p === page ? pageRules : rulesOf(p)).filter((r) => isHeadVariant(r.rule.variant)));
  const levels: Levels[] = chain.flatMap((p) => blockSources(p).flatMap((b) => (b.kind === 'levels' ? [b.levels] : [])));
  const open = playerPageRules(page);
  const titles = featureCardTitles(displayTitle(page), open);
  const cardTitle = titles.get(blockId);
  return {
    pageRules,
    hasSource: heads.some((h) => h.length > 0),
    underClass: heads.slice(1).some((h) => h.some((r) => r.rule.variant === 'class')),
    columns: valueColumns(levels),
    playerVisible: isPlayerVisible(page, get),
    inSecret: pageRules.some((r) => r.id === blockId) && !open.some((r) => r.id === blockId),
    ...(cardTitle !== undefined ? { cardTitle, sameTitle: [...titles].some(([id, t]) => id !== blockId && t === cardTitle) } : {}),
  };
}

// ---------------------------------------------------------------- Kleine Eingaben

/** Text, übernommen beim Verlassen oder mit Enter. */
function TextIn({ value, onCommit, placeholder, width, label }: { value: string; onCommit: (v: string) => void; placeholder?: string; width?: number; label: string }) {
  return (
    <input
      key={value}
      aria-label={label}
      defaultValue={value}
      placeholder={placeholder}
      style={width ? { width } : undefined}
      onBlur={(e) => {
        if (e.target.value !== value) onCommit(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

/** Zahl, übernommen beim Verlassen; Leeres ergibt null (nur wenn `empty`), Unlesbares bleibt beim Alten. */
function NumIn({ value, onCommit, label, min = 0, max = 999, empty = false, meters = false, width = 52 }: {
  value: number | null | undefined; onCommit: (n: number | null) => void; label: string; min?: number; max?: number; empty?: boolean; meters?: boolean; width?: number;
}) {
  const text = value === null || value === undefined ? '' : meters ? metersInput(value) : String(value);
  return (
    <input
      key={text}
      aria-label={label}
      defaultValue={text}
      inputMode="decimal"
      placeholder={empty ? '–' : undefined}
      style={{ width }}
      onBlur={(e) => {
        const raw = e.target.value;
        const n = meters ? parseMeters(raw) : parseWhole(raw, min, max);
        if (n === null && raw.trim() === '' && empty) {
          if (value !== null && value !== undefined) onCommit(null);
        } else if (n !== null && n !== value) onCommit(n);
        else e.target.value = text;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

function Select<T extends string>({ value, options, onChange, label }: { value: T; options: readonly { key: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.key} value={o.key}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Mehrfachauswahl als ruhige Knöpfe; Gewähltes in Gold. Kennungen außerhalb der Liste erscheinen als eigene Knöpfe. */
function Chips({ options, value, onChange, label, single = false }: { options: readonly { key: string; label: string }[]; value: readonly string[]; onChange: (v: string[]) => void; label: string; single?: boolean }) {
  const extra = value.filter((v) => !options.some((o) => o.key === v)).map((v) => ({ key: v, label: v }));
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter((x) => x !== k) : single ? [k] : [...value, k]);
  return (
    <span className="rb-chips" role="group" aria-label={label}>
      {[...options, ...extra].map((o) => (
        <button type="button" key={o.key} className="rb-chip" aria-pressed={value.includes(o.key)} onClick={() => toggle(o.key)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** Eigene Kennung dazu (eine eigene Sprache, ein eigenes Werkzeug). */
function AddOwn({ add, placeholder }: { add: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState('');
  const commit = () => {
    const t = v.trim();
    if (t) add(t);
    setV('');
  };
  return (
    <input
      className="rb-own"
      aria-label={placeholder}
      value={v}
      placeholder={placeholder}
      style={{ width: 120 }}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="ww-row rb-row">
      <span className="rb-label" title={hint}>
        {label}
      </span>
      {children}
    </div>
  );
}

function Remove({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button type="button" className="rb-remove" title={title} aria-label={title} onClick={onClick}>
      <X size={13} />
    </button>
  );
}

/** Seite wählen: gewählte Seite als Verweis (mit Vorschau), sonst Suche wie bei Verweisen. */
function PagePick({ value, onChange, filter, placeholder = 'Seite suchen …', label }: { value: string | undefined; onChange: (id: string | null) => void; filter?: (p: Page) => boolean; placeholder?: string; label: string }) {
  const ws = useWorkspace();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const hits = open && query.trim() !== '' ? searchPages(ws.all(), query, 40).filter((h) => (filter ? filter(h.page) : !h.page.isTemplate)).slice(0, 8) : [];
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  if (value)
    return (
      <span className="rb-picked">
        <LinkChip link={{ id: value, label: ws.get(value)?.title ?? '' }} />
        <Remove title="Seite entfernen" onClick={() => onChange(null)} />
      </span>
    );
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && hits[0]) {
      e.preventDefault();
      onChange(hits[0].page.id);
      close();
    }
  };
  return (
    <span className="levels-pick">
      <input
        className="rb-search"
        aria-label={label}
        value={query}
        placeholder={placeholder}
        style={{ width: 170 }}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={key}
        onBlur={() => setTimeout(close, 150)}
      />
      {hits.length > 0 && (
        <span className="levels-hits">
          {hits.map((h) => (
            <button
              type="button"
              key={h.page.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(h.page.id);
                close();
              }}
            >
              {displayTitle(h.page)}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** Mehrere Seiten (Waffen für die Meisterschaft …). */
function PageList({ values, onChange, filter, label }: { values: readonly string[]; onChange: (v: string[]) => void; filter?: (p: Page) => boolean; label: string }) {
  return (
    <span className="rb-pages">
      {values.map((id) => (
        <span key={id} className="rb-picked">
          <LinkChip link={{ id, label: '' }} />
          <Remove title="Seite entfernen" onClick={() => onChange(values.filter((v) => v !== id))} />
        </span>
      ))}
      <PagePick value={undefined} label={label} filter={filter} placeholder="+ Seite …" onChange={(id) => id && !values.includes(id) && onChange([...values, id])} />
    </span>
  );
}

const inArea = (...areas: ShelfArea[]) => (p: Page) => !p.isTemplate && p.area !== null && areas.includes(p.area);
const isTemplatePage = (p: Page) => p.isTemplate;

// ---------------------------------------------------------------- Formular

function RuleForm({ rule, set, title, columns }: { rule: Rule; set: (r: RuleBlock) => void; title: TitleOf; columns: { id: string; name: string }[] }) {
  const choiceIdx = listedChoices(rule);
  const effectIdx = listedEffects(rule);
  return (
    <div className="stats-config rb-form">
      <Head rule={rule} set={set} />
      <div className="rb-section">Wahlen</div>
      <ChoiceList
        choices={rule.choices}
        indices={choiceIdx}
        set={(choices) => set({ ...rule, choices })}
        columns={columns}
        title={title}
        depth={0}
        addLabel={rule.variant === 'feature' ? 'Wahl hinzufügen (z. B. „wähle 1 Kampfstil“)' : 'Wahl hinzufügen'}
      />
      <div className="rb-section">Wirkungen</div>
      <EffectList effects={rule.effects} indices={effectIdx} set={(effects) => set({ ...rule, effects })} columns={columns} />
      {rule.variant === 'class' && <MulticlassForm rule={rule} set={set} title={title} columns={columns} />}
      <small className="stats-note">Was sich hier nicht fassen lässt, bleibt einfach Text auf der Seite – oder wird eine Wirkung „Hinweis“ zum Selbsteintragen.</small>
    </div>
  );
}

/** „Bei Klassenkombination“: was die Klasse gibt, wenn sie nicht die erste ist (Voraussetzung nur als Hinweis). */
function MulticlassForm({ rule, set, title, columns }: { rule: Extract<RuleBlock, { variant: 'class' }>; set: (r: RuleBlock) => void; title: TitleOf; columns: { id: string; name: string }[] }) {
  const mc = rule.multiclass;
  if (!mc)
    return (
      <>
        <div className="rb-section">Bei Klassenkombination</div>
        <button type="button" className="ww-ghost" onClick={() => set({ ...rule, multiclass: emptyMulticlass() })}>
          <Plus size={13} /> Angaben zur Klassenkombination (Voraussetzung, Übungen)
        </button>
      </>
    );
  const put = (m: Partial<MulticlassRule>) => set({ ...rule, multiclass: { ...mc, ...m } });
  return (
    <>
      <div className="rb-section">Bei Klassenkombination</div>
      <Row label="Voraussetzung" hint="Nur ein Hinweis, nie gesperrt. Keine gewählt = Hauptattribut">
        <Chips label="Attribute der Voraussetzung" options={ABILITY_OPTIONS} value={mc.requires} onChange={(v) => put({ requires: v as AbilityKey[] })} />
        <span className="rb-label">mindestens</span>
        <NumIn label="Mindestwert" value={mc.minimum} min={1} max={30} width={40} onCommit={(n) => n && put({ minimum: n })} />
      </Row>
      <Row label="Eines reicht">
        <input type="checkbox" aria-label="Eines der Attribute reicht" checked={mc.requiresAny} onChange={(e) => put({ requiresAny: e.target.checked })} />
      </Row>
      <small className="stats-note">Übungen und Wahlen, die die Klasse als weitere Klasse gibt (statt Rettungswürfen, Fertigkeiten und Startausrüstung der ersten Klasse).</small>
      <ChoiceList choices={mc.choices} set={(choices) => put({ choices })} columns={columns} title={title} depth={0} addLabel="Wahl hinzufügen (z. B. „1 Fertigkeit“)" />
      <EffectList effects={mc.effects} set={(effects) => put({ effects })} columns={columns} />
      <button type="button" className="ww-ghost" onClick={() => set(withoutMulticlass(rule))}>
        <X size={13} /> Angaben zur Klassenkombination entfernen
      </button>
    </>
  );
}

function withoutMulticlass<R extends { multiclass?: MulticlassRule }>(r: R): R {
  const { multiclass: _gone, ...rest } = r;
  return rest as R;
}

/** Kopf je Sorte. */
function Head({ rule, set }: { rule: Rule; set: (r: RuleBlock) => void }) {
  switch (rule.variant) {
    case 'class': {
      const skills = skillsChoice(rule);
      return (
        <>
          <Row label="Trefferwürfel">
            <Select label="Trefferwürfel" value={String(rule.hitDie)} options={[6, 8, 10, 12].map((n) => ({ key: String(n), label: `W${n}` }))} onChange={(v) => set({ ...rule, hitDie: Number(v) })} />
          </Row>
          <Row label="Hauptattribut">
            <Chips label="Hauptattribut" options={ABILITY_OPTIONS} value={rule.primary} onChange={(v) => set({ ...rule, primary: v as AbilityKey[] })} />
          </Row>
          <Row label="Rettungswürfe">
            <Chips label="Rettungswürfe" options={ABILITY_OPTIONS} value={headProf(rule, 'save')} onChange={(v) => set(setHeadProf(rule, 'save', v))} />
          </Row>
          <Row label="Fertigkeiten">
            wähle
            <NumIn label="Anzahl Fertigkeiten" value={skills?.count ?? 0} max={18} width={40} onCommit={(n) => set(setSkillsChoice(rule, n ?? 0, skills?.only ?? []))} />
            aus
          </Row>
          <div className="rb-indent">
            <Chips label="Fertigkeiten zur Wahl" options={SKILL_OPTIONS} value={skills?.only ?? []} onChange={(v) => set(setSkillsChoice(rule, skills?.count ?? 0, v))} />
            <small className="stats-note">Keine gewählt = aus allen Fertigkeiten.</small>
          </div>
          <Row label="Rüstung">
            <Chips label="Rüstung" options={ARMOR_TRAINING} value={headProf(rule, 'armor')} onChange={(v) => set(setHeadProf(rule, 'armor', v))} />
          </Row>
          <Row label="Waffen">
            <Chips label="Waffen" options={WEAPON_CATEGORIES} value={headProf(rule, 'weapon')} onChange={(v) => set(setHeadProf(rule, 'weapon', v))} />
            <AddOwn placeholder="+ eigene Waffe" add={(v) => set(setHeadProf(rule, 'weapon', [...headProf(rule, 'weapon'), v]))} />
          </Row>
          <Row label="Werkzeuge">
            <ToolsPick value={headProf(rule, 'tool')} onChange={(v) => set(setHeadProf(rule, 'tool', v))} />
          </Row>
          <Row label="Zauberattribut">
            <Select
              label="Zauberattribut"
              value={rule.spellcasting ?? ''}
              options={[{ key: '', label: 'zaubert nicht' }, ...ABILITY_OPTIONS]}
              onChange={(v) => set({ ...rule, spellcasting: v === '' ? null : (v as AbilityKey) })}
            />
          </Row>
          <Row label="Unterklasse ab Stufe">
            <NumIn label="Unterklasse ab Stufe" value={rule.subclassLevel} min={1} max={20} width={40} onCommit={(n) => n && set({ ...rule, subclassLevel: n })} />
          </Row>
          <Equipment options={rule.equipment} set={(equipment) => set({ ...rule, equipment })} />
          <small className="stats-note">Unterklassen sind Unterseiten mit dem Baustein „Unterklasse“; Fähigkeiten stehen als Baustein „Fähigkeit“ hier (jede mit eigener Überschrift davor – sie wird der Name der Karte) oder auf Unterseiten – oder einfach als Verweis im Stufen-Block.</small>
        </>
      );
    }
    case 'subclass':
      return <small className="stats-note">Gilt ab der Stufe, die die Klasse darüber für Unterklassen nennt. Fähigkeiten: Bausteine „Fähigkeit“ hier oder auf Unterseiten.</small>;
    case 'species':
      return (
        <>
          <Row label="Größe" hint="Mehrere = zur Wahl">
            <Chips label="Größe" options={SIZES} value={rule.size} onChange={(v) => v.length && set({ ...rule, size: v as SizeKey[] })} />
          </Row>
          <Row label="Bewegung">
            <NumIn label="Bewegung in Metern" value={rule.speed} meters onCommit={(n) => n !== null && set({ ...rule, speed: n })} /> m
          </Row>
          <Row label="Kreaturtyp">
            <TextIn label="Kreaturtyp" value={rule.creatureType} onCommit={(v) => set({ ...rule, creatureType: v.trim() })} width={140} />
          </Row>
          <small className="stats-note">Merkmale: Bausteine „Fähigkeit“ unter ihrer Überschrift auf dieser Seite oder auf Unterseiten.</small>
        </>
      );
    case 'background':
      return (
        <>
          <Row label="Attribute" hint="Der Spieler verteilt +2/+1 oder +1/+1/+1">
            <Chips label="Attribute" options={ABILITY_OPTIONS} value={rule.abilities} onChange={(v) => set({ ...rule, abilities: v as AbilityKey[] })} />
          </Row>
          <Row label="Talent">
            <PagePick label="Talent" value={rule.feat?.page} onChange={(id) => set({ ...rule, feat: id ? { page: id } : null })} />
            {rule.feat && (
              <>
                <span className="rb-label">Zauberliste von</span>
                <PagePick label="Klasse der Zauberliste" value={rule.feat.param} placeholder="Klasse (wenn nötig)" onChange={(id) => rule.feat && set({ ...rule, feat: id ? { page: rule.feat.page, param: id } : { page: rule.feat.page } })} />
              </>
            )}
          </Row>
          <Equipment options={rule.equipment} set={(equipment) => set({ ...rule, equipment })} />
          <small className="stats-note">Fertigkeiten und Werkzeug: unten unter „Wirkungen“ als Übung.</small>
        </>
      );
    case 'feat':
      return (
        <>
          <Row label="Kategorie">
            <Select<FeatCategory> label="Kategorie" value={rule.category} options={FEAT_CATEGORIES} onChange={(category) => set({ ...rule, category })} />
          </Row>
          <Row label="Voraussetzung" hint="Nur ein Hinweis, nie gesperrt">
            <TextIn label="Voraussetzung" value={rule.prerequisite} placeholder="keine" width={200} onCommit={(v) => set({ ...rule, prerequisite: v.trim() })} />
            <span className="rb-label">ab Stufe</span>
            <NumIn label="Mindeststufe" value={rule.minLevel} min={1} max={20} empty width={40} onCommit={(n) => set(n ? { ...rule, minLevel: n } : withoutMinLevel(rule))} />
          </Row>
          <Row label="Wiederholbar">
            <input type="checkbox" aria-label="Wiederholbar" checked={rule.repeatable} onChange={(e) => set({ ...rule, repeatable: e.target.checked })} />
          </Row>
        </>
      );
    case 'item': {
      const baseMode = rule.base === null ? 'none' : 'page' in rule.base ? 'page' : rule.base.pick;
      const addFx = (fx: Effect) => set({ ...rule, effects: [...rule.effects, fx] });
      return (
        <>
          <Row label="Wirkt, wenn" hint="Nur ein Hinweis am Bogen, wenn es nicht passt – nie gesperrt">
            <Select<ItemNeeds> label="Wirkt, wenn" value={rule.needs} options={ITEM_NEEDS} onChange={(needs) => set({ ...rule, needs })} />
          </Row>
          <Row label="Grundgegenstand" hint="Magische Waffe/Rüstung ohne eigene Werte: deren Werte gelten">
            <Select
              label="Grundgegenstand"
              value={baseMode}
              options={[{ key: 'none', label: 'keiner' }, { key: 'page', label: 'feste Seite' }, ...ITEM_BASE_KINDS.map((k) => ({ key: k.key, label: `${k.label} – der Spieler wählt` }))]}
              onChange={(v) => set({ ...rule, base: v === 'none' ? null : v === 'page' ? { page: rule.base && 'page' in rule.base ? rule.base.page : '' } : { pick: v as ItemBaseKind } })}
            />
            {rule.base && 'page' in rule.base && <PagePick label="Seite des Grundgegenstands" value={rule.base.page || undefined} onChange={(id) => set({ ...rule, base: id ? { page: id } : null })} />}
          </Row>
          <Row label="Schnell dazu">
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'acBonus', amount: 1 })}>RK +1</button>
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'saveBonus', abilities: 'all', amount: 1 })}>Rettungswürfe +1</button>
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'abilitySet', ability: 'con', score: 19 })}>Attribut auf Wert</button>
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'resist', damage: [] })}>Resistenz</button>
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'uses', id: 'charges', label: 'Ladungen', count: 7, rest: 'long' })}>Ladungen</button>
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'spell', spell: '', mode: 'known', uses: 'charges' })}>Zauber aus dem Gegenstand</button>
            <button type="button" className="ww-ghost" onClick={() => addFx({ t: 'itemWeapon', attack: 1, damage: 1 })}>Waffe +1</button>
            {!rule.choices.some((c) => c.id === 'bonus') && (
              <button type="button" className="ww-ghost" onClick={() => set({ ...rule, choices: [...rule.choices, bonusChoice((n) => (rule.base && 'pick' in rule.base && rule.base.pick !== 'weapon' ? { t: 'acBonus', amount: n } : { t: 'itemWeapon', attack: n, damage: n }))] })}>
                +1/+2/+3 zur Wahl
              </button>
            )}
          </Row>
          <small className="stats-note">Wahlen gelten je Exemplar im Inventar (z. B. +1/+2/+3, Schadensart). Ladungen kommen nach der Langen Rast zurück; „zurück“ steht nur als Hinweis da.</small>
        </>
      );
    }
    case 'feature':
      return (
        <Row label="Ab Stufe" hint="Weitere Stufen: die Wahlen kommen dort wieder (z. B. 4, 8, 12)">
          <TextIn label="Stufen der Fähigkeit" value={levelListText(rule.levels)} width={110} onCommit={(v) => set({ ...rule, levels: parseLevelList(v).length ? parseLevelList(v) : [1] })} />
          <small className="stats-note">Stufe der Klasse bei Klassen und Unterklassen, sonst der Figur.</small>
        </Row>
      );
  }
}

function withoutMinLevel<R extends { minLevel?: number }>(r: R): R {
  const { minLevel: _gone, ...rest } = r;
  return rest as R;
}

function ToolsPick({ value, onChange }: { value: readonly string[]; onChange: (v: string[]) => void }) {
  return (
    <details className="rb-more">
      <summary>{value.length ? value.map((t) => TOOLS.find((x) => x.key === t)?.label ?? t).join(', ') : 'keine'}</summary>
      <Chips label="Werkzeuge" options={TOOLS} value={value} onChange={onChange} />
      <AddOwn placeholder="+ eigenes Werkzeug" add={(v) => onChange([...value, v])} />
    </details>
  );
}

// ---------------------------------------------------------------- Startausrüstung

function Equipment({ options, set }: { options: EquipOption[]; set: (o: EquipOption[]) => void }) {
  const change = (i: number, o: EquipOption) => set(options.map((x, j) => (j === i ? o : x)));
  return (
    <>
      <div className="rb-section">Startausrüstung</div>
      {options.map((o, i) => (
        <div key={o.id} className="rb-card">
          <div className="ww-row">
            <b>Möglichkeit {o.id}</b>
            <span className="rb-label">Gold</span>
            <NumIn label={`Gold in Möglichkeit ${o.id}`} value={o.gold} max={100000} onCommit={(n) => change(i, { ...o, gold: n ?? 0 })} /> GM
            <Remove title={`Möglichkeit ${o.id} entfernen`} onClick={() => set(options.filter((_, j) => j !== i))} />
          </div>
          {o.items.map((it, k) => (
            <div key={k} className="ww-row rb-indent">
              <NumIn label="Menge" value={it.qty} min={1} max={999} width={40} onCommit={(n) => change(i, { ...o, items: o.items.map((x, m) => (m === k ? { ...x, qty: n ?? 1 } : x)) })} />×
              <TextIn label="Gegenstand" value={it.name} placeholder="Name" width={150} onCommit={(v) => change(i, { ...o, items: o.items.map((x, m) => (m === k ? { ...x, name: v.trim() } : x)) })} />
              <PagePick
                label="Seite des Gegenstands"
                value={it.page}
                filter={inArea('items')}
                placeholder="Seite (Gegenstände)"
                onChange={(id) =>
                  change(i, {
                    ...o,
                    items: o.items.map((x, m) => {
                      if (m !== k) return x;
                      if (!id) return { name: x.name, qty: x.qty };
                      return { ...x, page: id };
                    }),
                  })
                }
              />
              <Remove title="Gegenstand entfernen" onClick={() => change(i, { ...o, items: o.items.filter((_, m) => m !== k) })} />
            </div>
          ))}
          <button type="button" className="ww-ghost rb-indent" onClick={() => change(i, { ...o, items: [...o.items, { name: '', qty: 1 }] })}>
            <Plus size={13} /> Gegenstand
          </button>
        </div>
      ))}
      <button type="button" className="ww-ghost" onClick={() => set([...options, { id: nextEquipId(options), items: [], gold: 0 }])}>
        <Plus size={13} /> Möglichkeit {nextEquipId(options)} {options.length === 0 ? '(z. B. A: Gegenstände, B: nur Gold)' : ''}
      </button>
    </>
  );
}

// ---------------------------------------------------------------- Wahlen

function ChoiceList({ choices, indices, set, columns, title, depth, addLabel = 'Wahl hinzufügen' }: {
  choices: Choice[]; indices?: number[]; set: (c: Choice[]) => void; columns: { id: string; name: string }[]; title: TitleOf; depth: 0 | 1; addLabel?: string;
}) {
  const shown = indices ?? choices.map((_, i) => i);
  return (
    <>
      {shown.map((i) => {
        const c = choices[i]!;
        return (
          <ChoiceEditor
            key={c.id}
            choice={c}
            set={(next) => set(choices.map((x, j) => (j === i ? next : x)))}
            remove={() => set(choices.filter((_, j) => j !== i))}
            columns={columns}
            title={title}
            depth={depth}
          />
        );
      })}
      <button type="button" className="ww-ghost" onClick={() => set([...choices, newChoice(makeId)])}>
        <Plus size={13} /> {addLabel}
      </button>
    </>
  );
}

function ChoiceEditor({ choice: c, set, remove, columns: allColumns, title, depth }: { choice: Choice; set: (c: Choice) => void; remove: () => void; columns: Columns; title: TitleOf; depth: 0 | 1 }) {
  // Anzahlen nur aus Zahlenspalten; Wirkungen der Möglichkeiten bekommen alle (Wert aus der Klassentabelle).
  const columns = allColumns.filter((x) => !x.text);
  const column = typeof c.count !== 'number' && 'column' in c.count ? c.count.column : null;
  const byPb = typeof c.count !== 'number' && 'pb' in c.count;
  const byColumn = column !== null;
  const setFrom = (from: ChoiceFrom) => set({ ...c, from });
  return (
    <div className="rb-card" title={`Kennung ${c.id}`}>
      <div className="ww-row">
        <TextIn label="Name der Wahl" value={c.label} placeholder={CHOICE_SOURCE_NAMES[c.from.from]} width={150} onCommit={(v) => set({ ...c, label: v.trim() })} />
        <span className="rb-label">wähle</span>
        {byPb ? (
          <span className="rb-label">so viele wie der Übungsbonus</span>
        ) : column !== null ? (
          <Select
            label="Spalte des Stufen-Blocks"
            value={column}
            options={[...columns.map((x) => ({ key: x.id, label: x.name })), ...(!columns.some((x) => x.id === column) ? [{ key: column, label: column }] : [])]}
            onChange={(col) => set({ ...c, count: { column: col } })}
          />
        ) : (
          <NumIn label="Anzahl" value={typeof c.count === 'number' ? c.count : 1} max={50} width={40} onCommit={(n) => set({ ...c, count: n ?? 1 })} />
        )}
        <label className="rb-check" title="Anzahl gleich dem Übungsbonus der Charakterstufe; mit jeder Erhöhung des Übungsbonus kommt eine Wahl dazu (Ritualwirker)">
          <input type="checkbox" checked={byPb} onChange={(e) => set({ ...c, count: e.target.checked ? { pb: true } : 1 })} /> ÜB
        </label>
        {columns.length > 0 && !byPb && (
          <label className="rb-check" title="Anzahl aus einer Zahlenspalte des Stufen-Blocks (z. B. Zaubertricks): auf jeder Stufe, auf der die Spalte steigt, kommt der Zuwachs dazu">
            <input type="checkbox" checked={byColumn} onChange={(e) => set({ ...c, count: e.target.checked ? { column: columns[0]!.id } : 1 })} /> nach Spalte
          </label>
        )}
        <span className="rb-label">aus</span>
        <Select<ChoiceSource> label="Woraus gewählt wird" value={c.from.from} options={CHOICE_SOURCES.map((k) => ({ key: k, label: CHOICE_SOURCE_NAMES[k] }))} onChange={(k) => setFrom(emptyChoiceFrom(k))} />
        <Remove title="Wahl entfernen" onClick={remove} />
      </div>
      <div className="ww-row rb-indent">
        <span className="rb-label" title="Leer = auf den Stufen der Fähigkeit, sonst auf der ersten Stufe der Quelle">
          auf Stufe
        </span>
        <TextIn label="Stufen der Wahl" value={levelListText(c.at)} placeholder="wie die Quelle" width={100} onCommit={(v) => set(withAt(c, parseLevelList(v)))} />
        <label className="rb-check" title="Ohne „!“ – darf leer bleiben">
          <input type="checkbox" checked={c.optional === true} onChange={(e) => set(e.target.checked ? { ...c, optional: true } : withoutOptional(c))} /> freiwillig
        </label>
      </div>
      <FromFields from={c.from} set={setFrom} title={title} columns={allColumns} depth={depth} />
    </div>
  );
}

function withAt(c: Choice, at: number[]): Choice {
  const { at: _old, ...rest } = c;
  return at.length ? { ...rest, at } : rest;
}

function withoutOptional(c: Choice): Choice {
  const { optional: _gone, ...rest } = c;
  return rest;
}

/** Felder je Quelle der Wahl. */
function FromFields({ from: f, set, title, columns, depth }: { from: ChoiceFrom; set: (f: ChoiceFrom) => void; title: TitleOf; columns: { id: string; name: string }[]; depth: 0 | 1 }) {
  const only = (list: readonly { key: string; label: string }[], value: readonly string[] | undefined, apply: (v: string[] | undefined) => void, label: string, own?: string) => (
    <div className="rb-indent">
      <Chips label={label} options={list} value={value ?? []} onChange={(v) => apply(v.length ? v : undefined)} />
      {own && <AddOwn placeholder={own} add={(v) => apply([...(value ?? []), v])} />}
      <small className="stats-note">Keine gewählt = alle.</small>
    </div>
  );
  const opt = <K extends string, V>(obj: Record<string, unknown>, key: K, v: V | undefined) => {
    const next = { ...obj };
    if (v === undefined) delete next[key];
    else next[key] = v;
    return next as unknown as ChoiceFrom;
  };
  switch (f.from) {
    case 'list':
      return <OptionList options={f.options} set={(options) => set({ ...f, options })} title={title} columns={columns} depth={depth} />;
    case 'skills':
      return (
        <>
          {only(SKILL_OPTIONS, f.only, (v) => set(opt(f, 'only', v)), 'Fertigkeiten zur Wahl')}
          <label className="rb-check rb-indent">
            <input type="checkbox" checked={f.expertise === true} onChange={(e) => set(opt(f, 'expertise', e.target.checked ? true : undefined))} /> Expertise statt Übung (aus geübten)
          </label>
          <label className="rb-check rb-indent">
            <input type="checkbox" checked={f.profOrExpertise === true} onChange={(e) => set(opt(f, 'profOrExpertise', e.target.checked ? true : undefined))} /> Übung, schon geübt: Expertise
          </label>
        </>
      );
    case 'abilities':
      return (
        <>
          {only(ABILITY_OPTIONS, f.only, (v) => set(opt(f, 'only', v)), 'Attribute zur Wahl')}
          <div className="ww-row rb-indent">
            <span className="rb-label">je Wahl +</span>
            <NumIn label="Erhöhung je Wahl" value={f.amount} min={1} max={10} width={40} onCommit={(n) => set({ ...f, amount: n ?? 1 })} />
            <span className="rb-label">dasselbe höchstens</span>
            <NumIn label="Wie oft dasselbe Attribut" value={f.maxPer ?? 1} min={1} max={10} width={40} onCommit={(n) => set(opt(f, 'maxPer', n && n > 1 ? n : undefined))} />
            mal · Obergrenze
            <NumIn label="Obergrenze" value={f.max} min={1} max={30} empty width={40} onCommit={(n) => set(opt(f, 'max', n ?? undefined))} />
          </div>
          <label className="rb-check rb-indent" title="Das gewählte Attribut gibt zusätzlich Übung in seinem Rettungswurf (Unverwüstlich)">
            <input type="checkbox" checked={f.saveProf === true} onChange={(e) => set(opt(f, 'saveProf', e.target.checked ? true : undefined))} /> mit Übung im Rettungswurf
          </label>
        </>
      );
    case 'languages':
      return (
        <>
          {only(LANGUAGES, f.only, (v) => set(opt(f, 'only', v)), 'Sprachen zur Wahl', '+ eigene Sprache')}
          <label className="rb-check rb-indent">
            <input type="checkbox" checked={f.rare === true} onChange={(e) => set(opt(f, 'rare', e.target.checked ? true : undefined))} /> auch seltene Sprachen
          </label>
        </>
      );
    case 'tools':
      return only(TOOLS, f.only, (v) => set(opt(f, 'only', v)), 'Werkzeuge zur Wahl', '+ eigenes Werkzeug');
    case 'weapons':
      return (
        <div className="ww-row rb-indent">
          <Chips label="Waffenkategorien" options={WEAPON_CATEGORIES} value={f.categories ?? []} onChange={(v) => set(opt(f, 'categories', v.length ? v : undefined))} />
          <label className="rb-check">
            <input type="checkbox" checked={f.mastery === true} onChange={(e) => set(opt(f, 'mastery', e.target.checked ? true : undefined))} /> Waffenmeisterschaft
          </label>
          <label className="rb-check">
            <input type="checkbox" checked={f.melee === true} onChange={(e) => set(opt(f, 'melee', e.target.checked ? true : undefined))} /> nur Nahkampfwaffen
          </label>
        </div>
      );
    case 'pages':
      return (
        <div className="rb-indent">
          <div className="ww-row">
            <span className="rb-label">unter</span>
            <PagePick label="Seiten unter" value={f.under} onChange={(id) => set(opt(f, 'under', id ?? undefined))} placeholder="Seite (Unterseiten)" />
            <span className="rb-label">Art</span>
            <PagePick label="Art (Vorlage)" value={f.kind} filter={isTemplatePage} onChange={(id) => set(opt(f, 'kind', id ?? undefined))} placeholder="Vorlage" />
          </div>
          <div className="ww-row">
            <span className="rb-label">mit Baustein</span>
            <Select
              label="Baustein der Seiten"
              value={f.variant ?? ''}
              options={[{ key: '', label: 'egal' }, ...VARIANTS.map((v) => ({ key: v, label: RULE_VARIANT_NAMES[v] }))]}
              onChange={(v) => set(opt(f, 'variant', v === '' ? undefined : v))}
            />
            {f.variant === 'feat' && (
              <Select
                label="Kategorie der Talente"
                value={f.featCategory ?? ''}
                options={[{ key: '', label: 'alle Kategorien' }, ...FEAT_CATEGORIES]}
                onChange={(v) => set(opt(f, 'featCategory', v === '' ? undefined : v))}
              />
            )}
          </div>
          <small className="stats-note">Die gewählte Seite wird gewährt – ihre Bausteine gelten mit.</small>
        </div>
      );
    case 'spells':
      return (
        <div className="ww-row rb-indent">
          <span className="rb-label">Grad</span>
          <NumIn label="Kleinster Grad" value={f.minLevel} max={9} width={36} onCommit={(n) => set({ ...f, minLevel: n ?? 0, maxLevel: Math.max(n ?? 0, f.maxLevel) })} />–
          <NumIn label="Größter Grad" value={f.maxLevel} max={9} width={36} onCommit={(n) => set({ ...f, maxLevel: n ?? 0, minLevel: Math.min(n ?? 0, f.minLevel) })} />
          <small className="stats-note">0 = Zaubertricks</small>
          <Select label="Art" value={f.mode} options={[{ key: 'known', label: 'bekannt' }, { key: 'prepared', label: 'vorbereitet' }]} onChange={(mode) => set({ ...f, mode })} />
          <span className="rb-label">Liste von</span>
          <PagePick label="Klasse der Zauberliste" value={f.classPage} placeholder="eigene Klasse" onChange={(id) => set(opt(f, 'classPage', id ?? undefined))} />
          <label className="rb-check" title="Zauber aller Klassen (Talente wie Feenberührt)">
            <input type="checkbox" checked={f.anyClass === true} onChange={(e) => set(opt(f, 'anyClass', e.target.checked ? true : undefined))} /> alle Klassen
          </label>
          <label className="rb-check" title="Nur Zauber mit dem Merkmal Ritual">
            <input type="checkbox" checked={f.ritual === true} onChange={(e) => set(opt(f, 'ritual', e.target.checked ? true : undefined))} /> nur Rituale
          </label>
          <Select
            label="Zauberattribut"
            value={f.ability ?? ''}
            options={[{ key: '', label: f.abilityChoice ? 'aus der Attributswahl' : 'Attribut der Klasse' }, ...ABILITY_OPTIONS]}
            onChange={(v) => set(opt(f, 'ability', v === '' ? undefined : v))}
          />
          <TextIn label="Kennung der Attributswahl" value={f.abilityChoice ?? ''} placeholder="Attribut aus Wahl (Kennung)" width={120} onCommit={(v) => set(opt(f, 'abilityChoice', /^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) ? v.trim() : undefined))} />
          <TextIn label="Kennung der Nutzungen" value={f.uses ?? ''} placeholder="Nutzung (Kennung)" width={100} onCommit={(v) => set(opt(f, 'uses', /^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) ? v.trim() : undefined))} />
          <div className="rb-indent">
            <Chips label="Schulen zur Wahl" options={SPELL_SCHOOLS} value={f.schools ?? []} onChange={(v) => set(opt(f, 'schools', v.length ? v : undefined))} />
            <small className="stats-note">Keine gewählt = alle Schulen.</small>
          </div>
        </div>
      );
  }
}

/** Möglichkeiten einer Liste: Name, kurzer Text, Seite, eigene Wirkungen (und eine Ebene weiterer Wahlen). */
function OptionList({ options, set, title, columns, depth }: { options: ChoiceOption[]; set: (o: ChoiceOption[]) => void; title: TitleOf; columns: { id: string; name: string }[]; depth: 0 | 1 }) {
  const change = (i: number, o: ChoiceOption) => set(options.map((x, j) => (j === i ? o : x)));
  return (
    <div className="rb-indent">
      {options.map((o, i) => (
        <div key={o.id} className="rb-option">
          <div className="ww-row">
            <TextIn label="Name der Möglichkeit" value={o.label} placeholder="Möglichkeit" width={140} onCommit={(v) => change(i, { ...o, label: v.trim() })} />
            <TextIn label="Kurzer Text" value={o.text ?? ''} placeholder="kurzer Text (frei)" width={180} onCommit={(v) => change(i, withOptText(o, v.trim()))} />
            <PagePick label="Seite der Möglichkeit" value={o.page} placeholder="Seite gewähren" onChange={(id) => change(i, withOptPage(o, id))} />
            <span className="stats-note" title="Voraussetzung: nur ein Hinweis bei der Figur, nie gesperrt">ab Stufe</span>
            <NumIn label="Voraussetzung: ab Stufe" value={o.minLevel} min={1} max={20} empty width={36} onCommit={(n) => change(i, withOptMinLevel(o, n))} />
            <Remove title="Möglichkeit entfernen" onClick={() => set(options.filter((_, j) => j !== i))} />
          </div>
          <EffectList effects={o.effects} set={(effects) => change(i, { ...o, effects })} compact columns={columns} />
          {depth === 0 && (
            <ChoiceList choices={o.choices ?? []} set={(choices) => change(i, withOptChoices(o, choices))} columns={columns} title={title} depth={1} addLabel="Wahl in dieser Möglichkeit" />
          )}
        </div>
      ))}
      <button type="button" className="ww-ghost" onClick={() => set([...options, { id: newOptionId(makeId), label: '', effects: [] }])}>
        <Plus size={13} /> Möglichkeit
      </button>
    </div>
  );
}

function withOptText(o: ChoiceOption, text: string): ChoiceOption {
  const { text: _old, ...rest } = o;
  return text ? { ...rest, text } : rest;
}
function withOptMinLevel(o: ChoiceOption, n: number | null): ChoiceOption {
  const { minLevel: _old, ...rest } = o;
  return n ? { ...rest, minLevel: n } : rest;
}
function withOptPage(o: ChoiceOption, page: string | null): ChoiceOption {
  const { page: _old, ...rest } = o;
  return page ? { ...rest, page } : rest;
}
function withOptChoices(o: ChoiceOption, choices: Choice[]): ChoiceOption {
  const { choices: _old, ...rest } = o;
  return choices.length ? { ...rest, choices } : rest;
}

// ---------------------------------------------------------------- Wirkungen

type Columns = { id: string; name: string; text?: true }[];

function EffectList({ effects, indices, set, compact = false, columns = [], inner = false }: { effects: Effect[]; indices?: number[]; set: (e: Effect[]) => void; compact?: boolean; columns?: Columns; /** Wirkungen einer laufenden Wirkung: darin keine zweite. */ inner?: boolean }) {
  const shown = indices ?? effects.map((_, i) => i);
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLSelectElement>(null);
  return (
    <>
      {shown.map((i) => (
        <EffectEditor key={i} effect={effects[i]!} columns={columns} set={(e) => set(effects.map((x, j) => (j === i ? e : x)))} remove={() => set(effects.filter((_, j) => j !== i))} />
      ))}
      {adding ? (
        <div className="ww-row">
          <select
            ref={addRef}
            autoFocus
            aria-label="Art der neuen Wirkung"
            defaultValue=""
            onChange={(e) => {
              const t = e.target.value as EffectType;
              if (t) set([...effects, retypeEffect({ t: 'note', text: '' }, t)]);
              setAdding(false);
            }}
            onBlur={() => setAdding(false)}
          >
            <option value="" disabled>
              Art der Wirkung …
            </option>
            {EFFECT_TYPES.filter((t) => !inner || t !== 'while').map((t) => (
              <option key={t} value={t}>
                {EFFECT_NAMES[t]}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <button type="button" className="ww-ghost" onClick={() => setAdding(true)}>
          <Plus size={13} /> {compact ? 'Wirkung' : 'Wirkung hinzufügen'}
        </button>
      )}
    </>
  );
}

function EffectEditor({ effect: e, set, remove, columns }: { effect: Effect; set: (e: Effect) => void; remove: () => void; columns: Columns }) {
  const withLevel = (n: number | null): Effect => {
    const { level: _old, ...rest } = e;
    return n && n > 1 ? ({ ...rest, level: n } as Effect) : (rest as Effect);
  };
  return (
    <div className="ww-row rb-effect">
      <Select<EffectType> label="Art der Wirkung" value={e.t} options={EFFECT_TYPES.map((t) => ({ key: t, label: EFFECT_NAMES[t] }))} onChange={(t) => set(retypeEffect(e, t))} />
      <EffectFields effect={e} set={set} columns={columns} />
      <span className="rb-label" title="Gezählt wie die Quelle: Klassenstufe bei Klassen, sonst Stufe der Figur">
        ab Stufe
      </span>
      <NumIn label="Ab Stufe" value={e.level} min={1} max={20} empty width={36} onCommit={(n) => set(withLevel(n))} />
      <Remove title="Wirkung entfernen" onClick={remove} />
    </div>
  );
}

type HealKind = 'none' | HealSpec['mode'];
type HealBonusKind = 'none' | 'classLevel' | 'ability' | 'number';
type PerUseKind = 'none' | 'number' | 'ability';

/** Heilwirkung einer Aktion: würfeln (Durchschnaufen), Vorrat an TP (Handauflegen), Vorrat an Würfeln. */
function HealFields({ heal, onChange }: { heal: HealSpec | undefined; onChange: (h: HealSpec | undefined) => void }) {
  const kind: HealKind = heal?.mode ?? 'none';
  return (
    <>
      <span className="rb-label">Heilt</span>
      <Select<HealKind>
        label="Heilwirkung"
        value={kind}
        options={[{ key: 'none', label: 'nicht' }, ...HEAL_MODES]}
        onChange={(k) => onChange(k === 'none' ? undefined : k === 'roll' ? { mode: 'roll', dice: '1W10', bonus: { classLevel: true } } : k === 'points' ? { mode: 'points' } : { mode: 'dice', sides: 6, perUse: { ability: 'cha' } })}
      />
      {heal?.mode === 'roll' && (() => {
        const b = heal.bonus;
        const bk: HealBonusKind = b === undefined ? 'none' : typeof b === 'number' ? 'number' : 'classLevel' in b ? 'classLevel' : 'ability';
        const withBonus = (bonus: typeof b): HealSpec => ({ mode: 'roll', dice: heal.dice, ...(bonus !== undefined ? { bonus } : {}), ...(heal.cost ? { cost: heal.cost } : {}) });
        return (
          <>
            <TextIn
              label="Würfel der Heilung"
              value={heal.dice}
              width={50}
              onCommit={(v) => {
                const m = /^\s*(\d{1,2})\s*[WwDd]\s*(\d{1,3})\s*$/.exec(v);
                if (m && Number(m[1]) >= 1 && Number(m[2]) >= 2) onChange({ ...heal, dice: `${Number(m[1])}W${Number(m[2])}` });
              }}
            />
            +
            <Select<HealBonusKind>
              label="Bonus der Heilung"
              value={bk}
              options={[{ key: 'none', label: 'nichts' }, { key: 'classLevel', label: 'Klassenstufe' }, { key: 'ability', label: 'Attributsmod.' }, { key: 'number', label: 'Zahl' }]}
              onChange={(k) => onChange(withBonus(k === 'none' ? undefined : k === 'classLevel' ? { classLevel: true } : k === 'ability' ? { ability: 'wis' } : 1))}
            />
            {typeof b === 'object' && 'ability' in b && <Select<AbilityKey> label="Attribut des Bonus" value={b.ability} options={ABILITY_OPTIONS} onChange={(ability) => onChange(withBonus({ ability }))} />}
            {typeof b === 'number' && <NumIn label="Bonus" value={b} min={1} max={50} width={36} onCommit={(n) => onChange(withBonus(n ?? 1))} />}
          </>
        );
      })()}
      {heal?.mode === 'points' && (
        <details className="rb-more">
          <summary>{heal.cure ? `${heal.cure.conditions.map((c) => CONDITION_TYPES.find((x) => x.key === c)?.label ?? c).join(', ')} entfernen für ${heal.cure.cost}` : 'Zustand entfernen: keiner'}</summary>
          <Chips
            label="Zustände, die der Vorrat entfernen kann"
            options={CONDITION_TYPES}
            value={heal.cure?.conditions ?? []}
            onChange={(v) => onChange(v.length ? { mode: 'points', cure: { conditions: v as typeof CONDITION_TYPES[number]['key'][], cost: heal.cure?.cost ?? 5 } } : { mode: 'points' })}
          />
          {heal.cure && (
            <>
              <span className="rb-label">kostet</span>
              <NumIn label="Kosten je Zustand" value={heal.cure.cost} min={1} max={100} width={36} onCommit={(n) => heal.cure && onChange({ mode: 'points', cure: { conditions: heal.cure.conditions, cost: n ?? 5 } })} />
            </>
          )}
        </details>
      )}
      {heal?.mode === 'dice' && (() => {
        const p = heal.perUse;
        const pk: PerUseKind = p === undefined ? 'none' : typeof p === 'number' ? 'number' : 'ability';
        const withPer = (perUse: typeof p): HealSpec => ({ mode: 'dice', sides: heal.sides, ...(perUse !== undefined ? { perUse } : {}) });
        return (
          <>
            W<NumIn label="Seiten der Würfel" value={heal.sides} min={2} max={100} width={36} onCommit={(n) => onChange({ ...heal, sides: n ?? 6 })} />
            <span className="rb-label">je Einsatz höchstens</span>
            <Select<PerUseKind>
              label="Würfel je Einsatz"
              value={pk}
              options={[{ key: 'none', label: 'beliebig' }, { key: 'number', label: 'Zahl' }, { key: 'ability', label: 'Attributsmod.' }]}
              onChange={(k) => onChange(withPer(k === 'none' ? undefined : k === 'number' ? 1 : { ability: 'cha' }))}
            />
            {typeof p === 'number' && <NumIn label="Würfel je Einsatz (Zahl)" value={p} min={1} max={50} width={36} onCommit={(n) => onChange(withPer(n ?? 1))} />}
            {typeof p === 'object' && <Select<AbilityKey> label="Attribut je Einsatz" value={p.ability} options={ABILITY_OPTIONS} onChange={(ability) => onChange(withPer({ ability }))} />}
          </>
        );
      })()}
    </>
  );
}

/** Art eines Summanden temporärer TP bzw. einer Heilung (Auswahl im Formular). */
type TermKind = 'number' | 'ability' | 'classLevel' | 'characterLevel' | 'pb' | 'abilityChoice';
const termKind = (t: HealTerm): TermKind =>
  typeof t === 'number' ? 'number' : 'ability' in t ? 'ability' : 'classLevel' in t ? 'classLevel' : 'characterLevel' in t ? 'characterLevel' : 'abilityChoice' in t ? 'abilityChoice' : 'pb';
const TERM_KINDS: readonly { key: TermKind; label: string }[] = [
  { key: 'number', label: 'Zahl' },
  { key: 'ability', label: 'Attributsmod.' },
  { key: 'classLevel', label: '× Klassenstufe' },
  { key: 'characterLevel', label: '× Charakterstufe' },
  { key: 'pb', label: 'Übungsbonus' },
];
const newTerm = (k: TermKind): HealTerm => (k === 'number' ? 1 : k === 'ability' ? { ability: 'wis' } : k === 'classLevel' ? { classLevel: 1 } : k === 'characterLevel' ? { characterLevel: 1 } : { pb: true });

/** Temporäre TP bzw. Heilung ('tempHp'/'healFrom'): Würfel, Spalte, Summanden, Mindestwert, Zähler, Aktionsart. */
function GainFields({ effect: e, set, columns }: { effect: Extract<Effect, { t: 'tempHp' | 'healFrom' }>; set: (e: Effect) => void; columns: Columns }) {
  // Optionales Feld setzen oder (leer) weglassen – nichts Unbekanntes geht verloren.
  const put = <K extends keyof GainSpec>(k: K, v: GainSpec[K] | undefined) => {
    const next = { ...e } as Record<string, unknown>;
    if (v === undefined || (Array.isArray(v) && v.length === 0)) delete next[k];
    else next[k] = v;
    set(next as Effect);
  };
  const bonus = e.bonus ?? [];
  const setTerm = (i: number, t: HealTerm | null) => put('bonus', t === null ? bonus.filter((_, j) => j !== i) : bonus.map((x, j) => (j === i ? t : x)));
  const cols = [{ key: '', label: '(keine Spalte)' }, ...columns.map((x) => ({ key: x.id, label: x.name })), ...(e.column && !columns.some((x) => x.id === e.column) ? [{ key: e.column, label: e.column }] : [])];
  return (
    <>
      {e.t === 'healFrom' && (
        <label className="rb-check" title="Einen eigenen Trefferwürfel ausgeben und würfeln (verbraucht ihn)">
          <input
            type="checkbox"
            checked={e.hitDie === true}
            onChange={(x) => {
              const next = { ...e } as Record<string, unknown>;
              if (x.target.checked) next['hitDie'] = true;
              else delete next['hitDie'];
              set(next as Effect);
            }}
          />{' '}
          Trefferwürfel ausgeben
        </label>
      )}
      {e.t === 'healFrom' && (
        <label className="rb-check" title="Heilt ein Ziel höchstens bis zur Hälfte seiner Höchst-TP">
          <input type="checkbox" checked={e.half === true} onChange={(x) => put('half', x.target.checked || undefined)} /> nur bis zur halben Höchst-TP
        </label>
      )}
      {e.t === 'healFrom' && <Check label="nur andere" on={e.others === true} set={(on) => set(on ? { ...e, others: true } : dropKey(e, 'others'))} />}
      <TextIn label="Name des Knopfes" value={e.label ?? ''} placeholder="(Titel des Merkmals)" width={120} onCommit={(v) => put('label', v.trim() || undefined)} />
      <Select<string> label="Wann" value={e.activation ?? ''} options={[{ key: '', label: 'Andere' }, ...ACTIVATIONS.filter((a) => a.key !== 'other')]} onChange={(k) => put('activation', k ? (k as Activation) : undefined)} />
      <span className="rb-label">Würfel</span>
      <TextIn
        label="Würfel"
        value={e.dice ?? ''}
        placeholder="z. B. 1W8"
        width={56}
        onCommit={(v) => {
          const m = /^\s*(\d{1,2})\s*[WwDd]\s*(\d{1,3})\s*$/.exec(v);
          if (v.trim() === '') put('dice', undefined);
          else if (m && Number(m[1]) >= 1 && Number(m[2]) >= 2) put('dice', `${Number(m[1])}W${Number(m[2])}`);
        }}
      />
      <span className="rb-label">Würfel aus Spalte</span>
      {columns.length || e.column ? (
        <Select<string> label="Spalte mit dem Würfel" value={e.column ?? ''} options={cols} onChange={(k) => put('column', k || undefined)} />
      ) : (
        <TextIn label="Kennung der Spalte" value={e.column ?? ''} placeholder="(keine)" width={100} onCommit={(v) => put('column', v.trim() || undefined)} />
      )}
      {e.column && (
        <>
          <span className="rb-label">× Würfe</span>
          <NumIn label="Würfe des Spaltenwürfels" value={e.rolls ?? 1} min={1} max={20} width={36} onCommit={(n) => put('rolls', n && n > 1 ? n : undefined)} />
        </>
      )}
      {bonus.map((t, i) => {
        const k = termKind(t);
        return (
          <span key={i} className="rb-chips">
            <span className="rb-label">+</span>
            {typeof t === 'number' && <NumIn label="Zahl" value={t} min={-100} max={100} width={36} onCommit={(n) => setTerm(i, n ? n : null)} />}
            {typeof t === 'object' && 'ability' in t && <Select<AbilityKey> label="Attribut" value={t.ability} options={ABILITY_OPTIONS} onChange={(ability) => setTerm(i, { ability })} />}
            {typeof t === 'object' && 'classLevel' in t && <NumIn label="Vielfaches der Klassenstufe" value={t.classLevel} min={1} max={10} width={32} onCommit={(n) => setTerm(i, { classLevel: n ?? 1 })} />}
            {typeof t === 'object' && 'characterLevel' in t && <NumIn label="Vielfaches der Charakterstufe" value={t.characterLevel} min={1} max={10} width={32} onCommit={(n) => setTerm(i, { characterLevel: n ?? 1 })} />}
            <Select<TermKind> label="Art des Summanden" value={k} options={k === 'abilityChoice' ? [...TERM_KINDS, { key: 'abilityChoice', label: `Mod. aus Wahl ${'abilityChoice' in (t as object) ? (t as { abilityChoice: string }).abilityChoice : ''}` }] : TERM_KINDS} onChange={(nk) => nk !== k && nk !== 'abilityChoice' && setTerm(i, newTerm(nk))} />
            <button type="button" className="rb-chip" aria-label="Summand entfernen" onClick={() => setTerm(i, null)}>
              ×
            </button>
          </span>
        );
      })}
      <button type="button" className="rb-chip" onClick={() => put('bonus', [...bonus, newTerm('ability')])}>
        + Summand
      </button>
      <span className="rb-label">mindestens</span>
      <NumIn label="Mindestens" value={e.min} min={1} max={100} empty width={36} onCommit={(n) => put('min', n ?? undefined)} />
      <span className="rb-label">Nutzungen (Kennung)</span>
      <TextIn label="Kennung der Nutzungen" value={e.uses ?? ''} placeholder="(keine)" width={80} onCommit={(v) => put('uses', /^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) ? v.trim() : undefined)} />
      {e.uses && (
        <>
          <span className="rb-label">je Einsatz</span>
          <NumIn label="Verbrauch je Einsatz" value={e.cost ?? 1} min={1} max={100} width={36} onCommit={(n) => put('cost', n && n > 1 ? n : undefined)} />
        </>
      )}
    </>
  );
}

/** Art der Anzahl begrenzter Nutzungen (Auswahl im Formular). */
type UsesCountKind = 'number' | 'column' | 'ability' | 'pb' | 'perLevel';
const usesCountKind = (c: UsesCount): UsesCountKind => (typeof c === 'number' ? 'number' : 'column' in c ? 'column' : 'ability' in c ? 'ability' : 'perLevel' in c ? 'perLevel' : 'pb');

/** Vielfaches und fester Zuschlag einer Anzahl nach Attribut oder Übungsbonus. */
function ScaleIn<T extends CountScale>({ count, set }: { count: T; set: (c: T) => void }) {
  const put = (key: keyof CountScale, n: number | null) => {
    const { [key]: _old, ...rest } = count;
    set((n ? { ...rest, [key]: n } : rest) as T);
  };
  const times = [0.5, 1, 2, 3, 4, 5];
  return (
    <>
      <Select label="Wie oft" value={String(count.times ?? 1)} options={[...new Set([...times, count.times ?? 1])].map((n) => ({ key: String(n), label: n === 0.5 ? 'halb' : `× ${n}` }))} onChange={(v) => put('times', Number(v) === 1 ? null : Number(v))} />
      <span className="rb-label">dazu</span>
      <NumIn label="Dazu (fest)" value={count.plus} min={0} max={50} empty width={36} onCommit={(n) => put('plus', n)} />
    </>
  );
}

function EffectFields({ effect: e, set, columns }: { effect: Effect; set: (e: Effect) => void; columns: Columns }) {
  const keep = (x: Effect): Effect => (e.level ? ({ ...x, level: e.level } as Effect) : x);
  switch (e.t) {
    case 'prof':
      return (
        <>
          <Select<ProfKind> label="Übung in" value={e.what} options={PROF_KINDS.map((k) => ({ key: k, label: PROF_KIND_NAMES[k] }))} onChange={(what) => set({ ...e, what, ids: [] })} />
          {e.what === 'tool' ? (
            <ToolsPick value={e.ids} onChange={(ids) => set({ ...e, ids })} />
          ) : e.what === 'language' ? (
            <details className="rb-more">
              <summary>{e.ids.length ? e.ids.map((l) => LANGUAGES.find((x) => x.key === l)?.label ?? l).join(', ') : 'keine'}</summary>
              <Chips label="Sprachen" options={profOptions('language')} value={e.ids} onChange={(ids) => set({ ...e, ids })} />
              <AddOwn placeholder="+ eigene Sprache" add={(v) => set({ ...e, ids: [...e.ids, v] })} />
            </details>
          ) : e.what === 'weapon' ? (
            <>
              <Chips label="Waffen" options={WEAPON_CATEGORIES} value={e.ids.filter((i) => WEAPON_CATEGORIES.some((c) => c.key === i))} onChange={(v) => set({ ...e, ids: [...v, ...e.ids.filter((i) => !WEAPON_CATEGORIES.some((c) => c.key === i))] })} />
              <PageList label="Einzelne Waffe" values={e.ids.filter((i) => !WEAPON_CATEGORIES.some((c) => c.key === i))} filter={inArea('items')} onChange={(v) => set({ ...e, ids: [...e.ids.filter((i) => WEAPON_CATEGORIES.some((c) => c.key === i)), ...v] })} />
            </>
          ) : (
            <Chips label={PROF_KIND_NAMES[e.what]} options={profOptions(e.what).map((o) => (e.what === 'save' ? { key: o.key, label: ABILITY_OPTIONS.find((a) => a.key === o.key)?.label ?? o.label } : o))} value={e.ids} onChange={(ids) => set({ ...e, ids })} />
          )}
        </>
      );
    case 'expertise':
      return <Chips label="Expertise" options={SKILL_OPTIONS} value={e.skills} onChange={(skills) => set({ ...e, skills })} />;
    case 'ability':
      return (
        <>
          <Select<AbilityKey> label="Attribut" value={e.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ...e, ability })} />+
          <NumIn label="Erhöhung" value={e.amount} min={1} max={10} width={36} onCommit={(n) => set({ ...e, amount: n ?? 1 })} />
          <span className="rb-label">bis höchstens</span>
          <NumIn label="Obergrenze" value={e.max} min={1} max={30} empty width={36} onCommit={(n) => set(n ? { ...e, max: n } : { t: 'ability', ability: e.ability, amount: e.amount, ...(e.level ? { level: e.level } : {}) })} />
        </>
      );
    case 'acBase':
      return (
        <>
          RK
          <NumIn label="Grund-RK" value={e.base} min={0} max={30} width={36} onCommit={(n) => set({ ...e, base: n ?? 10 })} />+
          <Chips label="Attribute der RK" options={ABILITY_OPTIONS} value={e.abilities} onChange={(v) => set({ ...e, abilities: v as AbilityKey[] })} />
          <label className="rb-check">
            <input type="checkbox" checked={e.shield} onChange={(x) => set({ ...e, shield: x.target.checked })} /> Schild zählt
          </label>
        </>
      );
    case 'acBonus':
      return (
        <>
          +<NumIn label="RK-Bonus" value={e.amount} min={1} max={10} width={36} onCommit={(n) => set({ ...e, amount: n ?? 1 })} />
          <label className="rb-check">
            <input
              type="checkbox"
              checked={e.armored === true}
              onChange={(x) => set(x.target.checked ? { ...e, armored: true } : { t: 'acBonus', amount: e.amount, ...(e.level ? { level: e.level } : {}) })}
            />{' '}
            nur mit Rüstung
          </label>
        </>
      );
    case 'acBonusUnarmored':
      return (
        <>
          +<NumIn label="RK-Bonus ohne Rüstung" value={e.amount} min={1} max={10} width={36} onCommit={(n) => set({ ...e, amount: n ?? 1 })} />
          <span className="rb-label">ohne Rüstung</span>
          <label className="rb-check">
            <input
              type="checkbox"
              checked={e.shieldOk === true}
              onChange={(x) => set(x.target.checked ? { ...e, shieldOk: true } : { t: 'acBonusUnarmored', amount: e.amount, ...(e.level ? { level: e.level } : {}) })}
            />{' '}
            auch mit Schild
          </label>
        </>
      );
    case 'speed':
      return (
        <>
          <Select label="Art der Bewegung" value={e.mode} options={SPEED_MODES} onChange={(mode) => set({ ...e, mode })} />
          <Select label="Setzen oder dazuzählen" value={e.op} options={[{ key: 'set', label: 'auf' }, { key: 'add', label: 'plus' }]} onChange={(op) => set({ ...e, op })} />
          <NumIn label="Meter" value={e.meters} meters onCommit={(n) => n !== null && set({ ...e, meters: n })} /> m
        </>
      );
    case 'speedEqual':
      return (
        <>
          <Select label="Art der Bewegung" value={e.mode} options={SPEED_EQUAL_MODES} onChange={(mode) => set({ ...e, mode })} />
          gleich
          <Select label="Wie schnell" value={String(e.factor)} options={[{ key: '1', label: 'Gehbewegung' }, { key: '2', label: 'doppelter Gehbewegung' }]} onChange={(f) => set({ ...e, factor: f === '2' ? 2 : 1 })} />
        </>
      );
    case 'sense':
      return (
        <>
          <Select label="Sinn" value={e.sense} options={SENSES} onChange={(sense) => set({ ...e, sense })} />
          <NumIn label="Reichweite" value={e.meters} meters onCommit={(n) => n !== null && set({ ...e, meters: n })} /> m
        </>
      );
    case 'resist':
      return (
        <>
          <Chips label="Schadensarten" options={DAMAGE_TYPES} value={e.damage} onChange={(v) => set({ ...e, damage: v as typeof e.damage })} />
          <Select
            label="Art der Verteidigung"
            value={e.vulnerable ? 'vulnerable' : e.immune ? 'immune' : 'resist'}
            options={[{ key: 'resist', label: 'Resistenz' }, { key: 'immune', label: 'Immunität' }, { key: 'vulnerable', label: 'Anfälligkeit' }]}
            onChange={(k) => set(keep({ t: 'resist', damage: e.damage, ...(k === 'immune' ? { immune: true as const } : k === 'vulnerable' ? { vulnerable: true as const } : {}) }))}
          />
        </>
      );
    case 'conditionImmune':
      return <Chips label="Zustände" options={CONDITION_TYPES} value={e.conditions} onChange={(v) => set({ ...e, conditions: v as typeof e.conditions })} />;
    case 'uses': {
      const kind = usesCountKind(e.count);
      const cols = [...columns.filter((x) => !x.text).map((x) => ({ key: x.id, label: x.name })), ...(typeof e.count !== 'number' && 'column' in e.count && !columns.some((x) => typeof e.count !== 'number' && 'column' in e.count && x.id === e.count.column) ? [{ key: e.count.column, label: e.count.column }] : [])];
      return (
        <>
          <TextIn label="Name der Nutzung" value={e.label ?? ''} placeholder="Name (sonst der der Fähigkeit)" width={150} onCommit={(v) => set(keep(v.trim() ? { ...e, label: v.trim() } : { t: 'uses', id: e.id, count: e.count, rest: e.rest, ...(e.shortRegain ? { shortRegain: e.shortRegain } : {}), ...(e.regain ? { regain: e.regain } : {}) }))} />
          <Select<UsesCountKind>
            label="Anzahl nach"
            value={kind}
            options={[{ key: 'number', label: 'Zahl' }, ...(cols.length ? [{ key: 'column' as const, label: 'Spalte' }] : []), { key: 'ability', label: 'Attributsmod.' }, { key: 'pb', label: 'Übungsbonus' }, { key: 'perLevel', label: '× Klassenstufe' }]}
            onChange={(k) => set({ ...e, count: k === 'number' ? 1 : k === 'column' ? { column: cols[0]?.key ?? '' } : k === 'ability' ? { ability: 'cha' } : k === 'perLevel' ? { perLevel: 5 } : { pb: true } })}
          />
          {typeof e.count === 'number' && <NumIn label="Anzahl" value={e.count} min={0} max={50} width={36} onCommit={(n) => set({ ...e, count: n ?? 1 })} />}
          {typeof e.count !== 'number' && 'column' in e.count && <Select label="Spalte" value={e.count.column} options={cols} onChange={(column) => set({ ...e, count: { column } })} />}
          {typeof e.count !== 'number' && 'perLevel' in e.count && (
            <>
              <NumIn label="Je Klassenstufe" value={e.count.perLevel} min={1} max={20} width={36} onCommit={(n) => typeof e.count !== 'number' && 'perLevel' in e.count && set({ ...e, count: e.count.plus ? { perLevel: n ?? 5, plus: e.count.plus } : { perLevel: n ?? 5 } })} />
              <span className="rb-label">dazu</span>
              <NumIn label="Dazu (fest)" value={e.count.plus} min={0} max={50} empty width={36} onCommit={(n) => typeof e.count !== 'number' && 'perLevel' in e.count && set({ ...e, count: n ? { perLevel: e.count.perLevel, plus: n } : { perLevel: e.count.perLevel } })} />
            </>
          )}
          {typeof e.count !== 'number' && 'ability' in e.count && <Select<AbilityKey> label="Attribut" value={e.count.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ...e, count: { ...e.count as CountScale, ability } })} />}
          {typeof e.count !== 'number' && ('ability' in e.count || 'pb' in e.count) && <ScaleIn count={e.count} set={(count) => set({ ...e, count })} />}
          <span className="rb-label">/</span>
          <Select label="Zurück nach" value={e.rest} options={RESTS} onChange={(rest) => set({ ...e, rest })} />
          {e.rest === 'long' && (
            <>
              <span className="rb-label">Kurze Rast gibt zurück</span>
              <NumIn label="Zurück nach Kurzer Rast" value={e.shortRegain} min={1} max={20} empty width={36} onCommit={(n) => set(keep(n ? { ...e, shortRegain: n } : { t: 'uses', id: e.id, count: e.count, rest: e.rest, ...(e.label ? { label: e.label } : {}), ...(e.regain ? { regain: e.regain } : {}) }))} />
            </>
          )}
          <span className="rb-label" title="Nur angezeigt – am Tisch gewürfelt">zurück</span>
          <TextIn label="Wie viele zurückkommen" value={e.regain ?? ''} placeholder="z. B. 1W6+1" width={70} onCommit={(v) => set(keep(v.trim() ? { ...e, regain: v.trim() } : { t: 'uses', id: e.id, count: e.count, rest: e.rest, ...(e.label ? { label: e.label } : {}), ...(e.shortRegain ? { shortRegain: e.shortRegain } : {}) }))} />
          <span className="rb-label" title="Wird gespeichert – nie ändern, sonst gehen die verbrauchten Nutzungen verloren">Kennung</span>
          <TextIn label="Kennung der Nutzung" value={e.id} width={80} onCommit={(v) => /^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) && set({ ...e, id: v.trim() })} />
        </>
      );
    }
    case 'action': {
      // Nutzungen und Heilwirkung bleiben erhalten, wenn das jeweils andere geändert wird.
      const action = (uses: string | undefined, heal: HealSpec | undefined): Effect => keep({ t: 'action', activation: e.activation, ...(uses ? { uses } : {}), ...(heal ? { heal } : {}) });
      return (
        <>
          <Select label="Wann" value={e.activation} options={ACTIVATIONS} onChange={(activation) => set({ ...e, activation })} />
          <span className="rb-label">Nutzungen (Kennung)</span>
          <TextIn label="Kennung der Nutzungen" value={e.uses ?? ''} placeholder="(keine)" width={80} onCommit={(v) => set(action(/^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) ? v.trim() : undefined, e.heal))} />
          <HealFields heal={e.heal} onChange={(h) => set(action(e.uses, h))} />
        </>
      );
    }
    case 'saveNote':
      return (
        <>
          <label className="rb-check">
            <input type="checkbox" checked={e.abilities === 'all'} onChange={(x) => set({ ...e, abilities: x.target.checked ? 'all' : [] })} /> alle
          </label>
          {e.abilities !== 'all' && <Chips label="Rettungswürfe" options={ABILITY_OPTIONS} value={e.abilities} onChange={(v) => set({ ...e, abilities: v as AbilityKey[] })} />}
          <TextIn label="Hinweis" value={e.text} placeholder="z. B. „Vorteil gegen Wirkungen, die du siehst“" width={260} onCommit={(text) => set({ ...e, text: text.trim() })} />
        </>
      );
    case 'attack':
      return (
        <>
          <TextIn label="Name des Angriffs" value={e.name} placeholder="Name, z. B. „Klauen“" width={120} onCommit={(name) => set({ ...e, name: name.trim() })} />
          <Select<string>
            label="Attribut"
            value={e.ability}
            options={[{ key: 'best', label: 'Stä oder Ges' }, ...ABILITY_OPTIONS]}
            onChange={(v) => set({ ...e, ability: v === 'best' ? 'best' : (v as AbilityKey) })}
          />
          <TextIn label="Schaden" value={e.damage} placeholder="1W6 Hieb" width={90} onCommit={(damage) => set({ ...e, damage: damage.trim() })} />
          <TextIn label="Reichweite" value={e.range} placeholder="1,5 m" width={60} onCommit={(range) => set({ ...e, range: range.trim() })} />
        </>
      );
    case 'extraAttack':
      return (
        <>
          <NumIn label="Angriffe je Aktion" value={e.count} min={1} max={8} width={36} onCommit={(n) => set({ ...e, count: n ?? 2 })} /> Angriffe je Aktion
        </>
      );
    case 'initiative': {
      const a = e.amount;
      const kind: 'number' | 'pb' | 'ability' = typeof a === 'number' ? 'number' : 'ability' in a ? 'ability' : 'pb';
      const to = (x: BonusAmount): void => set({ ...e, amount: x });
      return (
        <>
          Initiative +
          <Select<'number' | 'pb' | 'ability'>
            label="Bonus nach"
            value={kind}
            options={[{ key: 'pb', label: 'Übungsbonus' }, { key: 'number', label: 'Zahl' }, { key: 'ability', label: 'Attributsmod.' }]}
            onChange={(k) => to(k === 'number' ? 1 : k === 'ability' ? { ability: 'wis' } : { pb: true })}
          />
          {typeof a === 'number' && <NumIn label="Bonus" value={a} min={-10} max={20} width={36} onCommit={(n) => to(n ?? 1)} />}
          {typeof a !== 'number' && 'ability' in a && <Select<AbilityKey> label="Attribut" value={a.ability} options={ABILITY_OPTIONS} onChange={(ability) => to({ ability })} />}
        </>
      );
    }
    case 'weaponBonus':
      return (
        <>
          +<NumIn label="Bonus" value={e.amount} min={-10} max={20} width={36} onCommit={(n) => set({ ...e, amount: n ?? 1 })} /> auf
          <Select label="Wurf" value={e.to} options={[{ key: 'attack', label: 'Angriffswürfe' }, { key: 'damage', label: 'Schadenswürfe' }]} onChange={(to) => set({ ...e, to })} />
          mit
          <Select label="Waffen" value={e.weapons} options={WEAPON_GROUPS} onChange={(weapons) => set({ ...e, weapons })} />
        </>
      );
    case 'restGain':
      return (
        <>
          <Select label="Was" value={e.what} options={REST_GAINS} onChange={(what) => set({ ...e, what })} />
          nach
          <Select label="Rast" value={e.rest} options={RESTS} onChange={(rest) => set({ ...e, rest })} />
        </>
      );
    case 'spell':
      return (
        <>
          <PagePick label="Zauber" value={e.spell || undefined} filter={inArea('spells')} placeholder="Zauber suchen …" onChange={(id) => set({ ...e, spell: id ?? '' })} />
          <Select label="Art" value={e.mode} options={[{ key: 'prepared', label: 'immer vorbereitet' }, { key: 'known', label: 'bekannt' }]} onChange={(mode) => set({ ...e, mode })} />
          <Select
            label="Zauberattribut"
            value={e.ability ?? ''}
            options={[{ key: '', label: e.abilityChoice ? 'aus der Attributswahl' : 'Attribut der Klasse' }, ...ABILITY_OPTIONS]}
            onChange={(v) => {
              const { ability: _old, ...rest } = e;
              set(v === '' ? rest : { ...rest, ability: v as AbilityKey });
            }}
          />
          <TextIn
            label="Kennung der Attributswahl"
            value={e.abilityChoice ?? ''}
            placeholder="Attribut aus Wahl (Kennung)"
            width={120}
            onCommit={(v) => {
              const { abilityChoice: _old, ...rest } = e;
              set(/^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) ? { ...rest, abilityChoice: v.trim() } : rest);
            }}
          />
        </>
      );
    case 'hpPerLevel':
      return (
        <>
          +<NumIn label="TP je Stufe" value={e.amount} min={1} max={10} width={36} onCommit={(n) => set({ ...e, amount: n ?? 1 })} /> TP je Stufe
        </>
      );
    case 'mastery':
      return <PageList label="Waffe" values={e.weapons} filter={inArea('items')} onChange={(weapons) => set({ ...e, weapons })} />;
    case 'grant':
      return (
        <>
          <PagePick label="Gewährte Seite" value={e.page || undefined} placeholder="Talent, Fähigkeit …" onChange={(id) => set({ ...e, page: id ?? '' })} />
          {e.page && (
            <>
              <span className="rb-label">Zauberliste von</span>
              <PagePick
                label="Klasse der Zauberliste"
                value={e.param}
                placeholder="(wenn nötig)"
                onChange={(id) => set(id ? { ...e, param: id } : { t: 'grant', page: e.page, ...(e.level ? { level: e.level } : {}) })}
              />
            </>
          )}
        </>
      );
    case 'saveBonus':
      return (
        <>
          <label className="rb-check">
            <input type="checkbox" checked={e.abilities === 'all'} onChange={(x) => set({ ...e, abilities: x.target.checked ? 'all' : [] })} /> alle
          </label>
          {e.abilities !== 'all' && <Chips label="Rettungswürfe" options={ABILITY_OPTIONS} value={e.abilities} onChange={(v) => set({ ...e, abilities: v as AbilityKey[] })} />}
          +<NumIn label="Bonus auf Rettungswürfe" value={e.amount} min={1} max={10} width={36} onCommit={(n) => set({ ...e, amount: n ?? 1 })} />
        </>
      );
    case 'abilitySet':
      return (
        <>
          <Select<AbilityKey> label="Attribut" value={e.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ...e, ability })} />
          <span className="rb-label">wird</span>
          <NumIn label="Wert" value={e.score} min={1} max={30} width={36} onCommit={(n) => set({ ...e, score: n ?? 19 })} />
          <small className="stats-note">höhere Werte bleiben</small>
        </>
      );
    case 'spellDc':
      return (
        <>
          <PagePick label="Zauber" value={e.spell || undefined} filter={inArea('spells')} placeholder="Zauber suchen …" onChange={(id) => set({ ...e, spell: id ?? '' })} />
          <span className="rb-label">SG</span>
          <NumIn
            label="Feste Rettungswurf-SG"
            empty
            value={e.dc ?? null}
            min={1}
            max={40}
            width={36}
            onCommit={(n) => {
              const { dc: _old, ...rest } = e;
              set(n === null ? rest : { ...rest, dc: n });
            }}
          />
          <span className="rb-label">Angriff +</span>
          <NumIn
            label="Fester Zauberangriffsbonus"
            empty
            value={e.attack ?? null}
            min={0}
            max={30}
            width={36}
            onCommit={(n) => {
              const { attack: _old, ...rest } = e;
              set(n === null ? rest : { ...rest, attack: n });
            }}
          />
        </>
      );
    case 'itemWeapon':
      return (
        <>
          <span className="rb-label">Angriff +</span>
          <NumIn label="Bonus auf Angriffswürfe" value={e.attack} min={0} max={10} width={36} onCommit={(n) => set({ ...e, attack: n ?? 0 })} />
          <span className="rb-label">Schaden +</span>
          <NumIn label="Bonus auf Schadenswürfe" value={e.damage} min={0} max={10} width={36} onCommit={(n) => set({ ...e, damage: n ?? 0 })} />
        </>
      );
    case 'columnValue': {
      const cols = [...columns.map((x) => ({ key: x.id, label: x.name })), ...(e.column && !columns.some((x) => x.id === e.column) ? [{ key: e.column, label: e.column }] : [])];
      return (
        <>
          <TextIn label="Beschriftung" value={e.label} placeholder="z. B. Schadensbonus" width={150} onCommit={(v) => set({ ...e, label: v.trim() })} />
          <span className="rb-label">aus Spalte</span>
          {cols.length ? (
            <Select label="Spalte der Klassentabelle" value={e.column || (cols[0]?.key ?? '')} options={cols} onChange={(column) => set({ ...e, column })} />
          ) : (
            <TextIn label="Kennung der Spalte" value={e.column} placeholder="Stufen-Block fehlt – Kennung" width={150} onCommit={(v) => set({ ...e, column: v.trim() })} />
          )}
          <span className="rb-label" title="Die Zahl der Zelle ist eine Anzahl Würfel (Raserei: +2 → 2W6)">als Würfel W</span>
          <NumIn label="Würfelseiten" value={e.die} min={2} max={100} empty width={36} onCommit={(n) => set(keep(n ? { ...e, die: n } : { t: 'columnValue', column: e.column, label: e.label, ...(e.spend ? { spend: e.spend } : {}) }))} />
          <TextIn label="Würfeln verbraucht (Kennung der Nutzung)" value={e.spend ?? ''} placeholder="Würfeln verbraucht …" width={130} onCommit={(v) => set(isId(v) ? { ...e, spend: v.trim() } : dropKey(e, 'spend'))} />
        </>
      );
    }
    case 'saveDc': {
      const by = e.abilityChoice ? 'choice' : e.ability ?? 'spell';
      return (
        <>
          <span className="rb-label">SG 8 +</span>
          <Select<string>
            label="Attribut des SG"
            value={by}
            options={[{ key: 'spell', label: 'Zauber-SG' }, ...ABILITY_OPTIONS, ...(e.abilityChoice ? [{ key: 'choice', label: `Attribut aus Wahl ${e.abilityChoice}` }] : [])]}
            onChange={(k) => k !== 'choice' && set(keep({ t: 'saveDc', ability: k as AbilityKey | 'spell', ...(e.save ? { save: e.save } : {}) }))}
          />
          <span className="rb-label">+ ÜB · Rettungswurf</span>
          <Select<string>
            label="Rettungswurf des Ziels"
            value={e.save ?? ''}
            options={[{ key: '', label: '–' }, ...ABILITY_OPTIONS]}
            onChange={(k) => set(keep(k ? { ...e, save: k as AbilityKey } : { t: 'saveDc', ...(e.ability ? { ability: e.ability } : {}), ...(e.abilityChoice ? { abilityChoice: e.abilityChoice } : {}) }))}
          />
        </>
      );
    }
    case 'tempHp':
    case 'healFrom':
      return <GainFields effect={e} set={set} columns={columns} />;
    case 'attackStyle':
      return (
        <>
          <Select label="Waffen" value={e.weapons} options={STYLE_WEAPONS} onChange={(weapons) => set({ ...e, weapons })} />
          {e.weapons === 'choice' && <TextIn label="Kennung der Waffenwahl" value={e.choice ?? ''} placeholder="Waffenwahl (Kennung)" width={130} onCommit={(v) => set(isId(v) ? { ...e, choice: v.trim() } : dropKey(e, 'choice'))} />}
          <Check label="waffenlos" on={e.unarmed === true} set={(on) => set(on ? { ...e, unarmed: true } : dropKey(e, 'unarmed'))} />
          <span className="rb-label">auch mit</span>
          <Chips label="Attribute" options={ABILITY_OPTIONS} value={e.abilities} onChange={(v) => set({ ...e, abilities: v as AbilityKey[] })} />
          <DiceFields value={e} set={(x) => set({ ...dropKey(dropKey(e, 'dice'), 'column'), ...x })} columns={columns} />
          <Check label="nur ohne Rüstung und Schild" on={e.unarmored === true} set={(on) => set(on ? { ...e, unarmored: true } : dropKey(e, 'unarmored'))} />
          {e.weapons === 'choice' && <Check label="wird beschworen (auch ohne Gegenstand)" on={e.conjured === true} set={(on) => set(on ? { ...e, conjured: true } : dropKey(e, 'conjured'))} />}
        </>
      );
    case 'extraDamage':
      return (
        <>
          <TextIn label="Name" value={e.label ?? ''} placeholder="Name (sonst Titel)" width={130} onCommit={(v) => set(v.trim() ? { ...e, label: v.trim() } : dropKey(e, 'label'))} />
          <DiceFields value={e} set={(x) => set({ ...dropKey(dropKey(e, 'dice'), 'column'), ...x })} columns={columns} />
          {e.column && <NumIn label="Würfelseiten (Zahl der Spalte = Anzahl Würfel)" value={e.die} min={2} max={100} empty width={36} onCommit={(n) => set(n ? { ...e, die: n } : dropKey(e, 'die'))} />}
          <AmountFields value={e.amount} set={(a) => set(a === null ? dropKey(e, 'amount') : { ...e, amount: a })} />
          <span className="rb-label">Schadensart (keine gewählt = wie der Angriff)</span>
          <Chips label="Schadensarten (keine = wie der Angriff)" options={DAMAGE_TYPES} value={e.damage ?? []} onChange={(v) => set(v.length ? { ...e, damage: v as DamageType[] } : dropKey(e, 'damage'))} />
          <Select label="Bei welchen Angriffen" value={e.on} options={ATTACK_GROUPS} onChange={(on) => set({ ...e, on })} />
          <PageList label="Nur diese Waffen" values={e.weapons ?? []} filter={inArea('items')} onChange={(v) => set(v.length ? { ...e, weapons: v } : dropKey(e, 'weapons'))} />
          <TextIn label="Bedingung" value={e.note ?? ''} placeholder="leer = immer; z. B. „einmal pro Zug“" width={220} onCommit={(v) => set(v.trim() ? { ...e, note: v.trim() } : dropKey(e, 'note'))} />
          <TextIn label="Schadensart aus Wahl (Kennung)" value={e.damageChoice ?? ''} placeholder="Schadensart aus Wahl …" width={130} onCommit={(v) => set(isId(v) ? { ...e, damageChoice: v.trim() } : dropKey(e, 'damageChoice'))} />
        </>
      );
    case 'critRange':
      return (
        <>
          <NumIn label="Kritisch ab" value={e.from} min={2} max={20} width={36} onCommit={(n) => set({ ...e, from: n ?? 19 })} /> auf dem W20 (Waffen und waffenlos)
        </>
      );
    case 'damageFloor':
      return (
        <>
          <NumIn label="Mindestwurf" value={e.min} min={2} max={12} width={36} onCommit={(n) => set({ ...e, min: n ?? 3 })} /> je Schadenswürfel einer zweihändig geführten Nahkampfwaffe
        </>
      );
    case 'spellBonus':
      return (
        <>
          <Select label="Worauf" value={e.to} options={SPELL_BONUS_TARGETS} onChange={(to) => set({ ...e, to })} />
          <AmountFields value={e.amount} set={(a) => set(a === null ? dropKey(e, 'amount') : { ...e, amount: a })} />
          {e.to === 'heal' && <Check label="+ Grad des Platzes" on={e.perGrade === true} set={(on) => set(on ? { ...e, perGrade: true } : dropKey(e, 'perGrade'))} />}
          {e.to === 'heal' && <Check label="Würfel zählen ihr Höchstes" on={e.max === true} set={(on) => set(on ? { ...e, max: true } : dropKey(e, 'max'))} />}
          {e.to === 'heal' && e.max && <TextIn label="Auch bei Heilung aus diesem Vorrat (Kennung)" value={e.uses ?? ''} placeholder="auch bei Heilung aus Vorrat …" width={160} onCommit={(v) => set(isId(v) ? { ...e, uses: v.trim() } : dropKey(e, 'uses'))} />}
          <Check label="nur Zaubertricks" on={e.cantrips === true} set={(on) => set(on ? { ...e, cantrips: true } : dropKey(e, 'cantrips'))} />
          <Check label="nur Zauber dieser Klasse" on={e.classOnly === true} set={(on) => set(on ? { ...e, classOnly: true } : dropKey(e, 'classOnly'))} />
          <Select label="Schule" value={e.school ?? ''} options={[{ key: '', label: 'alle Schulen' }, ...SPELL_SCHOOLS]} onChange={(v) => set(v ? { ...e, school: v } : dropKey(e, 'school'))} />
          {e.to === 'damage' && <span className="rb-label">Nur bei Schadensart (keine gewählt = jede)</span>}
          {e.to === 'damage' && <Chips label="Nur diese Schadensarten" options={DAMAGE_TYPES} value={e.damage ?? []} onChange={(v) => set(v.length ? { ...e, damage: v as DamageType[] } : dropKey(e, 'damage'))} />}
          <TextIn label="Nur Gewählte aus Zauberwahl (Kennung)" value={e.choice ?? ''} placeholder="Zauberwahl (Kennung)" width={120} onCommit={(v) => set(isId(v) ? { ...e, choice: v.trim() } : dropKey(e, 'choice'))} />
          <TextIn label="Bedingung" value={e.note ?? ''} placeholder="leer = immer, sonst nur Hinweis" width={200} onCommit={(v) => set(v.trim() ? { ...e, note: v.trim() } : dropKey(e, 'note'))} />
        </>
      );
    case 'spellCast':
      return (
        <>
          <PagePick label="Zauber" value={e.spell || undefined} filter={inArea('spells')} placeholder="Zauber suchen …" onChange={(id) => set(id ? { ...e, spell: id } : dropKey(e, 'spell'))} />
          <TextIn label="oder Zauberwahl (Kennung)" value={e.choice ?? ''} placeholder="oder Wahl (Kennung)" width={120} onCommit={(v) => set(isId(v) ? { ...e, choice: v.trim() } : dropKey(e, 'choice'))} />
          <Check label="alle stets vorbereiteten" on={e.all === true} set={(on) => set(on ? { ...e, all: true } : dropKey(e, 'all'))} />
          <span className="rb-label">Nutzung</span>
          <TextIn label="Kennung der Nutzung" value={e.uses ?? ''} placeholder="leer = beliebig oft" width={110} onCommit={(v) => set(isId(v) ? { ...e, uses: v.trim() } : dropKey(e, 'uses'))} />
          {e.uses && <NumIn label="Kostet so viele Nutzungen" value={e.cost ?? 1} min={0} max={100} width={36} onCommit={(n) => set(n === null || n === 1 ? dropKey(e, 'cost') : { ...e, cost: n })} />}
          <span className="rb-label">Grad</span>
          <NumIn label="Grad, mit dem er wirkt" value={e.grade} min={1} max={9} empty width={36} onCommit={(n) => set(n ? { ...e, grade: n } : dropKey(e, 'grade'))} />
          <TextIn label="Zusatz" value={e.note ?? ''} placeholder="z. B. nur auf dich" width={120} onCommit={(v) => set(v.trim() ? { ...e, note: v.trim() } : dropKey(e, 'note'))} />
        </>
      );
    case 'speedUnarmored':
      return (
        <>
          +<NumIn label="Meter" value={e.meters} meters onCommit={(n) => n !== null && set({ ...e, meters: n })} /> m
          <Select label="Wann" value={e.armor} options={[{ key: 'none', label: 'ohne Rüstung und Schild' }, { key: 'light', label: 'ohne schwere Rüstung' }]} onChange={(armor) => set({ ...e, armor })} />
        </>
      );
    case 'senseAdd':
      return (
        <>
          <Select label="Sinn" value={e.sense} options={SENSES} onChange={(sense) => set({ ...e, sense })} />
          +<NumIn label="Meter weiter" value={e.meters} meters onCommit={(n) => n !== null && set({ ...e, meters: n })} /> m, wenn schon vorhanden
        </>
      );
    case 'attunement':
      return (
        <>
          bis zu <NumIn label="Einstimmungen" value={e.max} min={1} max={20} width={36} onCommit={(n) => set({ ...e, max: n ?? 4 })} /> Gegenstände
        </>
      );
    case 'weaponTraits':
      return (
        <>
          <TextIn label="Weitere Eigenschaften" value={e.properties ?? ''} placeholder="z. B. Finesse" width={200} onCommit={(v) => set(v.trim() ? { ...e, properties: v.trim() } : dropKey(e, 'properties'))} />
          <Select label="Schadensart" value={e.damage ?? ''} options={[{ key: '', label: 'Schaden wie die Grundwaffe' }, ...DAMAGE_TYPES]} onChange={(v) => set(v ? { ...e, damage: v as DamageType } : dropKey(e, 'damage'))} />
        </>
      );
    case 'while':
      return (
        <>
          <TextIn label="Name" value={e.label ?? ''} placeholder="Name (sonst Titel)" width={130} onCommit={(v) => set(v.trim() ? { ...e, label: v.trim() } : dropKey(e, 'label'))} />
          <span className="rb-label">Dauer</span>
          <NumIn label="Dauer in Minuten" value={e.minutes} min={1} max={100000} empty width={52} onCommit={(n) => set(n ? { ...e, minutes: n } : dropKey(e, 'minutes'))} /> Minuten
          <Select label="Endet" value={e.until ?? ''} options={[{ key: '', label: 'nach der Dauer' }, ...RUN_UNTILS]} onChange={(v) => set(v ? { ...e, until: v } : dropKey(e, 'until'))} />
          <Check label="immer auf die Figur" on={e.self === true} set={(on) => set(on ? { ...e, self: true } : dropKey(e, 'self'))} />
          <Check label="endet kampfunfähig" on={e.ends === 'incapacitated'} set={(on) => set(on ? { ...e, ends: 'incapacitated' } : dropKey(e, 'ends'))} />
          <Check label="beendet Konzentration" on={e.noConcentration === true} set={(on) => set(on ? { ...e, noConcentration: true } : dropKey(e, 'noConcentration'))} />
          <Select
            label="Dazu zu wählen"
            value={e.pick?.what ?? ''}
            options={[{ key: '', label: 'ohne Wahl' }, ...RUN_PICKS]}
            onChange={(v) => set(v === '' ? dropKey(e, 'pick') : { ...e, pick: v === 'weapon' ? { what: v, group: 'all' } : v === 'form' ? { what: v, choice: 'forms' } : { what: v } })}
          />
          <Check label="gegen andere" on={e.hostile === true} set={(on) => set(on ? { ...e, hostile: true } : dropKey(e, 'hostile'))} />
          <PagePick label="Läuft mit, solange dies läuft" value={e.during} placeholder="läuft mit … (Merkmal)" onChange={(id) => set(id ? { ...e, during: id } : dropKey(e, 'during'))} />
          {e.pick?.what === 'weapon' && <Select label="Welche Waffen" value={e.pick.group} options={WEAPON_GROUPS} onChange={(group) => set({ ...e, pick: { what: 'weapon', group } })} />}
          <TextIn label="Eingeschaltet durch die Aktion (Name)" value={e.by ?? ''} placeholder="Aktion mit Preis (Name)" width={150} onCommit={(v) => set(v.trim() ? { ...e, by: v.trim() } : dropKey(e, 'by'))} />
          <span className="rb-label" title="Wird gespeichert – nie ändern, sonst endet, was gerade läuft">Kennung</span>
          <TextIn label="Kennung" value={e.id} width={80} onCommit={(v) => isId(v) && set({ ...e, id: v.trim() })} />
          <div className="rb-while">
            <EffectList effects={e.effects} set={(effects) => set({ ...e, effects })} compact columns={columns} inner />
          </div>
        </>
      );
    case 'oneWeapon':
      return (
        <>
          <span className="rb-label">Angriff</span>
          <AmountFields value={e.attack} set={(a) => set(a === null ? dropKey(e, 'attack') : { ...e, attack: a })} />
          <span className="rb-label">Schaden</span>
          <AmountFields value={e.damage} set={(a) => set(a === null ? dropKey(e, 'damage') : { ...e, damage: a })} />
          mindestens <NumIn label="Mindestens" value={e.min} min={0} max={10} empty width={36} onCommit={(n) => set(n ? { ...e, min: n } : dropKey(e, 'min'))} />
        </>
      );
    case 'form':
      return <span className="rb-label">RK, Bewegung, Sinne und Angriffe des gewählten Tiers</span>;
    case 'damageFrom': {
      const none = [{ key: '', label: '–' }, ...ABILITY_OPTIONS.map((a) => ({ key: a.key as string, label: a.label }))];
      const ability = (k: 'times' | 'bonus' | 'save', label: string) => <Select<string> label={label} value={e[k] ?? ''} options={none} onChange={(v) => set(v ? { ...e, [k]: v as AbilityKey } : dropKey(e, k))} />;
      return (
        <>
          <TextIn label="Würfel" value={e.dice} width={50} onCommit={(v) => /^\s*\d{1,2}\s*[WwDd]\s*\d{1,3}\s*$/.test(v) && set({ ...e, dice: v.trim().toUpperCase().replace('D', 'W').replace(/\s/g, '') })} />
          <span className="rb-label">mal Mod.</span>
          {ability('times', 'So oft wie der Modifikator')}
          <span className="rb-label">plus Mod.</span>
          {ability('bonus', 'Dazu der Modifikator')}
          <Chips label="Schadensarten" options={DAMAGE_TYPES} value={e.damage} onChange={(v) => set({ ...e, damage: v as DamageType[] })} />
          <span className="rb-label">Rettungswurf</span>
          {ability('save', 'Rettungswurf des Ziels')}
          <Check label="Erfolg halbiert" on={e.half === true} set={(on) => set(on ? { ...e, half: true } : dropKey(e, 'half'))} />
          <TextIn label="Steht bei der Aktion (Name)" value={e.at ?? ''} placeholder="bei Aktion (Name)" width={130} onCommit={(v) => set(v.trim() ? { ...e, at: v.trim() } : dropKey(e, 'at'))} />
        </>
      );
    }
    case 'usesToSlot':
      return (
        <>
          <TextIn label="Kennung des Vorrats" value={e.from} placeholder="Kennung" width={110} onCommit={(v) => isId(v) && set({ ...e, from: v.trim() })} />
          <span className="rb-label">je Nutzung</span>
          <NumIn label="Grade je Nutzung" value={e.grades} min={1} max={9} width={36} onCommit={(n) => set({ ...e, grades: n ?? 1 })} /> Grade
          <TextIn label="Eigene Nutzung (Kennung)" value={e.uses ?? ''} placeholder="Nutzung (Kennung)" width={110} onCommit={(v) => set(isId(v) ? { ...e, uses: v.trim() } : dropKey(e, 'uses'))} />
        </>
      );
    case 'acMin':
      return <NumIn label="RK mindestens" value={e.value} min={1} max={40} width={36} onCommit={(n) => set({ ...e, value: n ?? 17 })} />;
    case 'speedFactor':
      return <Select label="Bewegung" value={e.factor === 2 ? '2' : '0.5'} options={[{ key: '2', label: 'verdoppelt' }, { key: '0.5', label: 'halbiert' }]} onChange={(v) => set({ ...e, factor: v === '2' ? 2 : 0.5 })} />;
    case 'hpMax':
      return (
        <>
          <NumIn label="TP-Höchstwert dazu" value={e.amount} min={-200} max={200} width={44} onCommit={(n) => set({ ...e, amount: n ?? 5 })} />
          <Check label="je Grad ab dem des Zaubers" on={e.perGrade === true} set={(on) => set(on ? { ...e, perGrade: true } : dropKey(e, 'perGrade'))} />
        </>
      );
    case 'attackMode':
      return (
        <>
          <Select label="Art" value={e.way} options={[{ key: 'advantage', label: 'Vorteil' }, { key: 'disadvantage', label: 'Nachteil' }]} onChange={(way) => set({ ...e, way })} />
          <Select label="Bei welchen Angriffen" value={e.with} options={ATTACK_MODE_GROUPS} onChange={(w) => set({ ...e, with: w })} />
          <Check label="nur Zauber dieser Klasse" on={e.classOnly === true} set={(on) => set(on ? { ...e, classOnly: true } : dropKey(e, 'classOnly'))} />
        </>
      );
    case 'rollDie':
      return (
        <>
          <Chips label="Würfe" options={ROLL_DIE_TARGETS} value={e.on} onChange={(v) => set({ ...e, on: v as typeof e.on })} />
          <TextIn label="Würfel" value={e.dice} width={50} onCommit={(v) => /^\s*\d{1,2}\s*[WwDd]\s*\d{1,3}\s*$/.test(v) && set({ ...e, dice: v.trim().toUpperCase().replace('D', 'W').replace(/\s/g, '') })} />
          <Check label="abziehen" on={e.minus === true} set={(on) => set(on ? { ...e, minus: true } : dropKey(e, 'minus'))} />
        </>
      );
    case 'condition':
      return <Chips label="Zustände" options={CONDITION_TYPES} value={e.conditions} onChange={(v) => set({ ...e, conditions: v as typeof e.conditions })} />;
    case 'spellDuration':
      return (
        <>
          {e.steps.map((x, i) => (
            <span key={i} className="rb-check">
              ab Grad <NumIn label="Ab Grad" value={x.grade} min={1} max={9} width={36} onCommit={(n) => set({ ...e, steps: e.steps.map((y, j) => (j === i ? { ...y, grade: n ?? y.grade } : y)) })} />
              <NumIn label="Minuten" value={x.minutes} min={1} max={1000000} width={60} onCommit={(n) => set({ ...e, steps: e.steps.map((y, j) => (j === i ? { ...y, minutes: n ?? y.minutes } : y)) })} /> Minuten
              <Remove title="Stufe entfernen" onClick={() => set({ ...e, steps: e.steps.filter((_, j) => j !== i) })} />
            </span>
          ))}
          <button type="button" className="ww-ghost" onClick={() => set({ ...e, steps: [...e.steps, { grade: Math.min(9, (e.steps[e.steps.length - 1]?.grade ?? 1) + 1), minutes: 480 }] })}>
            <Plus size={13} /> Grad
          </button>
        </>
      );
    case 'd20Reroll':
      return <span className="rb-label">Knopf „Neu würfeln“ nach jeder natürlichen 1 auf dem W20</span>;
    case 'offhandMod':
      return <span className="rb-label">der zweite Angriff mit einer leichten Waffe zählt den Attributsmodifikator zum Schaden</span>;
    case 'usesRefill':
      return (
        <>
          <TextIn label="Kennung der Nutzung" value={e.uses} placeholder="Nutzung" width={130} onCommit={(v) => isId(v) && set({ ...e, uses: v.trim() })} />
          <span className="rb-label">einsetzen füllt ganz auf:</span>
          <TextIn label="Kennung des Vorrats" value={e.target} placeholder="Vorrat" width={130} onCommit={(v) => isId(v) && set({ ...e, target: v.trim() })} />
          <Check label="nach der Initiative anbieten" on={e.initiative === true} set={(on) => set(on ? { ...e, initiative: true } : dropKey(e, 'initiative'))} />
        </>
      );
    case 'spellDie':
      return (
        <>
          <PagePick label="Zauber" value={e.spell || undefined} filter={inArea('spells')} placeholder="Zauber suchen …" onChange={(id) => set({ ...e, spell: id ?? '' })} />
          <TextIn label="Würfel" value={e.dice} placeholder="1W10" width={60} onCommit={(v) => /^\d{1,2}[Ww]\d{1,3}$/.test(v.trim()) && set({ ...e, dice: v.trim().toUpperCase() })} />
        </>
      );
    case 'zeroHp':
      return (
        <>
          <span className="rb-label">dann TP</span>
          <NumIn label="TP" value={typeof e.hp === 'number' ? e.hp : e.hp.classLevel} min={1} max={1000} width={44} onCommit={(n) => set({ ...e, hp: typeof e.hp === 'number' ? n ?? 1 : { classLevel: Math.min(20, n ?? 1) } })} />
          <Check label="× Klassenstufe" on={typeof e.hp !== 'number'} set={(on) => set({ ...e, hp: on ? { classLevel: Math.min(20, typeof e.hp === 'number' ? e.hp : e.hp.classLevel) } : typeof e.hp === 'number' ? e.hp : e.hp.classLevel })} />
          <TextIn label="Kennung der Nutzung" value={e.uses} placeholder="Nutzung" width={130} onCommit={(v) => isId(v) && set({ ...e, uses: v.trim() })} />
          <Check label="nur mit Rettungswurf" on={e.save !== undefined} set={(on) => set(on ? { ...e, save: { ability: 'con', dc: 10, step: 5 } } : dropKey(e, 'save'))} />
          {e.save && <Select<AbilityKey> label="Rettungswurf" value={e.save.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ...e, save: { ...e.save!, ability } })} />}
          {e.save && <>SG <NumIn label="SG" value={e.save.dc} min={1} max={40} width={36} onCommit={(n) => set({ ...e, save: { ...e.save!, dc: n ?? 10 } })} /></>}
          {e.save && <>je Einsatz +<NumIn label="SG je Einsatz höher" value={e.save.step} min={0} max={20} width={36} onCommit={(n) => set({ ...e, save: { ...e.save!, step: n ?? 0 } })} /></>}
          <TextIn label="Nur im Laufen (Kennung)" value={e.running ?? ''} placeholder="nur solange läuft …" width={130} onCommit={(v) => set(isId(v) ? { ...e, running: v.trim() } : dropKey(e, 'running'))} />
        </>
      );
    case 'concentrationKeep':
      return <PagePick label="Zauber" value={e.spell || undefined} filter={inArea('spells')} placeholder="Zauber suchen …" onChange={(id) => set({ ...e, spell: id ?? '' })} />;
    case 'note':
      return <TextIn label="Hinweis" value={e.text} placeholder="zum Selbsteintragen, z. B. „+1W6 Schaden einmal pro Zug“" width={300} onCommit={(text) => set({ ...e, text: text.trim() })} />;
    case 'checkBonus': {
      const a = e.amount;
      const kind: AmountKind = typeof a === 'number' ? 'number' : 'ability' in a ? 'ability' : 'halfPb' in a ? 'halfPb' : 'pb' in a ? 'pb' : 'halfClassLevel' in a ? 'halfClassLevel' : 'classLevel';
      const to = (x: CheckAmount): void => set({ ...e, amount: x });
      return (
        <>
          <Select<CheckTarget> label="Wurf" value={e.on} options={CHECK_TARGETS} onChange={(on) => set(withoutIds({ ...e, on }))} />
          <RollIds on={e.on} ids={e.ids} set={(ids) => set(withIds(e, ids))} />
          +
          <Select<AmountKind>
            label="Bonus nach"
            value={kind}
            options={AMOUNT_KINDS}
            onChange={(k) => to(k === 'number' ? 1 : k === 'ability' ? { ability: 'wis' } : k === 'halfPb' ? { halfPb: true } : k === 'pb' ? { pb: true } : k === 'halfClassLevel' ? { halfClassLevel: true } : { classLevel: true })}
          />
          {typeof a === 'number' && <NumIn label="Bonus" value={a} min={-10} max={20} width={36} onCommit={(n) => to(n ?? 1)} />}
          {typeof a !== 'number' && 'ability' in a && <Select<AbilityKey> label="Attribut" value={a.ability} options={ABILITY_OPTIONS} onChange={(ability) => to({ ability })} />}
          {typeof a !== 'number' && 'halfPb' in a && (
            <label className="rb-check">
              <input type="checkbox" checked={a.up === true} onChange={(x) => to(x.target.checked ? { halfPb: true, up: true } : { halfPb: true })} /> aufgerundet
            </label>
          )}
          mindestens <NumIn label="Mindestens" value={e.min} min={0} max={10} empty width={36} onCommit={(n) => set(n === null ? dropKey(e, 'min') : { ...e, min: n })} />
          <label className="rb-check">
            <input type="checkbox" checked={e.onlyUnproficient === true} onChange={(x) => set(x.target.checked ? { ...e, onlyUnproficient: true } : dropKey(e, 'onlyUnproficient'))} /> nur ohne Übung
          </label>
          <label className="rb-check">
            <input type="checkbox" checked={e.hint === true} onChange={(x) => set(x.target.checked ? { ...e, hint: true } : dropKey(e, 'hint'))} /> nur als Hinweis (Wiederholung)
          </label>
        </>
      );
    }
    case 'advantage':
      return (
        <>
          <Select<RollTarget> label="Wurf" value={e.on} options={ROLL_TARGETS} onChange={(on) => set(withoutIds({ ...e, on }))} />
          <RollIds on={e.on} ids={e.ids} set={(ids) => set(withIds(e, ids))} />
          <TextIn label="Bedingung" value={e.note ?? ''} placeholder="leer = immer; z. B. „gegen Bezauberung“" width={240} onCommit={(note) => set(note.trim() ? { ...e, note: note.trim() } : dropKey(e, 'note'))} />
          <Check label="nicht kampfunfähig" on={e.able === true} set={(on) => set(on ? { ...e, able: true } : dropKey(e, 'able'))} />
        </>
      );
    case 'rollFloor':
      return (
        <>
          <Select<'proficientSkills' | 'ability' | 'save'>
            label="Wurf"
            value={e.on}
            options={[{ key: 'proficientSkills', label: 'geübte Fertigkeiten (W20)' }, { key: 'ability', label: 'Attributswürfe (Ergebnis)' }, { key: 'save', label: 'Rettungswürfe (Ergebnis)' }]}
            onChange={(on) => set(on === 'proficientSkills' ? { t: 'rollFloor', on, min: typeof e.min === 'number' ? e.min : 10, ...(e.level ? { level: e.level } : {}) } : { ...e, on })}
          />
          {e.on !== 'proficientSkills' && <Chips label="Attribute" options={ABILITY_OPTIONS} value={e.ids ?? []} onChange={(v) => set(v.length ? { ...e, ids: v as AbilityKey[] } : dropKey(e, 'ids'))} />}
          mindestens
          {e.on !== 'proficientSkills' && (
            <label className="rb-check">
              <input type="checkbox" checked={e.min === 'score'} onChange={(x) => set({ ...e, min: x.target.checked ? 'score' : 10 })} /> Attributswert
            </label>
          )}
          {e.min !== 'score' && <NumIn label="Mindestwurf" value={e.min} min={1} max={30} width={36} onCommit={(n) => set({ ...e, min: n ?? 10 })} />}
        </>
      );
    case 'saveBonusAbility':
      return (
        <>
          <label className="rb-check">
            <input type="checkbox" checked={e.saves === 'all'} onChange={(x) => set({ ...e, saves: x.target.checked ? 'all' : [] })} /> alle
          </label>
          {e.saves !== 'all' && <Chips label="Rettungswürfe" options={ABILITY_OPTIONS} value={e.saves} onChange={(v) => set({ ...e, saves: v as AbilityKey[] })} />}
          + Modifikator von
          <Select<AbilityKey> label="Attribut" value={e.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ...e, ability })} />
          mindestens <NumIn label="Mindestens" value={e.min} min={0} max={10} empty width={36} onCommit={(n) => set(n === null ? dropKey(e, 'min') : { ...e, min: n })} />
        </>
      );
    case 'refill': {
      const bySlot = 'slotMin' in e.by;
      return (
        <>
          <span className="rb-label">Nutzung</span>
          <TextIn label="Kennung der Nutzung, die zurückkommt" value={e.target} placeholder="Kennung" width={90} onCommit={(v) => isId(v) && set({ ...e, target: v.trim() })} />
          <span className="rb-label">gegen</span>
          <Select<'slot' | 'uses'> label="Womit" value={bySlot ? 'slot' : 'uses'} options={[{ key: 'slot', label: 'Zauberplatz' }, { key: 'uses', label: 'anderen Vorrat' }]} onChange={(k) => set({ ...e, by: k === 'slot' ? { slotMin: 1 } : { uses: 'sorcery-points', cost: 1 } })} />
          {'slotMin' in e.by ? (
            <>
              <span className="rb-label">ab Grad</span>
              <NumIn label="Mindestgrad des Platzes" value={e.by.slotMin} min={1} max={9} width={36} onCommit={(n) => set({ ...e, by: { ...e.by, slotMin: n ?? 1 } })} />
              <label className="rb-check">
                <input type="checkbox" checked={'pact' in e.by && e.by.pact === true} onChange={(x) => 'slotMin' in e.by && set({ ...e, by: x.target.checked ? { slotMin: e.by.slotMin, pact: true } : { slotMin: e.by.slotMin } })} /> nur Paktmagie
              </label>
            </>
          ) : (
            <>
              <NumIn label="Kosten" value={e.by.cost} min={1} max={100} width={36} onCommit={(n) => 'uses' in e.by && set({ ...e, by: { uses: e.by.uses, cost: n ?? 1 } })} />
              <span className="rb-label">×</span>
              <TextIn label="Kennung des Vorrats" value={e.by.uses} placeholder="Kennung" width={110} onCommit={(v) => isId(v) && 'uses' in e.by && set({ ...e, by: { uses: v.trim(), cost: e.by.cost } })} />
            </>
          )}
          <Check label="nur wenn keine übrig" on={e.empty === true} set={(on) => set(on ? { ...e, empty: true } : dropKey(e, 'empty'))} />
        </>
      );
    }
    case 'slotRecovery':
      return (
        <>
          <Select<string>
            label="Wie viel"
            value={typeof e.upTo === 'number' ? 'number' : e.upTo}
            options={[{ key: 'halfClassLevel', label: 'Grade bis halbe Klassenstufe' }, { key: 'number', label: 'Grade bis Zahl' }, { key: 'halfMax', label: 'Hälfte der Höchstzahl' }, { key: 'all', label: 'alle' }]}
            onChange={(k) => set({ ...e, upTo: k === 'number' ? 1 : (k as 'halfClassLevel' | 'halfMax' | 'all') })}
          />
          {typeof e.upTo === 'number' && <NumIn label="Summe der Grade" value={e.upTo} min={1} max={20} width={36} onCommit={(n) => set({ ...e, upTo: n ?? 1 })} />}
          <span className="rb-label">höchstens Grad</span>
          <NumIn label="Höchster Grad" value={e.maxLevel} min={1} max={9} empty width={36} onCommit={(n) => set(n === null ? dropKey(e, 'maxLevel') : { ...e, maxLevel: n })} />
          <label className="rb-check">
            <input type="checkbox" checked={e.pact === true} onChange={(x) => set(x.target.checked ? { ...e, pact: true } : dropKey(e, 'pact'))} /> Paktmagie
          </label>
          <label className="rb-check">
            <input type="checkbox" checked={e.rest === 'short'} onChange={(x) => set(x.target.checked ? { ...e, rest: 'short' } : dropKey(e, 'rest'))} /> nach Kurzer Rast
          </label>
          <span className="rb-label">Nutzung</span>
          <TextIn label="Kennung der Nutzung" value={e.uses ?? ''} placeholder="(keine)" width={110} onCommit={(v) => set(isId(v) ? { ...e, uses: v.trim() } : dropKey(e, 'uses'))} />
        </>
      );
    case 'convert':
      return (
        <>
          <span className="rb-label">Vorrat</span>
          <TextIn label="Kennung des Vorrats" value={e.from} placeholder="Kennung" width={110} onCommit={(v) => isId(v) && set({ ...e, from: v.trim() })} />
          <span className="rb-label">Kosten je Grad</span>
          <TextIn
            label="Kosten je Grad (z. B. 2, 3, 5, 6, 7)"
            value={e.table.map((x) => x.cost).join(', ')}
            placeholder="2, 3, 5, 6, 7"
            width={120}
            onCommit={(v) => {
              const costs = v.split(/[,;\s]+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n >= 0).slice(0, 9);
              set({ ...e, table: costs.map((cost, i) => ({ level: i + 1, cost, ...(e.table[i]?.minLevel ? { minLevel: e.table[i]!.minLevel } : {}) })) });
            }}
          />
        </>
      );
    case 'onInitiative':
      return (
        <>
          <span className="rb-label">Nutzung</span>
          <TextIn label="Kennung der Nutzung" value={e.target} placeholder="Kennung" width={110} onCommit={(v) => isId(v) && set({ ...e, target: v.trim() })} />
          <span className="rb-label">auffüllen bis</span>
          <label className="rb-check">
            <input type="checkbox" checked={e.refillTo === 'all'} onChange={(x) => set({ ...e, refillTo: x.target.checked ? 'all' : 1 })} /> voll
          </label>
          {e.refillTo !== 'all' && <NumIn label="Auffüllen bis" value={e.refillTo} min={1} max={100} width={36} onCommit={(n) => set({ ...e, refillTo: n ?? 1 })} />}
        </>
      );
    case 'optionAction':
      return (
        <>
          <TextIn label="Name der Aktion" value={e.name} placeholder="Name (leer = Titel)" width={140} onCommit={(name) => set({ ...e, name: name.trim() })} />
          <Select label="Wann" value={e.activation} options={ACTIVATIONS} onChange={(activation) => set({ ...e, activation })} />
          <span className="rb-label">kostet</span>
          <NumIn label="Kosten" value={e.cost?.n ?? null} min={0} max={100} empty width={36} onCommit={(n) => set(n === null ? dropKey(e, 'cost') : { ...e, cost: { uses: e.cost?.uses ?? 'uses', n } })} />
          <span className="rb-label">×</span>
          <TextIn label="Kennung des Vorrats" value={e.cost?.uses ?? ''} placeholder="(kein Vorrat)" width={110} onCommit={(v) => set(isId(v) ? { ...e, cost: { uses: v.trim(), n: e.cost?.n ?? 1 } } : dropKey(e, 'cost'))} />
          <TextIn label="Kurzer Hinweis" value={e.text ?? ''} placeholder="z. B. „kostet 1W6 Hinterhältiger Angriff“" width={200} onCommit={(t) => set(t.trim() ? { ...e, text: t.trim() } : dropKey(e, 'text'))} />
          <Check label="waffenloser Angriff" on={e.unarmed === true} set={(on) => set(on ? { ...e, unarmed: true } : dropKey(e, 'unarmed'))} />
          <Select<AbilityKey | ''> label="Rettungswurf des Ziels" value={e.save ?? ''} options={[{ key: '', label: 'kein eigener Rettungswurf' }, ...ABILITY_OPTIONS]} onChange={(v) => set(v ? { ...e, save: v } : dropKey(e, 'save'))} />
        </>
      );
  }
}

/** Kennung einer Nutzung bzw. eines Vorrats (wie Wahl-Kennungen). */
const isId = (v: string): boolean => /^[A-Za-z0-9_-]{1,40}$/.test(v.trim());

type AmountKind = 'number' | 'ability' | 'halfPb' | 'pb' | 'classLevel' | 'halfClassLevel';
const AMOUNT_KINDS: readonly { key: AmountKind; label: string }[] = [
  { key: 'ability', label: 'Attributsmod.' },
  { key: 'halfPb', label: 'halber Übungsbonus' },
  { key: 'pb', label: 'Übungsbonus' },
  { key: 'classLevel', label: 'Klassenstufe' },
  { key: 'halfClassLevel', label: 'halbe Klassenstufe' },
  { key: 'number', label: 'Zahl' },
];

/** Kästchen mit Beschriftung. */
function Check({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <label className="rb-check">
      <input type="checkbox" checked={on} onChange={(x) => set(x.target.checked)} /> {label}
    </label>
  );
}

/** Würfel: fest („1W6“) oder aus einer Spalte der Klassentabelle. */
function DiceFields({ value, set, columns }: { value: { dice?: string; column?: string }; set: (x: { dice?: string; column?: string }) => void; columns: Columns }) {
  const cols = [...columns.map((x) => ({ key: x.id, label: x.name })), ...(value.column && !columns.some((x) => x.id === value.column) ? [{ key: value.column, label: value.column }] : [])];
  return (
    <>
      {!value.column && <TextIn label="Würfel" value={value.dice ?? ''} placeholder="z. B. 1W6" width={60} onCommit={(v) => set(v.trim() ? { dice: v.trim().replace(/[wdD]/g, 'W') } : {})} />}
      {cols.length > 0 && <Select label="Würfel aus Spalte" value={value.column ?? ''} options={[{ key: '', label: 'fest' }, ...cols]} onChange={(c) => set(c ? { column: c } : {})} />}
    </>
  );
}

/** Fester Betrag: Zahl, Attributsmodifikator, Übungsbonus, Klassenstufe oder keiner. */
function AmountFields({ value, set }: { value: CheckAmount | undefined; set: (a: CheckAmount | null) => void }) {
  const kind: AmountKind | 'none' = value === undefined ? 'none' : typeof value === 'number' ? 'number' : 'ability' in value ? 'ability' : 'halfPb' in value ? 'halfPb' : 'pb' in value ? 'pb' : 'halfClassLevel' in value ? 'halfClassLevel' : 'classLevel';
  return (
    <>
      +
      <Select<AmountKind | 'none'>
        label="Fester Betrag"
        value={kind}
        options={[{ key: 'none', label: 'kein fester Betrag' }, ...AMOUNT_KINDS]}
        onChange={(k) => set(k === 'none' ? null : k === 'number' ? 1 : k === 'ability' ? { ability: 'wis' } : k === 'halfPb' ? { halfPb: true } : k === 'pb' ? { pb: true } : k === 'halfClassLevel' ? { halfClassLevel: true } : { classLevel: true })}
      />
      {typeof value === 'number' && <NumIn label="Betrag" value={value} min={-10} max={20} width={36} onCommit={(n) => set(n ?? 1)} />}
      {typeof value === 'object' && 'ability' in value && <Select<AbilityKey> label="Attribut" value={value.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ability })} />}
    </>
  );
}

/** Ein Feld weglassen (statt `undefined` zu speichern). */
function dropKey<T extends object, K extends keyof T>(x: T, k: K): T {
  const out = { ...x };
  delete out[k];
  return out;
}
function withoutIds<T extends { ids?: readonly string[] }>(x: T): T {
  return dropKey(x, 'ids');
}
function withIds<T extends { ids?: readonly string[] }>(x: T, ids: string[]): T {
  return ids.length ? { ...x, ids } : withoutIds(x);
}

/** Welche Fertigkeiten bzw. Attribute (leer = alle); Initiative, Todesrettung und Angriff haben keine Auswahl. */
function RollIds({ on, ids, set }: { on: RollTarget; ids: readonly string[] | undefined; set: (ids: string[]) => void }) {
  if (on === 'skill') return <Chips label="Fertigkeiten (leer = alle)" options={SKILL_OPTIONS} value={ids ?? []} onChange={set} />;
  if (on === 'ability' || on === 'save') return <Chips label={on === 'save' ? 'Rettungswürfe (leer = alle)' : 'Attribute (leer = alle)'} options={ABILITY_OPTIONS} value={ids ?? []} onChange={set} />;
  return null;
}
