'use client';
import { activeInterval } from './client-activity';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { Check, ChevronLeft, ChevronRight, LockKeyhole, UnlockKeyhole, Plus } from 'lucide-react';
import { ScheduleNight, patternNight, scheduleNight } from './grundschema-night';
import { TourText } from './tour-text';
import { panelRequest } from './panel-types';
import { useRefreshCurrent } from './refresh-current';
import {
  addDays,
  scheduleGroupsForView,
  defaultScheduleConfig,
  initials,
  isoWeek,
  months,
  placementTour,
  tourLabel,
  tourStyle,
  weekdays,
  yearDays,
  type ScheduleData,
  type ScheduleGroup,
} from './grundschema-types';
type User = { email: string; name: string; role?: string; previewRole?: string | null };
const empty: ScheduleData = { groups: [], users: [], wishes: [], assignments: [] };

function Avatar({ name, rank }: { name: string; rank?: number }) {
  return (
    <span
      className="gs-avatar"
      title={name + (rank ? ' · önskemål ' + rank : '')}
      aria-label={name + (rank ? ' · önskemål ' + rank : '')}
    >
      {initials(name)}
      {rank && <small>{rank}</small>}
    </span>
  );
}
/** Measure rendered text, including the active font/text size, so all seven tour columns share one snug width. */
function useTourWidth(group: ScheduleGroup) {
  const measure = useRef<HTMLDivElement>(null),
    [width, setWidth] = useState<number>();
  const labels = useMemo(
    () =>
      Array.from(
        new Set([
          ...weekdays,
          ...group.config.tours.map(t => t.code),
          ...group.config.pattern.flat().map(v => tourLabel(group.config, v)),
        ]),
      ),
    [group.config],
  );
  useEffect(() => {
    const el = measure.current;
    if (!el) return;
    let alive = true;
    const update = () => {
      if (alive)
        setWidth(Math.ceil(Math.max(0, ...Array.from(el.children).map(c => c.getBoundingClientRect().width))) + 16);
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    update();
    void document.fonts?.ready.then(update);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [labels]);
  return { measure, width, labels };
}
function Pattern({ group }: { group: ScheduleGroup }) {
  const { measure, width, labels } = useTourWidth(group);
  return (
    <section
      className="gs-card gs-pattern-card"
      aria-label={'Grundschema ' + group.name}
      style={width ? ({ '--gs-tour-width': width + 'px' } as CSSProperties) : undefined}
    >
      <h3>{group.name}</h3>
      <div className="gs-tour-measure" ref={measure} aria-hidden="true">
        {labels.map(v => (
          <span key={v}>{v || '–'}</span>
        ))}
      </div>
      <div className="gs-scroll">
        <table className="gs-pattern gs-pattern-preview">
          <colgroup>
            <col className="gs-pattern-number" />
            {weekdays.map(d => (
              <col key={d} className="gs-pattern-tour" />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th>Rad</th>
              {weekdays.map(d => (
                <th key={d}>{d}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {group.config.pattern.map((row, i) => (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                {row.map((code, di) => (
                  <td key={di} style={tourStyle(group.config, code)}>
                    <TourText>{tourLabel(group.config, code) || '–'}</TourText>
                    {<ScheduleNight night={patternNight(group.config, i, di)} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
export default function ScheduleOverview({
  user,
  renderEditor,
}: {
  user: User;
  renderEditor: (id?: string) => ReactNode;
}) {
  const [data, setData] = useState<ScheduleData>(empty),
    [loaded, setLoaded] = useState(false),
    [view, setView] = useState<'current' | 'proposals' | 'tours'>('current'),
    [editorId, setEditorId] = useState<string>(),
    [error, setError] = useState(''),
    [newGroup, setNewGroup] = useState(false),
    [name, setName] = useState(''),
    [year, setYear] = useState(new Date().getFullYear() + 1),
    [busy, setBusy] = useState(false);
  const mounted = useRef(true),
    admin = user.role === 'Administratör';
  const reload = useCallback(async () => {
    const r = await panelRequest('/api/grundschema');
    if (mounted.current) {
      setData(r);
      setLoaded(true);
      setError('');
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void reload().catch(e => setError(e.message));
    return () => {
      mounted.current = false;
    };
  }, [reload, view, user.email]);
  useEffect(() => {
    if (view === 'tours') return;
    const timer = activeInterval(() => reload().catch(() => {}), 60000);
    return () => timer();
  }, [reload, view]);
  useRefreshCurrent(async () => {
    await reload();
  });
  async function create() {
    setBusy(true);
    setError('');
    try {
      const config = defaultScheduleConfig(year);
      let first = year + '-01-01';
      while (new Date(first + 'T12:00:00Z').getUTCDay() !== 1) first = addDays(first, 1);
      config.startDate = first;
      const r = await panelRequest('/api/grundschema', 'POST', { action: 'create', name, config });
      await reload();
      try {
        sessionStorage.removeItem('tc-grundschema-draft:' + user.email);
      } catch {}
      setEditorId(r.id);
      setNewGroup(false);
      setView('tours');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const groups = view === 'tours' ? [] : scheduleGroupsForView(data.groups, view);
  return (
    <div className="grundschema gs-overview">
      <div className="pagehead">
        <h1>Grundschema</h1>
        {admin && (
          <button
            className="primary"
            disabled={!!user.previewRole || busy}
            onClick={() => {
              try {
                const pending = JSON.parse(sessionStorage.getItem('tc-grundschema-draft:' + user.email) || 'null');
                if (pending?.configDirty && !confirm('Du har osparade ändringar. Lämna dem och skapa en ny grupp?'))
                  return;
              } catch {}
              setName('');
              setNewGroup(true);
            }}
          >
            <Plus size={17} /> Ny grupp
          </button>
        )}
      </div>
      <nav className="categorytabs gs-tabs gs-main-tabs" aria-label="Grundschema">
        <button
          className={view === 'current' ? 'active' : ''}
          aria-pressed={view === 'current'}
          onClick={() => setView('current')}
        >
          Nuvarande schema
        </button>
        <button
          className={view === 'proposals' ? 'active' : ''}
          aria-pressed={view === 'proposals'}
          onClick={() => setView('proposals')}
        >
          Schemaförslag
        </button>
        {admin && (
          <button
            className={view === 'tours' ? 'active' : ''}
            aria-pressed={view === 'tours'}
            onClick={() => setView('tours')}
          >
            Turlista
          </button>
        )}
      </nav>
      {error && (
        <p className="formerror" role="alert">
          {error}
        </p>
      )}
      {view === 'tours' && admin ? (
        renderEditor(editorId)
      ) : !loaded ? (
        <p>Läser grundschema…</p>
      ) : !groups.length ? (
        <div className="empty">{view === 'current' ? 'Inget aktivt schema.' : 'Inga synliga schemaförslag.'}</div>
      ) : (
        <>
          <h2 className="gs-division-title">Inplacering</h2>
          <div className="gs-placements">
            {groups.map(group => (
              <Placement key={user.email + ':' + group.id} user={user} group={group} data={data} reload={reload} />
            ))}
          </div>
          <h2 className="gs-division-title">Grundschema</h2>
          <div className="gs-pattern-grid">
            {groups.map(group => (
              <Pattern key={group.id} group={group} />
            ))}
          </div>
        </>
      )}
      {newGroup && (
        <div className="modalback">
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Ny schemagrupp"
            onSubmit={e => {
              e.preventDefault();
              void create();
            }}
          >
            <h2>Ny grupp</h2>
            <label>
              Namn
              <input autoFocus required maxLength={120} value={name} onChange={e => setName(e.target.value)} />
            </label>
            <label>
              År
              <input
                type="number"
                required
                min={2020}
                max={2100}
                value={year}
                onChange={e => setYear(Number(e.target.value))}
              />
            </label>
            <div className="modalactions">
              <button className="cancel-button" type="button" onClick={() => setNewGroup(false)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy || !!user.previewRole}>
                Skapa grupp
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
function Placement({
  user,
  group,
  data,
  reload,
}: {
  user: User;
  group: ScheduleGroup;
  data: ScheduleData;
  reload: () => Promise<void>;
}) {
  const groupId = group.id,
    admin = user.role === 'Administratör',
    readonly = !!user.previewRole,
    configDirty = false,
    table = useRef<HTMLDivElement>(null),
    savedWish = data.wishes.find(w => w.groupId === groupId && w.userEmail === user.email),
    storageKey = 'tc-schema-wishes:' + user.email + ':' + groupId;
  const [ranks, setRanks] = useState<number[]>(savedWish?.rows || []),
    [wishRevision, setWishRevision] = useState(savedWish?.revision || 0),
    [dirtyWishes, setDirtyWishes] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [month, setMonth] = useState(0),
    [displayedYear, setViewYear] = useState(group.config.year),
    [assigning, setAssigning] = useState<number | null>(null),
    [person, setPerson] = useState('');
  const canWish = !group.active && group.wishesOpen && group.visible && !readonly;
  useEffect(() => {
    if (!dirtyWishes) {
      setRanks(savedWish?.rows || []);
      setWishRevision(savedWish?.revision || 0);
    }
  }, [savedWish?.revision, dirtyWishes]);
  useEffect(() => {
    try {
      const cached = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (cached) {
        setRanks(cached.rows);
        setWishRevision(cached.revision);
        setDirtyWishes(true);
      }
    } catch {}
  }, [storageKey]);
  useEffect(() => {
    if (dirtyWishes)
      try {
        sessionStorage.setItem(storageKey, JSON.stringify({ rows: ranks, revision: wishRevision }));
      } catch {}
  }, [storageKey, ranks, wishRevision, dirtyWishes]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyWishes) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyWishes]);
  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await reload();
      try {
        sessionStorage.removeItem(storageKey);
      } catch {}
      setDirtyWishes(false);
      setMessage('Sparat.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const mutate = (body: object) =>
    panelRequest('/api/grundschema', 'POST', { id: groupId, revision: group.revision, ...body });
  function wish(row: number) {
    setRanks(rows => (rows.includes(row) ? rows.filter(n => n !== row) : [...rows, row]));
    setDirtyWishes(true);
    setMessage('');
  }
  function wishers(row: number) {
    return data.wishes
      .filter(w => w.groupId === groupId && w.userEmail !== user.email && w.rows.includes(row))
      .map(w => ({ email: w.userEmail, rank: w.rows.indexOf(row) + 1 }))
      .concat(ranks.includes(row) ? [{ email: user.email, rank: ranks.indexOf(row) + 1 }] : [])
      .sort((a, b) => a.rank - b.rank || a.email.localeCompare(b.email));
  }
  function jump(m: number) {
    setMonth(m);
    table.current?.querySelector<HTMLElement>(`[data-month="${m}"]`)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'start',
    });
  }
  const { days, weeks } = useMemo(() => {
    const days = yearDays(displayedYear),
      weeks: { label: number; start: number; count: number }[] = [];
    for (const [index, day] of days.entries()) {
      const label = isoWeek(day);
      if (!weeks.length || weeks.at(-1)!.label !== label) weeks.push({ label, start: index, count: 1 });
      else weeks.at(-1)!.count++;
    }
    return { days, weeks };
  }, [displayedYear]);
  useEffect(() => {
    if (table.current) {
      table.current.scrollLeft = 0;
      const day = table.current.querySelector<HTMLElement>(`[data-month="${month}"]`);
      if (month && day) day.scrollIntoView({ block: 'nearest', inline: 'start' });
    }
  }, [displayedYear]);
  return (
    <div className="gs-placement" aria-label={'Inplacering ' + group.name}>
      <section className="gs-card">
        <div className="gs-table-heading">
          <h3>{group.name}</h3>
          <nav className="gs-months" aria-label="Månad">
            {months.map((m, i) => (
              <button
                key={m}
                className={month === i ? 'active' : ''}
                aria-pressed={month === i}
                onClick={() => jump(i)}
              >
                {m}
              </button>
            ))}
          </nav>
          <span className="gs-year">
            <button
              aria-label="Föregående år"
              disabled={displayedYear <= 2020}
              onClick={() => setViewYear(displayedYear - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            {displayedYear}
            <button
              aria-label="Nästa år"
              disabled={displayedYear >= 2100}
              onClick={() => setViewYear(displayedYear + 1)}
            >
              <ChevronRight size={16} />
            </button>
          </span>
        </div>
        <div
          className={'gs-scroll ' + (canWish ? 'with-wishes' : '')}
          ref={table}
          tabIndex={0}
          aria-label="Hela årets inplacering, rulla i sidled"
        >
          <table className="gs-calendar">
            <thead>
              <tr>
                {canWish && (
                  <th rowSpan={2} className="gs-fixed gs-wish-col">
                    Önskad
                    <br />
                    rad
                  </th>
                )}
                <th rowSpan={2} className="gs-fixed gs-row-col">
                  Rad
                </th>
                <th rowSpan={2} className="gs-fixed gs-person-col">
                  Instruktör
                </th>
                {weeks.map(w => (
                  <th key={w.start} colSpan={w.count}>
                    Vecka {w.label}
                  </th>
                ))}
              </tr>
              <tr>
                {days.map(day => {
                  const d = new Date(day + 'T12:00:00Z');
                  return (
                    <th key={day} data-month={d.getUTCDate() === 1 ? d.getUTCMonth() : undefined}>
                      <time dateTime={day}>
                        {d.getUTCDate()}/{d.getUTCMonth() + 1}
                      </time>
                      <small>{weekdays[(d.getUTCDay() + 6) % 7]}</small>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {group.config.pattern.map((_, i) => {
                const row = i + 1,
                  assigned = data.assignments.find(a => a.groupId === groupId && a.row === row),
                  name = data.users.find(u => u.email === assigned?.userEmail)?.name || 'Tidigare användare',
                  rank = ranks.indexOf(row) + 1;
                return (
                  <tr key={row} className={canWish && rank ? 'gs-selected' : ''}>
                    {canWish && (
                      <td className="gs-fixed gs-wish-col">
                        <label>
                          <input
                            type="checkbox"
                            aria-label={'Önska rad ' + row}
                            checked={!!rank}
                            disabled={busy}
                            onChange={() => wish(row)}
                          />
                          {!!rank && <span className="gs-rank">{rank}</span>}
                        </label>
                      </td>
                    )}
                    <th scope="row" className="gs-fixed gs-row-col">
                      {row}
                    </th>
                    <td className="gs-fixed gs-person-col">
                      <div className="gs-persons">
                        {group.wishesOpen && !group.active ? (
                          wishers(row).map(p => (
                            <Avatar
                              key={p.email}
                              name={data.users.find(u => u.email === p.email)?.name || 'Tidigare användare'}
                              rank={p.rank}
                            />
                          ))
                        ) : assigned ? (
                          <span className="gs-assigned">
                            <Avatar name={name} />
                            <span>{name}</span>
                            {assigned.locked && <LockKeyhole size={12} aria-label="Tilldelningen är låst" />}
                          </span>
                        ) : null}
                        {admin && (
                          <button
                            disabled={readonly || busy || configDirty || dirtyWishes}
                            className="gs-assign"
                            aria-label={'Hantera rad ' + row}
                            onClick={() => {
                              setAssigning(row);
                              setPerson(assigned?.userEmail || '');
                            }}
                          >
                            {assigned?.locked ? <LockKeyhole size={14} /> : <Plus size={14} />}
                          </button>
                        )}
                      </div>
                    </td>
                    {days.map(day => {
                      const code = placementTour(group.config, row, day);
                      return (
                        <td
                          key={day}
                          style={tourStyle(group.config, code)}
                          title={day + ' · ' + tourLabel(group.config, code)}
                        >
                          <span className="gs-tour-label">{tourLabel(group.config, code)}</span>
                          <ScheduleNight
                            night={scheduleNight(
                              group.config,
                              code,
                              placementTour(group.config, row, addDays(day, -1)),
                              placementTour(group.config, row, addDays(day, 1)),
                              placementTour(group.config, row, addDays(day, -2)),
                            )}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {dirtyWishes && !canWish && (
          <p className="formerror" role="alert">
            Önskemålen är stängda för den här gruppen. Dina osparade val kan inte skickas.{' '}
            <button onClick={() => void act(() => Promise.resolve())}>Läs in sparade val</button>
          </p>
        )}
        {canWish && (
          <div className="gs-wish-footer">
            <div>
              <small>Bocka i raderna i den ordning du önskar dem.</small>
              <div className="gs-priorities" aria-live="polite">
                {ranks.length ? (
                  ranks.map((r, i) => (
                    <span key={r}>
                      {i + 1}. Rad {r}
                    </span>
                  ))
                ) : (
                  <span>Inga önskemål valda.</span>
                )}
              </div>
            </div>
            <button
              className="primary"
              disabled={busy || !dirtyWishes}
              onClick={() =>
                void act(() =>
                  panelRequest('/api/grundschema', 'POST', {
                    id: groupId,
                    action: 'wish',
                    rows: ranks,
                    revision: wishRevision,
                  }),
                )
              }
            >
              <Check size={16} /> Spara önskemål
            </button>
          </div>
        )}
      </section>{' '}
      {error && (
        <p className="formerror" role="alert">
          {error}
          <button
            disabled={busy}
            onClick={() => {
              if (!dirtyWishes || confirm('Kasta osparade önskemål och läsa in de sparade?'))
                void act(() => Promise.resolve());
            }}
          >
            Läs in igen
          </button>
        </p>
      )}
      {message && (
        <p className="gs-message" role="status">
          {message}
        </p>
      )}
      {assigning !== null && group && (
        <div className="modalback">
          <div className="modal" role="dialog" aria-modal="true" aria-label={'Tilldela rad ' + assigning}>
            <h2>Rad {assigning}</h2>
            <div className="gs-candidates">
              {wishers(assigning).map(p => (
                <button key={p.email} disabled={readonly || busy} onClick={() => setPerson(p.email)}>
                  <Avatar
                    name={data.users.find(u => u.email === p.email)?.name || 'Tidigare användare'}
                    rank={p.rank}
                  />
                  {data.users.find(u => u.email === p.email)?.name}
                </button>
              ))}
            </div>
            {data.assignments.find(a => a.groupId === groupId && a.row === assigning)?.locked ? (
              <>
                <p>Tilldelningen är låst.</p>
                <button
                  disabled={readonly || busy}
                  onClick={() =>
                    void act(async () => {
                      await mutate({ action: 'assign', row: assigning, unlock: true });
                      setAssigning(null);
                    })
                  }
                >
                  <UnlockKeyhole size={16} /> Lås upp raden
                </button>
              </>
            ) : (
              <>
                <label>
                  Instruktör
                  <select value={person} onChange={e => setPerson(e.target.value)}>
                    <option value="">Ingen tilldelad</option>
                    {data.users.map(u => (
                      <option value={u.email} key={u.email}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary"
                  disabled={readonly || busy}
                  onClick={() =>
                    void act(async () => {
                      await mutate({ action: 'assign', row: assigning, userEmail: person });
                      setAssigning(null);
                    })
                  }
                >
                  <LockKeyhole size={16} /> {person ? 'Tilldela och lås' : 'Ta bort tilldelning'}
                </button>
              </>
            )}
            <button onClick={() => setAssigning(null)}>Stäng</button>
            {error && (
              <p className="formerror" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      )}{' '}
    </div>
  );
}
