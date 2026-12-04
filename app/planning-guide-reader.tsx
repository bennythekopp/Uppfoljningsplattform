'use client';
import { useEffect, useState } from 'react';
import Modal from './ui-modal';
import { fetchJson } from './request-json';
export default function PlanningGuideReader({ onClose }: { onClose: () => void }) {
  const [count, setCount] = useState(0),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(100),
    [error, setError] = useState('');
  useEffect(() => {
    void fetchJson('/api/planning-guide?manifest=1')
      .then(v => setCount(v.pages))
      .catch(() => setError('Instruktionen kunde inte läsas. Försök igen.'));
  }, []);
  return (
    <Modal title="Planeringsinstruktion" className="guide-reader" onClose={onClose}>
      <nav className="panel-inline-actions">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Föregående sida">
          ←
        </button>
        <label>
          Sida{' '}
          <input
            aria-label="Sida"
            type="number"
            min={1}
            max={count}
            value={page}
            onChange={e => {
              const n = e.target.valueAsNumber;
              if (Number.isInteger(n) && n >= 1 && n <= count) setPage(n);
            }}
          />{' '}
          / {count || '…'}
        </label>
        <button disabled={page >= count} onClick={() => setPage(page + 1)} aria-label="Nästa sida">
          →
        </button>
        <button onClick={() => setZoom(Math.max(50, zoom - 25))} aria-label="Zooma ut">
          −
        </button>
        <span>{zoom}%</span>
        <button onClick={() => setZoom(Math.min(250, zoom + 25))} aria-label="Zooma in">
          +
        </button>
        <a className="secondary" href="/api/planning-guide?download=1" download>
          Ladda ned PDF
        </a>
        <button
          disabled={!count}
          onClick={() => {
            const frame = document.createElement('iframe');
            frame.style.cssText = 'position:fixed;left:-10000px;width:1200px;height:900px';
            document.body.append(frame);
            const doc = frame.contentDocument!;
            doc.open();
            doc.write(
              '<!doctype html><style>@page{size:landscape;margin:0}body{margin:0}img{width:100%;break-after:page;display:block}</style>',
            );
            doc.close();
            Promise.all(
              Array.from(
                { length: count },
                (_, i) =>
                  new Promise<void>(resolve => {
                    const img = doc.createElement('img');
                    img.src = '/api/planning-guide?page=' + (i + 1);
                    img.onload = () => resolve();
                    img.onerror = () => resolve();
                    doc.body.append(img);
                  }),
              ),
            ).then(() => {
              frame.contentWindow!.addEventListener('afterprint', () => frame.remove(), { once: true });
              frame.contentWindow!.print();
              setTimeout(() => frame.remove(), 120000);
            });
          }}
        >
          Skriv ut
        </button>
      </nav>
      {error && <p role="alert">{error}</p>}
      <div style={{ height: '70vh', overflow: 'auto', background: '#333', padding: 12 }}>
        {count ? (
          <img
            key={page}
            src={'/api/planning-guide?page=' + page}
            alt={'Planeringsinstruktion sida ' + page}
            style={{ width: zoom + '%', maxWidth: 'none', display: 'block' }}
            onError={() => setError('Sidan kunde inte läsas.')}
          />
        ) : (
          <p>Läser instruktionen…</p>
        )}
      </div>
      <footer>
        <button className="secondary" onClick={onClose}>
          Stäng
        </button>
      </footer>
    </Modal>
  );
}
