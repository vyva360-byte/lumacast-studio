import {
  SILENT_GAIN,
  dbToGain,
  effectiveFaderGain,
  gateEnvelope,
  hasEligibleSolo,
  resolveAudioBuses,
  resolveChannelAudio,
  resolveMasterLimiter,
  rmsToDb,
} from '../lib/audio';
import { collectOnAirIds } from '../lib/utils';
import type { HeadphoneCue, InputDef, StudioState } from '../types';

type SourceSpec =
  | { kind: 'element'; el: HTMLMediaElement }
  | { kind: 'stream'; stream: MediaStream }
  | { kind: 'pad' }
  | { kind: 'empty' };

interface StereoMeterNodes {
  l: AnalyserNode;
  r: AnalyserNode;
  dataL: Float32Array<ArrayBuffer>;
  dataR: Float32Array<ArrayBuffer>;
}

interface ChannelEntry {
  id: string;
  spec: SourceSpec;
  sourceNode: AudioNode | null;
  trim: GainNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  preGate: AnalyserNode;
  preGateData: Float32Array<ArrayBuffer>;
  gate: GainNode;
  gateLevel: number;
  fader: GainNode;
  sendMaster: GainNode;
  sendA: GainNode;
  sendB: GainNode;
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

const TARGET_GAIN = SILENT_GAIN;
const GATE_TICK_MS = 25;
/** Gate gains below this value snap to zero. Smaller changes are skipped to avoid extra AudioParam updates. */
const GATE_STEP_EPSILON = 0.0001;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private limiterActive = true;
  private masterOut: GainNode | null = null;
  private busA: GainNode | null = null;
  private busB: GainNode | null = null;
  private headphone: GainNode | null = null;
  private masterMeter: StereoMeterNodes | null = null;
  private busAMeter: StereoMeterNodes | null = null;
  private busBMeter: StereoMeterNodes | null = null;
  private headphoneMeter: StereoMeterNodes | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private cue: HeadphoneCue = 'master';
  private cueNode: GainNode | null = null;
  private gateTimer: number | null = null;
  private lastGateTick = 0;
  private lastState: StudioState | null = null;
  /** When set, creator timeline fader gains replace the normal program channel gains. */
  private creatorMix: Map<string, number> | null = null;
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

    // Master feeds Record and Stream through the optional limiter. Bus A and Bus B are alternate
    // mixes. Headphone cue is the local listening output and selects one of the three buses.
    const master = this.makeStereoGain(ctx, 0.82);
    this.master = master;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = 0;
    limiter.knee.value = 0;
    limiter.ratio.value = 1;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.1;
    this.limiter = limiter;
    const masterOut = this.makeStereoGain(ctx, 1);
    this.masterOut = masterOut;
    master.connect(limiter);
    limiter.connect(masterOut);
    this.limiterActive = true;
    this.masterMeter = this.makeStereoMeter(ctx, masterOut);
    this.mediaDest = ctx.createMediaStreamDestination();
    masterOut.connect(this.mediaDest);

    this.busA = this.makeStereoGain(ctx, 0.82);
    this.busAMeter = this.makeStereoMeter(ctx, this.busA);
    this.busB = this.makeStereoGain(ctx, 0.82);
    this.busBMeter = this.makeStereoMeter(ctx, this.busB);

    this.headphone = this.makeStereoGain(ctx, 1);
    this.headphoneMeter = this.makeStereoMeter(ctx, this.headphone);
    this.headphone.connect(ctx.destination);
    this.cue = 'master';
    this.cueNode = null;
    this.updateCue('master');

    if (typeof window !== 'undefined' && this.gateTimer == null) {
      this.gateTimer = window.setInterval(() => this.processGates(), GATE_TICK_MS);
    }

    // Build any sources that were registered before a user gesture unlocked audio.
    for (const [id, pending] of this.pending) {
      this.createEntry(id, pending.spec, pending.input);
    }
    this.pending.clear();

    // Apply the stored mix (master, buses, headphone cue, channel FX) to a context created late.
    if (this.lastState) this.updateMix(this.lastState);

    return ctx;
  }

  private makeStereoGain(ctx: AudioContext, value: number): GainNode {
    const gain = ctx.createGain();
    gain.gain.value = value;
    // Explicit stereo keeps mono sources centred on both meter channels.
    gain.channelCount = 2;
    gain.channelCountMode = 'explicit';
    gain.channelInterpretation = 'speakers';
    return gain;
  }

  private makeAnalyser(ctx: AudioContext): AnalyserNode {
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    return analyser;
  }

  private makeStereoMeter(ctx: AudioContext, source: AudioNode): StereoMeterNodes {
    const splitter = ctx.createChannelSplitter(2);
    source.connect(splitter);
    const l = this.makeAnalyser(ctx);
    const r = this.makeAnalyser(ctx);
    splitter.connect(l, 0);
    splitter.connect(r, 1);
    return { l, r, dataL: new Float32Array(l.fftSize), dataR: new Float32Array(r.fftSize) };
  }

  private updateCue(cue: HeadphoneCue): void {
    const ctx = this.ctx;
    if (!ctx || !this.headphone) return;
    const next = cue === 'a' ? this.busA : cue === 'b' ? this.busB : this.masterOut;
    if (!next) return;
    if (this.cue === cue && this.cueNode === next) return;
    if (this.cueNode) {
      try {
        this.cueNode.disconnect(this.headphone);
      } catch {
        // The connection may already be gone.
      }
    }
    try {
      next.connect(this.headphone);
    } catch {
      // ignore
    }
    this.cue = cue;
    this.cueNode = next;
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
    // Detach the old entry without touching the mix; updateMix runs once after the new entry exists.
    this.detachEntry(input.id, false, false);
    this.ensure();
    if (this.ctx) {
      this.createEntry(input.id, spec, input);
    } else {
      this.pending.set(input.id, { input, spec });
    }
  }

  private createEntry(id: string, spec: SourceSpec, input?: InputDef): void {
    const ctx = this.ctx;
    const master = this.master;
    const busA = this.busA;
    const busB = this.busB;
    if (!ctx || !master || !busA || !busB || this.entries.has(id)) return;

    // Channel chain: source -> gain trim -> 3-band EQ -> compressor -> gate -> fader -> sends.
    const trim = ctx.createGain();
    trim.gain.value = 1;

    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 180;
    eqLow.gain.value = 0;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1000;
    eqMid.Q.value = 0.9;
    eqMid.gain.value = 0;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 6500;
    eqHigh.gain.value = 0;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.knee.value = 6;
    comp.ratio.value = 4;
    comp.attack.value = 0.006;
    comp.release.value = 0.18;

    const gate = ctx.createGain();
    gate.gain.value = 1;
    const preGate = this.makeAnalyser(ctx);

    // The fader carries volume, mute, solo and Follow Program, then feeds the three bus sends.
    const fader = this.makeStereoGain(ctx, TARGET_GAIN);
    const sendMaster = ctx.createGain();
    sendMaster.gain.value = 1;
    const sendA = ctx.createGain();
    sendA.gain.value = 0;
    const sendB = ctx.createGain();
    sendB.gain.value = 0;

    const splitter = ctx.createChannelSplitter(2);
    const analyserL = this.makeAnalyser(ctx);
    const analyserR = this.makeAnalyser(ctx);

    trim.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(comp);
    comp.connect(gate);
    comp.connect(preGate);
    gate.connect(fader);
    fader.connect(sendMaster);
    fader.connect(sendA);
    fader.connect(sendB);
    sendMaster.connect(master);
    sendA.connect(busA);
    sendB.connect(busB);
    fader.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    const oscillators: OscillatorNode[] = [];
    let sourceNode: AudioNode | null = null;

    try {
      if (spec.kind === 'element') {
        spec.el.volume = 1;
        sourceNode = ctx.createMediaElementSource(spec.el);
        sourceNode.connect(trim);
      } else if (spec.kind === 'stream') {
        if (spec.stream.getAudioTracks().length > 0) {
          sourceNode = ctx.createMediaStreamSource(spec.stream);
          sourceNode.connect(trim);
        }
      } else if (spec.kind === 'pad') {
        const bus = ctx.createGain();
        bus.gain.value = 0.34;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 760;
        filter.Q.value = 0.8;
        bus.connect(filter);
        filter.connect(trim);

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
      trim,
      eqLow,
      eqMid,
      eqHigh,
      comp,
      preGate,
      preGateData: new Float32Array(preGate.fftSize),
      gate,
      gateLevel: 1,
      fader,
      sendMaster,
      sendA,
      sendB,
      splitter,
      analyserL,
      analyserR,
      dataL: new Float32Array(analyserL.fftSize),
      dataR: new Float32Array(analyserR.fftSize),
      oscillators,
    };
    this.entries.set(id, entry);

    // Apply the current mix right away so a channel attached after an Undo, Redo or project open
    // starts with its saved gain, FX, routing and fader state instead of waiting for the next edit.
    if (this.lastState) {
      const state = this.lastState;
      const source = state.project.inputs.find((item) => item.id === id) ?? input;
      if (source) {
        const soloActive = this.soloActiveFor(state);
        this.applyChannelState(entry, source, state, ctx.currentTime, soloActive, collectOnAirIds(state.project));
      }
      // Recalculate the whole mix with the new entry present, so a re-attached channel that holds
      // an eligible solo closes the other channels again.
      this.updateMix(state);
    }
  }

  private detachEntry(id: string, removePending = true, recompute = true): void {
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
      const nodes: (AudioNode | null)[] = [
        entry.sourceNode,
        entry.trim,
        entry.eqLow,
        entry.eqMid,
        entry.eqHigh,
        entry.comp,
        entry.preGate,
        entry.gate,
        entry.fader,
        entry.sendMaster,
        entry.sendA,
        entry.sendB,
        entry.splitter,
        entry.analyserL,
        entry.analyserR,
      ];
      for (const node of nodes) {
        try {
          node?.disconnect();
        } catch {
          // Nodes may already be disconnected.
        }
      }
    } catch {
      // ignore
    }
    this.entries.delete(id);
    this.smooth.delete(id);
    // A detached channel can no longer hold solo, so recalculate the gain of every remaining
    // channel right away instead of waiting for the next project edit.
    if (recompute && this.ctx && this.lastState) this.updateMix(this.lastState);
  }

  detachInput(id: string): void {
    this.detachEntry(id);
  }

  clearInputs(): void {
    for (const id of [...this.entries.keys()]) this.detachEntry(id, false, false);
    this.pending.clear();
    this.smooth.clear();
    if (this.ctx && this.lastState) this.updateMix(this.lastState);
  }

  /**
   * A solo only counts when its channel is attached to a source, unmuted and (with Follow Program)
   * on the air. Muted or detached solos must not silence the rest of the mix.
   */
  private soloActiveFor(state: StudioState): boolean {
    const attached = (id: string) => {
      const entry = this.entries.get(id);
      return Boolean(entry && entry.sourceNode);
    };
    return hasEligibleSolo(state.project.inputs, {
      autoFollow: state.project.settings.autoFollow,
      onAir: collectOnAirIds(state.project),
      isAttached: attached,
    });
  }

  updateMix(state: StudioState): void {
    this.lastState = state;
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;

    const now = ctx.currentTime;
    const project = state.project;
    master.gain.setTargetAtTime(Math.max(TARGET_GAIN, project.settings.masterVolume), now, 0.025);
    this.applyLimiter(now);

    const buses = resolveAudioBuses(project.settings);
    this.busA?.gain.setTargetAtTime(Math.max(TARGET_GAIN, buses.aVolume), now, 0.025);
    this.busB?.gain.setTargetAtTime(Math.max(TARGET_GAIN, buses.bVolume), now, 0.025);
    this.headphone?.gain.setTargetAtTime(Math.max(TARGET_GAIN, buses.headphoneVolume), now, 0.025);
    this.updateCue(buses.headphoneCue);

    const channels = project.inputs.filter((i) => i.hasAudio);
    const soloActive = this.soloActiveFor(state);
    const onAir = collectOnAirIds(project);
    const creatorMix = this.creatorMix;

    for (const input of channels) {
      const entry = this.entries.get(input.id);
      if (!entry) continue;
      this.applyChannelState(entry, input, state, now, soloActive, onAir);
      if (creatorMix) {
        // Creator timeline playback owns the fader gain so a muted or soloed Program
        // source does not silence the timeline mix.
        entry.fader.gain.setTargetAtTime(Math.max(TARGET_GAIN, creatorMix.get(input.id) ?? 0), now, 0.02);
      }
    }

    for (const [id, entry] of this.entries) {
      if (!channels.some((c) => c.id === id)) {
        entry.fader.gain.setTargetAtTime(TARGET_GAIN, now, 0.03);
      }
    }
  }

  /**
   * Routes clip gains to channel faders for creator preview/export. Pass `null` to
   * restore the normal Program mix from the last store state.
   */
  setCreatorMix(gains: Map<string, number> | null): void {
    this.creatorMix = gains ? new Map(gains) : null;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const [id, entry] of this.entries) {
      const gain = gains ? Math.max(TARGET_GAIN, gains.get(id) ?? 0) : null;
      if (gain === null) continue;
      try {
        entry.fader.gain.cancelScheduledValues(now);
        entry.fader.gain.setValueAtTime(gain, now);
      } catch {
        entry.fader.gain.value = gain;
      }
    }
    if (!gains && this.lastState) this.updateMix(this.lastState);
  }

  /** Bypasses or enables the Master limiter before the Master meter, Record, Stream and cue. */
  private applyLimiter(now: number): void {
    const limiter = this.limiter;
    const master = this.master;
    const masterOut = this.masterOut;
    const state = this.lastState;
    if (!limiter || !master || !masterOut || !state) return;
    const cfg = resolveMasterLimiter(state.project.settings);
    if (cfg.enabled !== this.limiterActive) {
      // Hard bypass: Master feeds the output directly when the limiter is off.
      try {
        master.disconnect();
      } catch {
        // Already disconnected.
      }
      if (cfg.enabled) master.connect(limiter);
      else master.connect(masterOut);
      this.limiterActive = cfg.enabled;
    }
    if (cfg.enabled) {
      limiter.threshold.setTargetAtTime(cfg.threshold, now, 0.02);
      limiter.knee.setTargetAtTime(0, now, 0.02);
      limiter.ratio.setTargetAtTime(20, now, 0.02);
    } else {
      // Neutral settings while bypassed so the next enable starts clean.
      limiter.threshold.setTargetAtTime(0, now, 0.02);
      limiter.knee.setTargetAtTime(0, now, 0.02);
      limiter.ratio.setTargetAtTime(1, now, 0.02);
    }
  }

  /** Current gain reduction of the Master limiter in dB (0 or negative). */
  getLimiterReduction(): number {
    if (!this.ctx || this.ctx.state !== 'running' || !this.limiter || !this.limiterActive) return 0;
    const reduction = this.limiter.reduction;
    return Number.isFinite(reduction) ? reduction : 0;
  }

  /** Applies one channel's trim, EQ, dynamics, routing and fader gain to its Web Audio nodes. */
  private applyChannelState(
    entry: ChannelEntry,
    input: InputDef,
    state: StudioState,
    now: number,
    soloActive: boolean,
    onAir: { has(id: string): boolean },
  ): void {
    const cfg = resolveChannelAudio(input);
    entry.trim.gain.setTargetAtTime(dbToGain(cfg.gainDb), now, 0.02);
    entry.eqLow.gain.setTargetAtTime(cfg.eq.low, now, 0.02);
    entry.eqMid.gain.setTargetAtTime(cfg.eq.mid, now, 0.02);
    entry.eqHigh.gain.setTargetAtTime(cfg.eq.high, now, 0.02);

    if (cfg.compressor.enabled) {
      entry.comp.threshold.setTargetAtTime(cfg.compressor.threshold, now, 0.02);
      entry.comp.ratio.setTargetAtTime(cfg.compressor.ratio, now, 0.02);
      entry.comp.knee.setTargetAtTime(6, now, 0.02);
    } else {
      // Threshold 0 dB with ratio 1 leaves the signal effectively uncompressed.
      entry.comp.threshold.setTargetAtTime(0, now, 0.02);
      entry.comp.ratio.setTargetAtTime(1, now, 0.02);
      entry.comp.knee.setTargetAtTime(0, now, 0.02);
    }

    if (!cfg.gate.enabled && entry.gateLevel !== 1) {
      entry.gateLevel = 1;
      entry.gate.gain.setTargetAtTime(1, now, 0.01);
    }

    const gain = effectiveFaderGain({
      volume: input.volume,
      muted: input.muted,
      solo: input.solo,
      soloActive,
      autoFollow: state.project.settings.autoFollow,
      onAir: onAir.has(input.id),
    });
    entry.fader.gain.setTargetAtTime(gain, now, 0.03);
    entry.sendMaster.gain.setTargetAtTime(cfg.routing.master ? 1 : 0, now, 0.02);
    entry.sendA.gain.setTargetAtTime(cfg.routing.a ? 1 : 0, now, 0.02);
    entry.sendB.gain.setTargetAtTime(cfg.routing.b ? 1 : 0, now, 0.02);
  }

  private processGates(): void {
    const ctx = this.ctx;
    const state = this.lastState;
    // Use real elapsed time so a delayed timer does not stretch the gate release.
    const tickAt = performance.now();
    const dtMs = this.lastGateTick ? Math.min(250, Math.max(0, tickAt - this.lastGateTick)) : GATE_TICK_MS;
    this.lastGateTick = tickAt;
    if (!ctx || !state || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    for (const input of state.project.inputs) {
      if (!input.hasAudio) continue;
      const entry = this.entries.get(input.id);
      if (!entry) continue;
      const gate = resolveChannelAudio(input).gate;
      if (!gate.enabled) {
        if (entry.gateLevel !== 1) {
          entry.gateLevel = 1;
          entry.gate.gain.setTargetAtTime(1, now, 0.01);
        }
        continue;
      }
      const levelDb = rmsToDb(this.readRms(entry.preGate, entry.preGateData));
      const raw = gateEnvelope(entry.gateLevel, levelDb, gate, dtMs);
      // Snap a nearly closed gate to zero so the channel does not leak signal.
      const target = raw < GATE_STEP_EPSILON ? 0 : raw;
      if (Math.abs(target - entry.gateLevel) > 1e-5) {
        entry.gateLevel = target;
        entry.gate.gain.setTargetAtTime(target, now, 0.012);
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

  private readLevels(key: string, meter: StereoMeterNodes | null): { l: number; r: number; peak: number } {
    if (!this.ctx || this.ctx.state !== 'running' || !meter) return { l: 0, r: 0, peak: 0 };
    const rawL = this.shape(this.readRms(meter.l, meter.dataL));
    const rawR = this.shape(this.readRms(meter.r, meter.dataR));
    const now = performance.now();
    const prev = this.smooth.get(key) ?? { l: 0, r: 0, peak: 0, at: now };
    const dt = Math.min(0.2, Math.max(0.001, (now - prev.at) / 1000));
    const decay = Math.pow(0.12, dt);
    const l = Math.max(rawL, prev.l * decay);
    const r = Math.max(rawR, prev.r * decay);
    const peak = Math.max(Math.max(l, r), prev.peak - dt * 0.45);
    const next = { l, r, peak: Math.max(0, peak), at: now };
    this.smooth.set(key, next);
    return { l, r, peak: next.peak };
  }

  getInputLevels(id: string): { l: number; r: number; peak: number } {
    const entry = this.entries.get(id);
    if (!entry) return { l: 0, r: 0, peak: 0 };
    return this.readLevels(id, { l: entry.analyserL, r: entry.analyserR, dataL: entry.dataL, dataR: entry.dataR });
  }

  getMasterLevels(): { l: number; r: number; peak: number } {
    return this.readLevels('__master', this.masterMeter);
  }

  getBusLevels(bus: 'a' | 'b' | 'headphone'): { l: number; r: number; peak: number } {
    if (bus === 'a') return this.readLevels('__bus-a', this.busAMeter);
    if (bus === 'b') return this.readLevels('__bus-b', this.busBMeter);
    return this.readLevels('__headphone', this.headphoneMeter);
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
