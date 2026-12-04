'use client';
import { useRefreshCurrent } from './refresh-current';
import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import SortableList, { persistOrder } from './sortable-list';
import KPEditor from './kp-editor';
import { kpRequest, kpBody } from './kp-client';
import type { ExamCategory, ExamGroup } from './exam-types';
export default function ExamEditor({ addSignal }: { addSignal: number }) {
  const [groups, setGroups] = useState<ExamGroup[]>([]),
    [part, setPart] = useState<'op' | 'simulator'>('op'),
    [scenario, setScenario] = useState(''),
    [editing, setEditing] = useState<{ id?: string; title: string } | null>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  async function reload() {
    const v: ExamGroup[] = await kpRequest('/api/exam/templates');
    setGroups(v);
    setScenario(old => (v.some(g => g.id === old) ? old : v.find(g => g.part === 'simulator')?.id || ''));
  }
  useRefreshCurrent(reload);
  useEffect(() => {
    reload().catch(e => setMessage(e.message));
  }, []);
  const [categoryForm, setCategoryForm] = useState<{ id?: string; title: string } | null>(null);
  async function saveCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryForm) return;
    setBusy(true);
    try {
      await kpRequest('/api/exam/templates', kpBody('POST', { type: 'category', ...categoryForm }));
      await reload();
      setCategoryForm(null);
      setMessage('Kategorin är sparad.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeCategory(category: ExamCategory) {
    if (
      !confirm(
        'Ta bort kategorin ”' +
          category.title +
          '”? Momenten behålls under Utan kategori. Sparade protokoll påverkas inte.',
      )
    )
      return;
    setBusy(true);
    try {
      await kpRequest('/api/exam/templates', kpBody('DELETE', { type: 'category', id: category.id }));
      await reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const group = groups.find(g => (part === 'op' ? g.part === 'op' : g.id === scenario));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const result = await kpRequest('/api/exam/templates', kpBody('POST', { type: 'scenario', ...editing }));
      await reload();
      setScenario(result.id);
      setEditing(null);
      setMessage('Scenariot är sparat.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(group: ExamGroup) {
    if (!confirm(`Ta bort scenariot ”${group.title}” och dess underlag? Sparade protokoll bevaras.`)) return;
    setBusy(true);
    try {
      await kpRequest('/api/exam/templates', kpBody('DELETE', { type: 'scenario', id: group.id }));
      await reload();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <nav className="categorytabs examgroupnav" role="tablist" aria-label="Examensunderlag">
        {(['op', 'simulator'] as const).map(p => (
          <button
            type="button"
            role="tab"
            key={p}
            aria-selected={part === p}
            className={part === p ? 'active' : ''}
            onClick={() => setPart(p)}
          >
            {p === 'op' ? 'Operativ' : 'Simulator'}
          </button>
        ))}
      </nav>
      {message && <p role="status">{message}</p>}
      {part === 'simulator' && (
        <>
          <h3>Scenarier</h3>
          <SortableList
            className="studentlist sortablescenarios"
            items={groups.filter(g => g.part === 'simulator')}
            disabled={busy}
            onReorder={async (ids, before) => {
              await persistOrder('exam-scenarios', ids, before);
              await reload();
            }}
            render={(g, handle) => (
              <div className="student">
                {handle}
                <button
                  type="button"
                  className={'scenarioselect ' + (scenario === g.id ? 'active' : '')}
                  onClick={() => setScenario(g.id)}
                >
                  {g.title}
                </button>
                <div className="momentactions">
                  <button
                    className="editicon"
                    aria-label={'Redigera ' + g.title}
                    disabled={busy}
                    onClick={() => setEditing({ id: g.id, title: g.title })}
                  >
                    <Pencil size={17} />
                  </button>
                  <button
                    className="editicon deleteicon"
                    aria-label={'Ta bort ' + g.title}
                    disabled={busy}
                    onClick={() => void remove(g)}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
            )}
          />
          <div className="examgroupactions">
            <button className="secondary" onClick={() => setEditing({ title: '' })}>
              <Plus size={17} /> Nytt scenario
            </button>
          </div>
        </>
      )}
      {part === 'op' && group && (
        <div className="iucategorytoolbar">
          <button type="button" className="secondary" disabled={busy} onClick={() => setCategoryForm({ title: '' })}>
            <Plus size={17} /> Ny kategori
          </button>
        </div>
      )}
      {group && (
        <KPEditor
          key={group.id + JSON.stringify(group.categories || [])}
          categories={part === 'op' ? group.categories || [] : undefined}
          categoryForm={categoryForm}
          onCategoryForm={setCategoryForm}
          onSaveCategory={saveCategory}
          onRemoveCategory={removeCategory}
          onCategoryChanged={reload}
          kind={group.id}
          label={group.title}
          addSignal={addSignal}
          endpoint="/api/exam/templates"
          allowEmpty
        />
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
            aria-label="Examenskategori"
            onClick={e => e.stopPropagation()}
            onSubmit={saveCategory}
          >
            <h2>{categoryForm.id ? 'Redigera kategori' : 'Ny kategori'}</h2>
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
          </form>
        </div>
      )}
      {editing && (
        <div
          className="modalback"
          onClick={() => {
            if (!busy) setEditing(null);
          }}
        >
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Scenario"
            onClick={e => e.stopPropagation()}
            onSubmit={save}
          >
            <h2>{editing.id ? 'Redigera scenario' : 'Nytt scenario'}</h2>
            <label>
              Namn
              <input
                autoFocus
                required
                maxLength={300}
                value={editing.title}
                onChange={e => setEditing({ ...editing, title: e.target.value })}
              />
            </label>
            <div className="modalactions">
              <button className="cancel-button" type="button" disabled={busy} onClick={() => setEditing(null)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy}>
                Spara scenario
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
