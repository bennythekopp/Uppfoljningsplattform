'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Modal from './ui-modal';
import { Search, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { kpRequest, kpBody } from './kp-client';
type Log = {
  id: string;
  occurredAt: number;
  actorName: string;
  actorRole: string;
  action: string;
  area: string;
  target: string;
  canRestore: boolean;
  restoredAt: number | null;
  restoredByName: string | null;
};
type Result = { items: Log[]; total: number; actors: { email: string; name: string }[]; actions: { action: string }[] };
export default function AdminActivity() {
  const [data, setData] = useState<Result | null>(null),
    [q, setQ] = useState(''),
    [actor, setActor] = useState(''),
    [action, setAction] = useState(''),
    [offset, setOffset] = useState(0),
    [refresh, setRefresh] = useState(0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [restoring, setRestoring] = useState<Log | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [clearing, setClearing] = useState(false),
    [clearError, setClearError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    const controller = new AbortController(),
      timer = setTimeout(() => {
        const params = new URLSearchParams({ q, actor, action, offset: String(offset) });
        kpRequest('/api/admin/activity?' + params, { signal: controller.signal })
          .then(v => {
            if (active) {
              setData(v);
              setError('');
            }
          })
          .catch(e => {
            if (active) setError(e.message);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, actor, action, offset, refresh]);
  async function restore() {
    if (!restoring || busy) return;
    setBusy(true);
    try {
      await kpRequest('/api/admin/activity/restore', kpBody('POST', { id: restoring.id }));
      setNotice('Bedömningen är återställd.');
      setRestoring(null);
      setRefresh(v => v + 1);
      window.dispatchEvent(new Event('assessment-restored'));
    } catch (e) {
      setNotice((e as Error).message);
      setRestoring(null);
    } finally {
      setBusy(false);
    }
  }
  async function clear() {
    if (busy) return;
    setBusy(true);
    setClearError('');
    try {
      const v = await kpRequest('/api/admin/activity', kpBody('POST', { action: 'clear', confirm: true }));
      setClearing(false);
      setQ('');
      setActor('');
      setAction('');
      setOffset(0);
      setNotice(v.removed + ' loggposter har rensats. Rensningen registreras som en ny händelse.');
      setRefresh(v => v + 1);
    } catch (e) {
      setClearError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="personnelcard adminactivity">
        <div className="sectionhead">
          <div>
            <h2>Aktivitetslogg</h2>
            <p>Ändringar, inloggningar och nekad åtkomst – när och av vem.</p>
          </div>
          <div className="admin-heading-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setClearError('');
                setClearing(true);
              }}
            >
              <Trash2 size={16} />
              Rensa aktivitetslogg
            </button>
            <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
              <RefreshCw size={16} /> Uppdatera
            </button>
          </div>
        </div>
        {notice && (
          <p className="personnelnotice" role="status">
            {notice}
          </p>
        )}
        <div className="activityfilters">
          <label className="personnelsearch">
            <Search size={18} />
            <input
              aria-label="Sök i loggen"
              placeholder="Sök i loggen"
              value={q}
              onChange={e => {
                setQ(e.target.value);
                setOffset(0);
              }}
            />
          </label>
          <select
            aria-label="Filtrera användare"
            value={actor}
            onChange={e => {
              setActor(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Alla användare</option>
            {data?.actors.map(a => (
              <option key={a.email} value={a.email}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrera händelser"
            value={action}
            onChange={e => {
              setAction(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">Alla händelser</option>
            {data?.actions.map(a => (
              <option key={a.action}>{a.action}</option>
            ))}
          </select>
        </div>
        <p className="personnelannual">
          Upprepade identiska säkerhetshändelser från samma konto eller anslutning visas högst en gång per minut.
          Lösenord och inloggningsnycklar sparas aldrig i loggen.
        </p>
        {error && <p role="alert">{error}</p>}
        {loading ? (
          <p>Läser in loggen…</p>
        ) : (
          !error && (
            <>
              <div className="activitytablewrap">
                <table className="activitytable">
                  <thead>
                    <tr>
                      <th>Datum och tid</th>
                      <th>Användare</th>
                      <th>Händelse</th>
                      <th>Gäller</th>
                      <th>Återställning</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.items.map(l => (
                      <tr key={l.id}>
                        <td data-label="Datum och tid">
                          {new Date(l.occurredAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}
                        </td>
                        <td data-label="Användare">
                          {l.actorName}
                          <small>{l.actorRole}</small>
                        </td>
                        <td data-label="Händelse">
                          {l.action}
                          <small>{l.area}</small>
                        </td>
                        <td data-label="Gäller">{l.target}</td>
                        <td data-label="Återställning">
                          {l.restoredAt ? (
                            <small className="activityrestored">
                              Återställd av {l.restoredByName}
                              <br />
                              {new Date(l.restoredAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}
                            </small>
                          ) : l.canRestore ? (
                            <button
                              type="button"
                              className="secondary activityrestore"
                              disabled={busy}
                              onClick={() => {
                                setNotice('');
                                setRestoring(l);
                              }}
                              aria-label={'Återställ ' + l.target}
                            >
                              <RotateCcw size={16} /> Återställ
                            </button>
                          ) : [
                              'Bedömning borttagen',
                              'Pågående bedömning borttagen',
                              'Arkiverad bedömning borttagen',
                            ].includes(l.action) ? (
                            <small>Återställningskopia saknas</small>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!data?.items.length && (
                <p>Inga händelser matchar sökningen. Loggen börjar registrera ändringar efter denna uppdatering.</p>
              )}
              <div className="activitypagination">
                <button type="button" disabled={!offset} onClick={() => setOffset(v => Math.max(0, v - 100))}>
                  Föregående
                </button>
                <span>
                  {data?.total || 0} händelser · sida {Math.floor(offset / 100) + 1}
                </span>
                <button
                  type="button"
                  disabled={offset + 100 >= (data?.total || 0)}
                  onClick={() => setOffset(v => v + 100)}
                >
                  Nästa
                </button>
              </div>
            </>
          )
        )}
      </section>
      {clearing && (
        <Modal
          title="Rensa aktivitetsloggen?"
          onClose={() => {
            if (!busy) setClearing(false);
          }}
        >
          <p>
            Alla nuvarande loggposter och deras återställningskopior tas bort. Åtgärden kan inte ångras. Bedömningar och
            protokoll behålls.
          </p>
          <p>Rensningen registreras som en ny händelse.</p>
          {clearError && (
            <p role="alert" className="formerror">
              {clearError}
            </p>
          )}
          <div className="modalactions">
            <button type="button" className="cancel-button" disabled={busy} onClick={() => setClearing(false)}>
              Avbryt
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void clear()}>
              Rensa loggen
            </button>
          </div>
        </Modal>
      )}
      {restoring &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modalback"
            onClick={() => {
              if (!busy) setRestoring(null);
            }}
          >
            <section
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-label="Återställ bedömning?"
              onClick={e => e.stopPropagation()}
            >
              <h2>Återställ bedömning?</h2>
              <p>{restoring.target}</p>
              <p>
                Bedömningen och dess kommentarer återställs. Nyare bedömningar skrivs inte över. Återställningen
                registreras i aktivitetsloggen.
              </p>
              <div className="modalactions">
                <button
                  className="cancel-button"
                  type="button"
                  autoFocus
                  disabled={busy}
                  onClick={() => setRestoring(null)}
                >
                  Avbryt
                </button>
                <button type="button" className="primary" disabled={busy} onClick={() => void restore()}>
                  <RotateCcw size={17} /> Återställ
                </button>
              </div>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
