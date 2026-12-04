'use client';
import FullCellTextEditor from './planning-full-cell';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { X, Check, Mail } from 'lucide-react';
import { panelDate, panelRequest } from './panel-types';
import { tourLabel } from './grundschema-types';
import {
  colorStyle,
  personPeriodFor,
  type PlanningSuggestion,
  type PlanningData,
  type PlanningColumn,
  type PlanningCell,
  type PlanningMailSettings,
} from './planning-types';
import {
  planningProposalEntry,
  editPlanning,
  savePlanning,
  subscribePlanningCell,
  planningCellVersion,
  type planningEntry,
  type planningSession,
} from './planning-client';
import PlanningProposalCell from './planning-proposal-cell';
import PlanningTourPicker from './planning-tour-picker';
type Session = ReturnType<typeof planningSession>;
export function SuggestionInput(p: {
  session: Session;
  source: ReturnType<typeof planningEntry>;
  day: string;
  column: PlanningColumn;
  field: PlanningCell['field'];
  data: PlanningData;
  suggestions: PlanningSuggestion[];
}) {
  const e = planningProposalEntry(
      p.session,
      p.source,
      p.suggestions.find(v => v.authorEmail === p.session.user),
    ),
    key = e.key!,
    [focused, setFocused] = useState(false),
    textarea = useRef<HTMLTextAreaElement>(null);
  const subscribe = useCallback((fn: () => void) => subscribePlanningCell(p.session, key, fn), [p.session, key]),
    snapshot = useCallback(() => planningCellVersion(p.session, key), [p.session, key]);
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const period = personPeriodFor(p.data.periods, p.column, p.day, p.data.memberships),
    value = focused ? e.value : p.source.value,
    label = p.column.title + ' ' + (p.field === 'tour' ? 'tur' : p.field === 'task' ? 'uppgift' : '') + ' ' + p.day;
  const attrs = {
    value: p.field === 'tour' ? tourLabel(period?.config || { tours: [] }, value) : value,
    'aria-label': label,
    title: e.error || 'Lämna ändringsförslag',
    maxLength: 4000,
    onFocus: () => setFocused(true),
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      editPlanning(p.session, e, event.target.value),
    onBlur: () => {
      setFocused(false);
      void savePlanning(p.session, e).catch(() => {});
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        event.currentTarget.blur();
      }
      if (event.key === 'Escape') {
        editPlanning(p.session, e, e.cell.value);
        event.currentTarget.blur();
      }
    },
  };
  return (
    <>
      {p.field === 'tour' ? (
        <PlanningTourPicker
          inputProps={attrs}
          selectedValue={e.value}
          tours={period?.config.tours || []}
          onSelect={value => {
            editPlanning(p.session, e, value);
            void savePlanning(p.session, e).catch(() => {});
          }}
        />
      ) : (
        <FullCellTextEditor {...attrs} />
      )}{' '}
      {e.saving && <i className="cell-saving" />}
      {e.error && (
        <div className="planning-cell-error" role="alert">
          {e.error}
          <button onClick={() => void savePlanning(p.session, e).catch(() => {})}>Försök igen</button>
          <button
            className="cancel-button"
            type="button"
            onClick={() => {
              editPlanning(p.session, e, e.cell.value);
              e.error = '';
              window.dispatchEvent(new Event('tc-planning-suggestions'));
            }}
          >
            Avbryt
          </button>
        </div>
      )}
    </>
  );
}
export { SuggestionBadge } from './planning-suggestion-badge';
export function SuggestionReview({
  items,
  data,
  canEdit,
  userEmail,
  onWithdraw,
  onClose,
  onAct,
}: {
  items: PlanningSuggestion[];
  data?: PlanningData;
  canEdit: boolean;
  userEmail?: string;
  onWithdraw?: (s: PlanningSuggestion) => Promise<void>;
  onClose: () => void;
  onAct: (s: PlanningSuggestion, decision: 'approve' | 'reject') => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function decide(s: PlanningSuggestion, decision: 'approve' | 'reject') {
    setBusy(true);
    setError('');
    try {
      await onAct(s, decision);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modalback" onClick={onClose}>
      <section
        className="modal planning-suggestions-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Ändringsförslag"
        onClick={e => e.stopPropagation()}
      >
        <header>
          <h2>Ändringsförslag</h2>
          <button aria-label="Stäng" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {error && (
          <p className="formerror" role="alert">
            {error}
          </p>
        )}
        <div className="planning-proposals-list">
          {items.map(s => (
            <article key={s.id}>
              <strong>
                {s.columnName} · {s.day.slice(8)}/{s.day.slice(5, 7)}/{s.day.slice(0, 4)} ·{' '}
                {s.field === 'tour' ? 'Tur' : s.field === 'task' ? 'Uppgift' : 'Text'}
              </strong>
              <small>
                {s.authorName} · {panelDate(s.createdAt)}
              </small>
              <div className="planning-proposal-comparison">
                <div>
                  <small>Nuvarande när förslaget lämnades</small>
                  <PlanningProposalCell suggestion={s} side="previous" data={data} />
                </div>
                <div>
                  <small>Föreslaget</small>
                  <PlanningProposalCell suggestion={s} side="proposed" data={data} />
                </div>
              </div>
              <div className="planning-proposal-actions">
                {s.authorEmail === userEmail && s.status === 'pending' && onWithdraw && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError('');
                      try {
                        await onWithdraw(s);
                      } catch (e) {
                        setError((e as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Ta tillbaka
                  </button>
                )}
                {canEdit && (
                  <>
                    <button className="planning-approve" disabled={busy} onClick={() => void decide(s, 'approve')}>
                      <Check size={14} />
                      Godkänn
                    </button>
                    <button className="deleteicon" disabled={busy} onClick={() => void decide(s, 'reject')}>
                      Slopa
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
        {!items.length && <p>Inga väntande förslag.</p>}
      </section>
    </div>
  );
}
export function PlanningMailDialog({
  initial,
  users,
  onClose,
  onSaved,
  inline = false,
}: {
  initial: PlanningMailSettings;
  users: { email: string; name: string }[];
  onClose: () => void;
  onSaved: () => Promise<void>;
  inline?: boolean;
}) {
  const [value, setValue] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState('');
  const [testing, setTesting] = useState(false),
    testAttempt = useRef<{ email: string; id: string } | null>(null);
  async function testMail() {
    if (busy || testing) return;
    const email = value.recipientEmail.trim();
    setError('');
    setStatus('');
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) {
      setError('Ange en giltig mailadress för testutskicket.');
      return;
    }
    if (!testAttempt.current || testAttempt.current.email !== email)
      testAttempt.current = { email, id: crypto.randomUUID() };
    setTesting(true);
    setBusy(true);
    try {
      const result = await panelRequest('/api/planning/test-mail', 'POST', {
        recipientEmail: email,
        requestId: testAttempt.current.id,
      });
      setStatus(result.message);
      testAttempt.current = null;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setTesting(false);
    }
  }
  useEffect(() => setValue(initial), [initial]);
  const form = (
    <form
      className={inline ? 'planning-mail-modal admin-inline-form' : 'modal planning-mail-modal'}
      role={inline ? undefined : 'dialog'}
      aria-modal={inline ? undefined : true}
      aria-label="Mailinställningar"
      onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        setError('');
        setStatus('');
        try {
          await panelRequest('/api/planning', 'POST', { action: 'mail-settings', ...value });
          await onSaved();
          if (inline) setStatus('Mailinställningarna har sparats.');
          else onClose();
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <header>
        <h2>
          <Mail size={20} /> Mailinställningar
        </h2>
        {!inline && (
          <button type="button" aria-label="Stäng" onClick={onClose}>
            <X size={20} />
          </button>
        )}
      </header>
      {error && (
        <p className="formerror" role="alert">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {!initial.configured && <p>Mailtjänsten behöver konfigureras i Netlify. Se uppdateringsinstruktionen.</p>}
      {initial.lastError && <p className="formerror">{initial.lastError}</p>}
      {initial.needsReview && (
        <div>
          <p>Kontrollera först utskicket hos Resend.</p>
          {(['sent', 'retry'] as const).map(decision => (
            <button
              key={decision}
              type="button"
              disabled={busy}
              onClick={async () => {
                if (
                  !confirm(
                    decision === 'sent'
                      ? 'Bekräftar du att mailet skickades enligt Resend?'
                      : 'Bekräftar du att mailet inte skickades? Ett nytt försök kan annars ge dubbla mail.',
                  )
                )
                  return;
                setBusy(true);
                try {
                  await panelRequest('/api/planning', 'POST', { action: 'mail-resolve', decision });
                  await onSaved();
                  if (inline) setStatus('Mailinställningarna har sparats.');
                  else onClose();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {decision === 'sent' ? 'Bekräfta skickat' : 'Bekräfta ej skickat'}
            </button>
          ))}
        </div>
      )}
      <label className="planning-user-option">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={e => setValue({ ...value, enabled: e.target.checked })}
        />
        Samla ändringsförslag i mail
      </label>
      <label>
        Mottagande instruktör
        <select
          value={value.recipientUser}
          required={value.enabled}
          onChange={e => setValue({ ...value, recipientUser: e.target.value })}
        >
          <option value="">Välj person</option>
          {users.map(u => (
            <option key={u.email} value={u.email}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Mailadress
        <input
          type="email"
          maxLength={254}
          required={value.enabled}
          value={value.recipientEmail}
          onChange={e => setValue({ ...value, recipientEmail: e.target.value })}
        />
      </label>
      <label>
        Skicka
        <select
          value={value.cadence}
          onChange={e => setValue({ ...value, cadence: e.target.value as PlanningMailSettings['cadence'] })}
        >
          <option value="daily">Varje dag</option>
          <option value="workday">Varje planerad arbetsdag</option>
          <option value="weekly">Varje vecka</option>
          <option value="custom">Anpassat intervall</option>
        </select>
      </label>
      {value.cadence === 'weekly' && (
        <label>
          Veckodag
          <select value={value.weekDay || 1} onChange={e => setValue({ ...value, weekDay: Number(e.target.value) })}>
            {['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'].map((day, i) => (
              <option key={day} value={i + 1}>
                {day}
              </option>
            ))}
          </select>
        </label>
      )}
      {value.cadence === 'custom' && (
        <>
          <label>
            Varje
            <input
              type="number"
              min={1}
              max={3650}
              required
              value={value.intervalCount || 1}
              onChange={e => setValue({ ...value, intervalCount: Number(e.target.value) })}
            />
          </label>
          <label>
            Enhet
            <select
              value={value.intervalUnit || 'days'}
              onChange={e => setValue({ ...value, intervalUnit: e.target.value as 'days' | 'weeks' })}
            >
              <option value="days">Dagar</option>
              <option value="weeks">Veckor</option>
            </select>
          </label>
          <label>
            Startdatum
            <input
              type="date"
              required
              value={value.startDate || ''}
              onChange={e => setValue({ ...value, startDate: e.target.value })}
            />
          </label>
        </>
      )}
      {value.cadence === 'workday' && (
        <small>
          Utgår från mottagarens arbetspass i Planering. FP, ledighet och Semester räknas inte som arbetsdag. En
          manuellt inskriven tur räknas som arbete.
        </small>
      )}
      <label>
        Skicka klockan (svensk tid)
        <input
          type="time"
          required
          value={value.sendTime}
          onChange={e => setValue({ ...value, sendTime: e.target.value })}
        />
      </label>
      <small>
        Samtliga väntande ändringsförslag samlas i ett mail. Inga tomma mail skickas.
        {initial.lastSentAt ? ' Senast skickat: ' + panelDate(initial.lastSentAt) : ''}
      </small>
      <div className="modalactions">
        {inline ? (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              setValue(initial);
              setStatus('Ändringarna har återställts.');
            }}
          >
            Återställ ändringar
          </button>
        ) : (
          <button className="cancel-button" type="button" disabled={busy} onClick={onClose}>
            Avbryt
          </button>
        )}
        <button
          type="button"
          className="secondary planning-test-mail"
          disabled={busy || !initial.configured}
          onClick={() => void testMail()}
        >
          <Mail size={16} />
          {testing ? 'Skickar testmail…' : 'Testa utskick'}
        </button>
        <button className="primary" disabled={busy}>
          Spara
        </button>
      </div>
      <small className="planning-test-hint">
        Testmailet skickas direkt till angiven mailadress. Inställningarna behöver inte sparas först.
      </small>
    </form>
  );
  return inline ? form : <div className="modalback">{form}</div>;
}
