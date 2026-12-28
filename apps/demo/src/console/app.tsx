import { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AudioLines,
  LayoutDashboard,
  Users,
  Workflow as Flow,
  Inbox,
  CalendarClock,
  Activity,
  KeyRound,
  LogOut,
  RefreshCw,
  Plus,
  ChevronRight,
  Menu,
  ArrowRight,
  CheckCheck,
  Radio,
  Bell,
} from 'lucide-react';
import '@fontsource-variable/inter';
import {
  api,
  date,
  type Overview,
  type Context,
  type Workflow,
} from './model.js';
import { Compose, Workflows } from './compose.js';
import { People, Keys, UserInbox } from './people.js';
import { Dashboard, Logs } from './dashboard.js';
import './style.css';

const pages = [
  ['Overview', LayoutDashboard],
  ['Inbox', Inbox],
  ['Recipients', Users],
  ['Workflows', Flow],
  ['Scheduled', CalendarClock],
  ['Delivery logs', Activity],
  ['API keys', KeyRound],
] as const;
function Brand() {
  return (
    <div className="brand">
      <span>
        <AudioLines />
      </span>
      Pendlume
    </div>
  );
}
function Login({ enter }: { enter: (s: string) => void }) {
  const [signup, set] = useState(false),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  return (
    <main className="login">
      <section>
        <Brand />
        <div className="intro">
          <h1>
            Every update,
            <br />
            in its place.
          </h1>
          <div className="orbit">
            <article>
              <span className="tile">
                <Bell />
              </span>
              <div>
                <strong>Deployment complete</strong>
                <p>Your build is live in production.</p>
              </div>
              <small>now</small>
            </article>
            <article>
              <span className="tile">
                <CheckCheck />
              </span>
              <div>
                <strong>Inbox synced</strong>
                <p>Read across all devices</p>
              </div>
            </article>
          </div>
        </div>
      </section>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          fail('');
          try {
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            const response = await api<{ token: string }>(
              signup ? '/console/signup' : '/console/login',
              fields,
            );
            enter(response.token);
          } catch (err) {
            fail((err as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <Brand />
        <h1>{signup ? 'Create workspace' : 'Welcome back'}</h1>
        <p>
          {signup
            ? 'Set up your developer account.'
            : 'Sign in to your notification console.'}
        </p>
        {signup && (
          <label>
            Workspace name
            <input required name="workspace" placeholder="Acme" />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            required
            name="email"
            autoComplete="email"
            placeholder="you@company.com"
          />
        </label>
        <label>
          Password
          <input
            type="password"
            required
            minLength={10}
            autoComplete={signup ? 'new-password' : 'current-password'}
            name="password"
            placeholder="At least 10 characters"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {signup ? 'Create workspace' : 'Sign in'} <ArrowRight />
        </button>
        <button
          type="button"
          className="link"
          onClick={() => {
            set(!signup);
            fail('');
          }}
        >
          {signup ? 'Already registered? Sign in' : 'Create a workspace'}
        </button>
      </form>
    </main>
  );
}
function App() {
  const [token, login] = useState(
      sessionStorage.getItem('pendlume-session') || '',
    ),
    [data, load] = useState<Overview>(),
    [page, change] = useState('Overview'),
    [draft, edit] = useState<Workflow>(),
    [toast, notify] = useState(''),
    [menu, toggle] = useState(false);
  const sequence = useRef(0);
  const go = (name: string) => {
    change(name);
    edit(undefined);
    toggle(false);
    window.scrollTo(0, 0);
  };
  const logout = () => {
    sequence.current++;
    sessionStorage.removeItem('pendlume-session');
    login('');
    load(undefined);
    go('Overview');
  };
  async function refresh() {
    const id = ++sequence.current;
    try {
      const result = await api<Overview>('/v1/overview');
      if (sequence.current === id) load(result);
    } catch (err) {
      if (id === sequence.current) notify((err as Error).message);
    }
  }
  const run: Context['run'] = async (fn, message) => {
    try {
      await fn();
      if (message) notify(message);
      await refresh();
    } catch (err) {
      notify((err as Error).message);
    }
  };
  useEffect(() => {
    window.addEventListener('signed-out', logout);
    if (token) void refresh();
    const timer = setInterval(() => {
      if (token && !document.hidden) void refresh();
    }, 5000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('signed-out', logout);
    };
  }, [token]);
  useEffect(() => {
    const timer = setTimeout(() => notify(''), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  if (!token)
    return (
      <Login
        enter={(value) => {
          sessionStorage.setItem('pendlume-session', value);
          login(value);
        }}
      />
    );
  if (!data)
    return (
      <main className="empty">
        {toast || 'Connecting…'}
        <button onClick={() => void refresh()}>Retry</button>
        <button onClick={logout}>Sign out</button>
      </main>
    );
  const ctx = { data, run, go };
  return (
    <div className="layout">
      <aside className={menu ? 'open' : ''}>
        <Brand />
        <div className="workspace">
          <b>{data.workspace.slice(0, 1).toUpperCase()}</b>
          {data.workspace}
        </div>
        <nav>
          {pages.map(([name, Icon], i) => (
            <div key={name}>
              {(i === 0 || i === 3 || i === 5) && (
                <small>
                  {i === 0
                    ? 'Workspace'
                    : i === 3
                      ? 'Automation'
                      : 'Developers'}
                </small>
              )}
              <button
                className={page === name ? 'active' : ''}
                onClick={() => go(name)}
              >
                <Icon />
                {name}
              </button>
            </div>
          ))}
        </nav>
        <button
          onClick={() =>
            void api('/console/logout', {})
              .finally(logout)
              .catch(() => {})
          }
        >
          <LogOut />
          Sign out
        </button>
      </aside>
      <main className="content">
        <header className="row">
          <button
            className="mobile"
            aria-label="Navigation"
            onClick={() => toggle(!menu)}
          >
            <Menu />
          </button>
          <span className="crumb">
            Workspace <ChevronRight /> <strong>{page}</strong>
          </span>
          <div className="actions">
            <small>
              <Radio /> {data.provider === 'mock' ? 'Mock email' : 'SMTP'}
            </small>
            <button title="Refresh" onClick={() => void refresh()}>
              <RefreshCw />
            </button>
          </div>
        </header>
        <div className="body" onClick={() => toggle(false)}>
          <div className="row heading">
            <h1>{page}</h1>
            {!['Compose', 'Edit workflow'].includes(page) && (
              <button className="primary" onClick={() => go('Compose')}>
                <Plus />
                New notification
              </button>
            )}
          </div>
          {page === 'Overview' && <Dashboard {...ctx} />}
          {page === 'Delivery logs' && <Logs {...ctx} full />}
          {page === 'Recipients' && <People {...ctx} />}
          {page === 'API keys' && <Keys {...ctx} />}
          {page === 'Inbox' && <UserInbox {...ctx} />}
          {page === 'Workflows' && (
            <Workflows
              {...ctx}
              open={(workflow, editing) => {
                go(editing ? 'Edit workflow' : 'Compose');
                edit(workflow);
              }}
            />
          )}
          {['Compose', 'Edit workflow'].includes(page) && (
            <Compose
              {...ctx}
              initial={draft}
              editing={page === 'Edit workflow'}
            />
          )}
          {page === 'Scheduled' && (
            <section className="card">
              <h2>Dispatch queue</h2>
              {!data.tasks.length && (
                <p className="empty">No pending notifications</p>
              )}
              {data.tasks.map((t) => (
                <div key={t.id} className="row line">
                  <div>
                    <strong>{t.payload.title}</strong>
                    <small>
                      {t.payload.externalUserId} · {date(t.dueAt)} ·{' '}
                      {t.error || t.state}
                    </small>
                  </div>
                  {t.state !== 'PROCESSING' && (
                    <button
                      onClick={() =>
                        void run(
                          () =>
                            api('/v1/dispatch/' + t.id, undefined, 'DELETE'),
                          'Removed from queue',
                        )
                      }
                    >
                      Cancel
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      </main>
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
