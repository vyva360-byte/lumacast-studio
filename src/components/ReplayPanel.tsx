import { useEffect, useState } from 'react';
import { Play, Plus, Radio, Repeat, Square, Timer, X } from 'lucide-react';
import { engine } from '../engine/StudioEngine';
import {
  clearReplayMarks,
  createReplayEvent,
  markReplayIn,
  markReplayOut,
  queueReplayEvent,
  takeReplayEventLive,
  toggleReplayArm,
} from '../state/actions';
import { useStudio } from '../state/store';

function formatMark(t: number | null): string {
  if (t == null) return '—';
  const s = Math.max(0, t);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

export function ReplayPanel() {
  const replay = useStudio((s) => s.replay);
  const inputs = useStudio((s) => s.project.inputs);
  const previewId = useStudio((s) => s.project.previewId);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((v) => v + 1), 150);
    return () => window.clearInterval(id);
  }, []);

  const status = engine.getReplayStatus();
  const now = engine.nowSeconds();
  const span = status.armed && status.oldest != null && status.newest != null ? Math.max(0, status.newest - status.oldest) : 0;
  const fillPct = Math.min(100, (span / status.maxAge) * 100);
  const markInAge = replay.markIn != null ? Math.max(0, now - replay.markIn) : null;
  const markOutAge = replay.markOut != null && replay.markIn != null ? Math.max(0, replay.markOut - replay.markIn) : null;
  const armed = replay.armed;

  return (
    <div className="replay-pane">
      <div className="replay-hero panel-inset">
        <div className="replay-hero-top">
          <div className="replay-hero-title">
            <span className="replay-icon">
              <Repeat size={17} />
            </span>
            <div>
              <span className="panel-eyebrow">INSTANT REPLAY</span>
              <strong>{armed ? 'Rolling buffer armed' : 'Buffer is off'}</strong>
            </div>
          </div>
          <button type="button" className={`btn btn-sm ${armed ? 'btn-rec-soft' : 'btn-accent'}`} onClick={toggleReplayArm}>
            {armed ? <Square size={13} fill="currentColor" /> : <Radio size={14} />}
            {armed ? 'Disarm' : 'Arm buffer'}
          </button>
        </div>
        <div className="replay-buffer">
          <div className="replay-buffer-bar" aria-hidden="true">
            <div className="replay-buffer-fill" style={{ width: `${fillPct}%` }} />
            {armed && <div className="replay-buffer-head" style={{ left: `${fillPct}%` }} />}
          </div>
          <div className="replay-buffer-meta">
            <span>{armed ? (span > 0 ? `${span.toFixed(1)}s buffered` : 'Warming up…') : 'Last 30 seconds of Program'}</span>
            <span className="mono">{status.frameCount} frames · 10 fps</span>
          </div>
        </div>
        <p className="replay-note">
          {armed
            ? 'The buffer keeps recording the Program output continuously. Only the most recent 30 seconds are kept.'
            : 'Arm the rolling buffer to capture the Program feed. Clips created from it are video-only and last for this session.'}
        </p>
      </div>

      {armed && (
        <section className="insp-card">
          <div className="insp-card-head">
            <span className="panel-eyebrow">MARK AN EVENT</span>
            {replay.markIn != null && (
              <button type="button" className="text-btn tiny" onClick={clearReplayMarks}>
                <X size={11} /> Clear
              </button>
            )}
          </div>
          <div className="mark-grid">
            <button type="button" className={`mark-btn ${replay.markIn != null ? 'is-set' : ''}`} onClick={markReplayIn}>
              <span className="mark-label">Mark in</span>
              <span className="mark-value mono">{markInAge != null ? `−${markInAge.toFixed(1)}s` : 'Set in point'}</span>
            </button>
            <button type="button" className={`mark-btn ${replay.markOut != null ? 'is-set' : ''}`} onClick={markReplayOut}>
              <span className="mark-label">Mark out</span>
              <span className="mark-value mono">{markOutAge != null ? `${markOutAge.toFixed(1)}s clip` : markInAge != null ? 'Set out point' : 'Set in, then out'}</span>
            </button>
          </div>
          <div className="mark-span">
            <span className="mono">IN {formatMark(replay.markIn != null ? now - replay.markIn : null)}</span>
            <span className="mark-arrow">→</span>
            <span className="mono">OUT {formatMark(replay.markOut != null ? now - replay.markOut : null)}</span>
          </div>
          <button type="button" className="btn btn-accent btn-block" onClick={() => createReplayEvent()} disabled={status.frameCount < 2}>
            <Plus size={15} /> Create replay clip
          </button>
          <div className="preset-row">
            <span className="preset-label">Instant presets</span>
            <div className="preset-buttons">
              {[5, 10, 20].map((seconds) => (
                <button key={seconds} type="button" className="btn btn-ghost btn-sm" onClick={() => createReplayEvent(seconds)} disabled={status.frameCount < 2 || span < 0.5}>
                  Last {seconds}s
                </button>
              ))}
            </div>
          </div>
          <p className="hint-text">Create a clip from your marks, or grab the end of the buffer instantly with a preset. New clips appear below and in the Input deck.</p>
        </section>
      )}

      <div className="replay-list-head">
        <span className="panel-eyebrow">REPLAY EVENTS</span>
        <span className="mixer-count">{replay.clips.length} ready</span>
      </div>

      {replay.clips.length === 0 ? (
        <div className="replay-empty">
          <span className="mixer-empty-icon">
            <Timer size={19} />
          </span>
          <strong>No replay events yet</strong>
          <p>{armed ? 'Mark an in and out point, or use a preset above to cut your first replay.' : 'Arm the buffer above, let it run for a few seconds, then cut a replay clip.'}</p>
        </div>
      ) : (
        <div className="replay-events">
          {replay.clips.map((clip) => {
            const input = inputs.find((item) => item.replayClipId === clip.id);
            const available = Boolean(input);
            const queued = input?.id === previewId;
            return (
              <div key={clip.id} className={`replay-event ${queued ? 'is-queued' : ''}`}>
                <div className="replay-event-main">
                  <span className="replay-event-icon">
                    <Repeat size={14} />
                  </span>
                  <div className="replay-event-copy">
                    <strong>{clip.name}</strong>
                    <span className="mono">
                      {clip.duration.toFixed(1)}s · {input?.replaySpeed ?? clip.speed}× · video only
                    </span>
                  </div>
                </div>
                <div className="replay-event-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => queueReplayEvent(clip.id)} disabled={!available}>
                    {queued ? 'Queued' : 'Queue'}
                  </button>
                  <button type="button" className="btn btn-accent btn-sm" onClick={() => takeReplayEventLive(clip.id)} disabled={!available}>
                    <Play size={12} fill="currentColor" /> Take live
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
