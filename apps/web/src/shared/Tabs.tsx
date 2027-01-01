import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { Icon, type IconName } from './Icon';
import { openTab, tabAfter } from './open-tab';

export interface Tab<T extends string = string> {
  readonly id: T;
  readonly name: string;
  readonly icon?: IconName;
  /** What it is about, on a line of its own: for tabs whose names are whole titles. Cut short where room is. */
  readonly about?: string | undefined;
  /** What on it needs the user, in a few words: a closed tab hides nothing that does. */
  readonly needs?: string | false;
  /** What is behind the user on it, in a word: `posted`. */
  readonly done?: string | false;
}
/** `part`: which row of tabs, on a page with two. The panels have the same. */
const domId = (part: string, id: string) => `${part}-${encodeURIComponent(id)}`;

/** Goes to a tab from elsewhere on the page. It comes into sight, and the keyboard goes on from it. */
export const goToTab = (id: string, part = 'part') =>
  document.getElementById(`${domId(part, id)}-tab`)?.focus();

const STAYS = { page: 'stays-page', column: 'stays-column', no: '' } as const;
const HEIGHT = { page: '--tabs-height', column: '--column-tabs-height' } as const;
/** What sticks under the row, and what is scrolled to, counts on its height: it can take more than one line. */
function useStays(open: string, part: string, stays: keyof typeof STAYS) {
  const row = useRef<HTMLDivElement>(null);
  const shown = useRef(open);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || stays === 'no') return;
    const name = HEIGHT[stays];
    const { style } = document.documentElement;
    const o = new ResizeObserver(() => {
      style.setProperty(name, `${el.getBoundingClientRect().height}px`);
    });
    o.observe(el);
    return () => {
      o.disconnect();
      style.removeProperty(name);
    };
  }, [stays]);
  useLayoutEffect(() => {
    const el = row.current;
    const tab = el?.querySelector<HTMLElement>('[aria-selected=true]');
    if (!el || !tab) return;
    // On one line the open tab may be beyond its end.
    const line = el.getBoundingClientRect();
    const at = tab.getBoundingClientRect();
    if (at.left < line.left || at.right > line.right)
      el.scrollLeft += at.left - line.left - (line.width - at.width) / 2;
    if (shown.current === open) return;
    shown.current = open;
    // Opened from far down the page, a part starts at its start.
    const panel = stays === 'no' ? null : document.getElementById(domId(part, open));
    if (panel && panel.getBoundingClientRect().top < line.bottom) panel.scrollIntoView();
  }, [open, part, stays]);
  return row;
}

/** Parts of a page, one at a time. For things that must be seen together, use a column. */
export function Tabs<T extends string>({
  label,
  tabs,
  open,
  onOpen,
  part = 'part',
  stays = 'page',
}: {
  label: string;
  tabs: readonly Tab<T>[];
  open: T;
  onOpen: (id: T) => void;
  part?: string;
  /** Where it stays in sight while the page scrolls: over the page (one row at most), or over its own column. */
  stays?: keyof typeof STAYS;
}) {
  const row = useStays(open, part, stays);
  const titled = tabs.some((t) => t.about) ? 'titled' : '';
  return (
    <div className={`tabs ${STAYS[stays]} ${titled}`} ref={row} role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`${domId(part, t.id)}-tab`}
          aria-selected={t.id === open}
          {...(t.id === open ? { 'aria-controls': domId(part, t.id) } : {})}
          tabIndex={t.id === open ? 0 : -1}
          {...(t.about
            ? {
                title: `${t.name}: ${t.about}`,
                'aria-label': [`${t.name}: ${t.about}`, t.needs, t.done].filter(Boolean).join(', '),
              }
            : {})}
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
          {t.about ? <strong>{t.name}</strong> : t.name}
          {t.needs && (
            <>
              <span className="sign" aria-hidden="true">
                !
              </span>
              <span className="only-spoken">, {t.needs}</span>
            </>
          )}
          {t.done && (
            <>
              <span className="sign done" aria-hidden="true">
                ✓
              </span>
              <span className="only-spoken">, {t.done}</span>
            </>
          )}
          {t.about && <span className="tab-about">{t.about}</span>}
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
