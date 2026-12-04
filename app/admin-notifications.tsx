'use client';
import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Users } from 'lucide-react';
import Modal from './ui-modal';
import { panelRequest, panelDate } from './panel-types';
import { noticeLocalTime, noticeTimestamp } from './notification-time';
type Notice = {
  id: string;
  title: string;
  body: string;
  roles: string[];
  createdAt: number;
  startsAt: number;
  expiresAt: number | null;
  revision: number;
  readCount: number;
};
type Reader = { userEmail: string; name: string; readAt: number };
const roles = ['Administratör', 'Instruktör', 'Handledare', 'Chef'];
export default function AdminNotifications() {
  const [rows, setRows] = useState<Notice[] | null>(null),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState<Notice | 'new' | null>(null),
    [removing, setRemoving] = useState<Notice | null>(null),
    [readNotice, setReadNotice] = useState<Notice | null>(null),
    [readers, setReaders] = useState<Reader[] | null>(null),
    [readerError, setReaderError] = useState('');
  const [title, setTitle] = useState(''),
    [body, setBody] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [starts, setStarts] = useState(''),
    [ends, setEnds] = useState(''),
    [noEnd, setNoEnd] = useState(true),
    [formError, setFormError] = useState('');
  async function load() {
    const data = await panelRequest('/api/admin/notifications');
    setRows(data.notices);
    setError('');
  }
  useEffect(() => {
    void load().catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (!readNotice) return;
    let live = true;
    setReaders(null);
    setReaderError('');
    panelRequest('/api/admin/notifications?readers=' + encodeURIComponent(readNotice.id))
      .then(d => {
        if (live) setReaders(d.readers);
      })
      .catch(e => {
        if (live) setReaderError(e.message);
      });
    return () => {
      live = false;
    };
  }, [readNotice]);
  function edit(n: Notice | 'new') {
    setEditing(n);
    setFormError('');
    setTitle(n === 'new' ? '' : n.title);
    setBody(n === 'new' ? '' : n.body);
    setSelected(n === 'new' ? [] : n.roles);
    setStarts(noticeLocalTime(n === 'new' ? Date.now() : n.startsAt || n.createdAt));
    setEnds(n === 'new' || n.expiresAt === null ? '' : noticeLocalTime(n.expiresAt));
    setNoEnd(n === 'new' || n.expiresAt === null);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFormError('');
    setBusy(true);
    try {
      const startsAt = noticeTimestamp(starts),
        expiresAt = noEnd ? null : noticeTimestamp(ends);
      if (expiresAt !== null && expiresAt <= startsAt) throw Error('Sluttiden måste ligga efter starttiden.');
      await panelRequest('/api/admin/notifications', 'POST', {
        action: editing === 'new' ? 'publish' : 'update',
        ...(editing && editing !== 'new' ? { id: editing.id, revision: editing.revision } : {}),
        title,
        body,
        roles: selected,
        startsAt,
        expiresAt,
      });
      setEditing(null);
      setStatus('Notisen har sparats.');
      window.dispatchEvent(new Event('site-notifications-changed'));
      await load().catch(e => setError(e.message));
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!removing || busy) return;
    setBusy(true);
    setFormError('');
    try {
      await panelRequest('/api/admin/notifications', 'POST', {
        action: 'delete',
        id: removing.id,
        revision: removing.revision,
      });
      setRemoving(null);
      setStatus('Notisen har tagits bort.');
      window.dispatchEvent(new Event('site-notifications-changed'));
      await load().catch(e => setError(e.message));
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-module admin-notices">
      <div className="sectionhead">
        <h2>Notiser</h2>
        <button type="button" className="secondary" onClick={() => edit('new')}>
          <Plus size={16} />
          Ny notis
        </button>
      </div>
      {error && (
        <p role="alert" className="formerror">
          {error}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setError('');
              void load().catch(e => setError(e.message));
            }}
          >
            Försök igen
          </button>
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {rows === null && !error ? (
        <p>Läser in notiser…</p>
      ) : !rows?.length ? (
        <p>Inga notiser skapade.</p>
      ) : (
        <div className="admin-notice-list">
          {rows?.map(n => (
            <article key={n.id}>
              <div>
                <strong>{n.title || n.body.slice(0, 80)}</strong>
                {n.title && <p>{n.body}</p>}
                <small>{n.roles.join(' · ')}</small>
                <small>
                  {n.startsAt > Date.now()
                    ? 'Kommande'
                    : n.expiresAt !== null && n.expiresAt <= Date.now()
                      ? 'Utgången'
                      : 'Synlig'}{' '}
                  · Från {panelDate(n.startsAt || n.createdAt)} ·{' '}
                  {n.expiresAt === null ? 'Utan slutdatum' : 'Till ' + panelDate(n.expiresAt)}
                </small>
              </div>
              <div className="admin-notice-actions">
                <button
                  type="button"
                  className="secondary"
                  aria-label={'Redigera ' + (n.title || 'notis')}
                  onClick={() => edit(n)}
                >
                  <Pencil size={16} />
                  Redigera
                </button>
                <button type="button" className="secondary" onClick={() => setReadNotice(n)}>
                  <Users size={16} />
                  Läst av {n.readCount}
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-label={'Ta bort ' + (n.title || 'notis')}
                  onClick={() => {
                    setFormError('');
                    setRemoving(n);
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && (
        <Modal
          title={editing === 'new' ? 'Ny notis' : 'Redigera notis'}
          onClose={() => {
            if (!busy) setEditing(null);
          }}
        >
          <form className="admin-notice-form" onSubmit={save}>
            <label>
              Rubrik
              <input maxLength={160} value={title} onChange={e => setTitle(e.target.value)} />
            </label>
            <label>
              Meddelande
              <textarea required rows={5} maxLength={4000} value={body} onChange={e => setBody(e.target.value)} />
            </label>
            <fieldset disabled={busy}>
              <legend>Visa för</legend>
              {roles.map(r => (
                <label key={r} className="admin-check">
                  <input
                    type="checkbox"
                    checked={selected.includes(r)}
                    onChange={e => setSelected(old => (e.target.checked ? [...old, r] : old.filter(v => v !== r)))}
                  />
                  {r}
                </label>
              ))}
            </fieldset>
            <label>
              Synlig från (svensk tid)
              <input required type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} />
            </label>
            <label className="admin-check">
              <input type="checkbox" checked={noEnd} onChange={e => setNoEnd(e.target.checked)} />
              Visa utan slutdatum
            </label>
            {!noEnd && (
              <label>
                Synlig till (svensk tid)
                <input required type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} />
              </label>
            )}
            {editing !== 'new' && (
              <small>
                Om text eller mottagarroller ändras nollställs läskvittona. Ändring av enbart datum behåller dem.
              </small>
            )}
            {formError && (
              <p role="alert" className="formerror">
                {formError}
              </p>
            )}
            <div className="modalactions">
              <button type="button" className="cancel-button" disabled={busy} onClick={() => setEditing(null)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy || !selected.length}>
                {busy ? 'Sparar…' : 'Spara notis'}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {removing && (
        <Modal
          title="Ta bort notis?"
          onClose={() => {
            if (!busy) setRemoving(null);
          }}
        >
          <p>{removing.title || removing.body}</p>
          <p>Notisen tas bort för alla mottagare tillsammans med sina läskvitton.</p>
          {formError && (
            <p role="alert" className="formerror">
              {formError}
            </p>
          )}
          <div className="modalactions">
            <button type="button" className="cancel-button" disabled={busy} onClick={() => setRemoving(null)}>
              Avbryt
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void remove()}>
              Ta bort notis
            </button>
          </div>
        </Modal>
      )}
      {readNotice && (
        <Modal title="Läst av" onClose={() => setReadNotice(null)}>
          <p>{readNotice.title || readNotice.body}</p>
          {readerError ? (
            <p role="alert" className="formerror">
              {readerError}
            </p>
          ) : readers === null ? (
            <p>Läser in…</p>
          ) : (
            <>
              <p>
                {readers.length} {readers.length === 1 ? 'person har' : 'personer har'} läst notisen.
              </p>
              {readers.length > 0 && (
                <div className="admin-table-scroll">
                  <table className="admin-reader-table">
                    <thead>
                      <tr>
                        <th>Person</th>
                        <th>Läst den</th>
                      </tr>
                    </thead>
                    <tbody>
                      {readers.map(r => (
                        <tr key={r.userEmail}>
                          <td>{r.name}</td>
                          <td>{panelDate(r.readAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
          <div className="modalactions">
            <button type="button" className="secondary" onClick={() => setReadNotice(null)}>
              Stäng
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
