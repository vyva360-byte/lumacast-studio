import { useStore } from '../state/store';
import { Layers } from 'lucide-react';

export function OverlayPanel() {
  const project = useStore((state) => state.project);
  return (
    <section className="overlay-panel">
      <div className="section-head compact">
        <div>
          <p className="eyebrow">OVERLAYS</p>
          <h2>Channels</h2>
        </div>
        <Layers size={14} />
      </div>
      <div className="overlay-grid">
        {project.overlays.map((slot, index) => (
          <div key={slot.id} className={`overlay-slot ${slot.active ? 'active' : ''}`}>
            <button onClick={() => useStore.getState().toggleOverlay(index)} disabled={!slot.inputId} aria-pressed={slot.active}>
              {index + 1} {slot.active ? 'ON' : 'OFF'}
            </button>
            <select
              value={slot.inputId ?? ''}
              onChange={(event) => useStore.getState().assignOverlay(index, event.target.value || null)}
              aria-label={`Overlay ${index + 1} input`}
            >
              <option value="">None</option>
              {project.inputs.filter((input) => input.type !== 'scene').map((input) => (
                <option key={input.id} value={input.id}>{input.name}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </section>
  );
}