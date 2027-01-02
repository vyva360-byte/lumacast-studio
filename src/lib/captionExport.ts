import type { CaptionQa } from '../types';
import { cueText, serializeSrt, serializeVtt, validateCaptions } from './captions';
import type { CaptionCue } from '../types';

export type CaptionExportFormat = 'srt' | 'vtt';

export type CaptionExportResult =
  | {
      ok: true;
      content: string;
      fileName: string;
      mimeType: string;
      language: string;
      exportedCues: number;
      skippedCues: number;
      qa: CaptionQa;
    }
  | {
      ok: false;
      reason: string;
      qa?: CaptionQa;
    };

/**
 * Build a creator-facing caption export without silently emitting blank cues.
 * Timeline WebM export already blocks on caption QA; direct SRT/VTT export
 * must use the same localization contract.
 */
export function buildCaptionExport(
  cues: CaptionCue[],
  requiredLanguages: string[],
  language: string,
  timelineDuration: number,
  format: CaptionExportFormat = 'srt',
): CaptionExportResult {
  const qa = validateCaptions(cues, requiredLanguages, timelineDuration);
  if (qa.errors > 0) {
    return {
      ok: false,
      reason: `Fix ${qa.errors} caption/localization issue${qa.errors === 1 ? '' : 's'} before export`,
      qa,
    };
  }
  const selected = cues.filter((cue) => cueText(cue, language).trim() !== '');
  if (cues.length > 0 && selected.length === 0) {
    return { ok: false, reason: `No caption text is available for ${language || 'the selected language'}`, qa };
  }
  const content = format === 'vtt' ? serializeVtt(cues, language) : serializeSrt(cues, language);
  return {
    ok: true,
    content,
    fileName: `captions-${language || 'en'}.${format}`,
    mimeType: format === 'vtt' ? 'text/vtt' : 'application/x-subrip',
    language,
    exportedCues: selected.length,
    skippedCues: cues.length - selected.length,
    qa,
  };
}

/** True when any cue body would be empty in the requested language. */
export function hasBlankCueBodies(cues: CaptionCue[], language: string): boolean {
  return cues.some((cue) => cueText(cue, language).trim() === '');
}