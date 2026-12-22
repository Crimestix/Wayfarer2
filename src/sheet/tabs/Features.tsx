/**
 * Reiter Merkmale (Vorbild): Filter Alle/Klasse/Spezies/Talente (Hintergrund und Sonstiges nur, wenn es sie gibt), je
 * Merkmal Name, Herkunft („Kämpfer · Stufe 2“), Text (gekürzt, „Mehr zeigen“), getroffene Wahlen, Nutzungen mit
 * Kästchen und Rast; darunter der freie Text „Merkmale und Fähigkeiten“ (Bogen von Hand und Eigenes).
 */
import './Features.css';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { FEATURE_TEXTS, textChanges } from '../../domain/sheet';
import { trackerMaxChanges, type FeatureCard } from '../../domain/sheetPlay';
import { Boxes, restLabel } from '../parts/common';
import type { PartProps, SheetCtx } from '../parts/types';
import { ValueRoll } from '../parts/ValueRolls';
import { SheetInput } from '../SheetInput';

type FeatureFilter = 'all' | FeatureCard['group'];
const GROUPS: readonly { key: FeatureFilter; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'class', label: 'Klasse' },
  { key: 'species', label: 'Spezies' },
  { key: 'feat', label: 'Talente' },
  { key: 'background', label: 'Hintergrund' },
  { key: 'other', label: 'Sonstiges' },
];
/** Immer da (wie im Vorbild); Hintergrund und Sonstiges nur, wenn es Merkmale dazu gibt. */
const ALWAYS: ReadonlySet<FeatureFilter> = new Set(['all', 'class', 'species', 'feat']);

/** „Kämpfer · Stufe 2“ bei Klassen, sonst nur die Quelle. */
export const featureOrigin = (f: FeatureCard): string => (f.group === 'class' && f.level > 0 ? `${f.source} · Stufe ${f.level}` : f.source);

export const featureKey = (f: Pick<FeatureCard, 'page' | 'block' | 'title' | 'level'>): string => `${f.page}:${f.block ?? ''}:${f.title}:${f.level}`;

export function Features({ s }: PartProps) {
  const { m, readOnly } = s;
  const cards = s.play.features;
  const [filter, setFilter] = useState<FeatureFilter>('all');
  const present = new Set(cards.map((f) => f.group));
  const groups = GROUPS.filter((g) => ALWAYS.has(g.key) || present.has(g.key as FeatureCard['group']));
  const shown = filter === 'all' ? cards : cards.filter((f) => f.group === filter);

  return (
    <>
      {cards.length > 0 && (
        <>
          <div className="cs-seg cs-ft-filters" role="group" aria-label="Filter">
            {groups.map((g) => (
              <button key={g.key} type="button" className={`cs-seg-btn${filter === g.key ? ' cs-on' : ''}`} aria-pressed={filter === g.key} onClick={() => setFilter(g.key)}>
                {g.label}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="cs-muted cs-empty">Keine Merkmale in diesem Bereich.</p>
          ) : (
            <ul className="cs-plain cs-ft-list">
              {shown.map((f) => (
                <li key={featureKey(f)}>
                  <FeatureCardView s={s} f={f} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {FEATURE_TEXTS.map((t) => (
        <div key={t.key}>
          <h3 className="cs-h">{cards.length ? 'Weitere Merkmale (eigener Text)' : t.label}</h3>
          <SheetInput
            className="cs-field cs-ft-own"
            value={m.texts[t.key] ?? ''}
            label={t.label}
            placeholder={t.placeholder}
            multiline
            readOnly={readOnly}
            idleMs={1000}
            onCommit={(raw) => {
              if ((m.texts[t.key] ?? '') !== raw) s.commit(textChanges(t.key, raw));
            }}
          />
        </div>
      ))}
    </>
  );
}

/** Kurzfassung – nur, wenn das Merkmal eine eigene Seite hat; die einer Speziesseite sagt nichts über ihre Merkmale. */
export function featureText(s: SheetCtx, f: FeatureCard): { summary: string; own: boolean } {
  const p = s.rules?.page(f.page);
  const own = !!p && p.title.trim() === f.title.trim();
  return { summary: own ? p.summary?.trim() ?? '' : '', own };
}

function FeatureCardView({ s, f }: { s: SheetCtx; f: FeatureCard }) {
  const { summary, own } = featureText(s, f);
  // Eigene Seite: ganzer Regeltext; sonst nur der Abschnitt mit dem Namen des Merkmals (Spezies, Klasse …).
  const body: ReactNode = s.ruleText ? (own ? s.ruleText(f.page) : s.ruleText(f.page, f.title)) : null;
  return (
    <article className="cs-ft-card">
      <header className="cs-ft-head">
        <button type="button" className="cs-link cs-ft-title" onClick={() => s.open({ kind: 'feature', page: f.page, block: f.block })}>
          {f.title}
        </button>
        <span className="cs-ft-origin">{featureOrigin(f)}</span>
      </header>
      {summary ? <p className="cs-ft-summary">{summary}</p> : body ? <Clamp>{body}</Clamp> : null}
      <FeatureDetails s={s} f={f} />
      {!own && !summary && !body && s.ruleText && (
        <button type="button" className="cs-link cs-ft-more" onClick={() => s.open({ kind: 'feature', page: f.page, block: f.block })}>
          Regeltext lesen
        </button>
      )}
    </article>
  );
}

/** Getroffene Wahlen, Hinweise und Nutzungen eines Merkmals (Karte und Fenster). */
export function FeatureDetails({ s, f, editMax }: { s: SheetCtx; f: FeatureCard; editMax?: boolean }) {
  return (
    <>
      {f.values && f.values.length > 0 && (
        <dl className="cs-ft-picks cs-ft-values">
          {f.values.map((v) => (
            <div key={`${v.label}:${v.text}`} className="cs-ft-pick">
              <dt>{v.label}</dt>
              <dd>{v.roll ? <ValueRoll s={s} title={f.title} v={v} text={v.text} /> : v.text}</dd>
            </div>
          ))}
        </dl>
      )}
      {f.picks.length > 0 && (
        <dl className="cs-ft-picks">
          {f.picks.map((p) => (
            <div key={p.label} className="cs-ft-pick">
              <dt>{p.label}</dt>
              <dd>{p.picked.length ? p.picked.join(', ') : <span className="cs-muted">noch offen</span>}</dd>
            </div>
          ))}
        </dl>
      )}
      {f.notes.length > 0 && (
        <ul className="cs-plain cs-ft-notes">
          {f.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {f.uses.map((t) => (
        <div key={t.path} className="cs-ft-uses">
          <span className="cs-ft-uses-label">{t.label}</span>
          <Boxes t={t} readOnly={s.readOnly} onChange={s.commit} />
          {t.rest && <span className="cs-ft-rest">/ {restLabel(t)}</span>}
          {editMax && t.maxPath && (
            <label className="cs-ft-max">
              <span>Höchstzahl</span>
              <SheetInput
                className="cs-field cs-num"
                value={t.ruleMax !== undefined ? String(t.max) : ''}
                placeholder={String(t.ruleMax ?? t.max)}
                label={`${t.label}: eigene Höchstzahl (leer = nach Regel)`}
                inputMode="numeric"
                readOnly={s.readOnly}
                accept={(raw) => raw.trim() === '' || /^\d{1,3}$/.test(raw.trim())}
                onCommit={(raw) => s.commit(trackerMaxChanges(t, raw.trim() === '' ? null : Number(raw.trim())))}
              />
              {t.ruleMax !== undefined && <span className="cs-rule-line">Regel: {t.ruleMax}</span>}
            </label>
          )}
        </div>
      ))}
    </>
  );
}

/** Langer Text gekürzt mit „Mehr zeigen“ (nur, wenn er wirklich länger ist). */
function Clamp({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 4);
  }, [children, open]);
  return (
    <>
      <div ref={ref} className={`cs-ft-text${open ? '' : ' cs-ft-clamped'}${long && !open ? ' cs-ft-fade' : ''}`}>
        {children}
      </div>
      {(long || open) && (
        <button type="button" className="cs-link cs-ft-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Weniger zeigen' : 'Mehr zeigen'}
        </button>
      )}
    </>
  );
}
