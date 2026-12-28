import type { EncodingSettings, ProjectSettings } from '../types';

export const RECORD_BITRATE_MIN = 2000;
export const RECORD_BITRATE_MAX = 20000;
export const RECORD_BITRATE_STEP = 500;
export const STREAM_BITRATE_CHOICES = [0, 2000, 4000, 6000, 8000, 10000] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

/** Default recording bitrate for the project format: 6 Mbps at 720p, 10 Mbps at 1080p. */
export function defaultRecordBitrateKbps(width = 1280, height = 720): number {
  return width >= 1920 || height > 720 ? 10000 : 6000;
}

export function defaultEncoding(width = 1280, height = 720): EncodingSettings {
  return { recordBitrateKbps: defaultRecordBitrateKbps(width, height), streamMaxBitrateKbps: 0 };
}

function nearestStreamBitrate(value: number): number {
  let best: number = STREAM_BITRATE_CHOICES[0];
  let bestDistance = Math.abs(value - best);
  for (const choice of STREAM_BITRATE_CHOICES) {
    const distance = Math.abs(value - choice);
    if (distance < bestDistance) {
      best = choice;
      bestDistance = distance;
    }
  }
  return best;
}

function normalizeBitrates(recordRaw: unknown, streamRaw: unknown, width: number, height: number): EncodingSettings {
  const record = Math.round(clampNumber(recordRaw, defaultRecordBitrateKbps(width, height), RECORD_BITRATE_MIN, RECORD_BITRATE_MAX) / 100) * 100;
  const stream = clampNumber(streamRaw, 0, 0, STREAM_BITRATE_CHOICES[STREAM_BITRATE_CHOICES.length - 1]);
  return {
    recordBitrateKbps: record,
    streamMaxBitrateKbps: nearestStreamBitrate(stream),
  };
}

/** Reads the optional bitrate settings. A missing field means the defaults for the project format. */
export function normalizeEncoding(raw: unknown, width = 1280, height = 720): EncodingSettings | undefined {
  if (!isRecord(raw)) return undefined;
  return normalizeBitrates(raw.recordBitrateKbps, raw.streamMaxBitrateKbps, width, height);
}

/** Resolves recording and stream video bitrates for a project. */
export function resolveEncoding(settings: Pick<ProjectSettings, 'width' | 'height' | 'encoding'> | undefined): EncodingSettings {
  if (settings?.encoding) return { ...settings.encoding };
  return defaultEncoding(settings?.width ?? 1280, settings?.height ?? 720);
}

/** True when the saved bitrate settings match the defaults for the project format. */
export function isDefaultEncoding(encoding: EncodingSettings | undefined, width = 1280, height = 720): boolean {
  if (!encoding) return true;
  const defaults = defaultEncoding(width, height);
  return encoding.recordBitrateKbps === defaults.recordBitrateKbps && encoding.streamMaxBitrateKbps === defaults.streamMaxBitrateKbps;
}

/**
 * Applies one bitrate change. Returns undefined when the result matches the format defaults,
 * so saved projects omit default values.
 */
export function patchEncoding(
  settings: Pick<ProjectSettings, 'width' | 'height' | 'encoding'>,
  patch: Partial<EncodingSettings>,
): EncodingSettings | undefined {
  const current = resolveEncoding(settings);
  const next = normalizeBitrates(
    patch.recordBitrateKbps ?? current.recordBitrateKbps,
    patch.streamMaxBitrateKbps ?? current.streamMaxBitrateKbps,
    settings.width,
    settings.height,
  );
  return isDefaultEncoding(next, settings.width, settings.height) ? undefined : next;
}

/**
 * Moves saved bitrate settings to a new output format. A recording bitrate that was still at the
 * old format default follows the new default, while a custom value stays.
 */
export function encodingForFormat(
  settings: Pick<ProjectSettings, 'width' | 'height' | 'encoding'>,
  width: number,
  height: number,
): EncodingSettings | undefined {
  const current = settings.encoding;
  if (!current) return undefined;
  const wasDefault = current.recordBitrateKbps === defaultRecordBitrateKbps(settings.width, settings.height);
  const next: EncodingSettings = {
    recordBitrateKbps: wasDefault ? defaultRecordBitrateKbps(width, height) : current.recordBitrateKbps,
    streamMaxBitrateKbps: current.streamMaxBitrateKbps,
  };
  return isDefaultEncoding(next, width, height) ? undefined : next;
}

export function recordBitrateMbps(kbps: number): string {
  return `${(kbps / 1000).toFixed(1)} Mbps`;
}

export function streamBitrateLabel(kbps: number): string {
  if (kbps <= 0) return 'Auto (no cap)';
  return `${(kbps / 1000).toFixed(kbps % 1000 === 0 ? 0 : 1)} Mbps`;
}
