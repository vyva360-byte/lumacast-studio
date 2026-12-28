import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { formatClock } from '../lib/utils';

export function StereoMeter({
  kind,
  inputId,
  size = 'sm',
}: {
  kind: 'master' | 'input' | 'a' | 'b' | 'headphone';
  inputId?: string;
  size?: 'sm' | 'lg';
}) {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const peakRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (ts - last < 28) return;
      last = ts;
      const levels =
        kind === 'input'
          ? audioEngine.getInputLevels(inputId ?? '')
          : kind === 'master'
            ? audioEngine.getMasterLevels()
            : audioEngine.getBusLevels(kind);
      if (leftRef.current) leftRef.current.style.transform = `scaleY(${Math.max(0.012, levels.l)})`;
      if (rightRef.current) rightRef.current.style.transform = `scaleY(${Math.max(0.012, levels.r)})`;
      if (peakRef.current) peakRef.current.style.bottom = `${Math.min(97, levels.peak * 100)}%`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [kind, inputId]);

  return (
    <div className={`stereo-meter is-${size}`} aria-hidden="true">
      <div className="meter-col">
        <div className="meter-fill" ref={leftRef} />
      </div>
      <div className="meter-col">
        <div className="meter-fill" ref={rightRef} />
      </div>
      <div className="meter-peak" ref={peakRef} />
    </div>
  );
}

export function LiveTimer({ startedAt, pausedAt }: { startedAt: number | null; pausedAt?: number | null }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), 250);
    return () => window.clearInterval(id);
  }, []);
  const end = pausedAt ?? Date.now();
  const seconds = startedAt ? (end - startedAt) / 1000 : 0;
  return <span className="tabular">{formatClock(seconds)}</span>;
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="toggle-thumb" />
    </button>
  );
}

export function ModalShell({
  title,
  subtitle,
  icon,
  onClose,
  children,
  footer,
  size = 'md',
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-head">
          <div className="modal-title-wrap">
            {icon && <div className="modal-icon">{icon}</div>}
            <div>
              <h2>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Kbd({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return <kbd className={`kbd ${dark ? 'kbd-dark' : ''}`}>{children}</kbd>;
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}
