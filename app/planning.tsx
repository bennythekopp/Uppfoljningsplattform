'use client';
import PlanningExport from './planning-export';
import {
  emptyColumnLayout,
  orderedPlanningColumns,
  parseColumnLayout,
  taskWidthKey,
  tourWidthKey,
  type PlanningColumnLayout,
} from './planning-column-layout';
import { activeInterval } from './client-activity';
import { usePlanningWidths } from './planning-widths';
import { planningRange, planningDays } from './planning-dates';
import OperationalPasses from './planning-operational';
import { SuggestionReview } from './planning-suggestions';
import { useRefreshCurrent } from './refresh-current';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
  ArrowDown,
  GripVertical,
  Lock,
  LockOpen,
} from 'lucide-react';
import { panelRequest } from './panel-types';
import { months, isoWeek, stockholmToday } from './grundschema-types';
import { cellKey, type PlanningColumn, type PlanningData, type PlanningSuggestion } from './planning-types';
import { planningSession, flushPlanning, applyPlanningResult } from './planning-client';
import { PlanningTextCell, PlanningTourCell } from './planning-cell';
import { usePlanningWindow } from './planning-window';
import './planning.css';
type User = { email: string; role?: string; previewRole?: string | null };
const empty: PlanningData = {
  columns: [],
  cells: [],
  periods: [],
  canEdit: false,
  settingsRevision: 0,
  editorEmails: [],
  users: [],
};
const weekdayFormat = new Intl.DateTimeFormat('sv-SE', { weekday: 'short', timeZone: 'UTC' });
function dateLabel(day: string) {
  return (
    Number(day.slice(8)) +
    '/' +
    Number(day.slice(5, 7)) +
    ' ' +
    weekdayFormat.format(new Date(day + 'T12:00:00Z')).replace('.', '')
  );
}
export default function Planning({ user, compact = false }: { user: User; compact?: boolean }) {
  const today = stockholmToday(),
    [year, setYear] = useState(() => {
      const d = typeof window === 'undefined' ? '' : new URLSearchParams(location.search).get('day') || '';
      return /^\d{4}-\d\d-\d\d$/.test(d) ? Number(d.slice(0, 4)) : +today.slice(0, 4);
    }),
    [data, setData] = useState<PlanningData>(empty),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [menu, setMenu] = useState<string | null>(null),
    [rename, setRename] = useState<{ column?: PlanningColumn; title: string } | null>(null);
  const [operationalOpen, setOperationalOpen] = useState(false);
  const [review, setReview] = useState<PlanningSuggestion[] | null>(null);
  const scroll = useRef<HTMLDivElement>(null),
    mounted = useRef(true),
    session = useMemo(() => planningSession(user.email), [user.email]),
    admin = user.role === 'Administratör',
    canEdit = data.canEdit && !user.previewRole && !compact;
  function jumpTo(day: string, behavior: ScrollBehavior = 'smooth') {
    grid.scrollToDay(day, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : behavior);
  }
  const range = useMemo(() => planningRange(year, compact, today), [year, compact, today]);
  const requestKey = year + '|' + range.start + '|' + range.end + '|' + user.email,
    latestKey = useRef(requestKey);
  latestKey.current = requestKey;
  async function reload() {
    const v = await panelRequest(
      '/api/planning?year=' +
        year +
        '&from=' +
        range.start +
        '&to=' +
        range.end +
        '&view=' +
        (compact ? 'compact' : 'grid'),
    );
    if (mounted.current && latestKey.current === requestKey) {
      setData(v);
      setLoaded(true);
      setError('');
    }
  }
  useEffect(() => {
    mounted.current = true;
    let current = true;
    setLoaded(false);
    void reload().catch(e => current && setError(e.message));
    const t = activeInterval(() => reload().catch(e => setError(e.message)), 30000);
    const refresh = () => reload().catch(e => setError(e.message));
    window.addEventListener('tc-refresh', refresh);
    window.addEventListener('tc-planning-suggestions', refresh);
    return () => {
      current = false;
      mounted.current = false;
      t();
      window.removeEventListener('tc-refresh', refresh);
      window.removeEventListener('tc-planning-suggestions', refresh);
    };
  }, [requestKey]);
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if ([...session.entries.values()].some(v => v.saving || v.value !== v.cell.value)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('beforeunload', unload);
    };
  }, [session]);
  useRefreshCurrent(reload);
  useEffect(() => {
    if (compact && year !== +today.slice(0, 4)) setYear(+today.slice(0, 4));
  }, [compact, today, year]);
  useEffect(() => {
    if (loaded && !compact && year === +today.slice(0, 4)) {
      const id = requestAnimationFrame(() => jumpTo(today, 'instant'));
      return () => cancelAnimationFrame(id);
    }
  }, [loaded, year]);
  const [noticeNavigation, setNoticeNavigation] = useState(0);
  useEffect(() => {
    if (compact) return;
    const on = () => {
      void reload()
        .then(() => setNoticeNavigation(n => n + 1))
        .catch(e => setError(e.message));
    };
    window.addEventListener('planning-notice-navigation', on);
    return () => window.removeEventListener('planning-notice-navigation', on);
  }, [requestKey, compact]);
  useEffect(() => {
    if (!loaded || compact) return;
    const qs = new URLSearchParams(location.search),
      day = qs.get('day');
    if (!day || !/^\d{4}-\d\d-\d\d$/.test(day)) return;
    if (+day.slice(0, 4) !== year) {
      setYear(+day.slice(0, 4));
      return;
    }
    const id = requestAnimationFrame(() => jumpTo(day, 'instant'));
    const suggestion = qs.get('suggestion');
    if (suggestion) {
      const items = data.suggestions?.filter(s => s.id === suggestion) || [];
      if (items.length) setReview(items);
      else setError('Ändringsförslaget har redan hanterats eller finns inte längre.');
    }
    const url = new URL(location.href);
    for (const key of ['day', 'column', 'suggestion']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
    return () => cancelAnimationFrame(id);
  }, [loaded, year, noticeNavigation, data.suggestions, compact]);
  const canSuggest = !!data.canSuggest && !compact && !user.previewRole;
  const proposals = useMemo(() => {
    const map = new Map<string, PlanningSuggestion[]>();
    for (const s of data.suggestions || []) {
      const k = cellKey(s.day, s.columnId, s.field);
      map.set(k, [...(map.get(k) || []), s]);
    }
    return map;
  }, [data.suggestions]);
  const proposalProps = (day: string, c: PlanningColumn, field: string) => ({
    canSuggest,
    suggestions: compact ? [] : proposals.get(cellKey(day, c.id, field)) || [],
    onReview: setReview,
  });
  const days = useMemo(() => planningDays(range.start, range.end), [range]),
    cells = useMemo(() => new Map(data.cells.map(c => [cellKey(c.day, c.columnId, c.field), c])), [data.cells]);
  async function act(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await flushPlanning();
      await fn();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function openSuggestions() {
    setBusy(true);
    setError('');
    try {
      await flushPlanning();
      const result = await panelRequest('/api/planning?suggestions=all');
      setReview(result.suggestions || []);
      setData(old => ({ ...old, suggestionCount: result.suggestions?.length || 0 }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const layoutKey = 'tc-planning-columns:' + user.email;
  const [savedLayout, setSavedLayout] = useState({ key: '', value: emptyColumnLayout }),
    [ordering, setOrdering] = useState(false);
  const layout = savedLayout.key === layoutKey ? savedLayout.value : emptyColumnLayout;
  const dragged = useRef<string | null>(null);
  useEffect(() => {
    setOrdering(false);
    try {
      setSavedLayout({ key: layoutKey, value: parseColumnLayout(localStorage.getItem(layoutKey)) });
    } catch {
      setSavedLayout({ key: layoutKey, value: emptyColumnLayout });
    }
  }, [layoutKey]);
  function saveLayout(value: PlanningColumnLayout) {
    setSavedLayout({ key: layoutKey, value });
    try {
      localStorage.setItem(layoutKey, JSON.stringify(value));
    } catch {
      setError('Kolumnlayouten kunde inte sparas i webbläsaren.');
    }
  }
  const shownColumns = compact
    ? data.columns.filter(c => c.userEmail === user.email)
    : orderedPlanningColumns(data.columns, layout);
  const arranging = ordering && !compact && !user.previewRole;
  function moveColumn(id: string, target: string) {
    const order = shownColumns.map(c => c.id),
      from = order.indexOf(id),
      to = order.indexOf(target);
    if (from < 0 || to < 0 || from === to) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    saveLayout({ ...layout, order });
  }
  const compactDays = days;
  const widths = usePlanningWidths(data, shownColumns, arranging, compact ? {} : layout.widths, (id, width) =>
    saveLayout({ ...layout, widths: { ...layout.widths, [id]: width } }),
  );
  const grid = usePlanningWindow(compactDays, loaded, scroll),
    columnCount = 1 + shownColumns.reduce((n, c) => n + (c.kind === 'person' ? 2 : 1), 0);
  function spacer(key: string, height: number) {
    return height > 0 ? (
      <tr key={key} aria-hidden="true" className="planning-spacer">
        <td colSpan={columnCount} style={{ height, padding: 0, border: 0 }} />
      </tr>
    ) : null;
  }

  return (
    <div className={'planning-page ' + (compact ? 'planning-compact' : '')}>
      {!compact && (
        <>
          <div className="pagehead planning-pagehead">
            <h1>Planering</h1>
            <div className="planning-actions">
              <PlanningExport day={year === Number(today.slice(0, 4)) ? today : year + '-01-01'} layout={layout} />
              <button
                type="button"
                className="secondary"
                disabled={!loaded || !shownColumns.length || !!user.previewRole}
                aria-pressed={arranging}
                onClick={() => setOrdering(v => !v)}
              >
                {arranging ? <LockOpen size={16} /> : <Lock size={16} />} {arranging ? 'Klar' : 'Ordna'}
              </button>
              <button className="secondary" onClick={() => setOperationalOpen(true)}>
                Operativa pass
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => void openSuggestions()}>
                Ändringsförslag ({data.suggestionCount ?? 0})
              </button>
              {canEdit && (
                <button className="secondary" disabled={busy} onClick={() => setRename({ title: '' })}>
                  <Plus size={16} /> Kolumn
                </button>
              )}
            </div>
          </div>
          <div className="planning-calendar-tools">
            <div>
              {months.map((m, i) => (
                <button key={m} onClick={() => jumpTo(year + '-' + String(i + 1).padStart(2, '0') + '-01')}>
                  {m}
                </button>
              ))}
            </div>
            <div>
              <button
                aria-label="Föregående år"
                disabled={year <= 2020}
                onClick={() => void act(async () => setYear(y => y - 1))}
              >
                <ChevronLeft size={17} />
              </button>
              <strong>{year}</strong>
              <button
                aria-label="Nästa år"
                disabled={year >= 2099}
                onClick={() => void act(async () => setYear(y => y + 1))}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </>
      )}
      {error && (
        <p className="formerror" role="alert">
          {error}
        </p>
      )}
      {!loaded && !error ? (
        <p>Läser in planeringen…</p>
      ) : (
        <div className="planning-scroll" ref={scroll}>
          <table className="planning-table" style={{ width: compact ? '100%' : widths.total, minWidth: widths.total }}>
            <colgroup>
              <col className="planning-date-col" />
              {shownColumns.map(c =>
                c.kind === 'person' ? (
                  <Fragment key={c.id}>
                    <col
                      className="planning-tour-col"
                      data-width-key={tourWidthKey(c.id)}
                      style={{ width: widths.width(tourWidthKey(c.id)) }}
                    />
                    <col
                      className="planning-task-col"
                      data-width-key={taskWidthKey(c.id)}
                      style={{ width: compact ? 'auto' : widths.width(taskWidthKey(c.id)) }}
                    />
                  </Fragment>
                ) : (
                  <col
                    key={c.id}
                    className="planning-shared-col"
                    data-width-key={c.id}
                    style={{ width: widths.width(c.id) }}
                  />
                ),
              )}
            </colgroup>
            <thead>
              <tr>
                <th rowSpan={2} className="planning-date">
                  Datum
                </th>
                {shownColumns.map(c => (
                  <th
                    key={c.id}
                    data-layout-column={c.id}
                    colSpan={c.kind === 'person' ? 2 : 1}
                    rowSpan={c.kind === 'shared' ? 2 : 1}
                  >
                    <div className="planning-colhead">
                      {arranging && (
                        <button
                          type="button"
                          className="planning-grip"
                          aria-label={'Flytta ' + c.title}
                          title="Dra eller använd vänster och höger pil"
                          onPointerDown={event => {
                            if (event.button !== 0) return;
                            dragged.current = c.id;
                            event.currentTarget.setPointerCapture(event.pointerId);
                          }}
                          onPointerCancel={() => {
                            dragged.current = null;
                          }}
                          onPointerUp={event => {
                            const id = dragged.current;
                            dragged.current = null;
                            const target = document
                              .elementFromPoint(event.clientX, event.clientY)
                              ?.closest<HTMLElement>('[data-layout-column]')?.dataset.layoutColumn;
                            if (id && target) moveColumn(id, target);
                          }}
                          onKeyDown={event => {
                            const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
                            if (!direction) return;
                            event.preventDefault();
                            const target = shownColumns[shownColumns.indexOf(c) + direction];
                            if (target) moveColumn(c.id, target.id);
                          }}
                        >
                          <GripVertical size={15} />
                        </button>
                      )}
                      <span title={c.title}>{c.title}</span>
                      {c.kind === 'shared' && canEdit && (
                        <div>
                          <button
                            aria-label={'Hantera ' + c.title}
                            disabled={!canEdit}
                            onClick={() => setMenu(menu === c.id ? null : c.id)}
                          >
                            <MoreHorizontal size={15} />
                          </button>
                          {menu === c.id && (
                            <div className="planning-column-menu">
                              <button
                                onClick={() => {
                                  setMenu(null);
                                  setRename({ column: c, title: c.title });
                                }}
                              >
                                <Pencil size={14} /> Byt namn
                              </button>
                              <button
                                onClick={() => {
                                  setMenu(null);
                                  setRename({ title: '' });
                                }}
                              >
                                <Plus size={14} /> Lägg till kolumn
                              </button>
                              <button
                                className="deleteicon"
                                onClick={() => {
                                  setMenu(null);
                                  if (
                                    confirm(
                                      'Ta bort kolumnen ”' + c.title + '”? Dess innehåll döljs och åtgärden loggas.',
                                    )
                                  )
                                    void act(() =>
                                      panelRequest('/api/planning', 'POST', {
                                        action: 'delete-column',
                                        id: c.id,
                                        revision: c.revision,
                                      }),
                                    );
                                }}
                              >
                                <Trash2 size={14} /> Ta bort
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {c.kind === 'shared' && widths.handle(c.id, c.title)}
                  </th>
                ))}
              </tr>
              <tr>
                {shownColumns
                  .filter(c => c.kind === 'person')
                  .map(c => (
                    <Fragment key={c.id}>
                      <th key={c.id + 'tour'} style={{ position: 'relative' }}>
                        Tur{widths.handle(tourWidthKey(c.id), c.title + ' · Tur')}
                      </th>
                      <th key={c.id + 'task'} style={{ position: 'relative' }}>
                        Uppgift{widths.handle(taskWidthKey(c.id), c.title + ' · Uppgift')}
                      </th>
                    </Fragment>
                  ))}
              </tr>
            </thead>
            <tbody
              onFocusCapture={event => {
                const day = (event.target as HTMLElement).closest<HTMLElement>('tr[data-day]')?.dataset.day;
                if (day) grid.setFocusedDay(day);
              }}
              onBlurCapture={event => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) grid.setFocusedDay(null);
              }}
            >
              {grid.indexes.map((i, slot) => {
                const day = compactDays[i],
                  previous = slot ? grid.indexes[slot - 1] + 1 : 0;
                const isToday = day === today,
                  week = isoWeek(day),
                  newWeek = i === 0 || isoWeek(compactDays[i - 1]) !== week,
                  newList =
                    data.periods.some(p => p.startDate === day && p.listChange !== false) &&
                    data.periods.some(p => p.startDate < day);
                return (
                  <Fragment key={day}>
                    {spacer(day + '-gap', grid.offsets[i] - grid.offsets[previous])}
                    <tr
                      data-day={day}
                      className={
                        (isToday ? 'planning-today ' : '') +
                        (newWeek ? 'planning-week-start ' : '') +
                        (newList ? 'planning-new-list ' : '') +
                        (!compact && +day.slice(0, 4) !== year ? 'planning-outside-year' : '')
                      }
                    >
                      <th className="planning-date">
                        {newList && <span className="planning-list-marker">Ny turlista</span>}
                        {newWeek && <small>v. {week}</small>}
                        <span>{dateLabel(day)}</span>
                        {((!compact && +day.slice(0, 4) !== year) ||
                          (compact && (i === 0 || day.slice(0, 4) !== compactDays[i - 1]?.slice(0, 4)))) && (
                          <small className="planning-year-label">{day.slice(0, 4)}</small>
                        )}
                      </th>
                      {shownColumns.map(c => {
                        if (c.kind === 'shared')
                          return (
                            <PlanningTextCell
                              key={c.id}
                              session={session}
                              day={day}
                              column={c}
                              field="shared"
                              {...proposalProps(day, c, 'shared')}
                              data={data}
                              cells={cells}
                              canEdit={canEdit}
                            />
                          );
                        return (
                          <Fragment key={c.id}>
                            <PlanningTourCell
                              {...proposalProps(day, c, 'tour')}
                              session={session}
                              day={day}
                              column={c}
                              data={data}
                              cells={cells}
                              canEdit={canEdit}
                            />
                            <PlanningTextCell
                              key={c.id + 'task'}
                              session={session}
                              day={day}
                              column={c}
                              field="task"
                              {...proposalProps(day, c, 'task')}
                              data={data}
                              cells={cells}
                              canEdit={canEdit}
                            />
                          </Fragment>
                        );
                      })}
                    </tr>
                  </Fragment>
                );
              })}
              {spacer('end-gap', grid.offsets[compactDays.length] - grid.offsets[(grid.indexes.at(-1) ?? -1) + 1])}
            </tbody>
          </table>
          {!shownColumns.length && <div className="empty">Ingen schemarad finns för ditt konto ännu.</div>}
        </div>
      )}

      {operationalOpen && (
        <OperationalPasses year={year} admin={admin && !user.previewRole} onClose={() => setOperationalOpen(false)} />
      )}
      {review && (
        <SuggestionReview
          items={review}
          data={data}
          canEdit={canEdit}
          userEmail={user.previewRole ? undefined : user.email}
          onWithdraw={
            user.previewRole
              ? undefined
              : async s => {
                  await flushPlanning();
                  await panelRequest('/api/planning', 'POST', { action: 'withdraw', id: s.id });
                  setReview(old => old?.filter(v => v.id !== s.id) || null);
                  await reload();
                }
          }
          onClose={() => setReview(null)}
          onAct={async (s, decision) => {
            await flushPlanning();
            const result = await panelRequest('/api/planning', 'POST', { action: 'review', id: s.id, decision });
            applyPlanningResult(session, result);
            await reload();
            setReview(old => old?.filter(v => v.id !== s.id) || null);
          }}
        />
      )}
      {rename && (
        <div className="modalback">
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Planeringskolumn"
            onSubmit={e => {
              e.preventDefault();
              void act(async () => {
                await panelRequest('/api/planning', 'POST', {
                  action: 'column',
                  id: rename.column?.id,
                  revision: rename.column?.revision,
                  title: rename.title,
                });
                setRename(null);
              });
            }}
          >
            <h2>{rename.column ? 'Byt namn' : 'Ny kolumn'}</h2>
            <label>
              Namn
              <input
                autoFocus
                required
                maxLength={80}
                value={rename.title}
                onChange={e => setRename({ ...rename, title: e.target.value })}
              />
            </label>
            <div className="modalactions">
              <button className="cancel-button" type="button" onClick={() => setRename(null)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy}>
                Spara
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
