export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const shortcuts = [
    ['Space', 'Take preview to program'],
    ['Ctrl + Enter', 'Start / stop recording'],
    ['Ctrl + F', 'Toggle Fade to Black'],
    ['1 – 9', 'Take visible input'],
    ['Ctrl + Z', 'Undo'],
    ['Ctrl + Shift + Z', 'Redo'],
    ['Escape', 'Close dialogs'],
    ['Double-click input', 'Send to Preview'],
    ['Right-click input', 'Input actions'],
  ];
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header"><div><p className="eyebrow">HELP</p><h2>Keyboard Shortcuts</h2></div><button className="icon-btn" onClick={onClose}>×</button></header>
        <div className="modal-body">
          <dl className="shortcut-list">
            {shortcuts.map(([key, action]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{action}</dd></div>)}
          </dl>
          <p className="hint">Shortcuts stay active after using a mixer fader. Number keys follow the active input filter and search.</p>
        </div>
      </section>
    </div>
  );
}