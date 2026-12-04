'use client';
import { useEffect, useState } from 'react';
import { panelRequest } from './panel-types';
type Row = { email: string; name: string; role: string; students: boolean; personnel: boolean; revision: number };
export default function AdminPeopleVisibility() {
  const [rows, setRows] = useState<Row[] | null>(null),
    [search, setSearch] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  async function load() {
    setRows((await panelRequest('/api/admin/people-visibility')).users);
  }
  useEffect(() => {
    void load().catch(e => setError(e.message));
  }, []);
  return (
    <section className="admin-module">
      <h2>Synlighet för Elever och Personal</h2>
      <label>
        Sök person
        <input type="search" placeholder="Sök person" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      {rows ? (
        <form
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setError('');
            setStatus('');
            try {
              await panelRequest('/api/admin/people-visibility', 'POST', {
                users: rows.filter(r => r.role !== 'Administratör'),
              });
              await load();
              window.dispatchEvent(new Event('people-visibility-changed'));
              setStatus('Synligheten har sparats.');
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="people-visibility-list">
            <div className="people-visibility-head">
              <span>Namn</span>
              <span>Roll</span>
              <span>Elever</span>
              <span>Personal</span>
            </div>
            {rows
              .filter(r =>
                (r.name + ' ' + r.role).toLocaleLowerCase('sv-SE').includes(search.toLocaleLowerCase('sv-SE')),
              )
              .map(r => (
                <div className="people-visibility-row" key={r.email}>
                  <strong>{r.name}</strong>
                  <span>{r.role}</span>
                  {(['students', 'personnel'] as const).map(key => (
                    <label key={key}>
                      <span>{key === 'students' ? 'Elever' : 'Personal'}</span>
                      <input
                        aria-label={(key === 'students' ? 'Visa Elever för ' : 'Visa Personal för ') + r.name}
                        type="checkbox"
                        checked={r[key]}
                        disabled={busy || r.role === 'Administratör'}
                        onChange={e =>
                          setRows(old => old!.map(v => (v.email === r.email ? { ...v, [key]: e.target.checked } : v)))
                        }
                      />
                    </label>
                  ))}
                </div>
              ))}
          </div>
          <small>
            Rollens behörigheter gäller fortfarande. Administratörer behåller åtkomst. Inga bedömningar eller kontodata
            tas bort.
          </small>
          <div className="admin-form-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setStatus('');
                void load().catch(e => setError(e.message));
              }}
            >
              Återställ ändringar
            </button>
            <button className="primary" disabled={busy}>
              {busy ? 'Sparar…' : 'Spara'}
            </button>
          </div>
        </form>
      ) : (
        <p>Läser in…</p>
      )}
      {error && (
        <p role="alert" className="formerror">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}
