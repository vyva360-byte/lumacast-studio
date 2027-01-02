import { describe, expect, it } from 'vitest';
import { buildExportReceipt, validateReceipt } from './receipts';

function receiptInput(overrides: Record<string, unknown> = {}) {
  return {
    projectId: 'p1',
    projectName: 'Creator Proof',
    startedAt: 1000,
    finishedAt: 4500,
    durationSeconds: 3.5,
    mimeType: 'video/webm;codecs=vp9,opus',
    blob: new Blob(['x'.repeat(2048)]),
    sha256: 'a'.repeat(64),
    width: 1280,
    height: 720,
    fps: 30,
    clipCount: 2,
    captionCueCount: 2,
    captionLanguages: ['en', 'es'],
    activeCaptionLanguage: 'es',
    audioTrackCount: 1,
    videoTrackCount: 1,
    ...overrides,
  };
}

describe('export receipts', () => {
  it('creates a receipt with content digest, tracks and timing', () => {
    const receipt = buildExportReceipt(receiptInput());
    expect(receipt.format).toBe('lumacast-export-receipt');
    expect(receipt.sha256).toBe('a'.repeat(64));
    expect(receipt.sizeBytes).toBe(2048);
    expect(receipt.durationSeconds).toBe(3.5);
    expect(receipt.wallClockSeconds).toBe(3.5);
    expect(receipt.provenance).toBe('complete');
    expect(receipt.warnings).toEqual([]);
    expect(validateReceipt(receipt)).toEqual([]);
  });

  it('carries measured drift and warnings when supplied', () => {
    const receipt = buildExportReceipt(receiptInput({ expectedDurationSeconds: 3.6, driftSeconds: 0.1, warnings: ['Measured drift'] }));
    expect(receipt.expectedDurationSeconds).toBe(3.6);
    expect(receipt.driftSeconds).toBe(0.1);
    expect(receipt.warnings).toEqual(['Measured drift']);
  });

  it('marks recovered exports as interrupted, never complete', () => {
    const receipt = buildExportReceipt(receiptInput({ provenance: 'recovered-interrupted', warnings: ['Recovered'] }));
    expect(receipt.provenance).toBe('recovered-interrupted');
    expect(receipt.warnings).toContain('Recovered');
    expect(validateReceipt(receipt)).toEqual([]);
  });

  it('rejects invalid receipt claims', () => {
    const receipt = buildExportReceipt(
      receiptInput({ audioTrackCount: 0, sha256: 'bad', durationSeconds: 0, sizeBytes: 0, blob: new Blob([]) }),
    );
    const errors = validateReceipt(receipt);
    expect(errors.some((error) => error.includes('audio'))).toBe(true);
    expect(errors.some((error) => error.includes('SHA'))).toBe(true);
    expect(errors.some((error) => error.includes('duration'))).toBe(true);
    expect(errors.some((error) => error.includes('empty'))).toBe(true);
  });

  it('rejects invalid format, version and dimensions', () => {
    const receipt = buildExportReceipt(receiptInput({ width: 0, height: 0, fps: 0, videoTrackCount: 0 }));
    const mutated = receipt as unknown as { format: string; version: number };
    mutated.format = 'wrong';
    mutated.version = 2;
    const errors = validateReceipt(receipt);
    expect(errors).toContain('Unrecognized receipt format');
    expect(errors).toContain('Unsupported receipt version');
    expect(errors.some((error) => error.includes('dimensions'))).toBe(true);
    expect(errors.some((error) => error.includes('frame rate'))).toBe(true);
    expect(errors.some((error) => error.includes('video'))).toBe(true);
  });
});
