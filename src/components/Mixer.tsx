import { useStore } from '../state/store';
import { AudioStrip } from './AudioStrip';
import { audioEngine } from '../audio/AudioEngine';
import { useOnAir } from '../engine/StudioEngine';
import { SlidersHorizontal } from 'lucide-react';

export function Mixer() {
  const project = useStore((state) => state.project);
  const setMasterVolume = useStore((state) => state.setMasterVolume);
  const setAutoFollow = useStore((state) => state.setAutoFollow);
  const onAir = useOnAir(true);
  const audioInputs = project.inputs.filter((input) => input.hasAudio);
  return (
    <section className="mixer-panel">
      <div className="section-head compact">
        <div>
          <p className="eyebrow">AUDIO</p>
          <h2>Mixer</h2>
        </div>
        <label className="follow-toggle">
          <input type="checkbox" checked={project.settings.autoFollow} onChange={(event) => setAutoFollow(event.target.checked)} />
          Follow Program
        </label>
      </div>
      <div className="mixer-channels">
        {audioInputs.map((input) => (
          <AudioStrip key={input.id} input={input} onAir={onAir.has(input.id)} />
        ))}
        <div className="master-strip">
          <div className="master-meter">
            <StereoMeter master />
          </div>
          <label>Master</label>
          <input
            className="vertical-fader"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={project.settings.masterVolume}
            aria-label="Master volume"
            onChange={(event) => {
              const value = Number(event.target.value);
              setMasterVolume(value);
              audioEngine.setMaster(value);
            }}
          />
          <span className="fader-value">{Math.round(project.settings.masterVolume * 100)}</span>
        </div>
      </div>
    </section>
  );
}

function StereoMeter({ master = false }: { master?: boolean }) {
  return (
    <div className={`stereo-meter ${master ? 'master' : ''}`} aria-hidden="true">
      <span className="meter-channel"><i style={{ height: '20%' }} /></span>
      <span className="meter-channel"><i style={{ height: '20%' }} /></span>
    </div>
  );
}

export function MixerIcon() { return <SlidersHorizontal size={14} />; }