// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { PendlumeProvider, useNotifications } from './index.js';
import type { ReactNode } from 'react';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Pendlume provider realtime', () => {
  it('adds an SSE notification, refetches the count, and aborts on cleanup', async () => {
    let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
    let streamSignal: AbortSignal | null = null;
    let count = 0;
    const fetcher = vi.fn(
      async (input: RequestInfo | URL, options?: RequestInit) => {
        const path = String(input);
        if (path.endsWith('/stream')) {
          streamSignal = options?.signal as AbortSignal;
          return new Response(
            new ReadableStream<Uint8Array>({
              start(value) {
                controller = value;
              },
            }),
            { status: 200 },
          );
        }
        if (path.endsWith('/unread-count'))
          return { ok: true, json: async () => ({ count }) };
        return {
          ok: true,
          json: async () => ({ items: [], nextCursor: null }),
        };
      },
    );
    vi.stubGlobal('fetch', fetcher);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <PendlumeProvider token="browser-token">{children}</PendlumeProvider>
    );
    const view = renderHook(() => useNotifications(), { wrapper });
    await waitFor(() =>
      expect(view.result.current.connection).toBe('CONNECTED'),
    );
    count = 1;
    const event = {
      type: 'notification.created',
      notificationId: 'one',
      data: {
        notification: {
          id: 'one',
          title: 'Hello',
          body: 'World',
          category: null,
          actionUrl: null,
          createdAt: new Date().toISOString(),
          readAt: null,
          archivedAt: null,
        },
      },
    };
    await act(async () => {
      controller!.enqueue(
        new TextEncoder().encode(
          `event: notification.created\ndata: ${JSON.stringify(event)}\n\n`,
        ),
      );
    });
    await waitFor(() =>
      expect(view.result.current.notifications[0]?.id).toBe('one'),
    );
    await waitFor(() => expect(view.result.current.unreadCount).toBe(1));
    view.unmount();
    expect((streamSignal as AbortSignal | null)?.aborted).toBe(true);
    expect(
      fetcher.mock.calls.filter((call) => String(call[0]).endsWith('/stream')),
    ).toHaveLength(1);
  });
});
