'use client';
import MomentVisibilityButton, { HiddenMomentBadge } from './moment-visibility-button';
import { useEffect, useRef, useState } from 'react';
import MomentBoard, { persistBoard } from './moment-board';
import SortableList, { persistOrder } from './sortable-list';
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { CHEF_CATEGORY_ID, type IUMoment, type IUKind, type IUOperationalCategory } from './iu-types';
/**
 * scope 'chef': only Ämnen till chef (Obligatoriska ämnen), without new categories.
 * scope 'operative': every other category (the Operativ scenario).
 * Moves and category order still send the whole board, as the server requires.
 */
export default function IUMomentEditor({
  kind,
  moments,
  categories: allCategories,
  addSignal,
  onChanged,
  scope,
}: {
  kind: IUKind;
  moments: IUMoment[];
  categories: IUOperationalCategory[];
  addSignal: number;
  onChanged: () => Promise<void>;
  scope?: 'chef' | 'operative';
}) {
  const inScope = (categoryId: string | null | undefined) =>
    !scope || (scope === 'chef' ? categoryId === CHEF_CATEGORY_ID : categoryId !== CHEF_CATEGORY_ID);
  const categories = allCategories.filter(c => inScope(c.id));
  const [editing, setEditing] = useState<Partial<IUMoment> | null>(null),
    [categoryForm, setCategoryForm] = useState<{ id?: string; title: string } | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const lastAdd = useRef(addSignal);
  function newMoment(categoryId: string | null = null) {
    setEditing({ kind, section: 'op', operationalCategoryId: categoryId, title: '', description: '', maxScore: null });
    setMessage('');
  }
  useEffect(() => {
    if (lastAdd.current === addSignal) return;
    lastAdd.current = addSignal;
    if (addSignal) newMoment(scope === 'chef' ? CHEF_CATEGORY_ID : categories[0]?.id || null);
  }, [addSignal]);
  useEffect(() => {
    setEditing(null);
    setCategoryForm(null);
    setMessage('');
  }, [kind]);
  async function request(url: string, method: string, body: unknown) {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const value = await res.json();
    if (!res.ok) throw Error(value.error || 'Ett fel uppstod');
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      await request('/api/personnel/moments', editing.id ? 'PUT' : 'POST', editing);
      await onChanged();
      setEditing(null);
      setMessage('IU-momentet är sparat.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(moment: IUMoment) {
    if (
      !window.confirm(`Ta bort ”${moment.title}” från nya uppföljningar? Tidigare sparade protokoll behåller momentet.`)
    )
      return;
    setBusy(true);
    try {
      await request('/api/personnel/moments', 'DELETE', { id: moment.id });
      await onChanged();
      setMessage('IU-momentet har tagits bort från nya uppföljningar.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryForm) return;
    setBusy(true);
    try {
      await request('/api/personnel/operational-categories', categoryForm.id ? 'PUT' : 'POST', categoryForm);
      await onChanged();
      setCategoryForm(null);
      setMessage('Kategorin är sparad.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeCategory(category: IUOperationalCategory) {
    if (
      !window.confirm(
        `Ta bort kategorin ”${category.title}”? Momenten behålls under Utan kategori. Tidigare sparade protokoll påverkas inte.`,
      )
    )
      return;
    setBusy(true);
    try {
      await request('/api/personnel/operational-categories', 'DELETE', { id: category.id });
      await onChanged();
      setMessage('Kategorin är borttagen. Momenten finns kvar under Utan kategori.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const operative = moments.filter(moment => moment.kind === kind),
    known = new Set(allCategories.map(category => category.id));
  const allGroups = [
    ...allCategories.map(category => ({
      ...category,
      rows: operative.filter(moment => moment.operationalCategoryId === category.id),
    })),
    {
      id: 'uncategorized',
      title: 'Utan kategori',
      position: 0,
      rows: operative.filter(moment => !moment.operationalCategoryId || !known.has(moment.operationalCategoryId)),
    },
  ];
  const groups = allGroups.filter(g => (g.id === 'uncategorized' ? scope !== 'chef' : inScope(g.id))),
    outside = allGroups.filter(g => !groups.includes(g)).map(g => ({ id: g.id, title: g.title, rows: g.rows }));
  return (
    <>
      {scope !== 'chef' && (
        <div className="iucategorytoolbar">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              setMessage('');
              setCategoryForm({ title: '' });
            }}
          >
            <Plus size={17} /> Ny kategori
          </button>
        </div>
      )}
      <MomentBoard
        groups={groups}
        disabled={busy}
        onCategories={async (ids, before) => {
          // Reordering within the shown categories keeps the hidden ones in their places.
          const all = allCategories.map(c => c.id),
            shown = before.filter(id => id !== 'uncategorized'),
            order = ids.filter(id => id !== 'uncategorized'),
            slots = all.map((id, i) => (shown.includes(id) ? i : -1)).filter(i => i >= 0),
            next = [...all];
          slots.forEach((slot, i) => {
            next[slot] = order[i];
          });
          await persistOrder('iu-categories', next, all);
          await onChanged();
        }}
        onMove={async (next, before) => {
          await persistBoard('iu', 'op', [...next, ...outside], [...before, ...outside]);
          await onChanged();
        }}
        renderHeader={(group, handle) => (
          <>
            {handle}
            {categoryForm?.id === group.id ? (
              <form className="category-inline-edit" onSubmit={saveCategory}>
                <input
                  autoFocus
                  aria-label="Kategorinamn"
                  required
                  maxLength={180}
                  value={categoryForm.title}
                  onChange={e => setCategoryForm({ ...categoryForm, title: e.target.value })}
                />
                <button disabled={busy} className="primary">
                  Spara
                </button>
                <button className="cancel-button" type="button" disabled={busy} onClick={() => setCategoryForm(null)}>
                  Avbryt
                </button>
              </form>
            ) : (
              <>
                <h3>{group.title}</h3>
                {group.id !== 'uncategorized' && (
                  <div className="momentactions categoryorderactions">
                    <button
                      type="button"
                      className="editicon"
                      disabled={busy}
                      onClick={() => setCategoryForm({ id: group.id, title: group.title })}
                      aria-label={'Redigera kategori ' + group.title}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      type="button"
                      className="editicon deleteicon"
                      disabled={busy}
                      onClick={() => removeCategory({ ...group, position: 0 })}
                      aria-label={'Ta bort kategori ' + group.title}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
        renderMoment={(moment, handle) => (
          <div className={'student ' + (moment.hidden ? 'hiddenmomentrow' : '')}>
            {handle}
            <span>
              <strong>{moment.title}</strong>
              <HiddenMomentBadge hidden={moment.hidden} />
            </span>
            <div className="momentactions">
              <MomentVisibilityButton
                area="iu-op"
                id={moment.id}
                title={moment.title}
                hidden={moment.hidden}
                disabled={busy}
                onChanged={onChanged}
              />
              <button
                type="button"
                className="editicon"
                disabled={busy}
                onClick={() => setEditing({ ...moment })}
                aria-label={'Redigera ' + moment.title}
              >
                <Pencil size={17} />
              </button>
              <button
                type="button"
                className="editicon deleteicon"
                disabled={busy}
                onClick={() => remove(moment)}
                aria-label={'Ta bort ' + moment.title}
              >
                <Trash2 size={17} />
              </button>
            </div>
          </div>
        )}
      />
      {message && (
        <p className="personnelnotice" role="status">
          {message}
        </p>
      )}
      {editing && (
        <div
          className="modalback"
          onClick={() => {
            if (!busy) setEditing(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="iu-moment-title"
            className="modal momentmodal"
            onClick={e => e.stopPropagation()}
            onSubmit={save}
          >
            <h2 id="iu-moment-title">{editing.id ? 'Redigera IU-moment' : 'Nytt IU-moment'}</h2>
            <label>
              Rubrik
              <input
                required
                autoFocus
                maxLength={180}
                value={editing.title || ''}
                onChange={e => setEditing({ ...editing, title: e.target.value })}
              />
            </label>
            <label>
              Kategori
              <select
                value={editing.operationalCategoryId || ''}
                onChange={e => setEditing({ ...editing, operationalCategoryId: e.target.value || null })}
              >
                {scope !== 'chef' && <option value="">Utan kategori</option>}
                {categories.map(category => (
                  <option key={category.id} value={category.id}>
                    {category.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Beskrivning
              <textarea
                rows={8}
                maxLength={10000}
                value={editing.description || ''}
                onChange={e => setEditing({ ...editing, description: e.target.value })}
              />
            </label>
            <div className="modalactions">
              <button className="cancel-button" type="button" disabled={busy} onClick={() => setEditing(null)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy}>
                Spara moment
              </button>
            </div>
            {message && <p role="alert">{message}</p>}
          </form>
        </div>
      )}
      {categoryForm && !categoryForm.id && (
        <div
          className="modalback"
          onClick={() => {
            if (!busy) setCategoryForm(null);
          }}
        >
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="iu-category-title"
            onClick={e => e.stopPropagation()}
            onSubmit={saveCategory}
          >
            <h2 id="iu-category-title">{categoryForm.id ? 'Redigera kategori' : 'Ny kategori'}</h2>
            <label>
              Kategorinamn
              <input
                autoFocus
                required
                maxLength={180}
                value={categoryForm.title}
                onChange={e => setCategoryForm({ ...categoryForm, title: e.target.value })}
              />
            </label>
            <div className="modalactions">
              <button className="cancel-button" type="button" disabled={busy} onClick={() => setCategoryForm(null)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy}>
                Spara kategori
              </button>
            </div>
            {message && <p role="alert">{message}</p>}
          </form>
        </div>
      )}
    </>
  );
}
