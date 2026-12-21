'use client';
import { useRefreshCurrent } from './refresh-current';
import SmoothDisclosure from './smooth-disclosure';
import { useSmoothView } from './use-smooth-view';
import SaveStatus from './save-status';
import {
  visibleIUTemplate,
  levelAssessed,
  legacyTemplate,
  scenarioTemplate,
  scenarioKind,
  scenarioIdOf,
  scenarioModelActive,
  mandatoryGroups,
  type AnnualSnapshot,
} from './iu-types';
import AnnualReview, {
  AnnualExamsPrint,
  AnnualChefPrint,
  createAnnualStore,
  flushAnnual,
  type AnnualStore,
} from './annual-review';
import ConfirmRemoval from './confirm-removal';
import StudentHistory from './student-history';
import { pdfFileName, outputReport } from './pdf-print';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  ChevronDown,
  Save,
  Search,
  Check,
  Pencil,
  ArrowLeftRight,
  MoreHorizontal,
  ChevronLeft,
  ClipboardCheck,
  Printer,
  Download,
  History,
  X,
} from 'lucide-react';
import { operationalGroups, operationalWithoutChef, type IUTemplate } from './iu-types';
import { percentageInput, formatPercentage } from './followup-values';
import { previousFollowup, currentYearSimulatorFollowup } from './followup-reference';
import { personCompleted, type PersonnelStatusPerson } from './followup-status';
import { useStockholmYear } from './use-stockholm-year';
import PersonnelStatusBadges from './personnel-status-badges';
type Responsible = { email: string; name: string; role: string; username?: string };
type Person = PersonnelStatusPerson;
type Answer = { level?: string; comment?: string; score?: number | null; checked?: string[] };
type Outcome = '' | 'approved' | 'requires_completion';
const outcomeLabel = (outcome: Outcome) =>
  outcome === 'approved' ? 'Godkänd' : outcome === 'requires_completion' ? 'Komplettering krävs' : 'Ej beslutad';
type Followup = {
  id: string;
  personnelId: string;
  kind: string;
  followupDate: string;
  responsible: string;
  detail: string;
  summary: string;
  news: string;
  localResult: string;
  centralResult: string;
  completed: boolean;
  outcome: Outcome;
  templateSnapshot?: IUTemplate;
  annualSnapshot?: AnnualSnapshot | null;
  answers: Record<string, Answer>;
  createdAt?: number;
  updatedAt: number;
  updatedByName: string;
};
type Form = {
  id?: string;
  personId: string;
  kind: string;
  followupDate: string;
  responsible: string;
  detail: string;
  summary: string;
  news: string;
  localResult: string;
  centralResult: string;
  completed: boolean;
  outcome: Outcome;
  templateSnapshot?: IUTemplate;
  answers: Record<string, Answer>;
};
export type FollowupDraftStore = {
  forms: Record<string, { form: Form; dirty: boolean; year: string }>;
  active: Record<string, string>;
  kinds: Record<string, string>;
  annual?: AnnualStore;
  revisions: Record<string, number>;
  jobs: Record<string, Form>;
  pending?: Promise<void>;
  error?: string;
  conflict?: boolean;
};
export const createFollowupDraftStore = (): FollowupDraftStore => ({
  forms: {},
  active: {},
  kinds: {},
  revisions: {},
  jobs: {},
  annual: createAnnualStore(),
});
// Serialize and coalesce writes: a late network response cannot overwrite a newer edit.
function persistDraft(store: FollowupDraftStore, next: Form, onError: (message: string) => void) {
  store.jobs[draftPair(next.personId, next.kind)] = next;
  if (store.pending || store.error) return;
  store.pending = (async () => {
    while (Object.keys(store.jobs).length) {
      const pair = Object.keys(store.jobs)[0],
        form = store.jobs[pair];
      delete store.jobs[pair];
      try {
        const result = await request('/api/personnel/drafts', {
          ...body('PUT', { personId: form.personId, kind: form.kind, form, revision: store.revisions[pair] || 0 }),
          keepalive: true,
        });
        store.revisions[pair] = result.revision;
      } catch (e) {
        if (!store.jobs[pair]) store.jobs[pair] = form;
        store.error = (e as Error).message;
        store.conflict = (e as Error & { status?: number }).status === 409;
        onError('Pågående uppföljning kunde inte sparas automatiskt. ' + store.error);
        break;
      }
    }
  })().finally(() => {
    store.pending = undefined;
  });
}
export async function flushFollowupDrafts(store: FollowupDraftStore) {
  await flushAnnual(store.annual);
  while (store.pending) await store.pending;
  if (store.error || Object.keys(store.jobs).length)
    throw Error(store.error || 'Pågående uppföljning har inte sparats automatiskt.');
}
const draftPair = (personId: string, kind: string) => JSON.stringify([personId, kind]);
const draftKey = (form: Form) => JSON.stringify([form.personId, form.kind, form.id || 'new']);
/** The template a new protocol of this part starts from. */
export function partTemplate(template: IUTemplate, kind: string): IUTemplate {
  if (kind === 'op') return template;
  const id = scenarioIdOf(kind),
    scenario = id ? template.scenarios?.find(s => s.id === id) : undefined;
  return scenario ? scenarioTemplate(template, scenario) : legacyTemplate(template);
}
export function partLabel(template: IUTemplate, kind: string, record?: { templateSnapshot?: IUTemplate }) {
  if (kind === 'op') return 'Operativ';
  const id = scenarioIdOf(kind);
  if (!id) return 'Simulator';
  return template.scenarios?.find(s => s.id === id)?.title || record?.templateSnapshot?.scenario?.title || 'Scenario';
}
const labels = [
  { value: 'Grön', label: 'Utan anmärkning' },
  { value: 'Gul', label: 'Anmärkning finns' },
  { value: 'Röd', label: 'Komplettering krävs' },
];
const fresh = (personId: string, kind: string, name: string): Form => ({
  personId,
  kind,
  followupDate: new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }),
  responsible: name,
  detail: '',
  summary: '',
  news: '',
  localResult: '',
  centralResult: '',
  completed: false,
  outcome: '',
  answers: {},
});
function PreviousComment({ record, momentId }: { record: Followup | null; momentId: string }) {
  const comment = record?.answers[momentId]?.comment?.trim();
  return (
    <section className="previouscomment" aria-label="Kommentar från senaste uppföljningen">
      <header>
        <strong>Kommentar från senaste uppföljningen</strong>
        {record && (
          <small>
            {record.followupDate} · {record.responsible}
          </small>
        )}
      </header>
      <p>
        {comment ||
          (record
            ? 'Ingen kommentar för momentet i den uppföljningen.'
            : 'Ingen tidigare uppföljning finns för denna del.')}
      </p>
    </section>
  );
}
/** The scenario protocols printed together: the chosen one plus the latest saved protocol of every other scenario that year. */
export function scenarioPrintSet(records: Followup[], record: Followup, template: IUTemplate) {
  const year = record.followupDate.slice(0, 4),
    order = ['op', ...(template.scenarios || []).map(s => scenarioKind(s.id))];
  const latest = new Map<string, Followup>();
  // Operativ protocols join once they carry the shared base (older ones print on their own).
  const combined = (r: Followup) => !!scenarioIdOf(r.kind) || (r.kind === 'op' && !!r.annualSnapshot);
  for (const r of [...records].sort(
    (a, b) => b.followupDate.localeCompare(a.followupDate) || b.updatedAt - a.updatedAt,
  ))
    if (combined(r) && r.followupDate.startsWith(year + '-') && !latest.has(r.kind)) latest.set(r.kind, r);
  latest.set(record.kind, record);
  const kinds = [...order, ...[...latest.keys()].filter(k => !order.includes(k))];
  return kinds.map(kind => ({ kind, record: latest.get(kind) || null }));
}
function ScenarioPrint({
  person,
  record,
  template,
  set,
}: {
  person: Person;
  record: Followup;
  template: IUTemplate;
  set: { kind: string; record: Followup | null }[];
}) {
  const year = record.followupDate.slice(0, 4),
    assessed = set.filter(item => item.record);
  return (
    <article className="printreport personnelprint">
      <header className="printhead">
        <div>
          <small>TC BODEN · INDIVIDUELL UPPFÖLJNING</small>
          <h1>{person.name}</h1>
          <p>Bedömningar · {year}</p>
        </div>
        <AnnualExamsPrint snapshot={record.annualSnapshot} />
        <div className="printsummary">
          {assessed.map(({ kind, record: r }) => (
            <span key={kind}>
              {partLabel(template, kind, r || undefined)}:{' '}
              <span className={'followupoutcome ' + (r?.outcome || '')}>
                {r ? outcomeLabel(r.outcome) : 'Ej bedömd'}
              </span>
            </span>
          ))}
        </div>
      </header>
      <AnnualChefPrint snapshot={record.annualSnapshot} />
      {assessed.map(({ kind, record: r }) => {
        const t = r?.templateSnapshot,
          rows = t ? t.simulator.flatMap(s => s.rows) : [],
          total = rows.reduce((n, row) => n + row.max, 0),
          score = rows.reduce((n, row) => n + (r?.answers[row.id]?.score ?? 0), 0);
        return (
          <section className="personnelprintsection scenarioprintsection" key={kind}>
            <h2>{partLabel(template, kind, r || undefined)}</h2>
            {!r || !t ? (
              <p className="printempty">Ingen sparad bedömning {year}.</p>
            ) : (
              <>
                <p className="personnelprintdetail">
                  <strong>Datum:</strong> {r.followupDate} · <strong>Ansvarig:</strong> {r.responsible}
                  {r.detail && (
                    <>
                      {' '}
                      · <strong>{kind === 'op' ? 'Operativ sträcka' : 'Script'}:</strong> {r.detail}
                    </>
                  )}
                </p>
                {kind === 'op' ? (
                  <>
                    <p className="personnelprintdetail personnelprintsimulator">
                      <strong>Bedömning:</strong>{' '}
                      <span className={'followupoutcome ' + r.outcome}>{outcomeLabel(r.outcome)}</span>
                    </p>
                    {r.summary && (
                      <p className="personnelprintdetail">
                        <strong>Om passet:</strong> {r.summary}
                      </p>
                    )}
                    {operationalGroups(operationalWithoutChef(t)).map(group => (
                      <div key={group.id}>
                        <h3 className="annualprintsubtitle">{group.title}</h3>
                        {group.rows.map(area => (
                          <div className="printmoment" key={area.id}>
                            <div className="printmomenthead">
                              <h3>{area.title}</h3>
                              <strong className={'printlevel ' + (r.answers[area.id]?.level || '').toLowerCase()}>
                                {labels.find(x => x.value === r.answers[area.id]?.level)?.label || 'Ej bedömd'}
                              </strong>
                            </div>
                            {r.answers[area.id]?.comment && (
                              <p className="personnelprintcomment">
                                <strong>Kommentar:</strong> {r.answers[area.id].comment}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                  </>
                ) : (
                  <>
                    <p className="personnelprintdetail personnelprintsimulator">
                      {!levelAssessed(t) && (
                        <>
                          <strong>Poäng:</strong> {score} / {total} · <strong>Godkäntgräns:</strong> {t.passingScore}{' '}
                          ·{' '}
                        </>
                      )}
                      <strong>Bedömning:</strong>{' '}
                      <span className={'followupoutcome ' + r.outcome}>{outcomeLabel(r.outcome)}</span>
                    </p>
                    {levelAssessed(t)
                      ? t.simulator.map(section => {
                          const a = r.answers[section.id || ''] || {};
                          return (
                            <div className="printmoment" key={section.id || section.title}>
                              <div className="printmomenthead">
                                <h3>{section.title}</h3>
                                <strong className={'printlevel ' + (a.level || '').toLowerCase()}>
                                  {labels.find(x => x.value === a.level)?.label || 'Ej bedömd'}
                                </strong>
                              </div>
                              {section.rows.length > 0 && (
                                <ul className="kpprintchecklist">
                                  {section.rows.map(row => (
                                    <li key={row.id}>
                                      {a.checked?.includes(row.id) ? '☑' : '☐'} {row.title}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {a.comment && (
                                <p className="personnelprintcomment">
                                  <strong>Kommentar:</strong> {a.comment}
                                </p>
                              )}
                            </div>
                          );
                        })
                      : t.simulator.map(section => (
                          <div key={section.id || section.title}>
                            <h3 className="annualprintsubtitle">{section.title}</h3>
                            {section.rows.map(row => (
                              <div className="printmoment" key={row.id}>
                                <div className="printmomenthead">
                                  <h3>{row.title}</h3>
                                  <strong className="printlevel">
                                    {r.answers[row.id]?.score == null ? 'Ej bedömd' : r.answers[row.id].score} /{' '}
                                    {row.max}
                                  </strong>
                                </div>
                                {r.answers[row.id]?.comment && (
                                  <p className="personnelprintcomment">
                                    <strong>Kommentar:</strong> {r.answers[row.id].comment}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        ))}
                  </>
                )}
              </>
            )}
          </section>
        );
      })}
      <footer className="personnelprintfooter">TC Boden · Utskriven {new Date().toLocaleDateString('sv-SE')}</footer>
    </article>
  );
}
function PrintFollowup({
  person,
  record,
  template: currentTemplate,
  simulator,
  year,
}: {
  person: Person;
  record: Followup;
  template: IUTemplate;
  simulator: Followup | null;
  year: string;
}) {
  const template = record.templateSnapshot || currentTemplate;
  const total = template.simulator.flatMap(s => s.rows).reduce((sum, row) => sum + row.max, 0);
  const operational = record.kind === 'op';
  const rows = template.simulator.flatMap(section => section.rows);
  const score = rows.reduce((sum, row) => sum + (record.answers[row.id]?.score ?? 0), 0);
  // New Operativ protocols carry the shared base; older ones have their own chef areas and news.
  const base = operational && !!record.annualSnapshot;
  return (
    <article className="printreport personnelprint">
      <header className="printhead">
        <div>
          <small>TC BODEN · INDIVIDUELL UPPFÖLJNING</small>
          <h1>{person.name}</h1>
          <p>
            {operational
              ? 'Praktisk kontroll'
              : 'Simulator' + (template.scenario ? ' · ' + template.scenario.title : '')}{' '}
            · {record.followupDate}
          </p>
        </div>
        {base && <AnnualExamsPrint snapshot={record.annualSnapshot} />}
        <div className="printsummary">
          <span>Ansvarig: {record.responsible}</span>
          <span className={'followupoutcome ' + record.outcome}>{outcomeLabel(record.outcome)}</span>
        </div>
      </header>
      {record.detail && (
        <p className="personnelprintdetail">
          <strong>{operational ? 'Operativ sträcka' : 'Script kört vid uppföljningen'}:</strong> {record.detail}
        </p>
      )}
      {base && <AnnualChefPrint snapshot={record.annualSnapshot} />}
      {operational ? (
        <>
          {record.summary && (
            <section className="personnelprinttext">
              <h2>Om passet</h2>
              <p>{record.summary}</p>
            </section>
          )}
          {operationalGroups(base ? operationalWithoutChef(template) : template).map(group => (
            <section className="personnelprintsection" key={group.id}>
              <h2>{group.title}</h2>
              {group.rows.map(area => (
                <div className="printmoment" key={area.id}>
                  <div className="printmomenthead">
                    <h3>{area.title}</h3>
                    <strong className={'printlevel ' + (record.answers[area.id]?.level || '').toLowerCase()}>
                      {labels.find(x => x.value === record.answers[area.id]?.level)?.label || 'Ej bedömd'}
                    </strong>
                  </div>
                  {record.answers[area.id]?.comment && (
                    <p className="personnelprintcomment">
                      <strong>Kommentar:</strong> {record.answers[area.id].comment}
                    </p>
                  )}
                </div>
              ))}
            </section>
          ))}
          {!base && (
            <section className="personnelprintsection">
              <h2>Nyheter och provresultat</h2>
              {record.news && (
                <p className="personnelprintdetail">
                  <strong>Nyheter och uppdateringar:</strong> {record.news}
                </p>
              )}
              {record.localResult && (
                <p>
                  <strong>Lokalt provresultat:</strong> {formatPercentage(record.localResult)}
                </p>
              )}
              {record.centralResult && (
                <p>
                  <strong>Centralt provresultat:</strong> {formatPercentage(record.centralResult)}
                </p>
              )}
              <p className="personnelprintsimulator" aria-label={`Simulatorresultat ${year}`}>
                <strong>Simulator:</strong>
                <span className={'followupoutcome ' + (simulator?.outcome || '')}>
                  {simulator ? outcomeLabel(simulator.outcome) : 'Ej bedömd'}
                </span>
              </p>
            </section>
          )}
        </>
      ) : (
        <>
          <p className="personnelprintdetail">
            <strong>Poäng:</strong> {score} / {total} · <strong>Godkäntgräns:</strong> {template.passingScore} ·{' '}
            <strong>Bedömda delmoment:</strong> {rows.filter(row => record.answers[row.id]?.score != null).length} /{' '}
            {rows.length}
          </p>
          {template.simulator.map(section => (
            <section className="personnelprintsection" key={section.id || section.title}>
              <h2>{section.title}</h2>
              {section.rows.map(row => (
                <div className="printmoment" key={row.id}>
                  <div className="printmomenthead">
                    <h3>{row.title}</h3>
                    <strong className="printlevel">
                      {record.answers[row.id]?.score == null ? 'Ej bedömd' : record.answers[row.id].score} / {row.max}
                    </strong>
                  </div>
                  {record.answers[row.id]?.comment && (
                    <p className="personnelprintcomment">
                      <strong>Kommentar:</strong> {record.answers[row.id].comment}
                    </p>
                  )}
                </div>
              ))}
            </section>
          ))}
        </>
      )}
      <footer className="personnelprintfooter">TC Boden · Utskriven {new Date().toLocaleDateString('sv-SE')}</footer>
    </article>
  );
}
async function request(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const v = await r.json();
  if (!r.ok) throw Object.assign(Error(v.error || 'Ett fel uppstod'), { status: r.status });
  return v;
}
const body = (method: string, value: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(value),
});
export default function Personnel({
  draftStore,
  userName,
  onStudentsChanged,
  template,
  selectedPersonId,
  onSelectedChange,
  onPeopleChanged,
  onAddPerson,
}: {
  onAddPerson: () => void;
  draftStore: FollowupDraftStore;
  userName: string;
  onStudentsChanged: () => void;
  template: IUTemplate;
  selectedPersonId: string | null;
  onSelectedChange: (id: string | null) => void;
  onPeopleChanged: (people: Person[]) => void;
}) {
  const [people, setPeople] = useState<Person[]>([]),
    [selected, setSelected] = useState<Person | null>(null),
    [records, setRecords] = useState<Followup[]>([]),
    [responsibles, setResponsibles] = useState<Responsible[]>([]),
    [responsiblesLoading, setResponsiblesLoading] = useState(true),
    [printingRecord, setPrintingRecord] = useState<Followup | null>(null),
    [kind, setKind] = useState<string>('op'),
    [form, setForm] = useState<Form | null>(null),
    [dirty, setDirty] = useState(false),
    [expanded, setExpanded] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [loading, setLoading] = useState(true),
    [search, setSearch] = useState(''),
    [menu, setMenu] = useState<string | null>(null),
    [editing, setEditing] = useState<Person | null>(null),
    [editName, setEditName] = useState(''),
    [showExtra, setShowExtra] = useState(false),
    [historyOpen, setHistoryOpen] = useState(false),
    [removal, setRemoval] = useState<{ id?: string; kind: string; date?: string } | null>(null);
  const pdfFilename = useRef<string | null>(null);
  const visibleForm = useRef(form);
  visibleForm.current = form;
  const printPersonId = useRef(selectedPersonId);
  printPersonId.current = selectedPersonId;
  const year = useStockholmYear();
  // One list with the visible scenarios; Obligatoriska ämnen are the shared base above every assessment.
  // Hidden scenarios are not offered for new assessments.
  const scenarios = template.scenarios || [],
    // Operativ (the operational categories under Scenario/Moment) is listed first, like a scenario.
    choiceKinds = [
      ...(template.operativeHidden ? [] : ['op']),
      ...scenarios.filter(s => !s.hidden).map(s => scenarioKind(s.id)),
    ],
    choices = choiceKinds.map(k => ({ kind: k, label: partLabel(template, k) }));
  // Annual status: Operativ and Simulator until 2026, every visible scenario from 2027.
  const scenarioMode = scenarioModelActive(year),
    partKinds = scenarioMode ? choiceKinds : ['op', 'simulator'],
    parts = partKinds.map(k => ({ kind: k, label: partLabel(template, k) }));
  const validPart = (k: string | undefined): k is string => !!k && choiceKinds.includes(k);
  async function reload() {
    const list = (await request('/api/personnel')) as Person[];
    setPeople(list);
    onPeopleChanged(list);
    return list;
  }
  useRefreshCurrent(async () => {
    await reload();
    if (selected) {
      setRecords(await request('/api/personnel/followups?personId=' + encodeURIComponent(selected.id)));
    }
  });
  const viewRef = useSmoothView(JSON.stringify([selected?.id, kind]), { ready: !loading });
  useEffect(() => {
    reload()
      .catch(e => setMessage(e.message))
      .finally(() => setLoading(false));
    request('/api/personnel/responsibles')
      .then(setResponsibles)
      .catch(e => setMessage(e.message))
      .finally(() => setResponsiblesLoading(false));
  }, [year]);
  useEffect(() => {
    setSelected(people.find(person => person.id === selectedPersonId) || null);
  }, [selectedPersonId, people]);
  useEffect(() => {
    const refresh = () => {
      void reload().catch(e => setMessage(e.message));
    };
    window.addEventListener('iu-year-reset', refresh);
    return () => window.removeEventListener('iu-year-reset', refresh);
  }, []);
  // The store belongs to the signed-in workspace, so drafts survive this page unmounting.
  function commit(next: Form, isDirty: boolean, display = true, draftYear = year) {
    const key = draftKey(next);
    draftStore.forms[key] = { form: next, dirty: isDirty, year: draftYear };
    draftStore.active[draftPair(next.personId, next.kind)] = key;
    draftStore.kinds[next.personId] = next.kind;
    if (display) {
      setForm(next);
      setDirty(isDirty);
    }
  }
  function restore(personId: string, nextKind: string) {
    const key = draftStore.active[draftPair(personId, nextKind)],
      draft = key ? draftStore.forms[key] : undefined;
    commit(draft?.form || fresh(personId, nextKind, userName), draft?.dirty || false, true, draft?.year || year);
  }
  useEffect(() => {
    if (!selected) {
      setForm(null);
      setRecords([]);
      return;
    }
    let active = true;
    const remembered = draftStore.kinds[selected.id],
      nextKind = validPart(remembered) ? remembered : choiceKinds[0] || 'op';
    setKind(nextKind);
    restore(selected.id, nextKind);
    setExpanded(null);
    setShowExtra(false);
    setLoading(true);
    flushFollowupDrafts(draftStore)
      .then(() =>
        Promise.all([
          request('/api/personnel/followups?personId=' + encodeURIComponent(selected.id)),
          request('/api/personnel/drafts?personId=' + encodeURIComponent(selected.id)),
        ]),
      )
      .then(([list, drafts]: [Followup[], { kind: string; form: Form | null; year: string; revision: number }[]]) => {
        if (!active) return;
        setRecords(list);
        for (const draft of drafts) {
          const pair = draftPair(selected.id, draft.kind);
          draftStore.revisions[pair] = draft.revision;
          if (draft.form) commit(draft.form, true, false, draft.year);
        }
        restore(selected.id, nextKind);
      })
      .catch(e => {
        if (active) setMessage(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selected?.id]);
  useEffect(() => {
    if (!printingRecord) return;
    const clear = () => setPrintingRecord(null);
    window.addEventListener('afterprint', clear);
    const frame = requestAnimationFrame(() => outputReport(pdfFilename.current, clear, setMessage));
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', clear);
    };
  }, [printingRecord]);
  useEffect(() => {
    if (!historyOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHistoryOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [historyOpen]);
  const reference = previousFollowup(records, kind, form?.id);
  const activeTemplate = visibleIUTemplate(form?.templateSnapshot || partTemplate(template, kind), template);
  const total = activeTemplate.simulator.flatMap(section => section.rows).reduce((sum, row) => sum + row.max, 0);
  const rows = useMemo(() => activeTemplate.simulator.flatMap(s => s.rows), [activeTemplate]);
  const scored = rows.filter(r => form?.answers[r.id]?.score != null).length;
  const score = rows.reduce((n, r) => n + (form?.answers[r.id]?.score ?? 0), 0);
  const matches = people.filter(p => p.name.toLocaleLowerCase('sv').includes(search.toLocaleLowerCase('sv')));
  const completed = people.filter(p => personCompleted(p, draftStore, year, partKinds)).length;
  function switchKind(next: string) {
    if (!selected) return;
    setHistoryOpen(false);
    setKind(next);
    restore(selected.id, next);
    setExpanded(null);
    setShowExtra(false);
  }
  function edit(next: Form) {
    const frozen = { ...next, templateSnapshot: next.templateSnapshot || partTemplate(template, next.kind) };
    commit(frozen, true);
    persistDraft(draftStore, frozen, setMessage);
  }
  function update(fields: Partial<Form>) {
    if (form && !busy) edit({ ...form, ...fields });
  }
  function answer(id: string, fields: Partial<Answer>) {
    if (form && !busy) edit({ ...form, answers: { ...form.answers, [id]: { ...form.answers[id], ...fields } } });
  }
  async function newFollowup() {
    if (!selected || busy) return;
    const pair = draftPair(selected.id, kind),
      activeKey = draftStore.active[pair],
      pending = draftStore.forms[activeKey];
    if (
      pending?.dirty &&
      !window.confirm(
        'Den pågående bedömningen har ändringar som inte har sparats till historiken sedan senaste sparningen. Om du startar en ny uppföljning raderas dessa ändringar. Vill du fortsätta?',
      )
    )
      return;
    setBusy(true);
    try {
      await flushFollowupDrafts(draftStore);
      const result = await request(
        '/api/personnel/drafts',
        body('DELETE', { personId: selected.id, kind, revision: draftStore.revisions[pair] || 0 }),
      );
      draftStore.revisions[pair] = result.revision;
      for (const [key, draft] of Object.entries(draftStore.forms))
        if (draft.form.personId === selected.id && draft.form.kind === kind) delete draftStore.forms[key];
      commit(fresh(selected.id, kind, userName), false);
      setExpanded(null);
      setShowExtra(false);
      await reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function rename(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await request('/api/personnel', body('PUT', { id: editing.id, name: editName }));
      const list = await reload();
      setSelected(old => (old?.id === editing.id ? list.find(p => p.id === editing.id) || old : old));
      setEditing(null);
      setMessage('Namnet har ändrats.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removePerson(person: Person) {
    setMenu(null);
    if (
      !window.confirm(`Ta bort ${person.name} permanent? Alla elevbedömningar och uppföljningar för personen raderas.`)
    )
      return;
    setBusy(true);
    try {
      await request('/api/personnel', body('DELETE', { id: person.id }));
      await reload();
      if (selected?.id === person.id) {
        onSelectedChange(null);
        setSelected(null);
      }
      onStudentsChanged();
      setMessage('Personen har tagits bort.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function move(person: Person) {
    setMenu(null);
    if (
      !window.confirm(
        `Flytta ${person.name} till Elever? Tidigare uppföljningar sparas och finns kvar om personen flyttas tillbaka.`,
      )
    )
      return;
    setBusy(true);
    try {
      await request('/api/people/move', body('POST', { id: person.id, source: 'personnel' }));
      await reload();
      if (selected?.id === person.id) {
        onSelectedChange(null);
        setSelected(null);
      }
      onStudentsChanged();
      setMessage(`${person.name} har flyttats till Elever.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      await flushFollowupDrafts(draftStore);
      const pair = draftPair(form.personId, form.kind);
      const saved = (await request(
        '/api/personnel/followups',
        body('POST', { ...form, draftRevision: draftStore.revisions[pair] || 0 }),
      )) as Followup & { draftRevision: number };
      draftStore.revisions[pair] = saved.draftRevision;
      saved.createdAt = records.find(record => record.id === saved.id)?.createdAt ?? saved.updatedAt;
      setRecords(list =>
        [saved, ...list.filter(x => x.id !== saved.id)].sort(
          (a, b) => b.followupDate.localeCompare(a.followupDate) || b.updatedAt - a.updatedAt,
        ),
      );
      const originalKey = draftKey(form),
        latest = draftStore.forms[originalKey];
      const changed = !!latest && latest.form !== form;
      const next = changed
        ? { ...latest.form, id: saved.id, templateSnapshot: saved.templateSnapshot }
        : { ...saved, personId: form.personId };
      delete draftStore.forms[originalKey];
      const display = !!visibleForm.current && draftKey(visibleForm.current) === originalKey;
      if (display) commit(next, changed, true, changed ? latest?.year || year : year);
      else {
        const key = draftKey(next);
        draftStore.forms[key] = { form: next, dirty: changed, year: changed ? latest?.year || year : year };
        const pair = draftPair(next.personId, next.kind);
        if (draftStore.active[pair] === originalKey) draftStore.active[pair] = key;
      }
      await reload();
      setMessage('Uppföljningen är sparad.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function load(record: Followup) {
    const pair = draftPair(record.personnelId, record.kind),
      current = draftStore.forms[draftStore.active[pair]];
    if (current?.dirty && current.form.id !== record.id) {
      setMessage(
        'Det finns en pågående bedömning för denna del. Spara den eller välj Ny uppföljning innan du öppnar ett annat protokoll.',
      );
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(false);
    setKind(record.kind);
    const loaded = { ...record, outcome: record.outcome || ('' as Outcome), personId: record.personnelId };
    const pending = draftStore.forms[draftKey(loaded)];
    commit(pending?.form || loaded, pending?.dirty || false, true, pending?.year || year);
    setExpanded(null);
    setShowExtra(false);
    setMessage('Sparad uppföljning öppnad. Du kan ändra den och spara igen.');
  }
  async function removeAssessment() {
    if (!selected || !removal) return;
    setBusy(true);
    try {
      await flushFollowupDrafts(draftStore);
      const pair = draftPair(selected.id, removal.kind),
        result = await request(
          '/api/personnel/followups',
          body('DELETE', {
            personId: selected.id,
            kind: removal.kind,
            id: removal.id,
            revision: draftStore.revisions[pair] || 0,
          }),
        );
      draftStore.revisions[pair] = result.revision;
      setRecords(list => list.filter(r => r.id !== removal.id));
      if (result.clearedDraft) {
        for (const [key, d] of Object.entries(draftStore.forms))
          if (d.form.personId === selected.id && d.form.kind === removal.kind) delete draftStore.forms[key];
        delete draftStore.active[pair];
        if (kind === removal.kind) commit(fresh(selected.id, kind, userName), false);
      } else if (form && form.id === removal.id) {
        delete draftStore.forms[draftKey(form)];
        restore(selected.id, kind);
      }
      setPrintingRecord(null);
      setRemoval(null);
      await reload();
      setMessage('Bedömningen är borttagen.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function printFollowup(record: Followup, asPdf = false) {
    if (!selected || busy) return;
    setBusy(true);
    try {
      const list = (await request(
        '/api/personnel/followups?personId=' + encodeURIComponent(selected.id),
      )) as Followup[];
      if (printPersonId.current !== record.personnelId) return;
      const latest = list.find(item => item.id === record.id);
      if (!latest) throw Error('Protokollet finns inte längre.');
      setRecords(list);
      pdfFilename.current = asPdf
        ? pdfFileName(selected.name, latest.kind === 'op' ? 'Praktisk kontroll' : 'Simulator', latest.followupDate)
        : null;
      setPrintingRecord(latest);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // A scenario's history also lists the earlier Operativ and Simulator protocols (before scenarios).
  const historyRecords = records.filter(
    record => record.kind === kind || (kind !== 'op' && (record.kind === 'op' || record.kind === 'simulator')),
  );
  // New Operativ protocols leave chef areas, news and tests to the shared base at the top.
  const ownBase = kind === 'op' && !!form?.id && !(form as Form & { annualSnapshot?: unknown }).annualSnapshot;
  const printable = printingRecord || records.find(record => record.id === form?.id);
  return (
    <>
      <div className="personnel" ref={viewRef}>
        {selected ? (
          <div className="personneldetailhead">
            <button
              type="button"
              className="back"
              onClick={() => {
                onSelectedChange(null);
                setSelected(null);
                setMenu(null);
              }}
            >
              <ChevronLeft size={17} /> All personal
            </button>
            <div className="personneldetailtitle">
              <div>
                <h1>{selected.name}</h1>
                <p>Individuell uppföljning · TC Boden</p>
              </div>
              <div className="personnelprintactions">
                <button
                  type="button"
                  className="secondary printbutton"
                  disabled={!form?.id || dirty || busy || loading}
                  title={
                    !form?.id
                      ? 'Spara uppföljningen innan utskrift'
                      : dirty
                        ? 'Spara ändringarna innan utskrift'
                        : 'Skriv ut det öppna protokollet'
                  }
                  onClick={() => {
                    if (printable) void printFollowup(printable);
                  }}
                >
                  <Printer size={18} /> Skriv ut
                </button>
                <button
                  type="button"
                  className="secondary printbutton"
                  disabled={!form?.id || dirty || busy || loading}
                  title="Spara det öppna protokollet som PDF"
                  onClick={() => {
                    if (printable) void printFollowup(printable, true);
                  }}
                >
                  <Download size={18} /> Spara som PDF
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="pagehead">
            <div>
              <h1>Individuell uppföljning</h1>
              <p>TC Boden</p>
            </div>
            <button className="primary" onClick={onAddPerson}>
              Lägg till person
            </button>
          </div>
        )}
        {selected && <SaveStatus store={draftStore} busy={busy} ready={!loading} />}
        {message && (
          <div className="personnelnotice" role="status">
            {message}
            {draftStore.error && !draftStore.conflict && (
              <button
                type="button"
                onClick={() => {
                  draftStore.error = undefined;
                  const next = Object.values(draftStore.jobs)[0];
                  if (next) persistDraft(draftStore, next, setMessage);
                  void flushFollowupDrafts(draftStore)
                    .then(() => setMessage('Pågående arbete är sparat automatiskt.'))
                    .catch(e => setMessage(e.message));
                }}
              >
                Försök igen
              </button>
            )}
            <button type="button" onClick={() => setMessage('')} aria-label="Stäng">
              ×
            </button>
          </div>
        )}
        {!selected ? (
          <>
            <div className="personnelcount">
              <span className="counticon">
                <ClipboardCheck size={25} />
              </span>
              <strong>{people.length}</strong>
              <small>personal</small>
            </div>
            <div className="personnelsearch">
              <Search size={19} />
              <input
                aria-label="Sök personal"
                placeholder="Sök personal"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <p className="personnelannual">
              {year}: {completed} genomförda · {people.length - completed} kvar
            </p>
            <div className="personnelcard personnelroster">
              <h2>Personal</h2>
              {loading ? (
                <p>Läser in personal…</p>
              ) : matches.length ? (
                matches.map(person => (
                  <div className="personnelrosterrow" key={person.id}>
                    <button
                      type="button"
                      aria-label={'Öppna uppföljning för ' + person.name}
                      className="personnelopen personnelstatusopen personnelwithoutgo"
                      onClick={() => {
                        setMenu(null);
                        onSelectedChange(person.id);
                        setSelected(person);
                        setForm(null);
                      }}
                    >
                      <span className="studentavatar">{person.name.trim().slice(0, 2).toUpperCase()}</span>
                      <span className="personnelrowname">
                        <strong>{person.name}</strong>
                        {personCompleted(person, draftStore, year, partKinds) && (
                          <Check
                            size={17}
                            className="personneldone"
                            aria-label={
                              scenarioMode
                                ? `Alla scenarier genomförda ${year}`
                                : `Både Operativ och Simulator genomförda ${year}`
                            }
                          />
                        )}
                      </span>
                      <PersonnelStatusBadges person={person} drafts={draftStore} year={year} parts={parts} />
                    </button>
                    <div className="personnelmenupos">
                      <button
                        type="button"
                        className="personnelmore"
                        aria-label={'Hantera ' + person.name}
                        aria-expanded={menu === person.id}
                        onClick={() => setMenu(menu === person.id ? null : person.id)}
                      >
                        <MoreHorizontal size={20} />
                      </button>
                      {menu === person.id && (
                        <div className="personnelmenu">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(person);
                              setEditName(person.name);
                              setMenu(null);
                            }}
                          >
                            <Pencil size={16} /> Redigera namn
                          </button>
                          <button type="button" onClick={() => move(person)}>
                            <ArrowLeftRight size={16} /> Flytta till Elever
                          </button>
                          <button type="button" className="danger" onClick={() => removePerson(person)}>
                            <Trash2 size={16} /> Ta bort person
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="personnelempty">
                  {people.length
                    ? 'Inga personer matchar sökningen.'
                    : 'Lägg till personal med knappen ovan för att göra en uppföljning.'}
                </p>
              )}
            </div>
          </>
        ) : loading ? (
          <p>Läser in uppföljningar…</p>
        ) : (
          <>
            <div className="scenariopicker">
              <label>
                Bedömning
                <select value={kind} disabled={busy} onChange={e => switchKind(e.target.value)}>
                  {!choiceKinds.includes(kind) && (
                    <option value={kind}>{partLabel(template, kind, form || undefined)}</option>
                  )}
                  {choices.map(p => (
                    <option key={p.kind} value={p.kind}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="followuptoolbar">
              <button
                type="button"
                className="secondary assessmentdelete"
                disabled={busy || loading || (!form?.id && !dirty)}
                onClick={() => setRemoval({ id: form?.id, kind, date: form?.followupDate })}
              >
                <Trash2 size={17} /> Ta bort bedömning
              </button>
              {selected && <StudentHistory personId={selected.id} />}
              <button type="button" className="secondary" onClick={() => setHistoryOpen(true)}>
                <History size={18} /> Historik <span>{historyRecords.length}</span>
              </button>
            </div>
            {form && (
              <>
                <p className="personnelannual">
                  Pågående arbete sparas automatiskt. Spara uppföljningen för att lägga protokollet i historiken.
                </p>
                <form onSubmit={save} className="personnelform">
                  <fieldset disabled={busy} className="followupformfields">
                    <div className="personnelcard">
                      <div className="personnelfields personnelbasefields">
                        <label>
                          Bedömning
                          <input readOnly value={partLabel(template, kind, form)} aria-readonly="true" />
                        </label>
                        <label>
                          Datum för uppföljning
                          <input
                            type="date"
                            required
                            value={form.followupDate}
                            onChange={e => update({ followupDate: e.target.value })}
                          />
                        </label>
                        <label>
                          Ansvarig för uppföljningen
                          <select
                            required
                            disabled={responsiblesLoading}
                            value={form.responsible}
                            onChange={e => update({ responsible: e.target.value })}
                          >
                            <option value="">Välj ansvarig</option>
                            {form.responsible && !responsibles.some(person => person.name === form.responsible) && (
                              <option value={form.responsible}>{form.responsible}</option>
                            )}
                            {responsibles.map(person => (
                              <option key={person.email} value={person.name}>
                                {person.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {kind === 'op' ? 'Operativ sträcka' : 'Script kört vid uppföljningen'}
                          <input
                            maxLength={300}
                            value={form.detail}
                            onChange={e => update({ detail: e.target.value })}
                          />
                        </label>
                      </div>
                      {kind === 'op' && (
                        <label className="personnelwide">
                          Skriv kort om vad som har hänt under passet
                          <textarea
                            rows={3}
                            maxLength={5000}
                            value={form.summary}
                            onChange={e => update({ summary: e.target.value })}
                          />
                        </label>
                      )}
                    </div>
                    {draftStore.annual && !ownBase && (
                      // Enter in the shared fields must not submit the assessment form.
                      <div
                        onKeyDown={e => {
                          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault();
                        }}
                      >
                        <AnnualReview
                          store={draftStore.annual}
                          personId={selected.id}
                          year={/^20\d\d-/.test(form.followupDate) ? form.followupDate.slice(0, 4) : year}
                          groups={mandatoryGroups(template)}
                          disabled={busy}
                        />
                      </div>
                    )}
                    {kind !== 'op' && !levelAssessed(activeTemplate) && (
                      <div className="personnelscores">
                        <div>
                          <small>POÄNG</small>
                          <strong>
                            {score} / {total}
                          </strong>
                          <span>
                            {scored} av {rows.length} delmoment poängsatta
                          </span>
                        </div>
                        <div>
                          <small>GODKÄNTGRÄNS</small>
                          <strong>{activeTemplate.passingScore}</strong>
                          <span>poäng</span>
                        </div>
                        <div>
                          <small>RESULTAT</small>
                          <strong>{outcomeLabel(form?.outcome || '')}</strong>
                          <span>{scored === rows.length ? 'Samtliga delmoment bedömda' : 'Slutför bedömningen'}</span>
                        </div>
                      </div>
                    )}
                    <div className={kind === 'op' ? 'iuoperativeareas' : 'personnelcard'}>
                      <h2 className={kind === 'op' ? 'iuareastitle' : undefined}>
                        {kind === 'op' ? 'Bedömningsområden' : 'Moment'}
                      </h2>
                      {kind === 'op' ? (
                        <>
                          {operationalGroups(ownBase ? activeTemplate : operationalWithoutChef(activeTemplate)).map(
                            group => (
                              <section className="personnelcard iuassessmentcategory" key={group.id}>
                                <h3 className="iuassessmentcategorytitle">{group.title}</h3>
                                {group.rows.map(area => (
                                  <div
                                    key={area.id}
                                    className={'personnelmoment ' + (form.answers[area.id]?.level || '').toLowerCase()}
                                  >
                                    <button
                                      className="personnelmomenthead"
                                      type="button"
                                      onClick={() => setExpanded(expanded === area.id ? null : area.id)}
                                      aria-expanded={expanded === area.id}
                                    >
                                      <strong>{area.title}</strong>
                                      <span>
                                        {labels.find(x => x.value === form.answers[area.id]?.level)?.label ||
                                          'Ej bedömd'}
                                      </span>
                                      <ChevronDown size={17} />
                                    </button>
                                    <SmoothDisclosure open={expanded === area.id}>
                                      <div className="personnelmomentbody">
                                        <p className="personneldescription">{area.description}</p>
                                        <div className="personnellevels">
                                          {labels.map(level => (
                                            <button
                                              key={level.value}
                                              type="button"
                                              aria-pressed={form.answers[area.id]?.level === level.value}
                                              className={
                                                'personnellevel ' +
                                                level.value.toLowerCase() +
                                                (form.answers[area.id]?.level === level.value ? ' selected' : '')
                                              }
                                              onClick={() =>
                                                answer(area.id, {
                                                  level:
                                                    form.answers[area.id]?.level === level.value ? '' : level.value,
                                                })
                                              }
                                            >
                                              {level.label}
                                            </button>
                                          ))}
                                        </div>
                                        <PreviousComment record={reference} momentId={area.id} />
                                        <label>
                                          Kommentar
                                          <textarea
                                            maxLength={3000}
                                            rows={2}
                                            value={form.answers[area.id]?.comment || ''}
                                            onChange={e => answer(area.id, { comment: e.target.value })}
                                          />
                                        </label>
                                      </div>
                                    </SmoothDisclosure>
                                  </div>
                                ))}
                              </section>
                            ),
                          )}
                          {ownBase && (
                            <div className="personnelcard iuadditionalfields">
                              <button
                                type="button"
                                className="personnelextrahead"
                                aria-expanded={showExtra}
                                onClick={() => setShowExtra(v => !v)}
                              >
                                Nyheter och uppdateringar · Provresultat <ChevronDown size={18} />
                              </button>
                              {showExtra && (
                                <>
                                  <label className="personnelwide">
                                    Nyheter och uppdateringar som stämts av
                                    <textarea
                                      rows={3}
                                      maxLength={5000}
                                      value={form.news}
                                      onChange={e => update({ news: e.target.value })}
                                    />
                                  </label>
                                  <div className="personnelfields personnelresults">
                                    <label>
                                      Lokalt provresultat (%)
                                      <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="any"
                                        placeholder="Ange resultat"
                                        value={percentageInput(form.localResult) ?? ''}
                                        onChange={e => update({ localResult: e.target.value })}
                                      />
                                      {percentageInput(form.localResult) === null && (
                                        <small className="legacyresult">
                                          Tidigare resultat: {form.localResult}. Ange procent för att ersätta det.
                                        </small>
                                      )}
                                    </label>
                                    <label>
                                      Centralt provresultat (%)
                                      <input
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="any"
                                        placeholder="Ange resultat"
                                        value={percentageInput(form.centralResult) ?? ''}
                                        onChange={e => update({ centralResult: e.target.value })}
                                      />
                                      {percentageInput(form.centralResult) === null && (
                                        <small className="legacyresult">
                                          Tidigare resultat: {form.centralResult}. Ange procent för att ersätta det.
                                        </small>
                                      )}
                                    </label>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </>
                      ) : levelAssessed(activeTemplate) ? (
                        // Each moment is assessed as a whole; its sub-moments are a checklist.
                        activeTemplate.simulator.map((section, index) => {
                          const sectionId = section.id || 'section-' + index,
                            a = form.answers[sectionId] || {},
                            checked = a.checked || [];
                          return (
                            <div
                              className={'personnelmoment ' + (a.level || '').toLowerCase()}
                              key={section.id || section.title}
                            >
                              <button
                                type="button"
                                className="personnelmomenthead"
                                aria-expanded={expanded === sectionId}
                                onClick={() => setExpanded(expanded === sectionId ? null : sectionId)}
                              >
                                <strong>{section.title}</strong>
                                <span>{labels.find(x => x.value === a.level)?.label || 'Ej bedömd'}</span>
                                <ChevronDown size={17} />
                              </button>
                              <SmoothDisclosure open={expanded === sectionId}>
                                <div className="personnelmomentbody">
                                  {section.description && <p className="personneldescription">{section.description}</p>}
                                  {section.rows.length > 0 && (
                                    <div className="kpchecklist" aria-label={'Delmoment för ' + section.title}>
                                      {section.rows.map(row => (
                                        <label key={row.id}>
                                          <input
                                            type="checkbox"
                                            checked={checked.includes(row.id)}
                                            onChange={e =>
                                              answer(sectionId, {
                                                checked: e.target.checked
                                                  ? [...checked, row.id]
                                                  : checked.filter(id => id !== row.id),
                                              })
                                            }
                                          />
                                          <span>{row.title}</span>
                                        </label>
                                      ))}
                                    </div>
                                  )}
                                  <div className="personnellevels">
                                    {labels.map(level => (
                                      <button
                                        key={level.value}
                                        type="button"
                                        aria-pressed={a.level === level.value}
                                        className={
                                          'personnellevel ' +
                                          level.value.toLowerCase() +
                                          (a.level === level.value ? ' selected' : '')
                                        }
                                        onClick={() =>
                                          answer(sectionId, { level: a.level === level.value ? '' : level.value })
                                        }
                                      >
                                        {level.label}
                                      </button>
                                    ))}
                                  </div>
                                  <PreviousComment record={reference} momentId={sectionId} />
                                  <label>
                                    Kommentar
                                    <textarea
                                      maxLength={3000}
                                      rows={2}
                                      value={a.comment || ''}
                                      onChange={e => answer(sectionId, { comment: e.target.value })}
                                    />
                                  </label>
                                </div>
                              </SmoothDisclosure>
                            </div>
                          );
                        })
                      ) : (
                        activeTemplate.simulator.map((section, index) => {
                          const subtotal = section.rows.reduce(
                              (sum, row) => sum + (form.answers[row.id]?.score ?? 0),
                              0,
                            ),
                            max = section.rows.reduce((sum, row) => sum + row.max, 0),
                            sectionId = section.id || 'section-' + index;
                          return (
                            <div className="personnelmoment" key={section.id || section.title}>
                              <button
                                type="button"
                                className="personnelmomenthead"
                                aria-expanded={expanded === sectionId}
                                onClick={() => setExpanded(expanded === sectionId ? null : sectionId)}
                              >
                                <strong>{section.title}</strong>
                                <span>
                                  {subtotal} / {max}
                                </span>
                                <ChevronDown size={17} />
                              </button>
                              <SmoothDisclosure open={expanded === sectionId}>
                                <div className="personnelsimrows">
                                  {section.description && (
                                    <p className="personneldescription simulatordescription">{section.description}</p>
                                  )}
                                  {section.rows.map(row => (
                                    <div key={row.id} className="personnelsimrow">
                                      <div className="personnelsimtext">
                                        {row.title}
                                        {row.description && (
                                          <small className="iusimdescription">{row.description}</small>
                                        )}
                                      </div>
                                      <label>
                                        Poäng av {row.max}
                                        <select
                                          aria-label={'Poäng för ' + row.title}
                                          value={form.answers[row.id]?.score ?? ''}
                                          onChange={e =>
                                            answer(row.id, {
                                              score: e.target.value === '' ? null : Number(e.target.value),
                                            })
                                          }
                                        >
                                          <option value="">–</option>
                                          {Array.from({ length: row.max + 1 }, (_, i) => (
                                            <option key={i} value={i}>
                                              {i}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                      <label>
                                        Kommentar
                                        <input
                                          aria-label={'Kommentar för ' + row.title}
                                          maxLength={3000}
                                          value={form.answers[row.id]?.comment || ''}
                                          onChange={e => answer(row.id, { comment: e.target.value })}
                                        />
                                      </label>
                                    </div>
                                  ))}
                                </div>
                              </SmoothDisclosure>
                            </div>
                          );
                        })
                      )}
                    </div>
                    <div className="personnelsave">
                      <fieldset className="followupdecision">
                        <legend>Bedömning av uppföljningen</legend>
                        <div>
                          <button
                            type="button"
                            className="decisionapproved"
                            aria-pressed={form.outcome === 'approved'}
                            onClick={() =>
                              update({
                                outcome: form.outcome === 'approved' ? '' : 'approved',
                                completed: form.outcome !== 'approved',
                              })
                            }
                          >
                            <Check size={18} /> Godkänd
                          </button>
                          <button
                            type="button"
                            className="decisioncompletion"
                            aria-pressed={form.outcome === 'requires_completion'}
                            onClick={() =>
                              update({
                                outcome: form.outcome === 'requires_completion' ? '' : 'requires_completion',
                                completed: false,
                              })
                            }
                          >
                            <X size={18} /> Komplettering krävs
                          </button>
                        </div>
                      </fieldset>
                      <button type="button" className="secondary" disabled={busy} onClick={newFollowup}>
                        Ny uppföljning
                      </button>
                      <button className="primary" disabled={busy || responsiblesLoading}>
                        <Save size={17} /> {form.id ? 'Spara ändringar' : 'Spara uppföljning'}
                      </button>
                    </div>
                  </fieldset>
                </form>
              </>
            )}
          </>
        )}
        {historyOpen &&
          selected &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="modalback" onClick={() => setHistoryOpen(false)}>
              <section
                className="modal personnelhistorymodal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="followup-history-title"
                onClick={e => e.stopPropagation()}
              >
                <div className="historymodalhead">
                  <div>
                    <h2 id="followup-history-title">Historik – {partLabel(template, kind)}</h2>
                    <p>{selected.name}</p>
                  </div>
                  <button
                    autoFocus
                    type="button"
                    className="historyclose"
                    aria-label="Stäng historik"
                    onClick={() => setHistoryOpen(false)}
                  >
                    <X size={22} />
                  </button>
                </div>
                <div className="personnelhistory">
                  {historyRecords.length === 0 ? (
                    <p>Inga uppföljningar sparade för denna del ännu.</p>
                  ) : (
                    historyRecords.map(record => (
                      <div className={'personnelhistoryrow ' + (record.outcome || 'undecided')} key={record.id}>
                        <button type="button" onClick={() => load(record)}>
                          <span>
                            <strong>{record.followupDate}</strong>
                            <small>
                              {record.kind !== kind ? partLabel(template, record.kind, record) + ' · ' : ''}Ansvarig:{' '}
                              {record.responsible}
                            </small>
                          </span>
                          <span className={'followupoutcome ' + record.outcome}>{outcomeLabel(record.outcome)}</span>
                        </button>
                        <button
                          type="button"
                          className="personnelhistoryprint"
                          onClick={() => void printFollowup(record)}
                          aria-label={`Skriv ut ${record.followupDate}`}
                        >
                          <Printer size={16} /> Skriv ut
                        </button>
                        <button
                          type="button"
                          className="personnelhistorypdf"
                          onClick={() => void printFollowup(record, true)}
                          aria-label={`Spara som PDF ${record.followupDate}`}
                        >
                          <Download size={16} /> Spara som PDF
                        </button>
                        <button
                          type="button"
                          className="editicon deleteicon"
                          disabled={busy}
                          aria-label={'Ta bort bedömning ' + record.followupDate}
                          onClick={() => setRemoval({ id: record.id, kind: record.kind, date: record.followupDate })}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>,
            document.body,
          )}
        <ConfirmRemoval
          open={!!removal}
          busy={busy}
          onCancel={() => setRemoval(null)}
          onConfirm={() => void removeAssessment()}
          message={
            removal
              ? 'Bedömningen för ' +
                selected?.name +
                ' · ' +
                partLabel(template, removal.kind) +
                ' · ' +
                (removal.date || 'pågående') +
                ' tas bort med sina kommentarer. Övriga protokoll finns kvar.'
              : ''
          }
        />
        {editing && (
          <div className="modalback" onClick={() => setEditing(null)}>
            <form className="modal" onClick={e => e.stopPropagation()} onSubmit={rename}>
              <h2>Redigera namn</h2>
              <label>
                Namn
                <input
                  autoFocus
                  required
                  maxLength={120}
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                />
              </label>
              <div className="modalactions">
                <button className="cancel-button" type="button" onClick={() => setEditing(null)}>
                  Avbryt
                </button>
                <button className="primary" disabled={busy}>
                  Spara namn
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
      {selected &&
        printable &&
        printable.personnelId === selected.id &&
        typeof document !== 'undefined' &&
        createPortal(
          scenarioIdOf(printable.kind) || (printable.kind === 'op' && printable.annualSnapshot) ? (
            <ScenarioPrint
              person={selected}
              record={printable}
              template={template}
              set={scenarioPrintSet(records, printable, template)}
            />
          ) : (
            <PrintFollowup
              person={selected}
              record={printable}
              template={template}
              simulator={currentYearSimulatorFollowup(records, year)}
              year={year}
            />
          ),
          document.body,
        )}
    </>
  );
}
