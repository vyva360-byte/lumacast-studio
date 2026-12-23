import { useMemo, type CSSProperties } from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import { collectOnAirIds } from '../lib/utils';
import { pickFiles, updateInput } from '../state/actions';
import { useStudio } from '../state/store';
import type { InputDef, Project } from '../types';
import { TypeIcon, typeAccent, typeLabel } from './inputMeta';
import { StereoMeter, Toggle } from './ui';

function channelTag(input: InputDef, onAir: boolean, soloActive: boolean): string {
  if (soloActive) return input.solo ? 'SOLO' : 'MUTED · SOLO';
  if (input.muted) return 'MUTED';
  if (onAir) return 'ON AIR';
  return 'IN MIX';
}

function MixerChannel({ input, project }: { input: InputDef; project: Project }) {
  const setSelectedId = useStudio((s) => s.setSelectedId);
  const setRightTab = useStudio((s) => s.setRightTab);
  const onAirIds = useMemo(() => collectOnAirIds(project), [project]);
  const soloActive = project.inputs.some((item) => item.hasAudio && item.solo);
  const onAir = onAirIds.has(input.id);
  const tag = channelTag(input, onAir, soloActive);
  const liveTag = tag === 'ON AIR';
  const mutedTag = tag === 'MUTED' || tag === 'MUTED · SOLO';
  const accent = typeAccent(input.type);

  return (
    <div className={`mix-channel ${onAir ? 'is-onair' : ''} ${input.muted && !input.solo ? 'is-muted' : ''}`}>
      <div className="mix-channel-head">
        <button
          type="button"
          className="mix-channel-name"
          onClick={() => {
            setSelectedId(input.id);
            setRightTab('control');
          }}
          title={`Edit ${input.name}`}
        >
          <span className="mix-channel-icon" style={{ color: accent }}>
            <TypeIcon input={input} size={12} />
          </span>
          <span className="mix-channel-title">{input.name}</span>
          <span className="mix-channel-kind">{typeLabel(input)}</span>
        </button>
        <span className={`mix-state ${liveTag ? 'is-onair' : mutedTag ? 'is-muted' : ''}`}>{tag}</span>
      </div>
      <div className="mix-channel-body">
        <div className="mix-toggles">
          <button
            type="button"
            className={`mix-btn mute-btn ${input.muted ? 'is-off' : 'is-on'}`}
            onClick={() => updateInput(input.id, { muted: !input.muted })}
            title={input.muted ? `Unmute ${input.name}` : `Mute ${input.name}`}
            aria-label={input.muted ? `Unmute ${input.name}` : `Mute ${input.name}`}
            aria-pressed={!input.muted}
          >
            {input.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            className={`mix-btn solo-btn ${input.solo ? 'is-on' : ''}`}
            onClick={() => updateInput(input.id, { solo: !input.solo })}
            title={input.solo ? `Stop soloing ${input.name}` : `Solo ${input.name} (monitor only)`}
            aria-label={`Solo ${input.name}`}
            aria-pressed={Boolean(input.solo)}
          >
            S
          </button>
        </div>
        <input
          type="range"
          className="fader"
          min={0}
          max={1}
          step={0.01}
          value={input.volume}
          onChange={(event) => updateInput(input.id, { volume: Number(event.target.value) })}
          aria-label={`${input.name} volume`}
          style={{ '--val': `${input.volume * 100}%` } as CSSProperties}
        />
        <span className="fader-value mono">{Math.round(input.volume * 100)}%</span>
        <StereoMeter kind="input" inputId={input.id} size="sm" />
      </div>
    </div>
  );
}

export function AudioMixer() {
  const project = useStudio((s) => s.project);
  const settings = project.settings;
  const setSettings = useStudio((s) => s.setSettings);
  const channels = project.inputs.filter((input) => input.hasAudio);

  return (
    <div className="mixer-pane">
      <div className="master-card panel-inset">
        <div className="master-top">
          <div className="master-title">
            <span className="panel-eyebrow">MASTER OUTPUT</span>
            <span className="master-sub">Program · Record · Stream</span>
          </div>
          <StereoMeter kind="master" size="lg" />
        </div>
        <div className="master-fader-row">
          <span className="master-icon">
            <Volume2 size={15} />
          </span>
          <input
            type="range"
            className="fader fader-master"
            min={0}
            max={1}
            step={0.01}
            value={settings.masterVolume}
            onChange={(event) => setSettings({ masterVolume: Number(event.target.value) })}
            aria-label="Master volume"
            style={{ '--val': `${settings.masterVolume * 100}%` } as CSSProperties}
          />
          <span className="fader-value mono">{Math.round(settings.masterVolume * 100)}%</span>
        </div>
      </div>

      <div className="mixer-list-head">
        <span className="panel-eyebrow">CHANNELS</span>
        <span className="mixer-count">{channels.length} {channels.length === 1 ? 'channel' : 'channels'}</span>
      </div>

      {channels.length === 0 ? (
        <div className="mixer-empty">
          <span className="mixer-empty-icon">
            <Music size={19} />
          </span>
          <strong>No audio sources</strong>
          <p>Add a camera with a microphone, a video, an audio file, or a synth pad to see channel strips here.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => pickFiles('audio')}>
            Add audio file
          </button>
        </div>
      ) : (
        <div className="mixer-list">
          {channels.map((input) => (
            <MixerChannel key={input.id} input={input} project={project} />
          ))}
        </div>
      )}

      <div className="mixer-follow panel-inset">
        <div className="mixer-follow-copy">
          <strong>Follow Program</strong>
          <span>Only sources that are on Program, in a Program scene, or on an active overlay reach Master.</span>
        </div>
        <Toggle
          checked={settings.autoFollow}
          onChange={(next) => setSettings({ autoFollow: next })}
          label="Follow Program audio"
        />
      </div>

      <p className="pane-footnote">
        Faders set each source's level at Master. Follow Program also gates non-on-air channels at Master, so it changes what you hear locally as well as what Record and Stream receive. Solo is a monitoring override: while any channel is soloed, other channels are muted at Master.
      </p>
    </div>
  );
}
