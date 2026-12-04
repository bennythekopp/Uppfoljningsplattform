'use client';
import { NotificationSwitch } from './notification-toggle';
import { useEffect, useState } from 'react';
import { panelRequest } from './panel-types';
import { notificationHorizons, type NotificationHorizon } from './planning-notification-types';
type Settings = {
  notifyTours: boolean;
  notifyTasks: boolean;
  enabled: boolean;
  horizon: NotificationHorizon;
  revision: number;
  pushConfigured: boolean;
  retrying: number;
};
export default function AdminNotificationSettings() {
  const [data, setData] = useState<Settings | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  async function load() {
    setData(await panelRequest('/api/admin/planning-notifications'));
  }
  useEffect(() => {
    void load().catch(e => setError(e.message));
  }, []);
  return (
    <section className="admin-module">
      <h2>Notiser för schemaändringar</h2>
      {data ? (
        <form
          className="admin-inline-form"
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setError('');
            setStatus('');
            try {
              await panelRequest('/api/admin/planning-notifications', 'POST', data);
              await load();
              setStatus('Notisinställningarna har sparats.');
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="admin-check">
            <input
              type="checkbox"
              checked={data.enabled}
              disabled={busy}
              onChange={e => setData({ ...data, enabled: e.target.checked })}
            />
            Skicka notiser till mobilen och hemsidan
          </label>
          <label>
            Avisera ändringar inom
            <select
              disabled={busy}
              value={data.horizon}
              onChange={e => setData({ ...data, horizon: e.target.value as NotificationHorizon })}
            >
              {Object.entries(notificationHorizons).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="notice-field-options">
            <label>
              Ändrade turer
              <NotificationSwitch
                enabled={data.notifyTours}
                disabled={busy}
                onChange={() => setData({ ...data, notifyTours: !data.notifyTours })}
              />
            </label>
            <label>
              Ändrade uppgifter
              <NotificationSwitch
                enabled={data.notifyTasks}
                disabled={busy}
                onChange={() => setData({ ...data, notifyTasks: !data.notifyTasks })}
              />
            </label>
            <small>Välj ett eller båda alternativen.</small>
          </div>
          <p>
            Gäller ändringar i användarens eget schema. Samma datumintervall och gemensamma på/av-inställning används
            för mobilen och hemsidans bjällra. Varje användare väljer dessutom själv under kugghjulet.
          </p>
          {!data.pushConfigured && (
            <p role="status">Telefonpush behöver konfigureras i Netlify. Webbnotiser kan användas ändå.</p>
          )}
          {data.retrying > 0 && <p role="status">{data.retrying} telefonnotiser väntar på nytt leveransförsök.</p>}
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
