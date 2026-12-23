import { onAirIds } from '../lib/utils';
import { useStore } from '../state/store';
import type { InputDef } from '../types';
import { Film, Image as ImageIcon, Mic, Monitor, Camera, Palette, Type, Layers, Play, Radio } from 'lucide-react';

const icons = {
  camera: Camera,
  screen: Monitor,
  video: Film,
  image: ImageIcon,
  audio: Mic,
  color: Palette,
  title: Type,
  scene: Layers,
  replay: Play,
  demo: Radio,
} as const;

export function InputCard({ input, selected, onPreview, onTake, onSelect }: {
  input: InputDef;
  selected: boolean;
  onPreview: () => void;
  onTake: () => void;
  onSelect: () => void;
}) {
  const project = useStore((state) => state.project);
  const onAir = onAirIds(project);
  const Icon = icons[input.type];
  const isProgram = project.programId === input.id;
  const isPreview = project.previewId === input.id;
  return (
    <article
      className={`input-card ${selected ? 'selected' : ''} ${isProgram ? 'program' : ''} ${isPreview ? 'preview' : ''}`}
      onClick={onSelect}
      onDoubleClick={onPreview}
      onContextMenu={(event) => {
        event.preventDefault();
        useStore.getState().setContextMenu({ x: event.clientX, y: event.clientY, inputId: input.id });
      }}
      tabIndex={0}
      onKeyDown={(event) => { if (event.key === 'Enter') onPreview(); }}
      aria-label={`${input.name} input`}
    >
      <div className="input-thumb">
        <div className={`thumb-art thumb-${input.type}`}>
          <Icon size={22} />
          {input.type === 'demo' && <span>{input.demoKind}</span>}
          {input.type === 'color' && <span style={{ background: input.color }} />}
        </div>
        {isProgram && <span className="tally program">PROGRAM</span>}
        {isPreview && !isProgram && <span className="tally preview">PREVIEW</span>}
        {onAir.has(input.id) && !isProgram && <span className="tally overlay">ON AIR</span>}
      </div>
      <div className="input-meta">
        <span className="input-name">{input.name}</span>
        <span className="input-kind">{input.type}</span>
      </div>
      <div className="input-actions">
        <button onClick={(event) => { event.stopPropagation(); onPreview(); }}>PVW</button>
        <button className="take" onClick={(event) => { event.stopPropagation(); onTake(); }}>TAKE</button>
      </div>
    </article>
  );
}