'use client';

import { ScheduleNight, patternNight, scheduleNight } from './grundschema-night';
import { TourText, TourNameInput } from './tour-text';
import { useLiveSort } from './use-live-sort';
import { SortAction } from './sort-action';
import ScheduleOverview from './grundschema-overview';
import { useRefreshCurrent } from './refresh-current';
import PlanningTourPicker from './planning-tour-picker';
import { useEffect, useRef, useState } from 'react';
import { Check, Plus, Trash2, GripVertical } from 'lucide-react';
import { panelRequest } from './panel-types';
import {
  addDays,
  moveScheduleTours,
  membershipFor,
  findTour,
  tourValue,
  tourKey,
  tourLabel,
  normalizeScheduleConfig,
  copyScheduleTours,
  duration,
  passMinutes,
  scheduleTour,
  stockholmToday,
  tourPeriod,
  tourStyle,
  weekdays,
  type ScheduleConfig,
  type ScheduleData,
  type ScheduleGroup,
  type ScheduleTour,
} from './grundschema-types';
function clearDraft(email: string) {
  try {
    sessionStorage.removeItem('tc-grundschema-draft:' + email);
  } catch {}
}
const empty: ScheduleData = { groups: [], users: [], wishes: [], assignments: [] };
export function GrundschemaPreview({ user }: { user: { email: string } }) {
  useRefreshCurrent(async () => {
    const next = await panelRequest('/api/grundschema');
    setData(next);
    setToday(stockholmToday());
  });
  const [data, setData] = useState<ScheduleData | null>(null),
    [error, setError] = useState(''),
    [today, setToday] = useState(stockholmToday()),
    [cellWidth, setCellWidth] = useState(60),
    [width, setWidth] = useState(0),
    [strips, setStrips] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      panelRequest('/api/grundschema')
        .then(r => {
          if (active) {
            setData(r);
            setError('');
            setToday(stockholmToday());
          }
        })
        .catch(e => {
          if (active) setError(e.message);
        });
    void load();
    return () => {
      active = false;
    };
  }, [user.email]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const grid = el.closest('.panel-grid');
      const full = grid?.getBoundingClientRect().width || el.getBoundingClientRect().width;
      setCellWidth(Math.max(38, (full - 38) / 14));
      setWidth(el.clientWidth);
      setStrips(Math.max(1, Math.floor(((el.parentElement?.clientHeight || 140) - 30) / 84)));
    });
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    if (el.closest('.panel-grid')) observer.observe(el.closest('.panel-grid')!);
    return () => observer.disconnect();
  }, []);
  const ownMembership = data?.memberships ? membershipFor(data.memberships, user.email, today) : undefined,
    group = ownMembership
      ? data?.groups.find(g => g.id === ownMembership.groupId)
      : data?.memberships
        ? undefined
        : data?.groups.find(g => g.active),
    own = ownMembership || data?.assignments.find(a => a.groupId === group?.id && a.userEmail === user.email);
  const count = Math.max(1, Math.floor((width + 0.5) / cellWidth));
  const first = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const days = Array.from({ length: count * strips }, (_, i) => addDays(first, i));
  return (
    <div ref={box} className="gs-preview">
      {error ? (
        <span className="gs-muted" role="alert">
          {error}
        </span>
      ) : !data ? (
        <span className="gs-muted">Läser schema…</span>
      ) : !group ? (
        <span className="gs-muted">Inget aktivt schema.</span>
      ) : !own ? (
        <span className="gs-muted">Du har ingen tilldelad schemarad.</span>
      ) : (
        <div className="gs-own-days" style={{ gridTemplateColumns: `repeat(${count},${cellWidth}px)` }}>
          {days.map(day => {
            const d = new Date(day + 'T12:00:00Z'),
              membership = data.memberships ? membershipFor(data.memberships, user.email, day) : own,
              dayGroup = membership ? data.groups.find(g => g.id === membership.groupId) : undefined,
              config = dayGroup?.config || group.config,
              code =
                membership && (!config.validUntil || day <= config.validUntil)
                  ? scheduleTour(config, membership.row, day)
                  : '';
            const at = (offset: number) => {
              const date = addDays(day, offset),
                entry = data.memberships ? membershipFor(data.memberships, user.email, date) : own;
              const groupForDate = entry ? data.groups.find(g => g.id === entry.groupId) : undefined;
              return entry && groupForDate?.id === dayGroup?.id && (!config.validUntil || date <= config.validUntil)
                ? scheduleTour(config, entry.row, date)
                : '';
            };
            return (
              <div key={day} className={'gs-own-day ' + (day === today ? 'is-today' : '')}>
                <span>{weekdays[(d.getUTCDay() + 6) % 7]}</span>
                <time dateTime={day}>
                  {d.getUTCDate()}/{d.getUTCMonth() + 1}
                </time>
                <div className="gs-own-tour" style={tourStyle(config, code)}>
                  <TourText>{tourLabel(config, code) || '–'}</TourText>
                  <ScheduleNight night={scheduleNight(config, code, at(-1), at(1), at(-2))} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
function ScheduleEditor({
  user,
  initialGroupId,
}: {
  initialGroupId?: string;
  user: { email: string; name: string; role?: string; previewRole?: string | null };
}) {
  const [data, setData] = useState<ScheduleData>(empty),
    [loaded, setLoaded] = useState(false),
    [groupId, setGroupId] = useState(''),
    [draft, setDraft] = useState<ScheduleGroup | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [configDirty, setConfigDirty] = useState(false),
    [copyFrom, setCopyFrom] = useState(''),
    [sortingTours, setSortingTours] = useState(false);
  const admin = user.role === 'Administratör',
    readonly = !!user.previewRole,
    alive = useRef(true),
    dirtyRef = useRef(false);
  dirtyRef.current = configDirty;
  const tourSort = useLiveSort(
    (_group, from, to) => {
      setDraft(previous =>
        previous
          ? { ...previous, config: { ...previous.config, tours: moveScheduleTours(previous.config.tours, from, to) } }
          : previous,
      );
      setConfigDirty(true);
    },
    false,
    true,
  );
  function finishTourSort() {
    tourSort.finish();
    setSortingTours(false);
  }
  const group = data.groups.find(g => g.id === groupId);
  async function reload(prefer?: string) {
    finishTourSort();
    const r: ScheduleData = await panelRequest('/api/grundschema');
    if (!alive.current) return;
    setData(r);
    setLoaded(true);
    prefer = prefer || (!groupId ? initialGroupId : undefined);
    const id =
      prefer && r.groups.some(g => g.id === prefer)
        ? prefer
        : groupId && r.groups.some(g => g.id === groupId)
          ? groupId
          : r.groups.find(g => g.active)?.id || r.groups[0]?.id || '';
    setGroupId(id);
    const next = r.groups.find(g => g.id === id);
    setDraft(next ? { ...structuredClone(next), config: normalizeScheduleConfig(next.config) } : null);
    setConfigDirty(false);
  }
  useEffect(() => {
    alive.current = true;
    void reload().catch(e => setError(e.message));
    return () => {
      alive.current = false;
    };
  }, [user.email]);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      const cached = JSON.parse(sessionStorage.getItem('tc-grundschema-draft:' + user.email) || 'null');
      if (cached?.configDirty && cached.draft) {
        setGroupId(cached.groupId);
        setDraft({ ...cached.draft, config: normalizeScheduleConfig(cached.draft.config) });
        setConfigDirty(true);
      }
    } catch {}
  }, [loaded, user.email]);
  useEffect(() => {
    if (!loaded) return;
    try {
      if (configDirty)
        sessionStorage.setItem('tc-grundschema-draft:' + user.email, JSON.stringify({ groupId, draft, configDirty }));
      else clearDraft(user.email);
    } catch {}
  }, [loaded, groupId, draft, configDirty, user.email]);
  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      clearDraft(user.email);
      await reload();
      setMessage('Sparat.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const leave = (e: Event) => {
      if (dirtyRef.current && !confirm('Du har osparade ändringar i Grundschema. Vill du lämna utan att spara?'))
        e.preventDefault();
    };
    window.addEventListener('tc-before-module-leave', leave);
    return () => window.removeEventListener('tc-before-module-leave', leave);
  }, []);
  useRefreshCurrent(async () => {
    if (dirtyRef.current) throw Error('Spara ändringarna i Grundschema före uppdatering.');
    await reload();
  });
  function select(id: string) {
    if (dirtyRef.current && !confirm('Du har osparade ändringar. Vill du lämna dem och byta schema?')) return;
    finishTourSort();
    const g = data.groups.find(g => g.id === id);
    setGroupId(id);
    setDraft(g ? { ...structuredClone(g), config: normalizeScheduleConfig(g.config) } : null);
    setConfigDirty(false);
    setMessage('');
    setError('');
  }
  function patch(config: Partial<ScheduleConfig>) {
    setDraft(g => (g ? { ...g, config: { ...g.config, ...config } } : g));
    setConfigDirty(true);
  }
  function tourChange(index: number, value: ScheduleTour) {
    patch({ tours: draft!.config.tours.map((t, i) => (i === index ? value : t)) });
  }
  const mutate = (body: object) =>
    panelRequest('/api/grundschema', 'POST', { id: groupId, revision: group?.revision, ...body });
  return (
    <div className="grundschema gs-editor">
      <h1 className="mobile-module-title">Grundschema</h1>
      {tourSort.overlay}
      {error && (
        <div className="formerror" role="alert">
          {error}
          <button
            disabled={busy}
            onClick={() => {
              if (!dirtyRef.current || confirm('Läs in det sparade schemat och kasta dina osparade ändringar?'))
                void act(() => Promise.resolve());
            }}
          >
            Läs in igen
          </button>
        </div>
      )}
      {message && (
        <p className="gs-message" role="status">
          <Check size={16} />
          {message}
        </p>
      )}
      {!loaded ? (
        <p>Läser grundschema…</p>
      ) : (
        <>
          <div className="gs-groupbar">
            <label className="gs-sr" htmlFor="gs-group">
              Schemagrupp
            </label>
            <select id="gs-group" value={groupId} onChange={e => select(e.target.value)}>
              {data.groups.map(g => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {g.active ? ' · Aktivt' : ''}
                </option>
              ))}
            </select>
            {group?.wishesOpen && !group.active && (
              <span className="gs-status">
                <i />
                Önskemål öppna
              </span>
            )}
            {admin && group && (
              <>
                <button
                  disabled={readonly || busy}
                  className="gs-delete"
                  onClick={() => {
                    if (confirm('Ta bort gruppen ”' + group.name + '” med alla önskemål och tilldelningar?'))
                      void act(() => mutate({ action: 'delete' }));
                  }}
                >
                  <Trash2 size={16} /> Ta bort grupp
                </button>
              </>
            )}
          </div>

          {!group ? (
            <div className="empty">
              {admin ? 'Lägg till en grupp för att skapa ett grundschema.' : 'Inga scheman är publicerade ännu.'}
            </div>
          ) : (
            draft && (
              <form
                className="gs-admin"
                onSubmit={e => {
                  e.preventDefault();
                  if (
                    draft.active &&
                    !group.active &&
                    !confirm(
                      'Aktivera ”' +
                        draft.name +
                        '” från ' +
                        draft.config.startDate +
                        '? Personerna övergår till detta schema från startdatumet och önskemålen stängs.',
                    )
                  )
                    return;
                  void act(() =>
                    mutate({
                      action: 'save',
                      active: draft.active,
                      revision: draft.revision,
                      name: draft.name,
                      config: draft.config,
                      visible: draft.visible,
                      wishesOpen: draft.wishesOpen,
                    }),
                  );
                }}
              >
                <fieldset disabled={readonly || busy}>
                  <section className="gs-card">
                    <div className="sectionhead">
                      <h2>Gruppinställningar</h2>
                      <button type="submit" className="primary" disabled={!configDirty}>
                        <Check size={16} /> Spara ändringar
                      </button>
                    </div>
                    <div className="gs-settings">
                      <label>
                        Gruppens namn
                        <input
                          required
                          maxLength={120}
                          value={draft.name}
                          onChange={e => {
                            setDraft({ ...draft, name: e.target.value });
                            setConfigDirty(true);
                          }}
                        />
                      </label>
                      <label>
                        År
                        <input
                          type="number"
                          min={2020}
                          max={2100}
                          required
                          value={draft.config.year}
                          onChange={e => patch({ year: Number(e.target.value) })}
                        />
                      </label>
                      <label>
                        Startdatum (måndag)
                        <input
                          required
                          type="date"
                          value={draft.config.startDate}
                          onChange={e => patch({ startDate: e.target.value })}
                        />
                      </label>
                      <label>
                        Gäller till
                        <input
                          type="date"
                          value={draft.config.validUntil}
                          onChange={e => patch({ validUntil: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="gs-checks">
                      <label>
                        <input
                          type="checkbox"
                          checked={draft.visible}
                          disabled={draft.active}
                          onChange={e => {
                            setDraft({
                              ...draft,
                              visible: e.target.checked,
                              wishesOpen: e.target.checked && draft.wishesOpen,
                            });
                            setConfigDirty(true);
                          }}
                        />{' '}
                        Synlig för instruktörer
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={draft.wishesOpen}
                          disabled={draft.active || !draft.visible}
                          onChange={e => {
                            setDraft({ ...draft, wishesOpen: e.target.checked });
                            setConfigDirty(true);
                          }}
                        />{' '}
                        Öppen för önskemål
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={draft.active}
                          disabled={group.active}
                          onChange={e => {
                            setDraft({
                              ...draft,
                              active: e.target.checked,
                              visible: e.target.checked || draft.visible,
                              wishesOpen: e.target.checked ? false : draft.wishesOpen,
                            });
                            setConfigDirty(true);
                          }}
                        />{' '}
                        Aktivt schema
                      </label>
                    </div>
                  </section>
                  <section className="gs-card">
                    <div className="sectionhead">
                      <h2>Turer</h2>
                      <SortAction
                        className="gs-sort-action"
                        disabled={readonly || busy}
                        aria-pressed={sortingTours}
                        onClick={() => {
                          tourSort.finish();
                          setSortingTours(v => !v);
                        }}
                      >
                        {sortingTours ? (
                          <>
                            <Check size={16} /> Klar
                          </>
                        ) : (
                          <>Sortera</>
                        )}
                      </SortAction>
                      <div className="gs-copy-tours">
                        <label className="sr-only" htmlFor="gs-copy-source">
                          Kopiera turer från grupp
                        </label>
                        <select id="gs-copy-source" value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
                          <option value="">Välj äldre schema</option>
                          {data.groups
                            .filter(g => g.id !== draft.id)
                            .map(g => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={!copyFrom || busy}
                          onClick={() => {
                            const source = data.groups.find(g => g.id === copyFrom);
                            if (!source) return;
                            patch({ tours: copyScheduleTours(source.config, draft.config) });
                            setMessage('Turer kopierade. Kontrollera och spara ändringarna.');
                          }}
                        >
                          Kopiera turer
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={draft.config.tours.length >= 200}
                        onClick={() =>
                          patch({
                            tours: [
                              ...draft.config.tours,
                              {
                                id: crypto.randomUUID(),
                                code: 'NY' + (draft.config.tours.length + 1),
                                passes: [{ start: '08:00', end: '16:00', type: 'Admin' }],
                                meal: false,
                                color: '#dedede',
                              },
                            ],
                          })
                        }
                      >
                        <Plus size={16} /> Ny tur
                      </button>
                    </div>
                    <div className="gs-scroll" data-live-sort-list>
                      <table className={'gs-tours ' + (sortingTours ? 'gs-tours-sorting' : '')}>
                        <thead>
                          <tr>
                            <th rowSpan={2}>Tur</th>
                            {[1, 2, 3].map(n => (
                              <th colSpan={4} key={n}>
                                Arbetspass {n}
                              </th>
                            ))}
                            <th rowSpan={2}>Total tid</th>
                            <th rowSpan={2}>
                              Arbetsperiod
                              <br />
                              inkl. rast
                            </th>
                            <th rowSpan={2}>Måltid</th>
                            <th rowSpan={2}>Färg</th>
                            <th rowSpan={2} />
                          </tr>
                          <tr>
                            {[1, 2, 3].map(n => (
                              <Seq key={n}>
                                <th>Start</th>
                                <th>Slut</th>
                                <th>Passtyp</th>
                                <th>Längd</th>
                              </Seq>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {draft.config.tours.map((t, index) => (
                            <tr
                              key={t.id || index}
                              data-live-sort-id={t.id}
                              data-live-sort-group={'tours:' + groupId}
                              className={tourSort.isDragging('tours:' + groupId, t.id!) ? 'gs-tour-dragging' : ''}
                            >
                              <td>
                                <div className="gs-tour-code">
                                  {sortingTours && (
                                    <button
                                      type="button"
                                      className="gs-tour-grip"
                                      disabled={readonly || busy}
                                      aria-label={'Dra tur ' + t.code + ' (' + (index + 1) + ')'}
                                      {...tourSort.handlers(
                                        t.id!,
                                        'tours:' + groupId,
                                        <div className="gs-tour-ghost">
                                          <GripVertical size={18} />
                                          <strong style={tourStyle(draft.config, tourValue(t))}>{t.code}</strong>
                                        </div>,
                                      )}
                                    >
                                      <GripVertical size={16} />
                                    </button>
                                  )}
                                  <TourNameInput
                                    aria-label={'Turkod ' + (index + 1)}
                                    maxLength={20}
                                    required
                                    style={tourStyle(draft.config, tourValue(t))}
                                    value={t.code}
                                    onChange={e => tourChange(index, { ...t, code: e.target.value })}
                                  />
                                </div>
                              </td>
                              {[0, 1, 2].map(pi => {
                                const p = t.passes[pi];
                                return (
                                  <Seq key={pi}>
                                    {p ? (
                                      <>
                                        <td>
                                          <input
                                            aria-label={t.code + ' pass ' + (pi + 1) + ' start'}
                                            placeholder="08:00"
                                            pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                                            value={p.start}
                                            onChange={e =>
                                              tourChange(index, {
                                                ...t,
                                                passes: t.passes.map((v, i) =>
                                                  i === pi ? { ...v, start: e.target.value } : v,
                                                ),
                                              })
                                            }
                                          />
                                        </td>
                                        <td>
                                          <input
                                            aria-label={t.code + ' pass ' + (pi + 1) + ' slut'}
                                            placeholder="16:00"
                                            pattern="(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)"
                                            value={p.end}
                                            onChange={e =>
                                              tourChange(index, {
                                                ...t,
                                                passes: t.passes.map((v, i) =>
                                                  i === pi ? { ...v, end: e.target.value } : v,
                                                ),
                                              })
                                            }
                                          />
                                        </td>
                                        <td>
                                          <input
                                            list="gs-pass-types"
                                            aria-label={t.code + ' pass ' + (pi + 1) + ' passtyp'}
                                            maxLength={50}
                                            value={p.type}
                                            onChange={e =>
                                              tourChange(index, {
                                                ...t,
                                                passes: t.passes.map((v, i) =>
                                                  i === pi ? { ...v, type: e.target.value } : v,
                                                ),
                                              })
                                            }
                                          />
                                        </td>
                                        <td>
                                          {duration(passMinutes(p))}
                                          <button
                                            type="button"
                                            aria-label={'Ta bort ' + t.code + ' arbetspass ' + (pi + 1)}
                                            onClick={() =>
                                              tourChange(index, { ...t, passes: t.passes.filter((_, i) => i !== pi) })
                                            }
                                          >
                                            ×
                                          </button>
                                        </td>
                                      </>
                                    ) : (
                                      <td colSpan={4}>
                                        {pi === t.passes.length && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              tourChange(index, {
                                                ...t,
                                                passes: [...t.passes, { start: '08:00', end: '16:00', type: 'Admin' }],
                                              })
                                            }
                                          >
                                            + Arbetspass
                                          </button>
                                        )}
                                      </td>
                                    )}
                                  </Seq>
                                );
                              })}
                              <td>{duration(t.passes.reduce((s, p) => s + passMinutes(p), 0))}</td>
                              <td>{duration(tourPeriod(t))}</td>
                              <td>
                                <input
                                  type="checkbox"
                                  aria-label={t.code + ' måltid'}
                                  checked={t.meal}
                                  onChange={e => tourChange(index, { ...t, meal: e.target.checked })}
                                />
                              </td>
                              <td>
                                <input
                                  type="color"
                                  aria-label={t.code + ' färg'}
                                  value={t.color}
                                  onChange={e => tourChange(index, { ...t, color: e.target.value })}
                                />
                              </td>
                              <td>
                                <button
                                  type="button"
                                  aria-label={'Ta bort tur ' + t.code}
                                  onClick={() => {
                                    if (
                                      draft.config.pattern.some(r =>
                                        r.some(v => findTour(draft.config, v)?.id === t.id),
                                      ) &&
                                      !confirm('Turen används i grundschemat. Ta bort turen och töm dessa rutor?')
                                    )
                                      return;
                                    patch({
                                      tours: draft.config.tours.filter((_, i) => i !== index),
                                      pattern: draft.config.pattern.map(r =>
                                        r.map(c => (findTour(draft.config, c)?.id === t.id ? '' : c)),
                                      ),
                                    });
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <datalist id="gs-pass-types">
                        {Array.from(
                          new Set([
                            'Operativ',
                            'Admin',
                            'Dispadm',
                            'Disptur',
                            ...draft.config.tours.flatMap(t => t.passes.map(p => p.type)),
                          ]),
                        ).map(type => (
                          <option key={type}>{type}</option>
                        ))}
                      </datalist>
                    </div>
                  </section>
                  <section className="gs-card">
                    <div className="sectionhead">
                      <h2>Grundschema – placera turer</h2>
                      <label className="gs-cycle">
                        Antal veckor
                        <input
                          type="number"
                          min={1}
                          max={52}
                          value={draft.config.pattern.length}
                          onChange={e => {
                            const n = Math.min(52, Math.max(1, Number(e.target.value)));
                            patch({
                              pattern: Array.from(
                                { length: n },
                                (_, i) => draft.config.pattern[i] || Array(7).fill(''),
                              ),
                            });
                          }}
                        />
                      </label>
                    </div>
                    <div className="gs-scroll">
                      <table className="gs-pattern">
                        <colgroup>
                          <col className="gs-pattern-number" />
                          {weekdays.map(d => (
                            <col key={d} />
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
                          {draft.config.pattern.map((row, i) => (
                            <tr key={i}>
                              <th>{i + 1}</th>
                              {row.map((code, di) => (
                                <td key={di}>
                                  <PlanningTourPicker
                                    allowEmpty
                                    selectedValue={code}
                                    tours={draft.config.tours}
                                    inputProps={{
                                      'aria-label': 'Vecka ' + (i + 1) + ' ' + weekdays[di],
                                      value: tourLabel(draft.config, code),
                                      readOnly: true,
                                      disabled: readonly || busy,
                                      style: tourStyle(draft.config, code),
                                    }}
                                    onSelect={value =>
                                      patch({
                                        pattern: draft.config.pattern.map((r, ri) =>
                                          ri === i
                                            ? r.map((v, d) =>
                                                d === di ? (value ? tourKey(findTour(draft.config, value)!) : '') : v,
                                              )
                                            : r,
                                        ),
                                      })
                                    }
                                  />
                                  {<ScheduleNight night={patternNight(draft.config, i, di)} />}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  <section className="gs-card">
                    <div className="sectionhead">
                      <h2>Lokala överenskommelser</h2>
                      <button
                        type="button"
                        disabled={draft.config.agreements.length >= 40}
                        onClick={() => patch({ agreements: [...draft.config.agreements, { label: '', value: '' }] })}
                      >
                        <Plus size={16} /> Lägg till
                      </button>
                    </div>
                    {draft.config.agreements.map((a, i) => (
                      <div className="gs-agreement" key={i}>
                        <input
                          aria-label={'Överenskommelse ' + (i + 1)}
                          maxLength={300}
                          value={a.label}
                          onChange={e =>
                            patch({
                              agreements: draft.config.agreements.map((v, k) =>
                                k === i ? { ...v, label: e.target.value } : v,
                              ),
                            })
                          }
                        />
                        <input
                          aria-label={'Värde ' + (i + 1)}
                          maxLength={300}
                          value={a.value}
                          onChange={e =>
                            patch({
                              agreements: draft.config.agreements.map((v, k) =>
                                k === i ? { ...v, value: e.target.value } : v,
                              ),
                            })
                          }
                        />
                        <button
                          type="button"
                          aria-label={'Ta bort överenskommelse ' + (i + 1)}
                          onClick={() => patch({ agreements: draft.config.agreements.filter((_, k) => k !== i) })}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </section>
                  <button type="submit" className="primary" disabled={!configDirty}>
                    <Check size={16} /> Spara ändringar
                  </button>
                </fieldset>
              </form>
            )
          )}
        </>
      )}
    </div>
  );
}
import { Fragment, type ReactNode } from 'react';
function Seq({ children }: { children: ReactNode }) {
  return <Fragment>{children}</Fragment>;
}

export default function Grundschema({
  user,
}: {
  user: { email: string; name: string; role?: string; previewRole?: string | null };
}) {
  return (
    <ScheduleOverview
      user={user}
      renderEditor={id => <ScheduleEditor key={id || 'editor'} user={user} initialGroupId={id} />}
    />
  );
}
