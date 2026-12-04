'use client';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { SortAction } from './sort-action';
import { GripVertical, X, Plus, Settings2, Check, RotateCcw } from 'lucide-react';
import { defaultModules, moduleNames, type ModuleKind, type PanelModule } from './panel-types';
function arrange(rows: PanelModule[], id: string) {
  const fixed = rows.find(m => m.id === id);
  if (!fixed) return rows;
  const done = [fixed];
  for (const source of rows.filter(m => m.id !== id).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const m = { ...source };
    while (done.some(r => m.x < r.x + r.w && m.x + m.w > r.x && m.y < r.y + r.h && m.y + m.h > r.y)) {
      m.y = Math.min(
        ...done
          .filter(r => m.x < r.x + r.w && m.x + m.w > r.x && m.y < r.y + r.h && m.y + m.h > r.y)
          .map(r => r.y + r.h),
      );
    }
    done.push(m);
  }
  return rows.map(m => done.find(r => r.id === m.id)!);
}
export default function PanelLayout({
  saved,
  onSave,
  render,
  onOpen,
  renderHeaderAction,
  toolbarHost,
  onEditChange,
  readonly = false,
  allowed,
}: {
  allowed?: ModuleKind[];
  saved?: PanelModule[];
  onSave: (layout: PanelModule[]) => Promise<void>;
  render: (kind: ModuleKind) => ReactNode;
  renderHeaderAction?: (kind: ModuleKind) => ReactNode;
  readonly?: boolean;
  onOpen: (kind: ModuleKind) => void;
  toolbarHost: HTMLElement | null;
  onEditChange: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState(false),
    [layout, setLayout] = useState(saved || defaultModules),
    [catalog, setCatalog] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [dragOffset, setDragOffset] = useState<{ id: string; dx: number; dy: number; resize: boolean } | null>(null),
    positions = useRef(new Map<string, DOMRect>());
  const scrolling = useRef(0),
    pointer = useRef({ x: 0, y: 0 });
  useEffect(() => () => cancelAnimationFrame(scrolling.current), []);
  const grid = useRef<HTMLDivElement>(null),
    gesture = useRef<{
      id: string;
      x: number;
      y: number;
      base: PanelModule[];
      resize: boolean;
      col: number;
      row: number;
      scroll: number;
    } | null>(null);
  const permitted = (rows: PanelModule[]) => rows.filter(m => !allowed || allowed.includes(m.kind));
  const shown = permitted(editing ? layout : saved || defaultModules);
  useLayoutEffect(() => {
    if (!positions.current.size || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const el of grid.current?.querySelectorAll<HTMLElement>('[data-panel-id]') || []) {
      if (el.dataset.panelId === dragOffset?.id) continue;
      const old = positions.current.get(el.dataset.panelId!),
        next = el.getBoundingClientRect();
      if (old && (old.x !== next.x || old.y !== next.y)) {
        el.getAnimations().forEach(a => a.cancel());
        el.animate([{ transform: `translate(${old.x - next.x}px,${old.y - next.y}px)` }, { transform: 'none' }], {
          duration: 260,
          easing: 'cubic-bezier(.2,.8,.2,1)',
        });
      }
    }
    positions.current.clear();
  }, [layout]);
  function change(id: string, patch: Partial<PanelModule>) {
    setLayout(rows =>
      arrange(
        rows.map(m => (m.id === id ? { ...m, ...patch } : m)),
        id,
      ),
    );
  }
  function start(e: React.PointerEvent<HTMLButtonElement>, m: PanelModule, resize: boolean) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const bounds = grid.current!.getBoundingClientRect(),
      mobile = window.innerWidth < 750;
    gesture.current = {
      id: m.id,
      x: e.clientX,
      y: e.clientY,
      base: layout.map(r => ({ ...r })),
      resize,
      scroll: window.scrollY,
      col: mobile ? bounds.width / 12 : (bounds.width + 16) / 12,
      row: 80,
    };
  }
  function move(e: React.PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g) return;
    pointer.current = { x: e.clientX, y: e.clientY };
    if (!scrolling.current) {
      const tick = () => {
        const current = gesture.current;
        if (!current) return;
        const y = pointer.current.y,
          was = window.scrollY;
        if (y > window.innerHeight - 70) window.scrollBy(0, 16);
        else if (y < 70) window.scrollBy(0, -16);
        if (window.scrollY !== was)
          move({ clientX: pointer.current.x, clientY: y } as React.PointerEvent<HTMLButtonElement>);
        scrolling.current = requestAnimationFrame(tick);
      };
      scrolling.current = requestAnimationFrame(tick);
    }
    positions.current = new Map(
      [...(grid.current?.querySelectorAll<HTMLElement>('[data-panel-id]') || [])].map(el => [
        el.dataset.panelId!,
        el.getBoundingClientRect(),
      ]),
    );
    setDragOffset({ id: g.id, dx: e.clientX - g.x, dy: e.clientY - g.y + window.scrollY - g.scroll, resize: g.resize });
    const m = g.base.find(r => r.id === g.id)!,
      dx = Math.round((e.clientX - g.x) / g.col),
      dy = Math.round((e.clientY - g.y + window.scrollY - g.scroll) / g.row);
    const patch = g.resize
      ? { w: Math.max(2, Math.min(12 - m.x, m.w + dx)), h: Math.max(3, Math.min(20, m.h + dy)) }
      : { x: Math.max(0, Math.min(12 - m.w, m.x + dx)), y: Math.max(0, Math.min(1000, m.y + dy)) };
    setLayout(
      arrange(
        g.base.map(r => (r.id === m.id ? { ...r, ...patch } : r)),
        m.id,
      ),
    );
  }
  function finish() {
    cancelAnimationFrame(scrolling.current);
    scrolling.current = 0;
    gesture.current = null;
    setDragOffset(null);
  }
  const controls = (
    <div className="panel-layout-toolbar">
      {editing ? (
        <>
          <SortAction
            onClick={() => {
              setEditing(false);
              onEditChange(false);
              setCatalog(false);
              setError('');
            }}
            disabled={busy}
          >
            Avbryt
          </SortAction>
          <SortAction onClick={() => setCatalog(!catalog)} disabled={busy}>
            <Plus size={16} /> Lägg till modul
          </SortAction>
          <SortAction
            className="primary"
            data-mutation
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await onSave(layout);
                setEditing(false);
                onEditChange(false);
                setCatalog(false);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check size={16} /> Spara
          </SortAction>
        </>
      ) : (
        <SortAction
          disabled={readonly}
          data-mutation
          onClick={() => {
            setLayout((saved || defaultModules).map(m => ({ ...m })));
            setEditing(true);
            onEditChange(true);
          }}
        >
          <Settings2 size={16} /> Anpassa panelen
        </SortAction>
      )}
    </div>
  );
  return (
    <>
      {toolbarHost ? createPortal(controls, toolbarHost) : controls}
      {error && (
        <p className="formerror" role="alert">
          {error}
        </p>
      )}
      {editing && catalog && (
        <div className="panel-catalog">
          <strong>Lägg till modul</strong>
          {(Object.keys(moduleNames) as ModuleKind[])
            .filter(kind => !allowed || allowed.includes(kind))
            .map(kind => (
              <button
                key={kind}
                disabled={layout.length >= 40}
                onClick={() =>
                  setLayout(rows => [
                    ...rows,
                    { id: crypto.randomUUID(), kind, x: 0, y: Math.max(0, ...rows.map(r => r.y + r.h)), w: 4, h: 4 },
                  ])
                }
              >
                <Plus size={15} />
                {moduleNames[kind]}
              </button>
            ))}
          <button onClick={() => setLayout(defaultModules.map(m => ({ ...m })))}>
            <RotateCcw size={15} /> Återställ standardlayout
          </button>
        </div>
      )}
      <div className={'panel-grid ' + (editing ? 'panel-grid-edit' : '')} ref={grid}>
        {[...shown]
          .sort((a, b) => a.y - b.y || a.x - b.x)
          .map(m => (
            <section
              className={
                'panel-module ' +
                (m.kind === 'grundschema'
                  ? 'panel-schedule-module'
                  : m.kind === 'planning'
                    ? 'panel-planning-module'
                    : m.kind === 'introduction'
                      ? 'panel-introduction-module'
                      : m.kind === 'notes'
                        ? 'panel-notes-module'
                        : '')
              }
              key={m.id}
              data-panel-id={m.id}
              style={
                {
                  ...(dragOffset?.id === m.id && gesture.current
                    ? (() => {
                        const g = gesture.current,
                          base = g.base.find(r => r.id === m.id)!;
                        return g.resize
                          ? {
                              width: Math.max(g.col * 2, base.w * g.col + dragOffset.dx - 16),
                              height: Math.max(224, base.h * 80 + dragOffset.dy - 16),
                              zIndex: 5,
                            }
                          : {
                              transform: `translate(${dragOffset.dx - (m.x - base.x) * g.col}px,${dragOffset.dy - (m.y - base.y) * g.row}px)`,
                              zIndex: 5,
                              boxShadow: '0 12px 30px #0003',
                            };
                      })()
                    : {}),
                  gridColumn: `${m.x + 1} / span ${m.w}`,
                  gridRow: `${m.y + 1} / span ${m.h}`,
                  minHeight: editing ? undefined : Math.min(m.h * 60, 360),
                  '--panel-height': `${m.h * 80 - 16}px`,
                } as CSSProperties & { '--panel-height': string }
              }
            >
              <header>
                {editing && (
                  <button
                    className="panel-grip"
                    aria-label={'Flytta ' + moduleNames[m.kind]}
                    onPointerDown={e => start(e, m, false)}
                    onPointerMove={move}
                    onPointerUp={finish}
                    onPointerCancel={finish}
                    onKeyDown={e => {
                      const delta = {
                        ArrowLeft: { x: Math.max(0, m.x - 1) },
                        ArrowRight: { x: Math.min(12 - m.w, m.x + 1) },
                        ArrowUp: { y: Math.max(0, m.y - 1) },
                        ArrowDown: { y: m.y + 1 },
                      }[e.key];
                      if (delta) {
                        e.preventDefault();
                        change(m.id, delta);
                      }
                    }}
                  >
                    <GripVertical size={18} />
                  </button>
                )}
                <h2>
                  <button className="panel-heading-link" disabled={editing} onClick={() => onOpen(m.kind)}>
                    {moduleNames[m.kind]}
                  </button>
                </h2>
                {renderHeaderAction?.(m.kind)}
                {editing && (
                  <button
                    aria-label={'Ta bort modulen ' + moduleNames[m.kind]}
                    onClick={() => setLayout(rows => rows.filter(r => r.id !== m.id))}
                  >
                    <X size={17} />
                  </button>
                )}
              </header>
              <div className="panel-module-content" data-live-sort-list>
                {render(m.kind)}
              </div>
              {editing && (
                <footer className="panel-size">
                  <label>
                    Bredd{' '}
                    <select
                      aria-label={'Bredd ' + moduleNames[m.kind]}
                      value={m.w}
                      onChange={e => change(m.id, { w: +e.target.value, x: Math.min(m.x, 12 - +e.target.value) })}
                    >
                      {Array.from({ length: 11 }, (_, i) => i + 2).map(n => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Höjd{' '}
                    <input
                      aria-label={'Höjd ' + moduleNames[m.kind]}
                      type="number"
                      min={3}
                      max={20}
                      value={m.h}
                      onChange={e => change(m.id, { h: Math.max(3, Math.min(20, +e.target.value)) })}
                    />
                  </label>
                  <button
                    className="panel-resize"
                    aria-label={'Ändra storlek på ' + moduleNames[m.kind]}
                    onPointerDown={e => start(e, m, true)}
                    onPointerMove={move}
                    onPointerUp={finish}
                    onPointerCancel={finish}
                  >
                    ◢
                  </button>
                </footer>
              )}
            </section>
          ))}
      </div>
      {!shown.length && (
        <div className="empty">Inga moduler visas. Välj Anpassa panelen för att lägga till moduler.</div>
      )}
    </>
  );
}
