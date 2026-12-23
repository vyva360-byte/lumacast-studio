import { useEffect, useRef } from 'react';
import { ExternalLink, Tv, X } from 'lucide-react';
import { engine } from '../engine/StudioEngine';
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    engine.addProgramDisplay(canvas);
    return () => engine.removeProgramDisplay(canvas);
  }, []);

  const program = project.inputs.find((i) => i.id === project.programId);
  const isLive = stream.status === 'live';
  const isRec = record.status === 'recording';

  return (
    <div className="clean-output" role="dialog" aria-modal="true" aria-label="Clean program output">
      <div className="clean-bar">
        <div className="clean-left">
          <BrandMark size={26} />
          <span className="clean-label">CLEAN PROGRAM OUTPUT</span>
          <span className="clean-sep" />
          <span className="clean-source">{ftb ? 'Fade to black' : program?.name ?? 'No source'}</span>
          {isLive && (
            <span className="clean-chip is-live">
              <span className="live-dot" />
              LIVE <LiveTimer startedAt={stream.startedAt} />
            </span>
          )}
          {isRec && (
            <span className="clean-chip is-rec">
              <span className="rec-dot" />
              REC <LiveTimer startedAt={record.startedAt} />
            </span>
          )}
        </div>
        <div className="clean-actions">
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
    </div>
  );
}

export function CleanOutput() {
  const cleanOutput = useStudio((s) => s.cleanOutput);
  if (!cleanOutput) return null;
  return <CleanOutputScreen />;
}
