'use client';
import { activeInterval, clientActive } from './client-activity';
import { useEffect, useMemo, useState } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { months, stockholmToday } from './grundschema-types';
import { panelRequest } from './panel-types';
import { flushPlanning } from './planning-client';
import { personPeriodFor } from './planning-types';
import {
  operationalRows,
  operationalKey,
  type OperationalSource,
  type OperationalConfig,
} from './planning-operational-types';
export default function OperationalPasses({
  year: initial,
  admin,
  onClose,
}: {
  year: number;
  admin: boolean;
  onClose: () => void;
}) {
  const [year, setYear] = useState(initial),
    [data, setData] = useState<OperationalSource | null>(null),
    [editing, setEditing] = useState(false),
    [config, setConfig] = useState<OperationalConfig | null>(null),
    [night, setNight] = useState(''),
    [ruleRevision, setRuleRevision] = useState(0),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const today = stockholmToday();
  async function load() {
    await flushPlanning();
    const result = await panelRequest('/api/planning?operational=1&year=' + year);
    setData(result);
  }
  useEffect(() => {
    let live = true;
    setData(null);
    void flushPlanning()
      .then(() => panelRequest('/api/planning?operational=1&year=' + year))
      .then(v => {
        if (live) setData(v);
      })
      .catch(e => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [year]);
  useEffect(() => {
    let live = true;
    const refresh = () => {
      if (!clientActive()) return;
      return panelRequest('/api/planning?operational=1&year=' + year)
        .then(v => {
          if (live) setData(v);
        })
        .catch(e => {
          if (live) setError(e.message);
        });
    };
    const timer = activeInterval(refresh, 30000);
    window.addEventListener('tc-refresh', refresh);
    return () => {
      live = false;
      timer();
      window.removeEventListener('tc-refresh', refresh);
    };
  }, [year]);
  const [correction, setCorrection] = useState<{
    columnId: string;
    name: string;
    month: string;
    count: string;
    calculated: number;
    revision: number;
  } | null>(null);
  const rows = useMemo(() => (data ? operationalRows(data, year, today) : []), [data, year, today]);
  const tours = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    if (!data) return map;
    for (const p of data.periods)
      for (const t of p.config.tours) {
        const k = operationalKey(t.id ? '@tour-id:' + t.id : t.code, p);
        map.set(k, { name: t.code, color: t.color });
      }
    for (const c of data.cells.filter(c => c.field === 'tour' && c.value)) {
      const col = data.columns.find(v => v.id === c.columnId);
      if (!col) continue;
      const key = operationalKey(c.value, personPeriodFor(data.periods, col, c.day, data.memberships));
      if (!map.has(key)) map.set(key, { name: c.value, color: '' });
    }
    for (const k of data.operational.config?.tourKeys || [])
      if (!map.has(k)) map.set(k, { name: k.startsWith('text:') ? k.slice(5) : 'Tidigare tur: ' + k, color: '' });
    return map;
  }, [data]);
  function edit() {
    setRuleRevision(data?.operational.revision || 0);
    setConfig(data?.operational.config || { tourKeys: [], nightPolicy: 'dates' });
    setNight(data?.operational.config?.nightPolicy || '');
    setEditing(true);
  }
  return (
    <div className="modalback">
      <section className="modal operational-modal" role="dialog" aria-modal="true" aria-label="Operativa pass">
        <header>
          <h2>Operativa pass</h2>
          <button aria-label="Stäng operativa pass" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="operational-tools">
          <div>
            <button
              aria-label="Föregående år"
              disabled={year <= 2020 || busy || editing || !!correction}
              onClick={() => setYear(year - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <strong>{year}</strong>
            <button
              aria-label="Nästa år"
              disabled={year >= 2099 || busy || editing || !!correction}
              onClick={() => setYear(year + 1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          {admin && (
            <button onClick={edit} disabled={!data || busy || editing || !!correction}>
              Turer som räknas
            </button>
          )}
        </div>
        {error && (
          <p className="formerror" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          <p>Läser in…</p>
        ) : editing && config ? (
          <form
            className="operational-rules"
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              setError('');
              try {
                await panelRequest('/api/planning', 'POST', {
                  action: 'operational-settings',
                  config: { ...config, nightPolicy: night },
                  revision: ruleRevision,
                });
                await load();
                setEditing(false);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <h3>Turer som räknas</h3>
            <div className="operational-tour-list">
              {[...tours].map(([key, t]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={config.tourKeys.includes(key)}
                    onChange={e =>
                      setConfig({
                        ...config,
                        tourKeys: e.target.checked ? [...config.tourKeys, key] : config.tourKeys.filter(k => k !== key),
                      })
                    }
                  />
                  {t.color && <i style={{ background: t.color }} />}
                  {t.name}
                </label>
              ))}
            </div>
            <label>
              Nattpass
              <select required value={night} onChange={e => setNight(e.target.value)}>
                <option value="">Välj hur nattpass ska räknas</option>
                <option value="dates">En gång per vald datumsruta</option>
                <option value="continuous">En gång per sammanhängande nattperiod</option>
              </select>
            </label>
            <p>
              Varje vald tur räknas som ett pass. Välj även blandade turer uttryckligen om de ska räknas. Ej valda turer
              räknas inte.
            </p>
            <div className="modalactions">
              <button className="cancel-button" type="button" disabled={busy} onClick={() => setEditing(false)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy}>
                Spara
              </button>
            </div>
          </form>
        ) : !data.operational.config ? (
          <p>Vilka turer som räknas är ännu inte inställt.{admin && <button onClick={edit}>Välj turer</button>}</p>
        ) : (
          <div className="operational-scroll">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  {months.map((m, i) => (
                    <th key={m}>
                      {m}
                      {year + '-' + String(i + 1).padStart(2, '0') === today.slice(0, 7) && <small>Aktuell</small>}
                    </th>
                  ))}
                  <th>6 mån</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.column.id}>
                    <th>{r.column.title}</th>
                    {r.months.map(m => (
                      <td key={m.key} title={m.key + ' · 6 mån: ' + m.total + ' · Månadens behov: ' + m.needed}>
                        {admin ? (
                          <button
                            type="button"
                            className="operational-edit-count"
                            disabled={busy}
                            aria-label={'Ändra antal för ' + r.column.title + ' ' + m.key}
                            onClick={() =>
                              setCorrection({
                                columnId: r.column.id,
                                name: r.column.title,
                                month: m.key,
                                count: String(m.count),
                                calculated: m.calculated,
                                revision: m.override?.revision || 0,
                              })
                            }
                          >
                            <span
                              className={m.missed ? 'operational-badge missed' : m.risk ? 'operational-badge risk' : ''}
                            >
                              {m.count}
                            </span>
                            {m.override?.count != null && <sup title="Manuellt justerat">*</sup>}
                          </button>
                        ) : (
                          <span
                            className={m.missed ? 'operational-badge missed' : m.risk ? 'operational-badge risk' : ''}
                          >
                            {m.count}
                            {m.override?.count != null && <sup>*</sup>}
                          </span>
                        )}
                        {m.missing > 0 ? (
                          <small className={m.past ? 'missed-text' : 'risk-text'}>{m.missing} saknas</small>
                        ) : (
                          m.key === today.slice(0, 7) && <small>Minst {m.needed}</small>
                        )}
                      </td>
                    ))}
                    <td>{r.total ?? '–'}</td>
                    <td>
                      <span className={'operational-badge ' + (r.missing ? 'missed' : r.risk ? 'risk' : 'ok')}>
                        {r.missing
                          ? r.missing + ' saknas'
                          : r.risk
                            ? 'Risk'
                            : r.total === null
                              ? 'Planerat'
                              : 'Uppfyllt'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {correction && (
          <div className="operational-correction-back">
            <form
              className="modal operational-correction"
              role="dialog"
              aria-modal="true"
              aria-label="Ändra antal operativa turer"
              onSubmit={async e => {
                e.preventDefault();
                setBusy(true);
                setError('');
                try {
                  await panelRequest('/api/planning', 'POST', {
                    action: 'operational-count',
                    columnId: correction.columnId,
                    month: correction.month,
                    count: Number(correction.count),
                    revision: correction.revision,
                  });
                  await load();
                  setCorrection(null);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <h3>Ändra antal operativa turer</h3>
              <p>
                {correction.name} · {correction.month}
              </p>
              <label>
                Antal operativa turer
                <input
                  autoFocus
                  required
                  type="number"
                  min="0"
                  max="999"
                  step="1"
                  value={correction.count}
                  onChange={e => setCorrection({ ...correction, count: e.target.value })}
                />
              </label>
              <small>Beräknat från planeringen: {correction.calculated}</small>
              <div className="modalactions">
                <button className="cancel-button" type="button" disabled={busy} onClick={() => setCorrection(null)}>
                  Avbryt
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await panelRequest('/api/planning', 'POST', {
                        action: 'operational-count',
                        columnId: correction.columnId,
                        month: correction.month,
                        count: null,
                        revision: correction.revision,
                      });
                      await load();
                      setCorrection(null);
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Använd beräknat
                </button>
                <button className="primary" disabled={busy}>
                  Spara
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
            </form>
          </div>
        )}
        <div className="modalactions">
          <button disabled={busy} onClick={onClose}>
            Stäng
          </button>
        </div>
      </section>
    </div>
  );
}
