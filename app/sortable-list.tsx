'use client';
import { useEffect, useRef, useState, useId, type ReactNode, type KeyboardEvent } from 'react';
import { GripVertical } from 'lucide-react';
import { useLiveSort } from './use-live-sort';
export async function persistOrder(scope: string, ids: string[], previousIds: string[]) {
  const r = await fetch('/api/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope, ids, previousIds }),
    }),
    v = await r.json();
  if (!r.ok) throw Error(v.error || 'Ordningen kunde inte sparas.');
}
export default function SortableList<T extends { id: string | number }>({
  items,
  render,
  onReorder,
  disabled = false,
  className = '',
}: {
  items: T[];
  render: (item: T, handle: ReactNode) => ReactNode;
  onReorder: (ids: string[], previousIds: string[]) => Promise<void>;
  disabled?: boolean;
  className?: string;
}) {
  const [rows, setRows] = useState(items),
    [saving, setSaving] = useState(false),
    [message, setMessage] = useState(''),
    before = useRef<string[] | null>(null),
    current = useRef(rows),
    group = useId();
  current.current = rows;
  useEffect(() => {
    if (!before.current && !saving) setRows(items);
  }, [items, saving]);
  const sort = useLiveSort((_group, from, to) => {
    const next = [...current.current],
      a = next.findIndex(r => String(r.id) === from),
      b = next.findIndex(r => String(r.id) === to);
    if (a >= 0 && b >= 0) {
      next.splice(b, 0, ...next.splice(a, 1));
      current.current = next;
      setRows(next);
    }
  });
  async function save(next: T[], previous: string[]) {
    if (JSON.stringify(next.map(r => String(r.id))) === JSON.stringify(previous)) return;
    setSaving(true);
    try {
      await onReorder(
        next.map(r => String(r.id)),
        previous,
      );
      setMessage('Ordningen är sparad.');
    } catch (e) {
      setRows(items);
      setMessage((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  function end(cancel = false) {
    sort.finish();
    const initial = before.current;
    before.current = null;
    if (cancel) {
      setRows(items);
      return;
    }
    if (initial) void save(current.current, initial);
  }
  function keyboard(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (!['ArrowUp', 'ArrowDown'].includes(e.key) || disabled || saving) return;
    e.preventDefault();
    e.stopPropagation();
    const previous = current.current.map(r => String(r.id)),
      at = previous.indexOf(id),
      to = at + (e.key === 'ArrowUp' ? -1 : 1);
    if (to >= 0 && to < rows.length) {
      const next = [...rows];
      next.splice(to, 0, ...next.splice(at, 1));
      setRows(next);
      void save(next, previous);
    }
  }
  return (
    <>
      <div className={'sortablelist ' + className} aria-busy={saving} data-live-sort-list>
        {rows.map(item => {
          const id = String(item.id),
            label = 'title' in item ? String(item.title) : id,
            handlers = sort.handlers(id, group, render(item, null));
          return (
            <div
              key={id}
              data-live-sort-id={id}
              data-live-sort-group={group}
              className={'sortableentry ' + (sort.isDragging(group, id) ? 'sort-source' : '')}
            >
              {render(
                item,
                <button
                  type="button"
                  data-mutation
                  className="sorthandle"
                  disabled={disabled || saving || items.length < 2}
                  aria-label={'Flytta ' + label}
                  title="Dra för att ändra ordning"
                  {...handlers}
                  onPointerDown={e => {
                    if (disabled || saving) return;
                    before.current = current.current.map(r => String(r.id));
                    handlers.onPointerDown(e);
                  }}
                  onPointerUp={() => end()}
                  onPointerCancel={() => end(true)}
                  onKeyDown={e => keyboard(e, id)}
                >
                  <GripVertical size={20} />
                </button>,
              )}
            </div>
          );
        })}
      </div>
      {sort.overlay}
      {message && (
        <p className="sortmessage" role="status">
          {message}
        </p>
      )}
    </>
  );
}
