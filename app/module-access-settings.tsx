'use client';
import { useEffect, useState } from 'react';
import { panelRequest, moduleNames, type ModuleKind } from './panel-types';
type Rule = { kind: ModuleKind; restricted: boolean; userEmails: string[]; revision: number };
export default function ModuleAccessSettings({ onChanged }: { onChanged?: () => void }) {
  const [rules, setRules] = useState<Rule[]>([]),
    [users, setUsers] = useState<{ email: string; name: string; role: string }[]>([]),
    [kind, setKind] = useState<ModuleKind>('planning'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [loading, setLoading] = useState(true);
  const rule = rules.find(r => r.kind === kind);
  async function load() {
    const d = await panelRequest('/api/module-access');
    setRules(d.rules);
    setUsers(d.users);
  }
  function patch(v: Partial<Rule>) {
    setRules(rows => rows.map(r => (r.kind === kind ? { ...r, ...v } : r)));
  }
  useEffect(() => {
    void load()
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  return (
    <section className="admin-module admin-module-access">
      <form
        className="admin-inline-form"
        onSubmit={async e => {
          e.preventDefault();
          if (!rule) return;
          setBusy(true);
          setError('');
          setStatus('');
          try {
            await panelRequest('/api/module-access', 'POST', rule);
            await load();
            window.dispatchEvent(new Event('module-access-changed'));
            onChanged?.();
            setStatus('Modulsynligheten har sparats.');
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2>Modulsynlighet</h2>
        {loading && <p>Läser in…</p>}
        {status && <p role="status">{status}</p>}
        <label>
          Modul
          <select value={kind} disabled={busy} onChange={e => setKind(e.target.value as ModuleKind)}>
            {Object.entries(moduleNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {rule && (
          <>
            <label className="planning-user-option">
              <input
                type="checkbox"
                checked={rule.restricted}
                onChange={e => patch({ restricted: e.target.checked })}
              />{' '}
              Välj vilka användare som ser modulen
            </label>
            {rule.restricted && (
              <div className="module-access-users">
                {users
                  .filter(u => u.role !== 'Administratör' && (u.role !== 'Chef' || kind === 'planning'))
                  .map(u => (
                    <label className="planning-user-option" key={u.email}>
                      <input
                        type="checkbox"
                        checked={rule.userEmails.includes(u.email)}
                        onChange={e =>
                          patch({
                            userEmails: e.target.checked
                              ? [...rule.userEmails, u.email]
                              : rule.userEmails.filter(v => v !== u.email),
                          })
                        }
                      />
                      {u.name}
                      {u.role === 'Chef' ? ' · Chef' : ''}
                    </label>
                  ))}
              </div>
            )}
            <small>Administratörer har alltid tillgång. Chefer kan bara få läsbehörighet till Planering.</small>
          </>
        )}
        {error && (
          <p role="alert" className="formerror">
            {error}
          </p>
        )}
        <div className="admin-form-actions">
          <button
            type="button"
            className="secondary"
            disabled={busy || loading}
            onClick={() => {
              setError('');
              void load()
                .then(() => setStatus('Ändringarna har återställts.'))
                .catch(e => setError(e.message));
            }}
          >
            Läs in igen
          </button>
          <button className="primary" disabled={busy || !rule}>
            Spara
          </button>
        </div>
      </form>
    </section>
  );
}
