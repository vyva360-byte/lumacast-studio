import type { ExportProvenance, ExportReceipt } from '../types';

export async function sha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function downloadText(text: string, fileName: string, type = 'application/json'): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export interface ReceiptInput {
  projectId: string;
  projectName: string;
  startedAt: number;
  finishedAt: number;
  durationSeconds: number;
  expectedDurationSeconds?: number;
  driftSeconds?: number;
  mimeType: string;
  blob: Blob;
  sha256: string;
  width: number;
  height: number;
  fps: number;
  clipCount: number;
  captionCueCount: number;
  captionLanguages: string[];
  activeCaptionLanguage: string;
  audioTrackCount: number;
  videoTrackCount: number;
  provenance?: ExportProvenance;
  warnings?: string[];
}

export function buildExportReceipt(input: ReceiptInput): ExportReceipt {
  const buildCommit = typeof import.meta !== 'undefined' && import.meta.env?.VITE_LUMACAST_COMMIT
    ? String(import.meta.env.VITE_LUMACAST_COMMIT)
    : undefined;
  return {
    id: `export-${input.startedAt.toString(36)}-${input.sha256.slice(0, 10)}`,
    format: 'lumacast-export-receipt',
    version: 1,
    projectId: input.projectId,
    projectName: input.projectName,
    startedAt: new Date(input.startedAt).toISOString(),
    finishedAt: new Date(input.finishedAt).toISOString(),
    durationSeconds: Number(input.durationSeconds.toFixed(3)),
    expectedDurationSeconds: input.expectedDurationSeconds,
    driftSeconds: input.driftSeconds,
    wallClockSeconds: Number(Math.max(0, (input.finishedAt - input.startedAt) / 1000).toFixed(3)),
    width: input.width,
    height: input.height,
    fps: input.fps,
    mimeType: input.mimeType,
    sizeBytes: input.blob.size,
    sha256: input.sha256,
    clipCount: input.clipCount,
    captionCueCount: input.captionCueCount,
    captionLanguages: input.captionLanguages,
    activeCaptionLanguage: input.activeCaptionLanguage,
    audioTrackCount: input.audioTrackCount,
    videoTrackCount: input.videoTrackCount,
    provenance: input.provenance ?? 'complete',
    warnings: input.warnings ?? [],
    buildCommit,
  };
}

export function validateReceipt(receipt: ExportReceipt): string[] {
  const errors: string[] = [];
  if (receipt.format !== 'lumacast-export-receipt') errors.push('Unrecognized receipt format');
  if (receipt.version !== 1) errors.push('Unsupported receipt version');
  if (!/^[0-9a-f]{64}$/.test(receipt.sha256)) errors.push('Invalid SHA-256 digest');
  if (receipt.sizeBytes <= 0) errors.push('Receipt describes an empty export');
  if (receipt.durationSeconds <= 0) errors.push('Receipt has no duration');
  if (receipt.width <= 0 || receipt.height <= 0) errors.push('Receipt has invalid dimensions');
  if (receipt.fps <= 0) errors.push('Receipt has invalid frame rate');
  if (receipt.videoTrackCount < 1) errors.push('Receipt has no video track');
  if (receipt.audioTrackCount < 1) errors.push('Receipt has no audio track');
  return errors;
}