import { useStore } from '../state/store';
import { Trash2, Copy, Eye, Radio, Pencil } from 'lucide-react';

export function ContextMenu({ menu, onClose }: { menu: { x: number; y: number; inputId: string }; onClose: () => void }) {
  const input = useStore((state) => state.project.inputs.find((item) => item.id === menu.inputId));
  if (!input) return null;
  const act = (fn: () => void) => { fn(); onClose(); };
  return (
    <div className="context-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(event) => event.stopPropagation()}>
      <button onClick={() => act(() => useStore.getState().setPreview(input.id))}><Eye size={13} />Preview</button>
      <button onClick={() => act(() => { useStore.getState().setTransition(null); useStore.getState().setProgram(input.id); })}><Radio size={13} />Cut to Program</button>
      <button onClick={() => act(() => {
        const copy = { ...input, id: `${input.id}-copy-${Date.now()}`, name: `${input.name} Copy`, createdAt: Date.now() };
        useStore.getState().addInput(copy);
      })}><Copy size={13} />Duplicate</button>
      <button onClick={() => act(() => {
        const name = window.prompt('Input name', input.name);
        if (name) useStore.getState().renameInput(input.id, name);
      })}><Pencil size={13} />Rename</button>
      <button className="danger" onClick={() => act(() => useStore.getState().removeInput(input.id))}><Trash2 size={13} />Remove</button>
    </div>
  );
}