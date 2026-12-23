import { Layers, Plus, SlidersHorizontal } from 'lucide-react';
import { queuePreview, takeInputLive } from '../state/actions';
import { useStudio } from '../state/store';
import type { InputDef } from '../types';
import { InputThumbnail } from './InputThumbnail';

function openControl(id: string): void {
  const store = useStudio.getState();
  store.setSelectedId(id);
  store.setRightTab('control');
}

function SceneCard({
  scene,
  isPreview,
  isProgram,
  isSelected,
}: {
  scene: InputDef;
  isPreview: boolean;
  isProgram: boolean;
  isSelected: boolean;
}) {
  const layerCount = scene.sceneLayers?.length ?? 0;
  return (
    <div
      className={`scene-card ${isPreview ? 'is-preview' : ''} ${isProgram ? 'is-program' : ''} ${isSelected ? 'is-selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`Scene ${scene.name}. Click to queue in preview, double-click to cut live.`}
      onClick={() => queuePreview(scene.id)}
      onDoubleClick={() => takeInputLive(scene.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          if (event.shiftKey) takeInputLive(scene.id);
          else queuePreview(scene.id);
        }
      }}
      title="Click to queue in Preview · Double-click to cut live"
    >
      <div className="scene-thumb">
        <InputThumbnail inputId={scene.id} />
        <div className="scene-badges">
          {isProgram && <span className="badge badge-pgm">PGM</span>}
          {isPreview && <span className="badge badge-pvw">PVW</span>}
        </div>
        <button
          type="button"
          className="scene-edit"
          onClick={(event) => {
            event.stopPropagation();
            openControl(scene.id);
          }}
          title={`Edit ${scene.name}`}
          aria-label={`Edit ${scene.name}`}
        >
          <SlidersHorizontal size={12} />
        </button>
      </div>
      <div className="scene-foot">
        <span className="scene-name">{scene.name}</span>
        <span className="scene-layers">{layerCount} {layerCount === 1 ? 'layer' : 'layers'}</span>
      </div>
    </div>
  );
}

export function ScenesStrip() {
  const inputs = useStudio((s) => s.project.inputs);
  const previewId = useStudio((s) => s.project.previewId);
  const programId = useStudio((s) => s.project.programId);
  const selectedId = useStudio((s) => s.selectedId);
  const openModal = useStudio((s) => s.openModal);

  const scenes = inputs.filter((input) => input.type === 'scene');

  return (
    <section className="scenes-strip panel" aria-label="Scenes">
      <header className="strip-head">
        <div className="strip-title">
          <span className="strip-icon">
            <Layers size={13} />
          </span>
          <span className="panel-eyebrow">SCENES</span>
          <span className="strip-count">{scenes.length}</span>
          <span className="strip-sub">Multi-layer compositions</span>
        </div>
        <button type="button" className="text-btn" onClick={() => openModal('scene-builder')}>
          <Plus size={13} />
          New scene
        </button>
      </header>
      <div className="scenes-row">
        {scenes.map((scene) => (
          <SceneCard
            key={scene.id}
            scene={scene}
            isPreview={scene.id === previewId}
            isProgram={scene.id === programId}
            isSelected={scene.id === selectedId}
          />
        ))}
        <button type="button" className="scene-add-card" onClick={() => openModal('scene-builder')}>
          <span className="scene-add-icon">
            <Plus size={17} />
          </span>
          <span className="scene-add-label">New scene</span>
          <small>Combine sources with layouts</small>
        </button>
      </div>
    </section>
  );
}
