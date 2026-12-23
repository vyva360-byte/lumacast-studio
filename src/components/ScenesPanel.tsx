import { Layers, Plus, Trash2 } from 'lucide-react';
import { LAYER_PRESETS } from '../constants';
import { useStore } from '../state/store';
import { useStudioEngine } from '../engine/StudioEngine';

export function ScenesPanel({ engine }: { engine: ReturnType<typeof useStudioEngine> }) {
  const project = useStore((state) => state.project);
  const selectedSceneId = useStore((state) => state.selectedInputId);
  const scene = project.scenes.find((item) => item.id === selectedSceneId) ?? project.scenes[0];
  return (
    <section className="scenes-panel">
      <div className="section-head compact">
        <div>
          <p className="eyebrow">SCENES</p>
          <h2>Compositions</h2>
        </div>
        <button className="icon-btn" onClick={() => useStore.getState().addScene()} title="Add scene"><Plus size={14} /></button>
      </div>
      <div className="scene-list">
        {project.scenes.map((item) => (
          <button
            key={item.id}
            className={`scene-card ${scene?.id === item.id ? 'selected' : ''} ${project.programId === item.id ? 'program' : ''}`}
            onClick={() => useStore.getState().selectInput(item.id)}
            onDoubleClick={() => engine.startTransition(item.id)}
          >
            <span className="scene-icon"><Layers size={15} /></span>
            <span>{item.name}</span>
            <span className="scene-count">{item.layers.length} layers</span>
          </button>
        ))}
      </div>
      {scene && (
        <div className="scene-layers">
          <div className="layer-head">
            <span>LAYERS</span>
            <button className="icon-btn" onClick={() => useStore.getState().deleteScene(scene.id)} title="Delete scene"><Trash2 size={12} /></button>
          </div>
          {scene.layers.map((layer, index) => {
            const input = project.inputs.find((item) => item.id === layer.inputId);
            return (
              <div className="layer-row" key={layer.id}>
                <span className="layer-index">{index + 1}</span>
                <span className="layer-name">{input?.name ?? 'Missing'}</span>
                <select
                  value={layer.preset}
                  onChange={(event) => {
                  const preset = event.target.value as typeof layer.preset;
                  const box = preset === 'custom' ? { x: layer.x, y: layer.y, width: layer.width, height: layer.height } : LAYER_PRESETS[preset];
                  useStore.getState().updateSceneLayer(scene.id, layer.id, { preset, ...box });
                }}
                  aria-label={`Layer preset for ${input?.name ?? 'layer'}`}
                >
                  <option value="full">Full</option>
                  <option value="pip-tl">PiP TL</option>
                  <option value="pip-tr">PiP TR</option>
                  <option value="pip-bl">PiP BL</option>
                  <option value="pip-br">PiP BR</option>
                  <option value="split-left">Left</option>
                  <option value="split-right">Right</option>
                  <option value="lower-third">Lower</option>
                </select>
                <button className="icon-btn" onClick={() => useStore.getState().removeSceneLayer(scene.id, layer.id)}><Trash2 size={12} /></button>
              </div>
            );
          })}
          <div className="add-layer-row">
            <select
              defaultValue=""
              onChange={(event) => {
                if (event.target.value) {
                  useStore.getState().addSceneLayer(scene.id, event.target.value);
                  event.target.value = '';
                }
              }}
              aria-label="Add layer"
            >
              <option value="" disabled>+ Add layer</option>
              {project.inputs.filter((input) => input.type !== 'scene' && !scene.layers.some((layer) => layer.inputId === input.id)).map((input) => (
                <option key={input.id} value={input.id}>{input.name}</option>
              ))}
            </select>
          </div>
        </div>
      )}
    </section>
  );
}