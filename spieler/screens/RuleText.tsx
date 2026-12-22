/**
 * Regeltext in der Spieler-App: der Dokumentbaum einer Seite aus dem Regelpaket (schon ohne Geheimnisse und Blöcke,
 * siehe domain/rulesPackage playerDoc), gekürzt mit „Mehr zeigen“, und eine kleine Vorschau für Verweise.
 */
import { useState, type ReactNode } from 'react';
import { docSection, docTextLength } from '../../src/domain/rulesClient';
import type { DocNode } from '../../src/domain/types';
import { useBackClose } from '../../src/sheet/backClose';
import type { RulesView } from '../rulesCache';

/** Ab so vielen Zeichen wird gekürzt. */
const CLAMP_CHARS = 420;

function marksOf(n: DocNode, child: ReactNode): ReactNode {
  let out = child;
  for (const m of n.marks ?? []) {
    if (m.type === 'bold') out = <strong>{out}</strong>;
    else if (m.type === 'italic') out = <em>{out}</em>;
  }
  return out;
}

function Nodes({ nodes, onLink }: { nodes: readonly DocNode[] | undefined; onLink?: (id: string) => void }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => (
        <Node key={i} n={n} onLink={onLink} />
      ))}
    </>
  );
}

function Node({ n, onLink }: { n: DocNode; onLink?: ((id: string) => void) | undefined }): ReactNode {
  const kids = <Nodes nodes={n.content} onLink={onLink} />;
  switch (n.type) {
    case 'doc':
      return kids;
    case 'text':
      return marksOf(n, n.text ?? '');
    case 'hardBreak':
      return <br />;
    case 'pageLink': {
      const id = typeof n.attrs?.['id'] === 'string' ? n.attrs['id'] : '';
      const label = typeof n.attrs?.['label'] === 'string' ? n.attrs['label'] : '';
      if (!onLink || !id) return label;
      return (
        <button type="button" className="rt-link" onClick={() => onLink(id)}>
          {label || 'Verweis'}
        </button>
      );
    }
    case 'paragraph':
      return <p>{kids}</p>;
    case 'heading': {
      const level = typeof n.attrs?.['level'] === 'number' ? n.attrs['level'] : 3;
      return level <= 2 ? <h3>{kids}</h3> : <h4>{kids}</h4>;
    }
    case 'horizontalRule':
      return <hr />;
    case 'blockquote':
    case 'callout':
      return <blockquote>{kids}</blockquote>;
    case 'codeBlock':
      return <pre>{kids}</pre>;
    case 'bulletList':
    case 'taskList':
      return <ul>{kids}</ul>;
    case 'orderedList':
      return <ol>{kids}</ol>;
    case 'listItem':
    case 'taskItem':
      return <li>{kids}</li>;
    case 'table':
      return (
        <div className="rt-table">
          <table>
            <tbody>{kids}</tbody>
          </table>
        </div>
      );
    case 'tableRow':
      return <tr>{kids}</tr>;
    case 'tableHeader':
      return <th>{kids}</th>;
    case 'tableCell':
      return <td>{kids}</td>;
    case 'details':
      return <details>{kids}</details>;
    case 'detailsSummary':
      return <summary>{kids}</summary>;
    default:
      return <div>{kids}</div>;
  }
}

/** Ein Dokument anzeigen; gekürzt mit „Mehr zeigen“, wenn es lang ist. */
export function DocView({ doc, onLink, clamp = true }: { doc: DocNode; onLink?: (id: string) => void; clamp?: boolean }) {
  const long = clamp && docTextLength(doc) > CLAMP_CHARS;
  const [open, setOpen] = useState(false);
  return (
    <div className="rt">
      <div className={long && !open ? 'rt-body rt-clamped' : 'rt-body'}>
        <Node n={doc} onLink={onLink} />
      </div>
      {long && (
        <button type="button" className="text-btn rt-more" onClick={() => setOpen(!open)}>
          {open ? 'Weniger zeigen' : 'Mehr zeigen'}
        </button>
      )}
    </div>
  );
}

/**
 * Text einer Seite (oder, bei eingebetteter Fähigkeit, nur ihr Abschnitt). Lädt das Textstück bei Bedarf; ohne Text
 * erscheint nichts.
 */
export function PageText({ rules, page, section, onLink, clamp = true, facts = true }: { rules: RulesView; page: string; section?: string | null; onLink?: (id: string) => void; clamp?: boolean; facts?: boolean }) {
  const t = rules.text(page);
  if (t === undefined)
    return (
      <div className="rt-wait-lines" role="status" aria-label="Text wird geladen">
        <span />
        <span />
        <span />
      </div>
    );
  if (t === null) return null;
  const doc = section ? docSection(t.doc, section) : t.doc;
  if (!doc) return null;
  return (
    <>
      {facts && t.facts && !section && (
        <dl className="rt-facts">
          {t.facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <DocView doc={doc} onLink={onLink} clamp={clamp} />
    </>
  );
}

/** Kleine Vorschau einer verwiesenen Seite (Zauber, Talent, Waffe …) über allem; Verweise darin öffnen die nächste. */
export function PagePreview({ rules, page, onLink, onClose }: { rules: RulesView; page: string; onLink: (id: string) => void; onClose: () => void }) {
  useBackClose(onClose);
  const p = rules.lookup?.page(page);
  return (
    <div className="rt-overlay" role="dialog" aria-modal="true" aria-label={p?.title ?? 'Vorschau'} onClick={onClose}>
      <div className="rt-sheet" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{p?.title ?? 'Nicht im Regelwerk'}</h2>
          <button type="button" className="text-btn" onClick={onClose}>
            Schließen
          </button>
        </header>
        {p ? <PageText rules={rules} page={page} onLink={onLink} clamp={false} /> : <p className="quiet">Diese Seite hat der Spielleiter nicht freigegeben.</p>}
      </div>
    </div>
  );
}
