import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Headphones, Music, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import {
  defaultMasterLimiter,
  hasChannelProcessing,
  hasEligibleSolo,
  resolveAudioBuses,
  resolveChannelAudio,
  resolveMasterLimiter,
} from '../lib/audio';
import { collectOnAirIds } from '../lib/utils';
import { pickFiles, updateInput } from '../state/actions';
import { useStudio } from '../state/store';
import type { AudioBusSettings, HeadphoneCue, InputDef, MasterLimiterSettings, Project } from '../types';
import { ChannelProcessing } from './ChannelFxPanel';
import { TypeIcon, typeAccent, typeLabel } from './inputMeta';
import { StereoMeter, Toggle } from './ui';

function channelTag(input: InputDef, onAir: boolean, soloActive: boolean): string {
  if (input.muted) return input.solo ? 'MUTED · SOLO' : 'MUTED';
  if (soloActive) return input.solo ? 'SOLO' : 'CLOSED BY SOLO';
  if (onAir) return 'ON AIR';
  return 'IN MIX';
}

function MixerChannel({ input, project }: { input: InputDef; project: Project }) {
  const setSelectedId = useStudio((s) => s.setSelectedId);
  const setRightTab = useStudio((s) => s.setRightTab);
  const onAirIds = useMemo(() => collectOnAirIds(project), [project]);
  const soloActive = hasEligibleSolo(project.inputs, {
    autoFollow: project.settings.autoFollow,
    onAir: onAirIds,
  });
  const onAir = onAirIds.has(input.id);
  const tag = channelTag(input, onAir, soloActive);
  const liveTag = tag === 'ON AIR';
  const mutedTag = tag === 'MUTED' || tag === 'MUTED · SOLO' || tag === 'CLOSED BY SOLO';
  const effectivelyMuted = input.muted || (soloActive && !input.solo);
  const accent = typeAccent(input.type);
  const [open, setOpen] = useState(false);
  const processing = hasChannelProcessing(resolveChannelAudio(input));

  return (
    <div className={`mix-channel ${onAir ? 'is-onair' : ''} ${effectivelyMuted ? 'is-muted' : ''}`}>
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
            title={input.solo ? `Stop soloing ${input.name}` : `Solo ${input.name} (closes every other channel on all buses)`}
            aria-label={`Solo ${input.name}`}
            aria-pressed={Boolean(input.solo)}
          >
            S
          </button>
          <button
            type="button"
            className={`mix-btn fx-btn ${processing ? 'is-on' : ''}`}
            onClick={() => setOpen((value) => !value)}
            title={`${open ? 'Hide' : 'Show'} EQ, compressor, gate, gain and bus sends for ${input.name}`}
            aria-label={`Channel processing for ${input.name}`}
            aria-expanded={open}
          >
            <SlidersHorizontal size={13} />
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
      {open && <ChannelProcessing input={input} />}
    </div>
  );
}

function BusCard({
  bus,
  label,
  volume,
  sources,
  onChange,
}: {
  bus: 'a' | 'b';
  label: string;
  volume: number;
  sources: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="mixer-bus-card panel-inset" data-bus={bus}>
      <div className="mixer-bus-head">
        <span className="panel-eyebrow">{label}</span>
        <span className="mixer-bus-count">{sources} src</span>
        <StereoMeter kind={bus} size="sm" />
      </div>
      <div className="mixer-bus-row">
        <input
          type="range"
          className="fader"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label={`${label} volume`}
          style={{ '--val': `${volume * 100}%` } as CSSProperties}
        />
        <span className="fader-value mono">{Math.round(volume * 100)}%</span>
      </div>
    </div>
  );
}

function MasterLimiterControl() {
  const settings = useStudio((s) => s.project.settings);
  const setSettings = useStudio((s) => s.setSettings);
  const limiter = resolveMasterLimiter(settings);
  const [reduction, setReduction] = useState(0);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (ts - last < 80) return;
      last = ts;
      const next = Math.round(audioEngine.getLimiterReduction() * 10) / 10;
      setReduction((prev) => (prev === next ? prev : next));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const apply = (patch: Partial<MasterLimiterSettings>) => {
    const next = { ...limiter, ...patch };
    const defaults = defaultMasterLimiter();
    const isDefault = !next.enabled && next.threshold === defaults.threshold;
    setSettings({ masterLimiter: isDefault ? undefined : next });
  };

  const reducing = reduction < -0.05;
  const pct = ((limiter.threshold + 36) / 36) * 100;
  return (
    <div className={`master-limiter ${limiter.enabled ? 'is-on' : ''}`}>
      <div className="limiter-head">
        <span className="limiter-title">LIMITER</span>
        <span className={`limiter-gr mono ${reducing ? 'is-active' : ''}`} aria-label="Limiter gain reduction">
          GR {reducing ? `${reduction.toFixed(1)} dB` : '0.0 dB'}
        </span>
        <Toggle checked={limiter.enabled} onChange={(enabled) => apply({ enabled })} label="Master limiter" />
      </div>
      <div className="master-fader-row limiter-row">
        <input
          type="range"
          className="fader"
          min={-36}
          max={0}
          step={1}
          value={limiter.threshold}
          onChange={(event) => apply({ threshold: Number(event.target.value) })}
          aria-label="Limiter threshold"
          style={{ '--val': `${pct}%` } as CSSProperties}
        />
        <span className="fader-value mono">{Math.round(limiter.threshold)} dB</span>
      </div>
    </div>
  );
}

export function AudioMixer() {
  const project = useStudio((s) => s.project);
  const settings = project.settings;
  const setSettings = useStudio((s) => s.setSettings);
  const channels = project.inputs.filter((input) => input.hasAudio);
  const buses = resolveAudioBuses(settings);
  const setBuses = (patch: Partial<AudioBusSettings>) => setSettings({ audioBuses: { ...buses, ...patch } });
  const countSources = (bus: 'a' | 'b') => channels.filter((input) => resolveChannelAudio(input).routing[bus]).length;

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
        <MasterLimiterControl />
      </div>

      <div className="mixer-buses">
        <BusCard bus="a" label="Bus A" volume={buses.aVolume} sources={countSources('a')} onChange={(aVolume) => setBuses({ aVolume })} />
        <BusCard bus="b" label="Bus B" volume={buses.bVolume} sources={countSources('b')} onChange={(bVolume) => setBuses({ bVolume })} />
      </div>

      <div className="mixer-headphone-card panel-inset">
        <div className="master-top">
          <div className="master-title">
            <span className="panel-eyebrow">HEADPHONE CUE</span>
            <span className="master-sub">Local listening · Record and Stream stay on Master</span>
          </div>
          <StereoMeter kind="headphone" size="lg" />
        </div>
        <div className="cue-selector" role="group" aria-label="Headphone cue source">
          {(['master', 'a', 'b'] as HeadphoneCue[]).map((cue) => {
            const label = cue === 'master' ? 'Master' : `Bus ${cue.toUpperCase()}`;
            const active = buses.headphoneCue === cue;
            return (
              <button
                key={cue}
                type="button"
                className={active ? 'is-active' : ''}
                aria-pressed={active}
                onClick={() => setBuses({ headphoneCue: cue })}
                title={`Listen to ${label} in the headphone cue`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="master-fader-row">
          <span className="master-icon is-cue">
            <Headphones size={15} />
          </span>
          <input
            type="range"
            className="fader fader-master"
            min={0}
            max={1}
            step={0.01}
            value={buses.headphoneVolume}
            onChange={(event) => setBuses({ headphoneVolume: Number(event.target.value) })}
            aria-label="Headphone volume"
            style={{ '--val': `${buses.headphoneVolume * 100}%` } as CSSProperties}
          />
          <span className="fader-value mono">{Math.round(buses.headphoneVolume * 100)}%</span>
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
          <span>Only sources that are on Program, in a Program scene, or on an active overlay keep their bus sends open.</span>
        </div>
        <Toggle
          checked={settings.autoFollow}
          onChange={(next) => setSettings({ autoFollow: next })}
          label="Follow Program audio"
        />
      </div>

      <p className="pane-footnote">
        Faders set each source&apos;s level on the buses it sends to. Use the sliders button on a channel strip for gain trim, 3-band EQ,
        compressor, noise gate and Master / Bus A / Bus B sends. The Master limiter protects Record, Stream and the Master cue. The headphone cue
        plays through this computer&apos;s local output and can listen to Master, Bus A or Bus B. Follow Program gates non-on-air channels on every
        bus, and Solo mutes the other channels on every bus.
      </p>
    </div>
  );
}
