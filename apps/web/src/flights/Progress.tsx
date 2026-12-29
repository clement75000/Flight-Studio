import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { filmed, NextWords } from './Flown';
import { Legend, Route, RouteHead } from './Route';
import { useKeptAs, type ShownAs } from './shown-as';
import type { Listed } from './words';

export function useShownAs(): [ShownAs, (as: ShownAs) => void] {
  const [params, setParams] = useSearchParams();
  const { as, keep } = useKeptAs();
  const asked = params.get('view');
  return [
    asked === 'progress' || asked === 'pictures' ? asked : as,
    (to) => {
      keep(to);
      setParams(
        (was) => {
          const now = new URLSearchParams(was);
          now.set('view', to);
          return now;
        },
        { replace: true },
      );
    },
  ];
}

const WAYS = { pictures: 'Pictures', progress: 'Progress' } as const;
export const ViewSwitch = ({ as, onChange }: { as: ShownAs; onChange: (as: ShownAs) => void }) => (
  <div className="tabs" role="group" aria-label="Show the flights as">
    {(['pictures', 'progress'] as const).map((x) => (
      <button
        key={x}
        type="button"
        aria-pressed={x === as}
        onClick={() => {
          onChange(x);
        }}
      >
        {WAYS[x]}
      </button>
    ))}
  </div>
);

/** Every flight with its videos, each as far as it is. The steps stand under each other over all flights. */
export function ProgressList({
  groups,
}: {
  groups: readonly { title: string; list: readonly Listed[] }[];
}) {
  const some = groups.filter((g) => g.list.length > 0);
  if (!some.length) return null;
  return (
    <div className="routes">
      <Legend />
      <RouteHead flights />
      {some.map(({ title, list }) => (
        <section key={title} aria-label={title}>
          <h2>
            {title} <span className="quiet time">{list.length}</span>
          </h2>
          <ul>
            {list.map((x) => (
              <Row key={x.f.id} {...x} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** True from the first time the element comes near what is in sight. */
function useNear() {
  const at = useRef<HTMLLIElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!at.current) return;
    const o = new IntersectionObserver(
      (seen) => {
        if (!seen.some((x) => x.isIntersecting)) return;
        setNear(true);
        o.disconnect();
      },
      { rootMargin: '400px' },
    );
    o.observe(at.current);
    return () => {
      o.disconnect();
    };
  }, []);
  return { at, near };
}

function Row({ f, n }: Listed) {
  const { at, near } = useNear();
  return (
    <li className="route-flight" ref={at}>
      <div className="route-name">
        <Link to={n.live ? '/record' : `/flight/${encodeURIComponent(f.id)}`}>
          <strong className="display">{f.title}</strong>
        </Link>
        <span className="quiet">{filmed(f)}</span>
        {/* What the route itself doesn't say: work that runs, and what waits for an answer. */}
        {(n.turn || n.job || n.live) && <NextWords n={n} />}
      </div>
      <Route f={f} near={near} />
    </li>
  );
}
