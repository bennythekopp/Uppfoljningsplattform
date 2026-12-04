'use client';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, stockholmToday } from '../grundschema-types';
import { calendarDays, monthStart, shiftMonth } from './calendar';
export default function DatePicker({
  value,
  onSelect,
  onClose,
}: {
  value: string;
  onSelect: (day: string) => void;
  onClose: () => void;
}) {
  const [month, setMonth] = useState(() => monthStart(value)),
    [focus, setFocus] = useState(value),
    root = useRef<HTMLDivElement>(null);
  const days = calendarDays(month),
    today = stockholmToday();
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('.tcpa-cal')) onClose();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [onClose]);
  useEffect(() => {
    root.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, month]);
  function moveMonth(amount: number) {
    const next = shiftMonth(month, amount);
    setMonth(next);
    setFocus(next);
  }
  function key(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    const shift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (shift !== undefined) {
      e.preventDefault();
      const next = addDays(focus, shift);
      setFocus(next);
      setMonth(monthStart(next));
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      moveMonth(e.key === 'PageUp' ? -1 : 1);
    } else if (e.key === 'Tab') {
      const buttons = Array.from(
        root.current?.querySelectorAll<HTMLButtonElement>('button:not([tabindex="-1"])') || [],
      );
      if (e.shiftKey && document.activeElement === buttons[0]) {
        e.preventDefault();
        buttons.at(-1)?.focus();
      } else if (!e.shiftKey && document.activeElement === buttons.at(-1)) {
        e.preventDefault();
        buttons[0]?.focus();
      }
    }
  }
  return (
    <div className="tcpa-calendar" ref={root} role="dialog" aria-modal="true" aria-label="Välj datum" onKeyDown={key}>
      <div className="tcpa-calendar-head">
        <button type="button" aria-label="Föregående månad" onClick={() => moveMonth(-1)}>
          <ChevronLeft size={20} />
        </button>
        <strong aria-live="polite">
          {new Intl.DateTimeFormat('sv-SE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
            new Date(month + 'T12:00:00Z'),
          )}
        </strong>
        <button type="button" aria-label="Nästa månad" onClick={() => moveMonth(1)}>
          <ChevronRight size={20} />
        </button>
      </div>
      <div className="tcpa-calendar-days">
        {['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön'].map(d => (
          <span key={d}>{d}</span>
        ))}
        {days.map(d => (
          <button
            type="button"
            key={d}
            data-day={d}
            tabIndex={d === focus ? 0 : -1}
            className={(d.slice(0, 7) !== month.slice(0, 7) ? 'other-month ' : '') + (d === value ? 'selected' : '')}
            aria-pressed={d === value}
            aria-current={d === today ? 'date' : undefined}
            aria-label={new Intl.DateTimeFormat('sv-SE', { dateStyle: 'full', timeZone: 'UTC' }).format(
              new Date(d + 'T12:00:00Z'),
            )}
            onClick={() => onSelect(d)}
          >
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
      <div className="tcpa-calendar-foot">
        <button type="button" onClick={() => onSelect(today)}>
          Idag
        </button>
        <button type="button" onClick={onClose}>
          Stäng
        </button>
      </div>
    </div>
  );
}
