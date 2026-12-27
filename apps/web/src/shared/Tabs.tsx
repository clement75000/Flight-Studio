import type { ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Icon, type IconName } from './Icon';
import { openTab, tabAfter } from './open-tab';

export interface Tab<T extends string = string> {
  readonly id: T;
  readonly name: string;
  readonly icon?: IconName;
  /** What on it needs the user, in a few words: a closed tab hides nothing that does. */
  readonly needs?: string | false;
}
/** `part`: which row of tabs, on a page with two. The panels have the same. */
const domId = (part: string, id: string) => `${part}-${encodeURIComponent(id)}`;

/** Parts of a page, one at a time. For things that must be seen together, use a column. */
export function Tabs<T extends string>({
  label,
  tabs,
  open,
  onOpen,
  part = 'part',
}: {
  label: string;
  tabs: readonly Tab<T>[];
  open: T;
  onOpen: (id: T) => void;
  part?: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`${domId(part, t.id)}-tab`}
          aria-selected={t.id === open}
          {...(t.id === open ? { 'aria-controls': domId(part, t.id) } : {})}
          tabIndex={t.id === open ? 0 : -1}
          onClick={() => {
            onOpen(t.id);
          }}
          onKeyDown={(e) => {
            const n = tabAfter(e.key, i, tabs.length);
            const to = n === null ? undefined : tabs[n];
            if (n === null || !to || e.ctrlKey || e.altKey || e.metaKey) return;
            e.preventDefault();
            onOpen(to.id);
            e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role=tab]')[n]?.focus();
          }}
        >
          {t.icon && <Icon name={t.icon} />}
          {t.name}
          {t.needs && (
            <>
              <span className="sign" aria-hidden="true">
                !
              </span>
              <span className="only-spoken">, {t.needs}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

/** Makes an element what a tab shows. */
export const tabPanel = (id: string, part = 'part') =>
  ({
    role: 'tabpanel',
    id: domId(part, id),
    'aria-labelledby': `${domId(part, id)}-tab`,
  }) as const;

/** What a tab shows. A closed one may stay on the page, so that what is typed on it stays too. */
export const TabPanel = ({
  id,
  open = true,
  className = 'stack',
  children,
}: {
  id: string;
  open?: boolean;
  /** How what is on it is laid out. */
  className?: string;
  children: ReactNode;
}) => (
  <div {...tabPanel(id)} className={className} hidden={!open}>
    {children}
  </div>
);

/** The open tab, kept in the address: it is there after a reload, on the way back, and in a link. */
export function useTab<T extends string>(
  ids: readonly [T, ...T[]],
  { part = 'part', on }: { part?: string; on?: Readonly<Partial<Record<string, T>>> } = {},
): [T, (id: T) => void] {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  return [
    openTab(ids, { part: params.get(part), hash }, on),
    (id) => {
      setParams(
        (was) => {
          const now = new URLSearchParams(was);
          if (id === ids[0]) now.delete(part);
          else now.set(part, id);
          return now;
        },
        { replace: true },
      );
    },
  ];
}
