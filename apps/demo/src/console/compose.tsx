import { useState } from 'react';
import {
  Sparkles,
  Send,
  Plus,
  Workflow as Flow,
  Trash2,
  Save,
  Bell,
} from 'lucide-react';
import {
  api,
  channels,
  labels,
  type Workflow,
  type Context,
  type Brief,
} from './model.js';

export function Workflows({
  data,
  open,
  run,
}: Context & { open: (v: Workflow | undefined, editing: boolean) => void }) {
  return (
    <section className="card">
      <div className="row">
        <h2>Reusable templates</h2>
        <button onClick={() => open(undefined, true)}>
          <Plus />
          Create workflow
        </button>
      </div>
      {!data.workflows.length && (
        <p className="empty">
          Save a message, delivery channels and delay to reuse them together.
        </p>
      )}
      {data.workflows.map((w) => (
        <div key={w.id} className="line row">
          <span className="tile">
            <Flow />
          </span>
          <div className="grow">
            <strong>{w.name}</strong>
            <small>
              {w.channels.map((c) => labels[c]).join(' · ')} · {w.delayMinutes}{' '}
              min delay
            </small>
          </div>
          <button onClick={() => open(w, false)}>Use</button>
          <button onClick={() => open(w, true)}>Edit</button>
          <button
            title="Delete workflow"
            onClick={() => {
              if (confirm('Delete ' + w.name + '?'))
                void run(
                  () => api('/v1/workflows/' + w.id, undefined, 'DELETE'),
                  'Deleted',
                );
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </section>
  );
}
const blank: Workflow = {
  name: '',
  title: '',
  body: '',
  category: 'Updates',
  priority: 'IMPORTANT',
  channels: ['IN_APP', 'EMAIL'],
  delayMinutes: 0,
};
export function Compose({
  data,
  run,
  go,
  initial,
  editing,
}: Context & { initial: Workflow | undefined; editing: boolean }) {
  const [draft, set] = useState<Workflow>(initial || blank),
    [targets, select] = useState<string[]>([]),
    [vars, fill] = useState<Record<string, string>>({}),
    [when, schedule] = useState(''),
    [suggest, result] = useState<Brief>(),
    [busy, wait] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const change = (patch: Partial<Workflow>) => set({ ...draft, ...patch });
  const person = data.users.find((u) => u.externalId === targets[0]);
  const variables = [
    ...new Set(
      [...(draft.title + ' ' + draft.body).matchAll(/{{\s*([\w]+)\s*}}/g)]
        .map((m) => m[1]!)
        .filter((k) => !['name', 'externalId'].includes(k)),
    ),
  ];
  function preview(value: string) {
    const values: Record<string, string> = {
      ...vars,
      name: person?.name || person?.externalId || 'Alex',
      externalId: person?.externalId || 'user-1',
    };
    return value.replace(/{{\s*([\w]+)\s*}}/g, (s, k) =>
      Object.hasOwn(values, k) ? values[k]! : s,
    );
  }
  function submit() {
    if (busy) return;
    wait(true);
    void run(
      async () => {
        if (editing) await api('/v1/workflows', draft);
        else
          await api('/v1/dispatch', {
            recipients: targets,
            message: { ...draft, name: draft.name || 'Direct' },
            requestId,
            variables: vars,
            ...(when ? { when: new Date(when).toISOString() } : {}),
          });
        go(
          editing
            ? 'Workflows'
            : when || draft.delayMinutes
              ? 'Scheduled'
              : 'Delivery logs',
        );
      },
      editing ? 'Workflow saved' : 'Queued for delivery',
    ).finally(() => wait(false));
  }
  return (
    <div className="split">
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {editing ? (
          <label>
            Workflow name
            <input
              required
              maxLength={80}
              value={draft.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
        ) : (
          <>
            <label>
              Template
              <select
                value={draft.id || ''}
                onChange={(e) =>
                  set(
                    data.workflows.find((w) => w.id === e.target.value) ||
                      blank,
                  )
                }
              >
                <option value="">Custom message</option>
                {data.workflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="row">
              <strong>Recipients ({targets.length})</strong>
              {data.users.length ? (
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    select(
                      targets.length
                        ? []
                        : data.users.slice(0, 100).map((u) => u.externalId),
                    )
                  }
                >
                  {targets.length ? 'Clear' : 'Select up to 100'}
                </button>
              ) : (
                <button type="button" onClick={() => go('Recipients')}>
                  Add recipient
                </button>
              )}
            </div>
            <div className="choices">
              {data.users.map((u) => (
                <label key={u.id}>
                  <input
                    type="checkbox"
                    checked={targets.includes(u.externalId)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...targets, u.externalId]
                          : targets.filter((v) => v !== u.externalId),
                      )
                    }
                  />
                  {u.name || u.externalId} <small>{u.externalId}</small>
                </label>
              ))}
            </div>
          </>
        )}
        <label>
          Title
          <input
            required
            maxLength={200}
            placeholder="Welcome, {{name}}"
            value={draft.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <label>
          Message
          <textarea
            required
            rows={4}
            maxLength={10000}
            placeholder="Write your update…"
            value={draft.body}
            onChange={(e) => change({ body: e.target.value })}
          />
        </label>
        <small>
          Use {'{{name}}'} or {'{{externalId}}'} for personalization and{' '}
          {'{{topic}}'} for a custom variable.
        </small>
        {!editing &&
          variables.map((v) => (
            <label key={v}>
              {v}
              <input
                required
                value={vars[v] || ''}
                onChange={(e) => fill({ ...vars, [v]: e.target.value })}
              />
            </label>
          ))}
        <div className="pair">
          <label>
            Category
            <input
              required
              value={draft.category}
              onChange={(e) => change({ category: e.target.value })}
            />
          </label>
          <label>
            Priority
            <select
              value={draft.priority}
              onChange={(e) => change({ priority: e.target.value })}
            >
              {['URGENT', 'IMPORTANT', 'LOW'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>
        <strong>Channels</strong>
        <div className="actions">
          {channels.map((c) => (
            <label key={c}>
              <input
                type="checkbox"
                checked={draft.channels.includes(c)}
                onChange={(e) =>
                  change({
                    channels: e.target.checked
                      ? [...draft.channels, c]
                      : draft.channels.filter((x) => x !== c),
                  })
                }
              />
              {labels[c]}
            </label>
          ))}
        </div>
        <div className="pair">
          {!editing && (
            <label>
              Send at (local time)
              <input
                type="datetime-local"
                value={when}
                onChange={(e) => schedule(e.target.value)}
              />
            </label>
          )}
          <label>
            Delay in minutes
            <input
              type="number"
              min={0}
              max={525600}
              required
              value={draft.delayMinutes}
              onChange={(e) => change({ delayMinutes: Number(e.target.value) })}
            />
          </label>
        </div>
        <button
          className="primary"
          disabled={
            busy ||
            !draft.channels.length ||
            (!editing && (!targets.length || targets.length > 100))
          }
        >
          {editing ? (
            <>
              <Save />
              Save workflow
            </>
          ) : (
            <>
              <Send />
              {when || draft.delayMinutes ? 'Schedule' : 'Send now'}
            </>
          )}
        </button>
      </form>
      <div>
        <section className="card preview">
          <h2>Inbox preview</h2>
          <article>
            <span className="tile">
              <Bell />
            </span>
            <div>
              <small>{draft.category} · now</small>
              <strong>{preview(draft.title) || 'Notification title'}</strong>
              <p>{preview(draft.body) || 'Your message will appear here.'}</p>
            </div>
          </article>
        </section>
        <section className="card">
          <h2>Message assistant</h2>
          <p>
            {data.ai
              ? 'Analyze this draft with the configured AI provider.'
              : 'Local rules suggest a priority and topic. Connect an AI provider for model suggestions.'}
          </p>
          <button
            disabled={!draft.title || !draft.body}
            onClick={() =>
              void run(async () =>
                result(await api<Brief>('/v1/brief', { items: [draft] })),
              )
            }
          >
            <Sparkles />
            Analyze draft
          </button>
          {suggest && (
            <div className="line">
              <small>
                {suggest.source} · {suggest.priority} · {suggest.category}
              </small>
              <p>{suggest.summary}</p>
              <button
                onClick={() =>
                  change({
                    priority: suggest.priority,
                    category: suggest.category,
                  })
                }
              >
                Apply priority & topic
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
