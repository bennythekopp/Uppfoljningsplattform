'use client';
import MomentVisibilityButton, { HiddenMomentBadge } from './moment-visibility-button';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import SortableList, { persistOrder } from './sortable-list';
import { Plus, Pencil, Trash2, X, ChevronDown } from 'lucide-react';
import { scenarioAssessmentLabels, type IUScenario, type IUSimulatorGroup, type ScenarioAssessment } from './iu-types';
type Child = { key: string; id?: string; title: string; description: string; maxScore: number };
type Draft = { id?: string; title: string; description: string; scenarioId: string; children: Child[] };
type ScenarioDraft = {
  id?: string;
  title: string;
  description: string;
  passingScore: number;
  assessment: ScenarioAssessment;
};
const blankChild = (): Child => ({ key: crypto.randomUUID(), title: '', description: '', maxScore: 1 });
export default function SimulatorMomentEditor({
  groups,
  scenarios,
  addSignal,
  onChanged,
  operative,
}: {
  groups: IUSimulatorGroup[];
  scenarios: IUScenario[];
  addSignal: number;
  onChanged: () => Promise<void>;
  /** The Operativ scenario: the operational categories, assessed per moment. Listed first. */
  operative?: { editor: ReactNode; hidden: boolean; count: number };
}) {
  const [shown, setShown] = useState(''),
    [scenarioDraft, setScenarioDraft] = useState<ScenarioDraft | null>(null),
    [draft, setDraft] = useState<Draft | null>(null),
    [expanded, setExpanded] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const lastAdd = useRef(addSignal);
  useEffect(() => {
    if (lastAdd.current === addSignal) return;
    lastAdd.current = addSignal;
    // Operativ has its own editor, which opens the new moment itself.
    if (showOperative) return;
    if (addSignal)
      setDraft({
        title: '',
        description: '',
        scenarioId: scenarios.some(x => x.id === shown) ? shown : scenarios[0]?.id || '',
        children: [blankChild()],
      });
  }, [addSignal]);
  function edit(group: IUSimulatorGroup) {
    setMessage('');
    setDraft({
      id: group.id,
      title: group.title,
      description: group.description,
      scenarioId: group.scenarioId || scenarios[0]?.id || '',
      children: group.children.map(child => ({
        key: child.id,
        id: child.id,
        title: child.title,
        description: child.description,
        maxScore: child.maxScore ?? 0,
      })),
    });
  }
  function changeChild(key: string, fields: Partial<Child>) {
    setDraft(current =>
      current
        ? { ...current, children: current.children.map(child => (child.key === key ? { ...child, ...fields } : child)) }
        : current,
    );
  }
  async function send(method: string, body: unknown, url = '/api/personnel/simulator-moments') {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || 'Ett fel uppstod');
    return data;
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    try {
      await send(draft.id ? 'PUT' : 'POST', {
        ...(draft.id ? { id: draft.id } : {}),
        title: draft.title,
        description: draft.description,
        ...(draft.scenarioId ? { scenarioId: draft.scenarioId } : {}),
        // Level-assessed scenarios have no points per sub-moment.
        children: draft.children.map(({ key, ...child }) => (draftLevel ? { ...child, maxScore: 0 } : child)),
      });
      await onChanged();
      setDraft(null);
      setMessage('Simulatormomentet har sparats.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(group: IUSimulatorGroup) {
    if (!confirm(`Ta bort ”${group.title}” och dess delmoment från nya uppföljningar? Tidigare protokoll behålls.`))
      return;
    setBusy(true);
    try {
      await send('DELETE', { id: group.id });
      await onChanged();
      setMessage('Momentet och delmomenten har tagits bort från nya uppföljningar.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveScenario(e: React.FormEvent) {
    e.preventDefault();
    if (!scenarioDraft) return;
    setBusy(true);
    try {
      const saved = await send(scenarioDraft.id ? 'PUT' : 'POST', scenarioDraft, '/api/personnel/scenarios');
      if (saved?.id) setShown(saved.id);
      await onChanged();
      setScenarioDraft(null);
      setMessage('Scenariot har sparats.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function removeScenario(scenario: IUScenario) {
    if (!confirm(`Ta bort scenariot ”${scenario.title}” från nya uppföljningar? Tidigare protokoll behålls.`)) return;
    setBusy(true);
    try {
      await send('DELETE', { id: scenario.id }, '/api/personnel/scenarios');
      await onChanged();
      setMessage('Scenariot har tagits bort.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // Moments are ordered in one shared list; reordering within a scenario keeps the other scenarios' places.
  async function reorder(ids: string[], before: string[]) {
    const all = groups.map(g => g.id),
      slots = all.map((id, i) => (before.includes(id) ? i : -1)).filter(i => i >= 0),
      next = [...all];
    slots.forEach((slot, i) => {
      next[slot] = ids[i];
    });
    await persistOrder('iu-simulator-groups', next, all);
    await onChanged();
  }
  const known = new Set(scenarios.map(s => s.id)),
    sections = [
      ...scenarios.map(s => ({ scenario: s as IUScenario | null, rows: groups.filter(g => g.scenarioId === s.id) })),
      { scenario: null, rows: groups.filter(g => !g.scenarioId || !known.has(g.scenarioId)) },
    ].filter(section => section.scenario || section.rows.length);
  // Only one scenario at a time; the list chooses which.
  const keyOf = (section: { scenario: IUScenario | null }) => section.scenario?.id || 'none',
    // Operativ is shown first until another scenario is chosen.
    showOperative = !!operative && (shown === 'op' || !shown),
    current = showOperative ? undefined : sections.find(section => keyOf(section) === shown) || sections[0],
    visible = current ? [current] : [];
  const draftLevel = scenarios.find(x => x.id === draft?.scenarioId)?.assessment === 'level';
  const maxOf = (rows: IUSimulatorGroup[]) =>
    rows.filter(g => !g.hidden).reduce((sum, g) => sum + g.children.reduce((n, c) => n + (c.maxScore ?? 0), 0), 0);
  return (
    <>
      <div className="scenarioeditorhead">
        {(sections.length > 0 || operative) && (
          <label className="scenarioeditorpicker">
            Visa scenario
            <select
              value={showOperative ? 'op' : current ? keyOf(current) : ''}
              disabled={busy}
              onChange={e => {
                setShown(e.target.value);
                setExpanded(null);
              }}
            >
              {operative && (
                <option value="op">
                  Operativ ({operative.count} moment){operative.hidden ? ' · dold' : ''}
                </option>
              )}
              {sections.map(section => (
                <option key={keyOf(section)} value={keyOf(section)}>
                  {section.scenario?.title || 'Utan scenario'} ({section.rows.length} moment)
                  {section.scenario?.hidden ? ' · dold' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            setMessage('');
            setScenarioDraft({ title: '', description: '', passingScore: 0, assessment: 'score' });
          }}
        >
          <Plus size={17} /> Nytt scenario
        </button>
      </div>
      {showOperative && operative && (
        <section className="scenarioeditorsection">
          <div className="scenarioeditortitle">
            <div>
              <h3>
                Operativ
                <HiddenMomentBadge hidden={operative.hidden} />
              </h3>
              <small>
                {scenarioAssessmentLabels.level} per moment · {operative.count} moment
                {operative.hidden && ' · Visas inte när man gör en bedömning'}
              </small>
            </div>
            <span className="scenarioeditoractions">
              <MomentVisibilityButton
                area="iu-scenario"
                id="op"
                title="Operativ"
                hidden={operative.hidden}
                disabled={busy}
                onChanged={onChanged}
              />
            </span>
          </div>
          {operative.editor}
        </section>
      )}
      {visible.map(({ scenario, rows }) => (
        <section className="scenarioeditorsection" key={scenario?.id || 'none'}>
          <div className="scenarioeditortitle">
            <div>
              <h3>
                {scenario?.title || 'Utan scenario'}
                {scenario && <HiddenMomentBadge hidden={scenario.hidden} />}
              </h3>
              {scenario ? (
                <small>
                  {scenario.assessment === 'level'
                    ? scenarioAssessmentLabels.level + ' per moment'
                    : `Godkäntgräns ${scenario.passingScore} av ${maxOf(rows)} poäng`}{' '}
                  · {rows.length} moment
                  {scenario.hidden && ' · Visas inte när man gör en bedömning'}
                </small>
              ) : (
                <small>Välj scenario för momenten nedan.</small>
              )}
            </div>
            {scenario && (
              <span className="scenarioeditoractions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setMessage('');
                    setDraft({ title: '', description: '', scenarioId: scenario.id, children: [blankChild()] });
                  }}
                >
                  <Plus size={16} /> Moment
                </button>
                <MomentVisibilityButton
                  area="iu-scenario"
                  id={scenario.id}
                  title={scenario.title}
                  hidden={scenario.hidden}
                  disabled={busy}
                  onChanged={onChanged}
                />
                <button
                  type="button"
                  className="editicon"
                  disabled={busy}
                  aria-label={'Redigera scenario ' + scenario.title}
                  onClick={() => {
                    setMessage('');
                    setScenarioDraft({
                      id: scenario.id,
                      title: scenario.title,
                      description: scenario.description,
                      passingScore: scenario.passingScore,
                      assessment: scenario.assessment || 'score',
                    });
                  }}
                >
                  <Pencil size={18} />
                </button>
                <button
                  type="button"
                  className="editicon deleteicon"
                  disabled={busy || scenarios.length < 2}
                  aria-label={'Ta bort scenario ' + scenario.title}
                  onClick={() => removeScenario(scenario)}
                >
                  <Trash2 size={18} />
                </button>
              </span>
            )}
          </div>
          {scenario?.description && <p className="personneldescription">{scenario.description}</p>}
          <SortableList
            className="simulatormomentlist"
            items={rows}
            disabled={busy}
            onReorder={reorder}
            render={(group, handle) => (
              <section className={'simulatorgroup ' + (group.hidden ? 'hiddenmomentrow' : '')} key={group.id}>
                <div className="simulatorgrouphead">
                  {handle}
                  <button
                    type="button"
                    className="simulatorgroupopen"
                    aria-expanded={expanded === group.id}
                    onClick={() => setExpanded(expanded === group.id ? null : group.id)}
                  >
                    <ChevronDown size={18} />
                    <span>
                      <strong>{group.title}</strong>
                      <HiddenMomentBadge hidden={group.hidden} />
                      <small>
                        {group.children.length} delmoment ·{' '}
                        {group.children.reduce((sum, c) => sum + (c.maxScore ?? 0), 0)} maxpoäng
                      </small>
                    </span>
                  </button>
                  <MomentVisibilityButton
                    area="iu-simulator"
                    id={group.id}
                    title={group.title}
                    hidden={group.hidden}
                    disabled={busy}
                    onChanged={onChanged}
                  />
                  <button
                    type="button"
                    className="editicon"
                    onClick={() => edit(group)}
                    aria-label={'Redigera ' + group.title}
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    type="button"
                    className="editicon deleteicon"
                    disabled={busy}
                    onClick={() => remove(group)}
                    aria-label={'Ta bort ' + group.title}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
                {expanded === group.id && (
                  <div className="simulatorgroupchildren">
                    {group.description && <p className="personneldescription">{group.description}</p>}
                    {group.children.map(child => (
                      <div key={child.id}>
                        <span>
                          <strong>{child.title}</strong>
                          {child.description && <small>{child.description}</small>}
                        </span>
                        <b>{child.maxScore} maxpoäng</b>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          />
          {!rows.length && <div className="empty">Inga moment i scenariot ännu.</div>}
        </section>
      ))}
      {message && (
        <p className="personnelnotice" role="status">
          {message}
        </p>
      )}
      {draft && (
        <div
          className="modalback"
          onClick={() => {
            if (!busy) setDraft(null);
          }}
        >
          <form
            className="modal momentmodal simulatormodal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="simulator-editor-title"
            onClick={e => e.stopPropagation()}
            onSubmit={save}
          >
            <div className="simulatormodalhead">
              <h2 id="simulator-editor-title">{draft.id ? 'Redigera simulatormoment' : 'Nytt simulatormoment'}</h2>
              <button type="button" aria-label="Stäng moment" disabled={busy} onClick={() => setDraft(null)}>
                <X size={22} />
              </button>
            </div>
            <label>
              Momentets namn
              <input
                autoFocus
                required
                maxLength={180}
                value={draft.title}
                onChange={e => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            {scenarios.length > 0 && (
              <label>
                Scenario
                <select
                  required
                  value={draft.scenarioId}
                  onChange={e => setDraft({ ...draft, scenarioId: e.target.value })}
                >
                  {!draft.scenarioId && <option value="">Välj scenario</option>}
                  {scenarios.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Beskrivning
              <textarea
                rows={2}
                maxLength={10000}
                value={draft.description}
                onChange={e => setDraft({ ...draft, description: e.target.value })}
              />
            </label>
            <h3>Delmoment</h3>
            <div className="simulatorchildeditors">
              {draft.children.map((child, index) => (
                <fieldset key={child.key} className="simulatorchildeditor">
                  <legend>Delmoment {index + 1}</legend>
                  <label>
                    Delmomentets namn
                    <input
                      required
                      maxLength={180}
                      value={child.title}
                      onChange={e => changeChild(child.key, { title: e.target.value })}
                    />
                  </label>
                  <label>
                    Beskrivning
                    <textarea
                      rows={2}
                      maxLength={10000}
                      value={child.description}
                      onChange={e => changeChild(child.key, { description: e.target.value })}
                    />
                  </label>
                  {!draftLevel && (
                    <label>
                      Maxpoäng
                      <input
                        type="number"
                        required
                        min={0}
                        max={1000}
                        step={1}
                        value={Number.isFinite(child.maxScore) ? child.maxScore : ''}
                        onChange={e =>
                          changeChild(child.key, { maxScore: e.target.value === '' ? NaN : Number(e.target.value) })
                        }
                      />
                    </label>
                  )}
                  <button
                    type="button"
                    className="editicon deleteicon"
                    disabled={busy}
                    aria-label={'Ta bort delmoment ' + (index + 1)}
                    onClick={() => setDraft({ ...draft, children: draft.children.filter(c => c.key !== child.key) })}
                  >
                    <Trash2 size={18} />
                  </button>
                </fieldset>
              ))}
            </div>
            <button
              type="button"
              className="secondary addsimulatorchild"
              disabled={busy || draft.children.length >= 200}
              onClick={() => setDraft({ ...draft, children: [...draft.children, blankChild()] })}
            >
              <Plus size={18} /> Lägg till delmoment
            </button>
            {draftLevel ? (
              <p className="simulatortotal">Delmomenten visas som checklista. Momentet bedöms som helhet.</p>
            ) : (
              <p className="simulatortotal">
                Momentets maxpoäng:{' '}
                <strong>
                  {draft.children.reduce(
                    (sum, child) => sum + (Number.isFinite(child.maxScore) ? child.maxScore : 0),
                    0,
                  )}
                </strong>
              </p>
            )}
            {!draft.children.length && <p className="formerror">Lägg till minst ett delmoment.</p>}
            <div className="modalactions">
              <button className="cancel-button" type="button" disabled={busy} onClick={() => setDraft(null)}>
                Avbryt
              </button>
              <button className="primary" disabled={busy || !draft.children.length}>
                Spara moment
              </button>
            </div>
          </form>
        </div>
      )}
      {scenarioDraft && (
        <div
          className="modalback"
          onClick={() => {
            if (!busy) setScenarioDraft(null);
          }}
        >
          <form
            className="modal momentmodal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="scenario-editor-title"
            onClick={e => e.stopPropagation()}
            onSubmit={saveScenario}
          >
            <div className="simulatormodalhead">
              <h2 id="scenario-editor-title">{scenarioDraft.id ? 'Redigera scenario' : 'Nytt scenario'}</h2>
              <button type="button" aria-label="Stäng scenario" disabled={busy} onClick={() => setScenarioDraft(null)}>
                <X size={22} />
              </button>
            </div>
            <label>
              Scenariots namn
              <input
                autoFocus
                required
                maxLength={180}
                value={scenarioDraft.title}
                onChange={e => setScenarioDraft({ ...scenarioDraft, title: e.target.value })}
              />
            </label>
            <label>
              Beskrivning
              <textarea
                rows={2}
                maxLength={10000}
                value={scenarioDraft.description}
                onChange={e => setScenarioDraft({ ...scenarioDraft, description: e.target.value })}
              />
            </label>
            <label>
              Bedömning
              <select
                value={scenarioDraft.assessment}
                onChange={e => setScenarioDraft({ ...scenarioDraft, assessment: e.target.value as ScenarioAssessment })}
              >
                <option value="score">{scenarioAssessmentLabels.score}</option>
                <option value="level">{scenarioAssessmentLabels.level} per moment</option>
              </select>
            </label>
            {scenarioDraft.assessment === 'score' && (
              <label>
                Godkäntgräns (poäng)
                <input
                  type="number"
                  required
                  min={0}
                  max={100000}
                  step={1}
                  value={Number.isFinite(scenarioDraft.passingScore) ? scenarioDraft.passingScore : ''}
                  onChange={e =>
                    setScenarioDraft({
                      ...scenarioDraft,
                      passingScore: e.target.value === '' ? NaN : Number(e.target.value),
                    })
                  }
                />
              </label>
            )}
            <div className="modalactions">
              <button className="cancel-button" type="button" disabled={busy} onClick={() => setScenarioDraft(null)}>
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
