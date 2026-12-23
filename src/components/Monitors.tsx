import { useRef } from 'react';
import { useStudioEngine } from '../engine/StudioEngine';
import { useStore } from '../state/store';
import { ChevronDown, Radio, Zap } from 'lucide-react';
import { TRANSITION_TYPES, TRANSITION_LABELS } from '../constants';
import type { TransitionType } from '../types';
import { formatTimecode } from '../lib/utils';

interface MonitorsProps {
  engine: ReturnType<typeof useStudioEngine>;
}

export function Monitors({ engine }: MonitorsProps) {
  const project = useStore((state) => state.project);
  const transition = useStore((state) => state.transition);
  const setTransition = useStore((state) => state.setTransition);
  const previewInput = project.inputs.find((input) => input.id === project.previewId);
  const programInput = project.inputs.find((input) => input.id === project.programId);
  const [transitionType, setTransitionType] = useStateSafe<TransitionType>('fade');
  const dragging = useRef(false);

  const doTake = () => {
    if (!project.previewId) return;
    engine.startTransition(project.previewId, transitionType);
  };
  const doCut = () => {
    if (!project.previewId) return;
    useStore.getState().setProgram(project.previewId);
  };
  const tbarValue = transition?.manual ? transition.progress : transition ? transition.progress : 0;

  return (
    <div className="monitors-wrap">
      <div className="monitor-grid">
        <div className="monitor-block preview">
          <div className="monitor-head">
            <span className="monitor-label">PREVIEW</span>
            <span className="monitor-input">{previewInput?.name ?? 'No Input'}</span>
          </div>
          <div className="monitor-frame">
            <canvas ref={engine.previewRef} aria-label="Preview monitor" />
            <span className="safe-area" aria-hidden="true" />
            <span className="monitor-badge pvw">PVW</span>
          </div>
        </div>
        <div className="monitor-block program">
          <div className="monitor-head">
            <span className="monitor-label">PROGRAM</span>
            <span className="monitor-input">{programInput?.name ?? 'No Input'}</span>
          </div>
          <div className="monitor-frame">
            <canvas ref={engine.programRef} aria-label="Program monitor" />
            <canvas ref={engine.outputRef} className="output-canvas" aria-label="Program output canvas" />
            <span className="safe-area" aria-hidden="true" />
            <span className="monitor-badge pgm">PGM</span>
          </div>
        </div>
      </div>

      <div className="transition-rack">
        <div className="transition-primary">
          <button className="cut-btn" onClick={doCut}>CUT</button>
          <button className="take-btn" onClick={doTake}><Zap size={15} />TAKE</button>
          <button className={`ftb-btn ${useStore((state) => state.ftb) > 0 ? 'active' : ''}`} onClick={() => useStore.getState().setFtb(useStore.getState().ftb > 0 ? 0 : 1)}>
            <Radio size={14} />FTB
          </button>
        </div>
        <div className="transition-settings">
          <label>
            <span>Transition</span>
            <span className="select-wrap">
              <select value={transitionType} onChange={(event) => setTransitionType(event.target.value as TransitionType)}>
                {TRANSITION_TYPES.filter((type) => type !== 'cut').map((type) => (
                  <option key={type} value={type}>{TRANSITION_LABELS[type]}</option>
                ))}
              </select>
              <ChevronDown size={13} />
            </span>
          </label>
          <label>
            <span>Duration</span>
            <span className="duration-stepper">
              <button onClick={() => useStore.getState().updateProject({ settings: { ...project.settings, transitionMs: Math.max(100, project.settings.transitionMs - 100) } })}>−</button>
              <input value={project.settings.transitionMs} readOnly aria-label="Transition duration in milliseconds" />
              <button onClick={() => useStore.getState().updateProject({ settings: { ...project.settings, transitionMs: Math.min(4000, project.settings.transitionMs + 100) } })}>+</button>
            </span>
          </label>
          <span className="duration-readout">{(project.settings.transitionMs / 1000).toFixed(1)}s</span>
        </div>
        <div className={`tbar-wrap ${transition?.manual ? 'active' : ''}`}>
          <span className="tbar-label">T-BAR</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.001"
            value={tbarValue}
            aria-label="Manual transition T-bar"
            onPointerDown={() => { dragging.current = true; }}
            onPointerUp={() => { dragging.current = false; }}
            onChange={(event) => engine.setTbar(Number(event.target.value))}
          />
          <span className="tbar-knob" style={{ left: `calc(${tbarValue * 100}% - 7px)` }} />
        </div>
      </div>
      <div className="monitor-footer">
        <span><i className="dot green" />{project.settings.width} × {project.settings.height} @ {project.settings.fps} fps</span>
        <span>{transition ? `${TRANSITION_LABELS[transition.type]} ${Math.round(transition.progress * 100)}%` : 'Engine ready'}</span>
        <span>{formatTimecode(performance.now() / 1000, project.settings.fps)}</span>
      </div>
    </div>
  );
}

function useStateSafe<T>(initial: T): [T, (value: T) => void] {
  const [value, setValue] = React.useState<T>(initial);
  return [value, setValue];
}

import React from 'react';