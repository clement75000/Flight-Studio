import { useEffect } from 'react';
import { Link, NavLink, Outlet, useMatch } from 'react-router';
import { errorText, Trouble } from './shared/ui';
import { ApiError, blocks, useAppState, useEvents, useNow } from './shared/api';
import { clock } from './shared/format';
import { BarTools } from './topbar/BarTools';
import { ClaudePanel } from './chat/ClaudePanel';
import { hear } from './chat/data';
import { unsaved, useEditor } from './flight/editor';
import { Icon } from './shared/Icon';
import { Pair } from './remote/Pair';

export function App() {
  useEvents(hear);
  useAskFirst(useEditor(unsaved));
  const { data, error } = useAppState();
  // It is reached from Settings, and has no place of its own in the bar.
  const storage = useMatch('/storage') !== null;
  if (error instanceof ApiError && error.pair) return <Pair />;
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
            <Icon name="film" />
            Flights
          </NavLink>
          <NavLink to="/record">
            {on && r.state === 'finishing' ? (
              'Saving'
            ) : on ? (
              <span className="rec">
                <i aria-hidden="true" />
                <span className="rec-word">Recording</span> <Elapsed since={r.startedAt} />
              </span>
            ) : (
              <>
                <Icon name="record" />
                Record
              </>
            )}
          </NavLink>
          <NavLink to="/usage">
            <Icon name="bars" />
            Usage
          </NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) => (isActive || storage ? 'active' : '')}
          >
            <Icon name="settings" />
            Settings
          </NavLink>
        </nav>
        <BarTools />
      </header>
      <div id="content" className="content" tabIndex={-1}>
        {blocks(error, data) ? (
          <main className="page">
            <Trouble>{errorText(error)}</Trouble>
          </main>
        ) : (
          data && <Outlet />
        )}
      </div>
      <ClaudePanel />
    </div>
  );
}

/** Closing the page would lose what could not be saved: the browser asks first, whichever page is open. */
function useAskFirst(lose: boolean) {
  useEffect(() => {
    if (!lose) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    addEventListener('beforeunload', ask);
    return () => {
      removeEventListener('beforeunload', ask);
    };
  }, [lose]);
}

export function Elapsed({ since }: { since: number }) {
  const now = useNow();
  return <span className="time">{clock((now - since) / 1000)}</span>;
}
