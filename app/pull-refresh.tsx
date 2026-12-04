'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import RefreshSymbol from './refresh-symbol';
export function PullRefresh({ onRefresh, children }: { onRefresh: () => Promise<void>; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null),
    fn = useRef(onRefresh),
    busy = useRef(false),
    suppress = useRef(false);
  fn.current = onRefresh;
  const [offset, setOffset] = useState(0),
    [state, setState] = useState<'idle' | 'loading' | 'done'>('idle'),
    [pulling, setPulling] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null,
      distance = 0,
      tracking = false,
      alive = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      start = null;
      distance = 0;
      tracking = false;
      suppress.current = false;
      setPulling(false);
      if (!busy.current) setOffset(0);
    };
    const down = (e: TouchEvent) => {
      if (
        window.innerWidth > 900 ||
        busy.current ||
        e.touches.length !== 1 ||
        document.querySelector('.modalback,.draweropen,dialog[open],[data-live-sort-active=true]')
      )
        return;
      const target = e.target as HTMLElement;
      if (target.closest('input,select,textarea,[contenteditable=true],.sorthandle,[draggable=true]')) return;
      if (window.scrollY > 0) return;
      for (let node: HTMLElement | null = target; node; node = node.parentElement) {
        if (node.scrollTop > 1) return;
        if (node === el) break;
      }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      distance = 0;
      tracking = false;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      if (e.touches.length !== 1) {
        reset();
        return;
      }
      const dx = e.touches[0].clientX - start.x,
        dy = e.touches[0].clientY - start.y;
      if (!tracking) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          reset();
          return;
        }
        tracking = true;
        suppress.current = true;
        setPulling(true);
      }
      if (e.cancelable) e.preventDefault();
      distance = Math.min(100, Math.max(0, dy * 0.45));
      setOffset(distance);
    };
    const end = () => {
      const refresh = tracking && distance >= 64;
      start = null;
      tracking = false;
      distance = 0;
      setPulling(false);
      clearTimeout(timer);
      timer = setTimeout(() => {
        suppress.current = false;
      }, 350);
      if (!refresh) {
        setOffset(0);
        return;
      }
      busy.current = true;
      setState('loading');
      setOffset(48);
      setError('');
      void Promise.resolve()
        .then(() => fn.current())
        .then(() => {
          if (alive) setState('done');
        })
        .catch(e => {
          if (alive) setError((e as Error).message);
        })
        .finally(() => {
          if (alive) {
            clearTimeout(timer);
            timer = setTimeout(() => {
              if (alive) {
                setOffset(0);
                setState('idle');
                busy.current = false;
                suppress.current = false;
              }
            }, 400);
          }
        });
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', reset);
    return () => {
      alive = false;
      clearTimeout(timer);
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', reset);
    };
  }, []);
  return (
    <div
      ref={root}
      className={'tc-page-pull-region' + (pulling ? ' is-pulling' : '')}
      aria-busy={state === 'loading'}
      onClickCapture={e => {
        if (suppress.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        className="tc-page-pull-indicator"
        role="status"
        aria-live="polite"
        style={{ height: offset, opacity: offset > 5 ? 1 : 0 }}
      >
        {offset > 0 && (
          <>
            <RefreshSymbol loading={state === 'loading'} done={state === 'done'} offset={offset} />
            <span>
              {state === 'loading'
                ? 'Uppdaterar…'
                : state === 'done'
                  ? 'Uppdaterat'
                  : offset >= 64
                    ? 'Släpp för att uppdatera'
                    : 'Dra för att uppdatera'}
            </span>
          </>
        )}
      </div>
      <div className="tc-page-pull-content" style={{ transform: offset ? `translateY(${offset}px)` : undefined }}>
        {error && (
          <p className="formerror" role="alert">
            Sidan kunde inte uppdateras: {error}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
