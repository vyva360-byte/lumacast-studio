import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowLeftToLine,
  ArrowUpToLine,
  Blend,
  Box,
  Layers,
  Maximize2,
  Minus,
  MoveHorizontal,
  MoveVertical,
  PlaneTakeoff,
  Play,
  Plus,
  Power,
  RotateCw,
  Scissors,
  Shuffle,
  X,
  ZoomIn,
  type LucideIcon,
} from 'lucide-react';
import { engine } from '../engine/StudioEngine';
import { TRANSITIONS, TRANSITION_LABELS } from '../lib/constants';
import { clamp, easeOut, lerp } from '../lib/utils';
import {
  beginTBar,
  clearOverlayChannel,
  cutToProgram,
  overlaySlotClick,
  restartOnProgramTake,
  takeToProgram,
  toggleFtb,
} from '../state/actions';
import { useStudio } from '../state/store';
import type { TransitionType } from '../types';
import { typeLabel } from './inputMeta';
import { Kbd } from './ui';

const EFFECT_ICONS: Record<Exclude<TransitionType, 'cut'>, LucideIcon> = {
  fade: Blend,
  zoom: ZoomIn,
  wipe: MoveHorizontal,
  wipeV: MoveVertical,
  slide: ArrowLeftToLine,
  slideV: ArrowUpToLine,
  fly: PlaneTakeoff,
  crosszoom: Maximize2,
  flyrotate: RotateCw,
  cube: Box,
  cubezoom: ZoomIn,
  merge: Shuffle,
};

function PreviewCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    engine.addPreviewDisplay(canvas);
    return () => engine.removePreviewDisplay(canvas);
  }, []);
  return <canvas ref={ref} className="monitor-canvas" aria-label="Preview monitor" />;
}

function ProgramCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    engine.addProgramDisplay(canvas);
    return () => engine.removeProgramDisplay(canvas);
  }, []);
  return <canvas ref={ref} className="monitor-canvas" aria-label="Program monitor" />;
}

function TBar() {
  const [value, setValue] = useState(0);
  const valueRef = useRef(0);
  const dragging = useRef(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const animRef = useRef(0);

  const setBoth = (next: number) => {
    valueRef.current = next;
    setValue(next);
  };

  useEffect(() => () => cancelAnimationFrame(animRef.current), []);

  const progressFromEvent = (event: ReactPointerEvent<HTMLDivElement>): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return clamp((event.clientX - rect.left) / rect.width);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    cancelAnimationFrame(animRef.current);
    if (!engine.isManualTransition()) {
      const ok = beginTBar();
      if (!ok) {
        useStudio.getState().pushToast('Queue a different source in Preview to use the T-bar.', 'warn');
        return;
      }
    }
    const p = progressFromEvent(event);
    dragging.current = true;
    trackRef.current?.setPointerCapture(event.pointerId);
    engine.regrabManual(p);
    setBoth(p);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const p = progressFromEvent(event);
    engine.setManualProgress(p);
    setBoth(p);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      trackRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // pointer capture may already be released
    }
    const from = valueRef.current;
    engine.releaseManual(from);
    const target = from >= 0.5 ? 1 : 0;
    if (target === 1) restartOnProgramTake();
    const start = performance.now();
    const animate = () => {
      const t = clamp((performance.now() - start) / 260);
      const next = lerp(from, target, easeOut(t));
      setBoth(next);
      if (t < 1) {
        animRef.current = requestAnimationFrame(animate);
      } else {
        setBoth(0);
      }
    };
    animRef.current = requestAnimationFrame(animate);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 0.1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -0.1 : 0;
    if (step === 0) return;
    event.preventDefault();
    cancelAnimationFrame(animRef.current);
    if (!engine.isManualTransition()) {
      const ok = beginTBar();
      if (!ok) return;
      engine.regrabManual(0);
    }
    const next = clamp(valueRef.current + step);
    engine.setManualProgress(next);
    setBoth(next);
    if (next >= 0.999) {
      engine.releaseManual(1);
      restartOnProgramTake();
      const start = performance.now();
      const animate = () => {
        const t = clamp((performance.now() - start) / 240);
        setBoth(1 - easeOut(t));
        if (t < 1) animRef.current = requestAnimationFrame(animate);
        else setBoth(0);
      };
      animRef.current = requestAnimationFrame(animate);
    } else if (next <= 0.001) {
      engine.releaseManual(0);
      setBoth(0);
    }
  };

  const percent = Math.round(value * 100);

  return (
    <div className="tbar-wrap">
      <div className="tbar-head">
        <span className="panel-eyebrow">T-BAR</span>
        <span className="tbar-value mono">{percent > 0 ? `${percent}%` : 'MANUAL'}</span>
      </div>
      <div
        ref={trackRef}
        className={`tbar-track ${value > 0 ? 'is-engaged' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Manual transition T-bar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={onKeyDown}
      >
        <div className="tbar-ticks" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="tbar-fill" style={{ width: `${value * 100}%` }} />
        <div className="tbar-knob" style={{ left: `${value * 100}%` }}>
          <GripLines />
        </div>
      </div>
    </div>
  );
}

function GripLines() {
  return (
    <span className="grip-lines" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function TransitionRack() {
  const transitionType = useStudio((s) => s.project.transitionType);
  const durationMs = useStudio((s) => s.project.settings.transitionDurationMs);
  const previewId = useStudio((s) => s.project.previewId);
  const programId = useStudio((s) => s.project.programId);
  const ftb = useStudio((s) => s.ftb);
  const setTransitionType = useStudio((s) => s.setTransitionType);
  const setTransitionDuration = useStudio((s) => s.setTransitionDuration);

  const canTake = Boolean(previewId && previewId !== programId);

  return (
    <section className="transition-rack panel" aria-label="Transition controls">
      <div className="rack-head">
        <span className="panel-eyebrow">TRANSITION</span>
        <span className="rack-current">{TRANSITION_LABELS[transitionType]}</span>
      </div>

      <div className="rack-primary">
        <button
          type="button"
          className="cut-btn"
          onClick={cutToProgram}
          disabled={!canTake}
          title="Instant cut from Preview to Program (C)"
        >
          <Scissors size={15} />
          <span>Cut</span>
          <Kbd>C</Kbd>
        </button>
        <button
          type="button"
          className="take-btn"
          onClick={takeToProgram}
          disabled={!canTake}
          title={`${TRANSITION_LABELS[transitionType]} Preview into Program (T)`}
        >
          <Play size={14} fill="currentColor" />
          <span>Take</span>
          <Kbd dark>T</Kbd>
        </button>
      </div>

      <div className="rack-effect-head">
        <span className="panel-eyebrow">EFFECT</span>
        <span>{TRANSITION_LABELS[transitionType]}</span>
      </div>
      <div className="effect-grid" role="group" aria-label="Transition effect">
        {TRANSITIONS.map((item) => {
          const Icon = EFFECT_ICONS[item.type as Exclude<TransitionType, 'cut'>];
          const active = transitionType === item.type;
          return (
            <button
              key={item.type}
              type="button"
              className={`effect-btn ${active ? 'is-active' : ''}`}
              onClick={() => setTransitionType(item.type)}
              title={`${item.label} — ${item.hint}`}
              aria-label={`${item.label} transition`}
              aria-pressed={active}
            >
              <Icon size={15} />
            </button>
          );
        })}
      </div>

      <div className="rack-row">
        <div className="duration-stepper" title="Transition duration">
          <button
            type="button"
            onClick={() => setTransitionDuration(durationMs - 100)}
            aria-label="Decrease transition duration"
            disabled={durationMs <= 100}
          >
            <Minus size={11} />
          </button>
          <span className="mono">{(durationMs / 1000).toFixed(1)}s</span>
          <button
            type="button"
            onClick={() => setTransitionDuration(durationMs + 100)}
            aria-label="Increase transition duration"
            disabled={durationMs >= 4000}
          >
            <Plus size={11} />
          </button>
        </div>
        <button
          type="button"
          className={`ftb-btn ${ftb ? 'is-active' : ''}`}
          onClick={toggleFtb}
          title="Fade to black (F)"
          aria-pressed={ftb}
        >
          <Power size={12} />
          <span>FTB</span>
        </button>
      </div>

      <TBar />
    </section>
  );
}

function PreviewFooter() {
  return (
    <footer className="monitor-foot preview-foot">
      <span className="hint-item">
        <Kbd>C</Kbd> Cut
      </span>
      <span className="hint-item">
        <Kbd>T</Kbd> Take
      </span>
      <span className="hint-item hide-lg">
        <Kbd>F</Kbd> FTB
      </span>
      <span className="foot-note">Click a source below to queue it</span>
    </footer>
  );
}

function OverlayFooter() {
  const overlays = useStudio((s) => s.project.overlays);
  const overlayActive = useStudio((s) => s.project.overlayActive);
  const inputs = useStudio((s) => s.project.inputs);

  return (
    <footer className="monitor-foot overlay-foot">
      <span className="ovr-label">
        <Layers size={12} />
        <span className="panel-eyebrow">OVERLAYS</span>
      </span>
      <div className="ovr-slots">
        {[0, 1, 2, 3].map((channel) => {
          const id = overlays[channel];
          const input = id ? inputs.find((i) => i.id === id) : null;
          const active = Boolean(id && overlayActive[channel]);
          return (
            <div key={channel} className={`ovr-slot ${active ? 'is-active' : ''} ${input ? 'is-filled' : ''}`}>
              <button
                type="button"
                className="ovr-main"
                onClick={() => overlaySlotClick(channel)}
                title={
                  input
                    ? `Overlay ${channel + 1}: ${input.name} — click to ${active ? 'hide' : 'show'}`
                    : `Overlay ${channel + 1} is empty — click to assign the Preview source`
                }
              >
                <span className="ovr-num">{channel + 1}</span>
                <span className="ovr-name">{input ? input.name : 'Empty'}</span>
              </button>
              {input && (
                <button
                  type="button"
                  className="ovr-clear"
                  onClick={(event) => {
                    event.stopPropagation();
                    clearOverlayChannel(channel);
                  }}
                  title={`Clear Overlay ${channel + 1}`}
                  aria-label={`Clear Overlay ${channel + 1}`}
                >
                  <X size={11} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </footer>
  );
}

export function Monitors() {
  const project = useStudio((s) => s.project);
  const record = useStudio((s) => s.record);
  const stream = useStudio((s) => s.stream);
  const ftb = useStudio((s) => s.ftb);

  const preview = project.inputs.find((i) => i.id === project.previewId) ?? null;
  const program = project.inputs.find((i) => i.id === project.programId) ?? null;
  const isLive = stream.status === 'live';
  const isRec = record.status === 'recording';

  return (
    <div className="monitors">
      <section className="monitor-card monitor-preview" aria-label="Preview monitor">
        <header className="monitor-head">
          <div className="monitor-ident">
            <span className="monitor-dot" />
            <span>PREVIEW</span>
          </div>
          <div className="monitor-source">
            <span className="monitor-source-name">{preview?.name ?? 'No source'}</span>
            <span className="monitor-kind">{preview ? typeLabel(preview) : 'Empty'}</span>
          </div>
        </header>
        <div className="monitor-screen">
          <PreviewCanvas />
          <span className="screen-tag tag-pvw">
            <span className="tag-dot" />
            PVW
          </span>
          <span className="screen-format mono">
            {project.settings.width}×{project.settings.height}
          </span>
        </div>
        <PreviewFooter />
      </section>

      <TransitionRack />

      <section className="monitor-card monitor-program" aria-label="Program monitor">
        <header className="monitor-head">
          <div className="monitor-ident">
            <span className="monitor-dot" />
            <span>PROGRAM</span>
          </div>
          <div className="monitor-source">
            <span className="monitor-source-name">{program?.name ?? 'No source'}</span>
            <span className="monitor-kind">{program ? typeLabel(program) : 'Empty'}</span>
          </div>
        </header>
        <div className="monitor-screen">
          <ProgramCanvas />
          <span className={`screen-tag ${isLive ? 'tag-onair' : 'tag-pgm'}`}>
            <span className="tag-dot" />
            {isLive ? 'ON AIR' : 'PGM'}
          </span>
          <div className="screen-chips">
            {isRec && (
              <span className="screen-chip is-rec">
                <span className="rec-dot" />
                {record.paused ? 'PAUSED' : 'REC'}
              </span>
            )}
            {ftb && <span className="screen-chip is-ftb">FTB</span>}
          </div>
        </div>
        <OverlayFooter />
      </section>
    </div>
  );
}
