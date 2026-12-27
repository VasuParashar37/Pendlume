// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { PendlumeProvider, type Notification } from '@pendlume/sdk';
import { NotificationBell } from './index.js';

const item: Notification = {
  id: 'one',
  title: 'Report ready',
  body: 'Open your report',
  category: 'demo',
  actionUrl: null,
  createdAt: new Date().toISOString(),
  readAt: null,
  archivedAt: null,
};
function mockApi(items = [item]) {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.endsWith('/stream'))
      return new Response(new ReadableStream(), { status: 200 });
    if (path.endsWith('/unread-count'))
      return {
        ok: true,
        json: async () => ({ count: items.some((row) => !row.readAt) ? 1 : 0 }),
      };
    if (path.endsWith('/read-all')) {
      items = items.map((row) => ({
        ...row,
        readAt: new Date().toISOString(),
      }));
      return { ok: true, json: async () => ({ updated: 1 }) };
    }
    if (path.endsWith('/read')) {
      items = items.map((row) => ({
        ...row,
        readAt: new Date().toISOString(),
      }));
      return { ok: true, json: async () => items[0] };
    }
    return { ok: true, json: async () => ({ items, nextCursor: null }) };
  });
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('NotificationBell', () => {
  it('shows a badge, opens and closes the inbox, and marks an item read', async () => {
    const fetcher = mockApi();
    render(
      <PendlumeProvider token="browser-token">
        <NotificationBell />
      </PendlumeProvider>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Notifications, 1 unread' }),
      ).toBeTruthy(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Notifications, 1 unread' }),
    );
    expect(screen.getByText('Report ready')).toBeTruthy();
    fireEvent.click(screen.getByText('Report ready'));
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some((call) =>
          String(call[0]).endsWith('/one/read'),
        ),
      ).toBe(true),
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Report ready')).toBeNull();
  });
  it('shows the empty state', async () => {
    mockApi([]);
    render(
      <PendlumeProvider token="browser-token">
        <NotificationBell />
      </PendlumeProvider>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Notifications, 0 unread' }),
    );
    await waitFor(() =>
      expect(screen.getByText('No notifications yet.')).toBeTruthy(),
    );
  });
  it('marks all notifications as read', async () => {
    const fetcher = mockApi();
    render(
      <PendlumeProvider token="browser-token">
        <NotificationBell />
      </PendlumeProvider>,
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Notifications, 1 unread' }),
      ).toBeTruthy(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Notifications, 1 unread' }),
    );
    fireEvent.click(screen.getByText('Mark all as read'));
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some((call) =>
          String(call[0]).endsWith('/read-all'),
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Notifications, 0 unread' }),
      ).toBeTruthy(),
    );
  });
});
