/**
 * Regelbaustein im Text (Klasse, Unterklasse, Spezies, Hintergrund, Talent, Fähigkeit): was die Seite für den
 * Charakterbau in der Spieler-App bedeutet. Lesemodus = eine Zeile; das Zahnrad öffnet das Formular – nur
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
import {
  ABILITY_OPTIONS, CHOICE_SOURCES, choiceText, countColumns, EFFECT_TYPES, effectText, emptyChoiceFrom, featureCardTitles, headProf, levelListText, listedChoices, listedEffects, metersInput, newChoice, newOptionId,
  nextEquipId, parseLevelList, parseMeters, parseWhole, PROF_KIND_NAMES, profOptions, retypeEffect, ruleHints, ruleSummary, setHeadProf, setSkillsChoice, skillsChoice, type TitleOf,
} from '../domain/ruleForm';
import {
  ACTIVATIONS, ARMOR_TRAINING, CHOICE_SOURCE_NAMES, CONDITION_TYPES, DAMAGE_TYPES, RESTS, EFFECT_NAMES, emptyMulticlass, FEAT_CATEGORIES, LANGUAGES, RULE_VARIANT_NAMES, reviveRuleBlockData, SENSES, SIZES, SPEED_MODES, TOOLS, WEAPON_CATEGORIES,
  isHeadVariant,
  type AbilityKey, type Choice, type ChoiceFrom, type ChoiceOption, type ChoiceSource, type Effect, type EffectType, type EquipOption, type FeatCategory, type ProfKind, type RuleBlock, type RuleBlockData,
  type MulticlassRule, type RuleVariant, type SizeKey, type UsesCount,
} from '../domain/ruleBlocks';
import { isPlayerVisible, pageRules as playerPageRules } from '../domain/rulesPackage';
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
  const title: TitleOf = (id) => {
    const p = ws.get(id);
    return p && p.deletedAt === null ? displayTitle(p) : null;
  };
  const page = pageId ? ws.get(pageId) : undefined;
  const ctx = page ? ruleContext(ws.tree(), page, data.id, (id) => ws.get(id)) : null;
  const hints = ctx ? ruleHints(data.id, rule, ctx) : [];
  const summary = ruleSummary(rule, title).split(' · ').slice(1).join(' · ');
  const change = (next: RuleBlock) => set?.({ ...data, rule: { ...next, ...(rule.rest ? { rest: rule.rest } : {}) } });
  return (
    <div className="stats rb">
      <div className="stats-head">
        <span className="rb-kind">{RULE_VARIANT_NAMES[rule.variant]}</span>
        <span className="rb-summary">{summary || (set ? 'Noch leer – das Zahnrad öffnet das Formular.' : '')}</span>
        {set && (
          <button type="button" className="stats-gear" aria-expanded={open} title="Regelbaustein bearbeiten" aria-label="Regelbaustein bearbeiten" onClick={() => setOpen(!open)}>
            <Settings size={13} />
          </button>
        )}
      </div>
      {!open && <ReadLines rule={rule} title={title} columns={ctx?.columns ?? []} />}
      {open && set && <RuleForm rule={rule} set={change} title={title} columns={ctx?.columns ?? []} />}
      {open && hints.map((h) => (
        <small key={h} className="stats-hint">
          {h}
        </small>
      ))}
      {rule.rest && <small className="stats-hint">Enthält Teile aus einer neueren Fassung von Weltwerk – sie bleiben erhalten.</small>}
    </div>
  );
}

/** Lesemodus: Wahlen und Wirkungen als kurze Zeilen (Kopfzeilen der Klasse stehen schon oben). */
function ReadLines({ rule, title, columns }: { rule: Rule; title: TitleOf; columns: { id: string; name: string }[] }) {
  const choices = listedChoices(rule).map((i) => rule.choices[i]!);
  const effects = listedEffects(rule).map((i) => rule.effects[i]!);
  if (choices.length + effects.length <= 1) return null;
  return (
    <ul className="rb-lines">
      {choices.map((c) => (
        <li key={c.id}>{choiceText(c, title, columns)}</li>
      ))}
      {effects.map((e, i) => (
        <li key={i}>{effectText(e, title)}</li>
      ))}
    </ul>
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
    columns: countColumns(levels),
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

function ChoiceEditor({ choice: c, set, remove, columns, title, depth }: { choice: Choice; set: (c: Choice) => void; remove: () => void; columns: { id: string; name: string }[]; title: TitleOf; depth: 0 | 1 }) {
  const byColumn = typeof c.count !== 'number';
  const setFrom = (from: ChoiceFrom) => set({ ...c, from });
  return (
    <div className="rb-card" title={`Kennung ${c.id}`}>
      <div className="ww-row">
        <TextIn label="Name der Wahl" value={c.label} placeholder={CHOICE_SOURCE_NAMES[c.from.from]} width={150} onCommit={(v) => set({ ...c, label: v.trim() })} />
        <span className="rb-label">wähle</span>
        {byColumn ? (
          <Select
            label="Spalte des Stufen-Blocks"
            value={typeof c.count === 'number' ? '' : c.count.column}
            options={[...columns.map((x) => ({ key: x.id, label: x.name })), ...(typeof c.count !== 'number' && !columns.some((x) => typeof c.count !== 'number' && x.id === c.count.column) ? [{ key: c.count.column, label: c.count.column }] : [])]}
            onChange={(column) => set({ ...c, count: { column } })}
          />
        ) : (
          <NumIn label="Anzahl" value={typeof c.count === 'number' ? c.count : 1} max={50} width={40} onCommit={(n) => set({ ...c, count: n ?? 1 })} />
        )}
        {columns.length > 0 && (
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
      <FromFields from={c.from} set={setFrom} title={title} columns={columns} depth={depth} />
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
          <Select
            label="Zauberattribut"
            value={f.ability ?? ''}
            options={[{ key: '', label: 'Attribut der Klasse' }, ...ABILITY_OPTIONS]}
            onChange={(v) => set(opt(f, 'ability', v === '' ? undefined : v))}
          />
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
function withOptPage(o: ChoiceOption, page: string | null): ChoiceOption {
  const { page: _old, ...rest } = o;
  return page ? { ...rest, page } : rest;
}
function withOptChoices(o: ChoiceOption, choices: Choice[]): ChoiceOption {
  const { choices: _old, ...rest } = o;
  return choices.length ? { ...rest, choices } : rest;
}

// ---------------------------------------------------------------- Wirkungen

type Columns = { id: string; name: string }[];

function EffectList({ effects, indices, set, compact = false, columns = [] }: { effects: Effect[]; indices?: number[]; set: (e: Effect[]) => void; compact?: boolean; columns?: Columns }) {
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
            {EFFECT_TYPES.map((t) => (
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

/** Art der Anzahl begrenzter Nutzungen (Auswahl im Formular). */
type UsesCountKind = 'number' | 'column' | 'ability' | 'pb' | 'perLevel';
const usesCountKind = (c: UsesCount): UsesCountKind => (typeof c === 'number' ? 'number' : 'column' in c ? 'column' : 'ability' in c ? 'ability' : 'perLevel' in c ? 'perLevel' : 'pb');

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
    case 'speed':
      return (
        <>
          <Select label="Art der Bewegung" value={e.mode} options={SPEED_MODES} onChange={(mode) => set({ ...e, mode })} />
          <Select label="Setzen oder dazuzählen" value={e.op} options={[{ key: 'set', label: 'auf' }, { key: 'add', label: 'plus' }]} onChange={(op) => set({ ...e, op })} />
          <NumIn label="Meter" value={e.meters} meters onCommit={(n) => n !== null && set({ ...e, meters: n })} /> m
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
      const cols = [...columns.map((x) => ({ key: x.id, label: x.name })), ...(typeof e.count !== 'number' && 'column' in e.count && !columns.some((x) => typeof e.count !== 'number' && 'column' in e.count && x.id === e.count.column) ? [{ key: e.count.column, label: e.count.column }] : [])];
      return (
        <>
          <TextIn label="Name der Nutzung" value={e.label ?? ''} placeholder="Name (sonst der der Fähigkeit)" width={150} onCommit={(v) => set(keep(v.trim() ? { ...e, label: v.trim() } : { t: 'uses', id: e.id, count: e.count, rest: e.rest, ...(e.shortRegain ? { shortRegain: e.shortRegain } : {}) }))} />
          <Select<UsesCountKind>
            label="Anzahl nach"
            value={kind}
            options={[{ key: 'number', label: 'Zahl' }, ...(cols.length ? [{ key: 'column' as const, label: 'Spalte' }] : []), { key: 'ability', label: 'Attributsmod.' }, { key: 'pb', label: 'Übungsbonus' }, { key: 'perLevel', label: '× Klassenstufe' }]}
            onChange={(k) => set({ ...e, count: k === 'number' ? 1 : k === 'column' ? { column: cols[0]?.key ?? '' } : k === 'ability' ? { ability: 'cha' } : k === 'perLevel' ? { perLevel: 5 } : { pb: true } })}
          />
          {typeof e.count === 'number' && <NumIn label="Anzahl" value={e.count} min={0} max={50} width={36} onCommit={(n) => set({ ...e, count: n ?? 1 })} />}
          {typeof e.count !== 'number' && 'column' in e.count && <Select label="Spalte" value={e.count.column} options={cols} onChange={(column) => set({ ...e, count: { column } })} />}
          {typeof e.count !== 'number' && 'perLevel' in e.count && <NumIn label="Je Klassenstufe" value={e.count.perLevel} min={1} max={20} width={36} onCommit={(n) => set({ ...e, count: { perLevel: n ?? 5 } })} />}
          {typeof e.count !== 'number' && 'ability' in e.count && <Select<AbilityKey> label="Attribut" value={e.count.ability} options={ABILITY_OPTIONS} onChange={(ability) => set({ ...e, count: { ability } })} />}
          <span className="rb-label">/</span>
          <Select label="Zurück nach" value={e.rest} options={RESTS} onChange={(rest) => set({ ...e, rest })} />
          {e.rest === 'long' && (
            <>
              <span className="rb-label">Kurze Rast gibt zurück</span>
              <NumIn label="Zurück nach Kurzer Rast" value={e.shortRegain} min={1} max={20} empty width={36} onCommit={(n) => set(keep(n ? { ...e, shortRegain: n } : { t: 'uses', id: e.id, count: e.count, rest: e.rest, ...(e.label ? { label: e.label } : {}) }))} />
            </>
          )}
          <span className="rb-label" title="Wird gespeichert – nie ändern, sonst gehen die verbrauchten Nutzungen verloren">Kennung</span>
          <TextIn label="Kennung der Nutzung" value={e.id} width={80} onCommit={(v) => /^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) && set({ ...e, id: v.trim() })} />
        </>
      );
    }
    case 'action':
      return (
        <>
          <Select label="Wann" value={e.activation} options={ACTIVATIONS} onChange={(activation) => set({ ...e, activation })} />
          <span className="rb-label">Nutzungen (Kennung)</span>
          <TextIn label="Kennung der Nutzungen" value={e.uses ?? ''} placeholder="(keine)" width={80} onCommit={(v) => set(keep(/^[A-Za-z0-9_-]{1,40}$/.test(v.trim()) ? { t: 'action', activation: e.activation, uses: v.trim() } : { t: 'action', activation: e.activation }))} />
        </>
      );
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
    case 'spell':
      return (
        <>
          <PagePick label="Zauber" value={e.spell || undefined} filter={inArea('spells')} placeholder="Zauber suchen …" onChange={(id) => set({ ...e, spell: id ?? '' })} />
          <Select label="Art" value={e.mode} options={[{ key: 'prepared', label: 'immer vorbereitet' }, { key: 'known', label: 'bekannt' }]} onChange={(mode) => set({ ...e, mode })} />
          <Select
            label="Zauberattribut"
            value={e.ability ?? ''}
            options={[{ key: '', label: 'Attribut der Klasse' }, ...ABILITY_OPTIONS]}
            onChange={(v) => set(v === '' ? { t: 'spell', spell: e.spell, mode: e.mode, ...(e.level ? { level: e.level } : {}) } : { ...e, ability: v as AbilityKey })}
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
    case 'note':
      return <TextIn label="Hinweis" value={e.text} placeholder="zum Selbsteintragen, z. B. „+1W6 Schaden einmal pro Zug“" width={300} onCommit={(text) => set({ ...e, text: text.trim() })} />;
  }
}
