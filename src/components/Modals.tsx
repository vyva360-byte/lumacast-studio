import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Download,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Info,
  Keyboard,
  Layers,
  ListVideo,
  LoaderCircle,
  Mic,
  Monitor,
  MoveHorizontal,
  Music,
  Palette,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
  Trophy,
  Type,
  Wifi,
  X,
} from 'lucide-react';
import { PRESET_LABELS, SCENE_PRESETS } from '../lib/constants';
import {
  RECORD_BITRATE_MAX,
  RECORD_BITRATE_MIN,
  RECORD_BITRATE_STEP,
  STREAM_BITRATE_CHOICES,
  encodingForFormat,
  patchEncoding,
  recordBitrateMbps,
  resolveEncoding,
  streamBitrateLabel,
} from '../lib/encoding';
import { formatBytes, formatClock, presetBox, uid } from '../lib/utils';
import {
  addCameraInput,
  addColorInput,
  addDemoInput,
  addMicrophoneInput,
  addRecordingAsInput,
  addScreenInput,
  addTitleInput,
  downloadRecording,
  pickFiles,
  resetToDemoProject,
  startRecording,
  startStream,
  stopStream,
  toggleRecordingPause,
} from '../state/actions';
import { useStudio } from '../state/store';
import type { EncodingSettings, InputDef, LayerPreset, SceneLayer, TitleKind } from '../types';
import { EmptyState, Kbd, LiveTimer, ModalShell } from './ui';

const closeModal = () => useStudio.getState().closeModal();

// ------------------------------------------------------------------ Add input

const ADD_LIVE_CARDS: {
  title: string;
  description: string;
  icon: ReactNode;
  tone: string;
  onClick: () => void;
}[] = [
  { title: 'Camera', description: 'Webcam or capture device with mic', icon: <Camera size={18} />, tone: 'coral', onClick: () => void addCameraInput() },
  { title: 'Microphone', description: 'Voice-over or room mic, audio only', icon: <Mic size={18} />, tone: 'lime', onClick: () => void addMicrophoneInput() },
  { title: 'Screen capture', description: 'Share a tab, window or display', icon: <Monitor size={18} />, tone: 'blue', onClick: () => void addScreenInput() },
  { title: 'Video file', description: 'MP4, WebM, MOV and more', icon: <Film size={18} />, tone: 'violet', onClick: () => pickFiles('video') },
  { title: 'Image', description: 'PNG, JPG, GIF or WebP', icon: <ImageIcon size={18} />, tone: 'mint', onClick: () => pickFiles('image') },
  { title: 'Audio file', description: 'MP3, WAV, M4A or OGG', icon: <Music size={18} />, tone: 'amber', onClick: () => pickFiles('audio') },
];

const ADD_BUILTIN_CARDS: {
  title: string;
  description: string;
  icon: ReactNode;
  tone: string;
  onClick: () => void;
}[] = [
  { title: 'Colour', description: 'Solid broadcast backdrop', icon: <Palette size={18} />, tone: 'violet', onClick: () => addColorInput() },
  { title: 'Lower third', description: 'Name, kicker and subheading', icon: <Type size={18} />, tone: 'lime', onClick: () => addTitleInput('lower' as TitleKind) },
  { title: 'Scoreboard', description: 'Teams, score, period and clock', icon: <Trophy size={18} />, tone: 'amber', onClick: () => addTitleInput('score' as TitleKind) },
  { title: 'News ticker', description: 'Scrolling headline strip', icon: <MoveHorizontal size={18} />, tone: 'coral', onClick: () => addTitleInput('ticker' as TitleKind) },
  { title: 'Station ident', description: 'Brand logo card', icon: <Sparkles size={18} />, tone: 'mint', onClick: () => addTitleInput('ident' as TitleKind) },
  { title: 'Demo feed', description: 'Studio, skyline, bars, countdown', icon: <Radio size={18} />, tone: 'blue', onClick: () => addDemoInput() },
  { title: 'Scene builder', description: 'Layer several sources together', icon: <Layers size={18} />, tone: 'lime', onClick: () => useStudio.getState().openModal('scene-builder') },
];

function AddCard({
  title,
  description,
  icon,
  tone,
  onClick,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  tone: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="add-card" onClick={onClick}>
      <span className={`add-card-icon tone-${tone}`}>{icon}</span>
      <span className="add-card-copy">
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      <span className="add-card-plus" aria-hidden="true">
        <Plus size={14} />
      </span>
    </button>
  );
}

function AddInputModal() {
  return (
    <ModalShell
      title="Add an input"
      subtitle="Bring in a live source, a media file, or a built-in graphic."
      icon={<Plus size={19} />}
      onClose={closeModal}
      size="lg"
    >
      <div className="add-section">
        <div className="add-section-head">
          <span className="panel-eyebrow">LIVE &amp; MEDIA</span>
          <span>Devices and local files</span>
        </div>
        <div className="add-grid">
          {ADD_LIVE_CARDS.map((card) => (
            <AddCard key={card.title} {...card} />
          ))}
        </div>
      </div>

      <div className="add-section">
        <div className="add-section-head">
          <span className="panel-eyebrow">BUILT-IN SOURCES</span>
          <span>No files needed</span>
        </div>
        <div className="add-grid">
          {ADD_BUILTIN_CARDS.map((card) => (
            <AddCard key={card.title} {...card} />
          ))}
        </div>
      </div>

      <div className="add-note">
        <Info size={14} />
        <span>
          Camera, screen and microphone captures stay on this device. Imported files are kept in this browser’s local asset store so
          they reopen with your project. You can also drag video, image, and audio files straight onto the window.
        </span>
      </div>
    </ModalShell>
  );
}

// -------------------------------------------------------------- Scene builder

function SceneLayoutPreview({ layers, inputs }: { layers: SceneLayer[]; inputs: InputDef[] }) {
  return (
    <div className="layout-preview-wrap">
      <div className="layout-preview">
        {layers.length === 0 ? (
          <span className="layout-empty">Add a layer to preview the layout</span>
        ) : (
          layers.map((layer, index) => {
            const box = layer.box ?? presetBox(layer.preset);
            const source = inputs.find((item) => item.id === layer.inputId);
            return (
              <div
                key={`${layer.inputId}-${index}`}
                className={`layout-layer layout-layer-${index % 5}`}
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                  opacity: Math.max(0.35, layer.opacity),
                }}
              >
                <span className="layout-layer-index">{index + 1}</span>
                <span className="layout-layer-name">{source?.name ?? 'Source'}</span>
              </div>
            );
          })
        )}
      </div>
      <span className="layout-caption">16:9 layout preview · layer 1 sits at the bottom</span>
    </div>
  );
}

function SceneBuilderModal() {
  const project = useStudio((s) => s.project);
  const inputs = project.inputs;
  const candidates = inputs.filter((item) => item.type !== 'scene');
  const defaultBase =
    candidates.find(
      (item) => (item.type === 'demo' || item.type === 'video' || item.type === 'image' || item.type === 'camera') && item.id === project.previewId,
    )?.id ??
    candidates.find((item) => item.type === 'demo' || item.type === 'video' || item.type === 'camera' || item.type === 'image')?.id ??
    candidates[0]?.id ??
    '';
  const [name, setName] = useState(`Scene ${inputs.filter((item) => item.type === 'scene').length + 1}`);
  const [layers, setLayers] = useState<SceneLayer[]>(defaultBase ? [{ inputId: defaultBase, preset: 'full', opacity: 1 }] : []);
  const [addSource, setAddSource] = useState(
    candidates.find((item) => item.id !== defaultBase)?.id ?? defaultBase,
  );

  const updateLayer = (index: number, patch: Partial<SceneLayer>) => {
    setLayers((current) => current.map((layer, i) => (i === index ? { ...layer, ...patch } : layer)));
  };
  const addLayer = () => {
    if (!addSource) return;
    setLayers((current) => {
      const next: SceneLayer[] = [
        ...current,
        { inputId: addSource, preset: current.length === 0 ? 'full' : 'pip', opacity: 1 },
      ];
      const unused = candidates.find((item) => !next.some((layer) => layer.inputId === item.id));
      setAddSource(unused?.id ?? addSource);
      return next;
    });
  };
  const createScene = () => {
    if (layers.length === 0) return;
    const scene: InputDef = {
      id: uid('scene'),
      type: 'scene',
      name: name.trim() || 'New scene',
      hasAudio: false,
      volume: 1,
      muted: false,
      sceneLayers: layers,
    };
    const store = useStudio.getState();
    store.addInput(scene, true);
    store.setPreview(scene.id);
    store.setSelectedId(scene.id);
    store.setRightTab('control');
    store.closeModal();
    store.pushToast(`Scene “${scene.name}” created. Edit layers any time in Control.`, 'success');
  };

  return (
    <ModalShell
      title="Scene builder"
      subtitle="Stack sources into a reusable multi-layer composition."
      icon={<Layers size={19} />}
      onClose={closeModal}
      size="xl"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={closeModal}>
            Cancel
          </button>
          <button type="button" className="btn btn-accent" onClick={createScene} disabled={layers.length === 0 || !name.trim()}>
            <Plus size={15} /> Create scene
          </button>
        </>
      }
    >
      <div className="scene-builder-grid">
        <div className="scene-builder-form">
          <label className="field">
            <span>Scene name</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value.slice(0, 60))} maxLength={60} autoFocus />
          </label>

          <div className="builder-list">
            {layers.map((layer, index) => (
              <div className="builder-row" key={`${layer.inputId}-${index}`}>
                <span className="layer-index">{index + 1}</span>
                <select
                  className="input"
                  value={layer.inputId}
                  onChange={(event) => updateLayer(index, { inputId: event.target.value })}
                  aria-label={`Layer ${index + 1} source`}
                >
                  {candidates.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <select
                  className="input"
                  value={layer.preset}
                  onChange={(event) => updateLayer(index, { preset: event.target.value as LayerPreset })}
                  aria-label={`Layer ${index + 1} layout`}
                >
                  {SCENE_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {PRESET_LABELS[preset]}
                    </option>
                  ))}
                </select>
                <label className="builder-opacity" title="Layer opacity">
                  <input
                    type="range"
                    className="fader"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={layer.opacity}
                    onChange={(event) => updateLayer(index, { opacity: Number(event.target.value) })}
                    aria-label={`Layer ${index + 1} opacity`}
                  />
                  <span className="mono">{Math.round(layer.opacity * 100)}%</span>
                </label>
                <button
                  type="button"
                  className="icon-btn danger"
                  onClick={() => setLayers((current) => current.filter((_, i) => i !== index))}
                  aria-label={`Remove layer ${index + 1}`}
                  title="Remove layer"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {layers.length === 0 && <div className="callout">This scene is empty. Add at least one layer from the controls below.</div>}
          </div>

          <div className="layer-add">
            <select className="input" value={addSource} onChange={(event) => setAddSource(event.target.value)} aria-label="Source for new layer">
              {candidates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost btn-sm" onClick={addLayer} disabled={!addSource}>
              <Plus size={13} /> Add layer
            </button>
          </div>

          <p className="hint-text">
            Layer 1 is the base. Later layers render above it using picture-in-picture, split-screen, sidebar or full-frame
            layouts. You can edit, reorder and fine-tune layers later in Control.
          </p>
        </div>

        <SceneLayoutPreview layers={layers} inputs={inputs} />
      </div>
    </ModalShell>
  );
}

// ------------------------------------------------------------------- Settings

function SettingsModal() {
  const settings = useStudio((s) => s.project.settings);
  const setSettings = useStudio((s) => s.setSettings);
  const setTransitionDuration = useStudio((s) => s.setTransitionDuration);
  const record = useStudio((s) => s.record);
  const stream = useStudio((s) => s.stream);
  const busy = record.status === 'recording' || stream.status === 'live' || stream.status === 'connecting';

  const resolutions = [
    { width: 1280, height: 720, title: '1280 × 720', sub: 'HD 720p · 16:9' },
    { width: 1920, height: 1080, title: '1920 × 1080', sub: 'Full HD 1080p · 16:9' },
  ];
  const frameRates = [
    { fps: 24, title: '24 fps', sub: 'Cinema' },
    { fps: 30, title: '30 fps', sub: 'Broadcast' },
    { fps: 60, title: '60 fps', sub: 'Smooth motion' },
  ];
  const duration = settings.transitionDurationMs / 1000;
  const pct = ((duration - 0.2) / (2 - 0.2)) * 100;
  const encoding = resolveEncoding(settings);
  const minMbps = RECORD_BITRATE_MIN / 1000;
  const maxMbps = RECORD_BITRATE_MAX / 1000;
  const recordMbps = encoding.recordBitrateKbps / 1000;
  const recordPct = ((recordMbps - minMbps) / (maxMbps - minMbps)) * 100;
  const applyEncoding = (patch: Partial<EncodingSettings>) => {
    setSettings({ encoding: patchEncoding(settings, patch) });
  };

  return (
    <ModalShell
      title="Production settings"
      subtitle="Output format, frame rate and transition defaults."
      icon={<Settings2 size={19} />}
      onClose={closeModal}
      size="md"
      footer={
        <button type="button" className="btn btn-accent" onClick={closeModal}>
          Done
        </button>
      }
    >
      {busy && (
        <div className="callout is-warn">
          <AlertTriangle size={14} /> Stop recording and streaming before changing the output format or frame rate.
        </div>
      )}

      <section className="settings-section">
        <div className="settings-head">
          <strong>Output resolution</strong>
          <span>Sets the compositor canvas, clean output, recordings and stream.</span>
        </div>
        <div className="choice-grid two">
          {resolutions.map((item) => {
            const active = settings.width === item.width && settings.height === item.height;
            return (
              <button
                key={item.width}
                type="button"
                className={`choice-card ${active ? 'is-active' : ''}`}
                disabled={busy}
                onClick={() =>
                  setSettings({
                    width: item.width,
                    height: item.height,
                    encoding: encodingForFormat(settings, item.width, item.height),
                  })
                }
                aria-pressed={active}
              >
                <strong>{item.title}</strong>
                <span>{item.sub}</span>
                {active && (
                  <span className="choice-check">
                    <Check size={13} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-head">
          <strong>Frame rate</strong>
          <span>Render and capture rate for Program.</span>
        </div>
        <div className="choice-grid three">
          {frameRates.map((item) => {
            const active = settings.fps === item.fps;
            return (
              <button
                key={item.fps}
                type="button"
                className={`choice-card ${active ? 'is-active' : ''}`}
                disabled={busy}
                onClick={() => setSettings({ fps: item.fps })}
                aria-pressed={active}
              >
                <strong>{item.title}</strong>
                <span>{item.sub}</span>
                {active && (
                  <span className="choice-check">
                    <Check size={13} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-head">
          <strong>Default transition duration</strong>
          <span>Used by Take and the T-bar settle animation.</span>
        </div>
        <div className="settings-slider">
          <input
            type="range"
            className="fader"
            min={0.2}
            max={2}
            step={0.1}
            value={duration}
            onChange={(event) => setTransitionDuration(Number(event.target.value) * 1000)}
            aria-label="Default transition duration"
            style={{ '--val': `${pct}%` } as React.CSSProperties}
          />
          <span className="fader-value mono">{duration.toFixed(1)}s</span>
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-head">
          <strong>Recording bitrate</strong>
          <span>Video bitrate for Program recordings. Higher values make larger files.</span>
        </div>
        <div className="settings-slider">
          <input
            type="range"
            className="fader"
            min={minMbps}
            max={maxMbps}
            step={RECORD_BITRATE_STEP / 1000}
            value={recordMbps}
            onChange={(event) => applyEncoding({ recordBitrateKbps: Math.round(Number(event.target.value) * 1000) })}
            aria-label="Recording bitrate"
            style={{ '--val': `${recordPct}%` } as React.CSSProperties}
          />
          <span className="fader-value mono">{recordBitrateMbps(encoding.recordBitrateKbps)}</span>
        </div>
      </section>

      <section className="settings-section danger-section">
        <div className="settings-head">
          <strong>Demo production</strong>
          <span>Replace the current inputs with the built-in studio, feeds, scenes and graphics.</span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={resetToDemoProject} disabled={busy}>
          <RotateCcw size={13} /> Load demo production
        </button>
      </section>
    </ModalShell>
  );
}

// --------------------------------------------------------------------- Stream

let lastWhipHost = '';

function StreamModal() {
  const stream = useStudio((s) => s.stream);
  const settings = useStudio((s) => s.project.settings);
  const setSettings = useStudio((s) => s.setSettings);
  const [endpoint, setEndpoint] = useState('');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);

  const connecting = stream.status === 'connecting';
  const live = stream.status === 'live';
  const encoding = resolveEncoding(settings);
  const setStreamCap = (streamMaxBitrateKbps: number) => {
    setSettings({ encoding: patchEncoding(settings, { streamMaxBitrateKbps }) });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!endpoint.trim()) {
      useStudio.getState().pushToast('Enter a WHIP endpoint URL first.', 'warn');
      return;
    }
    try {
      const parsed = new URL(endpoint.trim());
      lastWhipHost = parsed.host;
    } catch {
      lastWhipHost = '';
    }
    await startStream(endpoint, token);
  };

  const footer = live ? (
    <>
      <button type="button" className="btn btn-ghost" onClick={closeModal}>
        Close
      </button>
      <button type="button" className="btn btn-rec" onClick={() => void stopStream()}>
        <span className="rec-dot" /> Stop stream
      </button>
    </>
  ) : connecting ? (
    <button type="button" className="btn btn-ghost" onClick={() => void stopStream(true)}>
      Cancel connection
    </button>
  ) : (
    <>
      <button type="button" className="btn btn-ghost" onClick={closeModal}>
        Cancel
      </button>
      <button type="submit" form="stream-form" className="btn btn-accent">
        <Wifi size={15} /> Go live
      </button>
    </>
  );

  return (
    <ModalShell
      title={live ? 'You are live' : connecting ? 'Connecting to ingest…' : 'Go live'}
      subtitle={live ? 'Program video and Master audio are streaming now.' : 'Send Program video and Master audio to a WHIP ingest endpoint.'}
      icon={<Wifi size={19} />}
      onClose={closeModal}
      size="md"
      footer={footer}
    >
      {live && (
        <div className="stream-live-card">
          <div className="stream-live-orb">
            <span className="live-dot" />
          </div>
          <span className="panel-eyebrow">ON AIR</span>
          <strong className="stream-live-host">{lastWhipHost || 'WHIP ingest endpoint'}</strong>
          <div className="stream-live-stats">
            <div>
              <span>Elapsed</span>
              <strong className="mono">
                <LiveTimer startedAt={stream.startedAt} />
              </strong>
            </div>
            <div>
              <span>Video bitrate</span>
              <strong className="mono">{stream.bitrateKbps != null ? `${stream.bitrateKbps} kbps` : 'Measuring…'}</strong>
            </div>
            <div>
              <span>Output</span>
              <strong className="mono">
                {settings.width}×{settings.height} · {settings.fps} fps
              </strong>
            </div>
          </div>
          <p className="stream-live-note">Closing this dialog does not stop the stream. Use the red Stream button in the footer to reopen this panel.</p>
        </div>
      )}

      {connecting && (
        <div className="stream-connecting">
          <LoaderCircle size={30} className="spin" />
          <strong>Negotiating WebRTC with the ingest server…</strong>
          <span>{lastWhipHost || 'Waiting for the SDP answer'}</span>
          <p>This can take a few seconds while ICE candidates are gathered.</p>
        </div>
      )}

      {!live && !connecting && (
        <form id="stream-form" className="stream-form" onSubmit={(event) => void submit(event)}>
          {stream.status === 'error' && stream.error && (
            <div className="callout is-error">
              <AlertTriangle size={15} />
              <span>{stream.error}</span>
            </div>
          )}
          <label className="field">
            <span>WHIP endpoint URL</span>
            <input
              className="input mono"
              type="url"
              placeholder="https://ingest.provider.com/whip/…"
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
              required
              autoFocus
              spellCheck={false}
            />
          </label>
          <label className="field">
            <span>
              Bearer token or stream key <em>optional</em>
            </span>
            <div className="input-with-action">
              <input
                className="input mono"
                type={showToken ? 'text' : 'password'}
                placeholder="Paste token or stream key"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="input-action"
                onClick={() => setShowToken((value) => !value)}
                aria-label={showToken ? 'Hide token' : 'Show token'}
                title={showToken ? 'Hide token' : 'Show token'}
              >
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>

          <label className="field">
            <span>Video bitrate cap</span>
            <select
              className="input"
              aria-label="Stream video bitrate"
              value={String(encoding.streamMaxBitrateKbps)}
              onChange={(event) => setStreamCap(Number(event.target.value))}
            >
              {STREAM_BITRATE_CHOICES.map((kbps) => (
                <option key={kbps} value={String(kbps)}>
                  {streamBitrateLabel(kbps)}
                </option>
              ))}
            </select>
            <span className="hint-text">Auto lets WebRTC adapt the video bitrate to the network.</span>
          </label>

          <div className="stream-summary">
            <div>
              <span>Video</span>
              <strong>Program output</strong>
              <em>
                {settings.width}×{settings.height} · {settings.fps} fps
              </em>
            </div>
            <div>
              <span>Audio</span>
              <strong>Master mix</strong>
              <em>Opus · stereo</em>
            </div>
            <div>
              <span>Transport</span>
              <strong>WHIP</strong>
              <em>WebRTC · browser-native</em>
            </div>
          </div>

          <div className="callout">
            <Info size={15} />
            <span>
              This browser build streams with <strong>WHIP</strong> (WebRTC-HTTP Ingestion Protocol). Use a provider or relay
              that accepts WHIP. RTMP, SRT and NDI need a native relay outside the browser.
            </span>
          </div>
          <p className="hint-text">The token is kept in memory only and never written to your project. Keep this tab visible while live.</p>
        </form>
      )}
    </ModalShell>
  );
}

// ------------------------------------------------------------------ Shortcuts

function ShortcutsModal() {
  const rows: { keys: string[]; label: string }[] = [
    { keys: ['C'], label: 'Cut Preview to Program' },
    { keys: ['T'], label: 'Take Preview with the selected transition' },
    { keys: ['F'], label: 'Toggle fade to black (FTB)' },
    { keys: ['R'], label: 'Start or stop recording' },
    { keys: ['Ctrl', 'Z'], label: 'Undo the last edit' },
    { keys: ['Ctrl', 'Shift', 'Z'], label: 'Redo the last undone edit (Ctrl+Y also works)' },
    { keys: ['1', '…', '9'], label: 'Queue the matching visible input in the Input deck' },
    { keys: ['Esc'], label: 'Exit clean output or multiview, close a dialog, or dismiss the menu' },
  ];
  const mouse: { keys: string[]; label: string }[] = [
    { keys: ['Click'], label: 'Queue an input or scene in Preview' },
    { keys: ['Double-click'], label: 'Open an input in Control' },
    { keys: ['Double-click'], label: 'Cut a scene card live from the Scenes strip' },
    { keys: ['Right-click'], label: 'Open the input actions menu' },
    { keys: ['Shift', 'Enter'], label: 'Cut the focused scene live' },
    { keys: ['Drag'], label: 'Reorder an input tile in the deck' },
  ];

  return (
    <ModalShell
      title="Shortcuts & tips"
      subtitle="Keyboard and mouse shortcuts for fast live switching."
      icon={<Keyboard size={19} />}
      onClose={closeModal}
      size="md"
      footer={
        <button type="button" className="btn btn-accent" onClick={closeModal}>
          Got it
        </button>
      }
    >
      <div className="shortcuts-grid">
        <section>
          <span className="panel-eyebrow">KEYBOARD</span>
          <div className="shortcut-list">
            {rows.map((row) => (
              <div className="shortcut-row" key={row.label}>
                <span>{row.label}</span>
                <span className="shortcut-keys">
                  {row.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section>
          <span className="panel-eyebrow">MOUSE</span>
          <div className="shortcut-list">
            {mouse.map((row, index) => (
              <div className="shortcut-row" key={`${row.label}-${index}`}>
                <span>{row.label}</span>
                <span className="shortcut-keys">
                  {row.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="callout">
        <Info size={15} />
        <span>Single-key shortcuts are paused while you type in a text field, while a dialog is open, or while Clean output is showing. Undo and redo work in every panel, including faders and colour pickers. Press T-bar with the mouse and release it past halfway to complete the transition, or before halfway to cancel.</span>
      </div>
    </ModalShell>
  );
}

// ---------------------------------------------------------------- Recordings

function RecordingsModal() {
  const recordings = useStudio((s) => s.recordings);
  const record = useStudio((s) => s.record);
  const removeRecording = useStudio((s) => s.removeRecording);
  const isRecording = record.status === 'recording';

  return (
    <ModalShell
      title="Recordings"
      subtitle="Program captures from this browser session."
      icon={<ListVideo size={19} />}
      onClose={closeModal}
      size="md"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={closeModal}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-accent"
            onClick={() => {
              closeModal();
              startRecording();
            }}
            disabled={isRecording}
          >
            <span className="rec-dot is-dark" /> {isRecording ? 'Recording in progress' : 'Start recording'}
          </button>
        </>
      }
    >
      {isRecording && (
        <div className="callout is-rec">
          <span className="rec-dot" />
          <span>
            {record.paused ? 'Recording is paused' : 'Recording is in progress'} ·{' '}
            <LiveTimer startedAt={record.startedAt} pausedAt={record.paused ? record.pausedAt : null} /> ·{' '}
            {record.paused ? 'Resume' : 'Pause'} or stop from the footer.
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleRecordingPause}>
            {record.paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      )}

      {recordings.length === 0 ? (
        <EmptyState
          icon={<ListVideo size={20} />}
          title="No recordings yet"
          text="Record captures Program video and Master audio. When you stop, the file downloads automatically and appears here."
        />
      ) : (
        <div className="rec-list">
          {recordings.map((clip) => (
            <div className="rec-row" key={clip.id}>
              <span className="rec-row-icon">
                <Film size={16} />
              </span>
              <div className="rec-row-copy">
                <strong title={clip.name}>
                  {clip.interrupted && (
                    <span className="chip" style={{ marginRight: 6 }} title={clip.recovered ? 'Rebuilt from browser storage after a reload or crash' : 'The recording stopped on an error or a source track ended'}>
                      {clip.recovered ? 'RECOVERED' : 'INTERRUPTED'}
                    </span>
                  )}
                  {clip.name}
                </strong>
                <span className="mono">
                  {formatClock(clip.duration)} · {formatBytes(clip.size)} · {clip.mime.includes('mp4') ? 'MP4' : 'WebM'}
                </span>
              </div>
              <div className="rec-row-actions">
                <button type="button" className="icon-btn" onClick={() => downloadRecording(clip)} title="Download again" aria-label={`Download ${clip.name}`}>
                  <Download size={15} />
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void addRecordingAsInput(clip)}>
                  <Play size={12} /> Use as input
                </button>
                <button type="button" className="icon-btn danger" onClick={() => removeRecording(clip.id)} title="Delete recording" aria-label={`Delete ${clip.name}`}>
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="pane-footnote">
        Files download automatically when you stop recording. Interrupted recordings keep their recoverable part and are
        marked in this list. “Use as input” loads a capture back into the studio so you can replay it in your production.
      </p>
    </ModalShell>
  );
}

// --------------------------------------------------------------------- switch

export function Modals() {
  const modal = useStudio((s) => s.modal);
  switch (modal) {
    case 'add-input':
      return <AddInputModal />;
    case 'scene-builder':
      return <SceneBuilderModal />;
    case 'settings':
      return <SettingsModal />;
    case 'stream':
      return <StreamModal />;
    case 'shortcuts':
      return <ShortcutsModal />;
    case 'recordings':
      return <RecordingsModal />;
    default:
      return null;
  }
}
