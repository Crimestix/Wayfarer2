/**
 * Am Tisch: zwei Reiter unten – „Bogen“ (die eigene Figur) und „Gezeigt“ (was der Spielleiter zeigt). Zeigt der
 * Spielleiter etwas Neues, wechselt die App dorthin – außer man schreibt gerade, dann leuchtet nur der Reiter.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildView } from '../../src/domain/build';
import { characterDerived, usesBuild } from '../../src/domain/campaignRules';
import { viewOf, type CharEntries } from '../../src/domain/charDoc';
import type { Invite } from '../../src/domain/playerSession';
import { levelUpTarget, levelUpTo, releasedLevel } from '../../src/domain/levelUp';
import { levelUpButtonTo, resumeLevelUpRange, type LevelRange } from '../../src/domain/levelJump';
import { charName } from '../../src/domain/playerTable';
import { dismissHomeHint, homeHintPending, readStored, writeStored, type PlayerInvite } from '../session';
import { useRules } from '../rulesCache';
import { useTable } from '../useTable';
import { Build } from './Build';
import { LevelUp } from './LevelUp';
import { HomeHint, PasteInvite } from './Join';
import { CreateChar, Sheet } from './Sheet';
import { Shown } from './Shown';

type Tab = 'sheet' | 'shown';
type Mode = 'build' | 'sheet' | 'levelup';

const editing = (): boolean => {
  const a = document.activeElement;
  return a instanceof HTMLElement && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
};

export function Table({ invite, onInvite, onRefused }: { invite: PlayerInvite; onInvite: (i: Invite) => void; onRefused?: () => boolean }) {
  const { state, pending, change, create, dismissNotice, showNotice } = useTable(invite);
  const [fallingBack, setFallingBack] = useState(false);
  const [tab, setTab] = useState<Tab>('sheet');
  const [unseen, setUnseen] = useState(false);
  const [hint, setHint] = useState(homeHintPending);
  const selectKey = `weltwerk.spieler.figur.${invite.table}`;
  const [selected, setSelected] = useState<string | null>(() => readStored<string>(selectKey));
  const scroll = useRef<Record<Tab, number>>({ sheet: 0, shown: 0 });
  const seenCount = useRef(0);
  const rules = useRules(invite, state.rules);
  // Je Figur: Bauassistent oder Bogen (nur auf diesem Gerät, nur für diese Sitzung).
  const [modes, setModes] = useState<Record<string, Mode>>({});
  // „Ohne Regelwerk weiter“: diese Figuren öffnen den Bogen statt des Assistenten (gemerkt auf dem Gerät).
  const skipKey = `weltwerk.spieler.ohneRegeln.${invite.table}`;
  const [skipped, setSkipped] = useState<string[]>(() => readStored<string[]>(skipKey) ?? []);
  // Aufstieg: Rahmen je Figur, beim Öffnen festgehalten (base = Stufen, die schon standen; danach ändert er sich).
  const [leveling, setLeveling] = useState<Record<string, LevelRange>>({});
  // Ausgangsstufe eines angefangenen Sprungs je Figur, auf dem Gerät gemerkt: der Aufstieg schreibt beim Öffnen schon
  // alle Stufen bis zur Freigabe; nach Neuladen bleibt so der Schritt Klasse, und „Abbrechen“ nimmt den Sprung zurück.
  const jumpKey = `weltwerk.spieler.aufstieg.${invite.table}`;
  const jumpStart = (id: string): number | null => readStored<Record<string, number>>(jumpKey)?.[id] ?? null;
  const setJumpStart = (id: string, base: number | null) => {
    const all = { ...(readStored<Record<string, number>>(jumpKey) ?? {}) };
    if (base === null) {
      if (!(id in all)) return;
      delete all[id];
    } else all[id] = base;
    writeStored(jumpKey, Object.keys(all).length ? all : null);
  };
  // Zuletzt gesehene Freigabe je Figur – eine neue meldet die App einmal ruhig.
  const releases = useRef<Record<string, number | null>>({});

  const go = (next: Tab) => {
    if (next === tab) return;
    scroll.current[tab] = window.scrollY;
    setTab(next);
    if (next === 'shown') setUnseen(false);
  };

  useEffect(() => {
    window.scrollTo(0, scroll.current[tab]);
  }, [tab]);

  useEffect(() => {
    if (state.shownCount <= seenCount.current) return;
    seenCount.current = state.shownCount;
    if (editing()) setUnseen(true);
    else go('shown');
    // Auslösen soll allein ein neues Zeigen.
  }, [state.shownCount]);

  // Gilt der Schlüssel nicht (mehr), erst den anderen bekannten desselben Spielers versuchen (Symbol mit altem Link).
  useEffect(() => {
    if (state.status === 'refused' && !fallingBack && onRefused?.()) setFallingBack(true);
    // Auslösen soll allein die Ablehnung.
  }, [state.status]);

  // Eine neue Freigabe, während die App offen ist: ruhig Bescheid geben.
  useEffect(() => {
    if (rules.updated) showNotice('Der Spielleiter hat das Regelwerk aktualisiert.');
    // Auslösen soll allein eine neue Freigabe.
  }, [rules.updated, rules.release?.index]);

  const mineAll = state.chars.filter((c) => c.owner === invite.player);
  const current = mineAll.find((c) => c.id === selected) ?? mineAll[0] ?? null;

  // Eine neue Freigabe des Aufstiegs, während die App offen ist: einmal ruhig Bescheid geben.
  useEffect(() => {
    for (const c of mineAll) {
      const r = releasedLevel(c.e);
      const known = c.id in releases.current;
      const was = releases.current[c.id] ?? null;
      releases.current[c.id] = r;
      if (!known || r === null || (was !== null && r <= was)) continue;
      const to = levelUpTo(c.e);
      const text = to === null ? null : to === r ? `Aufstieg auf Stufe ${to} freigegeben.` : `Aufstieg bis Stufe ${r} freigegeben.`;
      if (text) showNotice(mineAll.length > 1 ? `${charName(c.e) || 'Deine Figur'}: ${text}` : text);
    }
    // Ein gemerkter Sprung ohne offenen Aufstieg (alle Würfe da, App ohne „Fertig“ verlassen) ist erledigt.
    for (const c of mineAll) if (leveling[c.id] === undefined && levelUpTarget(c.e) === null) setJumpStart(c.id, null);
    // Auslösen sollen allein neue Stände der Figuren.
  }, [state.chars]);
  const derived = useMemo(
    () => (rules.lookup && state.fieldSet && current ? characterDerived(rules.lookup, state.fieldSet.fields, current.e) : null),
    [rules.lookup, state.fieldSet, current],
  );

  if (state.status === 'refused') return fallingBack ? null : <PasteInvite text={state.refusal} onInvite={onInvite} />;

  const mine = mineAll;
  const char = current;
  /**
   * Was eine Figur beim Öffnen zeigt: fertig gebaut („Zum Bogen“ gedrückt), „ohne Regelwerk weiter“ oder ein Bogen von
   * Hand (eigene Werte, keine Wahlen) → Bogen; sonst der Bauassistent.
   */
  const modeOf = (id: string, e: CharEntries): Mode => {
    const chosen = modes[id];
    if (chosen === 'levelup' && leveling[id] === undefined) return 'sheet';
    if (chosen) return chosen;
    if (buildView(e).built || skipped.includes(id)) return 'sheet';
    if (!usesBuild(e) && Object.keys(viewOf(e).values).length > 0) return 'sheet';
    return 'build';
  };
  const setMode = (id: string, m: Mode) => setModes((all) => ({ ...all, [id]: m }));
  const openLevelUp = (id: string, e: CharEntries) => {
    const range = resumeLevelUpRange(e, jumpStart(id));
    if (range === null) return;
    setJumpStart(id, range.base);
    setLeveling((all) => ({ ...all, [id]: range }));
    setMode(id, 'levelup');
    // Der Hinweis „Aufstieg … freigegeben“ ist damit erledigt.
    if (state.notice?.includes('freigegeben')) dismissNotice();
    window.scrollTo(0, 0);
  };
  const closeLevelUp = (id: string) => {
    setJumpStart(id, null);
    setLeveling((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
    setMode(id, 'sheet');
    window.scrollTo(0, 0);
  };
  const pick = (id: string) => {
    setSelected(id);
    writeStored(selectKey, id);
  };

  const status =
    state.status === 'online'
      ? pending
        ? 'Am Tisch · speichert …'
        : 'Am Tisch'
      : state.status === 'offline'
        ? pending
          ? 'Ohne Verbindung – deine Änderungen bleiben auf dem Gerät'
          : 'Ohne Verbindung – versuche es wieder …'
        : 'Verbinde …';

  // Der Knopf nennt die Stufe, bis zu der der Assistent gleich springt (Freigabe), nicht nur die nächste.
  const target = char ? levelUpButtonTo(char.e, levelUpTarget(char.e)) : null;
  let sheet;
  if (!state.ready) sheet = null;
  else if (char && modeOf(char.id, char.e) === 'levelup')
    sheet = <LevelUp key={`${char.id}:${leveling[char.id]?.base}`} char={char} rules={rules} range={leveling[char.id]!} fieldSet={state.fieldSet} onChange={(c) => change(char.id, c)} onClose={() => closeLevelUp(char.id)} />;
  else if (char && modeOf(char.id, char.e) === 'build')
    sheet = (
      <Build
        invite={invite}
        char={char}
        fieldSet={state.fieldSet}
        rules={rules}
        onChange={(c) => change(char.id, c)}
        onNotice={showNotice}
        onClose={() => setMode(char.id, 'sheet')}
        onSkip={() => {
          const next = [...new Set([...skipped, char.id])];
          setSkipped(next);
          writeStored(skipKey, next);
          setMode(char.id, 'sheet');
        }}
      />
    );
  else if (char)
    sheet = (
      <Sheet
        invite={invite}
        char={char}
        fieldSet={state.fieldSet}
        derived={derived}
        rules={rules}
        onChange={(c) => change(char.id, c)}
        onNotice={showNotice}
        onBuild={() => {
          setMode(char.id, 'build');
          window.scrollTo(0, 0);
        }}
        {...(target !== null ? { onLevelUp: () => openLevelUp(char.id, char.e), levelUpTo: target } : {})}
      />
    );
  else if (state.serverChars === null) sheet = <p className="quiet pane-note">{state.status === 'offline' ? 'Ohne Verbindung. Sobald der Tisch erreichbar ist, geht es weiter.' : 'Verbinde mit dem Tisch …'}</p>;
  else if (state.serverChars.length > 0) sheet = <p className="quiet pane-note">Deine Figur wird geladen …</p>;
  else sheet = <CreateChar invite={invite} onCreate={(name, image) => pick(create(name, image))} />;

  return (
    <div className="table">
      <header className="bar">
        <span className={`dot ${state.status}`} title={state.status === 'online' ? 'Verbunden' : 'Nicht verbunden'} />
        <span className="bar-status">{status}</span>
        {mine.length > 1 && (
          <select className="char-pick" value={char?.id ?? ''} onChange={(e) => pick(e.target.value)} aria-label="Figur">
            {mine.map((c) => (
              <option key={c.id} value={c.id}>
                {charName(c.e) || 'Ohne Namen'}
              </option>
            ))}
          </select>
        )}
        {state.player && <span className="bar-name">{state.player.name}</span>}
      </header>
      {state.notice && (
        <div className="notice" role="status">
          <span>{state.notice}</span>
          <button type="button" className="text-btn" onClick={dismissNotice}>
            Schließen
          </button>
        </div>
      )}
      {hint && (
        <HomeHint
          onDone={() => {
            dismissHomeHint();
            setHint(false);
          }}
        />
      )}
      <main className="panes">
        <div className="pane" hidden={tab !== 'sheet'}>
          {sheet}
        </div>
        <div className="pane pane-shown" hidden={tab !== 'shown'}>
          <Shown invite={invite} shown={state.shown} past={state.past} />
        </div>
      </main>
      <nav className="tabs" aria-label="Bereiche">
        <button type="button" className={tab === 'sheet' ? 'on' : ''} aria-current={tab === 'sheet'} onClick={() => go('sheet')}>
          Bogen
        </button>
        <button type="button" className={tab === 'shown' ? 'on' : ''} aria-current={tab === 'shown'} onClick={() => go('shown')}>
          Gezeigt
          {unseen && <span className="tab-dot" aria-label="Neu" />}
        </button>
      </nav>
    </div>
  );
}
