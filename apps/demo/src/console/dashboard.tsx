import { useState } from 'react';
import {
  Send,
  Plus,
  ChevronRight,
  CheckCheck,
  Mail,
  AlertCircle,
} from 'lucide-react';
import { labels, date, type Context } from './model.js';

export function Logs({ data, go, full = false }: Context & { full?: boolean }) {
  const [query, set] = useState(''),
    [filter, choose] = useState('All');
  const rows = data.events.filter(
    (n) =>
      (n.title + ' ' + n.user.externalId)
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (filter === 'All' || n.deliveries.some((d) => d.status === filter)),
  );
  return (
    <section className="card logs">
      <div className="row">
        <h2>{full ? 'Latest 100 notifications' : 'Recent activity'}</h2>
        {full ? (
          <div className="actions">
            <input
              placeholder="Search title or recipient"
              value={query}
              onChange={(e) => set(e.target.value)}
            />
            <select
              aria-label="Delivery status"
              value={filter}
              onChange={(e) => choose(e.target.value)}
            >
              {[
                'All',
                'PENDING',
                'DELIVERED',
                'SUPPRESSED',
                'PROCESSING',
                'FAILED',
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </div>
        ) : (
          <button className="link" onClick={() => go('Delivery logs')}>
            View all <ChevronRight />
          </button>
        )}
      </div>
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Notification</th>
                <th>Recipient</th>
                <th>Channel status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, full ? 100 : 5).map((n) => (
                <tr key={n.id}>
                  <td>
                    <strong>{n.title}</strong>
                    <small>
                      {n.category || 'default'} · {n.priority.toLowerCase()}
                    </small>
                    {full && <p>{n.body}</p>}
                  </td>
                  <td>{n.user.externalId}</td>
                  <td>
                    {n.visible && (
                      <span className="pill good">
                        Inbox ·{' '}
                        {n.archivedAt
                          ? 'archived'
                          : n.readAt
                            ? 'read'
                            : 'unread'}
                      </span>
                    )}
                    {!n.visible && !n.deliveries.length && 'Inbox suppressed'}
                    {n.deliveries.map((d) => (
                      <div key={d.id}>
                        <span className={'pill ' + d.status}>
                          {labels[d.channel]} · {d.status.toLowerCase()}
                        </span>
                        {full && (
                          <small>
                            {d.attempts} attempts {d.error && ' · ' + d.error}
                          </small>
                        )}
                      </div>
                    ))}
                  </td>
                  <td>{date(n.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">
          {full
            ? 'No matching notifications'
            : 'Activity will appear here after your first send.'}
        </p>
      )}
    </section>
  );
}
export function Dashboard(ctx: Context) {
  const { data, go } = ctx;
  const count = (status: string) =>
    data.counts
      .filter((c) => c.status === status)
      .reduce((a, c) => a + c._count, 0);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(Date.now() - (6 - index) * 86400000)
      .toISOString()
      .slice(0, 10);
    return data.series.find((s) => s.day === day) || { day, total: 0, read: 0 };
  });
  const max = Math.max(1, ...days.map((d) => d.total));
  return (
    <>
      {!data.people && (
        <section className="welcome row">
          <div>
            <h2>Who should receive your first update?</h2>
            <p>Add a recipient to try the live inbox and test delivery.</p>
          </div>
          <button onClick={() => go('Recipients')}>
            <Plus />
            Add recipient
          </button>
        </section>
      )}
      <div className="metrics">
        {(
          [
            ['Notifications', data.total, Send],
            ['Read', data.read, CheckCheck],
            ['External deliveries', count('DELIVERED'), Mail],
            ['Failed deliveries', count('FAILED'), AlertCircle],
          ] as const
        ).map(([title, value, Icon]) => (
          <section className="card metric" key={title}>
            <span className="tile">
              <Icon />
            </span>
            <div>
              <small>{title}</small>
              <b>{value.toLocaleString()}</b>
            </div>
          </section>
        ))}
      </div>
      <div className="charts">
        <section className="card">
          <div className="row">
            <h2>Notification volume</h2>
            <small>Last 7 days · UTC</small>
          </div>
          <div className="legend">
            <i />
            Created <i />
            Read
          </div>
          <div className="plot">
            {days.map((d) => (
              <div
                key={d.day}
                title={
                  d.day + ' · ' + d.total + ' created, ' + d.read + ' read'
                }
              >
                <b>{d.total}</b>
                <div className="bar" style={{ height: (120 * d.total) / max }}>
                  <div style={{ height: (120 * d.read) / max }} />
                </div>
                <small>
                  {new Date(d.day).toLocaleDateString('en-US', {
                    weekday: 'short',
                    timeZone: 'UTC',
                  })}
                </small>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <h2>Delivery channels</h2>
          {['EMAIL', 'WEB_PUSH', 'MOBILE_PUSH'].map((c) => {
            const rows = data.counts.filter((r) => r.channel === c);
            const total = rows.reduce((a, r) => a + r._count, 0);
            const delivered =
              rows.find((r) => r.status === 'DELIVERED')?._count || 0;
            return (
              <div className="track" key={c}>
                <div className="row">
                  <strong>{labels[c]}</strong>
                  <small>
                    {delivered} / {total} delivered
                  </small>
                </div>
                <progress value={delivered} max={total || 1} />
              </div>
            );
          })}
          <small>
            {data.provider === 'mock'
              ? 'Email uses simulated delivery.'
              : 'Email uses SMTP.'}
          </small>
        </section>
      </div>
      <Logs {...ctx} />
    </>
  );
}
