'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Settings, KeyRound, Sun, Moon } from 'lucide-react';
import NotificationToggle from './notification-toggle';
import { useAppearance } from './appearance-provider';
import type { Appearance } from './appearance-settings';
export default function UserSettings({ onPassword }: { onPassword: () => void }) {
  const { settings, dark, setTheme, setTextSize } = useAppearance(),
    [open, setOpen] = useState(false),
    [position, setPosition] = useState({ left: 12, bottom: 80, arrow: 180 });
  const trigger = useRef<HTMLButtonElement>(null),
    bubble = useRef<HTMLDivElement>(null),
    id = useId();
  function close(focus = false) {
    setOpen(false);
    if (focus) trigger.current?.focus();
  }
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = trigger.current?.getBoundingClientRect();
      if (!r || !r.width) {
        setOpen(false);
        return;
      }
      const width = 218,
        left = Math.max(10, Math.min(window.innerWidth - width - 10, r.right - width + 8)),
        bottom = Math.max(10, window.innerHeight - r.top + 9);
      setPosition({ left, bottom, arrow: Math.max(16, Math.min(width - 16, r.left + r.width / 2 - left)) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, settings.textSize]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
        if (!bubble.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) close();
      },
      keys = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close(true);
        }
      };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keys);
    bubble.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', keys);
    };
  }, [open]);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="user-settings-trigger"
        aria-label="Öppna användarinställningar"
        title="Användarinställningar"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen(v => !v)}
      >
        <Settings size={19} />
      </button>
      {open &&
        createPortal(
          <div
            ref={bubble}
            id={id}
            role="dialog"
            aria-label="Användarinställningar"
            className="user-settings-bubble"
            style={
              {
                left: position.left,
                bottom: position.bottom,
                maxHeight: `calc(100dvh - ${position.bottom}px - 12px)`,
                '--settings-arrow': position.arrow + 'px',
              } as CSSProperties
            }
            onBlur={e => {
              if (
                e.relatedTarget &&
                !e.currentTarget.contains(e.relatedTarget as Node) &&
                e.relatedTarget !== trigger.current
              )
                close();
            }}
          >
            <div className="user-settings-content">
              <button
                type="button"
                className="user-settings-password"
                onClick={() => {
                  close();
                  onPassword();
                }}
              >
                <KeyRound size={17} />
                Byt lösenord
              </button>
              <div className="user-settings-row">
                <span id={id + '-theme'}>{dark ? 'Mörkt läge' : 'Ljust läge'}</span>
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
              <label className="user-settings-row" htmlFor={id + '-size'}>
                <span>Textstorlek</span>
                <select
                  id={id + '-size'}
                  value={settings.textSize}
                  onChange={e => setTextSize(e.target.value as Appearance['textSize'])}
                >
                  <option value="normal">Normal</option>
                  <option value="large">Stor</option>
                  <option value="extra-large">Extra stor</option>
                </select>
              </label>
              <NotificationToggle />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
