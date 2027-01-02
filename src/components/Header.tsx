import { CircleHelp, Clapperboard, FolderOpen, Keyboard, Monitor, Redo2, Save, Settings2, Undo2, Zap } from 'lucide-react';
import { pickProjectFile, redoEdit, saveProjectFile, undoEdit } from '../state/actions';
import { useStudio } from '../state/store';
import { BrandLockup } from './Brand';

export function Header() {
  const name = useStudio((s) => s.project.name);
  const settings = useStudio((s) => s.project.settings);
  const setProjectName = useStudio((s) => s.setProjectName);
  const openModal = useStudio((s) => s.openModal);
  const toggleCreator = useStudio((s) => s.toggleCreator);
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);

  return (
    <header className="app-header">
      <div className="header-left">
        <BrandLockup />
        <span className="header-divider" aria-hidden="true" />
        <div className="project-name-wrap">
          <span className="eyebrow">PRODUCTION</span>
          <input
            className="project-name-input"
            value={name}
            onChange={(event) => setProjectName(event.target.value)}
            aria-label="Production name"
            maxLength={60}
            spellCheck={false}
          />
        </div>
      </div>

      <div className="header-center" aria-label="Production format">
        <span className="spec-pill">
          <Monitor size={13} />
          {settings.width} × {settings.height}
        </span>
        <span className="spec-pill">
          <Zap size={13} />
          {settings.fps} fps
        </span>
        <span className="spec-pill is-live">
          <span className="status-dot is-live" />
          ENGINE LIVE
        </span>
      </div>

      <nav className="header-actions" aria-label="Project actions">
        <button type="button" className="header-btn" onClick={toggleCreator} title="Open the creator timeline, captions and export" aria-label="Open creator timeline">
          <Clapperboard size={16} />
          <span>Creator</span>
        </button>
        <button type="button" className="header-btn" onClick={pickProjectFile} title="Open a saved project file">
          <FolderOpen size={16} />
          <span>Open</span>
        </button>
        <button type="button" className="header-btn" onClick={saveProjectFile} title="Save this project as a .lumacast.json file">
          <Save size={16} />
          <span>Save</span>
        </button>
        <span className="header-sep" aria-hidden="true" />
        <button
          type="button"
          className="header-btn icon-only"
          onClick={undoEdit}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo last edit"
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          className="header-btn icon-only"
          onClick={redoEdit}
          disabled={!canRedo}
          title="Redo (Ctrl+Shift+Z)"
          aria-label="Redo last undone edit"
        >
          <Redo2 size={16} />
        </button>
        <span className="header-sep" aria-hidden="true" />
        <button type="button" className="header-btn icon-only" onClick={() => openModal('shortcuts')} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">
          <Keyboard size={17} />
        </button>
        <button type="button" className="header-btn icon-only hide-sm" onClick={() => openModal('shortcuts')} title="Help and shortcuts" aria-label="Help">
          <CircleHelp size={17} />
        </button>
        <button type="button" className="header-btn settings-btn" onClick={() => openModal('settings')} title="Production settings">
          <Settings2 size={16} />
          <span>Settings</span>
        </button>
      </nav>
    </header>
  );
}
