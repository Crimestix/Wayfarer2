/**
 * Der Tisch eines Spielers in der App: Verbindung, „Gezeigt“, Bogen und Figuren. Jede Änderung bekommt sofort einen
 * Stempel und landet auf dem Gerät (IndexedDB, Ausgang); hinaus geht sie gebündelt nach 1,5 s, sofort beim Verlassen
 * eines Feldes und wenn die App in den Hintergrund geht. Erst die Bestätigung des Dienstes leert den Ausgang.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { P, stampClock, type CharEntries, type StampClock } from '../src/domain/charDoc';
import type { CharMeta, CharacterFieldSet, PlayerRef, RefusedMessage, RulesRelease, ServerMessage, ShownItem } from '../src/domain/playerProtocol';
import { stampChanges, type CharChanges } from '../src/domain/sheet';
import { hasOutbox, latestStamp, loadChars, loadTable, pushesOf, reupload, saveChar, saveTable, withAck, withLocal, withRefused, withServer, type LocalChar } from './charStore';
import { deviceId, randomToken, TableLink, type LinkStatus, type PlayerInvite } from './session';

/** Bündeln: so lange nach der letzten Änderung geht der Ausgang hinaus. */
const BATCH_MS = 1500;

export interface TableState {
  status: LinkStatus;
  refusal: string;
  /** Lokaler Stand ist geladen (vorher nichts anbieten). */
  ready: boolean;
  shown: ShownItem | null;
  past: ShownItem[];
  /** Zählt jedes neue Zeigen des Spielleiters (für den Hinweis am Reiter). */
  shownCount: number;
  player: PlayerRef | null;
  fieldSet: CharacterFieldSet | null;
  chars: LocalChar[];
  /** Figuren laut letztem hello; null = noch keines (dann nichts anlegen, sonst entstünde ein Doppel). */
  serverChars: CharMeta[] | null;
  notice: string | null;
  /** Freigegebenes Regelwerk laut Dienst: undefined = noch keine Antwort, null = keines (rulesCache merkt das Letzte). */
  rules: RulesRelease | null | undefined;
}

const REFUSED_NOTICE: Record<RefusedMessage['reason'], string> = {
  size: 'Eine Änderung war zu groß für den Tisch. Sie bleibt auf diesem Gerät.',
  owner: 'Diese Figur gehört am Tisch einem anderen Spieler. Die Änderung bleibt auf diesem Gerät.',
  limit: 'Du hast an diesem Tisch schon die höchste Zahl an Figuren. Die neue bleibt auf diesem Gerät.',
  missing: '',
  level: 'Diese Änderung darf nur der Spielleiter machen. Sie bleibt auf diesem Gerät.',
};

export function useTable(invite: PlayerInvite) {
  const [state, setState] = useState<TableState>({
    status: 'connecting',
    refusal: '',
    ready: false,
    shown: null,
    past: [],
    shownCount: 0,
    player: null,
    fieldSet: null,
    chars: [],
    serverChars: null,
    notice: null,
    rules: undefined,
  });
  const chars = useRef(new Map<string, LocalChar>());
  const link = useRef<TableLink | null>(null);
  const clock = useRef<StampClock>(stampClock(deviceId(), 0));
  const cache = useRef({ fieldSet: null as CharacterFieldSet | null, name: '', offset: 0 });
  const timer = useRef(0);
  const { table, player } = invite;

  const publish = useCallback(() => {
    setState((s) => ({ ...s, chars: [...chars.current.values()] }));
  }, []);

  const put = useCallback(
    (c: LocalChar) => {
      chars.current.set(c.id, c);
      saveChar(table, player, c);
    },
    [table, player],
  );

  /** Alles Offene hinausschicken (ohne Verbindung wartet es aufs Wiederverbinden). */
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    const l = link.current;
    if (!l?.online) return;
    for (const c of chars.current.values()) for (const p of pushesOf(c)) l.send(p);
  }, []);

  const later = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, BATCH_MS);
  }, [flush]);

  const newClock = useCallback((offset: number) => {
    const c = stampClock(deviceId(), offset);
    const seen = latestStamp([...chars.current.values()]);
    if (seen) c.observe(seen);
    // Der letzte eigene Stempel der alten Uhr bleibt die Untergrenze (streng steigend über den Wechsel hinweg).
    c.observe(clock.current());
    clock.current = c;
  }, []);

  const remember = useCallback(
    (patch: Partial<typeof cache.current>) => {
      cache.current = { ...cache.current, ...patch };
      saveTable(table, player, cache.current);
    },
    [table, player],
  );

  const onMessage = useCallback(
    (m: ServerMessage) => {
      switch (m.t) {
        case 'hello': {
          if (typeof m.serverTime === 'number') {
            const offset = m.serverTime - Date.now();
            newClock(offset);
            remember({ offset });
          }
          if (m.player) remember({ name: m.player.name });
          if (m.fieldSet !== undefined) remember({ fieldSet: m.fieldSet });
          // Figuren, die der Dienst nicht (mehr) kennt, gehen ganz wieder hinaus – die Kopie auf dem Gerät gilt.
          if (m.chars) {
            const listed = new Set(m.chars.map((c) => c.id));
            for (const c of chars.current.values()) if (c.known && !listed.has(c.id)) put(reupload(c));
          }
          const known: Record<string, number> = {};
          for (const c of chars.current.values()) if (c.known) known[c.id] = c.rev;
          link.current?.send({ t: 'sync', known });
          flush();
          setState((s) => ({
            ...s,
            shown: m.shown,
            past: m.history,
            player: m.player ?? s.player,
            fieldSet: m.fieldSet !== undefined ? m.fieldSet : s.fieldSet,
            serverChars: m.chars ?? s.serverChars ?? (m.player ? [] : null),
            chars: [...chars.current.values()],
            // Ein Dienst ohne Regelwerk (ältere Fassung) schickt nichts: dann gilt „nicht freigegeben“.
            rules: m.rules ?? null,
          }));
          return;
        }
        case 'shown':
          setState((s) => {
            const fresh = m.shown !== null && m.shown.id !== s.shown?.id;
            if (fresh) navigator.vibrate?.(40);
            return { ...s, shown: m.shown, past: m.history, shownCount: s.shownCount + (fresh ? 1 : 0) };
          });
          return;
        case 'char': {
          const seen = latestStamp([{ id: m.char, owner: m.owner, rev: m.rev, e: m.e, outbox: {}, known: true }]);
          if (seen) clock.current.observe(seen);
          put(withServer(chars.current.get(m.char) ?? null, m));
          publish();
          return;
        }
        case 'ack': {
          const c = chars.current.get(m.char);
          if (!c) return;
          put(withAck(c, m));
          publish();
          return;
        }
        case 'refused': {
          const c = chars.current.get(m.char);
          if (!c) return;
          put(withRefused(c, m));
          if (m.reason === 'missing') later();
          setState((s) => ({ ...s, chars: [...chars.current.values()], notice: REFUSED_NOTICE[m.reason] || s.notice }));
          return;
        }
        case 'rules':
          setState((s) => ({ ...s, rules: m.rules }));
          return;
        case 'fieldSet':
          remember({ fieldSet: m.fieldSet });
          setState((s) => ({ ...s, fieldSet: m.fieldSet }));
          return;
        default:
          return;
      }
    },
    [flush, later, newClock, publish, put, remember],
  );

  // Erst den Stand vom Gerät laden, dann verbinden (sonst überschriebe das Laden, was schon kam).
  useEffect(() => {
    let stopped = false;
    void Promise.all([loadChars(table, player), loadTable(table, player)]).then(([list, t]) => {
      if (stopped) return;
      chars.current = new Map(list.map((c) => [c.id, c]));
      if (t) cache.current = t;
      newClock(cache.current.offset);
      setState((s) => ({
        ...s,
        ready: true,
        chars: list,
        fieldSet: t?.fieldSet ?? null,
        player: t?.name ? { id: player, name: t.name } : s.player,
      }));
      const l = new TableLink(invite, {
        status: (status, refusal) => setState((s) => ({ ...s, status, refusal: refusal ?? s.refusal })),
        message: onMessage,
      });
      link.current = l;
      l.start();
    });
    return () => {
      stopped = true;
      window.clearTimeout(timer.current);
      link.current?.stop();
      link.current = null;
    };
  }, [invite, table, player, newClock, onMessage]);

  // Beim Verlassen eines Feldes sofort; geht die App in den Hintergrund, erst das Feld schließen (speichert), dann senden.
  useEffect(() => {
    const out = () => window.setTimeout(flush, 0);
    const hide = () => {
      if (document.visibilityState !== 'hidden') return;
      const a = document.activeElement;
      if (a instanceof HTMLElement && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur();
      flush();
    };
    const leave = () => {
      const a = document.activeElement;
      if (a instanceof HTMLElement) a.blur();
      flush();
    };
    document.addEventListener('focusout', out);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('focusout', out);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
    };
  }, [flush]);

  /** Änderung am Bogen: stempeln, auf dem Gerät sichern, gebündelt senden. */
  const change = useCallback(
    (charId: string, changes: CharChanges) => {
      const c = chars.current.get(charId);
      if (!c || Object.keys(changes).length === 0) return;
      put(withLocal(c, stampChanges(changes, clock.current())));
      publish();
      later();
    },
    [later, publish, put],
  );

  /** Neue Figur anlegen (Name, Bild optional); geht sofort hinaus. Gibt die Kennung zurück. */
  const create = useCallback(
    (name: string, image: string | null): string => {
      const id = randomToken(16);
      const changes: CharChanges = { name };
      if (image) changes[P.image] = image;
      const entries: CharEntries = stampChanges(changes, clock.current());
      put(withLocal({ id, owner: player, rev: 0, e: {}, outbox: {}, known: false }, entries));
      publish();
      flush();
      return id;
    },
    [flush, player, publish, put],
  );

  const dismissNotice = useCallback(() => setState((s) => ({ ...s, notice: null })), []);
  const showNotice = useCallback((notice: string) => setState((s) => ({ ...s, notice })), []);

  const pending = state.chars.some(hasOutbox);
  return { state, pending, change, create, flush, dismissNotice, showNotice };
}
