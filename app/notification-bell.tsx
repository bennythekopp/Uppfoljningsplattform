'use client';
import { fetchJson } from './request-json';
import { activeInterval } from './client-activity';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X } from 'lucide-react';
import './notification-bell.css';
import type { PlanningNotice } from './planning-notification-types';
import NotificationValueCell from './notification-value';
type Notice = {
  id: string;
  body: string;
  title?: string;
  createdAt: number;
  expiresAt?: number | null;
  read: boolean;
  kind?: 'schedule' | 'proposal';
  day?: string;
  columnId?: string;
  suggestionId?: string | null;
  payload?: PlanningNotice['payload'];
};
export default function NotificationBell({ role, email, app = false }: { role: string; email: string; app?: boolean }) {
  const [notices, setNotices] = useState<Notice[]>([]),
    [open, setOpen] = useState(false),
    [error, setError] = useState(''),
    // Notices that were unread when the panel opened stay highlighted until it closes.
    [fresh, setFresh] = useState<Set<string>>(new Set());
  const host = useRef<HTMLDivElement>(null),
    popup = useRef<HTMLElement>(null);
  const [bounds, setBounds] = useState({ left: 12, top: 70, width: 370, height: 500 });
  const load = useCallback(async () => {
    try {
      const rows: Notice[] = await fetchJson('/api/notifications', { headers: app ? { 'x-tc-app': 'planning' } : {} });
      const visible = app ? rows.filter(n => n.kind !== 'proposal') : rows;
      setNotices(visible);
      return visible;
    } catch {
      return undefined;
    }
  }, [app]);
  useEffect(() => {
    if (!open) setFresh(new Set());
  }, [open]);
  useEffect(() => {
    void load();
    const interval = activeInterval(() => load(), 600000);
    window.addEventListener('site-notifications-changed', load);
    return () => {
      interval();
      window.removeEventListener('site-notifications-changed', load);
    };
  }, [load, email, role]);
  useEffect(() => {
    const ends = notices.flatMap(n => (n.expiresAt ? [n.expiresAt] : []));
    if (!ends.length) return;
    const timer = setTimeout(
      () => {
        setNotices(rows => rows.filter(n => !n.expiresAt || n.expiresAt > Date.now()));
      },
      Math.min(2147483647, Math.max(1, Math.min(...ends) - Date.now() + 20)),
    );
    return () => clearTimeout(timer);
  }, [notices, load]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!host.current?.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const v = window.visualViewport,
        x = v?.offsetLeft || 0,
        y = v?.offsetTop || 0,
        w = v?.width || window.innerWidth,
        h = v?.height || window.innerHeight,
        button = host.current?.getBoundingClientRect();
      const width = Math.min(370, Math.max(0, w - 24)),
        top = Math.max(y + 12, Math.min((button?.bottom || y + 58) + 8, y + h - 80));
      setBounds({
        left: Math.max(x + 12, Math.min((button?.right || x + w - 12) - width, x + w - width - 12)),
        top,
        width,
        height: Math.max(40, y + h - top - 12),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [open]);
  async function post(payload: object) {
    const res = await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(app ? { 'x-tc-app': 'planning' } : {}) },
      body: JSON.stringify(payload),
    });
    const result = await res.json();
    if (!res.ok) throw Error(result.error || 'Kunde inte spara notisen');
    return result;
  }
  async function read(notice: Notice) {
    if (notice.read) return;
    try {
      const result = await post({ action: 'read', id: notice.id });
      setNotices(rows =>
        rows.map(n => (n.id === notice.id ? { ...n, read: true, expiresAt: result.expiresAt ?? n.expiresAt } : n)),
      );
    } catch (e) {
      setError((e as Error).message);
    }
  }
  /** Opening the panel marks every visible notice as read. */
  async function readAll(rows: Notice[]) {
    const ids = rows.filter(n => !n.read).map(n => n.id);
    if (!ids.length) return;
    setFresh(new Set(ids));
    try {
      const result = await post({ action: 'readAll', ids });
      const done = new Set<string>(result.read || []);
      setNotices(list =>
        list.map(n => (done.has(n.id) ? { ...n, read: true, expiresAt: result.expiresAt?.[n.id] ?? n.expiresAt } : n)),
      );
      // The other bell (mobile/desktop header) updates its counter too.
      window.dispatchEvent(new Event('site-notifications-changed'));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function openNotice(n: Notice) {
    await read(n);
    setOpen(false);
    if (app) {
      if (!n.day || !/^\d{4}-\d\d-\d\d$/.test(n.day) || Number.isNaN(new Date(n.day + 'T12:00:00Z').getTime())) return;
      const url = new URL('/planering-app', window.location.origin);
      url.searchParams.set('day', n.day);
      if (n.columnId) url.searchParams.set('column', n.columnId);
      const field = n.payload?.field || n.payload?.changes[0]?.field;
      if (field) url.searchParams.set('field', field);
      url.searchParams.set('notice', '1');
      window.location.assign(url.href);
      return;
    }
    window.dispatchEvent(
      new CustomEvent('planning-notice-open', {
        detail: { day: n.day, columnId: n.columnId, suggestionId: n.suggestionId, kind: n.kind },
      }),
    );
  }
  const unread = notices.filter(n => !n.read).length;
  return (
    <div className={'site-notifications' + (app ? ' app-notifications' : '')} ref={host}>
      <button
        type="button"
        className="notification-trigger"
        aria-label={unread ? `${unread} nya notiser` : 'Notiser'}
        aria-expanded={open}
        onClick={() => {
          const opening = !open;
          setOpen(opening);
          setError('');
          void load().then(rows => {
            if (opening && rows) void readAll(rows);
          });
        }}
      >
        <Bell size={21} />
        {unread > 0 && <span className="notification-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open &&
        createPortal(
          <section
            ref={popup}
            style={{ left: bounds.left, top: bounds.top, width: bounds.width, maxHeight: bounds.height }}
            className="notification-popover"
            role="dialog"
            aria-label="Notiser"
          >
            <header>
              <strong>Notiser</strong>
              <button type="button" aria-label="Stäng notiser" onClick={() => setOpen(false)}>
                <X size={18} />
              </button>
            </header>
            {error && (
              <p className="notification-error" role="alert">
                {error}
              </p>
            )}
            <div className="notification-list">
              {notices.length ? (
                notices.map(n =>
                  n.kind && n.payload ? (
                    <article
                      key={n.id}
                      className={n.read && !fresh.has(n.id) ? '' : 'unread'}
                      onClick={() => {
                        void read(n);
                        if (n.id.startsWith('drive-reconnect-') && !app) {
                          setOpen(false);
                          window.dispatchEvent(new Event('backup-notice-open'));
                        }
                      }}
                    >
                      <time>
                        {new Date(n.createdAt).toLocaleString('sv-SE', {
                          timeZone: 'Europe/Stockholm',
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </time>
                      <strong>{n.title}</strong>
                      {(!n.read || fresh.has(n.id)) && <i aria-label="Ny" />}
                      <p>{n.kind === 'proposal' ? n.body : n.payload.columnName}</p>
                      <small>
                        {n.day} · {n.payload.columnName}
                        {n.payload.field
                          ? ' · ' +
                            (n.payload.field === 'tour' ? 'Tur' : n.payload.field === 'task' ? 'Uppgift' : 'Text')
                          : ''}
                      </small>
                      {n.payload.changes.map((v, index) => (
                        <div className="notice-change" key={index}>
                          <small>{v.field === 'tour' ? 'Tur' : v.field === 'task' ? 'Uppgift' : 'Text'}</small>
                          <NotificationValueCell value={v.before} />
                          <span aria-hidden="true">→</span>
                          <NotificationValueCell value={v.after} />
                        </div>
                      ))}
                      <button
                        type="button"
                        className="primary"
                        onClick={e => {
                          e.stopPropagation();
                          openNotice(n);
                        }}
                      >
                        {n.kind === 'proposal' ? 'Visa ändringsförslag' : 'Visa i planeringen'}
                      </button>
                    </article>
                  ) : (
                    <button
                      type="button"
                      key={n.id}
                      className={n.read && !fresh.has(n.id) ? '' : 'unread'}
                      onClick={() => {
                        void read(n);
                        if (n.id.startsWith('drive-reconnect-') && !app) {
                          setOpen(false);
                          window.dispatchEvent(new Event('backup-notice-open'));
                        }
                      }}
                    >
                      <time>{new Date(n.createdAt).toLocaleDateString('sv-SE')}</time>
                      <span>
                        {n.title && <strong className="notification-title">{n.title}</strong>}
                        {n.body}
                      </span>
                      {(!n.read || fresh.has(n.id)) && <i aria-label="Ny" />}
                    </button>
                  ),
                )
              ) : (
                <p>Inga meddelanden.</p>
              )}
            </div>
          </section>,
          document.body,
        )}
    </div>
  );
}
