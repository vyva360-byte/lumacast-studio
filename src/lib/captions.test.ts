import { describe, expect, it } from 'vitest';
import {
  captionAt,
  cueText,
  formatTimestamp,
  isLanguageTag,
  makeCue,
  parseSrt,
  parseTimestamp,
  parseVtt,
  serializeSrt,
  serializeVtt,
  validateCaptions,
} from './captions';
import { buildCaptionExport, hasBlankCueBodies } from './captionExport';

describe('caption parsing and serialization', () => {
  it('round-trips SRT with timings and text', () => {
    const source = '1\n00:00:01,000 --> 00:00:02,500\nHello world\n\n2\n00:00:03,000 --> 00:00:04,250\nSecond line\n';
    const cues = parseSrt(source);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ id: '1', start: 1, end: 2.5, text: 'Hello world' });
    const serialized = serializeSrt(cues);
    expect(serialized).toContain('00:00:03,000 --> 00:00:04,250');
    expect(serialized).toContain('Second line');
  });

  it('parses WEBVTT cue ids and dotted timings', () => {
    const cues = parseVtt('WEBVTT\n\nintro\n00:00:00.500 --> 00:00:02.000\nWelcome\n');
    expect(cues).toEqual([expect.objectContaining({ id: 'intro', start: 0.5, end: 2, text: 'Welcome' })]);
    expect(serializeVtt(cues)).toContain('WEBVTT');
    expect(serializeVtt(cues)).toContain('00:00:00.500 --> 00:00:02.000');
  });

  it('rejects malformed caption text without throwing', () => {
    expect(() => parseSrt('not a caption file')).not.toThrow();
    expect(parseSrt('not a caption file')).toEqual([]);
    expect(parseTimestamp('00:99,000')).toBeNull();
    expect(formatTimestamp(3661.5, true)).toBe('01:01:01.500');
    expect(formatTimestamp(59.9996, true)).toBe('00:01:00.000');
    expect(formatTimestamp(59.9996)).toBe('00:01:00,000');
    expect(isLanguageTag('es')).toBe(true);
    expect(isLanguageTag('english')).toBe(false);
  });

  it('renders the active language and falls back when a translation is missing', () => {
    const cues = [makeCue('c1', 0, 2, 'Hello', 'en', { es: 'Hola' })];
    expect(cueText(cues[0], 'es')).toBe('Hola');
    expect(cueText(cues[0], 'fr')).toBe('');
    expect(captionAt(cues, 'es', 1)?.translations?.es).toBe('Hola');
    expect(captionAt(cues, 'fr', 1)).toBeUndefined();
    expect(serializeSrt(cues, 'es')).toContain('Hola');
  });
});

describe('caption localization QA', () => {
  it('passes clean multilingual cues and computes coverage', () => {
    const cues = [
      makeCue('c1', 0, 2, 'Hello', 'en', { es: 'Hola' }),
      makeCue('c2', 2, 4, 'Thanks for watching', 'en', { es: 'Gracias por ver' }),
    ];
    const qa = validateCaptions(cues, ['en', 'es'], 4);
    expect(qa.errors).toBe(0);
    expect(qa.coverage).toBe(1);
    expect(qa.languages).toEqual(['en', 'es']);
  });

  it('fails QA on overlap, missing translation, invalid language and out-of-range cues', () => {
    const cues = [
      makeCue('a', 0, 3, 'One', 'en', { es: 'Uno' }),
      makeCue('b', 2, 6, 'Two', 'en', {}),
      makeCue('c', 1, 2, 'Too fast and beyond', 'english', { es: 'Fuera' }),
    ];
    const qa = validateCaptions(cues, ['en', 'es'], 5);
    const codes = new Set(qa.issues.map((issue) => issue.code));
    expect(codes.has('overlap')).toBe(true);
    expect(codes.has('missing-translation')).toBe(true);
    expect(codes.has('outside-timeline')).toBe(true);
    expect(codes.has('invalid-language')).toBe(true);
    expect(qa.errors).toBeGreaterThanOrEqual(4);
  });

  it('flags empty source text and duplicate ids', () => {
    const qa = validateCaptions([makeCue('dup', 0, 1, '  ', 'en'), makeCue('dup', 1, 2, 'Two', 'en')], [], 2);
    const codes = qa.issues.map((issue) => issue.code);
    expect(codes).toContain('empty-text');
    expect(codes).toContain('duplicate-id');
  });

  it('exports clean captions in the chosen language and blocks unresolved QA', () => {
    const cues = [makeCue('c1', 0, 2, 'Hello', 'en', { es: 'Hola' })];
    const ok = buildCaptionExport(cues, ['en', 'es'], 'es', 2, 'srt');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.content).toContain('Hola');
      expect(ok.fileName).toBe('captions-es.srt');
      expect(ok.exportedCues).toBe(1);
    }
    const blocked = buildCaptionExport(cues, ['en', 'es', 'fr'], 'en', 2, 'vtt');
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toMatch(/caption/i);
    expect(hasBlankCueBodies(cues, 'fr')).toBe(true);
    expect(hasBlankCueBodies(cues, 'es')).toBe(false);
    const missing = buildCaptionExport(cues, ['en'], 'fr', 2, 'srt');
    expect(missing.ok).toBe(false);
  });
});
