/**
 * „Dateien importieren …“, Artikel: jede Markdown-Datei wird eine Seite mit ihrem ganzen Text, Ordner werden zu
 * Oberseiten (wie in Obsidian). Anders als „Aus Text übernehmen“ wird nichts zerlegt und nichts als Regel gedeutet.
 *
 * Titel: `title` im Vorspann, sonst die Überschrift erster Ebene am Anfang, sonst der Dateiname. `[[Seite]]` und
 * Verweise auf andere Dateien werden zu Verweisen, wenn es die Seite gibt oder sie gerade mitkommt – sonst bleibt der
 * Text stehen. Weitere Angaben im Vorspann werden Felder in der Seitenleiste. Rein und deterministisch.
 */
import { linkLabel } from './links';
import { cleanAliases, newPage } from './pages';
import { frontMatter, markdownToBlocks, stripComments, yamlList } from './pasteMarkdown';
import { pasteBlocksToDoc } from './pastePages';
import { titleFromFileName } from './pasteBulk';
import { normalize } from './search';
import { flagsFor } from './areas';
import { orderAfterLast, sectionOf, type TreeIndex } from './tree';
import type { DocNode, Page, Section, SidebarBlock } from './types';

export interface ArticleFile {
  /** Dateiname, bei Ordnern mit Weg („Orte/Taverne.md“). */
  name: string;
  text: string;
}

export interface ArticleItem {
  /** Weg ohne Endung – eindeutig je Datei. */
  key: string;
  file: string;
  title: string;
  aliases: string[];
  fields: [string, string][];
  /** Text ohne Vorspann, Kommentare und Titelzeile. */
  body: string[];
  hints: string[];
}

const nameKey = (s: string): string => normalize(s.trim().replace(/\s+/g, ' '));
const cleanPath = (name: string): string => name.replace(/\\/g, '/').replace(/^\/+/, '');
const withoutExt = (path: string): string => path.replace(/\.(?:md|markdown|txt|text)$/i, '');
const baseOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const dirOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

// ---------------------------------------------------------------- Lesen

/** Angaben, die nur das andere Programm brauchte. */
const TECHNICAL = /^(?:title|titel|alias|aliases|css-?class(?:es)?|publish|permalink|kanban-plugin|position|banner.*|cover|obsidian.*)$/i;
const FENCE = /^\s{0,3}(```+|~~~+)\s*([^\s`]*)/;
const RULE_LINE = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;

const unquote = (s: string): string => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim();

function frontFields(head: readonly string[]): { title: string; fields: [string, string][] } {
  let title = '';
  const fields: [string, string][] = [];
  head.forEach((line, i) => {
    const m = /^([^\s#:-][^:]*):(?:\s+(.*)|\s*)$/.exec(line);
    if (!m) return;
    const name = unquote(m[1] ?? '');
    const raw = m[2] ?? '';
    // Mehrzeiliger Text („|“, „>“): die eingerückten Zeilen darunter.
    const rest = head.slice(i + 1);
    const stop = rest.findIndex((l) => l.trim() !== '' && !/^\s/.test(l) && !/^-\s/.test(l));
    const block = stop < 0 ? rest : rest.slice(0, stop);
    const value = /^[|>][+-]?$/.test(raw.trim())
      ? block.map((l) => l.trim()).join(' ').trim()
      : raw.trim() !== '' && !raw.trim().startsWith('[')
        ? unquote(raw)
        : yamlList(raw, block).join(', ') || block.map((l) => l.trim()).filter((l) => l !== '').join(', ');
    if (/^titel$|^title$/i.test(name)) title = value;
    if (TECHNICAL.test(name)) return;
    if (value !== '') fields.push([name === 'tags' ? 'Tags' : name, value.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')]);
  });
  return { title, fields };
}

const plainInline = (s: string): string =>
  (markdownToBlocks(s).blocks[0] as { c?: { text: string }[] } | undefined)?.c?.map((x) => x.text).join('').trim() ?? '';

export function readArticle(file: ArticleFile): ArticleItem {
  const path = withoutExt(cleanPath(file.name));
  const lines = file.text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  const { meta, body } = frontMatter(lines);
  const front = body.length < lines.length ? frontFields(lines.slice(1, lines.length - body.length - 1)) : { title: '', fields: [] };
  const clean = stripComments(body);
  const text = [...clean.lines];
  while (text.length && text[0]!.trim() === '') text.shift();
  const h1 = /^#\s+(.*?)\s*#*\s*$/.exec(text[0] ?? '');
  const setext = !h1 && (text[0] ?? '').trim() !== '' && /^\s*=+\s*$/.test(text[1] ?? '');
  const heading = h1 ? plainInline(h1[1] ?? '') : setext ? plainInline(text[0]!) : '';
  const title = front.title || heading || titleFromFileName(baseOf(path)) || 'Ohne Titel';
  if (heading !== '' && nameKey(heading) === nameKey(title)) text.splice(0, setext ? 2 : 1);
  const hints: string[] = [];
  if (clean.count) hints.push(`${clean.count === 1 ? 'Ein verborgener Kommentar wird' : `${clean.count} verborgene Kommentare werden`} nicht übernommen`);
  const images = (text.join('\n').match(IMAGE) ?? []).length;
  if (images) hints.push(`${images === 1 ? 'Ein Bild kommt' : `${images} Bilder kommen`} nicht mit – im Text steht der Dateiname`);
  return { key: path, file: file.name, title, aliases: cleanAliases(meta.aliases, title), fields: front.fields, body: text, hints };
}

// ---------------------------------------------------------------- Text → Seite

const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i;
const IMAGE = /!\[\[[^\]]*\.(?:png|jpe?g|gif|webp|avif|svg|bmp)(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\([^)]*\)/gi;

/** Findet die Seite zu einem Ziel aus dem Text; null = gibt es nicht. */
export type LinkFinder = (target: string) => { id: string; title: string } | null;

type Token = { text: string; page?: { id: string; title: string; /** Eigener Text im Verweis („[[Hafen|am Kai]]“). */ own: boolean }; mark?: { type: string; attrs?: Record<string, unknown> } };
const TOKEN = /\uE000(\d+)\uE001/;

/** Verweise, Bilder und Code als Platzhalter, damit sie das Lesen des Markdowns unbeschadet überstehen. */
function tokenize(text: string, find: LinkFinder, tokens: Token[]): string {
  const put = (t: Token): string => {
    tokens.push(t);
    return `\uE000${tokens.length - 1}\uE001`;
  };
  const page = (target: string, label: string, own: boolean): string => {
    const hit = find(target);
    return put(hit ? { text: label, page: { ...hit, own } } : { text: label });
  };
  const wiki = (inner: string): string => {
    const [target = '', ...rest] = inner.split(/\\?\|/);
    const name = target.split('#')[0]!.trim();
    const own = rest.join('|').trim();
    const label = own || baseOf(withoutExt(name)) || target.replace(/^#+/, '').trim();
    return name === '' ? put({ text: label }) : page(name, label, own !== '');
  };
  return text
    .replace(/(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, (_m, _q: string, code: string) => put({ text: code.trim(), mark: { type: 'code' } }))
    .replace(/!\[\[([^\]]*)\]\]/g, (_m, inner: string) => {
      const target = inner.split('|')[0]!.trim();
      return IMAGE_EXT.test(target) ? put({ text: `[Bild: ${baseOf(target)}]` }) : wiki(inner);
    })
    .replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_m, alt: string, src: string) => put({ text: `[Bild: ${alt.trim() || baseOf(src.split(/\s/)[0] ?? '')}]` }))
    .replace(/\[\[([^\]\n]+)\]\]/g, (_m, inner: string) => wiki(inner))
    .replace(/\[([^\]\n]+)\]\(((?:[^()\n]|\([^()\n]*\))*)\)/g, (_m, label: string, rawUrl: string) => {
      const url = rawUrl.trim().replace(/\s+"[^"]*"$/, '').replace(/^<(.*)>$/, '$1');
      const shown = label.replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, '$1');
      if (/^(?:https?:|mailto:)/i.test(url)) return put({ text: shown, mark: { type: 'link', attrs: { href: url } } });
      let target = url.split('#')[0] ?? '';
      try {
        target = decodeURIComponent(target);
      } catch {
        // Kein gültig kodierter Weg: wie geschrieben.
      }
      return target === '' ? put({ text: shown }) : page(target.replace(/^(?:\.{1,2}\/)+/, ''), shown, true);
    })
    .replace(/~~([^~\n]+)~~/g, (_m, inner: string) => put({ text: inner, mark: { type: 'strike' } }))
    .replace(/==([^=\n]+)==/g, '$1');
}

/** Platzhalter in fertigen Knoten durch Verweise und ausgezeichneten Text ersetzen. */
function resolve(nodes: readonly DocNode[], tokens: readonly Token[]): DocNode[] {
  return nodes.flatMap((n): DocNode[] => {
    if (n.type !== 'text') return [n.content ? { ...n, content: resolve(n.content, tokens) } : n];
    const out: DocNode[] = [];
    let rest = n.text ?? '';
    const push = (text: string, extra?: Token['mark']) => {
      if (text === '') return;
      // Code verträgt keine weiteren Auszeichnungen.
      const marks = extra?.type === 'code' ? [extra] : [...(extra ? [extra] : []), ...(n.marks ?? [])];
      out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text });
    };
    for (let m = TOKEN.exec(rest); m; m = TOKEN.exec(rest)) {
      push(rest.slice(0, m.index));
      const t = tokens[Number(m[1])];
      // Platzhalter können ineinander stecken (Code in einem Verweis).
      if (t) {
        const label = expand(t.text, tokens);
        if (t.page) {
          // Ein Verweis zeigt immer den Titel der Seite. Damit der Satz bleibt, stehen eigene Worte als Text daneben:
          // „die [Wirtin]“, „am Kai ([Hafen])“.
          const { id, title, own } = t.page;
          const link: DocNode = { type: 'pageLink', attrs: { id, label: own ? label : title } };
          const at = label.indexOf(title);
          if (!own || linkLabel(title, label) === label) out.push(link);
          else {
            push(at >= 0 ? label.slice(0, at) : `${label} (`);
            out.push({ type: 'pageLink', attrs: { id, label: title } });
            push(at >= 0 ? label.slice(at + title.length) : ')');
          }
        }
        else push(label, t.mark);
      }
      rest = rest.slice(m.index + m[0].length);
    }
    push(rest);
    return out;
  });
}

const expand = (text: string, tokens: readonly Token[]): string =>
  text.replace(/\uE000(\d+)\uE001/g, (_m, i: string) => expand(tokens[Number(i)]?.text ?? '', tokens));

const CALLOUTS: [RegExp, string][] = [
  [/^(?:danger|warning|caution|attention|error|bug|fail(?:ure)?|missing)$/, 'danger'],
  [/^(?:tip|hint|idea|important|success|check|done)$/, 'idea'],
  [/^(?:note|quote|cite|abstract|summary|example)$/, 'note'],
];

/** Zeilen → TipTap-Knoten: Kästen, Zitate, Code, Aufgaben und Trennlinien eigens, alles andere über den Markdown-Leser. */
export function articleNodes(lines: readonly string[], find: LinkFinder): DocNode[] {
  const out: DocNode[] = [];
  let plain: string[] = [];
  const convert = (md: string): DocNode[] => {
    const tokens: Token[] = [];
    // Eine Leerzeile vorn, damit „---“ nie als Vorspann gilt.
    const { blocks } = markdownToBlocks(`\n${tokenize(md, find, tokens)}`);
    const nodes = blocks.flatMap((b): DocNode[] => {
      if (b.type !== 'h') return pasteBlocksToDoc([b]);
      const content = pasteBlocksToDoc([{ type: 'p', c: b.c }])[0]?.content;
      return [{ type: 'heading', attrs: { level: Math.min(3, b.level) }, ...(content ? { content } : {}) }];
    });
    return resolve(nodes, tokens);
  };
  const flush = () => {
    if (plain.some((l) => l.trim() !== '')) out.push(...convert(plain.join('\n')));
    plain = [];
  };
  const box = (type: string, inner: DocNode[], attrs?: Record<string, unknown>) =>
    out.push({ type, ...(attrs ? { attrs } : {}), content: inner.length ? inner : [{ type: 'paragraph' }] });

  for (let k = 0; k < lines.length; k++) {
    const line = lines[k]!;
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      for (k++; k < lines.length && !lines[k]!.trim().startsWith(fence[1]!); k++) body.push(lines[k]!);
      const text = body.join('\n');
      out.push({ type: 'codeBlock', attrs: { language: fence[2] || null }, ...(text !== '' ? { content: [{ type: 'text', text }] } : {}) });
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      flush();
      const inner: string[] = [];
      for (; k < lines.length && /^\s{0,3}>/.test(lines[k]!); k++) inner.push(lines[k]!.replace(/^\s{0,3}>\s?/, ''));
      k--;
      const callout = /^\[!([^\]|]+)[^\]]*\][+-]?\s*(.*)$/.exec((inner[0] ?? '').trim());
      if (!callout) {
        box('blockquote', articleNodes(inner, find));
        continue;
      }
      const kind = (callout[1] ?? '').trim().toLowerCase();
      const title = (callout[2] ?? '').trim();
      const content = articleNodes([...(title ? [`**${title.replace(/^\*\*(.*)\*\*$/, '$1')}**`, ''] : []), ...inner.slice(1)], find);
      if (/^(?:secret|geheimnis|gm|dm)$/.test(kind)) box('secret', content);
      else box('callout', content, { kind: CALLOUTS.find(([re]) => re.test(kind))?.[1] ?? 'info' });
      continue;
    }
    const task = /^[-*+]\s+\[([ xX])\]\s+(.*)$/;
    if (task.test(line)) {
      flush();
      const items: DocNode[] = [];
      for (; k < lines.length && task.test(lines[k]!); k++) {
        const m = task.exec(lines[k]!)!;
        const sub: string[] = [];
        while (k + 1 < lines.length && /^(?:\s{2,}|\t)\S/.test(lines[k + 1]!)) sub.push(lines[++k]!);
        const indent = Math.min(...sub.map((l) => /^\s*/.exec(l)![0].length));
        const first = convert(m[2] ?? '')[0];
        items.push({
          type: 'taskItem',
          attrs: { checked: m[1] !== ' ' },
          content: [first?.type === 'paragraph' ? first : { type: 'paragraph' }, ...articleNodes(sub.map((l) => l.slice(indent)), find)],
        });
      }
      k--;
      out.push({ type: 'taskList', content: items });
      continue;
    }
    if (RULE_LINE.test(line)) {
      const above = plain[plain.length - 1] ?? '';
      // Unterstrichene Überschrift („Titel“ und darunter „---“).
      if (/^\s*-+\s*$/.test(line) && above.trim() !== '' && !/^\s*(?:#|[-*+]\s|\d+[.)]\s|\|)/.test(above)) {
        plain[plain.length - 1] = `## ${above.trim()}`;
        continue;
      }
      flush();
      out.push({ type: 'horizontalRule' });
      continue;
    }
    plain.push(line);
  }
  flush();
  return out;
}

// ---------------------------------------------------------------- Plan

/** Gibt es in diesem Bereich schon eine Seite dieses Namens? Nur ein Hinweis. */
export function pageNamed(pages: Iterable<Page>, section: Section, title: string): Page | undefined {
  const key = nameKey(title);
  for (const p of pages) if (p.deletedAt === null && sectionOf(p) === section && (nameKey(p.title) === key || p.aliases.some((a) => nameKey(a) === key))) return p;
  return undefined;
}

/** Gemeinsamen obersten Ordner weglassen: wer einen Ordner ablegt, meint seinen Inhalt. */
export function dropCommonFolder(files: readonly ArticleFile[]): ArticleFile[] {
  let out = files.map((f) => ({ ...f, name: cleanPath(f.name) }));
  for (;;) {
    const top = out[0]?.name.split('/')[0];
    if (top === undefined || !out.every((f) => f.name.startsWith(`${top}/`))) return out;
    out = out.map((f) => ({ ...f, name: f.name.slice(top.length + 1) }));
  }
}

const byName = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export interface ArticlePlan {
  pages: Page[];
  /** Seite je Artikel (Schlüssel des Artikels → Kennung). */
  idOf: Record<string, string>;
  /** Ziele von `[[…]]`, zu denen es keine Seite gibt. */
  missing: string[];
}

export function planArticles(items: readonly ArticleItem[], tree: TreeIndex, pages: readonly Page[], section: Section, makeId: () => string, now: number): ArticlePlan {
  const flags = flagsFor(section);
  const idOf: Record<string, string> = {};
  for (const it of items) idOf[it.key] = makeId();

  // Namen → Seite: erst, was gerade kommt (Weg, Dateiname, Titel, Zweitnamen), dann, was es schon gibt.
  const names = new Map<string, string>();
  const know = (name: string, id: string) => {
    const k = nameKey(name);
    if (k !== '' && !names.has(k)) names.set(k, id);
  };
  for (const it of items) know(it.key, idOf[it.key]!);
  for (const it of items) know(baseOf(it.key), idOf[it.key]!);
  for (const it of items) [it.title, ...it.aliases].forEach((n) => know(n, idOf[it.key]!));
  const alive = pages.filter((p) => p.deletedAt === null && !p.isTemplate);
  for (const p of alive) know(p.title, p.id);
  for (const p of alive) p.aliases.forEach((a) => know(a, p.id));
  const titles = new Map([...alive.map((p): [string, string] => [p.id, p.title.trim() || 'Ohne Titel']), ...items.map((it): [string, string] => [idOf[it.key]!, it.title])]);
  const missing = new Set<string>();
  const find: LinkFinder = (target) => {
    const t = withoutExt(cleanPath(target));
    const id = names.get(nameKey(t)) ?? names.get(nameKey(baseOf(t)));
    const title = id === undefined ? undefined : titles.get(id);
    if (id === undefined || title === undefined) {
      missing.add(t);
      return null;
    }
    return { id, title };
  };

  const out: Page[] = [];
  const nextOrder = new Map<string | null, number>();
  const orderIn = (parentId: string | null): number => {
    const n = nextOrder.get(parentId) ?? orderAfterLast(tree.children(parentId, section));
    nextOrder.set(parentId, n + 1);
    return n;
  };
  const add = (id: string, parentId: string | null, title: string): Page => {
    const page = newPage({ id, parentId, order: orderIn(parentId), now, title, isTemplate: flags.isTemplate, story: flags.story, area: flags.area });
    out.push(page);
    return page;
  };

  // Ordner: die gleichnamige Datei (daneben oder darin) ist die Oberseite, sonst eine vorhandene oder neue leere Seite.
  const byKey = new Map(items.map((it) => [it.key, it]));
  const noteOf = (dir: string): ArticleItem | undefined => byKey.get(dir) ?? byKey.get(`${dir}/${baseOf(dir)}`);
  const done = new Set<string>();
  const dirIds = new Map<string, string>();
  const dirPage = (dir: string): string | null => {
    if (dir === '') return null;
    const known = dirIds.get(dir);
    if (known) return known;
    const note = noteOf(dir);
    if (note) {
      dirIds.set(dir, idOf[note.key]!);
      addArticle(note, dirPage(dirOf(dir)));
      return idOf[note.key]!;
    }
    const parentId = dirPage(dirOf(dir));
    const same = tree.children(parentId, section).find((p) => nameKey(p.title) === nameKey(baseOf(dir)));
    const id = same?.id ?? makeId();
    dirIds.set(dir, id);
    if (!same) add(id, parentId, baseOf(dir));
    return id;
  };
  const addArticle = (it: ArticleItem, parentId: string | null) => {
    if (done.has(it.key)) return;
    done.add(it.key);
    const id = idOf[it.key]!;
    const page = add(id, parentId, it.title);
    const nodes = articleNodes(it.body, find);
    if (nodes[nodes.length - 1]?.type !== 'paragraph') nodes.push({ type: 'paragraph' });
    page.content = { type: 'doc', content: nodes };
    page.aliases = it.aliases;
    if (it.fields.length) {
      const block: SidebarBlock = { id: `${id}-fields`, kind: 'fields', rows: it.fields.map(([name, value], i) => ({ id: `${id}-f${i}`, name, value })) };
      page.blocks = [block];
    }
  };
  for (const it of [...items].sort((a, b) => byName.compare(a.key, b.key))) {
    const dir = dirOf(it.key);
    // Eine Ordnerseite legt sich beim ersten Kind selbst an; hier nur, wenn sie noch fehlt.
    if (dir !== '' && noteOf(dir) === it) dirPage(dir);
    else addArticle(it, dirPage(dir));
  }
  return { pages: out, idOf, missing: [...missing] };
}
