import { describe, expect, it } from 'vitest';
import {
  RECORD_BITRATE_MAX,
  RECORD_BITRATE_MIN,
  STREAM_BITRATE_CHOICES,
  defaultEncoding,
  defaultRecordBitrateKbps,
  encodingForFormat,
  isDefaultEncoding,
  normalizeEncoding,
  patchEncoding,
  recordBitrateMbps,
  resolveEncoding,
  streamBitrateLabel,
} from './encoding';

describe('recording and stream bitrate settings', () => {
  it('uses format-based recording defaults and no stream cap', () => {
    expect(defaultRecordBitrateKbps(1280, 720)).toBe(6000);
    expect(defaultRecordBitrateKbps(1920, 1080)).toBe(10000);
    expect(defaultEncoding(1280, 720)).toEqual({ recordBitrateKbps: 6000, streamMaxBitrateKbps: 0 });
    expect(defaultEncoding(1920, 1080)).toEqual({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 0 });
    expect(resolveEncoding(undefined)).toEqual({ recordBitrateKbps: 6000, streamMaxBitrateKbps: 0 });
    expect(resolveEncoding({ width: 1920, height: 1080 })).toEqual({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 0 });
    expect(resolveEncoding({ width: 1280, height: 720 })).toEqual({ recordBitrateKbps: 6000, streamMaxBitrateKbps: 0 });
  });

  it('returns explicit saved bitrates and copies them', () => {
    const encoding = { recordBitrateKbps: 8000, streamMaxBitrateKbps: 6000 };
    const resolved = resolveEncoding({ width: 1920, height: 1080, encoding });
    expect(resolved).toEqual(encoding);
    expect(resolved).not.toBe(encoding);
  });

  it('clamps recording bitrates and snaps stream caps to the offered choices', () => {
    expect(normalizeEncoding(undefined)).toBeUndefined();
    expect(normalizeEncoding('fast')).toBeUndefined();
    expect(normalizeEncoding({})).toEqual({ recordBitrateKbps: 6000, streamMaxBitrateKbps: 0 });
    expect(normalizeEncoding({ recordBitrateKbps: 1500, streamMaxBitrateKbps: 7600 })).toEqual({
      recordBitrateKbps: RECORD_BITRATE_MIN,
      streamMaxBitrateKbps: 8000,
    });
    expect(normalizeEncoding({ recordBitrateKbps: 99999, streamMaxBitrateKbps: 99999 })).toEqual({
      recordBitrateKbps: RECORD_BITRATE_MAX,
      streamMaxBitrateKbps: STREAM_BITRATE_CHOICES[STREAM_BITRATE_CHOICES.length - 1],
    });
    expect(normalizeEncoding({ recordBitrateKbps: 'loud', streamMaxBitrateKbps: 'cap' })).toEqual({
      recordBitrateKbps: 6000,
      streamMaxBitrateKbps: 0,
    });
    expect(normalizeEncoding({ recordBitrateKbps: 8234, streamMaxBitrateKbps: -50 })?.recordBitrateKbps).toBe(8200);
    expect(normalizeEncoding({ streamMaxBitrateKbps: 2500 })?.streamMaxBitrateKbps).toBe(2000);
    expect(normalizeEncoding({ streamMaxBitrateKbps: 3400 })?.streamMaxBitrateKbps).toBe(4000);
  });

  it('uses format defaults for partial data and tracks custom values across format changes', () => {
    expect(normalizeEncoding({}, 1920, 1080)).toEqual({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 0 });
    expect(normalizeEncoding({ streamMaxBitrateKbps: 6000 }, 1920, 1080)).toEqual({
      recordBitrateKbps: 10000,
      streamMaxBitrateKbps: 6000,
    });
    expect(isDefaultEncoding(undefined)).toBe(true);
    expect(isDefaultEncoding({ recordBitrateKbps: 6000, streamMaxBitrateKbps: 0 }, 1280, 720)).toBe(true);
    expect(isDefaultEncoding({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 0 }, 1280, 720)).toBe(false);
    expect(patchEncoding({ width: 1280, height: 720 }, { streamMaxBitrateKbps: 6000 })).toEqual({
      recordBitrateKbps: 6000,
      streamMaxBitrateKbps: 6000,
    });
    expect(
      patchEncoding(
        { width: 1280, height: 720, encoding: { recordBitrateKbps: 6000, streamMaxBitrateKbps: 6000 } },
        { streamMaxBitrateKbps: 0 },
      ),
    ).toBeUndefined();
    expect(
      patchEncoding(
        { width: 1280, height: 720, encoding: { recordBitrateKbps: 6000, streamMaxBitrateKbps: 6000 } },
        { recordBitrateKbps: 8200 },
      ),
    ).toEqual({ recordBitrateKbps: 8200, streamMaxBitrateKbps: 6000 });
    expect(encodingForFormat({ width: 1280, height: 720 }, 1920, 1080)).toBeUndefined();
    expect(
      encodingForFormat({ width: 1280, height: 720, encoding: { recordBitrateKbps: 6000, streamMaxBitrateKbps: 6000 } }, 1920, 1080),
    ).toEqual({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 6000 });
    expect(
      encodingForFormat({ width: 1280, height: 720, encoding: { recordBitrateKbps: 8000, streamMaxBitrateKbps: 0 } }, 1920, 1080),
    ).toEqual({ recordBitrateKbps: 8000, streamMaxBitrateKbps: 0 });
    expect(
      encodingForFormat({ width: 1280, height: 720, encoding: { recordBitrateKbps: 6000, streamMaxBitrateKbps: 4000 } }, 1920, 1080),
    ).toEqual({ recordBitrateKbps: 10000, streamMaxBitrateKbps: 4000 });
    expect(
      encodingForFormat({ width: 1920, height: 1080, encoding: { recordBitrateKbps: 10000, streamMaxBitrateKbps: 0 } }, 1280, 720),
    ).toBeUndefined();
  });

  it('formats bitrate labels for the UI', () => {
    expect(recordBitrateMbps(6000)).toBe('6.0 Mbps');
    expect(recordBitrateMbps(12500)).toBe('12.5 Mbps');
    expect(streamBitrateLabel(0)).toBe('Auto (no cap)');
    expect(streamBitrateLabel(2000)).toBe('2 Mbps');
    expect(streamBitrateLabel(6000)).toBe('6 Mbps');
  });
});
