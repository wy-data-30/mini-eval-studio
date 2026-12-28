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
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]"
      onClick={closeConfirmDialog}
    >
      <div
        className="w-full max-w-md rounded-lg border border-slate-200/80 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-desc"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                isDanger
                  ? 'border-rose-200 bg-rose-50 text-rose-600'
                  : 'border-amber-200 bg-amber-50 text-amber-600'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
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
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="关闭确认框"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-200/80 px-5 py-3">
          <button
            type="button"
            onClick={closeConfirmDialog}
            className="rounded-md border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium text-white transition-colors ${
              isDanger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            {dialog.confirmLabel || '确认执行'}
          </button>
        </div>
      </div>
    </div>
  );
};
