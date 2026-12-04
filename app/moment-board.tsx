'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { GripVertical } from 'lucide-react';
export type BoardGroup<T> = { id: string; title: string; rows: T[] };
export async function persistBoard(
  area: 'iu' | 'exam',
  kind: string,
  groups: BoardGroup<{ id: string | number }>[],
  previous: BoardGroup<{ id: string | number }>[],
) {
  const pack = (g: BoardGroup<{ id: string | number }>[]) =>
    g.map(v => ({ id: v.id, ids: v.rows.map(r => String(r.id)) }));
  const r = await fetch('/api/moment-transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ area, kind, groups: pack(groups), previous: pack(previous) }),
    }),
    v = await r.json();
  if (!r.ok) throw Error(v.error || 'Flyttningen kunde inte sparas.');
}
export default function MomentBoard<T extends { id: string | number }>({
  groups,
  disabled = false,
  renderHeader,
  renderMoment,
  onMove,
  onCategories,
}: {
  groups: BoardGroup<T>[];
  disabled?: boolean;
  renderHeader: (group: BoardGroup<T>, handle: ReactNode) => ReactNode;
  renderMoment: (row: T, handle: ReactNode) => ReactNode;
  onMove: (next: BoardGroup<T>[], before: BoardGroup<T>[]) => Promise<void>;
  onCategories: (ids: string[], before: string[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState(groups),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [ghost, setGhost] = useState<{ x: number; y: number; width: number; content: ReactNode } | null>(null),
    [dragged, setDragged] = useState('');
  const root = useRef<HTMLDivElement>(null),
    latest = useRef(draft),
    positions = useRef<Map<string, DOMRect>>(new Map()),
    gesture = useRef<{
      type: 'group' | 'moment';
      id: string;
      start: BoardGroup<T>[];
      x: number;
      y: number;
      dx: number;
      dy: number;
      width: number;
      content: ReactNode;
      active: boolean;
    } | null>(null),
    scrollFrame = useRef(0);
  latest.current = draft;
  useEffect(() => {
    if (!gesture.current && !busy) setDraft(groups);
  }, [groups]);
  useEffect(
    () => () => {
      cancelAnimationFrame(scrollFrame.current);
    },
    [],
  );
  function nodes() {
    return [...(root.current?.querySelectorAll<HTMLElement>('[data-board-node]') || [])];
  }
  function measure() {
    positions.current = new Map(nodes().map(n => [n.dataset.boardNode!, n.getBoundingClientRect()]));
  }
  useLayoutEffect(() => {
    if (!positions.current.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const n of nodes()) {
      const b = positions.current.get(n.dataset.boardNode!),
        a = n.getBoundingClientRect();
      if (b && (b.top !== a.top || b.left !== a.left)) {
        n.getAnimations().forEach(v => v.cancel());
        n.animate([{ transform: `translate(${b.left - a.left}px,${b.top - a.top}px)` }, { transform: 'none' }], {
          duration: 240,
          easing: 'cubic-bezier(.2,.8,.2,1)',
        });
      }
    }
    positions.current.clear();
  }, [draft]);
  function stop() {
    cancelAnimationFrame(scrollFrame.current);
    gesture.current = null;
    setGhost(null);
    setDragged('');
  }
  async function commit(g: NonNullable<typeof gesture.current>, next: BoardGroup<T>[]) {
    if (
      JSON.stringify(next.map(v => [v.id, v.rows.map(r => r.id)])) ===
      JSON.stringify(g.start.map(v => [v.id, v.rows.map(r => r.id)]))
    )
      return;
    setBusy(true);
    try {
      if (g.type === 'group')
        await onCategories(
          next.map(v => v.id),
          g.start.map(v => v.id),
        );
      else await onMove(next, g.start);
      setMessage('Ordningen är sparad.');
    } catch (e) {
      setDraft(g.start);
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function down(e: PointerEvent<HTMLButtonElement>, type: 'group' | 'moment', id: string, content: ReactNode) {
    if (disabled || busy || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const n = e.currentTarget.closest<HTMLElement>(type === 'group' ? '[data-board-group]' : '[data-board-row]')!,
      b = n.getBoundingClientRect();
    gesture.current = {
      type,
      id,
      start: latest.current.map(v => ({ ...v, rows: [...v.rows] })),
      x: e.clientX,
      y: e.clientY,
      dx: e.clientX - b.left,
      dy: Math.min(e.clientY - b.top, 60),
      width: b.width,
      content,
      active: false,
    };
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g) return;
    e.preventDefault();
    e.stopPropagation();
    if (!g.active && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5) return;
    g.active = true;
    g.x = e.clientX;
    g.y = e.clientY;
    setDragged(g.id);
    setGhost({ x: e.clientX - g.dx, y: e.clientY - g.dy, width: g.width, content: g.content });
    if (!scrollFrame.current) {
      const tick = () => {
        const a = gesture.current;
        if (!a) return;
        const edge = 85,
          speed =
            a.y < edge
              ? -Math.ceil((edge - a.y) / 5)
              : a.y > window.innerHeight - edge
                ? Math.ceil((a.y - window.innerHeight + edge) / 5)
                : 0;
        if (speed) {
          const before = window.scrollY;
          window.scrollBy(0, speed);
          if (window.scrollY !== before)
            handlersRef.current.move({
              clientX: a.x,
              clientY: a.y,
              preventDefault() {},
              stopPropagation() {},
            } as unknown as PointerEvent<HTMLButtonElement>);
        }
        scrollFrame.current = requestAnimationFrame(tick);
      };
      scrollFrame.current = requestAnimationFrame(tick);
    }
    const hits = document.elementsFromPoint(e.clientX, e.clientY),
      target = hits
        .map(n => n.closest<HTMLElement>(g.type === 'group' ? '[data-board-group]' : '[data-board-row]'))
        .find(n => n && root.current?.contains(n));
    let next = latest.current.map(v => ({ ...v, rows: [...v.rows] }));
    if (g.type === 'group') {
      if (!target || target.dataset.boardGroup === g.id) return;
      const from = next.findIndex(v => v.id === g.id),
        to = next.findIndex(v => v.id === target.dataset.boardGroup),
        b = target.getBoundingClientRect();
      if (from < 0 || to < 0 || (from < to ? e.clientY < b.top + b.height / 2 : e.clientY > b.top + b.height / 2))
        return;
      next.splice(to, 0, ...next.splice(from, 1));
    } else {
      const targetGroup =
        target?.closest<HTMLElement>('[data-board-group]') ||
        hits.map(n => n.closest<HTMLElement>('[data-board-group]')).find(n => n && root.current?.contains(n));
      if (!targetGroup) return;
      const fromGroup = next.find(v => v.rows.some(r => String(r.id) === g.id)),
        toGroup = next.find(v => v.id === targetGroup.dataset.boardGroup);
      if (!fromGroup || !toGroup) return;
      const at = fromGroup.rows.findIndex(r => String(r.id) === g.id),
        row = fromGroup.rows[at],
        targetId = target?.dataset.boardRow;
      if (targetId === g.id) return;
      let to = targetId ? toGroup.rows.findIndex(r => String(r.id) === targetId) : toGroup.rows.length;
      if (target) {
        const b = target.getBoundingClientRect();
        if (e.clientY > b.top + b.height / 2) to++;
      }
      if (fromGroup === toGroup && at < to) to--;
      if (fromGroup === toGroup && at === to) return;
      fromGroup.rows.splice(at, 1);
      toGroup.rows.splice(Math.max(0, to), 0, row);
    }
    measure();
    latest.current = next;
    setDraft(next);
  }
  const handlersRef = useRef({ move, up: (e: PointerEvent<HTMLButtonElement>) => up(e), cancel });
  handlersRef.current = { move, up, cancel };
  useEffect(() => {
    const moving = (e: globalThis.PointerEvent) => {
        if (gesture.current) handlersRef.current.move(e as unknown as PointerEvent<HTMLButtonElement>);
      },
      ending = (e: globalThis.PointerEvent) => {
        if (gesture.current) handlersRef.current.up(e as unknown as PointerEvent<HTMLButtonElement>);
      },
      cancelling = () => {
        if (gesture.current) handlersRef.current.cancel();
      };
    window.addEventListener('pointermove', moving, { passive: false });
    window.addEventListener('pointerup', ending);
    window.addEventListener('pointercancel', cancelling);
    return () => {
      window.removeEventListener('pointermove', moving);
      window.removeEventListener('pointerup', ending);
      window.removeEventListener('pointercancel', cancelling);
    };
  }, []);
  function up(e: PointerEvent<HTMLButtonElement>) {
    e.stopPropagation();
    const g = gesture.current;
    if (g) {
      const next = latest.current;
      stop();
      if (g.active) void commit(g, next);
    }
  }
  function cancel() {
    const g = gesture.current;
    stop();
    if (g) setDraft(g.start);
  }
  function keyboard(e: KeyboardEvent<HTMLButtonElement>, type: 'group' | 'moment', id: string) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) || disabled || busy) return;
    e.preventDefault();
    e.stopPropagation();
    const before = latest.current,
      next = before.map(g => ({ ...g, rows: [...g.rows] })),
      delta = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1;
    let changed = false;
    if (type === 'group') {
      const at = next.findIndex(g => g.id === id),
        to = at + delta;
      if (to >= 0 && to < next.length) {
        next.splice(to, 0, ...next.splice(at, 1));
        changed = true;
      }
    } else {
      const index = next.findIndex(g => g.rows.some(r => String(r.id) === id)),
        g = next[index],
        at = g.rows.findIndex(r => String(r.id) === id);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const to = next[index + delta];
        if (to) {
          to.rows.push(...g.rows.splice(at, 1));
          changed = true;
        }
      } else if (at + delta >= 0 && at + delta < g.rows.length) {
        g.rows.splice(at + delta, 0, ...g.rows.splice(at, 1));
        changed = true;
      }
    }
    if (changed) {
      measure();
      setDraft(next);
      void commit({ type, id, start: before, x: 0, y: 0, dx: 0, dy: 0, width: 0, content: null, active: true }, next);
    }
  }
  function handle(type: 'group' | 'moment', id: string, title: string, content: ReactNode) {
    return (
      <button
        type="button"
        className="sorthandle"
        data-mutation
        disabled={busy || disabled}
        aria-label={'Flytta ' + title}
        title="Dra för att flytta"
        onPointerDown={e => down(e, type, id, content)}
        onKeyDown={e => keyboard(e, type, id)}
      >
        <GripVertical size={20} />
      </button>
    );
  }
  return (
    <>
      <div ref={root} className={'moment-board ' + (dragged ? 'is-dragging' : '')} aria-busy={busy}>
        {draft.map(g => (
          <section
            key={g.id}
            data-board-group={g.id}
            data-board-node={'g:' + g.id}
            className={'iucategorygroup ' + (dragged === g.id ? 'sort-source' : '')}
          >
            <div className="iucategoryhead">
              {renderHeader(
                g,
                g.id !== 'uncategorized' ? handle('group', g.id, g.title, <strong>{g.title}</strong>) : null,
              )}
            </div>
            <div className="studentlist iumomentlist">
              {g.rows.map(row => (
                <div
                  key={row.id}
                  data-board-row={String(row.id)}
                  data-board-node={'r:' + row.id}
                  className={dragged === String(row.id) ? 'sort-source' : ''}
                >
                  {renderMoment(
                    row,
                    handle(
                      'moment',
                      String(row.id),
                      'title' in row ? String(row.title) : String(row.id),
                      renderMoment(row, null),
                    ),
                  )}
                </div>
              ))}
              {!g.rows.length && <div className="moment-dropzone" aria-label={'Flytta moment till ' + g.title} />}
            </div>
          </section>
        ))}
      </div>
      {ghost &&
        createPortal(
          <div
            className="live-sort-ghost instructor-hub board-ghost"
            aria-hidden="true"
            style={{ left: ghost.x, top: ghost.y, width: ghost.width, maxHeight: 150 }}
          >
            {ghost.content}
          </div>,
          document.body,
        )}
      {message && (
        <p className="sortmessage" role="status">
          {message}
        </p>
      )}
    </>
  );
}
