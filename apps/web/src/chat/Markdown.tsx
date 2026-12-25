import { memo, useMemo, type ReactNode } from 'react';
import { markdown, type Block, type Inline } from './parse';

const words = (list: readonly Inline[]): ReactNode[] =>
  list.map((x, i) => {
    switch (x.t) {
      case 'text':
        return x.text;
      case 'code':
        return <code key={i}>{x.text}</code>;
      case 'bold':
        return <strong key={i}>{words(x.of)}</strong>;
      case 'italic':
        return <em key={i}>{words(x.of)}</em>;
      case 'link':
        return (
          <span key={i}>
            <a href={x.href} target="_blank" rel="noopener noreferrer">
              {x.text}
            </a>
            {/* The words of a link can say anything: where it leads is always shown. */}
            {!x.text.includes(x.host) && <span className="quiet"> ({x.host})</span>}
          </span>
        );
    }
  });

function One({ b }: { b: Block }) {
  switch (b.t) {
    case 'heading': {
      // The window's title is a second-level heading.
      const H = b.level < 3 ? 'h3' : b.level === 3 ? 'h4' : 'h5';
      return <H>{words(b.of)}</H>;
    }
    case 'text':
      return <p>{words(b.of)}</p>;
    case 'code':
      return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls sideways
        <pre tabIndex={0}>
          <code>{b.text}</code>
        </pre>
      );
    case 'rule':
      return <hr />;
    case 'quote':
      return <blockquote>{all(b.of)}</blockquote>;
    case 'list': {
      const items = b.items.map((x, i) => <li key={i}>{all(x)}</li>);
      return b.start === null ? <ul>{items}</ul> : <ol start={b.start}>{items}</ol>;
    }
    case 'table':
      return (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls sideways
        <div className="chat-table" role="group" aria-label="Table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {b.head.map((x, i) => (
                  <th key={i}>{words(x)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((x, j) => (
                    <td key={j}>{words(x)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}
const all = (list: readonly Block[]) => list.map((b, i) => <One key={i} b={b} />);

/** Claude's words, formatted. Built from plain data, so nothing in them can become a part of the page. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const parsed = useMemo(() => markdown(text), [text]);
  return <div className="markdown">{all(parsed)}</div>;
});
