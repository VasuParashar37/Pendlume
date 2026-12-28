import { useState, useEffect } from 'react';
import { Plus, KeyRound, Sparkles } from 'lucide-react';
import {
  api,
  channels,
  labels,
  date,
  type Context,
  type Person,
  type Brief,
  type Item,
} from './model.js';

function Settings({ user, data, run }: Context & { user: Person }) {
  const [category, select] = useState('Updates');
  const digest = user.digestPreference;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const id = user.id;
  async function register() {
    if (
      !data.vapid ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    )
      throw new Error(
        'Web push requires VAPID keys and a supported HTTPS browser',
      );
    await navigator.serviceWorker.register('/push.js');
    const worker = await navigator.serviceWorker.ready;
    const sub = await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: data.vapid,
    });
    await api('/v1/devices', {
      userId: id,
      channel: 'WEB_PUSH',
      endpoint: sub.endpoint,
      ...sub.toJSON().keys,
    });
  }
  return (
    <section className="card">
      <h2>{user.name || user.externalId}</h2>
      <p>
        {user.email || 'No email'} · {user.externalId}
      </p>
      <label>
        Category
        <input
          list="topics"
          value={category}
          onChange={(e) => select(e.target.value)}
        />
      </label>
      <datalist id="topics">
        {[
          ...new Set([
            'Updates',
            'default',
            ...user.preferences.map((p) => p.category),
            ...data.events.map((n) => n.category || 'default'),
          ]),
        ].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </datalist>
      <div className="choices">
        {channels.map((channel) => (
          <label key={channel}>
            <input
              type="checkbox"
              disabled={!category.trim()}
              checked={
                user.preferences.find(
                  (p) =>
                    p.category === category.trim() && p.channel === channel,
                )?.enabled ?? true
              }
              onChange={(e) =>
                void run(
                  () =>
                    api(
                      '/v1/preferences',
                      {
                        userId: id,
                        category,
                        channel,
                        enabled: e.target.checked,
                      },
                      'PUT',
                    ),
                  'Preference saved',
                )
              }
            />
            {labels[channel]}
          </label>
        ))}
      </div>
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void run(
            () =>
              api(
                '/v1/preferences/dnd',
                {
                  ...Object.fromEntries(f),
                  enabled: f.has('enabled'),
                  userId: id,
                },
                'PUT',
              ),
            'Quiet hours saved',
          );
        }}
      >
        <label>
          <input
            name="enabled"
            type="checkbox"
            defaultChecked={user.dndEnabled}
          />
          Quiet hours
        </label>
        <div className="pair">
          <label>
            Start
            <input
              type="time"
              name="startTime"
              required
              defaultValue={user.dndStartTime || '22:00'}
            />
          </label>
          <label>
            End
            <input
              type="time"
              name="endTime"
              required
              defaultValue={user.dndEndTime || '08:00'}
            />
          </label>
        </div>
        <label>
          Time zone
          <input
            name="timezone"
            required
            defaultValue={user.timezone || zone}
          />
        </label>
        <button>Save quiet hours</button>
      </form>
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          void run(
            () =>
              api(
                '/v1/preferences/digest',
                {
                  ...Object.fromEntries(f),
                  enabled: f.has('enabled'),
                  userId: id,
                  channel: 'EMAIL',
                },
                'PUT',
              ),
            'Digest saved',
          );
        }}
      >
        <label>
          <input
            name="enabled"
            type="checkbox"
            defaultChecked={digest?.enabled}
          />
          Batch non-urgent email
        </label>
        <div className="pair">
          <label>
            Frequency
            <select name="frequency" defaultValue={digest?.frequency}>
              <option>DAILY</option>
              <option>WEEKLY</option>
            </select>
          </label>
          <label>
            Local time
            <input
              type="time"
              name="preferredTime"
              required
              defaultValue={digest?.preferredTime || '09:00'}
            />
          </label>
        </div>
        <label>
          Digest time zone
          <input
            name="timezone"
            required
            defaultValue={digest?.timezone || zone}
          />
        </label>
        <button>Save digest</button>
      </form>
      <div className="line">
        <h2>Devices</h2>
        <p>
          {data.vapid
            ? 'Receive this recipient’s alerts in this browser.'
            : 'Configure VAPID credentials to enable browser push.'}
        </p>
        <button
          disabled={!data.vapid}
          onClick={() => void run(register, 'Browser subscribed')}
        >
          Subscribe this browser
        </button>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const endpoint = new FormData(form).get('endpoint');
            void run(async () => {
              await api('/v1/devices', {
                userId: id,
                channel: 'MOBILE_PUSH',
                endpoint,
              });
              form.reset();
            }, 'Mobile device registered');
          }}
        >
          <label>
            Expo push token
            <input
              name="endpoint"
              required
              placeholder="ExponentPushToken[…]"
            />
          </label>
          <button>Register device</button>
        </form>
        {user.devices.map((d) => (
          <div className="row line" key={d.id}>
            {labels[d.channel]} · {d.id.slice(0, 6)}
            <button
              onClick={() =>
                void run(
                  () => api('/v1/devices/' + d.id, undefined, 'DELETE'),
                  'Device removed',
                )
              }
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function People(ctx: Context) {
  const { data, run } = ctx;
  const [id, select] = useState(''),
    [query, search] = useState('');
  const user = data.users.find((u) => u.id === id) || data.users[0];
  return (
    <div className="pair top">
      <div>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fields = Object.fromEntries(new FormData(form));
            void run(async () => {
              const created = await api<Person>('/v1/users', {
                externalId: fields.externalId,
                name: fields.name || undefined,
                email: fields.email || undefined,
              });
              select(created.id);
              form.reset();
            }, 'Recipient added');
          }}
        >
          <h2>Add recipient</h2>
          <label>
            External ID
            <input name="externalId" required placeholder="user-101" />
          </label>
          <div className="pair">
            <label>
              Name
              <input name="name" />
            </label>
            <label>
              Email
              <input type="email" name="email" />
            </label>
          </div>
          <button className="primary">
            <Plus />
            Add recipient
          </button>
        </form>
        <section className="card">
          <h2>Recipients ({data.people})</h2>
          <input
            placeholder="Search recipients"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {data.users
            .filter((u) =>
              [u.name, u.externalId, u.email]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase()),
            )
            .map((u) => (
              <button
                className={'person ' + (u === user ? 'chosen' : '')}
                key={u.id}
                onClick={() => select(u.id)}
              >
                {u.name || u.externalId}
                <small>{u.externalId}</small>
              </button>
            ))}
        </section>
      </div>
      {user && <Settings {...ctx} user={user} key={user.id} />}
    </div>
  );
}

type Key = {
  id: string;
  prefix: string;
  name: string;
  revokedAt: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};
export function Keys({ run }: Context) {
  const [keys, set] = useState<Key[]>([]),
    [secret, show] = useState('');
  async function reload() {
    set(await api<Key[]>('/console/keys'));
  }
  useEffect(() => {
    void run(reload);
  }, []);
  return (
    <section className="card">
      <h2>Server API keys</h2>
      <p>
        Use a server key on your backend to create notifications or issue a
        short-lived inbox token.
      </p>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = new FormData(form).get('name');
          void run(async () => {
            const key = await api<{ secret: string }>('/console/keys', {
              name,
            });
            show(key.secret);
            form.reset();
            await reload();
          });
        }}
      >
        <input required name="name" placeholder="Key name" />
        <button className="primary">
          <KeyRound />
          Generate key
        </button>
      </form>
      {secret && (
        <div className="notice">
          <strong>Copy this key now. It’s shown once.</strong>
          <input readOnly value={secret} onFocus={(e) => e.target.select()} />
          <button onClick={() => show('')}>Dismiss</button>
        </div>
      )}
      {keys.map((k) => (
        <div className="line row" key={k.id}>
          <div>
            <strong>{k.name}</strong>
            <small>
              {k.prefix}… · {date(k.createdAt)}
            </small>
          </div>
          {k.revokedAt ? (
            'Revoked'
          ) : (
            <button
              onClick={() => {
                if (confirm('Revoke this key immediately?'))
                  void run(async () => {
                    await api('/console/keys/' + k.id, undefined, 'DELETE');
                    show('');
                    await reload();
                  }, 'Key revoked');
              }}
            >
              Revoke
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

export function UserInbox({ data, run }: Context) {
  const [id, choose] = useState(''),
    [group, set] = useState(false),
    [summary, show] = useState<Brief>(),
    [items, update] = useState<Item[]>([]),
    [error, fail] = useState('');
  const current = data.users.find((u) => u.id === id) || data.users[0];
  useEffect(() => {
    let active = true;
    if (current)
      void api<{ items: Item[] }>('/v1/inbox?limit=50&userId=' + current.id)
        .then((result) => {
          if (active) {
            update(result.items);
            fail('');
          }
        })
        .catch((err) => {
          if (active) fail(err.message);
        });
    return () => {
      active = false;
    };
  }, [data, current]);
  const topics = group
    ? [...new Set(items.map((n) => n.category || 'default'))]
    : ['Recent messages'];
  return (
    <section className="card">
      <div className="row">
        <select
          aria-label="Inbox recipient"
          value={current?.id || ''}
          onChange={(e) => {
            choose(e.target.value);
            update([]);
            show(undefined);
          }}
        >
          {data.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name || u.externalId} · {u.externalId}
            </option>
          ))}
        </select>
        <button onClick={() => set(!group)}>
          {group ? 'Show by time' : 'Group by topic'}
        </button>
        <button
          disabled={!items.length}
          onClick={() =>
            void run(async () =>
              show(
                await api<Brief>('/v1/brief', { items: items.slice(0, 20) }),
              ),
            )
          }
        >
          <Sparkles />
          Summarize
        </button>
        <button
          disabled={!items.length}
          onClick={() =>
            void run(
              () => api('/v1/inbox/read-all', { userId: current?.id }),
              'Marked all read',
            )
          }
        >
          Mark all read
        </button>
      </div>
      <p>
        Latest 50 messages. Summaries use the newest 20 via{' '}
        {data.ai ? 'the configured AI provider' : 'local rules'}.
      </p>
      {summary && (
        <div className="notice">
          {summary.source} · {summary.summary}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!items.length && <p className="empty">No recent inbox messages</p>}
      {topics.map((topic) => (
        <div key={topic}>
          <h2>{topic}</h2>
          {items
            .filter((n) => !group || (n.category || 'default') === topic)
            .map((n) => (
              <article className="line" key={n.id}>
                <div className="grow">
                  <small>
                    {n.readAt ? 'Read' : 'Unread'} · {date(n.createdAt)}
                  </small>
                  <strong>{n.title}</strong>
                  <p>{n.body}</p>
                  <div className="actions">
                    {[n.readAt ? 'unread' : 'read', 'archive'].map((action) => (
                      <button
                        key={action}
                        onClick={() =>
                          void run(() =>
                            api(
                              '/v1/inbox/' + n.id + '/' + action,
                              undefined,
                              'PATCH',
                            ),
                          )
                        }
                      >
                        {action === 'archive' ? 'Archive' : 'Mark ' + action}
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            ))}
        </div>
      ))}
    </section>
  );
}
