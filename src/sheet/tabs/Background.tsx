/**
 * Reiter Hintergrund (Vorbild): Hintergrund (mit Kurzfassung und Regeltext der Seite, Merkmale des Hintergrunds),
 * Eigenschaften (Gesinnung, Geschlecht, Augen, Größe, Körpergröße, Glaube, Haare, Haut, Alter, Gewicht), Persönlichkeit,
 * Ideale, Bindungen, Makel, Aussehen. Die bisherigen Texte bleiben an ihren Pfaden; die Vorgeschichte steht im Reiter
 * Notizen (gleicher Pfad `st/backstory`).
 */
import './Background.css';
import { STORY_TEXTS, textChanges, type TextKey } from '../../domain/sheet';
import { PLAY, TRAITS, traitChanges, type TraitKey } from '../../domain/sheetPlay';
import { RuleNote } from '../parts/common';
import type { PartProps, SheetCtx } from '../parts/types';
import { SheetInput } from '../SheetInput';
import { featureKey } from './Features';

/** Reihenfolge der Eigenschaften wie im Vorbild; Gesinnung und Größe sind eigene Felder, der Rest `st/trait-*`. */
const TRAIT_ORDER: readonly ('alignment' | 'size' | TraitKey)[] = ['alignment', 'gender', 'eyes', 'size', 'height', 'faith', 'hair', 'skin', 'age', 'weight'];
const PERSONA: readonly TextKey[] = ['personality', 'ideals', 'bonds', 'flaws', 'appearance'];

export const entryText = (s: SheetCtx, path: string): string => {
  const v = s.entries[path]?.v;
  return typeof v === 'string' ? v : '';
};

function TextField({ s, k, label, placeholder, multiline = false }: { s: SheetCtx; k: TextKey; label: string; placeholder: string; multiline?: boolean }) {
  const value = s.m.texts[k] ?? '';
  return (
    <SheetInput
      className={`cs-field${multiline ? ' cs-bg-text' : ''}`}
      value={value}
      label={label}
      placeholder={placeholder}
      multiline={multiline}
      readOnly={s.readOnly}
      idleMs={1000}
      onCommit={(raw) => {
        if (value !== raw) s.commit(textChanges(k, raw));
      }}
    />
  );
}

export function Background({ s }: PartProps) {
  const { m } = s;
  const name = m.texts.background?.trim() ?? '';
  const page = name ? s.rules?.withVariant('background').find((p) => p.title.trim() === name) : undefined;
  const bgFeatures = s.play.features.filter((f) => f.group === 'background');
  const story = (k: TextKey) => STORY_TEXTS.find((t) => t.key === k)!;
  const size = m.singles.size;

  return (
    <>
      <h3 className="cs-h">Hintergrund</h3>
      <TextField s={s} k="background" label="Hintergrund" placeholder="z. B. Akolyth" />
      {page?.summary && <p className="cs-bg-summary">{page.summary}</p>}
      {page && s.ruleText && (
        <button type="button" className="cs-link cs-bg-more" onClick={() => s.open({ kind: 'rule', page: page.id, title: page.title })}>
          Regeltext lesen
        </button>
      )}
      {bgFeatures.length > 0 && (
        <ul className="cs-plain cs-bg-features" aria-label="Merkmale des Hintergrunds">
          {bgFeatures.map((f) => (
            <li key={featureKey(f)}>
              <button type="button" className="cs-link" onClick={() => s.open({ kind: 'feature', page: f.page, block: f.block })}>
                {f.title}
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="cs-h">Eigenschaften</h3>
      <div className="cs-bg-traits">
        {TRAIT_ORDER.map((k) => {
          if (k === 'alignment') {
            const t = story('alignment');
            return (
              <label key={k} className="cs-bg-trait">
                <span>{t.label}</span>
                <TextField s={s} k="alignment" label={t.label} placeholder="–" />
              </label>
            );
          }
          if (k === 'size') {
            if (!size) return null;
            return (
              <label key={k} className="cs-bg-trait">
                <span>Größe</span>
                {size.editable ? (
                  <SheetInput className="cs-field" value={size.input} label="Größe" placeholder="–" readOnly={s.readOnly} onCommit={(raw) => s.setValue(size.field, raw)} />
                ) : (
                  <span className="cs-field cs-bg-fixed">{size.text || '–'}</span>
                )}
                <RuleNote cell={size} toRule={s.toRule} />
              </label>
            );
          }
          const t = TRAITS.find((x) => x.key === k)!;
          const value = entryText(s, PLAY.trait(k));
          return (
            <label key={k} className="cs-bg-trait">
              <span>{t.label}</span>
              <SheetInput className="cs-field" value={value} label={t.label} placeholder="–" readOnly={s.readOnly} onCommit={(raw) => {
                  if (value !== raw.trim()) s.commit(traitChanges(k, raw));
                }} />
            </label>
          );
        })}
      </div>

      {PERSONA.map((k) => {
        const t = story(k);
        return (
          <div key={k}>
            <h3 className="cs-h">{t.label}</h3>
            <TextField s={s} k={k} label={t.label} placeholder={t.placeholder} multiline />
          </div>
        );
      })}
    </>
  );
}
