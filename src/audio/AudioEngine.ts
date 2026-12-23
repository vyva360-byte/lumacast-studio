export interface AudioLevel {
  left: number;
  right: number;
  peak: number;
}

interface Channel {
  id: string;
  gain: GainNode;
  analyser: AnalyserNode;
  source?: AudioNode;
  stream?: MediaStream;
  volume: number;
  muted: boolean;
  solo: boolean;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private masterDestination: MediaStreamAudioDestinationNode | null = null;
  private channels = new Map<string, Channel>();
  private mutedIds = new Set<string>();
  private soloIds = new Set<string>();

  ensure(): AudioContext {
    if (!this.ctx) {
      const Context = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Context) throw new Error('Web Audio is not available in this browser');
      this.ctx = new Context();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.82;
      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 256;
      this.master.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  private ensureChannel(id: string): Channel {
    const existing = this.channels.get(id);
    if (existing) return existing;
    const ctx = this.ensure();
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    gain.connect(analyser);
    analyser.connect(this.master!);
    const channel: Channel = { id, gain, analyser, volume: 1, muted: false, solo: false };
    this.channels.set(id, channel);
    this.applyGain(id);
    return channel;
  }

  attachElement(id: string, element: HTMLMediaElement): void {
    const ctx = this.ensure();
    const channel = this.ensureChannel(id);
    if (channel.source) return;
    const source = ctx.createMediaElementSource(element);
    source.connect(channel.gain);
    channel.source = source;
  }

  attachStream(id: string, stream: MediaStream): void {
    const ctx = this.ensure();
    const channel = this.ensureChannel(id);
    if (channel.stream === stream && channel.source) return;
    channel.stream = stream;
    const source = ctx.createMediaStreamSource(stream);
    source.connect(channel.gain);
    channel.source = source;
  }

  detach(id: string): void {
    const channel = this.channels.get(id);
    if (!channel) return;
    try { channel.source?.disconnect(); } catch { /* disconnected */ }
    try { channel.gain.disconnect(); } catch { /* disconnected */ }
    try { channel.analyser.disconnect(); } catch { /* disconnected */ }
    this.channels.delete(id);
    this.mutedIds.delete(id);
    this.soloIds.delete(id);
  }

  private applyGain(id: string): void {
    const channel = this.channels.get(id);
    if (!channel || !this.ctx) return;
    const soloActive = this.soloIds.size > 0;
    const audible = soloActive ? this.soloIds.has(id) : !this.mutedIds.has(id);
    const target = audible ? clampVolume(channel.volume) : 0;
    channel.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  setInputState(id: string, state: { volume: number; muted: boolean; solo: boolean }): void {
    const ctx = this.ensure();
    const channel = this.ensureChannel(id);
    channel.volume = clampVolume(state.volume);
    channel.muted = state.muted;
    channel.solo = state.solo;
    if (state.muted) this.mutedIds.add(id); else this.mutedIds.delete(id);
    if (state.solo) this.soloIds.add(id); else this.soloIds.delete(id);
    for (const channelId of this.channels.keys()) this.applyGain(channelId);
  }

  setMaster(volume: number): void {
    const ctx = this.ensure();
    this.master!.gain.setTargetAtTime(clampVolume(volume), ctx.currentTime, 0.015);
  }

  getLevel(id: string): AudioLevel {
    const channel = this.channels.get(id);
    if (!channel) return { left: 0, right: 0, peak: 0 };
    return readAnalyser(channel.analyser);
  }

  getMasterLevel(): AudioLevel {
    return this.masterAnalyser ? readAnalyser(this.masterAnalyser) : { left: 0, right: 0, peak: 0 };
  }

  streamDestination(): MediaStreamAudioDestinationNode {
    const ctx = this.ensure();
    if (!this.masterDestination) {
      this.masterDestination = ctx.createMediaStreamDestination();
      this.master!.connect(this.masterDestination);
    }
    return this.masterDestination;
  }

  getAudioTracks(): MediaStreamTrack[] {
    return this.streamDestination().stream.getAudioTracks();
  }

  suspend(): void {
    if (this.ctx?.state === 'running') this.ctx.suspend().catch(() => undefined);
  }
}

function clampVolume(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function readAnalyser(analyser: AnalyserNode): AudioLevel {
  const data = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(data);
  let sumSquares = 0;
  let peak = 0;
  for (const value of data) {
    const centered = (value - 128) / 128;
    sumSquares += centered * centered;
    peak = Math.max(peak, Math.abs(centered));
  }
  const rms = Math.sqrt(sumSquares / data.length);
  const scaled = Math.min(1, rms * 2.8);
  const left = scaled * 0.98;
  const right = scaled * (peak > rms ? 1 : 0.96);
  return { left, right, peak: Math.min(1, peak * 1.2) };
}

export const audioEngine = new AudioEngine();