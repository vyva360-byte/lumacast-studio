import { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import type { InputDef } from '../types';
import { useStore } from '../state/store';

function Meter({ level, peak }: { level: number; peak: number }) {
  return (
    <div className="meter-track">
      <div className="meter-fill" style={{ height: `${Math.round(level * 100)}%` }} />
      <div className="meter-peak" style={{ bottom: `${Math.round(peak * 100)}%` }} />
    </div>
  );
}

export function AudioStrip({ input, onAir }: { input: InputDef; onAir: boolean }) {
  const [levels, setLevels] = useState({ left: 0, right: 0, peak: 0 });
  const frame = useRef(0);
  const updateInput = useStore((state) => state.updateInput);
  const project = useStore((state) => state.project);
  const effectiveMuted = project.settings.autoFollow && !onAir ? true : input.muted;
  useEffect(() => {
    const tick = () => {
      const level = audioEngine.getLevel(input.id);
      setLevels(level);
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [input.id]);
  useEffect(() => {
    audioEngine.setInputState(input.id, { volume: input.volume, muted: effectiveMuted, solo: input.solo });
  }, [effectiveMuted, input.id, input.solo, input.volume]);
  return (
    <div className={`audio-strip ${onAir ? 'on-air' : ''}`}>
      <div className="strip-top">
        <span className="strip-name" title={input.name}>{input.name}</span>
        <span className={`strip-tag ${onAir ? 'live' : ''}`}>{onAir ? 'ON AIR' : '—'}</span>
      </div>
      <div className="strip-body">
        <div className="strip-meters">
          <Meter level={effectiveMuted ? 0 : levels.left} peak={levels.peak} />
          <Meter level={effectiveMuted ? 0 : levels.right} peak={levels.peak} />
        </div>
        <input
          className="vertical-fader"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={input.volume}
          aria-label={`${input.name} volume`}
          onChange={(event) => updateInput(input.id, { volume: Number(event.target.value) })}
        />
        <span className="fader-value">{Math.round(input.volume * 100)}</span>
      </div>
      <div className="strip-buttons">
        <button className={input.muted ? 'active mute' : ''} onClick={() => updateInput(input.id, { muted: !input.muted })} aria-pressed={input.muted}>M</button>
        <button className={input.solo ? 'active solo' : ''} onClick={() => updateInput(input.id, { solo: !input.solo })} aria-pressed={input.solo}>S</button>
      </div>
    </div>
  );
}