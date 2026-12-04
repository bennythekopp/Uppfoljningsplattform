'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import RefreshSymbol from '../refresh-symbol';
import { pullDistance, pullThreshold } from './calendar';
export default function PlanningPullRefresh({
  onRefresh,
  children,
  disabled = false,
}: {
  onRefresh: () => Promise<void>;
  children: ReactNode;
  disabled?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null),
    fn = useRef(onRefresh),
    blocked = useRef(disabled),
    busy = useRef(false),
    suppressClick = useRef(false),
    [offset, setOffset] = useState(0),
    [pulling, setPulling] = useState(false),
    [loading, setLoading] = useState(false);
  fn.current = onRefresh;
  blocked.current = disabled;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null,
      distance = 0,
      vertical = false,
      alive = true,
      clickTimer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      suppressClick.current = false;
      start = null;
      distance = 0;
      vertical = false;
      setPulling(false);
      if (!busy.current) setOffset(0);
    };
    const down = (e: TouchEvent) => {
      if (blocked.current || busy.current || e.touches.length !== 1) return;
      const target = e.target as HTMLElement;
      if (target.closest('input,select,textarea,[role=dialog]')) return;
      const scroll = target.closest('.tcpa-grid-scroll');
      if (scroll && scroll.scrollTop > 0) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      distance = 0;
      vertical = false;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      if (blocked.current || e.touches.length !== 1) {
        reset();
        return;
      }
      const dx = e.touches[0].clientX - start.x,
        dy = e.touches[0].clientY - start.y;
      if (!vertical) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (Math.abs(dx) > Math.abs(dy) || dy <= 0) {
          reset();
          return;
        }
        vertical = true;
        setPulling(true);
        suppressClick.current = true;
      }
      e.preventDefault();
      distance = pullDistance(dy);
      setOffset(distance);
    };
    const end = () => {
      const refresh = vertical && distance >= pullThreshold && !blocked.current;
      start = null;
      distance = 0;
      vertical = false;
      setPulling(false);
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => {
        suppressClick.current = false;
      }, 350);
      if (!refresh) {
        setOffset(0);
        return;
      }
      busy.current = true;
      setLoading(true);
      setOffset(48);
      void Promise.resolve()
        .then(() => fn.current())
        .catch(() => {})
        .finally(() => {
          busy.current = false;
          if (alive) {
            setLoading(false);
            setOffset(0);
          }
        });
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', reset);
    return () => {
      alive = false;
      clearTimeout(clickTimer);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', reset);
    };
  }, []);
  return (
    <div
      ref={root}
      className={'tcpa-refresh-region' + (pulling ? ' is-pulling' : '') + (loading ? ' is-refreshing' : '')}
      aria-busy={loading}
      onClickCapture={e => {
        if (suppressClick.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        className="tcpa-refresh-indicator"
        role="status"
        aria-live="polite"
        style={{ height: offset, opacity: offset > 5 ? 1 : 0 }}
      >
        {offset > 0 && (
          <>
            <RefreshSymbol loading={loading} offset={offset} />
            <span>
              {loading ? 'Uppdaterar…' : offset >= pullThreshold ? 'Släpp för att uppdatera' : 'Dra för att uppdatera'}
            </span>
          </>
        )}
      </div>
      <div className="tcpa-refresh-content" style={{ transform: `translateY(${offset}px)` }}>
        {children}
      </div>
    </div>
  );
}
