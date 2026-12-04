'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ConfirmRemoval from './confirm-removal';
import { pdfFileName, outputReport } from './pdf-print';
import ExamPrint from './exam-print';
import { examOutcomeLabel } from './exam-types';
import { History, Printer, Download, X, Trash2 } from 'lucide-react';
import { kpRequest, kpBody } from './kp-client';
import { kpLevels, kpOutcomeLabel, kpOutcomeClass } from './kp-types';
import type { StudentArchive, ArchivedStudent } from './student-archive-types';
function ArchivePrint({ record }: { record: StudentArchive }) {
  const p = record.payload;
  if (p.kind === 'Examen') return <ExamPrint name={p.name} protocol={p.protocol} archived />;
  return (
    <article className="printreport kpprint archiveprint">
      <header className="printhead">
        <div>
          <small>TC BODEN · ELEVHISTORIK</small>
          <h1>{p.name}</h1>
          <p>
            {p.kind === 'student' ? 'Elevbedömning' : p.kind} ·{' '}
            {new Date(record.eventAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })}
          </p>
        </div>
        <div className="printsummary">
          <span>Sparat vid flytt till Personal</span>
          <span>Av: {record.authorName}</span>
          {p.kind !== 'student' && (
            <>
              <span>Datum för bedömning: {p.protocol.date}</span>
              <span>Bedömare: {p.protocol.assessor}</span>
              <span>
                Provresultat: {p.protocol.examPercent === null ? 'Ej angivet' : p.protocol.examPercent + ' %'}
              </span>
              <span className={'followupoutcome ' + kpOutcomeClass(p.protocol)}>{kpOutcomeLabel(p.protocol)}</span>
              {p.isDraft && <span>Pågående bedömning vid flytten</span>}
            </>
          )}
        </div>
      </header>
      {p.kind === 'student' ? (
        <>
          <div className="studentprintkpresults">
            {(['KP1', 'KP2'] as const).map(kind => (
              <p key={kind}>
                <strong>{kind}:</strong>{' '}
                <span className={'followupoutcome ' + kpOutcomeClass(p.kp[kind])}>{kpOutcomeLabel(p.kp[kind])}</span>
              </p>
            ))}
          </div>
          {['System E2', 'System M', 'Övrigt'].map(category => (
            <section className="printcategory" key={category}>
              <h2>{category}</h2>
              {p.items
                .filter(i => i.category === category)
                .map(i => (
                  <section className="printmoment" key={i.id}>
                    <div className="printmomenthead">
                      <h3>{i.title}</h3>
                      <strong className={'printlevel ' + (i.assessment?.level || '').toLowerCase()}>
                        {i.assessment?.level || 'Ej bedömd'}
                      </strong>
                    </div>
                    {i.assessment?.level && (
                      <p className="printmeta">
                        Bedömd av {i.assessment.updatedByName} ·{' '}
                        {new Date(i.assessment.updatedAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}
                      </p>
                    )}
                    {p.comments
                      .filter(c => c.itemId === i.id)
                      .map(c => (
                        <div className="printcomment" key={c.id}>
                          <strong>{c.authorName}</strong> ·{' '}
                          {new Date(c.createdAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}
                          <p>{c.body}</p>
                        </div>
                      ))}
                  </section>
                ))}
            </section>
          ))}
        </>
      ) : (
        <>
          {p.protocol.template.map(m => {
            const a = p.protocol.answers[m.id];
            return (
              <section className="printmoment" key={m.id}>
                <div className="printmomenthead">
                  <h3>{m.title}</h3>
                  <strong
                    className={'printlevel ' + { green: 'grön', yellow: 'gul', red: 'röd', '': '' }[a?.level || '']}
                  >
                    {kpLevels.find(l => l.value === a?.level)?.label || 'Ej bedömd'}
                  </strong>
                </div>
                <ul className="kpprintchecklist">
                  {m.children.map(c => (
                    <li key={c.id}>
                      {a?.checked.includes(c.id) ? '☑' : '☐'} {c.title}
                    </li>
                  ))}
                </ul>
                {a?.comment && (
                  <p className="personnelprintcomment">
                    <strong>Kommentar:</strong> {a.comment}
                  </p>
                )}
              </section>
            );
          })}
        </>
      )}
      <footer className="personnelprintfooter">TC Boden · Arkiverat protokoll</footer>
    </article>
  );
}
function archiveDate(record: StudentArchive) {
  const payload = record.payload;
  if (payload.kind === 'student') return record.eventAt;
  if (payload.kind === 'Examen')
    return (
      payload.protocol.logs
        .map(log => log.date)
        .sort()
        .at(-1) || record.eventAt
    );
  return payload.protocol.date || record.eventAt;
}
export default function StudentHistory({ personId }: { personId: string }) {
  const [open, setOpen] = useState(false),
    [records, setRecords] = useState<StudentArchive[]>([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [filter, setFilter] = useState<'all' | 'student' | 'KP1' | 'KP2' | 'Examen'>('all'),
    [preview, setPreview] = useState<StudentArchive | null>(null),
    [printing, setPrinting] = useState<StudentArchive | null>(null),
    [removal, setRemoval] = useState<StudentArchive | null>(null),
    [busy, setBusy] = useState(false);
  const pdfFilename = useRef<string | null>(null);
  useEffect(() => {
    setOpen(false);
    setPreview(null);
    setPrinting(null);
  }, [personId]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setPreview(null);
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  useEffect(() => {
    if (!printing) return;
    const clear = () => setPrinting(null);
    window.addEventListener('afterprint', clear);
    const frame = requestAnimationFrame(() => outputReport(pdfFilename.current, clear, setError));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', clear);
    };
  }, [printing]);
  async function remove() {
    if (!removal) return;
    setBusy(true);
    try {
      await kpRequest('/api/personnel/student-history', kpBody('DELETE', { personId, id: removal.id }));
      setRecords(list => list.filter(r => r.id !== removal.id));
      if (preview?.id === removal.id) setPreview(null);
      if (printing?.id === removal.id) setPrinting(null);
      setRemoval(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function show() {
    setOpen(true);
    setLoading(true);
    setError('');
    try {
      setRecords(await kpRequest('/api/personnel/student-history?personId=' + encodeURIComponent(personId)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <ConfirmRemoval
        open={!!removal}
        busy={busy}
        onCancel={() => setRemoval(null)}
        onConfirm={() => void remove()}
        message={
          removal
            ? 'Det arkiverade protokollet ' +
              (removal.kind === 'student' ? 'Elevbedömning' : removal.kind) +
              ' för ' +
              removal.payload.name +
              ' tas bort från elevhistoriken. Övriga protokoll finns kvar.'
            : ''
        }
      />
      <button type="button" className="secondary" onClick={show}>
        <History size={18} /> Elevhistorik
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="modalback"
            onClick={() => {
              setOpen(false);
              setPreview(null);
            }}
          >
            <section
              className="modal studenthistorymodal"
              role="dialog"
              aria-modal="true"
              aria-label="Elevhistorik"
              onClick={e => e.stopPropagation()}
            >
              <div className="historymodalhead">
                <div>
                  <h2>Elevhistorik</h2>
                  <p>Bedömningsstöd, KP-protokoll och Examen sparade vid flytt till Personal.</p>
                </div>
                <button
                  autoFocus
                  className="historyclose"
                  aria-label="Stäng elevhistorik"
                  onClick={() => {
                    setOpen(false);
                    setPreview(null);
                  }}
                >
                  <X size={22} />
                </button>
              </div>
              <div className="studenthistoryfilters">
                {(['all', 'student', 'KP1', 'KP2', 'Examen'] as const).map(value => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={filter === value}
                    className={filter === value ? 'active' : ''}
                    onClick={() => {
                      setFilter(value);
                      setPreview(null);
                    }}
                  >
                    {value === 'all' ? 'Alla' : value === 'student' ? 'Elevbedömning' : value}
                  </button>
                ))}
              </div>
              {error && <p role="alert">{error}</p>}
              {loading ? (
                <p>Läser in historiken…</p>
              ) : (
                records
                  .filter(r => filter === 'all' || r.kind === filter)
                  .map(r => (
                    <div className="studenthistoryrow" key={r.id}>
                      <button type="button" onClick={() => setPreview(r)}>
                        <strong>
                          {r.kind === 'student' ? 'Elevbedömning' : r.kind} ·{' '}
                          {new Date(r.eventAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' })}
                        </strong>
                        {r.payload.kind !== 'student' && (
                          <span
                            className={
                              'followupoutcome ' +
                              (r.payload.kind === 'Examen'
                                ? r.payload.protocol.outcome
                                : kpOutcomeClass(r.payload.protocol))
                            }
                          >
                            {r.payload.kind === 'Examen'
                              ? examOutcomeLabel(r.payload.protocol)
                              : kpOutcomeLabel(r.payload.protocol)}
                          </span>
                        )}
                      </button>
                      <button
                        className="secondary"
                        onClick={() => {
                          pdfFilename.current = null;
                          setPrinting(r);
                        }}
                        aria-label={'Skriv ut ' + (r.kind === 'student' ? 'elevbedömning' : r.kind)}
                      >
                        <Printer size={16} /> Skriv ut
                      </button>
                      <button
                        className="secondary"
                        onClick={() => {
                          pdfFilename.current = pdfFileName(
                            r.payload.name,
                            r.kind === 'student' ? 'Elevbedömning' : r.kind,
                            archiveDate(r),
                          );
                          setPrinting(r);
                        }}
                        aria-label={'Spara som PDF ' + r.kind}
                      >
                        <Download size={16} /> Spara som PDF
                      </button>
                      <button
                        type="button"
                        className="editicon deleteicon"
                        disabled={busy}
                        aria-label={'Ta bort arkiverad ' + r.kind}
                        onClick={() => setRemoval(r)}
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  ))
              )}
              {!loading && !error && !records.length && <p>Inga elevprotokoll finns i historiken.</p>}
              {preview && (
                <div className="archivepreview">
                  <ArchivePrint record={preview} />
                </div>
              )}
            </section>
          </div>,
          document.body,
        )}
      {printing && typeof document !== 'undefined' && createPortal(<ArchivePrint record={printing} />, document.body)}
    </>
  );
}
