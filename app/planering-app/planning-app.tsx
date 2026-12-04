'use client';
import { disablePushForLogout } from '../notification-toggle';
import PlanningExport from '../planning-export';
import { requestJson } from '../request-json';
import { activeInterval } from '../client-activity';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, findTour, isoWeek, stockholmToday, tourStyle } from '../grundschema-types';
import { baseTour, cellKey, personPeriodFor, type PlanningColumn, type PlanningData } from '../planning-types';
import PlanningPullRefresh from './pull-refresh';
import DatePicker from './date-picker';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { pairedPlanningStyle, nightFlags, colorStyle } from '../planning-types';
import PlanningSettings from './settings';
import NotificationBell from '../notification-bell';
import { useAppearanceUser } from '../appearance-provider';
import PlanningProposalCell from '../planning-proposal-cell';
import PlanningTourPicker from '../planning-tour-picker';
import { tourLabel, tourStyle as chosenTourStyle } from '../grundschema-types';
import './style.css';
import { SuggestionBadge } from '../planning-suggestion-badge';
const appFetch = (url: string, init: RequestInit = {}) =>
  fetch(url, { ...init, headers: { ...Object.fromEntries(new Headers(init.headers)), 'x-tc-app': 'planning' } });
const weekdays = ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön'];
const monthNames = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
type User = { email: string; name: string; role: string };
function startOfWeek(day: string) {
  const w = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
  return addDays(day, -w);
}
function dayLabel(day: string) {
  return `${Number(day.slice(8))} ${monthNames[Number(day.slice(5, 7)) - 1]}`;
}

function parseResult(r: Response) {
  return requestJson(r);
}
export default function PlanningApp() {
  const [user, setUser] = useState<User | null>(null),
    [authLoading, setAuthLoading] = useState(true),
    [loginUser, setLoginUser] = useState(''),
    [password, setPassword] = useState(''),
    [loggingIn, setLoggingIn] = useState(false),
    [rememberMe, setRememberMe] = useState(false);
  const [monday, setMonday] = useState(() => {
      const day = typeof window === 'undefined' ? null : new URLSearchParams(location.search).get('day');
      return startOfWeek(day && /^\d{4}-\d\d-\d\d$/.test(day) ? day : stockholmToday());
    }),
    [picker, setPicker] = useState(false),
    [data, setData] = useState<PlanningData | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  useAppearanceUser(user?.email || null);
  const calendarTrigger = useRef<HTMLButtonElement>(null),
    detail = useRef<HTMLDialogElement>(null),
    [taskDetail, setTaskDetail] = useState<{
      title: string;
      text: string;
      day: string;
      column: PlanningColumn;
      field: 'tour' | 'task' | 'shared';
      revision: number;
      color: string;
      colorRevision: number;
    } | null>(null),
    [proposing, setProposing] = useState(false),
    [proposalText, setProposalText] = useState(''),
    [proposalColor, setProposalColor] = useState(''),
    [sending, setSending] = useState(false),
    [proposalError, setProposalError] = useState(''),
    [proposalStatus, setProposalStatus] = useState('');
  useEffect(() => {
    if (taskDetail) detail.current?.showModal();
  }, [taskDetail]);
  function closeCalendar() {
    setPicker(false);
    calendarTrigger.current?.focus();
  }
  const [offline, setOffline] = useState(false);
  const [wide, setWide] = useState(false),
    [lastSync, setLastSync] = useState('');
  const refreshUser = useCallback(async () => {
    try {
      const r = await appFetch('/api/me', { cache: 'no-store' });
      if (r.ok) {
        const u = await requestJson(r);
        setUser(u);
        localStorage.setItem('tcpa-user', JSON.stringify(u));
      } else if (r.status === 401 || r.status === 403) {
        for (const k of Object.keys(localStorage)) if (k.startsWith('tcpa-')) localStorage.removeItem(k);
        setData(null);
        setUser(null);
      } else throw Error('Inloggningen kunde inte kontrolleras. Försök igen.');
    } catch {
      if (!navigator.onLine) {
        try {
          setUser(JSON.parse(localStorage.getItem('tcpa-user') || 'null'));
          setOffline(true);
        } catch {
          setUser(null);
        }
      } else setError('Inloggningen kunde inte kontrolleras. Kontrollera anslutningen och försök igen.');
    } finally {
      setAuthLoading(false);
    }
  }, []);
  useEffect(() => {
    void refreshUser();
    if ('serviceWorker' in navigator)
      void navigator.serviceWorker.register('/planering-app/sw.js', { scope: '/planering-app' }).catch(() => {});
  }, [refreshUser]);
  useEffect(() => {
    if (!user) return;
    return activeInterval(refreshUser, 600000);
  }, [!!user, refreshUser]);
  useEffect(() => {
    const m = window.matchMedia('(orientation: landscape)');
    const update = () => setWide(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, []);
  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const end = addDays(monday, 7);
      const year = Number(monday.slice(0, 4));
      const qs = new URLSearchParams({ year: String(year), from: addDays(monday, -1), to: end, view: 'grid' });
      const r = await appFetch('/api/planning?' + qs, { cache: 'no-store' });
      if (r.status === 403) {
        for (const k of Object.keys(localStorage)) if (k.startsWith('tcpa-')) localStorage.removeItem(k);
        setData(null);
        const me = await appFetch('/api/me', { cache: 'no-store' });
        if (!me.ok) {
          setUser(null);
          throw Error('Sessionen har gått ut. Logga in igen.');
        }
      }
      const result = await parseResult(r);
      setData(result);
      setOffline(false);
      try {
        localStorage.setItem(
          'tcpa-week:' + user.email + ':' + monday,
          JSON.stringify({ data: result, time: Date.now() }),
        );
      } catch {}
      setError('');
      setLastSync(new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', minute: '2-digit' }).format(new Date()));
    } catch (e) {
      if (!navigator.onLine) {
        try {
          const saved = JSON.parse(localStorage.getItem('tcpa-week:' + user.email + ':' + monday) || 'null');
          setData(saved?.data || null);
          setOffline(true);
          setError(saved ? '' : 'Denna vecka finns inte sparad offline.');
        } catch {
          setError('Kunde inte läsa sparat schema.');
        }
      } else {
        setData(null);
        setError((e as Error).message);
      }
    } finally {
      setLoading(false);
    }
  }, [user, monday]);
  useEffect(() => {
    if (!user) return;
    void load();
    const stop = activeInterval(load, 60000);
    return () => stop();
  }, [load, user]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(monday, i)), [monday]);
  const people = useMemo(() => (data?.columns || []).filter(c => c.kind === 'person'), [data]);
  const mine = people.find(c => c.userEmail?.toLocaleLowerCase('sv-SE') === user?.email.toLocaleLowerCase('sv-SE'));
  const shared = (data?.columns || []).filter(c => c.kind === 'shared');
  const visible = wide ? people : mine ? [mine] : [];
  const cells = useMemo(
    () => new Map((data?.cells || []).map(c => [cellKey(c.day, c.columnId, c.field), c.value])),
    [data],
  );
  function proposalsFor(c: PlanningColumn, day: string, field: string) {
    return (data?.suggestions || []).filter(
      s => s.day === day && s.columnId === c.id && s.field === field && s.status === 'pending',
    );
  }
  function badge(c: PlanningColumn, day: string, field: 'tour' | 'task' | 'shared') {
    return (
      <SuggestionBadge
        suggestions={proposalsFor(c, day, field)}
        label={
          'Visa ' +
          proposalsFor(c, day, field).length +
          ' ändringsförslag för ' +
          c.title +
          ', ' +
          dayLabel(day) +
          ', ' +
          (field === 'tour' ? 'Tur' : field === 'task' ? 'Uppgift' : 'Text')
        }
        onReview={() => openCell(c, day, field)}
      />
    );
  }
  function openCell(c: PlanningColumn, day: string, field: 'tour' | 'task' | 'shared') {
    const cell = data?.cells.find(v => v.day === day && v.columnId === c.id && v.field === field),
      color = data?.cells.find(v => v.day === day && v.columnId === c.id && v.field === 'color');
    const text = cell?.value ?? (field === 'tour' ? tour(c, day) : '');
    setTaskDetail({
      title: c.title + ' · ' + dayLabel(day),
      text,
      day,
      column: c,
      field,
      revision: cell?.revision || 0,
      color: color?.value || '',
      colorRevision: color?.revision || 0,
    });
    setProposing(false);
    setProposalText(text);
    setProposalColor(color?.value || '');
    setProposalError('');
    setProposalStatus('');
  }
  useEffect(() => {
    if (!data || loading || !user) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('notice') !== '1') return;
    const day = params.get('day') || '',
      column = data.columns.find(c => c.id === params.get('column')),
      field = params.get('field');
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || day < monday || day >= addDays(monday, 7) || !column) return;
    const selected = column.kind === 'shared' ? 'shared' : field === 'tour' ? 'tour' : 'task';
    openCell(column, day, selected);
    const url = new URL(window.location.href);
    url.searchParams.delete('notice');
    url.searchParams.delete('field');
    window.history.replaceState(null, '', url);
  }, [data, loading, user, monday]);
  async function sendProposal() {
    if (!taskDetail || !data?.canSuggest || offline) return;
    setSending(true);
    setProposalError('');
    try {
      await parseResult(
        await appFetch('/api/planning', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'propose',
            day: taskDetail.day,
            columnId: taskDetail.column.id,
            field: taskDetail.field,
            previousValue: taskDetail.text,
            value: proposalText,
            revision: taskDetail.revision,
            ...(taskDetail.field === 'task'
              ? { color: proposalColor, previousColor: taskDetail.color, colorRevision: taskDetail.colorRevision }
              : {}),
          }),
        }),
      );
      setProposing(false);
      setProposalStatus('Ändringsförslaget har skickats.');
      await load();
    } catch (e) {
      setProposalError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  async function withdrawProposal(id: string) {
    if (sending || offline) return;
    setSending(true);
    setProposalError('');
    try {
      await parseResult(
        await appFetch('/api/planning', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'withdraw', id }),
        }),
      );
      setData(old => (old ? { ...old, suggestions: old.suggestions?.filter(s => s.id !== id) } : old));
      setProposalStatus('Ändringsförslaget har tagits tillbaka.');
      await load();
    } catch (e) {
      setProposalError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  function tour(c: PlanningColumn, day: string) {
    const v = cells.get(cellKey(day, c.id, 'tour'));
    return v === undefined ? baseTour(data?.periods || [], c, day, data?.memberships) : v;
  }
  function period(c: PlanningColumn, day: string) {
    return personPeriodFor(data?.periods || [], c, day, data?.memberships);
  }
  function task(c: PlanningColumn, day: string) {
    return cells.get(cellKey(day, c.id, 'task')) || '';
  }
  function tourInfo(c: PlanningColumn, day: string) {
    const code = tour(c, day);
    const period = personPeriodFor(data?.periods || [], c, day, data?.memberships);
    const found = period ? findTour(period.config, code) : undefined;
    const color = cells.get(cellKey(day, c.id, 'color'));
    return {
      label: found?.code || code,
      style:
        color && /^#[\da-f]{6}$/i.test(color) ? colorStyle(color) : found ? tourStyle(period!.config, code) : undefined,
    };
  }
  async function login(e: React.FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setError('');
    try {
      await parseResult(
        await appFetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: loginUser, password, planningApp: true, rememberMe }),
        }),
      );
      setPassword('');
      await refreshUser();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoggingIn(false);
    }
  }
  async function logout() {
    setError('');
    try {
      const pushEndpoint = await disablePushForLogout();
      await parseResult(
        await appFetch('/api/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pushEndpoint }),
        }),
      );
      for (const k of Object.keys(localStorage)) if (k.startsWith('tcpa-')) localStorage.removeItem(k);
      setData(null);
      setUser(null);
      setOffline(false);
    } catch {
      setError('Utloggningen kunde inte slutföras. Anslut till internet och försök igen.');
    }
  }
  if (authLoading)
    return (
      <div className="signin" role="status">
        Kontrollerar inloggning…
      </div>
    );
  if (!user)
    return (
      <main className="signin planning-app-signin">
        <div className="logo">
          <img src="/planning-app/logo.png" alt="TC Boden" width={56} height={56} />
        </div>
        <h1>TC Boden</h1>
        <p>Planering</p>
        <form className="loginform" onSubmit={login}>
          <label>
            Användarnamn
            <input autoComplete="username" value={loginUser} onChange={e => setLoginUser(e.target.value)} required />
          </label>
          <label>
            Lösenord
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </label>
          <label className="remember-login">
            <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)} />
            Håll mig inloggad
          </label>
          {error && (
            <div className="formerror" role="alert">
              {error}
            </div>
          )}
          <button className="primary" disabled={loggingIn}>
            {loggingIn ? 'Loggar in…' : 'Logga in'}
          </button>
        </form>
      </main>
    );
  return (
    <main className="tcpa">
      <header className="tcpa-header">
        <img alt="TC Boden" src="/planning-app/logo.png" />
        <div>
          <strong>TC Boden</strong>
          <small>Planering</small>
        </div>
        <div className="tcpa-header-actions">
          <PlanningExport day={monday} app />
          <NotificationBell key={user.email} email={user.email} role={user.role} app />
          <PlanningSettings onLogout={user ? logout : undefined} />
        </div>
      </header>

      <nav className="tcpa-bar" aria-label="Veckoväljare">
        <button type="button" aria-label="Föregående vecka" onClick={() => setMonday(d => addDays(d, -7))}>
          <ChevronLeft size={22} />
        </button>
        <div className="tcpa-week" aria-live="polite">
          <strong>Vecka {isoWeek(monday)}</strong>
          <span>
            {dayLabel(monday)} – {dayLabel(addDays(monday, 6))}{' '}
            {monday.slice(0, 4) === addDays(monday, 6).slice(0, 4)
              ? monday.slice(0, 4)
              : monday.slice(0, 4) + ' / ' + addDays(monday, 6).slice(0, 4)}
          </span>
        </div>
        <button
          ref={calendarTrigger}
          className="tcpa-cal"
          type="button"
          aria-label="Välj datum"
          aria-haspopup="dialog"
          aria-expanded={picker}
          onClick={() => setPicker(v => !v)}
        >
          <CalendarDays size={22} />
        </button>
        <button type="button" aria-label="Nästa vecka" onClick={() => setMonday(d => addDays(d, 7))}>
          <ChevronRight size={22} />
        </button>
        {picker && (
          <DatePicker
            value={monday}
            onClose={closeCalendar}
            onSelect={day => {
              setMonday(startOfWeek(day));
              closeCalendar();
            }}
          />
        )}
      </nav>
      <PlanningPullRefresh onRefresh={load} disabled={picker || !!taskDetail}>
        {offline && <p role="status">Offline – visar senast hämtade schema. Ändringar kan ha gjorts sedan dess.</p>}
        {error && (
          <p className="tcpa-error" role="alert">
            {error}
          </p>
        )}
        {!error && !data && <p className="tcpa-state">Hämtar planering…</p>}
        {data && !wide && !mine && (
          <p className="tcpa-state">
            Ditt konto har ingen egen planeringskolumn. Kontakta administratören för att koppla kolumnen till ditt
            användarkonto.
          </p>
        )}
        {data && visible.length > 0 && (
          <div className="tcpa-grid-scroll">
            <table className="tcpa-grid">
              <colgroup>
                <col style={{ width: 65 }} />
                {wide && shared.map(c => <col key={c.id} style={{ width: 130 }} />)}
                {visible.map(c => (
                  <Fragment key={c.id}>
                    <col style={{ width: 54 }} />
                    <col style={wide ? { width: 140 } : undefined} />
                  </Fragment>
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className="tcpa-date" rowSpan={2}>
                    Datum
                  </th>
                  {wide &&
                    shared.map(c => (
                      <th key={c.id} rowSpan={2} className="tcpa-shared">
                        {c.title}
                      </th>
                    ))}
                  {visible.map(c => (
                    <th key={c.id} colSpan={2} className="tcpa-person">
                      {c.title}
                    </th>
                  ))}
                </tr>
                <tr>
                  {visible.map(c => (
                    <Fragment key={c.id}>
                      <th key={c.id + 'tour'} className="tcpa-tour-head">
                        Tur
                      </th>
                      <th key={c.id + 'task'} className="tcpa-task-head">
                        Uppgift
                      </th>
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((day, i) => (
                  <tr key={day} className={day === stockholmToday() ? 'tcpa-today' : ''}>
                    <th className="tcpa-date">
                      <strong>{weekdays[i]}</strong>
                      <span>{dayLabel(day)}</span>
                    </th>
                    {wide &&
                      shared.map(c => (
                        <td key={c.id} className="tcpa-shared">
                          <button
                            type="button"
                            className="tcpa-task-text"
                            aria-label={'Visa ' + c.title + ', ' + dayLabel(day)}
                            onClick={() => openCell(c, day, 'shared')}
                          >
                            {cells.get(cellKey(day, c.id, 'shared')) || '–'}
                          </button>
                          {badge(c, day, 'shared')}
                        </td>
                      ))}
                    {visible.map(c => {
                      const t = tourInfo(c, day);
                      const night = nightFlags(tour(c, day), period(c, day)).starts,
                        previous = nightFlags(tour(c, addDays(day, -1)), period(c, addDays(day, -1))).starts;
                      const pair = pairedPlanningStyle(
                        cells.get(cellKey(day, c.id, 'color')) || '',
                        tour(c, day),
                        period(c, day),
                      );
                      return (
                        <Fragment key={c.id}>
                          <td
                            key={c.id + 'tour'}
                            style={pair}
                            className={
                              'tcpa-tour-cell ' +
                              (night ? 'night-start ' : '') +
                              (previous ? 'night-continue ' : '') +
                              (previous && !night ? 'night-end' : '')
                            }
                          >
                            <button
                              type="button"
                              aria-label={'Visa tur för ' + c.title + ', ' + dayLabel(day)}
                              onClick={() => openCell(c, day, 'tour')}
                              style={pair || t.style}
                              className="tcpa-tour-value"
                            >
                              {previous && night ? '' : t.label || '–'}
                            </button>
                            {(night || previous) && (
                              <span
                                aria-label={night ? 'Nattpass fortsätter' : 'Nattpass avslutas'}
                                className="tcpa-night"
                                style={night ? t.style : tourInfo(c, addDays(day, -1)).style}
                              >
                                {previous && !night ? '↓' : ''}
                              </span>
                            )}
                            {badge(c, day, 'tour')}
                          </td>
                          <td key={c.id + 'task'} style={pair} className="tcpa-task-cell">
                            <button
                              type="button"
                              className="tcpa-task-text"
                              aria-label={'Visa uppgift för ' + c.title + ', ' + dayLabel(day)}
                              onClick={() => openCell(c, day, 'task')}
                            >
                              {task(c, day) || '–'}
                            </button>
                            {badge(c, day, 'task')}
                          </td>
                        </Fragment>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PlanningPullRefresh>
      <footer className="tcpa-footer">
        <span>{loading ? 'Uppdaterar…' : lastSync ? 'Uppdaterad ' + lastSync : ''}</span>
      </footer>
      {taskDetail && (
        <dialog
          ref={detail}
          className="tcpa-detail"
          onCancel={e => {
            if (sending) e.preventDefault();
          }}
          onClose={() => {
            if (!sending) setTaskDetail(null);
          }}
          onClick={e => {
            if (e.target === e.currentTarget && !sending) detail.current?.close();
          }}
        >
          <h2>
            {proposing ? 'Föreslå ändring av ' + (taskDetail.field === 'tour' ? 'tur' : 'uppgift') : taskDetail.title}
          </h2>
          {proposing ? (
            <form
              onSubmit={e => {
                e.preventDefault();
                void sendProposal();
              }}
            >
              <p>{taskDetail.title}</p>
              <label>{taskDetail.field === 'tour' ? 'Tur' : 'Uppgift'}</label>
              {taskDetail.field === 'tour' ? (
                <div
                  className="tcpa-proposal-tour"
                  style={chosenTourStyle(
                    period(taskDetail.column, taskDetail.day)?.config || { tours: [] },
                    proposalText,
                  )}
                >
                  <PlanningTourPicker
                    tours={period(taskDetail.column, taskDetail.day)?.config.tours || []}
                    selectedValue={proposalText}
                    inputProps={{
                      value: tourLabel(
                        period(taskDetail.column, taskDetail.day)?.config || { tours: [] },
                        proposalText,
                      ),
                      'aria-label': 'Föreslagen tur',
                      maxLength: 4000,
                      disabled: sending,
                      onChange: e => setProposalText(e.target.value),
                    }}
                    onSelect={setProposalText}
                  />
                  <small>Välj en tur eller skriv egen text.</small>
                </div>
              ) : (
                <>
                  <textarea
                    aria-label="Föreslagen uppgift"
                    disabled={sending}
                    maxLength={4000}
                    rows={4}
                    value={proposalText}
                    onChange={e => setProposalText(e.target.value)}
                    style={colorStyle(proposalColor)}
                  />
                  {taskDetail.field === 'task' && (
                    <fieldset disabled={sending}>
                      <legend>Färg</legend>
                      <div className="tcpa-color-swatches">
                        {['#6d7880', '#a84242', '#b28627', '#34754a', '#315f9a', '#70519e'].map(c => (
                          <button
                            key={c}
                            type="button"
                            aria-label={'Välj färg ' + c}
                            aria-pressed={proposalColor === c}
                            style={colorStyle(c)}
                            onClick={() => setProposalColor(c)}
                          >
                            {proposalColor === c ? '✓' : ''}
                          </button>
                        ))}
                      </div>
                      <label>
                        Egen färg
                        <input
                          type="color"
                          value={proposalColor || '#70519e'}
                          onChange={e => setProposalColor(e.target.value)}
                        />
                      </label>
                      <button type="button" onClick={() => setProposalColor('')}>
                        Ingen färg
                      </button>
                    </fieldset>
                  )}
                </>
              )}
              {proposalError && <p role="alert">{proposalError}</p>}
              <div className="tcpa-detail-actions">
                <button type="button" disabled={sending} onClick={() => setProposing(false)}>
                  Avbryt
                </button>
                <button type="submit" className="primary" disabled={sending || offline}>
                  {sending ? 'Skickar…' : 'Skicka förslag'}
                </button>
              </div>
            </form>
          ) : (
            <>
              <p>
                {taskDetail.field === 'tour'
                  ? tourLabel(period(taskDetail.column, taskDetail.day)?.config || { tours: [] }, taskDetail.text)
                  : taskDetail.text || 'Tom ruta'}
              </p>
              {proposalError && <p role="alert">{proposalError}</p>}
              {proposalStatus && <p role="status">{proposalStatus}</p>}
              {proposalsFor(taskDetail.column, taskDetail.day, taskDetail.field).length > 0 && (
                <section className="tcpa-pending-proposals">
                  <h3>Väntande ändringsförslag</h3>
                  {proposalsFor(taskDetail.column, taskDetail.day, taskDetail.field).map(s => (
                    <article key={s.id}>
                      <strong>{s.authorName}</strong>
                      <small>
                        {s.columnName} · {dayLabel(s.day)} ·{' '}
                        {s.field === 'tour' ? 'Tur' : s.field === 'task' ? 'Uppgift' : 'Text'}
                      </small>
                      <small>{new Date(s.createdAt).toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm' })}</small>
                      <span>Nuvarande när förslaget lämnades</span>
                      <PlanningProposalCell suggestion={s} side="previous" data={data || undefined} />
                      <span>Föreslaget</span>
                      <PlanningProposalCell suggestion={s} side="proposed" data={data || undefined} />
                      {s.authorEmail === user.email && (
                        <button type="button" disabled={sending || offline} onClick={() => void withdrawProposal(s.id)}>
                          Ta tillbaka
                        </button>
                      )}
                    </article>
                  ))}
                </section>
              )}
              <div className="tcpa-detail-actions">
                <button type="button" autoFocus onClick={() => detail.current?.close()}>
                  Stäng
                </button>
                {data?.canSuggest && !offline && (
                  <button type="button" className="primary" onClick={() => setProposing(true)}>
                    Föreslå ändring
                  </button>
                )}
              </div>
            </>
          )}
        </dialog>
      )}
    </main>
  );
}
