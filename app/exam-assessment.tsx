'use client';
import { useRefreshCurrent } from './refresh-current';
import SmoothDisclosure from './smooth-disclosure';
import { useSmoothView } from './use-smooth-view';
import SaveStatus from './save-status';
import ConfirmRemoval from './confirm-removal';
import { pdfFileName, outputReport } from './pdf-print';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Save, Check, X, Plus, Trash2 } from 'lucide-react';
import { kpLevels, type KPAnswer } from './kp-types';
import { kpRequest, kpBody } from './kp-client';
import { flushExam, queueExam, type ExamStore, type ExamEntry } from './exam-client';
import { examMomentGroups, examOutcomeLabel, type ExamData, type ExamDraftSession } from './exam-types';
import ExamPrint from './exam-print';
import ExamResultsCard from './exam-results';
const emptyAnswer = (): KPAnswer => ({ level: '', comment: '', checked: [] });
export default function ExamAssessment({
  student,
  user,
  store,
  onPrintReady,
}: {
  student: { id: string; name: string };
  user: { name: string; role: string };
  store: ExamStore;
  onPrintReady: (ready: boolean) => void;
}) {
  const readOnly = user.role === 'Chef';
  const [entry, setEntry] = useState<ExamEntry | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [expanded, setExpanded] = useState<string | null>(null),
    [printing, setPrinting] = useState<false | 'print' | 'pdf'>(false),
    [removing, setRemoving] = useState(false),
    [removingLog, setRemovingLog] = useState<string | null>(null),
    [part, setPart] = useState<'op' | 'simulator'>('op'),
    [viewScenario, setViewScenario] = useState<string | null>(null);
  useRefreshCurrent(async () => {
    await flushExam(store);
    const loaded = await kpRequest('/api/exam/assessments?studentId=' + encodeURIComponent(student.id));
    if (loaded.record) {
      store.entries[student.id] = loaded;
      setEntry(loaded);
    }
  });
  const viewRef = useSmoothView(JSON.stringify([student.id, part, viewScenario]), { ready: !loading });
  useEffect(() => {
    let active = true;
    onPrintReady(false);
    flushExam(store)
      .then(() => kpRequest('/api/exam/assessments?studentId=' + encodeURIComponent(student.id)))
      .then(value => {
        if (!active) return;
        const loaded: ExamEntry = {
          ...value,
          record: value.record || {
            data: {
              outcome: '',
              comment: '',
              answers: {},
              logs: [],
              session: {
                date: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }),
                route: '',
                scenarioId: value.template.find((g: { part: string }) => g.part === 'simulator')?.id || '',
                assessor: readOnly ? '' : user.name,
                coAssessor: '',
              },
            },
            savedData: null,
            isDraft: false,
            revision: 0,
          },
        };
        store.entries[student.id] = loaded;
        setEntry(loaded);
      })
      .catch(e => {
        if (active) {
          setEntry(store.entries[student.id] || null);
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
  }, [student.id]);
  useEffect(() => {
    onPrintReady(!!entry?.record.savedData && !entry.record.isDraft && !loading && !busy);
  }, [entry, loading, busy]);
  useEffect(() => {
    const print = (event: Event) => {
      if (entry?.record.savedData && !entry.record.isDraft && !loading && !busy) {
        setPrinting((event as CustomEvent<{ pdf?: boolean }>).detail?.pdf ? 'pdf' : 'print');
      }
    };
    window.addEventListener('print-exam', print);
    return () => window.removeEventListener('print-exam', print);
  }, [entry, loading, busy]);
  useEffect(() => {
    if (!printing) return;
    const clear = () => setPrinting(false);
    window.addEventListener('afterprint', clear);
    const frame = requestAnimationFrame(() =>
      outputReport(
        printing === 'pdf'
          ? pdfFileName(
              student.name,
              'Examen',
              entry?.record.savedData?.logs
                .map(log => log.date)
                .sort()
                .at(-1) || entry?.record.savedData?.session.date,
            )
          : null,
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
    window.addEventListener('delete-exam', open);
    return () => window.removeEventListener('delete-exam', open);
  }, [entry, loading, busy, readOnly]);
  async function remove() {
    if (!entry || readOnly) return;
    setBusy(true);
    try {
      await flushExam(store);
      const result = await kpRequest(
        '/api/exam/assessments',
        kpBody('DELETE', { studentId: student.id, revision: store.entries[student.id].record.revision }),
      );
      const next = { ...entry, record: result };
      store.entries[student.id] = next;
      setEntry(next);
      setRemoving(false);
      setPrinting(false);
      onPrintReady(false);
      setMessage('Bedömningen är borttagen.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeLog() {
    if (!entry || readOnly || !removingLog) return;
    setBusy(true);
    try {
      await flushExam(store);
      const result = await kpRequest(
        '/api/exam/assessments',
        kpBody('PATCH', {
          studentId: student.id,
          revision: store.entries[student.id].record.revision,
          logId: removingLog,
        }),
      );
      const next = { ...store.entries[student.id], record: result };
      store.entries[student.id] = next;
      setEntry(next);
      setRemovingLog(null);
      setMessage('Genomförandeloggen är borttagen.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function edit(data: ExamData) {
    if (!entry || readOnly || busy) return;
    const next = { ...entry, record: { ...entry.record, data, isDraft: true } };
    store.entries[student.id] = next;
    setEntry(next);
    queueExam(store, { studentId: student.id, data }, setMessage);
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
  function session(fields: Partial<ExamDraftSession>) {
    if (entry) edit({ ...entry.record.data, session: { ...entry.record.data.session, ...fields } });
  }
  function addLog() {
    if (!entry) return;
    const d = entry.record.data,
      s = d.session,
      g = entry.template.find(g => g.id === s.scenarioId && g.part === 'simulator');
    if (!s.date || !s.assessor || (part === 'op' && !s.route.trim()) || (part === 'simulator' && !g)) {
      setMessage('Ange datum, ansvarig och sträcka eller scenario.');
      return;
    }
    edit({
      ...d,
      logs: [
        ...d.logs,
        {
          id: crypto.randomUUID(),
          date: s.date,
          part,
          route: part === 'op' ? s.route : '',
          scenarioId: part === 'simulator' ? g!.id : '',
          scenarioTitle: part === 'simulator' ? g!.title : '',
          assessor: s.assessor,
          coAssessor: s.coAssessor,
        },
      ],
    });
    setMessage('Genomförandet har lagts till i loggen.');
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!entry || readOnly) return;
    setBusy(true);
    try {
      await flushExam(store);
      const result = await kpRequest(
        '/api/exam/assessments',
        kpBody('POST', {
          studentId: student.id,
          revision: store.entries[student.id].record.revision,
          data: entry.record.data,
        }),
      );
      const next = { ...entry, record: result };
      store.entries[student.id] = next;
      setEntry(next);
      setMessage('Examen är sparad.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function retry() {
    store.error = undefined;
    const job = Object.values(store.jobs)[0];
    if (job) queueExam(store, job, setMessage);
    void flushExam(store)
      .then(() => setMessage('Pågående arbete är sparat automatiskt.'))
      .catch(e => setMessage(e.message));
  }
  if (loading) return <p>Läser in Examen…</p>;
  const data = entry?.record.data,
    s = data?.session,
    saved = entry?.record.savedData,
    group = entry?.template.find(g =>
      part === 'op' ? g.part === 'op' : g.id === (viewScenario ?? s?.scenarioId) && g.part === 'simulator',
    );
  return (
    <div className="personnel kpassessment" ref={viewRef}>
      {!readOnly && <SaveStatus store={store} busy={busy} ready={!!entry && !loading} />}
      <ConfirmRemoval
        open={removing}
        busy={busy}
        onCancel={() => setRemoving(false)}
        onConfirm={() => void remove()}
        message={
          'Hela examensbedömningen för ' +
          student.name +
          ' tas bort, inklusive Operativ, Simulator, kommentarer och genomförandeloggar.'
        }
      />
      <ConfirmRemoval
        open={!!removingLog}
        busy={busy}
        onCancel={() => setRemovingLog(null)}
        onConfirm={() => void removeLog()}
        message={
          'Genomförandet ' +
          (data?.logs.find(log => log.id === removingLog)?.date || '') +
          ' tas bort från Examen och det sparade protokollet.'
        }
      />
      <ExamResultsCard
        results={data?.examResults}
        readOnly={readOnly}
        disabled={busy || !data}
        onChange={examResults => {
          if (data) edit({ ...data, examResults });
        }}
      />
      <nav className="categorytabs examgroupnav" role="tablist" aria-label="Examensdel">
        {(['op', 'simulator'] as const).map(value => (
          <button
            type="button"
            role="tab"
            key={value}
            aria-selected={part === value}
            className={part === value ? 'active' : ''}
            onClick={() => {
              setPart(value);
              setExpanded(null);
            }}
          >
            {value === 'op' ? 'Operativ' : 'Simulator'}
          </button>
        ))}
      </nav>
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
      {entry && data && s && (
        <form onSubmit={save}>
          <fieldset disabled={busy} className="followupformfields">
            <div className="personnelcard">
              <h2>{part === 'op' ? 'Operativ' : 'Simulator'}</h2>
              <div className="personnelfields">
                <label>
                  Datum
                  <input
                    type="date"
                    disabled={readOnly}
                    value={s.date}
                    onChange={e => session({ date: e.target.value })}
                  />
                </label>
                <label>
                  Ansvarig instruktör
                  <select disabled={readOnly} value={s.assessor} onChange={e => session({ assessor: e.target.value })}>
                    <option value="">Välj ansvarig</option>
                    {s.assessor && !entry.assessors.some(a => a.name === s.assessor) && <option>{s.assessor}</option>}
                    {entry.assessors.map((a, i) => (
                      <option key={i}>{a.name}</option>
                    ))}
                  </select>
                </label>
                {part === 'op' ? (
                  <label>
                    Sträcka
                    <input
                      maxLength={300}
                      disabled={readOnly}
                      value={s.route}
                      onChange={e => session({ route: e.target.value })}
                    />
                  </label>
                ) : (
                  <label>
                    Scenario
                    <select
                      aria-label="Scenario"
                      value={viewScenario ?? s.scenarioId}
                      onChange={e => {
                        if (readOnly) setViewScenario(e.target.value);
                        else session({ scenarioId: e.target.value });
                        setExpanded(null);
                      }}
                    >
                      <option value="">Välj scenario</option>
                      {entry.template
                        .filter(g => g.part === 'simulator')
                        .map(g => (
                          <option value={g.id} key={g.id}>
                            {g.title}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  Ytterligare ansvarig (valfritt)
                  <select
                    disabled={readOnly}
                    value={s.coAssessor}
                    onChange={e => session({ coAssessor: e.target.value })}
                  >
                    <option value="">Ingen ytterligare ansvarig</option>
                    {s.coAssessor && !entry.assessors.some(a => a.name === s.coAssessor) && (
                      <option>{s.coAssessor}</option>
                    )}
                    {entry.assessors.map((a, i) => (
                      <option key={i}>{a.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              {!readOnly && (
                <button type="button" className="secondary examsessionadd" onClick={addLog}>
                  <Plus size={17} /> Lägg till genomförande
                </button>
              )}
            </div>
            <div className="personnelcard">
              <h2 id="exam-comment-heading">Kommentar</h2>
              {readOnly ? (
                <p className="kpreadcomment" style={{ whiteSpace: 'pre-wrap' }}>
                  {data.comment || 'Ingen kommentar.'}
                </p>
              ) : (
                <textarea
                  aria-labelledby="exam-comment-heading"
                  rows={4}
                  maxLength={5000}
                  value={data.comment || ''}
                  onChange={e => edit({ ...data, comment: e.target.value })}
                />
              )}
            </div>
            <div className="personnelcard">
              <h2>Genomförandeloggar</h2>
              {data.logs.length ? (
                <div className="examtablewrap">
                  <table className="examlogtable">
                    <thead>
                      <tr>
                        <th>Datum</th>
                        <th>Del</th>
                        <th>Sträcka / scenario</th>
                        <th>Ansvarig</th>
                        {!readOnly && <th>Åtgärd</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {data.logs.map(l => (
                        <tr key={l.id}>
                          <td>{l.date}</td>
                          <td>{l.part === 'op' ? 'Operativ' : 'Simulator'}</td>
                          <td>{l.part === 'op' ? l.route : l.scenarioTitle}</td>
                          <td>
                            {l.assessor}
                            {l.coAssessor && ' / ' + l.coAssessor}
                          </td>
                          {!readOnly && (
                            <td>
                              <button
                                type="button"
                                className="examlogdelete"
                                disabled={busy || !!store.error}
                                onClick={() => setRemovingLog(l.id)}
                                aria-label={'Ta bort genomförandet ' + l.date}
                              >
                                <Trash2 size={16} /> Ta bort
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>Inga genomföranden har lagts till ännu.</p>
              )}
            </div>
            <div className={part === 'op' ? 'iuoperativeareas' : 'personnelcard'}>
              <h2 className={part === 'op' ? 'iuareastitle' : undefined}>
                {part === 'op' ? 'Bedömningsområden' : group?.title || 'Moment och delmoment'}
              </h2>
              {(group ? examMomentGroups(group, true) : []).map(section => (
                <section key={section.id} className={part === 'op' ? 'personnelcard iuassessmentcategory' : undefined}>
                  {section.title && <h3 className="iuassessmentcategorytitle">{section.title}</h3>}
                  {section.moments.map(moment => {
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
                </section>
              ))}
              {!group?.moments.some(moment => !moment.hidden) && (
                <p>Inga synliga moment finns i det valda underlaget.</p>
              )}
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
                <strong>Examensbedömning:</strong>{' '}
                <span className={'followupoutcome ' + data.outcome}>{examOutcomeLabel(data)}</span>
              </p>
            ) : (
              <fieldset className="followupdecision">
                <legend>Gemensam examensbedömning</legend>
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
        createPortal(<ExamPrint name={student.name} protocol={saved} />, document.body)}
    </div>
  );
}
