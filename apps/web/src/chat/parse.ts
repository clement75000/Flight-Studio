/**
 * The part of Markdown Claude writes in a chat, as plain data. The text may repeat words from files, so it is
 * not trusted: there is no HTML, no picture, and only web links. Everything else stays text.
 */
export type Inline =
  | { readonly t: 'text' | 'code'; readonly text: string }
  | { readonly t: 'bold' | 'italic'; readonly of: readonly Inline[] }
  | { readonly t: 'link'; readonly href: string; readonly host: string; readonly text: string };
export type Block =
  | { readonly t: 'heading'; readonly level: number; readonly of: readonly Inline[] }
  | { readonly t: 'text'; readonly of: readonly Inline[] }
  | { readonly t: 'code'; readonly text: string }
  | { readonly t: 'rule' }
  | { readonly t: 'quote'; readonly of: readonly Block[] }
  | {
      readonly t: 'list';
      readonly start: number | null;
      readonly items: readonly (readonly Block[])[];
    }
  | {
      readonly t: 'table';
      readonly head: readonly (readonly Inline[])[];
      readonly rows: readonly (readonly (readonly Inline[])[])[];
    };

const DEEP = 5;
/** How far a mark looks for its end. It keeps odd text from taking long. */
const REACH = 2000;

/** A web address that can be opened, or null. */
function web(address: string): { href: string; host: string } | null {
  if (!/^https?:\/\//i.test(address)) return null;
  try {
    const u = new URL(address);
    return u.username || u.password ? null : { href: u.href, host: u.host };
  } catch {
    return null;
  }
}

export function inline(text: string, deep = 0): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const push = (x: Inline) => {
    if (plain) out.push({ t: 'text', text: plain });
    plain = '';
    out.push(x);
  };
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    const until = (mark: string, from: number) => {
      const at = text.slice(from, from + REACH).indexOf(mark);
      return at < 0 ? -1 : from + at;
    };
    if (c === '\\' && /[\\`*_{}[\]()#+\-.!|>~]/.test(text.charAt(i + 1))) {
      plain += text.charAt(i + 1);
      i += 2;
      continue;
    }
    if (c === '`') {
      const mark = /^`+/.exec(text.slice(i, i + 20))?.[0] ?? '`';
      const end = until(mark, i + mark.length);
      if (end > 0) {
        push({ t: 'code', text: text.slice(i + mark.length, end).trim() });
        i = end + mark.length;
        continue;
      }
      plain += mark;
      i += mark.length;
      continue;
    }
    if ((c === '*' || c === '_') && deep < DEEP) {
      const mark = text.charAt(i + 1) === c ? c + c : c;
      const word = c === '_' && /\w/.test(text.charAt(i - 1)); // snake_case is a word
      let end =
        word || !/\S/.test(text.charAt(i + mark.length)) ? -1 : until(mark, i + mark.length);
      // The end of a bold part inside an italic one is not the end of the italic.
      while (end > 0 && mark.length === 1 && text.charAt(end + 1) === c) end = until(mark, end + 2);
      if (
        end > i + mark.length &&
        /\S/.test(text.charAt(end - 1)) &&
        !(c === '_' && /\w/.test(text.charAt(end + mark.length)))
      ) {
        push({
          t: mark.length === 2 ? 'bold' : 'italic',
          of: inline(text.slice(i + mark.length, end), deep + 1),
        });
        i = end + mark.length;
        continue;
      }
      plain += mark;
      i += mark.length;
      continue;
    }
    const at = c === '[' ? i : c === '!' && text.charAt(i + 1) === '[' ? i + 1 : -1;
    if (at >= 0) {
      const middle = until('](', at + 1);
      const end = middle < 0 ? -1 : until(')', middle + 2);
      if (end > 0) {
        const label = text.slice(at + 1, middle).replace(/[*`]/g, '');
        const link = web(
          text
            .slice(middle + 2, end)
            .trim()
            .split(/\s/)[0] ?? '',
        );
        // A picture would be fetched from elsewhere: its name is shown, as a link.
        if (link) push({ t: 'link', ...link, text: label || link.host });
        else plain += label;
        i = end + 1;
        continue;
      }
    }
    if ((c === 'h' || c === '<') && !/\w/.test(text.charAt(i - 1))) {
      const found = /^<?(https?:\/\/[^\s<>()[\]"'`]{1,1000})>?/.exec(text.slice(i, i + 1100));
      const address = found?.[1]?.replace(/[.,;:!?*]+$/, '');
      const link = address ? web(address) : null;
      if (found && address && link) {
        push({ t: 'link', ...link, text: address });
        i += c === '<' ? found[0].length : address.length;
        continue;
      }
    }
    plain += c;
    i++;
  }
  if (plain) out.push({ t: 'text', text: plain });
  return out;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ITEM = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const DASHES = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((x) => x.trim());

export function markdown(text: string): Block[] {
  return blocks(text.replaceAll('\r', '').replaceAll('\t', '    ').split('\n'), 0);
}

function blocks(lines: readonly string[], deep: number): Block[] {
  const out: Block[] = [];
  let words: string[] = [];
  const flush = () => {
    if (words.length) out.push({ t: 'text', of: inline(words.join('\n')) });
    words = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !(lines[i] ?? '').trim().startsWith(fence); i++)
        body.push(lines[i] ?? '');
      out.push({ t: 'code', text: body.join('\n') });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      out.push({ t: 'heading', level: heading[1]?.length ?? 1, of: inline(heading[2] ?? '') });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      out.push({ t: 'rule' });
      continue;
    }
    if (/^\s{0,3}>/.test(line) && deep < DEEP) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i] ?? ''); i++)
        body.push((lines[i] ?? '').replace(/^\s{0,3}>\s?/, ''));
      i--;
      out.push({ t: 'quote', of: blocks(body, deep + 1) });
      continue;
    }
    if (
      line.includes('|') &&
      (lines[i + 1] ?? '').includes('-') &&
      DASHES.test(lines[i + 1] ?? '')
    ) {
      const head = cells(line);
      if (cells(lines[i + 1] ?? '').length === head.length) {
        flush();
        const rows: Inline[][][] = [];
        for (i += 2; i < lines.length && (lines[i] ?? '').includes('|'); i++) {
          const row = cells(lines[i] ?? '');
          rows.push(head.map((_, n) => inline(row[n] ?? '')));
        }
        i--;
        out.push({ t: 'table', head: head.map((h) => inline(h)), rows });
        continue;
      }
    }
    const item = ITEM.exec(line);
    if (item && deep < DEEP) {
      flush();
      const numbered = item[3] !== undefined;
      const edge = item[1]?.length ?? 0;
      const items: string[][] = [];
      for (; i < lines.length; i++) {
        const now = lines[i] ?? '';
        const next = ITEM.exec(now);
        const indent = now.length - now.trimStart().length;
        if (next && indent <= edge + 1) {
          if ((next[3] !== undefined) !== numbered) break;
          items.push([next[4] ?? '']);
        } else if (!now.trim()) {
          // A blank line ends the list, unless it goes on after it.
          const after = lines[i + 1] ?? '';
          const more = after.trim() && (/^\s{2,}/.test(after) || ITEM.test(after));
          if (!more) break;
          items.at(-1)?.push('');
        } else if (indent > edge) items.at(-1)?.push(now.slice(Math.min(indent, edge + 2)));
        else break;
      }
      i--;
      out.push({
        t: 'list',
        start: numbered ? Number(item[3]) : null,
        items: items.map((x) => blocks(x, deep + 1)),
      });
      continue;
    }
    if (line.trim()) words.push(line.trim());
    else flush();
  }
  flush();
  return out;
}
