'use client';
import { activeInterval } from './client-activity';
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, CloudUpload, Search } from 'lucide-react';
import { panelRequest, panelDate } from './panel-types';
import {
  catalogTree,
  copyModeLabels,
  optionsFromRow,
  selectedPath,
  toggleSelection,
  type BackupOptions,
  type CatalogNode,
} from '../lib/backup/options';
export default function AdminBackups() {
  const [data, setData] = useState<any>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [enabled, setEnabled] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [dirty, setDirty] = useState(false),
    [revision, setRevision] = useState(0),
    [options, setOptions] = useState<BackupOptions>(optionsFromRow({})),
    [catalog, setCatalog] = useState<{ path: string; kind: string }[] | null>(null),
    [catalogError, setCatalogError] = useState(''),
    [search, setSearch] = useState(''),
    [expanded, setExpanded] = useState<string[]>(['Instruktörspanel', 'Personal', 'Elever']);
  async function load(initial = false) {
    const d = await panelRequest('/api/admin/backups');
    setData(d);
    if (initial) {
      setEnabled(d.settings.enabled);
      setConfirmed(d.settings.restricted_confirmed);
      setRevision(d.settings.revision);
      setOptions(optionsFromRow(d.settings));
    }
  }
  async function loadCatalog() {
    setCatalogError('');
    try {
      const d = await panelRequest('/api/admin/backups?catalog=1');
      setCatalog(d.files);
    } catch (e) {
      setCatalogError((e as Error).message);
    }
  }
  useEffect(() => {
    let live = true;
    void load(true).catch(e => live && setMessage(e.message));
    const t = activeInterval(() => load().catch(e => live && setMessage(e.message)), 15000);
    return () => {
      live = false;
      t();
    };
  }, []);
  useEffect(() => {
    if (options.copyMode === 'selected' && catalog === null && !catalogError) void loadCatalog();
  }, [options.copyMode, catalog, catalogError]);
  const tree = useMemo(() => catalogTree(catalog || []), [catalog]);
  const update = (next: Partial<BackupOptions>) => {
    setOptions(o => ({ ...o, ...next }));
    setDirty(true);
  };
  async function act(action: string, extra: any = {}) {
    setBusy(true);
    setMessage('');
    try {
      const result = await panelRequest('/api/admin/backups', 'POST', { action, ...extra });
      setMessage(
        action === 'test'
          ? 'Anslutningen fungerar: ' + result.name
          : action === 'run'
            ? 'Säkerhetskopieringen är begärd. En befintlig körning fortsätter om en redan pågår.'
            : action === 'settings'
              ? 'Inställningarna är sparade.'
              : 'Säkerhetskopieringen återupptas.',
      );
      await load(action === 'settings');
      if (action === 'settings') setDirty(false);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function connectGoogleDrive(action: 'connect' | 'disconnect') {
    if (
      action === 'disconnect' &&
      !confirm(
        'Koppla från Google Drive och stoppa automatisk säkerhetskopiering? Befintliga kopior i Google Drive ligger kvar.',
      )
    )
      return;
    setBusy(true);
    setMessage('');
    try {
      const result = await panelRequest('/api/admin/backups/googledrive', 'POST', { action });
      if (action === 'connect') {
        window.location.assign(result.url);
        return;
      }
      await load(true);
      setDirty(false);
      setMessage('Google Drive är frånkopplat.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const scheduleValue =
    options.scheduleKind === 'interval' ? 'interval:' + options.intervalHours : options.scheduleKind;
  const missing = options.selectedPaths.filter(p => catalog && !catalog.some(f => selectedPath(f.path, [p])));
  const renderNode = (node: CatalogNode, depth = 0): React.ReactNode => {
    const matches = (n: CatalogNode): boolean =>
      n.path.toLocaleLowerCase('sv').includes(search.toLocaleLowerCase('sv')) || n.children.some(matches);
    if (search && !matches(node)) return null;
    const checked = selectedPath(node.path, options.selectedPaths),
      partial = !checked && options.selectedPaths.some(p => p.startsWith(node.path + '/')),
      open = !!search || expanded.includes(node.path);
    return (
      <div key={node.path} className="backup-tree-node">
        <div className="backup-tree-row" style={{ paddingInlineStart: depth * 16 }}>
          {node.children.length ? (
            <button
              type="button"
              aria-label={(open ? 'Fäll ihop ' : 'Öppna ') + node.name}
              aria-expanded={open}
              onClick={() =>
                setExpanded(v => (v.includes(node.path) ? v.filter(p => p !== node.path) : [...v, node.path]))
              }
            >
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : (
            <span className="backup-tree-spacer" />
          )}
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={checked}
              ref={el => {
                if (el) el.indeterminate = partial;
              }}
              onChange={e =>
                update({ selectedPaths: toggleSelection(options.selectedPaths, node.path, e.target.checked, tree) })
              }
            />
            <span>
              {node.name}
              {node.kind === 'document' && <small>Word / PDF / JSON</small>}
              {node.kind === 'protocol' && <small>PDF</small>}
            </span>
          </label>
        </div>
        {open && node.children.map(n => renderNode(n, depth + 1))}
      </div>
    );
  };
  return (
    <section className="backup-settings">
      <h2>Säkerhetskopiering</h2>
      {message && <p role="status">{message}</p>}
      {!data ? (
        <p>Läser in…</p>
      ) : (
        <>
          <div className="backup-connection">
            <span>Google Drive · Privat konto</span>
            <span className={data.connection?.connected ? 'backup-ready' : ''}>
              {data.connection?.connected
                ? 'Anslutet'
                : data.connection?.needsReconnect
                  ? 'Anslut igen'
                  : 'Inte anslutet'}
            </span>
          </div>
          {!data.configured && <p>Se docs/google-drive.md i projektet.</p>}
          <div className="backup-actions backup-connect">
            <button
              className="secondary"
              disabled={busy || dirty || !data.configured}
              onClick={() => void connectGoogleDrive('connect')}
            >
              {data.connection?.connected ? 'Byt Google Drive-konto' : 'Anslut Google Drive'}
            </button>
            {(data.connection?.connected || data.connection?.needsReconnect) && (
              <button
                className="secondary"
                disabled={busy || dirty}
                onClick={() => void connectGoogleDrive('disconnect')}
              >
                Koppla från
              </button>
            )}
            {data.connection?.webUrl && (
              <a
                className="secondary backup-open-folder"
                href={data.connection.webUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Öppna backupmappen
              </a>
            )}
          </div>
          <fieldset disabled={busy} className="backup-config-fields">
            <label className="backup-toggle">
              <input
                type="checkbox"
                checked={enabled}
                onChange={e => {
                  setEnabled(e.target.checked);
                  setDirty(true);
                }}
              />{' '}
              Automatisk säkerhetskopiering
            </label>
            <label>
              Intervall
              <select
                value={scheduleValue}
                onChange={e =>
                  update(
                    e.target.value.startsWith('interval:')
                      ? {
                          scheduleKind: 'interval',
                          intervalHours: Number(e.target.value.split(':')[1]),
                          scheduleAnchored: true,
                        }
                      : { scheduleKind: e.target.value as 'daily' | 'weekly' },
                  )
                }
              >
                {[1, 6, 12, 24].map(n => (
                  <option key={n} value={'interval:' + n}>
                    {n === 1 ? 'Varje timme' : 'Var ' + n + ':e timme'}
                  </option>
                ))}
                <option value="daily">Varje dag</option>
                <option value="weekly">Varje vecka</option>
              </select>
            </label>
            <label>
              Klockan (svensk tid)
              <input
                type="time"
                required
                value={options.sendTime}
                onChange={e => update({ sendTime: e.target.value, scheduleAnchored: true })}
              />
            </label>
            {options.scheduleKind === 'weekly' && (
              <label>
                Veckodag
                <select value={options.weekDay} onChange={e => update({ weekDay: Number(e.target.value) })}>
                  {['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'].map((d, i) => (
                    <option key={d} value={i + 1}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
          <p className="backup-small">
            Tider anges i svensk tid (Europe/Stockholm). Automatiska körningar kontrolleras var femte minut.
            {options.scheduleKind === 'interval' &&
              (options.scheduleAnchored
                ? ' Intervallet utgår från valt klockslag.'
                : ' Befintligt intervall räknas från senaste körning. Välj ett klockslag för att styra starttiden.')}
          </p>
          <h3>Vad ska kopieras?</h3>
          <div className="backup-mode-list" role="radiogroup" aria-label="Kopieringsläge">
            {(Object.entries(copyModeLabels) as [BackupOptions['copyMode'], string][]).map(([mode, label]) => (
              <label key={mode} className={options.copyMode === mode ? 'selected' : ''}>
                <input
                  type="radio"
                  name="backup-mode"
                  checked={options.copyMode === mode}
                  disabled={busy}
                  onChange={() => update({ copyMode: mode })}
                />
                {label}
              </label>
            ))}
          </div>
          {options.copyMode === 'changed' && (
            <p className="backup-small">
              Första körningen kopierar allt. Därefter kopieras ändrat innehåll. Exportinformationen hänvisar till
              tidigare kopior för oförändrade filer.
            </p>
          )}
          {options.copyMode === 'selected' && (
            <div className="backup-catalog">
              <header>
                <h3>Välj innehåll</h3>
                <button disabled={busy} onClick={() => void loadCatalog()}>
                  Uppdatera listan
                </button>
              </header>
              <label className="backup-search">
                <Search size={17} />
                <input
                  aria-label="Sök filer och mappar"
                  placeholder="Sök filer och mappar"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </label>
              {catalogError ? (
                <p role="alert">{catalogError}</p>
              ) : !catalog ? (
                <p>Läser in filer…</p>
              ) : (
                <div className="backup-tree">{tree.map(n => renderNode(n))}</div>
              )}
              {!options.selectedPaths.length && <p>Välj minst en fil eller mapp.</p>}
              {missing.length > 0 && (
                <div>
                  <p>Val som inte längre finns:</p>
                  {missing.map(p => (
                    <button
                      key={p}
                      disabled={busy}
                      onClick={() => update({ selectedPaths: options.selectedPaths.filter(v => v !== p) })}
                    >
                      Ta bort valet: {p}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <label className="backup-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={e => {
                setConfirmed(e.target.checked);
                setDirty(true);
              }}
            />{' '}
            Jag godkänner att valda bedömningar och privata uppgifter sparas i det anslutna privata Google Drive-kontot.
          </label>
          <div className="backup-actions">
            <button
              className="primary"
              disabled={busy || !dirty || (options.copyMode === 'selected' && !options.selectedPaths.length)}
              onClick={() =>
                void act('settings', {
                  enabled,
                  restrictedConfirmed: confirmed,
                  revision,
                  ...options,
                  scheduleAnchored: true,
                })
              }
            >
              Spara inställningar
            </button>
            <button
              className="secondary"
              disabled={busy || dirty || !confirmed || !data.configured || !data.connection?.connected}
              title={dirty ? 'Spara inställningarna först' : undefined}
              onClick={() => void act('run')}
            >
              <CloudUpload size={17} /> Säkerhetskopiera nu
            </button>
            <button
              className="secondary"
              disabled={busy || !data.configured || !data.connection?.connected}
              onClick={() => void act('test')}
            >
              Testa anslutning
            </button>
          </div>
          {dirty && <p className="backup-small">Spara inställningarna innan du startar en kopia.</p>}
          <p>
            Senaste slutförda kopia:{' '}
            {data.settings.last_completed_at ? panelDate(Number(data.settings.last_completed_at)) : 'Ingen ännu'}
          </p>
          <details className="backup-history">
            <summary>Visa historik</summary>
            <div className="backup-run-list">
              {data.runs.map((r: any) => (
                <article key={r.id}>
                  <strong>{panelDate(Number(r.created_at))}</strong>
                  <span>
                    {
                      (
                        {
                          preparing: 'Förbereder',
                          queued: 'I kö',
                          running: 'Export pågår',
                          completed: 'Klar',
                          failed: 'Misslyckad',
                        } as Record<string, string>
                      )[r.state]
                    }{' '}
                    · {r.done}/{r.total} exportjobb
                  </span>
                  <small>{r.folder}</small>
                  {r.error && <p>{r.error}</p>}
                  {r.state === 'failed' && (
                    <button disabled={busy} onClick={() => void act('retry', { id: r.id })}>
                      Försök igen
                    </button>
                  )}
                </article>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
