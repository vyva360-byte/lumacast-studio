import { useStore } from '../state/store';
import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';

export function OutputDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((state) => state.project);
  const [cleared, setCleared] = useState(false);
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="modal settings-modal" role="dialog" aria-modal="true" aria-label="Settings" onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header"><div><p className="eyebrow">STUDIO</p><h2>Settings</h2></div><button className="icon-btn" onClick={onClose}>×</button></header>
        <div className="modal-body">
          <section className="settings-section">
            <h3>Project</h3>
            <label className="field"><span>Project name</span><input value={project.name} onChange={(event) => useStore.getState().updateProject({ name: event.target.value })} /></label>
            <div className="settings-summary"><span>{project.inputs.length} inputs</span><span>{project.scenes.length} scenes</span><span>{project.settings.width}×{project.settings.height}</span></div>
          </section>
          <section className="settings-section">
            <h3>Media Storage</h3>
            <p>Imported media is stored in this browser's IndexedDB. Project files contain metadata, not media bytes. Camera, screen, and replay inputs are excluded when saving.</p>
            <button className="btn" onClick={async () => {
              const { clearAssets } = await import('../lib/idb');
              await clearAssets();
              setCleared(true);
            }}><Trash2 size={13} />{cleared ? 'Browser Media Cleared' : 'Clear Browser Media'}</button>
          </section>
          <section className="settings-section">
            <h3>Export Project</h3>
            <p>Save a <code>.lumacast.json</code> file with inputs, scenes, overlays, and settings.</p>
            <button className="btn" onClick={() => useStore.getState().saveProject()}><Download size={13} />Save Project</button>
          </section>
        </div>
      </section>
    </div>
  );
}