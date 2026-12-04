'use client';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
export default function ConfirmRemoval({
  open,
  message,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  message: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="modalback"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Ta bort bedömning?"
        onClick={e => e.stopPropagation()}
      >
        <h2>Ta bort bedömning?</h2>
        <p>{message}</p>
        <p>Borttagningen registreras i aktivitetsloggen. En administratör kan återställa bedömningen därifrån.</p>
        <div className="modalactions">
          <button className="cancel-button" type="button" autoFocus disabled={busy} onClick={onCancel}>
            Avbryt
          </button>
          <button type="button" className="primary" disabled={busy} onClick={onConfirm}>
            <Trash2 size={17} /> Ta bort bedömning
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
