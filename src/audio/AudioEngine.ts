import { collectOnAirIds } from '../lib/utils';
import type { InputDef, StudioState } from '../types';

type SourceSpec =
  | { kind: 'element'; el: HTMLMediaElement }
  | { kind: 'stream'; stream: MediaStream }
  | { kind: 'pad' }
  | { kind: 'empty' };

interface ChannelEntry {
  id: string;
  spec: SourceSpec;
  sourceNode: AudioNode | null;
  gain: GainNode;
  splitter: ChannelSplitterNode;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  dataL: Float32Array<ArrayBuffer>;
  dataR: Float32Array<ArrayBuffer>;
  oscillators: OscillatorNode[];
}

interface PendingInput {
  input: InputDef;
  spec: SourceSpec;
}

const TARGET_GAIN = 0.0001;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private masterMeterL: AnalyserNode | null = null;
  private masterMeterR: AnalyserNode | null = null;
  private masterDataL: Float32Array<ArrayBuffer> = new Float32Array(256);
  private masterDataR: Float32Array<ArrayBuffer> = new Float32Array(256);
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private pending = new Map<string, PendingInput>();
  private entries = new Map<string, ChannelEntry>();
  private freqScratch: Uint8Array<ArrayBuffer> | null = null;
  private smooth = new Map<string, { l: number; r: number; peak: number; at: number }>();
  private bound = false;

  get context(): AudioContext | null {
    return this.ctx;
  }

  bindGlobalUnlock(): void {
    if (this.bound || typeof window === 'undefined') return;
    this.bound = true;
    const unlock = () => void this.resume();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
  }

  async resume(): Promise<void> {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // The browser will unlock audio on the next gesture.
      }
    }
  }

  ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;

    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.8;
    // Explicit stereo keeps mono sources centred on both master meter channels.
    master.channelCount = 2;
    master.channelCountMode = 'explicit';
    master.channelInterpretation = 'speakers';
    this.master = master;

    const splitter = ctx.createChannelSplitter(2);
    master.connect(splitter);
    this.masterMeterL = this.makeAnalyser(ctx);
    this.masterMeterR = this.makeAnalyser(ctx);
    splitter.connect(this.masterMeterL, 0);
    splitter.connect(this.masterMeterR, 1);
    this.masterDataL = new Float32Array(this.masterMeterL.fftSize);
    this.masterDataR = new Float32Array(this.masterMeterR.fftSize);

    master.connect(ctx.destination);
    this.mediaDest = ctx.createMediaStreamDestination();
    master.connect(this.mediaDest);

    // Build any sources that were registered before a user gesture unlocked audio.
    for (const [id, pending] of this.pending) {
      this.createEntry(id, pending.spec);
    }
    this.pending.clear();

    return ctx;
  }

  private makeAnalyser(ctx: AudioContext): AnalyserNode {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    return analyser;
  }

  attachElement(input: InputDef, el: HTMLMediaElement): void {
    this.register(input, { kind: 'element', el });
  }

  attachStream(input: InputDef, stream: MediaStream): void {
    this.register(input, { kind: 'stream', stream });
  }

  attachEmpty(input: InputDef): void {
    this.register(input, { kind: 'empty' });
  }

  attachPad(input: InputDef): void {
    this.register(input, { kind: 'pad' });
  }

  private register(input: InputDef, spec: SourceSpec): void {
    this.detachEntry(input.id, false);
    this.ensure();
    if (this.ctx) {
      this.createEntry(input.id, spec);
    } else {
      this.pending.set(input.id, { input, spec });
    }
  }

  private createEntry(id: string, spec: SourceSpec): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this.entries.has(id)) return;

    const gain = ctx.createGain();
    gain.gain.value = TARGET_GAIN;
    // Up-mix mono microphones and the synth pad to stereo so both meters show the signal.
    gain.channelCount = 2;
    gain.channelCountMode = 'explicit';
    gain.channelInterpretation = 'speakers';
    gain.connect(master);
    const splitter = ctx.createChannelSplitter(2);
    gain.connect(splitter);
    const analyserL = this.makeAnalyser(ctx);
    const analyserR = this.makeAnalyser(ctx);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    const oscillators: OscillatorNode[] = [];
    let sourceNode: AudioNode | null = null;

    try {
      if (spec.kind === 'element') {
        spec.el.volume = 1;
        sourceNode = ctx.createMediaElementSource(spec.el);
        sourceNode.connect(gain);
      } else if (spec.kind === 'stream') {
        if (spec.stream.getAudioTracks().length > 0) {
          sourceNode = ctx.createMediaStreamSource(spec.stream);
          sourceNode.connect(gain);
        }
      } else if (spec.kind === 'pad') {
        const bus = ctx.createGain();
        bus.gain.value = 0.34;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 760;
        filter.Q.value = 0.8;
        bus.connect(filter);
        filter.connect(gain);

        const voices: { freq: number; type: OscillatorType; level: number; detune: number }[] = [
          { freq: 110, type: 'sine', level: 0.34, detune: -5 },
          { freq: 164.81, type: 'triangle', level: 0.2, detune: 4 },
          { freq: 220, type: 'sine', level: 0.16, detune: -3 },
          { freq: 277.18, type: 'sine', level: 0.08, detune: 6 },
          { freq: 329.63, type: 'triangle', level: 0.04, detune: -7 },
        ];
        for (const voice of voices) {
          const osc = ctx.createOscillator();
          osc.type = voice.type;
          osc.frequency.value = voice.freq;
          osc.detune.value = voice.detune;
          const vg = ctx.createGain();
          vg.gain.value = voice.level;
          osc.connect(vg);
          vg.connect(bus);
          osc.start();
          oscillators.push(osc);
        }

        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.11;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 240;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        const lfo2 = ctx.createOscillator();
        lfo2.frequency.value = 0.07;
        const lfo2Gain = ctx.createGain();
        lfo2Gain.gain.value = 0.1;
        lfo2.connect(lfo2Gain);
        lfo2Gain.connect(bus.gain);
        lfo.start();
        lfo2.start();
        oscillators.push(lfo, lfo2);
        sourceNode = bus;
      }
    } catch (err) {
      console.warn('Audio source could not be attached', id, err);
    }

    const entry: ChannelEntry = {
      id,
      spec,
      sourceNode,
      gain,
      splitter,
      analyserL,
      analyserR,
      dataL: new Float32Array(analyserL.fftSize),
      dataR: new Float32Array(analyserR.fftSize),
      oscillators,
    };
    this.entries.set(id, entry);
  }

  private detachEntry(id: string, removePending = true): void {
    if (removePending) this.pending.delete(id);
    const entry = this.entries.get(id);
    if (!entry) return;
    try {
      entry.oscillators.forEach((osc) => {
        try {
          osc.stop();
        } catch {
          // already stopped
        }
        osc.disconnect();
      });
      entry.sourceNode?.disconnect();
      entry.gain.disconnect();
      entry.splitter.disconnect();
      entry.analyserL.disconnect();
      entry.analyserR.disconnect();
    } catch {
      // Nodes may already be disconnected.
    }
    this.entries.delete(id);
    this.smooth.delete(id);
  }

  detachInput(id: string): void {
    this.detachEntry(id);
  }

  clearInputs(): void {
    for (const id of [...this.entries.keys()]) this.detachEntry(id, false);
    this.pending.clear();
    this.smooth.clear();
  }

  updateMix(state: StudioState): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const project = state.project;
    master.gain.setTargetAtTime(Math.max(0.0001, project.settings.masterVolume), now, 0.025);

    const channels = project.inputs.filter((i) => i.hasAudio);
    const soloActive = channels.some((i) => i.solo);
    const onAir = collectOnAirIds(project);

    for (const input of channels) {
      const entry = this.entries.get(input.id);
      if (!entry) continue;
      let gain = input.volume;
      if (soloActive) {
        if (!input.solo) gain = 0;
      } else if (input.muted) {
        gain = 0;
      }
      if (project.settings.autoFollow && !onAir.has(input.id)) gain = 0;
      entry.gain.gain.setTargetAtTime(Math.max(TARGET_GAIN, gain), now, 0.03);
    }

    for (const id of this.entries.keys()) {
      if (!channels.some((c) => c.id === id)) {
        const entry = this.entries.get(id);
        entry?.gain.gain.setTargetAtTime(TARGET_GAIN, now, 0.03);
      }
    }
  }

  private readRms(analyser: AnalyserNode, data: Float32Array<ArrayBuffer>): number {
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / data.length);
  }

  private shape(raw: number): number {
    return Math.min(1, Math.pow(Math.min(1, raw * 4.2), 0.62));
  }

  getInputLevels(id: string): { l: number; r: number; peak: number } {
    const entry = this.entries.get(id);
    if (!entry || !this.ctx || this.ctx.state !== 'running') return { l: 0, r: 0, peak: 0 };
    const rawL = this.shape(this.readRms(entry.analyserL, entry.dataL));
    const rawR = this.shape(this.readRms(entry.analyserR, entry.dataR));
    const now = performance.now();
    const prev = this.smooth.get(id) ?? { l: 0, r: 0, peak: 0, at: now };
    const dt = Math.min(0.2, Math.max(0.001, (now - prev.at) / 1000));
    const decay = Math.pow(0.12, dt);
    const l = Math.max(rawL, prev.l * decay);
    const r = Math.max(rawR, prev.r * decay);
    const peak = Math.max(Math.max(l, r), prev.peak - dt * 0.45);
    const next = { l, r, peak: Math.max(0, peak), at: now };
    this.smooth.set(id, next);
    return { l, r, peak: next.peak };
  }

  getMasterLevels(): { l: number; r: number; peak: number } {
    if (!this.ctx || this.ctx.state !== 'running' || !this.masterMeterL || !this.masterMeterR) {
      return { l: 0, r: 0, peak: 0 };
    }
    const rawL = this.shape(this.readRms(this.masterMeterL, this.masterDataL));
    const rawR = this.shape(this.readRms(this.masterMeterR, this.masterDataR));
    const now = performance.now();
    const prev = this.smooth.get('__master') ?? { l: 0, r: 0, peak: 0, at: now };
    const dt = Math.min(0.2, Math.max(0.001, (now - prev.at) / 1000));
    const decay = Math.pow(0.12, dt);
    const l = Math.max(rawL, prev.l * decay);
    const r = Math.max(rawR, prev.r * decay);
    const peak = Math.max(Math.max(l, r), prev.peak - dt * 0.45);
    const next = { l, r, peak: Math.max(0, peak), at: now };
    this.smooth.set('__master', next);
    return { l, r, peak: next.peak };
  }

  getSpectrum(id: string, bins: number): number[] {
    const entry = this.entries.get(id);
    const out = new Array<number>(bins).fill(0);
    if (!entry || !this.ctx || this.ctx.state !== 'running') return out;
    if (!this.freqScratch || this.freqScratch.length !== entry.analyserL.frequencyBinCount) {
      this.freqScratch = new Uint8Array(entry.analyserL.frequencyBinCount);
    }
    entry.analyserL.getByteFrequencyData(this.freqScratch);
    const usable = Math.floor(this.freqScratch.length * 0.72);
    for (let i = 0; i < bins; i++) {
      const idx = Math.min(usable - 1, Math.floor(Math.pow(i / bins, 1.45) * usable));
      out[i] = (this.freqScratch[idx] ?? 0) / 255;
    }
    return out;
  }

  getOutputStream(): MediaStream | null {
    this.ensure();
    return this.mediaDest?.stream ?? null;
  }
}

export const audioEngine = new AudioEngine();
