import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

/**
 * A part that is rarely needed, folded under one line. The line says what is under it (`says`), and what there needs
 * the user (`needs`), so that nothing is hidden without a word. When `open` turns true it opens by itself; it never
 * closes by itself, as the user may be at work in it.
 */
export function Fold({
  title,
  as: Title = 'h3',
  icon,
  says,
  needs = false,
  open = false,
  panel = false,
  children,
}: {
  title: string;
  as?: 'h2' | 'h3' | 'h4';
  icon?: IconName;
  says?: string;
  needs?: string | false;
  open?: boolean;
  /** Looks like a `Panel`, among others. */
  panel?: boolean;
  children: ReactNode;
}) {
  const [is, setIs] = useState(open);
  const [was, setWas] = useState(open);
  if (open !== was) {
    setWas(open);
    if (open) setIs(true);
  }
  return (
    <details
      className={`fold ${panel ? 'panel' : ''}`}
      open={is}
      onToggle={(e) => {
        setIs(e.currentTarget.open);
      }}
    >
      <summary>
        <span className="fold-line">
          <Title>
            {icon && <Icon name={icon} />}
            {title}
          </Title>
          {needs && (
            <>
              <span className="sign" aria-hidden="true">
                !
              </span>
              <span className="only-spoken">{needs}</span>
            </>
          )}
          {says && <span className="fold-says quiet">{says}</span>}
        </span>
      </summary>
      <div className="stack">{children}</div>
    </details>
  );
}
