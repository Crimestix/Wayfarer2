/**
 * „Regeln“: nachschlagen in allem, was der Spielleiter freigegeben hat – ein Suchfeld (deutsch und englisch), Antippen
 * öffnet den Text. Gesucht wird in domain/ruleSearch.
 */
import { ChevronRight, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { searchRules } from '../../src/domain/ruleSearch';
import type { RulesView } from '../rulesCache';
import { PagePreview } from './RuleText';

export function Rules({ rules }: { rules: RulesView }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<string | null>(null);
  const lookup = rules.lookup;
  const hits = useMemo(() => (lookup ? searchRules(lookup, query) : []), [lookup, query]);
  if (!lookup)
    return <p className="quiet pane-note">{rules.status === 'none' ? 'Der Spielleiter hat das Regelwerk noch nicht freigegeben.' : rules.status === 'error' ? rules.error : 'Das Regelwerk wird geladen …'}</p>;
  const typed = query.trim().length >= 2;
  return (
    <section className="rules-pane">
      <label className="bw-search rules-search">
        <Search size={16} aria-hidden />
        <input type="text" placeholder="Zauber, Zustand, Gegenstand, Regel …" aria-label="Regeln durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" enterKeyHint="search" />
        {query && (
          <button type="button" className="rules-clear" aria-label="Suche leeren" onClick={() => setQuery('')}>
            <X size={16} aria-hidden />
          </button>
        )}
      </label>
      {!typed && <p className="quiet">Findet deutsche und englische Namen.</p>}
      {typed && hits.length === 0 && <p className="quiet">Nichts gefunden.</p>}
      {hits.length > 0 && (
        <ul className="rules-list">
          {hits.map((h) => (
            <li key={h.page.id}>
              <button type="button" className="bw-row" onClick={() => setPage(h.page.id)}>
                <span className="bw-row-main">
                  <span className="bw-row-title">{h.page.title}</span>
                  <span className="bw-row-sub">{[h.kind, h.alias].filter(Boolean).join(' · ')}</span>
                </span>
                <ChevronRight size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {page && <PagePreview rules={rules} page={page} onLink={setPage} onClose={() => setPage(null)} />}
    </section>
  );
}
