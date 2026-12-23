import { AlertTriangle, Check, Info, X } from 'lucide-react';
import { useStudio } from '../state/store';

export function Toasts() {
  const toasts = useStudio((s) => s.toasts);
  const dismiss = useStudio((s) => s.dismissToast);

  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = toast.tone === 'success' ? Check : toast.tone === 'error' || toast.tone === 'warn' ? AlertTriangle : Info;
        return (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
            <span className="toast-icon">
              <Icon size={14} strokeWidth={2.6} />
            </span>
            <span className="toast-msg">{toast.message}</span>
            <button type="button" className="toast-close" onClick={() => dismiss(toast.id)} aria-label="Dismiss notification">
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
