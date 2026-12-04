'use client';
import { useEffect, useState } from 'react';
export default function Setup() {
  const [configured, setConfigured] = useState<boolean | null>(null),
    [form, setForm] = useState({ token: '', name: '', username: '', password: '' }),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch('/api/setup')
      .then(r => r.json())
      .then(v => setConfigured(!!v.configured))
      .catch(() => setMessage('Databasen är inte redo.'));
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const r = await fetch('/api/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        }),
        v = await r.json();
      if (!r.ok) throw Error(v.error);
      setConfigured(true);
      setMessage('Administratören är skapad. Ta bort ADMIN_SETUP_TOKEN från Netlify och logga in.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="signin">
      <h1>Skapa administratör</h1>
      {configured === null ? (
        <p>Kontrollerar databasen…</p>
      ) : configured ? (
        <>
          <p>Administratör finns redan.</p>
          <a href="/">Till inloggningen</a>
        </>
      ) : (
        <form className="loginform" onSubmit={submit}>
          <label>
            Namn
            <input required value={form.name} onChange={e => setForm(s => ({ ...s, name: e.target.value }))} />
          </label>
          <label>
            Användarnamn
            <input
              required
              pattern="[A-Za-z0-9._-]{3,40}"
              value={form.username}
              onChange={e => setForm(s => ({ ...s, username: e.target.value }))}
            />
          </label>
          <label>
            Lösenord
            <input
              type="password"
              required
              minLength={12}
              value={form.password}
              onChange={e => setForm(s => ({ ...s, password: e.target.value }))}
            />
          </label>
          <label>
            Engångsnyckel från Netlify
            <input
              type="password"
              required
              value={form.token}
              onChange={e => setForm(s => ({ ...s, token: e.target.value }))}
            />
          </label>
          <button className="primary" disabled={busy}>
            Skapa administratör
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
