import { useState } from 'react';
import { useStore } from '../state/store';
import { useStudioEngine } from '../engine/StudioEngine';
import { Circle, Play, Download, Trash2, Film } from 'lucide-react';
import { formatBytes, uid } from '../lib/utils';
import type { InputDef } from '../types';

export function ReplayPanel({ engine, modal = false, onClose }: { engine: ReturnType<typeof useStudioEngine>; modal?: boolean; onClose?: () => void }) {
  const clips = useStore((state) => state.clips);
  const recording = useStore((state) => state.recording);
  const removeClip = useStore((state) => state.removeClip);
  const [clipSeconds, setClipSeconds] = useState(8);
  const content = (
    <div className="replay-content">
      <div className="replay-controls">
        <div className="replay-arm">
          <span className={`record-light ${recording ? 'on' : ''}`} />
          <div>
            <strong>{recording ? 'Replay buffer armed' : 'Replay buffer idle'}</strong>
            <span>30 second rolling buffer • {recording ? 'Capturing Program' : 'Start recording to arm'}</span>
          </div>
        </div>
        <div className="replay-actions">
          <select value={clipSeconds} onChange={(event) => setClipSeconds(Number(event.target.value))} aria-label="Replay duration">
            <option value={5}>5 seconds</option>
            <option value={8}>8 seconds</option>
            <option value={10}>10 seconds</option>
            <option value={20}>20 seconds</option>
          </select>
          <button className="btn btn-accent" onClick={() => void engine.captureReplay(clipSeconds)}><Circle size={13} />Capture Replay</button>
        </div>
      </div>
      <div className="clip-list">
        {clips.length === 0 && <div className="empty-state compact">No replay clips yet. Capture a moment from the rolling buffer.</div>}
        {clips.map((clip) => (
          <article className="clip-card" key={clip.id}>
            <div className="clip-thumb"><Film size={18} /></div>
            <div className="clip-info">
              <strong>{clip.name}</strong>
              <span>{clip.duration.toFixed(1)}s • {formatBytes(clip.blob.size)}</span>
            </div>
            <div className="clip-actions">
              <button className="icon-btn" title="Play replay" onClick={() => {
                const input: InputDef = {
                  id: uid('replay'),
                  name: clip.name,
                  type: 'replay',
                  volume: 0.9,
                  muted: false,
                  solo: false,
                  hasAudio: false,
                  loop: false,
                  createdAt: Date.now(),
                };
                useStore.getState().addInput(input);
                import('../lib/media').then(({ attachMedia }) => attachMedia(input, clip.blob));
              }}><Play size={13} /></button>
              <button className="icon-btn" title="Download clip" onClick={() => {
                const a = document.createElement('a');
                const ownsUrl = !clip.url;
                a.href = clip.url ?? URL.createObjectURL(clip.blob);
                a.download = `${clip.name.replace(/\s+/g, '-').toLowerCase()}.webm`;
                a.click();
                if (ownsUrl) setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}><Download size={13} /></button>
              <button className="icon-btn" title="Delete clip" onClick={() => removeClip(clip.id)}><Trash2 size={13} /></button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
  if (!modal) return <section className="replay-panel-inline"><div className="replay-inline-title"><Film size={14} />Replay</div>{content}</section>;
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="modal replay-modal" role="dialog" aria-modal="true" aria-label="Replay clips" onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header"><div><p className="eyebrow">REPLAY</p><h2>Clips</h2></div><button className="icon-btn" onClick={onClose}>×</button></header>
        <div className="modal-body">{content}</div>
      </section>
    </div>
  );
}