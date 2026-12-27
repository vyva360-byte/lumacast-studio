import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, LayoutGrid, X } from 'lucide-react';
import { engine } from '../engine/StudioEngine';
import { multiviewGrid } from '../lib/multiview';
import { popOutMultiview } from '../lib/popouts';
import { useStudio } from '../state/store';
import { BrandMark } from './Brand';
import { LiveTimer } from './ui';

function MultiviewScreen() {
  const project = useStudio((s) => s.project);
  const record = useStudio((s) => s.record);
  const stream = useStudio((s) => s.stream);
  const toggleMultiview = useStudio((s) => s.toggleMultiview);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const grid = multiviewGrid(project.inputs.length);
  const [page, setPage] = useState(0);
  const currentPage = grid.pages > 1 ? ((page % grid.pages) + grid.pages) % grid.pages : 0;

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    if (grid.pages <= 1 && page !== 0) setPage(0);
  }, [grid.pages, page]);

  // Auto-advance restarts after a manual page change so a click is never undone right away.
  useEffect(() => {
    if (grid.pages <= 1) return;
    const id = window.setTimeout(() => setPage((currentPage + 1) % grid.pages), 9000);
    return () => window.clearTimeout(id);
  }, [grid.pages, currentPage]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    let last = 0;
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      if (ts - last < 180) return;
      last = ts;
      engine.renderMultiview(canvas, currentPage);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [currentPage]);

  const isLive = stream.status === 'live';
  const isRec = record.status === 'recording';

  return (
    <div ref={dialogRef} tabIndex={-1} className="clean-output multiview-view" role="dialog" aria-modal="true" aria-label="Multiview">
      <div className="clean-bar">
        <div className="clean-left">
          <BrandMark size={26} />
          <span className="clean-label">MULTIVIEW</span>
          <span className="clean-sep" />
          <span className="clean-source">
            {project.inputs.length} {project.inputs.length === 1 ? 'input' : 'inputs'}
          </span>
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
          <span className="mv-legend" aria-hidden="true">
            <span className="mv-legend-item">
              <i className="mv-legend-swatch is-pgm" /> PGM
            </span>
            <span className="mv-legend-item">
              <i className="mv-legend-swatch is-pvw" /> PVW
            </span>
            <span className="mv-legend-item">
              <i className="mv-legend-swatch is-ovr" /> OVR
            </span>
          </span>
        </div>
        <div className="clean-actions">
          {grid.pages > 1 && (
            <div className="mv-page-nav" role="group" aria-label="Multiview pages">
              <button
                type="button"
                className="clean-btn mv-page-btn"
                onClick={() => setPage((value) => (value - 1 + grid.pages) % grid.pages)}
                aria-label="Previous multiview page"
                title="Previous page"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="mv-page-label mono">
                {currentPage + 1} / {grid.pages}
              </span>
              <button
                type="button"
                className="clean-btn mv-page-btn"
                onClick={() => setPage((value) => (value + 1) % grid.pages)}
                aria-label="Next multiview page"
                title="Next page"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}
          <button type="button" className="clean-btn" onClick={popOutMultiview} title="Open the multiview in a separate browser window">
            <ExternalLink size={15} />
            Pop out
          </button>
          <button type="button" className="clean-btn is-primary" onClick={toggleMultiview}>
            <X size={16} />
            Exit <kbd className="kbd kbd-dark">Esc</kbd>
          </button>
        </div>
      </div>
      <div className="clean-stage">
        <canvas ref={canvasRef} className="clean-canvas multiview-canvas" aria-label="Multiview grid" />
      </div>
      <div className="clean-foot">
        <span>
          <LayoutGrid size={13} /> Inputs in deck order · up to 16 per page · pages change every 9 seconds
        </span>
        <span>PGM green, PVW amber, active overlays lime. Pop-out window updates live.</span>
      </div>
    </div>
  );
}

export function Multiview() {
  const multiviewOpen = useStudio((s) => s.multiviewOpen);
  if (!multiviewOpen) return null;
  return <MultiviewScreen />;
}
