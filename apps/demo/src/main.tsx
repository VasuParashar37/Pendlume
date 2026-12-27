import React from 'react';
import { createRoot } from 'react-dom/client';
import { PendlumeProvider, useNotifications } from '@pendlume/sdk';
import { NotificationBell } from '@pendlume/ui';
import { useEffect, useState } from 'react';
import './style.css';

function Demo() {
  const { notifications, unreadCount, connection } = useNotifications();
  const [message, setMessage] = useState('');
  const create = async () => {
    const response = await fetch('/demo/notify', { method: 'POST' });
    setMessage(
      response.ok
        ? 'Notification created. Watch the bell update.'
        : ((await response.json()).error ?? 'Could not create notification'),
    );
  };
  return (
    <main>
      <nav>
        <div className="brand">
          <span>✦</span> Pendlume
        </div>
        <NotificationBell />
      </nav>
      <section className="hero">
        <p className="eyebrow">PHASE 7 · LIVE DEMO</p>
        <h1>
          Notifications that feel
          <br />
          <em>right at home.</em>
        </h1>
        <p>
          A small React client backed by a tenant-scoped API, live inbox events,
          and short-lived browser tokens.
        </p>
        <button className="primary" onClick={() => void create()}>
          Send demo notification ↗
        </button>
        {message && <p className="feedback">{message}</p>}
      </section>
      <section className="stats">
        <div>
          <strong>{unreadCount}</strong>
          <span>Unread notifications</span>
        </div>
        <div>
          <strong>{notifications.length}</strong>
          <span>Loaded inbox items</span>
        </div>
        <div>
          <strong className="connection">{connection}</strong>
          <span>Realtime connection</span>
        </div>
      </section>
      <p className="hint">
        Click the bell to open your inbox. Try marking an item read, archiving
        it, or sending another notification.
      </p>
    </main>
  );
}
function App() {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const obtain = async () => {
      try {
        const response = await fetch('/demo/token', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? 'Token request failed');
        if (active) {
          setToken(data.token);
          setError(null);
          timer = setTimeout(
            () => void obtain(),
            Math.max(
              1000,
              new Date(data.expiresAt).getTime() - Date.now() - 60000,
            ),
          );
        }
      } catch (cause) {
        if (active)
          setError(
            cause instanceof Error ? cause.message : 'Token request failed',
          );
      }
    };
    void obtain();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, []);
  if (error)
    return (
      <main>
        <h1>Demo setup needed</h1>
        <p>{error}</p>
      </main>
    );
  if (!token)
    return (
      <main>
        <p>Connecting to Pendlume…</p>
      </main>
    );
  return (
    <PendlumeProvider token={token}>
      <Demo />
    </PendlumeProvider>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
