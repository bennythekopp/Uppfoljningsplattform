'use client';
import { useRefreshCurrent } from './refresh-current';
import SmoothDisclosure from './smooth-disclosure';
import { useSmoothView } from './use-smooth-view';
import SaveStatus from './save-status';
import ConfirmRemoval from './confirm-removal';
import { pdfFileName, outputReport } from './pdf-print';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Save, Check, X } from 'lucide-react';
import {
  kpLevels,
  kpOutcomeLabel,
  kpOutcomeClass,
  type KPKind,
  type KPData,
  type KPAnswer,
  type KPStatusRow,
} from './kp-types';
import { kpKey, kpRequest, kpBody, queueKP, flushKP, type KPStore, type KPEntry } from './kp-client';
const emptyAnswer = (): KPAnswer => ({ level: '', comment: '', checked: [] });
export default function KPAssessment({
  student,
  kind,
  user,
  store,
  onStatus,
  onPrintReady,
}: {
  student: { id: string; name: string };
  kind: KPKind;
  user: { name: string; role: string };
  store: KPStore;
  onStatus: (row: KPStatusRow) => void;
  onPrintReady: (ready: boolean) => void;
}) {
  const key = kpKey(student.id, kind),
    readOnly = user.role === 'Chef';
  const [entry, setEntry] = useState<KPEntry | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [expanded, setExpanded] = useState<string | null>(null),
    [printing, setPrinting] = useState<false | 'print' | 'pdf'>(false),
    [removing, setRemoving] = useState(false);
  useRefreshCurrent(async () => {
    await flushKP(store);
    const loaded = await kpRequest('/api/kp/assessments?studentId=' + encodeURIComponent(student.id) + '&kind=' + kind);
    if (loaded.record) {
      store.entries[key] = loaded;
      setEntry(loaded);
    }
  });
  const viewRef = useSmoothView(key, { ready: !loading });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setEntry(null);
    setExpanded(null);
    setMessage('');
    onPrintReady(false);
    flushKP(store)
      .then(() => kpRequest('/api/kp/assessments?studentId=' + encodeURIComponent(student.id) + '&kind=' + kind))
      .then(value => {
        if (!active) return;
        const loaded: KPEntry = {
          ...value,
          record: value.record || {
            data: {
              outcome: '',
              date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }),
              assessor: user.name,
              examPercent: null,
              answers: {},
            },
            savedData: null,
            isDraft: false,
            revision: 0,
          },
        };
        store.entries[key] = loaded;
        setEntry(loaded);
      })
      .catch(e => {
        if (active) {
          setEntry(store.entries[key] || null);
          setMessage(e.message);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      onPrintReady(false);
    };
  }, [student.id, kind]);
  useEffect(() => {
    onPrintReady(!!entry?.record.savedData && !entry.record.isDraft && !loading && !busy);
  }, [entry, loading, busy]);
  useEffect(() => {
    const print = (event: Event) => {
      if (entry?.record.savedData && !entry.record.isDraft && !loading && !busy) {
        setPrinting((event as CustomEvent<{ pdf?: boolean }>).detail?.pdf ? 'pdf' : 'print');
      }
    };
    window.addEventListener('print-kp', print);
    return () => window.removeEventListener('print-kp', print);
  }, [entry, loading, busy]);
  useEffect(() => {
    if (!printing) return;
    const clear = () => setPrinting(false);
    window.addEventListener('afterprint', clear);
    const frame = requestAnimationFrame(() =>
      outputReport(
        printing === 'pdf' ? pdfFileName(student.name, kind, entry?.record.savedData?.date) : null,
        clear,
        setMessage,
      ),
    );
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', clear);
    };
  }, [printing]);
  useEffect(() => {
    const open = () => {
      if (entry && !readOnly && !loading && !busy) setRemoving(true);
    };
    window.addEventListener('delete-kp', open);
    return () => window.removeEventListener('delete-kp', open);
  }, [entry, loading, busy, readOnly]);
  async function remove() {
    if (!entry || readOnly) return;
    setBusy(true);
    try {
      await flushKP(store);
      const result = await kpRequest(
        '/api/kp/assessments',
        kpBody('DELETE', { studentId: student.id, kind, revision: store.entries[key].record.revision }),
      );
      const next = { ...entry, record: result };
      store.entries[key] = next;
      setEntry(next);
      setRemoving(false);
      setPrinting(false);
      onPrintReady(false);
      onStatus({ studentId: student.id, kind, status: 'none' });
      setMessage('Bedömningen är borttagen.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function edit(data: KPData) {
    if (!entry || readOnly || busy) return;
    const next = { ...entry, record: { ...entry.record, data, isDraft: true } };
    store.entries[key] = next;
    setEntry(next);
    onStatus({ studentId: student.id, kind, status: 'started' });
    queueKP(store, { studentId: student.id, kind, data }, onStatus, setMessage);
  }
  function answer(id: string, fields: Partial<KPAnswer>) {
    if (entry)
      edit({
        ...entry.record.data,
        answers: {
          ...entry.record.data.answers,
          [id]: { ...(entry.record.data.answers[id] || emptyAnswer()), ...fields },
        },
      });
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!entry || readOnly) return;
    setBusy(true);
    try {
      await flushKP(store);
      const result = await kpRequest(
        '/api/kp/assessments',
        kpBody('POST', {
          studentId: student.id,
          kind,
          revision: store.entries[key].record.revision,
          data: entry.record.data,
        }),
      );
      const next = { ...entry, record: result };
      store.entries[key] = next;
      setEntry(next);
      onStatus({ studentId: student.id, kind, status: result.status });
      setMessage('Bedömningen är sparad.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function retry() {
    store.error = undefined;
    const job = Object.values(store.jobs)[0];
    if (job) queueKP(store, job, onStatus, setMessage);
    void flushKP(store)
      .then(() => setMessage('Pågående arbete är sparat automatiskt.'))
      .catch(e => setMessage(e.message));
  }
  if (loading) return <p>Läser in {kind}…</p>;
  const saved = entry?.record.savedData,
    data = entry?.record.data;
  return (
    <div className="personnel kpassessment" ref={viewRef}>
      {!readOnly && <SaveStatus store={store} busy={busy} ready={!!entry && !loading} />}
      <ConfirmRemoval
        open={removing}
        busy={busy}
        onCancel={() => setRemoving(false)}
        onConfirm={() => void remove()}
        message={'Bedömningen för ' + student.name + ' · ' + kind + ' med kommentarer och avprickningar tas bort.'}
      />
      {message && (
        <div className="personnelnotice" role="status">
          {message}
          {store.error && !store.conflict && !readOnly && (
            <button type="button" onClick={retry}>
              Försök igen
            </button>
          )}
        </div>
      )}
      {entry && data && (
        <form onSubmit={save}>
          <fieldset disabled={busy} className="followupformfields">
            <div className="personnelcard">
              <h2>{kind}</h2>
              <div className="personnelfields">
                {readOnly ? (
                  <>
                    <div>
                      <strong>Datum</strong>
                      <p>{data.date || 'Ej angivet'}</p>
                    </div>
                    <div>
                      <strong>Bedömare</strong>
                      <p>{data.assessor || 'Ej angiven'}</p>
                    </div>
                    <div>
                      <strong>Provresultat</strong>
                      <p>{data.examPercent === null ? 'Ej angivet' : data.examPercent + ' %'}</p>
                    </div>
                  </>
                ) : (
                  <>
                    <label>
                      Datum
                      <input
                        type="date"
                        required
                        value={data.date}
                        onChange={e => edit({ ...data, date: e.target.value })}
                      />
                    </label>
                    <label>
                      Bedömare
                      <select
                        required
                        value={data.assessor}
                        onChange={e => edit({ ...data, assessor: e.target.value })}
                      >
                        <option value="">Välj bedömare</option>
                        {data.assessor && !entry.assessors.some(a => a.name === data.assessor) && (
                          <option>{data.assessor}</option>
                        )}
                        {entry.assessors.map((a, i) => (
                          <option key={i}>{a.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Provresultat (%)
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        placeholder="0–100"
                        value={data.examPercent ?? ''}
                        onChange={e => {
                          const number = e.target.value === '' ? null : Number(e.target.value);
                          if (number !== null && (!Number.isFinite(number) || number < 0 || number > 100)) {
                            setMessage('Provresultatet ska vara mellan 0 och 100 procent.');
                            return;
                          }
                          edit({ ...data, examPercent: number });
                        }}
                      />
                    </label>
                  </>
                )}
              </div>
            </div>
            <div className="personnelcard">
              <h2>Moment och delmoment</h2>
              {entry.template.map(moment => {
                const a = data.answers[moment.id] || emptyAnswer(),
                  level = kpLevels.find(l => l.value === a.level),
                  color = { green: 'grön', yellow: 'gul', red: 'röd', '': '' }[a.level];
                return (
                  <section className={'personnelmoment ' + color} key={moment.id}>
                    <button
                      type="button"
                      className="personnelmomenthead"
                      aria-expanded={expanded === moment.id}
                      onClick={() => setExpanded(expanded === moment.id ? null : moment.id)}
                    >
                      <strong>{moment.title}</strong>
                      <span>{level?.label || 'Ej bedömd'}</span>
                      <ChevronDown size={17} />
                    </button>
                    <SmoothDisclosure open={expanded === moment.id}>
                      <div className="personnelmomentbody">
                        {moment.description && <p className="personneldescription">{moment.description}</p>}
                        <div className="kpchecklist" aria-label={'Delmoment för ' + moment.title}>
                          {moment.children.map(child => (
                            <label key={child.id}>
                              <input
                                type="checkbox"
                                disabled={readOnly}
                                checked={a.checked.includes(child.id)}
                                onChange={e =>
                                  answer(moment.id, {
                                    checked: e.target.checked
                                      ? [...a.checked, child.id]
                                      : a.checked.filter(id => id !== child.id),
                                  })
                                }
                              />
                              <span>{child.title}</span>
                            </label>
                          ))}
                        </div>
                        <h3 className="kpgradeheading">Bedömning av hela momentet</h3>
                        <div className="personnellevels">
                          {kpLevels.map(l =>
                            readOnly ? (
                              <span
                                key={l.value}
                                className={
                                  'personnellevel ' +
                                  { green: 'grön', yellow: 'gul', red: 'röd' }[l.value] +
                                  (a.level === l.value ? ' selected' : '')
                                }
                              >
                                {l.label}
                              </span>
                            ) : (
                              <button
                                type="button"
                                key={l.value}
                                className={
                                  'personnellevel ' +
                                  { green: 'grön', yellow: 'gul', red: 'röd' }[l.value] +
                                  (a.level === l.value ? ' selected' : '')
                                }
                                aria-pressed={a.level === l.value}
                                onClick={() => answer(moment.id, { level: a.level === l.value ? '' : l.value })}
                              >
                                {l.label}
                              </button>
                            ),
                          )}
                        </div>
                        <label>
                          Kommentar till momentet
                          {readOnly ? (
                            <p className="kpreadcomment">{a.comment || 'Ingen kommentar.'}</p>
                          ) : (
                            <textarea
                              rows={3}
                              maxLength={3000}
                              value={a.comment}
                              onChange={e => answer(moment.id, { comment: e.target.value })}
                            />
                          )}
                        </label>
                      </div>
                    </SmoothDisclosure>
                  </section>
                );
              })}
              {!entry.template.length && <p>Inga moment finns i underlaget ännu.</p>}
            </div>
            {entry.record.updatedByName && (
              <p className="personnelannual">
                Senast ändrad av {entry.record.updatedByName}
                {entry.record.updatedAt
                  ? ' · ' + new Date(entry.record.updatedAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })
                  : ''}
                {entry.record.isDraft ? ' · Pågående bedömning' : ''}
              </p>
            )}
            {readOnly ? (
              <p>
                <strong>Bedömning av {kind}:</strong>{' '}
                <span className={'followupoutcome ' + (data.outcome || '')}>
                  {data.outcome === undefined
                    ? kpOutcomeLabel(entry.record.savedData || undefined)
                    : data.outcome === 'approved'
                      ? 'Godkänd'
                      : data.outcome === 'requires_completion'
                        ? 'Komplettering krävs'
                        : 'Ej beslutad'}
                </span>
              </p>
            ) : (
              <fieldset className="followupdecision">
                <legend>Bedömning av {kind}</legend>
                <div>
                  <button
                    type="button"
                    className="decisionapproved"
                    aria-pressed={data.outcome === 'approved'}
                    onClick={() => edit({ ...data, outcome: data.outcome === 'approved' ? '' : 'approved' })}
                  >
                    <Check size={18} /> Godkänd
                  </button>
                  <button
                    type="button"
                    className="decisioncompletion"
                    aria-pressed={data.outcome === 'requires_completion'}
                    onClick={() =>
                      edit({ ...data, outcome: data.outcome === 'requires_completion' ? '' : 'requires_completion' })
                    }
                  >
                    <X size={18} /> Komplettering krävs
                  </button>
                </div>
              </fieldset>
            )}
            {!readOnly && (
              <div className="personnelsave">
                <small>Pågående arbete sparas automatiskt även när du byter sida eller loggar ut.</small>
                <button className="primary" disabled={busy}>
                  <Save size={17} /> Spara bedömning
                </button>
              </div>
            )}
          </fieldset>
        </form>
      )}
      {printing &&
        saved &&
        typeof document !== 'undefined' &&
        createPortal(
          <article className="printreport kpprint">
            <header className="printhead">
              <div>
                <small>TC BODEN · ELEVENS BEDÖMNING</small>
                <h1>{student.name}</h1>
                <p>
                  {kind} · {saved.date}
                </p>
              </div>
              <div className="printsummary">
                <span>Bedömare: {saved.assessor}</span>
                <span className={'followupoutcome ' + kpOutcomeClass(saved)}>{kpOutcomeLabel(saved)}</span>
                <span>Provresultat: {saved.examPercent === null ? 'Ej angivet' : saved.examPercent + ' %'}</span>
              </div>
            </header>
            {saved.template.map(m => {
              const a = saved.answers[m.id] || emptyAnswer();
              return (
                <section className="printmoment" key={m.id}>
                  <div className="printmomenthead">
                    <h3>{m.title}</h3>
                    <strong className={'printlevel ' + { green: 'grön', yellow: 'gul', red: 'röd', '': '' }[a.level]}>
                      {kpLevels.find(l => l.value === a.level)?.label || 'Ej bedömd'}
                    </strong>
                  </div>
                  <ul className="kpprintchecklist">
                    {m.children.map(c => (
                      <li key={c.id}>
                        {a.checked.includes(c.id) ? '☑' : '☐'} {c.title}
                      </li>
                    ))}
                  </ul>
                  {a.comment && (
                    <p className="personnelprintcomment">
                      <strong>Kommentar:</strong> {a.comment}
                    </p>
                  )}
                </section>
              );
            })}
            <footer className="personnelprintfooter">TC Boden · {kind}</footer>
          </article>,
          document.body,
        )}
    </div>
  );
}
