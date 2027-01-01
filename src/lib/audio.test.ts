import { describe, expect, it } from 'vitest';
import {
  GATE_ATTACK_MS,
  SILENT_GAIN,
  cloneChannelAudio,
  dbToGain,
  defaultAudioBuses,
  defaultChannelAudio,
  defaultMasterLimiter,
  effectiveFaderGain,
  gateEnvelope,
  hasChannelProcessing,
  hasEligibleSolo,
  isSoloEligible,
  isDefaultMasterLimiter,
  normalizeAudioBuses,
  normalizeChannelAudio,
  normalizeMasterLimiter,
  resolveAudioBuses,
  resolveChannelAudio,
  resolveMasterLimiter,
  rmsToDb,
} from './audio';
import type { ChannelAudio, InputDef } from '../types';

describe('channel audio defaults and normalization', () => {
  it('uses neutral defaults when a channel has no audio field', () => {
    expect(resolveChannelAudio({})).toEqual(defaultChannelAudio());
    expect(resolveChannelAudio({ audio: undefined })).toEqual({
      gainDb: 0,
      eq: { low: 0, mid: 0, high: 0 },
      compressor: { enabled: false, threshold: -24, ratio: 4 },
      gate: { enabled: false, threshold: -45, releaseMs: 200 },
      routing: { master: true, a: false, b: false },
    });
    expect(resolveChannelAudio({}).routing).toEqual({ master: true, a: false, b: false });
    expect(hasChannelProcessing(resolveChannelAudio({}))).toBe(false);
  });

  it('ignores missing or malformed audio fields', () => {
    expect(normalizeChannelAudio(undefined)).toBeUndefined();
    expect(normalizeChannelAudio(null)).toBeUndefined();
    expect(normalizeChannelAudio(42)).toBeUndefined();
    expect(normalizeChannelAudio('loud')).toBeUndefined();
    expect(normalizeChannelAudio([])).toBeUndefined();
  });

  it('fills missing parts, clamps out-of-range values and rounds to 2 decimals', () => {
    const audio = normalizeChannelAudio({
      gainDb: 99,
      eq: { low: -40, mid: 20, high: 2.345 },
      compressor: { enabled: true, threshold: -120, ratio: 500 },
      gate: { enabled: 'yes', threshold: 12, releaseMs: 99999 },
      routing: { master: false, a: 'yes', b: true },
    });
    expect(audio).toEqual({
      gainDb: 24,
      eq: { low: -15, mid: 15, high: 2.35 },
      compressor: { enabled: true, threshold: -60, ratio: 20 },
      gate: { enabled: false, threshold: 0, releaseMs: 1000 },
      routing: { master: false, a: false, b: true },
    });

    const low = normalizeChannelAudio({
      gainDb: -99,
      eq: { low: 0.126, mid: -0.004, high: 1 },
      compressor: { threshold: 'loud', ratio: -3 },
      gate: { threshold: -120, releaseMs: 1 },
      routing: {},
    });
    expect(low).toEqual({
      gainDb: -24,
      eq: { low: 0.13, mid: -0, high: 1 },
      compressor: { enabled: false, threshold: -24, ratio: 1 },
      gate: { enabled: false, threshold: -70, releaseMs: 20 },
      routing: { master: true, a: false, b: false },
    });
  });

  it('round-trips a full channel audio object through clone and normalize', () => {
    const audio: ChannelAudio = {
      gainDb: 6,
      eq: { low: 3, mid: -2, high: 4.5 },
      compressor: { enabled: true, threshold: -30, ratio: 6 },
      gate: { enabled: true, threshold: -55, releaseMs: 300 },
      routing: { master: true, a: true, b: false },
    };
    const copy = cloneChannelAudio(audio);
    expect(copy).toEqual(audio);
    expect(copy).not.toBe(audio);
    copy.eq.low = 12;
    expect(audio.eq.low).toBe(3);
    expect(normalizeChannelAudio(JSON.parse(JSON.stringify(audio)))).toEqual(audio);
  });

  it('detects any non-default processing on a channel', () => {
    const base = defaultChannelAudio();
    expect(hasChannelProcessing({ ...base, gainDb: 0.5 })).toBe(true);
    expect(hasChannelProcessing({ ...base, eq: { ...base.eq, mid: -1 } })).toBe(true);
    expect(hasChannelProcessing({ ...base, compressor: { ...base.compressor, enabled: true } })).toBe(true);
    expect(hasChannelProcessing({ ...base, gate: { ...base.gate, enabled: true } })).toBe(true);
    // Bus routing alone is not channel processing.
    expect(hasChannelProcessing({ ...base, routing: { master: false, a: true, b: false } })).toBe(false);
  });
});

describe('bus and headphone settings', () => {
  it('uses defaults when the project has no audioBuses field', () => {
    expect(defaultAudioBuses()).toEqual({ aVolume: 0.82, bVolume: 0.82, headphoneVolume: 1, headphoneCue: 'master' });
    expect(resolveAudioBuses(undefined)).toEqual(defaultAudioBuses());
    expect(resolveAudioBuses({})).toEqual(defaultAudioBuses());
  });

  it('clamps volumes and rejects unknown cue selections', () => {
    expect(normalizeAudioBuses(undefined)).toBeUndefined();
    expect(normalizeAudioBuses({ aVolume: 5, bVolume: -2, headphoneVolume: 3, headphoneCue: 'c' })).toEqual({
      aVolume: 1,
      bVolume: 0,
      headphoneVolume: 1,
      headphoneCue: 'master',
    });
    expect(normalizeAudioBuses({ aVolume: 'x', bVolume: 0.335, headphoneCue: 'a' })).toEqual({
      aVolume: 0.82,
      bVolume: 0.34,
      headphoneVolume: 1,
      headphoneCue: 'a',
    });
    expect(normalizeAudioBuses({ headphoneCue: 'b' })?.headphoneCue).toBe('b');
  });
});

describe('Master limiter settings', () => {
  it('uses an off limiter at -6 dB when the project has no masterLimiter field', () => {
    expect(defaultMasterLimiter()).toEqual({ enabled: false, threshold: -6 });
    expect(resolveMasterLimiter(undefined)).toEqual({ enabled: false, threshold: -6 });
    expect(resolveMasterLimiter({})).toEqual({ enabled: false, threshold: -6 });
  });

  it('reads the enabled switch and clamps the threshold between -36 and 0 dB', () => {
    expect(normalizeMasterLimiter(undefined)).toBeUndefined();
    expect(normalizeMasterLimiter('loud')).toBeUndefined();
    expect(normalizeMasterLimiter({})).toEqual({ enabled: false, threshold: -6 });
    expect(normalizeMasterLimiter({ enabled: true, threshold: -99 })).toEqual({ enabled: true, threshold: -36 });
    expect(normalizeMasterLimiter({ enabled: true, threshold: 12 })).toEqual({ enabled: true, threshold: 0 });
    expect(normalizeMasterLimiter({ enabled: 'yes', threshold: -12.346 })).toEqual({ enabled: false, threshold: -12.35 });
    expect(resolveMasterLimiter({ masterLimiter: { enabled: true, threshold: -18 } })).toEqual({ enabled: true, threshold: -18 });
  });

  it('detects default limiter settings for omission from saved files', () => {
    expect(isDefaultMasterLimiter(undefined)).toBe(true);
    expect(isDefaultMasterLimiter({ enabled: false, threshold: -6 })).toBe(true);
    expect(isDefaultMasterLimiter({ enabled: false, threshold: -12 })).toBe(false);
    expect(isDefaultMasterLimiter({ enabled: true, threshold: -6 })).toBe(false);
  });
});

describe('levels and the noise gate', () => {
  it('converts dB to linear gain and RMS to dB', () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(6)).toBeCloseTo(1.9953, 3);
    expect(dbToGain(-6)).toBeCloseTo(0.5012, 3);
    expect(rmsToDb(1)).toBe(0);
    expect(rmsToDb(0.5)).toBeCloseTo(-6.0206, 3);
    expect(rmsToDb(0)).toBe(-120);
  });

  it('opens fast and releases slowly with the configured release time', () => {
    const gate = { enabled: true, threshold: -45, releaseMs: 200 };
    expect(gateEnvelope(0, -20, { ...gate, enabled: false }, 25)).toBe(1);
    expect(gateEnvelope(0, -60, gate, 0)).toBe(0);
    expect(gateEnvelope(0, -60, gate, 25)).toBe(0);
    expect(gateEnvelope(0, -20, gate, GATE_ATTACK_MS)).toBeCloseTo(1 - Math.exp(-1), 5);
    expect(gateEnvelope(0, -20, gate, 60)).toBeGreaterThan(0.99);
    expect(gateEnvelope(1, -60, gate, 200)).toBeCloseTo(Math.exp(-1), 5);
    expect(gateEnvelope(1, -60, gate, 1000)).toBeLessThan(0.02);
    const slow = gateEnvelope(1, -60, { ...gate, releaseMs: 800 }, 200);
    expect(slow).toBeGreaterThan(0.7);
    expect(gateEnvelope(1, -60, gate, -50)).toBeCloseTo(1, 5);
  });
});

describe('effective fader gain', () => {
  const base = { volume: 0.8, muted: false, solo: false, soloActive: false, autoFollow: false, onAir: false };

  it('applies volume, mute, solo and Follow Program to the fader', () => {
    expect(effectiveFaderGain(base)).toBe(0.8);
    expect(effectiveFaderGain({ ...base, volume: 4 })).toBe(1);
    expect(effectiveFaderGain({ ...base, volume: -1 })).toBe(SILENT_GAIN);
    expect(effectiveFaderGain({ ...base, muted: true })).toBe(SILENT_GAIN);
    // Mute wins over Solo: a muted channel never reaches the Master mix, Record, Stream or cue.
    expect(effectiveFaderGain({ ...base, muted: true, solo: true, soloActive: true })).toBe(SILENT_GAIN);
    expect(effectiveFaderGain({ ...base, soloActive: true })).toBe(SILENT_GAIN);
    expect(effectiveFaderGain({ ...base, solo: true, soloActive: true })).toBe(0.8);
    expect(effectiveFaderGain({ ...base, autoFollow: true })).toBe(SILENT_GAIN);
    expect(effectiveFaderGain({ ...base, autoFollow: true, onAir: true })).toBe(0.8);
    // Follow Program still closes a soloed channel that is not on air.
    expect(effectiveFaderGain({ ...base, solo: true, soloActive: true, autoFollow: true, onAir: false })).toBe(SILENT_GAIN);
  });
});

describe('solo eligibility boundary', () => {
  const channel = (over: Partial<InputDef> = {}): InputDef => ({
    id: 'ch',
    type: 'audio',
    name: 'Channel',
    hasAudio: true,
    volume: 0.8,
    muted: false,
    solo: false,
    ...over,
  });
  const onAirOf = (ids: string[]) => new Set(ids);

  it('requires audio, an unmuted channel, a solo button and Follow Program on-air when enabled', () => {
    expect(isSoloEligible(channel({ solo: true }), false, false)).toBe(true);
    expect(isSoloEligible(channel({ solo: true }), true, false)).toBe(false);
    expect(isSoloEligible(channel({ solo: true }), true, true)).toBe(true);
    expect(isSoloEligible(channel({ solo: true, muted: true }), false, true)).toBe(false);
    expect(isSoloEligible(channel({ solo: true, hasAudio: false }), false, true)).toBe(false);
    expect(isSoloEligible(channel({ solo: false }), false, true)).toBe(false);
  });

  it('ignores a muted solo button so the rest of the mix keeps playing', () => {
    const inputs = [channel({ id: 'pad', solo: true, muted: true }), channel({ id: 'clip' })];
    expect(hasEligibleSolo(inputs, { autoFollow: false, onAir: onAirOf(['clip']) })).toBe(false);
    const soloActive = hasEligibleSolo(inputs, { autoFollow: false, onAir: onAirOf(['clip']) });
    expect(effectiveFaderGain({ volume: 0.8, muted: true, solo: true, soloActive, autoFollow: false, onAir: false })).toBe(SILENT_GAIN);
    expect(effectiveFaderGain({ volume: 0.8, muted: false, solo: false, soloActive, autoFollow: false, onAir: true })).toBe(0.8);
  });

  it('ignores an off-Program solo when Follow Program is on', () => {
    const inputs = [channel({ id: 'pad', solo: true }), channel({ id: 'clip' })];
    const onAir = onAirOf(['clip']);
    expect(hasEligibleSolo(inputs, { autoFollow: true, onAir })).toBe(false);
    expect(hasEligibleSolo(inputs, { autoFollow: false, onAir })).toBe(true);
  });

  it('never lets a detached or unloaded channel hold solo', () => {
    const inputs = [channel({ id: 'pad', solo: true }), channel({ id: 'clip' })];
    const onAir = onAirOf(['pad']);
    expect(hasEligibleSolo(inputs, { autoFollow: false, onAir, isAttached: (id) => id !== 'pad' })).toBe(false);
    expect(hasEligibleSolo(inputs, { autoFollow: false, onAir })).toBe(true);
  });
});
