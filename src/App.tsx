import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Upload } from 'lucide-react';
import { CleanOutput } from './components/CleanOutput';
import { ContextMenu } from './components/ContextMenu';
import { CreatorPanel } from './components/CreatorPanel';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { InputDeck } from './components/InputDeck';
import { Modals } from './components/Modals';
import { Monitors } from './components/Monitors';
import { Multiview } from './components/Multiview';
import { RightDock } from './components/RightDock';
import { ScenesStrip } from './components/ScenesStrip';
import { Toasts } from './components/Toasts';
import { filterDeckInputs } from './lib/constants';
import { isTextInput } from './lib/utils';
import { cutToProgram, handleDroppedFiles, queuePreview, redoEdit, takeToProgram, toggleFtb, toggleRecording, undoEdit } from './state/actions';
import { useStudio } from './state/store';

function isFileDrag(event: DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

export default function App() {
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);
  const creatorOpen = useStudio((s) => s.creatorOpen);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = useStudio.getState();

      if (state.creatorOpen) {
        if (event.key === 'Escape' && !isTextInput(event.target)) state.toggleCreator();
        return;
      }

      if (event.key === 'Escape') {
        if (state.contextMenu) {
          state.setContextMenu(null);
          return;
        }
        if (document.fullscreenElement) {
          void document.exitFullscreen();
          return;
        }
        if (state.cleanOutput) {
          state.toggleCleanOutput();
          return;
        }
        if (state.multiviewOpen) {
          state.toggleMultiview();
          return;
        }
        if (state.modal) {
          state.closeModal();
          return;
        }
        return;
      }

      if (state.cleanOutput || state.multiviewOpen || state.modal || state.contextMenu) return;
      if (isTextInput(event.target)) return;
      if (event.repeat) return;

      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'z') {
          event.preventDefault();
          if (event.shiftKey) redoEdit();
          else undoEdit();
        } else if (key === 'y') {
          event.preventDefault();
          redoEdit();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'c') {
        event.preventDefault();
        cutToProgram();
      } else if (key === 't') {
        event.preventDefault();
        takeToProgram();
      } else if (key === 'f') {
        event.preventDefault();
        toggleFtb();
      } else if (key === 'r') {
        event.preventDefault();
        toggleRecording();
      } else if (key === '?') {
        event.preventDefault();
        state.openModal('shortcuts');
      } else if (/^[1-9]$/.test(key)) {
        const target = filterDeckInputs(state.project.inputs, state.deckFilter, state.deckQuery)[Number(key) - 1];
        if (target) {
          event.preventDefault();
          queuePreview(target.id);
        }
      }
    };

    const dismissMenu = () => {
      const state = useStudio.getState();
      if (state.contextMenu) state.setContextMenu(null);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', dismissMenu);
    window.addEventListener('blur', dismissMenu);
    window.addEventListener('resize', dismissMenu);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', dismissMenu);
      window.removeEventListener('blur', dismissMenu);
      window.removeEventListener('resize', dismissMenu);
    };
  }, []);

  const onDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) void handleDroppedFiles(files);
  };

  if (creatorOpen) {
    return (
      <div className="app-shell creator-mode">
        <CreatorPanel />
        <Toasts />
      </div>
    );
  }

  return (
    <div
      className={`app-shell ${dragActive ? 'is-dragging' : ''}`}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Header />
      <main className="workspace">
        <section className="stage-column">
          <Monitors />
          <ScenesStrip />
          <InputDeck />
        </section>
        <RightDock />
      </main>
      <Footer />
      <CleanOutput />
      <Multiview />
      <Modals />
      <ContextMenu />
      {dragActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">
            <Upload size={26} />
            <strong>Drop to add inputs</strong>
            <span>Video, image, and audio files go straight into the Input deck.</span>
          </div>
        </div>
      )}
      <Toasts />
    </div>
  );
}
