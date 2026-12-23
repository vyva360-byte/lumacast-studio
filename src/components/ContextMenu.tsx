import { Copy, Eye, Layers, Play, SlidersHorizontal, Trash2, Volume2, VolumeX } from 'lucide-react';
import {
  assignInputToOverlay,
  duplicateInput,
  queuePreview,
  removeInput,
  takeInputLive,
  updateInput,
} from '../state/actions';
import { useStudio } from '../state/store';
import { TypeIcon, typeLabel } from './inputMeta';

export function ContextMenu() {
  const menu = useStudio((s) => s.contextMenu);
  const project = useStudio((s) => s.project);
  const close = useStudio((s) => s.setContextMenu);
  const setSelectedId = useStudio((s) => s.setSelectedId);
  const setRightTab = useStudio((s) => s.setRightTab);

  if (!menu) return null;
  const input = project.inputs.find((item) => item.id === menu.inputId);
  if (!input) return null;

  const menuWidth = 252;
  const menuHeight = 390;
  const x = Math.max(8, Math.min(menu.x, window.innerWidth - menuWidth - 8));
  const y = Math.max(8, Math.min(menu.y, window.innerHeight - menuHeight - 8));
  const done = () => close(null);

  return (
    <div
      className="context-menu"
      style={{ left: x, top: y, width: menuWidth }}
      role="menu"
      aria-label={`Actions for ${input.name}`}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="ctx-head">
        <span className="ctx-icon">
          <TypeIcon input={input} size={13} />
        </span>
        <div className="ctx-title">
          <strong>{input.name}</strong>
          <span>{typeLabel(input)}</span>
        </div>
      </div>

      <button
        type="button"
        role="menuitem"
        className="ctx-item"
        onClick={() => {
          queuePreview(input.id);
          done();
        }}
      >
        <Eye size={14} />
        <span>Queue in Preview</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ctx-item"
        onClick={() => {
          takeInputLive(input.id);
          done();
        }}
      >
        <Play size={14} />
        <span>Take live now</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ctx-item"
        onClick={() => {
          setSelectedId(input.id);
          setRightTab('control');
          done();
        }}
      >
        <SlidersHorizontal size={14} />
        <span>Edit in Control</span>
      </button>

      <div className="ctx-sep" />

      <div className="ctx-overlay">
        <span className="ctx-section-label">
          <Layers size={12} /> Assign to overlay
        </span>
        <div className="ctx-ovr-row">
          {[0, 1, 2, 3].map((channel) => {
            const assigned = project.overlays[channel] === input.id;
            const active = assigned && project.overlayActive[channel];
            return (
              <button
                key={channel}
                type="button"
                role="menuitem"
                className={`ctx-ovr-btn ${assigned ? 'is-assigned' : ''} ${active ? 'is-active' : ''}`}
                onClick={() => {
                  assignInputToOverlay(input.id, channel);
                  done();
                }}
                title={assigned ? `Overlay ${channel + 1} (active)` : `Assign to Overlay ${channel + 1}`}
              >
                OV{channel + 1}
              </button>
            );
          })}
        </div>
      </div>

      {input.hasAudio && (
        <button
          type="button"
          role="menuitem"
          className="ctx-item"
          onClick={() => {
            updateInput(input.id, { muted: !input.muted });
            done();
          }}
        >
          {input.muted ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span>{input.muted ? 'Unmute audio' : 'Mute audio'}</span>
        </button>
      )}

      <div className="ctx-sep" />

      <button
        type="button"
        role="menuitem"
        className="ctx-item"
        onClick={() => {
          duplicateInput(input.id);
          done();
        }}
      >
        <Copy size={14} />
        <span>Duplicate input</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ctx-item is-danger"
        onClick={() => {
          removeInput(input.id);
          done();
        }}
      >
        <Trash2 size={14} />
        <span>Remove input</span>
      </button>
    </div>
  );
}
