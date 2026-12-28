import { useEffect, useRef, useState } from 'react';
import { useNotifications, type Notification } from '@pendlume/sdk';
import './style.css';

function relativeTime(value: string) {
  const seconds = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 1000),
  );
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
function safeUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function NotificationBell({
  label = 'Notifications',
  align = 'right',
}: { label?: string; align?: 'left' | 'right' } = {}) {
  const {
    notifications,
    unreadCount,
    nextCursor,
    loading,
    error,
    markAsRead,
    markAsUnread,
    markAllAsRead,
    archive,
    loadMore,
  } = useNotifications();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const openNotification = async (item: Notification) => {
    if (!item.readAt) await markAsRead(item.id);
    const url = safeUrl(item.actionUrl);
    if (url) window.location.assign(url);
  };
  return (
    <div className="pendlume-root" ref={root}>
      <button
        className="pendlume-bell"
        aria-label={`${label}, ${unreadCount} unread`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">🔔</span>
        {unreadCount > 0 && (
          <span className="pendlume-badge">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section
          className="pendlume-panel"
          data-align={align}
          aria-label={label}
        >
          <header>
            <strong>{label}</strong>
            <span>{unreadCount} unread</span>
          </header>
          {loading && (
            <p className="pendlume-message">Loading notifications…</p>
          )}
          {error && (
            <p className="pendlume-message pendlume-error" role="alert">
              {error}
            </p>
          )}
          {!loading && notifications.length === 0 && (
            <p className="pendlume-message">No notifications yet.</p>
          )}
          <ul className="pendlume-list">
            {notifications.map((item) => (
              <li
                className={item.readAt ? '' : 'pendlume-unread'}
                key={item.id}
              >
                <button
                  className="pendlume-item"
                  onClick={() => void openNotification(item)}
                >
                  <span className="pendlume-dot" aria-hidden="true" />
                  <span className="pendlume-item-body">
                    <strong>{item.title}</strong>
                    <small>{item.body}</small>
                    <em>
                      {item.category ? `${item.category} · ` : ''}
                      {relativeTime(item.createdAt)}
                    </em>
                  </span>
                </button>
                <div className="pendlume-actions">
                  <button
                    onClick={() =>
                      void (item.readAt
                        ? markAsUnread(item.id)
                        : markAsRead(item.id))
                    }
                  >
                    {item.readAt ? 'Mark unread' : 'Mark read'}
                  </button>
                  <button onClick={() => void archive(item.id)}>Archive</button>
                </div>
              </li>
            ))}
          </ul>
          {nextCursor && (
            <button className="pendlume-footer" onClick={() => void loadMore()}>
              Load more
            </button>
          )}
          {unreadCount > 0 && (
            <button
              className="pendlume-footer"
              onClick={() => void markAllAsRead()}
            >
              Mark all as read
            </button>
          )}
        </section>
      )}
    </div>
  );
}
