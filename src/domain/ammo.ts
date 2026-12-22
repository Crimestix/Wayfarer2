/**
 * Geschosse: welche Art ein Gegenstand ist („Pfeile“, „Armbrustbolzen“), welche eine Waffe verschießt („Geschosse
 * (Reichweite 24/96, Pfeil)“) und was ein Stück wiegt und kostet (Tabelle „Geschosse“, SRD 5.2.1 – dort je Bündel).
 * Gezählt wird nur, was im Inventar steht; ohne Geschosse sperrt nichts. Rein.
 */
export type AmmoKind = 'arrow' | 'bolt' | 'needle' | 'sling' | 'bullet';

/** Gewicht je Stück (kg) und Preis, wie man sie kauft. */
const AMMO: Record<AmmoKind, { weight: number; cost: string; one: string; many: string }> = {
  arrow: { weight: 0.025, cost: '1 GM je 20', one: 'Pfeil', many: 'Pfeile' },
  bolt: { weight: 0.0375, cost: '1 GM je 20', one: 'Bolzen', many: 'Bolzen' },
  needle: { weight: 0.01, cost: '1 GM je 50', one: 'Blasrohrpfeil', many: 'Blasrohrpfeile' },
  sling: { weight: 0.0375, cost: '4 KM je 20', one: 'Schleuderkugel', many: 'Schleuderkugeln' },
  bullet: { weight: 0.1, cost: '3 GM je 10', one: 'Kugel', many: 'Kugeln' },
};

/** Art der Geschosse nach dem Namen des Gegenstands; null = keine Geschosse (Wurfpfeil, Köcher, Behälter). */
export function ammoOf(name: string): AmmoKind | null {
  const t = name.toLocaleLowerCase('de').trim();
  if (/köcher|behälter|beutel|quiver|\bcase\b|\bpouch\b|wurfpfeil/.test(t)) return null;
  // Eine Kugel als Zauberfokus („Arkaner Fokus (Kugel)“) oder mit eigenem Namen („Kugel der …“) verschießt niemand.
  if (/fokus|\bfocus\b|(?:^|[^a-zäöüß])kugel (?:der|des|von)\b/.test(t)) return null;
  if (/blasrohr(?:pfeil|nadel)|\((?:für )?(?:das )?blasrohr\)|blowgun needle/.test(t)) return 'needle';
  if (/(?:^|[^a-zäöüß])(?:armbrust)?bolzen\b|\bbolts?\b/.test(t)) return 'bolt';
  if (/(?:^|[^a-zäöüß])pfeile?n?(?![a-zäöüß])|\barrows?\b/.test(t)) return 'arrow';
  if (/schleuder(?:kugel|stein|geschoss)|\(schleuder\)|sling bullet/.test(t)) return 'sling';
  if (/(?:^|[^a-zäöüß])kugeln?(?![a-zäöüß])|\(feuerwaffe\)|\bbullets?\b/.test(t)) return 'bullet';
  return null;
}

/**
 * Dasselbe für einen Gegenstand mit Seite: Waffe, Rüstung, Zauberfokus oder magischer Gegenstand ist nie ein Geschoss –
 * außer die Seite selbst sagt es (`isAmmo`: „Geschoss +1“).
 */
export function itemAmmo(name: string, page: { kind: string; isAmmo: boolean } | null): AmmoKind | null {
  return page && !page.isAmmo && page.kind !== 'gear' ? null : ammoOf(name);
}

/** Was die Waffe verschießt: aus ihren Eigenschaften, sonst aus ihrem Namen; null = nichts Bekanntes. */
export function weaponAmmo(properties: string, title: string): AmmoKind | null {
  const named = /(?:geschosse|munition|ammunition)\s*\(([^)]*)\)/i.exec(properties)?.[1];
  if (named === undefined && !/geschosse|munition|ammunition/i.test(properties)) return null;
  const kind = ammoOf((named ?? '').split(/[,;]/).at(-1) ?? '');
  if (kind === 'bullet') return /schleuder|sling/i.test(title) ? 'sling' : 'bullet';
  if (kind) return kind;
  const t = title.toLocaleLowerCase('de');
  return /armbrust|crossbow/.test(t) ? 'bolt' : /blasrohr|blowgun/.test(t) ? 'needle' : /bogen|bow/.test(t) ? 'arrow' : /schleuder|sling/.test(t) ? 'sling' : null;
}

/** Passt dieser Gegenstand zur Waffe? „Kugeln“ ohne Zusatz passen auch in die Schleuder. */
export const ammoFits = (item: AmmoKind | null, weapon: AmmoKind): boolean => item === weapon || (item === 'bullet' && weapon === 'sling');

/** Gewicht je Stück und Preis, wenn die Seite nur „Variiert“ nennt; null = keine Geschosse. */
export function ammoInfo(name: string): { weight: number; cost: string } | null {
  const k = ammoOf(name);
  return k ? { weight: AMMO[k].weight, cost: AMMO[k].cost } : null;
}

/** „noch 19 Pfeile“, „noch 1 Pfeil“, „keine Pfeile mehr“. */
export function ammoText(kind: AmmoKind, qty: number): string {
  const x = AMMO[kind];
  return qty <= 0 ? `keine ${x.many} mehr` : `noch ${qty} ${qty === 1 ? x.one : x.many}`;
}

/** Name eines Stücks („Pfeil“). */
export const ammoOne = (kind: AmmoKind): string => AMMO[kind].one;
