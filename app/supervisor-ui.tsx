'use client';
import { fetchJson } from './request-json';
import { useRefreshCurrent } from './refresh-current';
import { useCallback, useEffect, useState } from 'react';
import { stockholmToday } from './grundschema-types';
import { supervisorAt, supervisorPeriods, type SupervisorData } from './supervisor-types';
import Modal from './ui-modal';
export function useSupervisors(identity: string) {
  const [data, setData] = useState<SupervisorData>({ events: [], revisions: {}, supervisors: [] }),
    [error, setError] = useState(''),
    [today, setToday] = useState(stockholmToday);
  const reload = useCallback(async () => {
    const value = await fetchJson('/api/student-supervisors');
    setData(value);
    setError('');
    setToday(stockholmToday());
    return value as SupervisorData;
  }, [identity]);
  useEffect(() => {
    setData({ events: [], revisions: {}, supervisors: [] });
    if (!identity) return;
    let live = true;
    const load = async () => {
      try {
        const v = await fetchJson('/api/student-supervisors');
        if (live) {
          setData(v);
          setError('');
          setToday(stockholmToday());
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [identity]);
  useRefreshCurrent(async () => {
    if (identity) {
      await reload();
      setToday(stockholmToday());
    }
  });
  return { data, error, reload, today };
}
export function SupervisorLabels({
  studentId,
  data,
  today,
}: {
  studentId: string;
  data: SupervisorData;
  today: string;
}) {
  const { current, next } = supervisorAt(data.events, studentId, today);
  return (
    <span className="student-supervisors">
      <span>
        <small>Handledare</small>
        <span>{current?.supervisorName || 'Ingen handledare'}</span>
        <small>{current ? 'Från ' + current.from : '–'}</small>
      </span>
      <span>
        <small>Kommande</small>
        <span>{next ? next.supervisorName || 'Ingen handledare' : '–'}</span>
        <small>{next ? 'Från ' + next.from : '–'}</small>
      </span>
    </span>
  );
}
export function SupervisorPrint({
  studentId,
  data,
  today,
}: {
  studentId: string;
  data: SupervisorData;
  today: string;
}) {
  const periods = supervisorPeriods(data.events, studentId);
  if (!periods.length) return null;
  return (
    <div className="supervisor-print">
      <strong>Handledare</strong>
      {periods.map(p => (
        <div key={p.id}>
          {p.from > today ? 'Kommande: ' : ''}
          {p.supervisorName} · {p.from}
          {p.from > today ? '' : ' – ' + (!p.to || p.to >= today ? 'pågående' : p.to)}
        </div>
      ))}
    </div>
  );
}
export function SupervisorDialog({
  student,
  data,
  remove,
  onClose,
  onSaved,
}: {
  student: { id: string; name: string };
  data: SupervisorData;
  remove: boolean;
  onClose: () => void;
  onSaved: (data: SupervisorData) => void;
}) {
  const initial = supervisorAt(data.events, student.id),
    [email, setEmail] = useState(initial.next?.supervisorEmail || initial.current?.supervisorEmail || ''),
    [from, setFrom] = useState(initial.next?.from || stockholmToday()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const title = remove ? 'Ta bort handledare' : initial.current ? 'Byt handledare' : 'Tilldela handledare';
  return (
    <Modal
      title={title}
      className="supervisor-dialog"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError('');
          try {
            const r = await fetch('/api/student-supervisors', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                studentId: student.id,
                supervisorEmail: remove ? null : email,
                from,
                revision: data.revisions[student.id] || 0,
              }),
            });
            const v = await r.json();
            if (!r.ok) throw Error(v.error);
            onSaved(v);
            onClose();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>{student.name}</p>
        {!remove && (
          <label>
            Handledare
            <select autoFocus required value={email} onChange={e => setEmail(e.target.value)}>
              <option value="">Välj handledare…</option>
              {data.supervisors.map(s => (
                <option key={s.email} value={s.email}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Gäller från
          <input
            autoFocus={remove}
            type="date"
            min="2000-01-01"
            max="2099-12-31"
            required
            value={from}
            onChange={e => setFrom(e.target.value)}
          />
        </label>
        {error && (
          <p className="formerror" role="alert">
            {error}
          </p>
        )}
        <div className="modalactions">
          <button type="button" className="secondary cancel-button" disabled={busy} onClick={onClose}>
            Avbryt
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Sparar…' : remove ? 'Ta bort handledare' : 'Spara tilldelning'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
