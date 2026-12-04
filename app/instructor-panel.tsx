'use client';
import { itemIsOverdue } from './panel-deadline';
import { activeInterval } from './client-activity';
import { useRefreshCurrent } from './refresh-current';
import { useEffect, useRef, useState } from 'react';
import { useSmoothView } from './use-smooth-view';
import { cachedPanel, cachePanel, panelCacheKey } from './panel-cache';
import { Check, Plus, Search, Star, Pin, Pencil, Trash2, X, GripVertical, Settings2 } from 'lucide-react';
import Planning from './planning';
import Grundschema, { GrundschemaPreview } from './grundschema';
import PanelLayout from './panel-layout';
import { useLiveSort } from './use-live-sort';
import { SortAction } from './sort-action';
import { sortPanelRows, movePanelIds } from './panel-order';
import { NotesEditor, NotesPreview, NoteLinks } from './notes';
import { flushNotes, activateNotes, type NoteScope } from './notes-client';
import { flushPlanning } from './planning-client';
import MobileModuleBack from './mobile-module-back';
import {
  panelRequest,
  panelDate,
  moduleNames,
  type ModuleKind,
  type PanelView,
  type PanelItem,
  type PanelData,
  type Preferences,
  type Favorite,
  type PanelModule,
} from './panel-types';
const blank: PanelData = { items: [], preferences: {}, preferenceRevision: 0, reads: [], users: [] };
const shortcutModule: Record<string, ModuleKind> = {
  'new-notice': 'notices',
  'new-task': 'tasks',
  'new-reminder': 'reminders',
};
const shortcuts: Record<string, string> = {
  'new-notice': 'Nytt anslag',
  'new-task': 'Lägg till uppgift',
  'new-reminder': 'Ny påminnelse',
  assessments: 'Bedömningsunderlag',
};
export default function InstructorPanel({
  view,
  onView,
  user,
  onPeople,
  onAssessments,
}: {
  view: PanelView;
  onView: (v: PanelView) => void;
  user: { email: string; name: string; role?: string; previewRole?: string | null };
  onPeople: () => void;
  onAssessments: () => void;
}) {
  const cacheKey = panelCacheKey(user),
    accountKey = useRef(cacheKey);
  accountKey.current = cacheKey;
  const [data, setData] = useState<PanelData>(() => cachedPanel(cacheKey) || blank),
    [loaded, setLoaded] = useState(() => !!cachedPanel(cacheKey)),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(''),
    [editing, setEditing] = useState<{
      item?: PanelItem;
      kind: PanelItem['kind'];
      scope: NoteScope;
      title: string;
      body: string;
      due: string;
      assignee: string;
      done: boolean;
      important: boolean;
    } | null>(null),
    [shortcutEdit, setShortcutEdit] = useState(false),
    [now, setNow] = useState(Date.now()),
    [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null),
    [favoriteList, setFavoriteList] = useState(false),
    [noteScope, setNoteScope] = useState<NoteScope>('shared'),
    [taskScope, setTaskScope] = useState<NoteScope>('shared'),
    [reminderScope, setReminderScope] = useState<NoteScope>('shared');
  const readOnly = !!user.previewRole,
    active = useRef(true),
    lastView = useRef(view);
  const viewRef = useSmoothView(view, { ready: loaded });
  async function reload() {
    const next = await panelRequest('/api/panel');
    if (active.current && accountKey.current === cacheKey) {
      cachePanel(cacheKey, next);
      setData(next);
      setLoaded(true);
    }
    return next as PanelData;
  }
  useEffect(() => {
    active.current = true;
    const cached = cachedPanel(cacheKey);
    setData(cached || blank);
    setLoaded(!!cached);
    void reload().catch(e => {
      if (accountKey.current === cacheKey) setError(e.message);
    });
    const timer = activeInterval(() => {
      setNow(Date.now());
      return reload().catch(e => setError(e.message));
    }, 60000);
    return () => {
      active.current = false;
      timer();
    };
  }, [cacheKey]);
  useEffect(() => {
    const f = () => reload().catch(e => setError(e.message));
    window.addEventListener('tc-refresh', f);
    window.addEventListener('module-access-changed', f);
    return () => {
      window.removeEventListener('tc-refresh', f);
      window.removeEventListener('module-access-changed', f);
    };
  }, [cacheKey]);
  useRefreshCurrent(reload);
  useEffect(() => {
    activateNotes(user.email);
  }, [user.email]);
  useEffect(() => {
    if (lastView.current !== view) {
      lastView.current = view;
      setQuery('');
      cancelSort();
    }
  }, [view]);
  useEffect(() => {
    if (view === 'overview') {
      setNoteScope('shared');
      setTaskScope('shared');
      setReminderScope('shared');
    }
  }, [view]);
  const [panelEditing, setPanelEditing] = useState(false),
    [sortingKind, setSortingKind] = useState<ModuleKind | null>(null),
    [sortDraft, setSortDraft] = useState<NonNullable<Preferences['orders']> | null>(null);
  const sortRevision = useRef(0);
  const rowSort = useLiveSort((group, from, to) => {
    const kind = group as ModuleKind;
    setSortDraft(previous =>
      previous
        ? { ...previous, [kind]: movePanelIds(previous[kind] || baseRows(kind).map(row => row.id), from, to) }
        : previous,
    );
  });
  function beginDraft() {
    sortRevision.current = data.preferenceRevision;
    const next: NonNullable<Preferences['orders']> = {};
    for (const kind of Object.keys(moduleNames) as ModuleKind[])
      next[kind] = sortPanelRows(baseRows(kind), preferences.orders?.[kind]).map(row => row.id);
    setSortDraft(next);
  }
  function cancelSort() {
    rowSort.finish();
    setSortingKind(null);
    setPanelEditing(false);
    setSortDraft(null);
  }
  function sortEnabled(kind: ModuleKind) {
    return !readOnly && !busy && (panelEditing || sortingKind === kind);
  }
  function sortToolbar(kind: ModuleKind) {
    return (
      <div className="panel-sort-toolbar">
        {sortingKind === kind ? (
          <>
            <SortAction disabled={busy} onClick={cancelSort}>
              Avbryt
            </SortAction>
            <SortAction
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await panelRequest('/api/panel', 'POST', {
                    action: 'preference',
                    key: 'orders',
                    value: sortDraft,
                    revision: sortRevision.current,
                  });
                  cancelSort();
                })
              }
            >
              <Check size={16} /> Spara
            </SortAction>
          </>
        ) : (
          <SortAction
            disabled={readOnly || busy}
            onClick={() => {
              beginDraft();
              setSortingKind(kind);
            }}
          >
            <Settings2 size={16} /> Sortera
          </SortAction>
        )}
      </div>
    );
  }
  async function savePanel(layout: PanelModule[]) {
    setBusy(true);
    try {
      await panelRequest('/api/panel', 'POST', {
        action: 'preference',
        key: 'layout',
        value: layout,
        orders: sortDraft || preferences.orders || {},
        revision: sortRevision.current,
      });
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const preferences = data.preferences,
    find = (kind: PanelItem['kind']) => data.items.filter(i => i.kind === kind),
    matches = (i: PanelItem) =>
      [i.data.title, i.data.body].join(' ').toLocaleLowerCase('sv').includes(query.toLocaleLowerCase('sv'));
  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await work();
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function preference<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    await panelRequest('/api/panel', 'POST', { action: 'preference', key, value, revision: data.preferenceRevision });
    await reload();
  }
  function edit(kind: PanelItem['kind'], item?: PanelItem) {
    const d = item?.data;
    setEditing({
      item,
      kind,
      scope: item
        ? item.ownerEmail
          ? 'private'
          : 'shared'
        : kind === 'task'
          ? taskScope
          : kind === 'reminder'
            ? reminderScope
            : 'shared',
      title: d?.title || '',
      body: d?.body || '',
      due: d?.due || '',
      assignee: d?.assignee || '',
      done: d?.done || false,
      important: d?.important || false,
    });
  }
  function runShortcut(id: string) {
    if (id === 'new-notice') edit('notice');
    else if (id === 'new-task') edit('task');
    else if (id === 'new-reminder') edit('reminder');
    else if (id === 'people') onPeople();
    else if (id === 'assessments') onAssessments();
  }
  async function star(favorite: Favorite) {
    await preference(
      'favorites',
      (preferences.favorites || []).some(f => f.id === favorite.id)
        ? preferences.favorites!.filter(f => f.id !== favorite.id)
        : [...(preferences.favorites || []), favorite],
    );
  }
  const starred = (id: string) => (preferences.favorites || []).some(f => f.id === id);
  function baseRows(kind: ModuleKind): { id: string }[] {
    if (kind === 'notes' || kind === 'grundschema' || kind === 'planning') return [];
    if (kind === 'favorites')
      return (preferences.favorites || []).filter(
        f =>
          !f.documentId &&
          (!data.allowedModules || !f.view || f.view === 'overview' || data.allowedModules.includes(f.view)),
      );
    if (kind === 'shortcuts')
      return (preferences.shortcuts || ['new-notice', 'new-task'])
        .filter(
          id =>
            id !== 'people' &&
            (!shortcutModule[id] || !data.allowedModules || data.allowedModules.includes(shortcutModule[id])),
        )
        .map(id => ({ id }));
    const name =
      kind === 'notices' ? 'notice' : kind === 'tasks' ? 'task' : kind === 'reminders' ? 'reminder' : 'introduction';
    const rows = find(name);
    return kind === 'tasks' || kind === 'reminders'
      ? [...rows].sort(
          (a, b) => Number(a.data.done) - Number(b.data.done) || (a.data.due || 'z').localeCompare(b.data.due || 'z'),
        )
      : rows;
  }
  function scopedRows(kind: 'tasks' | 'reminders') {
    const scope = kind === 'tasks' ? taskScope : reminderScope;
    return (baseRows(kind) as PanelItem[]).filter(item =>
      scope === 'private' ? item.ownerEmail === user.email : item.ownerEmail === null,
    );
  }
  function itemScopeLinks(kind: 'tasks' | 'reminders') {
    return (
      <NoteLinks
        scope={kind === 'tasks' ? taskScope : reminderScope}
        onChange={kind === 'tasks' ? setTaskScope : setReminderScope}
        label={kind === 'tasks' ? 'Välj uppgifter' : 'Välj påminnelser'}
        disabled={busy || panelEditing || sortingKind === kind}
      />
    );
  }
  function ordered<T extends { id: string }>(kind: ModuleKind, rows: T[]): T[] {
    return sortPanelRows(rows, (panelEditing || sortingKind === kind ? sortDraft : preferences.orders)?.[kind]);
  }
  function orderRow(kind: ModuleKind, id: string, title: string, content: React.ReactNode) {
    const enabled = sortEnabled(kind),
      preview = <div className="panel-ordered-content">{content}</div>;
    return (
      <div
        className={
          'panel-ordered-row ' + (enabled ? 'is-sortable ' : '') + (rowSort.isDragging(kind, id) ? 'is-dragging' : '')
        }
        key={id}
        data-live-sort-id={id}
        data-live-sort-group={kind}
      >
        <div className="panel-ordered-content" inert={enabled ? true : undefined}>
          {content}
        </div>
        {enabled && (
          <div className="panel-order-actions">
            <button
              type="button"
              className="panel-order-grip"
              aria-label={'Dra ' + title}
              title={'Dra ' + title}
              {...rowSort.handlers(id, kind, preview)}
            >
              <GripVertical size={17} />
            </button>
          </div>
        )}
      </div>
    );
  }

  function itemTools(item: PanelItem) {
    return (
      <span className="panel-row-actions">
        <button
          disabled={readOnly || busy}
          aria-label={'Redigera ' + item.data.title}
          onClick={() => edit(item.kind, item)}
        >
          <Pencil size={16} />
        </button>
        <button
          disabled={readOnly || busy}
          aria-label={'Ta bort ' + item.data.title}
          onClick={() => {
            if (confirm('Ta bort ”' + item.data.title + '”?'))
              void act(() =>
                panelRequest('/api/panel', 'POST', { action: 'delete', id: item.id, revision: item.revision }),
              );
          }}
        >
          <Trash2 size={16} />
        </button>
      </span>
    );
  }
  function notice(item: PanelItem, compact = false) {
    const read = data.reads.some(r => r.noticeId === item.id && r.userEmail === user.email),
      readers = data.reads
        .filter(r => r.noticeId === item.id)
        .map(r => data.users.find(u => u.email === r.userEmail)?.name)
        .filter(Boolean);
    return (
      <article className="panel-notice" key={item.id}>
        <div>
          <strong>
            {!read && <i className="panel-unread" />}
            {item.data.important && <Pin size={15} />} {item.data.title}
          </strong>
          {!compact && itemTools(item)}
        </div>
        <p>{item.data.body}</p>
        <small>
          {data.users.find(u => u.email === item.updatedBy)?.name || 'Instruktör'} · {panelDate(item.updatedAt)}
        </small>
        <div className="panel-inline-actions">
          <button
            disabled={read || readOnly || busy}
            onClick={() => void act(() => panelRequest('/api/panel', 'POST', { action: 'read', id: item.id }))}
          >
            {read ? (
              <>
                <Check size={15} /> Läst
              </>
            ) : (
              'Markera som läst'
            )}
          </button>
          <small title={readers.join(', ')}>
            {readers.length} av {data.users.length} har läst
          </small>
        </div>
      </article>
    );
  }
  function task(item: PanelItem, compact = false) {
    return (
      <article
        className={
          'panel-task ' +
          (item.data.done ? 'done ' : '') +
          (itemIsOverdue(item.data, now, item.updatedAt) ? 'is-overdue' : '')
        }
        key={item.id}
      >
        <input
          type="checkbox"
          aria-label={'Klarmarkera ' + item.data.title}
          checked={!!item.data.done}
          disabled={readOnly || busy}
          onChange={e =>
            void act(() =>
              panelRequest('/api/panel', 'POST', {
                action: 'save',
                id: item.id,
                revision: item.revision,
                data: { ...item.data, done: e.target.checked },
              }),
            )
          }
        />
        <div>
          <strong>{item.data.title}</strong>
          {!compact && item.data.body && <p>{item.data.body}</p>}
          <small className={itemIsOverdue(item.data, now, item.updatedAt) ? 'panel-overdue' : ''}>
            {item.data.due ? panelDate(item.data.due) : 'Inget datum'}
            {item.data.assignee ? ' · ' + (data.users.find(u => u.email === item.data.assignee)?.name || '') : ''}
          </small>
        </div>
        {!compact && itemTools(item)}
      </article>
    );
  }
  async function toggleIntro(id: string, checked: boolean) {
    if (readOnly || busy) return;
    const target = cacheKey,
      previous = preferences.introduction || {},
      next = { ...previous, [id]: checked };
    setBusy(true);
    setError('');
    setData(old => ({ ...old, preferences: { ...old.preferences, introduction: next } }));
    try {
      await panelRequest('/api/panel', 'POST', {
        action: 'preference',
        key: 'introduction',
        value: next,
        revision: data.preferenceRevision,
      });
      await reload();
    } catch (e) {
      if (active.current && accountKey.current === target) {
        setData(old => ({ ...old, preferences: { ...old.preferences, introduction: previous } }));
        setError((e as Error).message);
      }
    } finally {
      if (active.current && accountKey.current === target) setBusy(false);
    }
  }
  function intro(item: PanelItem, compact = false) {
    const done = !!preferences.introduction?.[item.id];
    return (
      <article className="panel-task" key={item.id}>
        <input
          type="checkbox"
          aria-label={'Klarmarkera introduktion: ' + item.data.title}
          checked={done}
          disabled={readOnly || busy}
          onChange={e => void toggleIntro(item.id, e.target.checked)}
        />
        <div>
          <strong>{item.data.title}</strong>
          <p>{item.data.body}</p>
        </div>
        {!compact && itemTools(item)}
      </article>
    );
  }
  const introItems = find('introduction'),
    introDone = introItems.filter(i => preferences.introduction?.[i.id]).length;
  function moduleContent(kind: ModuleKind) {
    const target: Partial<Record<ModuleKind, PanelView>> = {
      notices: 'notices',
      tasks: 'tasks',
      introduction: 'introduction',
      reminders: 'reminders',
    };
    return (
      <>
        {kind === 'planning' && <Planning user={user} compact />}
        {kind === 'grundschema' && <GrundschemaPreview user={user} />}
        {kind === 'notices' &&
          ordered('notices', find('notice'))
            .slice(0, 3)
            .map(i => orderRow('notices', i.id, i.data.title, notice(i, true)))}
        {(kind === 'tasks' || kind === 'reminders') &&
          ordered(kind, scopedRows(kind))
            .filter(i => !i.data.done)
            .slice(0, 10)
            .map(i => orderRow(kind, i.id, i.data.title, task(i, true)))}
        {kind === 'introduction' && (
          <>
            <strong>
              {introDone} av {introItems.length} klara
            </strong>
            <progress value={introDone} max={introItems.length || 1} />
            <div className="panel-intro-checklist">
              {ordered('introduction', introItems).map(i =>
                orderRow('introduction', i.id, i.data.title, intro(i, true)),
              )}
            </div>
          </>
        )}
        {kind === 'favorites' &&
          ordered('favorites', baseRows('favorites') as Favorite[]).map(f =>
            orderRow(
              'favorites',
              f.id,
              f.title,
              <div className="panel-favorite" key={f.id}>
                <button
                  onClick={() => {
                    setFavoriteList(false);
                    onView(f.view || 'overview');
                  }}
                >
                  <Star size={16} />
                  {f.title}
                </button>
                <button
                  aria-label={'Ta bort favorit ' + f.title}
                  disabled={readOnly}
                  onClick={() => void act(() => star(f))}
                >
                  <X size={14} />
                </button>
              </div>,
            ),
          )}
        {kind === 'notes' && (
          <NotesPreview scope={noteScope} user={user.email} readonly={readOnly} onOpen={() => onView('notes')} />
        )}
        {kind === 'shortcuts' && (
          <>
            <div className="panel-shortcuts">
              {ordered('shortcuts', baseRows('shortcuts')).map(({ id }) =>
                orderRow(
                  'shortcuts',
                  id,
                  shortcuts[id],
                  <button disabled={readOnly} data-mutation onClick={() => runShortcut(id)}>
                    <Plus size={16} />
                    {shortcuts[id]}
                  </button>,
                ),
              )}
            </div>
            <button
              disabled={readOnly || panelEditing || sortingKind === 'shortcuts'}
              onClick={() => setShortcutEdit(true)}
            >
              Anpassa snabbåtgärder
            </button>
          </>
        )}
      </>
    );
  }
  const titles: Record<PanelView, string> = {
    overview: 'Instruktörspanelen',
    grundschema: 'Grundschema',
    planning: 'Planering',
    notes: 'Anteckningar',
    tasks: 'Att göra',
    notices: 'Anslagstavla',
    introduction: 'Introduktion för nya instruktörer',
    reminders: 'Påminnelser',
  };
  return (
    <div className="instructor-hub" ref={viewRef}>
      {view !== 'overview' && (
        <MobileModuleBack
          onBack={async () => {
            if (!window.dispatchEvent(new Event('tc-before-module-leave', { cancelable: true }))) return;
            await flushPlanning();
            await flushNotes();
            onView('overview');
          }}
          onError={setError}
        />
      )}
      {rowSort.overlay}
      {error && (
        <div className="formerror" role="alert">
          {error}
          <button onClick={() => void act(reload)}>Försök igen</button>
        </div>
      )}
      {!loaded ? (
        <p>Läser instruktörspanelen…</p>
      ) : view !== 'overview' && data.allowedModules && !data.allowedModules.includes(view) ? (
        <p>Du har inte tillgång till den här modulen.</p>
      ) : view === 'planning' ? (
        <Planning user={user} />
      ) : view === 'grundschema' ? (
        <Grundschema user={user} />
      ) : view === 'notes' ? (
        <NotesEditor
          scope={noteScope}
          onScope={setNoteScope}
          user={user.email}
          readonly={readOnly}
          onBack={() => onView('overview')}
        />
      ) : (
        <>
          <div className="pagehead">
            <div>
              {view !== 'overview' && <div className="eyebrow">TC BODEN</div>}
              <div className="panel-view-title">
                <h1>{titles[view]}</h1>
                {(view === 'tasks' || view === 'reminders') && itemScopeLinks(view)}
              </div>
            </div>
            <div className="panel-inline-actions" ref={view === 'overview' ? setToolbarHost : undefined}>
              {view !== 'overview' && (
                <button
                  className="primary"
                  disabled={readOnly || busy}
                  data-mutation
                  onClick={() =>
                    edit(
                      view === 'tasks'
                        ? 'task'
                        : view === 'notices'
                          ? 'notice'
                          : view === 'introduction'
                            ? 'introduction'
                            : 'reminder',
                    )
                  }
                >
                  <Plus size={17} />
                  {view === 'notices'
                    ? 'Nytt anslag'
                    : view === 'introduction'
                      ? 'Nytt steg'
                      : view === 'reminders'
                        ? 'Ny påminnelse'
                        : 'Ny uppgift'}
                </button>
              )}
              {view !== 'overview' && sortToolbar(view)}
            </div>
          </div>
          {view === 'overview' ? (
            <PanelLayout
              allowed={data.allowedModules}
              toolbarHost={toolbarHost}
              renderHeaderAction={kind =>
                kind === 'notes' ? (
                  <NoteLinks scope={noteScope} onChange={setNoteScope} />
                ) : kind === 'tasks' || kind === 'reminders' ? (
                  itemScopeLinks(kind)
                ) : null
              }
              onOpen={kind => {
                if (kind === 'shortcuts') setShortcutEdit(true);
                else if (kind === 'favorites') setFavoriteList(true);
                else onView(kind);
              }}
              saved={preferences.layout}
              readonly={readOnly}
              onSave={savePanel}
              onEditChange={value => {
                setPanelEditing(value);
                if (value) beginDraft();
                else cancelSort();
              }}
              render={moduleContent}
            />
          ) : (
            <>
              <div className="search">
                <Search size={18} />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={'Sök ' + titles[view].toLocaleLowerCase('sv') + '…'}
                  aria-label={'Sök ' + titles[view]}
                />
              </div>
              {view === 'notices' && (
                <div className="panel-full-list" data-live-sort-list>
                  {ordered('notices', find('notice'))
                    .filter(matches)
                    .map(i => orderRow('notices', i.id, i.data.title, notice(i)))}
                </div>
              )}
              {(view === 'tasks' || view === 'reminders') && (
                <div className="panel-full-list" data-live-sort-list>
                  {ordered(view, scopedRows(view))
                    .filter(matches)
                    .map(i => orderRow(view === 'tasks' ? 'tasks' : 'reminders', i.id, i.data.title, task(i)))}
                </div>
              )}
              {view === 'introduction' && (
                <>
                  <div className="panel-intro-progress">
                    <strong>
                      Din introduktion · {introDone} av {introItems.length} klara
                    </strong>
                    <progress value={introDone} max={introItems.length || 1} />
                  </div>
                  <div className="panel-full-list" data-live-sort-list>
                    {ordered('introduction', introItems)
                      .filter(matches)
                      .map(i => orderRow('introduction', i.id, i.data.title, intro(i)))}
                  </div>
                </>
              )}
            </>
          )}
          {view !== 'overview' && !data.items.length && (
            <p className="empty">Här är det tomt ännu. Lägg till det första innehållet med knappen ovan.</p>
          )}
        </>
      )}
      {favoriteList && (
        <div className="modalback">
          <div
            className="modal panel-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Mina favoriter"
            data-live-sort-list
          >
            <h2>Mina favoriter</h2>
            {sortToolbar('favorites')}
            {moduleContent('favorites')}
            <button
              onClick={() => {
                setFavoriteList(false);
                cancelSort();
              }}
            >
              Stäng
            </button>
          </div>
        </div>
      )}
      {editing && (
        <div className="modalback">
          <form
            className="modal panel-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Redigera modulinnehåll"
            onSubmit={e => {
              e.preventDefault();
              void act(async () => {
                await panelRequest('/api/panel', 'POST', {
                  action: 'save',
                  kind: editing.kind,
                  id: editing.item?.id,
                  revision: editing.item?.revision,
                  scope: editing.scope,
                  data: editing,
                });
                setEditing(null);
              });
            }}
          >
            <div className="sectionhead">
              <h2>{editing.item ? 'Redigera' : 'Lägg till'} </h2>
              <button type="button" aria-label="Stäng" onClick={() => setEditing(null)}>
                <X size={20} />
              </button>
            </div>
            <label>
              Rubrik
              <input
                required
                maxLength={300}
                value={editing.title}
                onChange={e => setEditing({ ...editing, title: e.target.value })}
              />
            </label>
            <label>
              Text
              <textarea
                rows={5}
                maxLength={30000}
                value={editing.body}
                onChange={e => setEditing({ ...editing, body: e.target.value })}
              />
            </label>
            {['task', 'reminder'].includes(editing.kind) && (
              <>
                <label>
                  Datum och tid
                  <input
                    type="datetime-local"
                    value={editing.due}
                    onChange={e => setEditing({ ...editing, due: e.target.value })}
                  />
                </label>
                {editing.kind === 'task' && (
                  <label>
                    Ansvarig
                    <select
                      value={editing.assignee}
                      onChange={e => setEditing({ ...editing, assignee: e.target.value })}
                    >
                      <option value="">Ingen vald</option>
                      {data.users.map(u => (
                        <option value={u.email} key={u.email}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {editing.kind === 'notice' && (
              <label className="panel-check">
                <input
                  type="checkbox"
                  checked={editing.important}
                  onChange={e => setEditing({ ...editing, important: e.target.checked })}
                />{' '}
                Viktigt anslag
              </label>
            )}
            <button className="primary" disabled={busy}>
              Spara
            </button>
            {error && (
              <p role="alert" className="formerror">
                {error}
              </p>
            )}
          </form>
        </div>
      )}
      {shortcutEdit && (
        <div className="modalback">
          <div
            className="modal panel-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Mina snabbåtgärder"
            data-live-sort-list
          >
            <h2>Mina snabbåtgärder</h2>
            {sortToolbar('shortcuts')}
            {sortingKind === 'shortcuts' ? (
              moduleContent('shortcuts')
            ) : (
              <>
                {Object.entries(shortcuts)
                  .filter(
                    ([id]) =>
                      !shortcutModule[id] || !data.allowedModules || data.allowedModules.includes(shortcutModule[id]),
                  )
                  .map(([id, label]) => (
                    <label className="panel-check" key={id}>
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={(preferences.shortcuts || ['new-notice', 'new-task']).includes(id)}
                        onChange={e =>
                          void act(() =>
                            preference(
                              'shortcuts',
                              e.target.checked
                                ? [...(preferences.shortcuts || ['new-notice', 'new-task']), id]
                                : (preferences.shortcuts || ['new-notice', 'new-task']).filter(v => v !== id),
                            ),
                          )
                        }
                      />
                      {label}
                    </label>
                  ))}
              </>
            )}
            <button
              onClick={() => {
                setShortcutEdit(false);
                cancelSort();
              }}
            >
              Stäng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
