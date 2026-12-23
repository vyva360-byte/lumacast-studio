import { useState } from 'react';
import { useStore } from '../state/store';
import { useStudioEngine } from '../engine/StudioEngine';
import { formatTimecode } from '../lib/utils';
import { Radio, CheckCircle2, AlertCircle, Square } from 'lucide-react';

export function StreamDialog({ engine, onClose }: { engine: ReturnType<typeof useStudioEngine>; onClose: () => void }) {
  const stream = useStore((state) => state.stream);
  const [endpoint, setEndpoint] = useState('https://');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      await engine.startWhip(endpoint, token);
    } catch (error) {
      useStore.getState().setStream({ status: 'error', error: error instanceof Error ? error.message : 'Could not start WHIP stream' });
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    try { await engine.stopWhip(); } finally { setBusy(false); }
  };
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <section className="modal stream-modal" role="dialog" aria-modal="true" aria-label="WHIP streaming" onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header"><div><p className="eyebrow">OUTPUT</p><h2>WHIP Streaming</h2></div><button className="icon-btn" onClick={onClose}>×</button></header>
        <div className="modal-body">
          <div className={`stream-state ${stream.status}`}>
            {stream.status === 'onair' ? <CheckCircle2 size={20} /> : stream.status === 'error' ? <AlertCircle size={20} /> : <Radio size={20} />}
            <div>
              <strong>{stream.status === 'onair' ? 'ON AIR' : stream.status === 'connecting' ? 'Connecting…' : stream.status === 'error' ? 'Connection error' : 'Offline'}</strong>
              <span>{stream.status === 'onair' ? `${formatTimecode((Date.now() - (stream.startedAt ?? Date.now())) / 1000)} • ${stream.bitrateKbps} kbps` : stream.error ?? 'WebRTC-HTTP ingestion protocol'}</span>
            </div>
          </div>
          <label className="field"><span>WHIP endpoint</span><input type="url" value={endpoint} onChange={(event) => setEndpoint(event.target.value)} placeholder="https://ingest.example.com/whip" spellCheck={false} /></label>
          <label className="field"><span>Bearer token (optional)</span><input type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder="Not saved with your project" autoComplete="off" /></label>
          <p className="hint">The token stays in memory only. LumaCast sends a WebRTC offer to your WHIP endpoint and waits for an SDP answer. The browser can only reach endpoints that permit CORS.</p>
          <div className="modal-actions">
            {stream.status === 'onair' || stream.status === 'connecting' ? (
              <button className="btn danger" disabled={busy} onClick={() => void stop()}><Square size={13} />Stop Stream</button>
            ) : (
              <button className="btn btn-accent" disabled={busy || endpoint === 'https://'} onClick={() => void start()}><Radio size={13} />{busy ? 'Connecting…' : 'Go Live'}</button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}