import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { errorText, Trouble } from './shared/ui';
import { useAppState, useEvents } from './shared/api';
import { clock } from './shared/format';

export function App() {
  useEvents();
  const { data, error } = useAppState();
  const r = data?.recording;
  const on = r && ['starting', 'recording', 'finishing'].includes(r.state);
  return (
    <div className="app">
      <a className="skip" href="#content">
        Skip to the content
      </a>
      <header className="bar">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" width="28" height="28" />
          Flight-Studio
        </Link>
        <nav aria-label="Main">
          <NavLink to="/" end>
            Flights
          </NavLink>
          <NavLink to="/record">
            {on ? (
              <span className="rec">
                <i aria-hidden="true" />
                Recording <Elapsed since={r.startedAt} />
              </span>
            ) : (
              'Record'
            )}
          </NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
      </header>
      <div id="content" className="content" tabIndex={-1}>
        {error ? (
          <main className="page">
            <Trouble>{errorText(error)}</Trouble>
          </main>
        ) : (
          data && <Outlet />
        )}
      </div>
    </div>
  );
}

export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(t);
    };
  }, []);
  return <span className="time">{clock((now - since) / 1000)}</span>;
}
