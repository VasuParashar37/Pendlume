export const channels = ['IN_APP', 'EMAIL', 'WEB_PUSH', 'MOBILE_PUSH'];
export const labels: Record<string, string> = {
  IN_APP: 'Inbox',
  EMAIL: 'Email',
  WEB_PUSH: 'Web push',
  MOBILE_PUSH: 'Mobile push',
};
export type Person = {
  id: string;
  name: string | null;
  externalId: string;
  email: string | null;
  timezone: string | null;
  dndEnabled: boolean;
  dndStartTime: string | null;
  dndEndTime: string | null;
  preferences: { category: string; channel: string; enabled: boolean }[];
  digestPreference: {
    enabled: boolean;
    frequency: string;
    preferredTime: string;
    timezone: string;
  } | null;
  devices: { id: string; channel: string }[];
};
export type Workflow = {
  id?: string;
  name: string;
  title: string;
  body: string;
  priority: string;
  category: string;
  channels: string[];
  delayMinutes: number;
};
export type Item = {
  id: string;
  title: string;
  body: string;
  priority: string;
  category: string | null;
  visible: boolean;
  readAt: string | null;
  createdAt: string;
  archivedAt: string | null;
  user: { externalId: string };
  deliveries: {
    id: string;
    channel: string;
    status: string;
    error: string | null;
    attempts: number;
  }[];
};
export type Overview = {
  workspace: string;
  users: Person[];
  people: number;
  workflows: Workflow[];
  tasks: {
    id: string;
    state: string;
    payload: { title: string; externalUserId: string };
    dueAt: string;
    error: string | null;
  }[];
  events: Item[];
  counts: { status: string; channel: string; _count: number }[];
  total: number;
  read: number;
  series: { day: string; total: number; read: number }[];
  provider: string;
  vapid: string | null;
  ai: boolean;
};
export type Context = {
  data: Overview;
  run: (fn: () => Promise<unknown>, message?: string) => Promise<void>;
  go: (page: string) => void;
};
export type Brief = {
  priority: string;
  summary: string;
  category: string;
  source: string;
};
export const date = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
): Promise<T> {
  const token = sessionStorage.getItem('pendlume-session');
  const res = await fetch(path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await res.json();
  if (
    res.status === 401 &&
    token === sessionStorage.getItem('pendlume-session') &&
    token
  )
    window.dispatchEvent(new Event('signed-out'));
  if (!res.ok)
    throw new Error(result.error || result.message || 'Request failed');
  return result;
}
