import { useEffect } from 'react';
import { CleanOutput } from './components/CleanOutput';
import { ContextMenu } from './components/ContextMenu';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { InputDeck } from './components/InputDeck';
import { Modals } from './components/Modals';
import { Monitors } from './components/Monitors';
import { RightDock } from './components/RightDock';
import { ScenesStrip } from './components/ScenesStrip';
import { Toasts } from './components/Toasts';
import { filterDeckInputs } from './lib/constants';
import { isTextInput } from './lib/utils';
import { cutToProgram, queuePreview, takeToProgram, toggleFtb, toggleRecording } from './state/actions';
import { useStudio } from './state/store';

export default function App() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = useStudio.getState();

      if (event.key === 'Escape') {
        if (state.contextMenu) {
          state.setContextMenu(null);
          return;
        }
        if (state.cleanOutput) {
          state.toggleCleanOutput();
          return;
        }
        if (state.modal) {
          state.closeModal();
          return;
        }
        return;
      }

      if (state.cleanOutput || state.modal || state.contextMenu) return;
      if (isTextInput(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.repeat) return;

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
        const target = filterDeckInputs(state.project.inputs, state.deckFilter)[Number(key) - 1];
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

  return (
    <div className="app-shell">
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
      <Modals />
      <ContextMenu />
      <Toasts />
    </div>
  );
}
