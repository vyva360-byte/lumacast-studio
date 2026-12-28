import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  MoveHorizontal,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Trophy,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CHROMA_KEYS,
  COLOR_SWATCHES,
  DEMO_OPTIONS,
  OVERLAY_PRESETS,
  PRESET_LABELS,
  SCENE_PRESETS,
  TITLE_ACCENTS,
  TITLE_KIND_LABELS,
} from '../lib/constants';
import { getClipPlayback, restartClipPlayback, toggleClipPlayback, type ClipPlayback } from '../lib/media';
import { formatMediaTime, presetBox } from '../lib/utils';
import { makeDefaultTitle } from '../state/seed';
import {
  assignInputToOverlay,
  duplicateInput,
  queuePreview,
  removeInput,
  takeInputLive,
  updateInput,
} from '../state/actions';
import { useStudio } from '../state/store';
import type {
  ChromaSettings,
  DemoKind,
  EffectsSettings,
  InputDef,
  LayerPreset,
  Project,
  SceneLayer,
  TitleData,
  TitleKind,
} from '../types';
import { TypeIcon, typeAccent, typeLabel } from './inputMeta';
import { EmptyState, Toggle } from './ui';

function PanelCard({
  title,
  badge,
  children,
  action,
}: {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="insp-card">
      <div className="insp-card-head">
        <span className="panel-eyebrow">{title}</span>
        {action}
        {badge != null && <span className="insp-badge">{badge}</span>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display?: string;
  onChange: (next: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="slider-row">
      <div className="slider-row-head">
        <span>{label}</span>
        <span className="mono">{display ?? value}</span>
      </div>
      <input
        type="range"
        className="fader"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
        style={{ '--val': `${pct}%` } as CSSProperties}
      />
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="toggle-row">
      <div className="toggle-row-copy">
        <strong>{label}</strong>
        {description && <span>{description}</span>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function TitleKindIcon({ kind }: { kind: TitleKind }) {
  switch (kind) {
    case 'score':
      return <Trophy size={14} />;
    case 'ticker':
      return <MoveHorizontal size={14} />;
    case 'ident':
      return <Sparkles size={14} />;
    case 'lower':
    default:
      return <Type size={14} />;
  }
}

function TitleEditor({ input }: { input: InputDef }) {
  const title = input.title ?? makeDefaultTitle('lower');
  const patch = (next: Partial<TitleData>) => {
    updateInput(input.id, (current) => ({
      ...current,
      title: { ...(current.title ?? makeDefaultTitle('lower')), ...next },
    }));
  };
  const chooseKind = (kind: TitleKind) => {
    if (kind === title.kind) return;
    const base = makeDefaultTitle(kind);
    patch({ ...base, accent: title.accent, style: title.style });
  };

  return (
    <PanelCard title="GRAPHIC DESIGNER" badge={TITLE_KIND_LABELS[title.kind]}>
      <div className="kind-grid" role="group" aria-label="Graphic template">
        {(['lower', 'score', 'ticker', 'ident'] as TitleKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            className={`kind-btn ${title.kind === kind ? 'is-active' : ''}`}
            onClick={() => chooseKind(kind)}
            aria-pressed={title.kind === kind}
          >
            <TitleKindIcon kind={kind} />
            <span>{TITLE_KIND_LABELS[kind]}</span>
          </button>
        ))}
      </div>

      <div className="form-block">
        <span className="form-label">Template style</span>
        <div className="seg-control">
          {(['bold', 'minimal', 'glass'] as const).map((style) => (
            <button
              key={style}
              type="button"
              className={title.style === style ? 'is-active' : ''}
              onClick={() => patch({ style })}
              aria-pressed={title.style === style}
            >
              {style === 'bold' ? 'Bold' : style === 'minimal' ? 'Minimal' : 'Glass'}
            </button>
          ))}
        </div>
      </div>

      <div className="form-block">
        <span className="form-label">Accent colour</span>
        <div className="title-swatches">
          {TITLE_ACCENTS.map((color) => (
            <button
              key={color}
              type="button"
              className={`mini-swatch ${title.accent.toLowerCase() === color.toLowerCase() ? 'is-active' : ''}`}
              style={{ background: color }}
              onClick={() => patch({ accent: color })}
              aria-label={`Accent ${color}`}
              title={color}
            />
          ))}
          <label className="mini-swatch custom" title="Custom accent colour">
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(title.accent) ? title.accent : '#c8f560'} onChange={(event) => patch({ accent: event.target.value })} aria-label="Custom accent colour" />
            <Plus size={12} />
          </label>
        </div>
      </div>

      {title.kind === 'lower' && (
        <div className="field-stack">
          <Field label="Kicker">
            <input className="input" value={title.kicker ?? ''} onChange={(event) => patch({ kicker: event.target.value })} placeholder="LIVE FROM STUDIO 4" maxLength={44} />
          </Field>
          <Field label="Headline">
            <input className="input" value={title.heading ?? ''} onChange={(event) => patch({ heading: event.target.value })} placeholder="Maya Chen" maxLength={40} />
          </Field>
          <Field label="Subheading">
            <input className="input" value={title.subheading ?? ''} onChange={(event) => patch({ subheading: event.target.value })} placeholder="Evening Edition · 7 PM" maxLength={52} />
          </Field>
        </div>
      )}

      {title.kind === 'score' && (
        <div className="field-stack">
          <div className="field-pair">
            <Field label="Home team">
              <input className="input" value={title.home ?? ''} onChange={(event) => patch({ home: event.target.value.toUpperCase().slice(0, 12) })} />
            </Field>
            <Field label="Away team">
              <input className="input" value={title.away ?? ''} onChange={(event) => patch({ away: event.target.value.toUpperCase().slice(0, 12) })} />
            </Field>
          </div>
          <div className="field-pair">
            <Field label="Home score">
              <input className="input" type="number" min={0} max={999} value={title.homeScore ?? 0} onChange={(event) => patch({ homeScore: Math.max(0, Math.min(999, Math.round(Number(event.target.value) || 0))) })} />
            </Field>
            <Field label="Away score">
              <input className="input" type="number" min={0} max={999} value={title.awayScore ?? 0} onChange={(event) => patch({ awayScore: Math.max(0, Math.min(999, Math.round(Number(event.target.value) || 0))) })} />
            </Field>
          </div>
          <Field label="Scoreboard label">
            <input className="input" value={title.subheading ?? ''} onChange={(event) => patch({ subheading: event.target.value.slice(0, 80) })} placeholder="MATCH DAY" />
          </Field>
          <div className="field-pair">
            <Field label="Period">
              <input className="input" value={title.period ?? ''} onChange={(event) => patch({ period: event.target.value.toUpperCase().slice(0, 10) })} placeholder="2ND" />
            </Field>
            <Field label="Clock">
              <input className="input" value={title.clock ?? ''} onChange={(event) => patch({ clock: event.target.value.slice(0, 8) })} placeholder="08:42" />
            </Field>
          </div>
        </div>
      )}

      {title.kind === 'ticker' && (
        <div className="field-stack">
          <Field label="Label">
            <input className="input" value={title.kicker ?? ''} onChange={(event) => patch({ kicker: event.target.value.toUpperCase().slice(0, 14) })} placeholder="LIVE" />
          </Field>
          <Field label="Ticker text">
            <textarea className="input textarea" rows={4} value={title.text ?? ''} onChange={(event) => patch({ text: event.target.value.slice(0, 260) })} placeholder="Headlines scroll across the bottom of the frame…" />
          </Field>
        </div>
      )}

      {title.kind === 'ident' && (
        <div className="field-stack">
          <Field label="Kicker">
            <input className="input" value={title.kicker ?? ''} onChange={(event) => patch({ kicker: event.target.value.toUpperCase().slice(0, 28) })} placeholder="ORIGINAL LIVE" />
          </Field>
          <Field label="Brand name">
            <input className="input" value={title.heading ?? ''} onChange={(event) => patch({ heading: event.target.value.toUpperCase().slice(0, 22) })} placeholder="LUMACAST" />
          </Field>
        </div>
      )}

      <p className="hint-text">Edits render live on Preview and Program. Assign this graphic to an overlay channel above to place it over any source.</p>
    </PanelCard>
  );
}

function ColorEditor({ input }: { input: InputDef }) {
  const color = input.color ?? '#14405c';
  return (
    <PanelCard title="SOLID COLOUR" badge={color.toUpperCase()}>
      <div className="color-preview" style={{ background: `linear-gradient(135deg, ${color}, ${color}cc 55%, #05090e)` }}>
        <span className="color-preview-tag">COLOUR SOURCE</span>
        <span className="color-preview-hex mono">{color.toUpperCase()}</span>
      </div>
      <div className="color-picker-row">
        <label className="color-input-wrap">
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#14405c'} onChange={(event) => updateInput(input.id, { color: event.target.value })} aria-label="Pick colour" />
          <span>Pick colour</span>
        </label>
        <input
          className="input mono color-hex-input"
          value={color}
          onChange={(event) => {
            const next = event.target.value.startsWith('#') ? event.target.value : `#${event.target.value}`;
            updateInput(input.id, { color: next.slice(0, 7) });
          }}
          aria-label="Hex colour"
          maxLength={7}
        />
      </div>
      <div className="form-block">
        <span className="form-label">Curated palette</span>
        <div className="color-swatch-grid">
          {COLOR_SWATCHES.map((swatch) => (
            <button
              key={swatch}
              type="button"
              className={`color-swatch ${color.toLowerCase() === swatch.toLowerCase() ? 'is-active' : ''}`}
              style={{ background: swatch }}
              onClick={() => updateInput(input.id, { color: swatch })}
              aria-label={`Colour ${swatch}`}
              title={swatch}
            />
          ))}
        </div>
      </div>
      <p className="hint-text">Use a colour input as a clean backdrop, an end slate, or a base layer behind keyed video in a scene.</p>
    </PanelCard>
  );
}

function DemoEditor({ input }: { input: InputDef }) {
  return (
    <PanelCard title="BUILT-IN FEED" badge="PROCEDURAL">
      <Field label="Feed animation">
        <select
          className="input"
          value={input.demoKind ?? 'wide'}
          onChange={(event) => updateInput(input.id, { demoKind: event.target.value as DemoKind })}
        >
          {DEMO_OPTIONS.map((item) => (
            <option key={item.kind} value={item.kind}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <p className="hint-text">Built-in feeds are generated locally in your browser. Use them to learn the switcher, test transitions, build scenes, or key titles without loading any media.</p>
    </PanelCard>
  );
}

function ClipTransport({ input }: { input: InputDef }) {
  const [playback, setPlayback] = useState<ClipPlayback | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      if (alive) setPlayback(getClipPlayback(input.id));
    };
    refresh();
    const timer = window.setInterval(refresh, 120);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [input.id]);

  const paused = playback ? playback.paused : true;
  const current = playback?.currentTime ?? 0;
  const duration = playback?.duration ?? 0;
  return (
    <div className="clip-transport" role="group" aria-label={`Clip transport for ${input.name}`}>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => toggleClipPlayback(input.id)}
        aria-label={paused ? 'Play clip' : 'Pause clip'}
      >
        {paused ? <Play size={13} /> : <Pause size={13} />}
        {paused ? 'Play' : 'Pause'}
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => restartClipPlayback(input.id)} aria-label="Restart clip">
        <RotateCcw size={13} /> Restart
      </button>
      <span className="clip-time mono" data-current={current.toFixed(2)} data-duration={duration.toFixed(2)}>
        {formatMediaTime(current)} / {formatMediaTime(duration)}
      </span>
    </div>
  );
}

function MediaEditor({ input }: { input: InputDef }) {
  const fx: EffectsSettings = input.effects ?? { brightness: 100, contrast: 100, saturation: 100 };
  const patchFx = (next: Partial<EffectsSettings>) => {
    updateInput(input.id, (current) => ({
      ...current,
      effects: { ...(current.effects ?? { brightness: 100, contrast: 100, saturation: 100 }), ...next },
    }));
  };
  const chroma: ChromaSettings = input.chroma ?? {
    enabled: false,
    color: '#00b140',
    tolerance: 0.34,
    spill: 0.45,
    background: 'transparent',
  };
  const patchChroma = (next: Partial<ChromaSettings>) => {
    updateInput(input.id, (current) => ({
      ...current,
      chroma: { ...(current.chroma ?? chroma), ...next },
    }));
  };
  const canKey = input.type === 'camera' || input.type === 'screen' || input.type === 'video';
  const modified = fx.brightness !== 100 || fx.contrast !== 100 || fx.saturation !== 100;
  const playbackRate = Math.min(2, Math.max(0.25, input.playbackRate ?? 1));

  return (
    <>
      {input.type === 'video' && (
        <PanelCard title="PLAYBACK" badge={`${playbackRate.toFixed(2)}×`}>
          <ToggleRow
            label="Loop video"
            description="Restart from the beginning when the clip ends."
            checked={input.loop !== false}
            onChange={(loop) => updateInput(input.id, { loop })}
          />
          <SliderRow
            label="Playback speed"
            value={playbackRate}
            min={0.25}
            max={2}
            step={0.05}
            display={`${playbackRate.toFixed(2)}×`}
            onChange={(value) => updateInput(input.id, { playbackRate: Math.round(value * 100) / 100 })}
          />
          <div className="seg-control" role="group" aria-label="Playback speed presets">
            {[0.5, 1, 1.5, 2].map((speed) => (
              <button
                key={speed}
                type="button"
                className={Math.abs(playbackRate - speed) < 0.03 ? 'is-active' : ''}
                onClick={() => updateInput(input.id, { playbackRate: speed })}
                aria-pressed={Math.abs(playbackRate - speed) < 0.03}
              >
                {speed}×
              </button>
            ))}
          </div>
          <ClipTransport input={input} />
          <ToggleRow
            label="Restart on take"
            description="Start this clip from the beginning when it goes on Program."
            checked={Boolean(input.restartOnTake)}
            onChange={(restartOnTake) => updateInput(input.id, { restartOnTake })}
          />
        </PanelCard>
      )}
      {input.loading && <div className="callout">Loading media from the local asset store…</div>}
      {input.loadError && !input.loading && (
        <div className="callout is-warn">This media file is not available in this browser. Remove the input and add the file again.</div>
      )}

      <PanelCard
        title="LOOK"
        badge={
          modified ? (
            <button type="button" className="text-btn tiny" onClick={() => patchFx({ brightness: 100, contrast: 100, saturation: 100 })}>
              <RotateCcw size={11} /> Reset
            </button>
          ) : undefined
        }
      >
        <SliderRow label="Brightness" value={fx.brightness} min={50} max={150} step={1} display={`${fx.brightness}%`} onChange={(brightness) => patchFx({ brightness })} />
        <SliderRow label="Contrast" value={fx.contrast} min={50} max={150} step={1} display={`${fx.contrast}%`} onChange={(contrast) => patchFx({ contrast })} />
        <SliderRow label="Saturation" value={fx.saturation} min={0} max={200} step={1} display={`${fx.saturation}%`} onChange={(saturation) => patchFx({ saturation })} />
        {input.type === 'image' && (
          <ToggleRow
            label="Slow push-in"
            description="Adds a gentle Ken Burns movement to still images."
            checked={input.kenBurns !== false}
            onChange={(kenBurns) => updateInput(input.id, { kenBurns })}
          />
        )}
      </PanelCard>

      {canKey && (
        <PanelCard
          title="CHROMA KEY"
          action={<Toggle checked={Boolean(chroma.enabled)} onChange={(enabled) => patchChroma({ enabled })} label="Enable chroma key" />}
          badge={chroma.enabled ? 'ACTIVE' : 'OFF'}
        >
          {chroma.enabled && (
            <>
              <div className="form-block">
                <span className="form-label">Key colour</span>
                <div className="title-swatches">
                  {CHROMA_KEYS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`mini-swatch ${chroma.color.toLowerCase() === color.toLowerCase() ? 'is-active' : ''}`}
                      style={{ background: color }}
                      onClick={() => patchChroma({ color })}
                      aria-label={`Key colour ${color}`}
                      title={color}
                    />
                  ))}
                  <label className="mini-swatch custom" title="Custom key colour">
                    <input type="color" value={/^#[0-9a-f]{6}$/i.test(chroma.color) ? chroma.color : '#00b140'} onChange={(event) => patchChroma({ color: event.target.value })} aria-label="Custom key colour" />
                    <Plus size={12} />
                  </label>
                </div>
              </div>
              <SliderRow label="Tolerance" value={chroma.tolerance} min={0.05} max={0.8} step={0.01} display={`${Math.round(chroma.tolerance * 100)}%`} onChange={(tolerance) => patchChroma({ tolerance })} />
              <SliderRow label="Spill suppression" value={chroma.spill} min={0} max={1} step={0.01} display={`${Math.round(chroma.spill * 100)}%`} onChange={(spill) => patchChroma({ spill })} />
              <Field label="Keyed background">
                <select className="input" value={chroma.background} onChange={(event) => patchChroma({ background: event.target.value as ChromaSettings['background'] })}>
                  <option value="transparent">Transparent · show layers behind</option>
                  <option value="virtual">Virtual studio set</option>
                  <option value="studio">Studio wide</option>
                  <option value="skyline">City skyline</option>
                </select>
              </Field>
            </>
          )}
          <p className="hint-text">
            Keys out a green or blue backdrop at half resolution. For the best composite, use the transparent background and place this source as a layer in a Scene over the virtual set.
          </p>
        </PanelCard>
      )}
    </>
  );
}

function AudioEditor({ input }: { input: InputDef }) {
  const isPad = input.demoKind === 'pad';
  const isMic = input.type === 'mic';
  const setRightTab = useStudio((s) => s.setRightTab);
  return (
    <PanelCard title="AUDIO LEVEL" badge={isPad ? 'SYNTH PAD' : isMic ? 'LIVE MIC' : 'MEDIA AUDIO'}>
      <div className="audio-inline">
        <button
          type="button"
          className={`mix-btn mute-btn ${input.muted ? 'is-off' : 'is-on'}`}
          onClick={() => updateInput(input.id, { muted: !input.muted })}
          title={input.muted ? 'Unmute' : 'Mute'}
          aria-label={input.muted ? 'Unmute' : 'Mute'}
        >
          {input.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <input
          type="range"
          className="fader"
          min={0}
          max={1}
          step={0.01}
          value={input.volume}
          onChange={(event) => updateInput(input.id, { volume: Number(event.target.value) })}
          aria-label="Input volume"
          style={{ '--val': `${input.volume * 100}%` } as CSSProperties}
        />
        <span className="fader-value mono">{Math.round(input.volume * 100)}%</span>
      </div>
      {isMic && input.loadError && !input.loading && (
        <div className="callout is-warn">This microphone needs to connect again. Remove the input and add it again.</div>
      )}
      {!isPad && !isMic && <ClipTransport input={input} />}
      <p className="hint-text">
        {isPad
          ? 'A warm Web Audio synth pad with slow filter movement. It starts muted — unmute it in the Mixer or here to hear it. Gain trim, EQ, compressor, gate and bus sends are in the Mixer channel strip.'
          : isMic
            ? 'Live microphone capture on this device. Mute or set the level here. Gain trim, 3-band EQ, compressor, gate and Master / Bus A / Bus B sends are in the Mixer channel strip.'
            : 'Audio files loop continuously. Use Play, Pause and Restart to control the clip. Gain trim, 3-band EQ, compressor, gate and Master / Bus A / Bus B sends are in the Mixer channel strip.'}
      </p>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRightTab('audio')}>
        <SlidersHorizontal size={13} /> Open Mixer
      </button>
    </PanelCard>
  );
}

function ReplayEditor({ input }: { input: InputDef }) {
  const meta = useStudio((s) => s.replay.clips.find((clip) => clip.id === input.replayClipId));
  const restart = () => updateInput(input.id, (current) => ({ ...current, replayNonce: (current.replayNonce ?? 0) + 1 }));
  const setSpeed = (speed: number) =>
    updateInput(input.id, (current) => ({ ...current, replaySpeed: speed, replayNonce: (current.replayNonce ?? 0) + 1 }));

  return (
    <PanelCard title="REPLAY PLAYBACK" badge={meta ? `${meta.duration.toFixed(1)}s` : 'VIDEO ONLY'}>
      <div className="form-block">
        <span className="form-label">Playback speed</span>
        <div className="seg-control">
          {[0.25, 0.5, 1].map((speed) => (
            <button
              key={speed}
              type="button"
              className={(input.replaySpeed ?? 0.5) === speed ? 'is-active' : ''}
              onClick={() => setSpeed(speed)}
              aria-pressed={(input.replaySpeed ?? 0.5) === speed}
            >
              {speed}×
            </button>
          ))}
        </div>
      </div>
      <div className="insp-quick">
        <button type="button" className="btn btn-ghost btn-sm" onClick={restart}>
          <RotateCcw size={14} /> Restart clip
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => queuePreview(input.id)}>
          <Eye size={14} /> Queue
        </button>
        <button type="button" className="btn btn-accent btn-sm" onClick={() => takeInputLive(input.id)}>
          <Play size={14} /> Take live
        </button>
      </div>
      <p className="hint-text">Replay clips loop continuously at the selected speed. They contain video only and stay available for this browser session.</p>
    </PanelCard>
  );
}

function SceneEditor({ input, project }: { input: InputDef; project: Project }) {
  const layers = input.sceneLayers ?? [];
  const candidates = project.inputs.filter((item) => item.type !== 'scene');
  const firstUnused = () => candidates.find((candidate) => !layers.some((layer) => layer.inputId === candidate.id))?.id ?? candidates[0]?.id ?? '';
  const [addId, setAddId] = useState(firstUnused);

  const setLayers = (next: SceneLayer[]) => updateInput(input.id, { sceneLayers: next });
  const updateLayer = (index: number, patch: Partial<SceneLayer>) => {
    setLayers(
      layers.map((layer, i) => {
        if (i !== index) return layer;
        const next: SceneLayer = { ...layer, ...patch };
        if (patch.preset && patch.preset !== 'custom') delete next.box;
        if (patch.preset === 'custom' && !next.box) next.box = { ...layer.box ?? presetBox(layer.preset) };
        return next;
      }),
    );
  };
  const moveLayer = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= layers.length) return;
    const next = [...layers];
    [next[index], next[target]] = [next[target], next[index]];
    setLayers(next);
  };
  const addLayer = () => {
    if (!addId) return;
    const next: SceneLayer[] = [...layers, { inputId: addId, preset: layers.length === 0 ? 'full' : 'pip', opacity: 1 }];
    setLayers(next);
    const nextUnused = candidates.find((candidate) => !next.some((layer) => layer.inputId === candidate.id))?.id ?? addId;
    setAddId(nextUnused);
  };

  return (
    <PanelCard title="SCENE LAYERS" badge={`${layers.length} ${layers.length === 1 ? 'layer' : 'layers'}`}>
      {layers.length === 0 && <div className="callout">This scene is empty. Add layers below. Layer 1 renders at the bottom.</div>}

      <div className="layer-list">
        {layers.map((layer, index) => {
          const source = project.inputs.find((item) => item.id === layer.inputId);
          return (
            <div className="layer-row" key={`${layer.inputId}-${index}`}>
              <div className="layer-row-top">
                <span className="layer-index">{index + 1}</span>
                <select
                  className="input layer-source"
                  value={layer.inputId}
                  onChange={(event) => updateLayer(index, { inputId: event.target.value })}
                  aria-label={`Layer ${index + 1} source`}
                >
                  {!candidates.some((candidate) => candidate.id === layer.inputId) && <option value={layer.inputId}>{source?.name ?? 'Missing source'}</option>}
                  {candidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
                <div className="layer-tools">
                  <button type="button" onClick={() => moveLayer(index, -1)} disabled={index === 0} title="Move layer down" aria-label="Move layer down">
                    <ChevronUp size={13} />
                  </button>
                  <button type="button" onClick={() => moveLayer(index, 1)} disabled={index === layers.length - 1} title="Move layer up" aria-label="Move layer up">
                    <ChevronDown size={13} />
                  </button>
                  <button type="button" onClick={() => setLayers(layers.filter((_, i) => i !== index))} title="Remove layer" aria-label="Remove layer" className="is-danger">
                    <X size={13} />
                  </button>
                </div>
              </div>
              <div className="layer-row-bottom">
                <select
                  className="input layer-preset"
                  value={layer.preset}
                  onChange={(event) => updateLayer(index, { preset: event.target.value as LayerPreset })}
                  aria-label={`Layer ${index + 1} layout`}
                >
                  {layer.preset === 'custom' && <option value="custom">{PRESET_LABELS.custom}</option>}
                  {SCENE_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {PRESET_LABELS[preset]}
                    </option>
                  ))}
                </select>
                <label className="layer-opacity" title="Layer opacity">
                  <input
                    type="range"
                    className="fader"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={layer.opacity}
                    onChange={(event) => updateLayer(index, { opacity: Number(event.target.value) })}
                    aria-label={`Layer ${index + 1} opacity`}
                    style={{ '--val': `${layer.opacity * 100}%` } as CSSProperties}
                  />
                  <span className="mono">{Math.round(layer.opacity * 100)}%</span>
                </label>
              </div>
            </div>
          );
        })}
      </div>

      {candidates.length > 0 && (
        <div className="layer-add">
          <select className="input" value={addId} onChange={(event) => setAddId(event.target.value)} aria-label="Source for new layer">
            {candidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-ghost btn-sm" onClick={addLayer} disabled={!addId}>
            <Plus size={13} /> Add layer
          </button>
        </div>
      )}

      <p className="hint-text">Layers stack from bottom to top. Picture-in-picture and split layouts cover-crop their source to fill the frame. Changes appear immediately on Preview and Program.</p>
    </PanelCard>
  );
}

function Inspector({ input, project }: { input: InputDef; project: Project }) {
  const isPreview = project.previewId === input.id;
  const isProgram = project.programId === input.id;
  const accent = typeAccent(input.type);
  const assignedChannel = project.overlays.indexOf(input.id);
  const assignedActive = assignedChannel >= 0 && project.overlayActive[assignedChannel];
  const layoutEligible = input.type !== 'title' && input.type !== 'scene';

  return (
    <>
      <div className="insp-hero" style={{ '--type-accent': accent } as CSSProperties}>
        <div className="insp-hero-top">
          <span className="insp-type">
            <TypeIcon input={input} size={13} />
            {typeLabel(input)}
          </span>
          <div className="insp-actions">
            <button type="button" className="icon-btn" onClick={() => duplicateInput(input.id)} title="Duplicate input" aria-label="Duplicate input">
              <Copy size={15} />
            </button>
            <button type="button" className="icon-btn danger" onClick={() => removeInput(input.id)} title="Remove input" aria-label="Remove input">
              <Trash2 size={15} />
            </button>
          </div>
        </div>
        <input
          className="insp-name"
          value={input.name}
          onChange={(event) => updateInput(input.id, { name: event.target.value.slice(0, 60) })}
          aria-label="Input name"
          maxLength={60}
          spellCheck={false}
        />
        <div className="insp-quick">
          <button type="button" className={`btn btn-ghost btn-sm ${isPreview ? 'is-current' : ''}`} onClick={() => queuePreview(input.id)}>
            <Eye size={14} /> {isPreview ? 'In Preview' : 'Queue preview'}
          </button>
          <button type="button" className="btn btn-accent btn-sm" onClick={() => takeInputLive(input.id)} disabled={isProgram}>
            <Play size={14} /> {isProgram ? 'On Program' : 'Take live'}
          </button>
        </div>
      </div>

      <PanelCard
        title="OVERLAY CHANNELS"
        badge={assignedChannel >= 0 ? `OV${assignedChannel + 1} · ${assignedActive ? 'LIVE' : 'HIDDEN'}` : 'NOT ASSIGNED'}
      >
        <div className="ovr-assign-row" role="group" aria-label="Assign overlay channel">
          {[0, 1, 2, 3].map((channel) => {
            const assigned = project.overlays[channel] === input.id;
            const active = assigned && project.overlayActive[channel];
            return (
              <button
                key={channel}
                type="button"
                className={`ovr-assign-btn ${assigned ? 'is-assigned' : ''} ${active ? 'is-active' : ''}`}
                onClick={() => {
                  if (assigned) useStudio.getState().toggleOverlay(channel);
                  else assignInputToOverlay(input.id, channel);
                }}
                title={assigned ? `Toggle Overlay ${channel + 1}` : `Assign to Overlay ${channel + 1}`}
                aria-pressed={active}
              >
                <span className="ovr-assign-num">{channel + 1}</span>
                <span>{assigned ? (active ? 'Live' : 'Hidden') : 'Assign'}</span>
              </button>
            );
          })}
        </div>
        {layoutEligible && (
          <div className="insp-inline-field">
            <label htmlFor="overlay-layout">Overlay layout</label>
            <select
              id="overlay-layout"
              className="input"
              value={input.overlayPreset ?? 'pip'}
              onChange={(event) => updateInput(input.id, { overlayPreset: event.target.value as LayerPreset })}
            >
              {OVERLAY_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {PRESET_LABELS[preset]}
                </option>
              ))}
            </select>
          </div>
        )}
        <p className="hint-text">
          {assignedChannel >= 0
            ? 'This source is pinned to an overlay. Use the overlay buttons on Program, or the buttons above, to show and hide it without changing the base source.'
            : 'Pin this source to an overlay to show it on top of Program at any time. Empty overlay slots on Program pick up the Preview source.'}
        </p>
      </PanelCard>

      {input.type === 'title' && <TitleEditor input={input} />}
      {input.type === 'color' && <ColorEditor input={input} />}
      {input.type === 'demo' && <DemoEditor input={input} />}
      {(input.type === 'camera' || input.type === 'screen' || input.type === 'video' || input.type === 'image') && <MediaEditor input={input} />}
      {(input.type === 'audio' || input.type === 'mic') && <AudioEditor input={input} />}
      {input.type === 'replay' && <ReplayEditor input={input} />}
      {input.type === 'scene' && <SceneEditor key={input.id} input={input} project={project} />}
    </>
  );
}

export function ControlPanel() {
  const project = useStudio((s) => s.project);
  const selectedId = useStudio((s) => s.selectedId);
  const openModal = useStudio((s) => s.openModal);
  const input = project.inputs.find((i) => i.id === selectedId) ?? project.inputs.find((i) => i.id === project.previewId) ?? null;

  if (!input) {
    return (
      <div className="control-pane">
        <EmptyState
          icon={<SlidersHorizontal size={20} />}
          title="No input selected"
          text="Choose a source in the deck, or add something new to edit its graphic, colour, keying, layout and overlay settings."
          action={
            <button type="button" className="btn btn-accent btn-sm" onClick={() => openModal('add-input')}>
              <Plus size={14} /> Add input
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="control-pane">
      <Inspector key={input.id} input={input} project={project} />
    </div>
  );
}

