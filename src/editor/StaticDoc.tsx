/**
 * Text einer Seite nur zum Lesen, ohne Editor – für einen Wertekasten als eigene Fläche am Tisch. Absätze,
 * Überschriften, fett/kursiv, Verweise (mit Vorschau und Klick wie im Text), Listen, Umbrüche, Hinweis-Kästen und
 * Geheimnisse; alles Übrige als schlichter Text.
 */
import { Fragment, type ReactNode } from 'react';
import { plainText } from '../domain/links';
import type { DocNode } from '../domain/types';
import { LinkChip } from './LevelsBlock';

const kids = (n: DocNode) => n.content ?? [];

function inline(n: DocNode, key: number): ReactNode {
  if (n.type === 'hardBreak') return <br key={key} />;
  if (n.type === 'pageLink') {
    const id = n.attrs?.['id'];
    return typeof id === 'string' && id !== '' ? <LinkChip key={key} link={{ id, label: String(n.attrs?.['label'] ?? '') }} /> : null;
  }
  if (n.type !== 'text') return <Fragment key={key}>{plainText(n)}</Fragment>;
  let out: ReactNode = n.text ?? '';
  const marks = (n.marks ?? []).map((m) => m.type);
  if (marks.includes('italic')) out = <em>{out}</em>;
  if (marks.includes('bold')) out = <strong>{out}</strong>;
  return <Fragment key={key}>{out}</Fragment>;
}

function block(n: DocNode, key: number, className?: string): ReactNode {
  const inner = () => kids(n).map((c, i) => inline(c, i));
  const children = () => kids(n).map((c, i) => block(c, i));
  switch (n.type) {
    case 'paragraph':
      return (
        <p key={key} className={className}>
          {inner()}
        </p>
      );
    case 'heading': {
      const level = Number(n.attrs?.['level'] ?? 2);
      const Tag = level <= 1 ? 'h1' : level === 2 ? 'h2' : 'h3';
      return (
        <Tag key={key} className={className}>
          {inner()}
        </Tag>
      );
    }
    case 'bulletList':
      return (
        <ul key={key} className={className}>
          {children()}
        </ul>
      );
    case 'orderedList':
      return (
        <ol key={key} className={className}>
          {children()}
        </ol>
      );
    case 'listItem':
      return <li key={key}>{children()}</li>;
    case 'callout':
    case 'secret':
      return (
        <div key={key} className={`callout${className ? ` ${className}` : ''}`}>
          <div className="callout-body">{children()}</div>
        </div>
      );
    default:
      return (
        <p key={key} className={className}>
          {plainText(n)}
        </p>
      );
  }
}

/** Knoten nur zum Lesen; `classOf` gibt einzelnen Knoten der obersten Ebene eine Klasse. */
export function StaticDoc({ nodes, classOf }: { nodes: readonly DocNode[]; classOf?: (index: number) => string | undefined }) {
  return <>{nodes.map((n, i) => block(n, i, classOf?.(i)))}</>;
}
