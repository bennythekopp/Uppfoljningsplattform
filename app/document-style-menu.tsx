'use client';
import { useState, useRef, useEffect } from 'react';
import type { Editor } from '@tiptap/react';
export const documentStyles = [
  { id: 'p', label: 'Vanlig text', size: 12, weight: 400 },
  { id: 'title', label: 'Rubrik', size: 32, weight: 400 },
  { id: 'subtitle', label: 'Underrubrik', size: 18, weight: 400 },
  { id: '1', label: 'Rubrik 1', size: 26, weight: 700 },
  { id: '2', label: 'Rubrik 2', size: 20, weight: 700 },
  { id: '3', label: 'Rubrik 3', size: 16, weight: 700 },
  { id: '4', label: 'Rubrik 4', size: 14, weight: 700 },
];
export default function DocumentStyleMenu({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const [open, setOpen] = useState(false),
    ref = useRef<HTMLDivElement>(null);
  const active = editor.isActive('heading')
    ? String(editor.getAttributes('heading').level)
    : editor.getAttributes('paragraph').documentStyle || 'p';
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="style-picker" ref={ref}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setTimeout(() => ref.current?.querySelector<HTMLButtonElement>('[role=menu] button')?.focus(), 0);
          }
        }}
        onMouseDown={e => e.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        {documentStyles.find(s => s.id === active)?.label || 'Vanlig text'} ▾
      </button>
      {open && (
        <div
          className="style-menu"
          role="menu"
          aria-label="Textstil"
          onKeyDown={e => {
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (e.key === 'Escape') {
              setOpen(false);
              ref.current?.querySelector('button')?.focus();
            }
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
              e.preventDefault();
              buttons[
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? buttons.length - 1
                    : (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
              ]?.focus();
            }
          }}
        >
          {documentStyles.map(s => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={active === s.id}
              style={{ fontSize: s.size + 'pt', fontWeight: s.weight, color: s.id === 'subtitle' ? '#888' : undefined }}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                if (/^\d$/.test(s.id))
                  editor
                    .chain()
                    .focus()
                    .setHeading({ level: Number(s.id) as 1 | 2 | 3 | 4 })
                    .updateAttributes('heading', { documentStyle: 'p' })
                    .run();
                else editor.chain().focus().setParagraph().updateAttributes('paragraph', { documentStyle: s.id }).run();
                setOpen(false);
              }}
            >
              <small>{active === s.id ? '✓' : ''}</small>
              {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
