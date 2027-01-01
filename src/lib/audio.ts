import type {
  AudioBusSettings,
  ChannelAudio,
  ChannelGate,
  HeadphoneCue,
  InputDef,
  MasterLimiterSettings,
  ProjectSettings,
} from '../types';

/** Silent level used when a fader, mute, solo or Follow Program closes a channel. */
export const SILENT_GAIN = 0.0001;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function defaultChannelAudio(): ChannelAudio {
  return {
    gainDb: 0,
    eq: { low: 0, mid: 0, high: 0 },
    compressor: { enabled: false, threshold: -24, ratio: 4 },
    gate: { enabled: false, threshold: -45, releaseMs: 200 },
    routing: { master: true, a: false, b: false },
  };
}

export function defaultAudioBuses(): AudioBusSettings {
  return { aVolume: 0.82, bVolume: 0.82, headphoneVolume: 1, headphoneCue: 'master' };
}

export function defaultMasterLimiter(): MasterLimiterSettings {
  return { enabled: false, threshold: -6 };
}

const FALLBACK_CHANNEL_AUDIO: ChannelAudio = defaultChannelAudio();
const FALLBACK_AUDIO_BUSES: AudioBusSettings = defaultAudioBuses();
const FALLBACK_MASTER_LIMITER: MasterLimiterSettings = defaultMasterLimiter();

export function cloneChannelAudio(audio: ChannelAudio): ChannelAudio {
  return {
    gainDb: audio.gainDb,
    eq: { ...audio.eq },
    compressor: { ...audio.compressor },
    gate: { ...audio.gate },
    routing: { ...audio.routing },
  };
}

/** Reads the optional per-input mixer settings. A missing field means the channel is unchanged. */
export function normalizeChannelAudio(raw: unknown): ChannelAudio | undefined {
  if (!isRecord(raw)) return undefined;
  const eq = isRecord(raw.eq) ? raw.eq : {};
  const comp = isRecord(raw.compressor) ? raw.compressor : {};
  const gate = isRecord(raw.gate) ? raw.gate : {};
  const routing = isRecord(raw.routing) ? raw.routing : {};
  return {
    gainDb: round2(clampNumber(raw.gainDb, 0, -24, 24)),
    eq: {
      low: round2(clampNumber(eq.low, 0, -15, 15)),
      mid: round2(clampNumber(eq.mid, 0, -15, 15)),
      high: round2(clampNumber(eq.high, 0, -15, 15)),
    },
    compressor: {
      enabled: readBool(comp.enabled, false),
      threshold: round2(clampNumber(comp.threshold, -24, -60, 0)),
      ratio: round2(clampNumber(comp.ratio, 4, 1, 20)),
    },
    gate: {
      enabled: readBool(gate.enabled, false),
      threshold: round2(clampNumber(gate.threshold, -45, -70, 0)),
      releaseMs: Math.round(clampNumber(gate.releaseMs, 200, 20, 1000)),
    },
    routing: {
      master: readBool(routing.master, true),
      a: readBool(routing.a, false),
      b: readBool(routing.b, false),
    },
  };
}

export function resolveChannelAudio(input: Pick<InputDef, 'audio'>): ChannelAudio {
  return input.audio ?? FALLBACK_CHANNEL_AUDIO;
}

/** Reads the optional bus and headphone settings from the project settings. */
export function normalizeAudioBuses(raw: unknown): AudioBusSettings | undefined {
  if (!isRecord(raw)) return undefined;
  const cue: HeadphoneCue = raw.headphoneCue === 'a' || raw.headphoneCue === 'b' || raw.headphoneCue === 'master' ? raw.headphoneCue : 'master';
  return {
    aVolume: round2(clampNumber(raw.aVolume, 0.82, 0, 1)),
    bVolume: round2(clampNumber(raw.bVolume, 0.82, 0, 1)),
    headphoneVolume: round2(clampNumber(raw.headphoneVolume, 1, 0, 1)),
    headphoneCue: cue,
  };
}

export function resolveAudioBuses(settings: Pick<ProjectSettings, 'audioBuses'> | undefined): AudioBusSettings {
  return settings?.audioBuses ?? FALLBACK_AUDIO_BUSES;
}

/** Reads the optional Master limiter settings. A missing field means the limiter is off at -6 dB. */
export function normalizeMasterLimiter(raw: unknown): MasterLimiterSettings | undefined {
  if (!isRecord(raw)) return undefined;
  return {
    enabled: readBool(raw.enabled, false),
    threshold: round2(clampNumber(raw.threshold, -6, -36, 0)),
  };
}

export function resolveMasterLimiter(settings: Pick<ProjectSettings, 'masterLimiter'> | undefined): MasterLimiterSettings {
  return settings?.masterLimiter ?? FALLBACK_MASTER_LIMITER;
}

/** True when a limiter setting matches the off/-6 dB default and can be omitted from saved files. */
export function isDefaultMasterLimiter(limiter: MasterLimiterSettings | undefined): boolean {
  if (!limiter) return true;
  const defaults = defaultMasterLimiter();
  return limiter.enabled === defaults.enabled && limiter.threshold === defaults.threshold;
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function rmsToDb(rms: number): number {
  return 20 * Math.log10(Math.max(rms, 0.000001));
}

/** Attack time of the channel gate in milliseconds. */
export const GATE_ATTACK_MS = 4;

/**
 * One step of the noise-gate envelope. The gate opens in a few milliseconds when the level
 * reaches the threshold and fades closed with the configured release time when it falls below.
 */
export function gateEnvelope(current: number, levelDb: number, gate: ChannelGate, dtMs: number): number {
  const cur = clampNumber(current, 1, 0, 1);
  if (!gate.enabled) return 1;
  const dt = Math.max(0, dtMs);
  const threshold = clampNumber(gate.threshold, -45, -70, 0);
  const releaseMs = clampNumber(gate.releaseMs, 200, 20, 1000);
  const open = levelDb >= threshold;
  const tau = open ? GATE_ATTACK_MS : releaseMs;
  const coef = 1 - Math.exp(-dt / tau);
  const target = open ? 1 : 0;
  return Math.min(1, Math.max(0, cur + (target - cur) * coef));
}

export interface SoloCheckOptions {
  autoFollow: boolean;
  onAir: { has(id: string): boolean };
  /** Channels with an attached audio source. A detached or unloaded channel never holds solo. */
  isAttached?: (id: string) => boolean;
}

/**
 * True when a soloed channel can be heard on its own: it has audio, is not muted and passes
 * Follow Program. A muted or off-Program solo button must not close the rest of the mix.
 */
export function isSoloEligible(
  input: Pick<InputDef, 'hasAudio' | 'muted' | 'solo'>,
  autoFollow: boolean,
  onAir: boolean,
): boolean {
  return Boolean(input.solo) && input.hasAudio && !input.muted && (!autoFollow || onAir);
}

/** True when at least one soloed channel is eligible to be heard. */
export function hasEligibleSolo(inputs: readonly InputDef[], options: SoloCheckOptions): boolean {
  const isAttached = options.isAttached ?? (() => true);
  return inputs.some(
    (input) => isAttached(input.id) && isSoloEligible(input, options.autoFollow, options.onAir.has(input.id)),
  );
}

/** Effective channel fader gain after mute, solo and Follow Program. Applies to every bus send. */
export function effectiveFaderGain(opts: {
  volume: number;
  muted: boolean;
  solo?: boolean;
  soloActive: boolean;
  autoFollow: boolean;
  onAir: boolean;
}): number {
  let gain = clampNumber(opts.volume, 1, 0, 1);
  // Mute always wins, even on a soloed channel. Solo only closes the channels that are not soloed.
  if (opts.muted) gain = 0;
  else if (opts.soloActive && !opts.solo) gain = 0;
  // Follow Program closes a soloed channel that is off the air.
  if (opts.autoFollow && !opts.onAir) gain = 0;
  return Math.max(SILENT_GAIN, gain);
}

export function hasChannelProcessing(audio: ChannelAudio): boolean {
  return (
    audio.gainDb !== 0 ||
    audio.eq.low !== 0 ||
    audio.eq.mid !== 0 ||
    audio.eq.high !== 0 ||
    audio.compressor.enabled ||
    audio.gate.enabled
  );
}

