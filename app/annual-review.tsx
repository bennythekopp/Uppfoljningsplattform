'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import SmoothDisclosure from './smooth-disclosure';
import { percentageInput, formatPercentage } from './followup-values';
import {
  emptyAnnual,
  examKeys,
  examLabels,
  normalizeAnnual,
  type AnnualData,
  type AnnualSnapshot,
  type ExamAttempt,
  type ExamKey,
  type IUArea,
} from './iu-types';

/* Gemensam del för alla scenarier under ett år: Områden till chef, Nyheter och uppdateringar och prov med omprov.
   Ändringar sparas automatiskt och tas med i varje scenarioprotokoll när det sparas. */

export type AnnualStore = {
  jobs: Record<string, { personId: string; year: string; data: AnnualData }>;
  revisions: Record<string, number>;
  cache: Record<string, AnnualData>;
  pending?: Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
  error?: string;
  onError?: (message: string) => void;
};
export const createAnnualStore = (): AnnualStore => ({ jobs: {}, revisions: {}, cache: {} });
const keyOf = (personId: string, year: string) => JSON.stringify([personId, year]);
const levels = [
  { value: 'Grön', label: 'Utan anmärkning' },
  { value: 'Gul', label: 'Anmärkning finns' },
  { value: 'Röd', label: 'Komplettering krävs' },
];
async function request(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(Error(v.error || 'Ett fel uppstod'), { status: r.status });
  return v;
}

function run(store: AnnualStore) {
  if (store.timer) {
    clearTimeout(store.timer);
    store.timer = undefined;
  }
  if (store.pending || store.error) return;
  store.pending = (async () => {
    while (Object.keys(store.jobs).length) {
      const key = Object.keys(store.jobs)[0],
        job = store.jobs[key];
      delete store.jobs[key];
      try {
        const result = await request('/api/personnel/annual', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...job, revision: store.revisions[key] || 0 }),
          keepalive: true,
        });
        store.revisions[key] = result.revision;
      } catch (e) {
        if (!store.jobs[key]) store.jobs[key] = job;
        store.error = (e as Error).message;
        store.onError?.('Områden till chef och provresultat kunde inte sparas. ' + store.error);
        break;
      }
    }
  })().finally(() => {
    store.pending = undefined;
  });
}
function persist(store: AnnualStore, personId: string, year: string, data: AnnualData) {
  const key = keyOf(personId, year);
  store.cache[key] = data;
  store.jobs[key] = { personId, year, data };
  if (store.timer) clearTimeout(store.timer);
  store.timer = setTimeout(() => run(store), 800);
}
export async function flushAnnual(store: AnnualStore | undefined) {
  if (!store) return;
  run(store);
  while (store.pending) {
    await store.pending;
    if (!store.error && Object.keys(store.jobs).length) run(store);
  }
  if (store.error || Object.keys(store.jobs).length)
    throw Error(store.error || 'Områden till chef och provresultat har inte sparats.');
}
export function retryAnnual(store: AnnualStore | undefined) {
  if (!store) return;
  store.error = undefined;
  run(store);
}

const attemptLabel = (index: number) => (index === 0 ? 'Prov' : index === 1 ? 'Omprov' : 'Omprov ' + index);
const newAttempt = (): ExamAttempt => ({ id: crypto.randomUUID().replace(/-/g, ''), result: '', outcome: '' });

export default function AnnualReview({
  store,
  personId,
  year,
  groups,
  disabled,
}: {
  store: AnnualStore;
  personId: string;
  year: string;
  /** Obligatoriska ämnen grouped by category, as under Bedömningsunderlag. */
  groups: { id: string; title: string; rows: IUArea[] }[];
  disabled: boolean;
}) {
  const key = keyOf(personId, year);
  const [data, setData] = useState<AnnualData | null>(store.cache[key] || null),
    [loading, setLoading] = useState(!store.cache[key]),
    [error, setError] = useState(''),
    [expanded, setExpanded] = useState<string | null>(null),
    [saving, setSaving] = useState(false);
  const current = useRef(data);
  current.current = data;
  useEffect(() => {
    store.onError = setError;
    return () => {
      if (store.onError === setError) store.onError = undefined;
    };
  }, [store]);
  useEffect(() => {
    let live = true;
    setError('');
    const cached = store.cache[key];
    setData(cached || null);
    setLoading(!cached);
    flushAnnual(store)
      .catch(() => {})
      .then(() => request('/api/personnel/annual?personId=' + encodeURIComponent(personId) + '&year=' + year))
      .then((value: { data: AnnualData; revision: number }) => {
        if (!live) return;
        store.revisions[key] = value.revision;
        if (!store.jobs[key]) {
          const next = normalizeAnnual(value.data);
          store.cache[key] = next;
          setData(next);
        }
      })
      .catch(e => {
        if (live) setError((e as Error).message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [key]);
  useEffect(() => {
    const tick = setInterval(
      () => setSaving(!!store.pending || !!store.timer || Object.keys(store.jobs).length > 0),
      400,
    );
    return () => clearInterval(tick);
  }, [store]);
  function change(next: AnnualData) {
    if (disabled) return;
    setData(next);
    persist(store, personId, year, next);
  }
  function chef(id: string, fields: { level?: string; comment?: string }) {
    const d = current.current || emptyAnnual();
    change({ ...d, chef: { ...d.chef, [id]: { ...d.chef[id], ...fields } } });
  }
  function attempts(k: ExamKey): ExamAttempt[] {
    const list = (current.current || emptyAnnual()).exams[k];
    return list.length ? list : [{ id: 'first' + k, result: '', outcome: '' }];
  }
  function setAttempts(k: ExamKey, list: ExamAttempt[]) {
    const d = current.current || emptyAnnual();
    change({ ...d, exams: { ...d.exams, [k]: list } });
  }
  function attempt(k: ExamKey, id: string, fields: Partial<ExamAttempt>) {
    setAttempts(
      k,
      attempts(k).map(a => (a.id === id ? { ...a, ...fields } : a)),
    );
  }
  if (loading && !data)
    return (
      <div className="personnelcard">
        <p>Läser områden till chef och provresultat…</p>
      </div>
    );
  const d = data || emptyAnnual();
  return (
    <section className="annualreview" aria-label={'Obligatoriska ämnen ' + year}>
      <h2 className="annualtitle">Obligatoriska ämnen</h2>
      <p className="personnelannual annualnote">
        Gemensamma för alla bedömningar {year} och sparas automatiskt{saving ? ' · Sparar…' : ' · Sparat'}.
      </p>
      {error && (
        <div className="personnelnotice" role="alert">
          {error}
          {store.error && (
            <button
              type="button"
              onClick={() => {
                setError('');
                retryAnnual(store);
              }}
            >
              Försök igen
            </button>
          )}
        </div>
      )}
      <div className="iuoperativeareas">
        {!groups.length && (
          <p className="personnelempty">
            Inga obligatoriska ämnen finns. Lägg till dem under Bedömningsunderlag › Obligatoriska ämnen.
          </p>
        )}
        {groups.map(group => (
          <section className="personnelcard iuassessmentcategory" key={group.id}>
            <h3 className="iuassessmentcategorytitle">{group.title}</h3>
            {group.rows.map(area => {
              const a = d.chef[area.id];
              return (
                <div key={area.id} className={'personnelmoment ' + (a?.level || '').toLowerCase()}>
                  <button
                    className="personnelmomenthead"
                    type="button"
                    onClick={() => setExpanded(expanded === area.id ? null : area.id)}
                    aria-expanded={expanded === area.id}
                  >
                    <strong>{area.title}</strong>
                    <span>{levels.find(x => x.value === a?.level)?.label || 'Ej bedömd'}</span>
                    <ChevronDown size={17} />
                  </button>
                  <SmoothDisclosure open={expanded === area.id}>
                    <div className="personnelmomentbody">
                      {area.description && <p className="personneldescription">{area.description}</p>}
                      <div className="personnellevels">
                        {levels.map(level => (
                          <button
                            key={level.value}
                            type="button"
                            disabled={disabled}
                            aria-pressed={a?.level === level.value}
                            className={
                              'personnellevel ' +
                              level.value.toLowerCase() +
                              (a?.level === level.value ? ' selected' : '')
                            }
                            onClick={() => chef(area.id, { level: a?.level === level.value ? '' : level.value })}
                          >
                            {level.label}
                          </button>
                        ))}
                      </div>
                      <label>
                        Kommentar
                        <textarea
                          maxLength={3000}
                          rows={2}
                          disabled={disabled}
                          value={a?.comment || ''}
                          onChange={e => chef(area.id, { comment: e.target.value })}
                        />
                      </label>
                    </div>
                  </SmoothDisclosure>
                </div>
              );
            })}
          </section>
        ))}
        <section className="personnelcard iuassessmentcategory">
          <h3 className="iuassessmentcategorytitle">Nyheter och provresultat</h3>
          <div className="annualexams">
            <label className="personnelwide">
              Nyheter och uppdateringar som stämts av
              <textarea
                rows={3}
                maxLength={5000}
                disabled={disabled}
                value={d.news}
                onChange={e => change({ ...d, news: e.target.value })}
              />
            </label>
            {examKeys.map(k => {
              const list = attempts(k);
              return (
                <fieldset className="annualexam" key={k}>
                  <legend>{examLabels[k]}</legend>
                  {list.map((a, index) => (
                    <div className={'annualattempt ' + a.outcome} key={a.id}>
                      <strong>{attemptLabel(index)}</strong>
                      <label>
                        Resultat (%)
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          placeholder="Ange resultat"
                          disabled={disabled}
                          value={percentageInput(a.result) ?? ''}
                          onChange={e => attempt(k, a.id, { result: e.target.value })}
                        />
                      </label>
                      <div
                        className="annualoutcome"
                        role="group"
                        aria-label={examLabels[k] + ' ' + attemptLabel(index).toLowerCase() + ' bedömning'}
                      >
                        <button
                          type="button"
                          disabled={disabled}
                          className={'decisionapproved' + (a.outcome === 'approved' ? ' selected' : '')}
                          aria-pressed={a.outcome === 'approved'}
                          onClick={() => attempt(k, a.id, { outcome: a.outcome === 'approved' ? '' : 'approved' })}
                        >
                          Godkänd
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          className={'decisioncompletion' + (a.outcome === 'failed' ? ' selected' : '')}
                          aria-pressed={a.outcome === 'failed'}
                          onClick={() => attempt(k, a.id, { outcome: a.outcome === 'failed' ? '' : 'failed' })}
                        >
                          Underkänd
                        </button>
                      </div>
                      {index === 0 && list.length < 10 && (
                        <button
                          type="button"
                          className="secondary annualretake"
                          disabled={disabled}
                          onClick={() => setAttempts(k, [...list, newAttempt()])}
                        >
                          <Plus size={16} /> Omprov
                        </button>
                      )}
                      {index > 0 && (
                        <button
                          type="button"
                          className="editicon deleteicon"
                          disabled={disabled}
                          aria-label={'Ta bort ' + attemptLabel(index).toLowerCase() + ' ' + examLabels[k]}
                          onClick={() =>
                            setAttempts(
                              k,
                              list.filter(x => x.id !== a.id),
                            )
                          }
                        >
                          <Trash2 size={17} />
                        </button>
                      )}
                    </div>
                  ))}
                </fieldset>
              );
            })}
          </div>
        </section>
      </div>
    </section>
  );
}

/** Provresultat in the print header: percentages only, green when passed and red when failed. */
export function AnnualExamsPrint({ snapshot }: { snapshot: AnnualSnapshot | null | undefined }) {
  const data = normalizeAnnual(snapshot?.data);
  return (
    <div className="printexams">
      <small>PROVRESULTAT</small>
      {examKeys.map(k => {
        const tries = data.exams[k].filter(a => a.result);
        return (
          <div key={k}>
            <strong>{examLabels[k]}:</strong>{' '}
            {tries.length ? (
              tries.map(a => (
                <span key={a.id} className={'printexam ' + a.outcome}>
                  {formatPercentage(a.result)}
                </span>
              ))
            ) : (
              <span className="printexam">–</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
/** Ämnen till chef with Nyheter och uppdateringar, the shared base printed at the top. */
export function AnnualChefPrint({ snapshot }: { snapshot: AnnualSnapshot | null | undefined }) {
  const data = normalizeAnnual(snapshot?.data),
    // Older copies hold only the chef areas, without categories.
    groups = snapshot?.groups || [
      { id: 'chef', title: snapshot?.chefTitle || 'Ämnen till chef', rows: snapshot?.chefAreas || [] },
    ];
  const moment = (area: IUArea) => {
    const a = data.chef[area.id];
    return (
      <div className="printmoment" key={area.id}>
        <div className="printmomenthead">
          <h3>{area.title}</h3>
          <strong className={'printlevel ' + (a?.level || '').toLowerCase()}>
            {levels.find(x => x.value === a?.level)?.label || 'Ej bedömd'}
          </strong>
        </div>
        {a?.comment && (
          <p className="personnelprintcomment">
            <strong>Kommentar:</strong> {a.comment}
          </p>
        )}
      </div>
    );
  };
  return (
    <section className="personnelprintsection">
      <h2>{snapshot?.groups ? 'Obligatoriska ämnen' : snapshot?.chefTitle || 'Ämnen till chef'}</h2>
      {groups.map(group => (
        <div key={group.id}>
          {snapshot?.groups && <h3 className="annualprintsubtitle">{group.title}</h3>}
          {group.rows.length ? group.rows.map(moment) : <p className="printempty">Inga moment.</p>}
        </div>
      ))}
      {data.news && (
        <p className="personnelprintdetail">
          <strong>Nyheter och uppdateringar:</strong> {data.news}
        </p>
      )}
    </section>
  );
}
