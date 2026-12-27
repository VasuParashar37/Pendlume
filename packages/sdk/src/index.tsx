import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Notification = {
  id: string;
  title: string;
  body: string;
  category: string | null;
  actionUrl: string | null;
  createdAt: string;
  readAt: string | null;
  archivedAt: string | null;
};
export type ConnectionStatus =
  'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
export type InboxPage = { items: Notification[]; nextCursor: string | null };
type Event = {
  type: string;
  notificationId?: string;
  data?: { notification?: Notification };
};

export class PendlumeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function createPendlumeClient({
  token,
  baseUrl = '',
}: {
  token: string;
  baseUrl?: string;
}) {
  const origin = baseUrl.replace(/\/$/, '');
  const request = async <T,>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> => {
    const response = await fetch(`${origin}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
    if (!response.ok)
      throw new PendlumeError(
        response.status === 401
          ? 'Browser token expired or invalid'
          : `Request failed (${response.status})`,
        response.status,
      );
    return response.json() as Promise<T>;
  };
  return {
    token,
    getInbox: (cursor?: string) =>
      request<InboxPage>(
        `/v1/inbox${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
      ),
    getUnreadCount: () => request<{ count: number }>('/v1/inbox/unread-count'),
    markAsRead: (id: string) =>
      request<Notification>(`/v1/inbox/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      }),
    markAsUnread: (id: string) =>
      request<Notification>(`/v1/inbox/${encodeURIComponent(id)}/unread`, {
        method: 'PATCH',
      }),
    markAllAsRead: () =>
      request<{ updated: number }>('/v1/inbox/read-all', {
        method: 'POST',
        body: '{}',
      }),
    archive: (id: string) =>
      request<Notification>(`/v1/inbox/${encodeURIComponent(id)}/archive`, {
        method: 'PATCH',
      }),
    stream: (signal: AbortSignal) =>
      fetch(`${origin}/v1/inbox/stream`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal,
      }),
  };
}

type State = {
  notifications: Notification[];
  unreadCount: number;
  nextCursor: string | null;
  connection: ConnectionStatus;
  loading: boolean;
  error: string | null;
  getInbox: () => Promise<void>;
  loadMore: () => Promise<void>;
  getUnreadCount: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAsUnread: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  archive: (id: string) => Promise<void>;
};
const Context = createContext<State | null>(null);

export function PendlumeProvider({
  token,
  baseUrl = '',
  children,
}: {
  token: string;
  baseUrl?: string;
  children: ReactNode;
}) {
  const client = useMemo(
    () => createPendlumeClient({ token, baseUrl }),
    [token, baseUrl],
  );
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [connection, setConnection] =
    useState<ConnectionStatus>('DISCONNECTED');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const handleError = (cause: unknown) =>
    setError(cause instanceof Error ? cause.message : 'Request failed');
  const getInbox = async () => {
    setLoading(true);
    try {
      const page = await client.getInbox();
      setNotifications(page.items);
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      handleError(cause);
    } finally {
      setLoading(false);
    }
  };
  const loadMore = async () => {
    if (!nextCursor) return;
    try {
      const page = await client.getInbox(nextCursor);
      setNotifications((items) => [
        ...items,
        ...page.items.filter(
          (item) => !items.some((existing) => existing.id === item.id),
        ),
      ]);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      handleError(cause);
    }
  };
  const getUnreadCount = async () => {
    try {
      setUnreadCount((await client.getUnreadCount()).count);
    } catch (cause) {
      handleError(cause);
    }
  };
  const markAsRead = async (id: string) => {
    try {
      const item = await client.markAsRead(id);
      setNotifications((items) =>
        items.map((current) => (current.id === id ? item : current)),
      );
      await getUnreadCount();
    } catch (cause) {
      handleError(cause);
    }
  };
  const markAsUnread = async (id: string) => {
    try {
      const item = await client.markAsUnread(id);
      setNotifications((items) =>
        items.map((current) => (current.id === id ? item : current)),
      );
      await getUnreadCount();
    } catch (cause) {
      handleError(cause);
    }
  };
  const markAllAsRead = async () => {
    try {
      await client.markAllAsRead();
      setNotifications((items) =>
        items.map((item) => ({
          ...item,
          readAt: item.readAt ?? new Date().toISOString(),
        })),
      );
      await getUnreadCount();
    } catch (cause) {
      handleError(cause);
    }
  };
  const archive = async (id: string) => {
    try {
      await client.archive(id);
      setNotifications((items) => items.filter((item) => item.id !== id));
      await getUnreadCount();
    } catch (cause) {
      handleError(cause);
    }
  };

  useEffect(() => {
    let active = true;
    let controller: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = 1000;
    setNotifications([]);
    setUnreadCount(0);
    setNextCursor(null);
    setError(null);
    void client
      .getInbox()
      .then((page) => {
        if (active) {
          setNotifications(page.items);
          setNextCursor(page.nextCursor);
        }
      })
      .catch((cause) => {
        if (active) handleError(cause);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    void client
      .getUnreadCount()
      .then((result) => {
        if (active) setUnreadCount(result.count);
      })
      .catch((cause) => {
        if (active) handleError(cause);
      });
    const connect = async () => {
      if (!active) return;
      controller = new AbortController();
      setConnection('CONNECTING');
      try {
        const response = await client.stream(controller.signal);
        if (response.status === 401)
          throw new PendlumeError('Browser token expired or invalid', 401);
        if (!response.ok || !response.body)
          throw new Error(`Stream failed (${response.status})`);
        if (!active) return;
        setConnection('CONNECTED');
        delay = 1000;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder
            .decode(value, { stream: true })
            .replace(/\r\n/g, '\n');
          let end: number;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = frame
              .split('\n')
              .find((line) => line.startsWith('data: '));
            if (!data) continue;
            try {
              const event = JSON.parse(data.slice(6)) as Event;
              if (
                event.type === 'notification.created' &&
                event.data?.notification
              ) {
                const item = event.data.notification;
                setNotifications((items) => [
                  item,
                  ...items.filter((existing) => existing.id !== item.id),
                ]);
              } else if (event.type === 'notification.archived') {
                setNotifications((items) =>
                  items.filter((item) => item.id !== event.notificationId),
                );
              } else if (event.type === 'notification.read_all') {
                setNotifications((items) =>
                  items.map((item) => ({
                    ...item,
                    readAt: item.readAt ?? new Date().toISOString(),
                  })),
                );
              } else if (
                event.type === 'notification.read' ||
                event.type === 'notification.unread'
              ) {
                setNotifications((items) =>
                  items.map((item) =>
                    item.id === event.notificationId
                      ? {
                          ...item,
                          readAt:
                            event.type === 'notification.read'
                              ? new Date().toISOString()
                              : null,
                        }
                      : item,
                  ),
                );
              }
              void client
                .getUnreadCount()
                .then((result) => {
                  if (active) setUnreadCount(result.count);
                })
                .catch(() => {});
            } catch {
              /* Ignore malformed individual events. */
            }
          }
        }
      } catch (cause) {
        if (!active || controller?.signal.aborted) return;
        if (cause instanceof PendlumeError && cause.status === 401) {
          setError(cause.message);
          setConnection('ERROR');
          return;
        }
        setConnection('DISCONNECTED');
      }
      if (active) {
        setConnection('DISCONNECTED');
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      }
    };
    void connect();
    return () => {
      active = false;
      controller?.abort();
      if (retry) clearTimeout(retry);
    };
  }, [client]);

  return (
    <Context.Provider
      value={{
        notifications,
        unreadCount,
        nextCursor,
        connection,
        loading,
        error,
        getInbox,
        loadMore,
        getUnreadCount,
        markAsRead,
        markAsUnread,
        markAllAsRead,
        archive,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useNotifications(): State {
  const state = useContext(Context);
  if (!state)
    throw new Error('useNotifications must be used inside PendlumeProvider');
  return state;
}
