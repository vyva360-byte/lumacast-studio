import { useEffect, useState } from 'react';
import { Cast, Keyboard, LayoutGrid, ListVideo, LoaderCircle, Pause, Play, Plus, Tv, Wifi } from 'lucide-react';
import { openOutput2Window } from '../lib/popouts';
import { toggleRecording, toggleRecordingPause } from '../state/actions';
import { useStudio } from '../state/store';
import { LiveTimer } from './ui';

function useClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now.toLocaleTimeString('en-GB', { hour12: false });
}

export function Footer() {
  const record = useStudio((s) => s.record);
  const stream = useStudio((s) => s.stream);
  const cleanOutput = useStudio((s) => s.cleanOutput);
  const multiviewOpen = useStudio((s) => s.multiviewOpen);
  const ftb = useStudio((s) => s.ftb);
  const openModal = useStudio((s) => s.openModal);
  const toggleCleanOutput = useStudio((s) => s.toggleCleanOutput);
  const toggleMultiview = useStudio((s) => s.toggleMultiview);
  const clock = useClock();

  const recording = record.status === 'recording';
  const recPaused = recording && record.paused;
  const live = stream.status === 'live';
  const connecting = stream.status === 'connecting';

  let statusLabel = 'READY';
  let statusClass = 'is-ready';
  if (recording) {
    statusLabel = recPaused ? 'PAUSED' : 'RECORDING';
    statusClass = 'is-recording';
  } else if (live) {
    statusLabel = 'ON AIR';
    statusClass = 'is-live';
  } else if (connecting) {
    statusLabel = 'CONNECTING';
    statusClass = 'is-connecting';
  } else if (ftb) {
    statusLabel = 'FADE TO BLACK';
    statusClass = 'is-ftb';
  }

  return (
    <footer className="app-footer">
      <div className="footer-group">
        <button type="button" className="btn btn-accent footer-add" onClick={() => openModal('add-input')}>
          <Plus size={16} strokeWidth={2.6} />
          Add Input
        </button>
        <span className="footer-sep" aria-hidden="true" />

        <div className="rec-group">
          <button
            type="button"
            className={`footer-action rec-action ${recording ? 'is-recording' : ''}`}
            onClick={toggleRecording}
            title={recording ? 'Stop recording (R)' : 'Start recording Program (R)'}
          >
            <span className="rec-dot" />
            {recording ? (
              <>
                <LiveTimer startedAt={record.startedAt} pausedAt={recPaused ? record.pausedAt : null} />
                <span>Stop</span>
              </>
            ) : (
              <span>Record</span>
            )}
          </button>
          {recording && (
            <button
              type="button"
              className="rec-pause"
              onClick={toggleRecordingPause}
              title={recPaused ? 'Resume recording' : 'Pause recording'}
              aria-label={recPaused ? 'Resume recording' : 'Pause recording'}
              aria-pressed={recPaused}
            >
              {recPaused ? <Play size={14} /> : <Pause size={14} />}
            </button>
          )}
          <button
            type="button"
            className="rec-caret"
            onClick={() => openModal('recordings')}
            title="Open recordings library"
            aria-label="Open recordings library"
          >
            <ListVideo size={15} />
          </button>
        </div>

        <button
          type="button"
          className={`footer-action stream-action ${live ? 'is-live' : ''} ${connecting ? 'is-connecting' : ''}`}
          onClick={() => openModal('stream')}
          title="Stream setup (WHIP over WebRTC)"
        >
          {connecting ? <LoaderCircle size={15} className="spin" /> : <Wifi size={15} />}
          {live ? (
            <>
              <span className="live-dot" />
              <LiveTimer startedAt={stream.startedAt} />
              <span>LIVE</span>
            </>
          ) : connecting ? (
            <span>Connecting…</span>
          ) : (
            <span>Stream</span>
          )}
        </button>

        <button
          type="button"
          className={`footer-action ${cleanOutput ? 'is-active' : ''}`}
          onClick={toggleCleanOutput}
          title="Open clean output view"
        >
          <Tv size={15} />
          <span>Output</span>
        </button>

        <button
          type="button"
          className={`footer-action ${multiviewOpen ? 'is-active' : ''}`}
          onClick={toggleMultiview}
          title="Open the multiview grid"
          aria-pressed={multiviewOpen}
        >
          <LayoutGrid size={15} />
          <span>Multiview</span>
        </button>

        <button
          type="button"
          className="footer-action"
          onClick={openOutput2Window}
          title="Open the extra Output 2 window"
        >
          <Cast size={15} />
          <span>Output 2</span>
        </button>
      </div>

      <div className="footer-right">
        <div className={`footer-status ${statusClass}`}>
          <span className={`status-dot ${statusClass}`} />
          <span>{statusLabel}</span>
        </div>
        <span className="footer-clock tabular">{clock}</span>
        <button type="button" className="footer-icon" onClick={() => openModal('shortcuts')} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">
          <Keyboard size={15} />
        </button>
      </div>
    </footer>
  );
}
