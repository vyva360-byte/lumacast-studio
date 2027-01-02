import type { CaptionCue, CaptionIssue, CaptionQa } from '../types';

const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function isLanguageTag(value: string): boolean {
  return LANGUAGE_TAG.test(value.trim());
}

export function parseTimestamp(value: string): number | null {
  const match = value.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[,.](\d{1,3})$/);
  if (!match) return null;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4].padEnd(3, '0'));
  if (minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

export function formatTimestamp(seconds: number, vtt = false): string {
  const totalMillis = Math.round(Math.max(0, seconds) * 1000);
  const millis = totalMillis % 1000;
  const whole = Math.floor(totalMillis / 1000);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const fraction = vtt ? '.' : ',';
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}${fraction}${String(millis).padStart(3, '0')}`;
}

function parseCueBlocks(text: string, vtt: boolean): CaptionCue[] {
  const cues: CaptionCue[] = [];
  const normalized = text.replace(/\r/g, '');
  const blocks = normalized.split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n').filter((line) => line.trim() !== '');
    if (!lines.length) continue;
    if (vtt && /^WEBVTT/i.test(lines[0])) lines.shift();
    if (!lines.length) continue;
    const timeIndex = lines.findIndex((line) => line.includes('-->'));
    if (timeIndex < 0) continue;
    const [startRaw, endRaw] = lines[timeIndex].split('-->').map((part) => part.trim().split(/\s+/)[0]);
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    if (start === null || end === null) continue;
    const idLine = timeIndex > 0 ? lines[timeIndex - 1].trim() : '';
    const body = lines.slice(timeIndex + 1).join('\n').trim();
    cues.push({
      id: idLine || `cue-${cues.length + 1}`,
      start,
      end,
      text: body,
      lang: 'en',
      translations: {},
    });
  }
  return cues;
}

export function parseSrt(text: string): CaptionCue[] {
  return parseCueBlocks(text, false);
}

export function parseVtt(text: string): CaptionCue[] {
  return parseCueBlocks(text, true);
}

export function serializeSrt(cues: CaptionCue[], language = 'en'): string {
  const sorted = [...cues]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .filter((cue) => cueText(cue, language).trim() !== '');
  return sorted.map((cue, index) => {
    const text = cueText(cue, language);
    return `${index + 1}\n${formatTimestamp(cue.start)} --> ${formatTimestamp(cue.end)}\n${text}\n`;
  }).join('\n');
}

export function serializeVtt(cues: CaptionCue[], language = 'en'): string {
  const sorted = [...cues]
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .filter((cue) => cueText(cue, language).trim() !== '');
  const body = sorted.map((cue, index) => {
    const text = cueText(cue, language);
    return `${cue.id || index + 1}\n${formatTimestamp(cue.start, true)} --> ${formatTimestamp(cue.end, true)}\n${text}\n`;
  }).join('\n');
  return `WEBVTT\n\n${body}`;
}

export function cueText(cue: CaptionCue, language: string): string {
  if (language === cue.lang) return cue.text;
  return cue.translations?.[language] ?? '';
}

export function captionAt(cues: CaptionCue[], language: string, time: number): CaptionCue | undefined {
  return cues.find((cue) => time >= cue.start && time < cue.end && cueText(cue, language).trim() !== '');
}

export function validateCaptions(
  cues: CaptionCue[],
  requiredLanguages: string[],
  timelineDuration: number,
): CaptionQa {
  const issues: CaptionIssue[] = [];
  const ids = new Set<string>();
  const languages = Array.from(new Set([
    ...cues.map((cue) => cue.lang),
    ...requiredLanguages,
    ...cues.flatMap((cue) => Object.keys(cue.translations ?? {})),
  ].filter(Boolean))).sort();

  for (const cue of cues) {
    if (ids.has(cue.id)) {
      issues.push({ cueId: cue.id, code: 'duplicate-id', severity: 'error', message: `Duplicate cue id "${cue.id}"` });
    }
    ids.add(cue.id);
    if (!isLanguageTag(cue.lang)) {
      issues.push({ cueId: cue.id, code: 'invalid-language', severity: 'error', message: `Invalid source language "${cue.lang}"` });
    }
    if (cue.text.trim() === '') {
      issues.push({ cueId: cue.id, code: 'empty-text', severity: 'error', message: 'Source caption text is empty' });
    }
    if (!(cue.start >= 0) || !(cue.end > cue.start)) {
      issues.push({ cueId: cue.id, code: 'invalid-time', severity: 'error', message: `Invalid cue interval ${cue.start}–${cue.end}` });
    }
    if (timelineDuration > 0 && cue.end > timelineDuration + 0.05) {
      issues.push({ cueId: cue.id, code: 'outside-timeline', severity: 'error', message: `Cue ends at ${cue.end.toFixed(2)}s beyond the ${timelineDuration.toFixed(2)}s timeline` });
    }
    const visible = Math.max(0.001, cue.end - cue.start);
    if (cue.text.trim().length / visible > 25) {
      issues.push({ cueId: cue.id, code: 'too-fast', severity: 'warning', message: `Reading speed ${(cue.text.length / visible).toFixed(1)} chars/s exceeds 25` });
    }
    for (const language of requiredLanguages) {
      if (!isLanguageTag(language)) {
        issues.push({ cueId: cue.id, code: 'invalid-language', severity: 'error', message: `Invalid required language "${language}"` });
        continue;
      }
      if (language !== cue.lang && !cue.translations?.[language]?.trim()) {
        issues.push({ cueId: cue.id, code: 'missing-translation', severity: 'error', message: `Missing ${language} translation` });
      }
    }
  }

  const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (current.start < previous.end - 0.001) {
      issues.push({
        cueId: current.id,
        code: 'overlap',
        severity: 'error',
        message: `Overlaps "${previous.id}" (${previous.start.toFixed(2)}–${previous.end.toFixed(2)}s)`,
      });
    }
  }

  const covered = sorted.reduce((sum, cue) => sum + Math.max(0, Math.min(cue.end, timelineDuration) - Math.min(cue.start, timelineDuration)), 0);
  return {
    cues: cues.length,
    languages,
    duration: timelineDuration,
    coverage: timelineDuration > 0 ? Math.min(1, covered / timelineDuration) : 0,
    issues,
    errors: issues.filter((issue) => issue.severity === 'error').length,
    warnings: issues.filter((issue) => issue.severity === 'warning').length,
  };
}

export function makeCue(
  id: string,
  start: number,
  end: number,
  text: string,
  lang = 'en',
  translations: Record<string, string> = {},
): CaptionCue {
  return { id, start, end, text, lang, translations };
}