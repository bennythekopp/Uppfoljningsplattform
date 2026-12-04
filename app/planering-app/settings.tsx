'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Settings, Sun, Moon, LogOut } from 'lucide-react';
import NotificationToggle from '../notification-toggle';
import { useAppearance } from '../appearance-provider';
export default function PlanningSettings({ onLogout }: { onLogout?: () => Promise<void> }) {
  const { dark, setTheme } = useAppearance(),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    id = useId(),
    root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
        if (!root.current?.contains(e.target as Node)) setOpen(false);
      },
      key = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpen(false);
          trigger.current?.focus();
        }
      };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    root.current?.querySelector<HTMLButtonElement>('[role=switch]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div
      className="tcpa-settings"
      ref={root}
      onBlur={e => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="tcpa-settings-trigger"
        aria-label="Öppna användarinställningar"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(v => !v)}
      >
        <Settings size={21} />
      </button>
      {open && (
        <div className="tcpa-settings-menu" role="dialog" aria-label="Användarinställningar" id={id}>
          <div className="user-settings-row">
            <span>{dark ? 'Mörkt läge' : 'Ljust läge'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={dark}
              aria-label="Mörkt läge"
              className={'appearance-switch ' + (dark ? 'is-dark' : 'is-light')}
              onClick={() => setTheme(!dark)}
            >
              <Sun className="switch-sun" size={20} />
              <Moon className="switch-moon" size={19} />
              <span className="switch-thumb" />
            </button>
          </div>
          {onLogout && <NotificationToggle app />}
          {onLogout && (
            <button
              className="tcpa-settings-logout"
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onLogout();
                  setOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <LogOut size={19} />
              {busy ? 'Loggar ut…' : 'Logga ut'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
