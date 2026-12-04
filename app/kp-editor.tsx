'use client';
import { useRefreshCurrent } from './refresh-current';
import MomentVisibilityButton, { HiddenMomentBadge } from './moment-visibility-button';
import { useEffect, useState, useRef } from 'react';
import MomentBoard, { persistBoard } from './moment-board';
import SortableList, { persistOrder } from './sortable-list';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { kpRequest, kpBody } from './kp-client';
import { examMomentGroups } from './exam-types';
import type { ExamCategory, ExamMoment as KPMoment } from './exam-types';
export default function KPEditor({
  kind,
  addSignal,
  endpoint = '/api/kp/templates',
  label = kind,
  allowEmpty = false,
  categories,
  categoryForm,
  onCategoryForm,
  onSaveCategory,
  onRemoveCategory,
  onCategoryChanged,
}: {
  categoryForm?: { id?: string; title: string } | null;
  onCategoryForm?: (v: { id?: string; title: string } | null) => void;
  onSaveCategory?: (e: React.FormEvent) => Promise<void>;
  onRemoveCategory?: (v: ExamCategory) => Promise<void>;
  onCategoryChanged?: () => Promise<void>;
  kind: string;
  addSignal: number;
  endpoint?: string;
  label?: string;
  allowEmpty?: boolean;
  categories?: ExamCategory[];
}) {
  const lastSignal = useRef(addSignal);
  const [moments, setMoments] = useState<KPMoment[]>([]),
    [editing, setEditing] = useState<KPMoment | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [loading, setLoading] = useState(true);
  async function reload() {
    setMoments(await kpRequest(endpoint + '?kind=' + encodeURIComponent(kind)));
  }
  useRefreshCurrent(reload);
  useEffect(() => {
    let active = true;
    setEditing(null);
    setLoading(true);
    kpRequest(endpoint + '?kind=' + encodeURIComponent(kind))
      .then(v => {
        if (active) setMoments(v);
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
  }, [kind]);
  useEffect(() => {
    if (addSignal !== lastSignal.current) {
      lastSignal.current = addSignal;
      setEditing({
        id: '',
        kind,
        title: '',
        description: '',
        position: 0,
        children: [{ id: '', title: '', position: 1 }],
      });
    }
  }, [addSignal]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await kpRequest(
        endpoint,
        kpBody('POST', {
          ...editing,
          id: editing.id || undefined,
          children: editing.children.map(c => ({ ...c, id: c.id || undefined })),
        }),
      );
      await reload();
      setEditing(null);
      setMessage('Momentet är sparat.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(m: KPMoment) {
    if (
      !window.confirm(
        `Ta bort momentet ”${m.title}” och dess delmoment från ${label}? Sparade utskriftsunderlag bevaras.`,
      )
    )
      return;
    setBusy(true);
    try {
      await kpRequest(endpoint, kpBody('DELETE', { id: m.id, kind }));
      await reload();
      setMessage('Momentet har tagits bort.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const renderMoment = (m: KPMoment, handle: React.ReactNode) => (
    <div className={'student ' + (m.hidden ? 'hiddenmomentrow' : '')}>
      {handle}
      <span>
        <strong>{m.title}</strong>
        <HiddenMomentBadge hidden={m.hidden} />
        {m.children.length > 0 && <small>{m.children.length} delmoment</small>}
      </span>
      <div className="momentactions">
        <MomentVisibilityButton
          area="exam"
          id={m.id}
          title={m.title}
          hidden={m.hidden}
          disabled={busy}
          onChanged={reload}
        />
        <button
          className="editicon"
          aria-label={'Redigera ' + m.title}
          onClick={() => setEditing({ ...m, children: m.children.map(c => ({ ...c })) })}
        >
          <Pencil size={17} />
        </button>
        <button
          className="editicon deleteicon"
          disabled={busy}
          aria-label={'Ta bort ' + m.title}
          onClick={() => remove(m)}
        >
          <Trash2 size={17} />
        </button>
      </div>
    </div>
  );
  const known = new Set(categories?.map(c => c.id));
  const boardGroups = [
    ...(categories || []).map(c => ({ ...c, rows: moments.filter(m => m.categoryId === c.id) })),
    {
      id: 'uncategorized',
      title: 'Utan kategori',
      rows: moments.filter(m => !m.categoryId || !known.has(m.categoryId)),
    },
  ];
  return (
    <>
      {message && <p role="status">{message}</p>}
      {loading ? (
        <p>Läser in moment…</p>
      ) : categories ? (
        <MomentBoard
          groups={boardGroups}
          disabled={busy}
          onMove={async (next, before) => {
            await persistBoard('exam', kind, next, before);
            await reload();
          }}
          onCategories={async (ids, before) => {
            await persistOrder(
              'exam-categories',
              ids.filter(id => id !== 'uncategorized'),
              before.filter(id => id !== 'uncategorized'),
            );
            await onCategoryChanged?.();
          }}
          renderMoment={renderMoment}
          renderHeader={(group, handle) => (
            <>
              {handle}
              {categoryForm?.id === group.id ? (
                <form className="category-inline-edit" onSubmit={onSaveCategory}>
                  <input
                    autoFocus
                    required
                    aria-label="Kategorinamn"
                    maxLength={180}
                    value={categoryForm.title}
                    onChange={e => onCategoryForm?.({ ...categoryForm, title: e.target.value })}
                  />
                  <button className="primary">Spara</button>
                  <button className="cancel-button" type="button" onClick={() => onCategoryForm?.(null)}>
                    Avbryt
                  </button>
                </form>
              ) : (
                <>
                  <h3>{group.title}</h3>
                  {group.id !== 'uncategorized' && (
                    <div className="momentactions">
                      <button
                        className="editicon"
                        aria-label={'Redigera kategori ' + group.title}
                        onClick={() => onCategoryForm?.({ id: group.id, title: group.title })}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        className="editicon deleteicon"
                        aria-label={'Ta bort kategori ' + group.title}
                        onClick={() => void onRemoveCategory?.({ id: group.id, title: group.title })}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        />
      ) : (
        <>
          {examMomentGroups({ id: kind, title: label, part: categories ? 'op' : 'simulator', categories, moments }).map(
            section => (
              <section key={section.id} className={categories ? 'personnelcard iuassessmentcategory' : undefined}>
                {section.title && <h3 className="iuassessmentcategorytitle">{section.title}</h3>}
                <SortableList
                  className="studentlist"
                  items={section.moments}
                  disabled={busy}
                  onReorder={async (ids, before) => {
                    const merge = (order: string[]) => {
                      let i = 0;
                      return moments.map(m => (before.includes(m.id) ? order[i++] : m.id));
                    };
                    await persistOrder(
                      (endpoint.includes('/exam/') ? 'exam-moments:' : 'kp-moments:') + kind,
                      merge(ids),
                      merge(before),
                    );
                    await reload();
                  }}
                  render={(m, handle) => (
                    <div className={'student ' + (m.hidden ? 'hiddenmomentrow' : '')} key={m.id}>
                      {handle}
                      <span>
                        <strong>{m.title}</strong>
                        <HiddenMomentBadge hidden={m.hidden} />
                        <small>{m.children.length} delmoment</small>
                      </span>
                      <div className="momentactions">
                        <MomentVisibilityButton
                          area={endpoint.includes('/exam/') ? 'exam' : 'kp'}
                          id={m.id}
                          title={m.title}
                          hidden={m.hidden}
                          disabled={busy}
                          onChanged={reload}
                        />
                        <button
                          className="editicon"
                          aria-label={'Redigera ' + m.title}
                          onClick={() => setEditing({ ...m, children: m.children.map(c => ({ ...c })) })}
                        >
                          <Pencil size={17} />
                        </button>
                        <button
                          className="editicon deleteicon"
                          disabled={busy}
                          aria-label={'Ta bort ' + m.title}
                          onClick={() => remove(m)}
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                  )}
                />
              </section>
            ),
          )}
        </>
      )}
      {!loading && !moments.length && <p className="empty">Inga moment ännu. Välj Nytt moment.</p>}
      {editing && (
        <div
          className="modalback"
          onClick={() => {
            if (!busy) setEditing(null);
          }}
        >
          <form
            className="modal kpeditmodal"
            role="dialog"
            aria-modal="true"
            aria-label="Redigera KP-moment"
            onClick={e => e.stopPropagation()}
            onSubmit={save}
          >
            <h2>
              {editing.id ? 'Redigera moment' : 'Nytt moment'} · {label}
            </h2>
            <fieldset disabled={busy} className="followupformfields">
              <label>
                Momentets namn
                <input
                  autoFocus
                  required
                  maxLength={300}
                  value={editing.title}
                  onChange={e => setEditing({ ...editing, title: e.target.value })}
                />
              </label>
              <label>
                Beskrivning
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={editing.description}
                  onChange={e => setEditing({ ...editing, description: e.target.value })}
                />
              </label>
              {categories && (
                <label>
                  Kategori
                  <select
                    value={editing.categoryId || ''}
                    onChange={e => setEditing({ ...editing, categoryId: e.target.value || null })}
                  >
                    <option value="">Utan kategori</option>
                    {categories.map(c => (
                      <option value={c.id} key={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <h3>Delmoment</h3>
              {editing.children.map((c, i) => (
                <div className="kpeditrow" key={c.id || 'new-' + i}>
                  <label>
                    Delmoment {i + 1}
                    <textarea
                      rows={2}
                      required
                      maxLength={2000}
                      value={c.title}
                      onChange={e =>
                        setEditing({
                          ...editing,
                          children: editing.children.map((child, index) =>
                            index === i ? { ...child, title: e.target.value } : child,
                          ),
                        })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="editicon deleteicon"
                    aria-label={'Ta bort delmoment ' + (i + 1)}
                    onClick={() => {
                      if (window.confirm('Ta bort delmomentet från underlaget?'))
                        setEditing({ ...editing, children: editing.children.filter((_, index) => index !== i) });
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setEditing({
                    ...editing,
                    children: [...editing.children, { id: '', title: '', position: editing.children.length + 1 }],
                  })
                }
              >
                <Plus size={17} /> Lägg till delmoment
              </button>
              <div className="modalactions">
                <button className="cancel-button" type="button" onClick={() => setEditing(null)}>
                  Avbryt
                </button>
                <button className="primary" disabled={busy || (!allowEmpty && !editing.children.length)}>
                  Spara moment
                </button>
              </div>
            </fieldset>
          </form>
        </div>
      )}
    </>
  );
}
