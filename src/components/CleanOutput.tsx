import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Maximize2, Minimize2, Tv, X } from 'lucide-react';
import { engine } from '../engine/StudioEngine';
import { isElementFullscreen, toggleElementFullscreen } from '../lib/fullscreen';
import { popOutOutput } from '../state/actions';
import { useStudio } from '../state/store';
import { BrandMark } from './Brand';
import { LiveTimer } from './ui';

function CleanOutputScreen() {
  const project = useStudio((s) => s.project);
  const record = useStudio((s) => s.record);
  const stream = useStudio((s) => s.stream);
  const ftb = useStudio((s) => s.ftb);
  const toggleCleanOutput = useStudio((s) => s.toggleCleanOutput);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    engine.addProgramDisplay(canvas);
    return () => engine.removeProgramDisplay(canvas);
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(isElementFullscreen(rootRef.current));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const handleFullscreen = async () => {
    const ok = await toggleElementFullscreen(rootRef.current);
    if (!ok) useStudio.getState().pushToast('Fullscreen was blocked by the browser.', 'warn');
  };

  const program = project.inputs.find((i) => i.id === project.programId);
  const isLive = stream.status === 'live';
  const isRec = record.status === 'recording';
  const recPaused = isRec && record.paused;

  return (
    <div ref={rootRef} className="clean-output" role="dialog" aria-modal="true" aria-label="Clean program output">
      <div className="clean-bar">
        <div className="clean-left">
          <BrandMark size={26} />
          <span className="clean-label">CLEAN PROGRAM OUTPUT</span>
          <span className="clean-sep" />
          <span className="clean-source">{ftb ? 'Fade to black' : program?.name ?? 'No source'}</span>
          {isLive && (
            <span className="clean-chip is-live">
              <span className="live-dot" /> LIVE <LiveTimer startedAt={stream.startedAt} />
            </span>
          )}
          {isRec && (
            <span className="clean-chip is-rec">
              <span className="rec-dot" /> {recPaused ? 'PAUSED' : 'REC'}{' '}
              <LiveTimer startedAt={record.startedAt} pausedAt={recPaused ? record.pausedAt : null} />
            </span>
          )}
        </div>
        <div className="clean-actions">
          <button
            type="button"
            className="clean-btn"
            onClick={() => void handleFullscreen()}
            title={fullscreen ? 'Exit fullscreen' : 'Show the clean output fullscreen'}
            aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          </button>
          <button type="button" className="clean-btn" onClick={popOutOutput} title="Open the output in a separate browser window">
            <ExternalLink size={15} />
            Pop out
          </button>
          <button type="button" className="clean-btn is-primary" onClick={toggleCleanOutput}>
            <X size={16} />
            Exit <kbd className="kbd kbd-dark">Esc</kbd>
          </button>
        </div>
      </div>
      <div className="clean-stage">
        <canvas ref={canvasRef} className="clean-canvas" />
      </div>
      <div className="clean-foot">
        <span>
          <Tv size={13} /> Program output · {project.settings.width}×{project.settings.height} @ {project.settings.fps} fps
        </span>
        <span>Pop-out window is visual only. Audio stays in the main studio.</span>
      </div>
      <button type="button" className="clean-fs-exit" onClick={() => void handleFullscreen()} aria-label="Exit fullscreen" title="Exit fullscreen">
        <Minimize2 size={15} /> Exit fullscreen
      </button>
    </div>
  );
}

export function CleanOutput() {
  const cleanOutput = useStudio((s) => s.cleanOutput);
  if (!cleanOutput) return null;
  return <CleanOutputScreen />;
}
