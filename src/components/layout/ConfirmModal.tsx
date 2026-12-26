import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useEvalStore } from '../../store/useEvalStore';
import { useBodyScrollLock } from '../../utils/useBodyScrollLock';

export const ConfirmModal: React.FC = () => {
  const dialog = useEvalStore((s) => s.confirmDialog);
  const closeConfirmDialog = useEvalStore((s) => s.closeConfirmDialog);

  useBodyScrollLock(Boolean(dialog));

  useEffect(() => {
    if (!dialog) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeConfirmDialog();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [dialog, closeConfirmDialog]);

  if (!dialog) return null;

  const isDanger = dialog.tone === 'danger';

  const handleConfirm = () => {
    const action = dialog.onConfirm;
    closeConfirmDialog();
    action();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onClick={closeConfirmDialog}
    >
      <div
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-desc"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                isDanger
                  ? 'bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-600/20'
                  : 'bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-600/20'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3
                id="confirm-modal-title"
                className="text-sm font-semibold text-slate-900"
              >
                {dialog.title}
              </h3>
              <p
                id="confirm-modal-desc"
                className="mt-1.5 text-xs leading-relaxed text-slate-600"
              >
                {dialog.description}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeConfirmDialog}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="关闭确认框"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
          <button
            type="button"
            onClick={closeConfirmDialog}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {dialog.confirmLabel || '确认执行'}
          </button>
        </div>
      </div>
    </div>
  );
};
