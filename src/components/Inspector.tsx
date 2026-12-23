import { useStore } from '../state/store';
import { LAYER_PRESETS } from '../constants';
import type { TitleData } from '../types';
import { SlidersHorizontal, Type, Video, Palette } from 'lucide-react';

export function Inspector() {
  const tab = useStore((state) => state.rightTab);
  const selectedId = useStore((state) => state.selectedInputId);
  const project = useStore((state) => state.project);
  const input = project.inputs.find((item) => item.id === selectedId) ?? project.inputs.find((item) => item.id === project.previewId);
  return (
    <section className="inspector-panel">
      <div className="inspector-title">
        <SlidersHorizontal size={14} />
        <span>{input?.name ?? 'No Input'}</span>
      </div>
      {tab === 'video' && input && (
        <div className="inspector-body">
          <section className="inspector-section">
            <h3><Video size={13} /> Video</h3>
            <label className="field"><span>Name</span><input value={input.name} onChange={(event) => useStore.getState().renameInput(input.id, event.target.value)} /></label>
            {(input.type === 'video' || input.type === 'demo') && (
              <label className="field checkbox"><input type="checkbox" checked={input.loop ?? true} onChange={(event) => useStore.getState().updateInput(input.id, { loop: event.target.checked })} />Loop media</label>
            )}
            {input.type === 'video' && (
              <label className="field"><span>Playback speed</span><input type="range" min="0.25" max="2" step="0.05" value={input.playbackRate ?? 1} onChange={(event) => useStore.getState().updateInput(input.id, { playbackRate: Number(event.target.value) })} /></label>
            )}
            {input.type === 'color' && (
              <label className="field"><span>Colour</span><input type="color" value={input.color ?? '#112233'} onChange={(event) => useStore.getState().updateInput(input.id, { color: event.target.value })} /></label>
            )}
            {input.type === 'scene' && (
              <p className="hint">Edit layers in the Scenes panel. Double-click a scene to preview it.</p>
            )}
          </section>
          <ChromaControls inputId={input.id} />
        </div>
      )}
      {tab === 'audio' && input && (
        <div className="inspector-body">
          <section className="inspector-section">
            <h3>Audio Routing</h3>
            <label className="field"><span>Volume</span><input type="range" min="0" max="1" step="0.01" value={input.volume} onChange={(event) => useStore.getState().updateInput(input.id, { volume: Number(event.target.value) })} /></label>
            <label className="field checkbox"><input type="checkbox" checked={input.muted} onChange={(event) => useStore.getState().updateInput(input.id, { muted: event.target.checked })} />Mute</label>
            <label className="field checkbox"><input type="checkbox" checked={input.solo} onChange={(event) => useStore.getState().updateInput(input.id, { solo: event.target.checked })} />Solo</label>
            <label className="field checkbox"><input type="checkbox" checked={input.hasAudio} onChange={(event) => useStore.getState().updateInput(input.id, { hasAudio: event.target.checked })} />Has audio</label>
          </section>
        </div>
      )}
      {tab === 'title' && input?.type === 'title' && input.title && (
        <TitleEditor inputId={input.id} title={input.title} />
      )}
      {tab === 'title' && input?.type !== 'title' && <div className="inspector-body"><p className="hint">Select a title input to edit its text and template.</p></div>}
      {tab === 'output' && (
        <div className="inspector-body">
          <section className="inspector-section">
            <h3>Output Settings</h3>
            <label className="field"><span>Resolution</span>
              <select value={`${project.settings.width}x${project.settings.height}`} onChange={(event) => {
                const [width, height] = event.target.value.split('x').map(Number);
                useStore.getState().updateProject({ settings: { ...project.settings, width, height } });
              }}>
                <option value="1280x720">1280 × 720</option>
                <option value="1920x1080">1920 × 1080</option>
                <option value="960x540">960 × 540</option>
              </select>
            </label>
            <label className="field"><span>Frame rate</span>
              <select value={project.settings.fps} onChange={(event) => useStore.getState().updateProject({ settings: { ...project.settings, fps: Number(event.target.value) } })}>
                {[24, 25, 30, 50, 60].map((fps) => <option key={fps} value={fps}>{fps} fps</option>)}
              </select>
            </label>
            <label className="field"><span>Transition duration</span><input type="number" min="100" max="4000" step="50" value={project.settings.transitionMs} onChange={(event) => useStore.getState().updateProject({ settings: { ...project.settings, transitionMs: Number(event.target.value) } })} /></label>
          </section>
        </div>
      )}
    </section>
  );
}

function ChromaControls({ inputId }: { inputId: string }) {
  const input = useStore((state) => state.project.inputs.find((item) => item.id === inputId));
  if (!input || !['camera', 'screen', 'video', 'image', 'demo'].includes(input.type)) return null;
  const chroma = input.chroma ?? { enabled: false, color: '#00b140', tolerance: 0.34, spill: 0.45, virtualBackground: 'none' as const };
  const patch = (value: Partial<typeof chroma>) => useStore.getState().updateInput(inputId, { chroma: { ...chroma, ...value } });
  return (
    <section className="inspector-section">
      <h3><Palette size={13} /> Chroma Key</h3>
      <label className="field checkbox"><input type="checkbox" checked={chroma.enabled} onChange={(event) => patch({ enabled: event.target.checked })} />Enable chroma key</label>
      <label className="field"><span>Key colour</span><input type="color" value={chroma.color} onChange={(event) => patch({ color: event.target.value })} /></label>
      <label className="field"><span>Tolerance {chroma.tolerance.toFixed(2)}</span><input type="range" min="0.02" max="1" step="0.01" value={chroma.tolerance} onChange={(event) => patch({ tolerance: Number(event.target.value) })} /></label>
      <label className="field"><span>Spill {chroma.spill.toFixed(2)}</span><input type="range" min="0" max="1" step="0.01" value={chroma.spill} onChange={(event) => patch({ spill: Number(event.target.value) })} /></label>
      <label className="field"><span>Virtual background</span>
        <select value={chroma.virtualBackground} onChange={(event) => patch({ virtualBackground: event.target.value as typeof chroma.virtualBackground })}>
          <option value="none">Transparent / Source</option>
          <option value="sky">Night Sky</option>
          <option value="studio">Studio</option>
          <option value="gradient">Gradient</option>
        </select>
      </label>
    </section>
  );
}

function TitleEditor({ inputId, title }: { inputId: string; title: TitleData }) {
  const updateInput = useStore((state) => state.updateInput);
  const patch = (value: Partial<TitleData>) => updateInput(inputId, { title: { ...title, ...value } });
  return (
    <div className="inspector-body">
      <section className="inspector-section">
        <h3><Type size={13} /> Title</h3>
        <label className="field"><span>Template</span>
          <select value={title.kind} onChange={(event) => patch({ kind: event.target.value as TitleData['kind'] })}>
            <option value="lower">Lower Third</option>
            <option value="score">Scoreboard</option>
            <option value="ticker">Ticker</option>
            <option value="ident">Corner Ident</option>
          </select>
        </label>
        <label className="field"><span>Style</span>
          <select value={title.style} onChange={(event) => patch({ style: event.target.value as TitleData['style'] })}>
            <option value="bold">Bold</option>
            <option value="minimal">Minimal</option>
            <option value="glass">Glass</option>
          </select>
        </label>
        <label className="field"><span>Main text</span><input value={title.heading} onChange={(event) => patch({ heading: event.target.value })} /></label>
        <label className="field"><span>Secondary text</span><input value={title.subheading} onChange={(event) => patch({ subheading: event.target.value })} /></label>
        {title.kind === 'score' && (
          <>
            <label className="field"><span>Home</span><input value={title.home} onChange={(event) => patch({ home: event.target.value })} /></label>
            <label className="field"><span>Away</span><input value={title.away} onChange={(event) => patch({ away: event.target.value })} /></label>
            <label className="field"><span>Home score</span><input type="number" min="0" max="99" value={title.homeScore} onChange={(event) => patch({ homeScore: Number(event.target.value) })} /></label>
            <label className="field"><span>Away score</span><input type="number" min="0" max="99" value={title.awayScore} onChange={(event) => patch({ awayScore: Number(event.target.value) })} /></label>
          </>
        )}
        <label className="field"><span>Accent</span><input type="color" value={title.accent} onChange={(event) => patch({ accent: event.target.value })} /></label>
      </section>
    </div>
  );
}

export { LAYER_PRESETS };