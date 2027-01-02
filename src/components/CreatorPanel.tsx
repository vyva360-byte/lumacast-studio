import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Film, Pause, Play, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import { TimelineEngine } from '../engine/TimelineEngine';
import { buildCaptionExport } from '../lib/captionExport';
import { isLanguageTag, makeCue, parseSrt, parseVtt, validateCaptions } from '../lib/captions';
import { canExportTimeline, discardCreatorRecovery, exportCreatorTimeline, recoverCreatorExport } from '../lib/creatorExport';
import type { CreatorExportProgress } from '../lib/creatorExport';
import { creatorEditFromProject, readLatestExportAttempt, restoreCreatorDraft, saveCreatorEdit } from '../lib/creatorPersistence';
import type { CreatorExportAttempt } from '../lib/creatorPersistence';
import { getMediaRuntime } from '../lib/media';
import { downloadText } from '../lib/receipts';
import { listStoredSessions } from '../lib/recordingStore';
import type { StoredRecordingSession } from '../lib/recordingStore';
import { makeTimelineClip, normalizeTimeline, secondsToTimecode, timelineDuration } from '../lib/timeline';
import { uid } from '../lib/utils';
import { handleDroppedFiles } from '../state/actions';
import { creatorOf, useStudio } from '../state/store';
import type { ExportReceipt, InputDef } from '../types';

const TIMELINE_SOURCE_TYPES = new Set(['video', 'image', 'audio', 'demo', 'color', 'title']);

function pushToast(message: string, tone: 'success' | 'warn' | 'error' = 'success'): void {
  useStudio.getState().pushToast(message, tone);
}

/** Reads the real duration of an imported element, falling back to 3s when metadata is unavailable. */
function sourceDuration(input: InputDef): Promise<number> {
  if (input.type !== 'video' && input.type !== 'audio') return Promise.resolve(4);
  if (input.type === 'audio' && input.demoKind === 'pad') return Promise.resolve(4);
  return new Promise((resolve) => {
    const runtime = getMediaRuntime(input.id);
    const element = input.type === 'audio' ? runtime?.audio : runtime?.video;
    const read = () => {
      const value = element && Number.isFinite(element.duration) && element.duration > 0 ? element.duration : 0;
      return value > 0 ? Math.max(0.5, Math.min(30, value)) : null;
    };
    const immediate = read();
    if (immediate) {
      resolve(immediate);
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      element?.removeEventListener('loadedmetadata', finish);
      element?.removeEventListener('durationchange', finish);
      resolve(read() ?? 3);
    };
    const timer = window.setTimeout(finish, 1500);
    element?.addEventListener('loadedmetadata', finish);
    element?.addEventListener('durationchange', finish);
  });
}

function fileNameBase(name: string, fallback: string): string {
  return name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || fallback;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function CreatorPanel() {
  const project = useStudio((s) => s.project);
  const toggleCreator = useStudio((s) => s.toggleCreator);
  const updateCreator = useStudio((s) => s.updateCreator);
  const addTimelineClip = useStudio((s) => s.addTimelineClip);
  const updateTimelineClip = useStudio((s) => s.updateTimelineClip);
  const removeTimelineClip = useStudio((s) => s.removeTimelineClip);
  const addCaptionCue = useStudio((s) => s.addCaptionCue);
  const updateCaptionCue = useStudio((s) => s.updateCaptionCue);
  const removeCaptionCue = useStudio((s) => s.removeCaptionCue);
  const setCaptionLanguages = useStudio((s) => s.setCaptionLanguages);
  const setActiveCaptionLanguage = useStudio((s) => s.setActiveCaptionLanguage);

  const creator = creatorOf(project);
  const timeline = useMemo(() => normalizeTimeline(creator.timeline), [creator.timeline]);
  const captions = creator.captions;
  const captionLanguages = creator.captionLanguages;
  const activeCaptionLanguage = creator.activeCaptionLanguage;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<TimelineEngine | null>(null);
  const frameRef = useRef(0);
  const playingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const captionInputRef = useRef<HTMLInputElement | null>(null);

  const [engineVersion, setEngineVersion] = useState(0);
  const [frame, setFrame] = useState(0);
  const [totalFrames, setTotalFrames] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<CreatorExportProgress | null>(null);
  const [lastExport, setLastExport] = useState<{ fileName: string; receipt: ExportReceipt } | null>(null);
  const [recoveries, setRecoveries] = useState<StoredRecordingSession[]>([]);
  const [attempt, setAttempt] = useState<CreatorExportAttempt | undefined>(undefined);
  const [newLanguage, setNewLanguage] = useState('');
  const [cueStart, setCueStart] = useState('0');
  const [cueEnd, setCueEnd] = useState('2');
  const [cueInput, setCueInput] = useState('');
  const [cueLang, setCueLang] = useState('en');
  const [trLang, setTrLang] = useState('');
  const [trText, setTrText] = useState('');

  frameRef.current = frame;
  playingRef.current = playing;

  const duration = useMemo(() => (timeline.length ? Math.max(...timeline.map((clip) => clip.start + clip.duration)) : 0), [timeline]);
  const qa = useMemo(() => validateCaptions(captions, captionLanguages, duration), [captions, captionLanguages, duration]);
  const exportGate = useMemo(() => canExportTimeline(project), [project]);
  const sources = useMemo(() => project.inputs.filter((input) => TIMELINE_SOURCE_TYPES.has(input.type)), [project.inputs]);
  const languageOptions = useMemo(() => {
    const set = new Set<string>(['en', activeCaptionLanguage, ...captionLanguages]);
    for (const cue of captions) {
      set.add(cue.lang);
      for (const lang of Object.keys(cue.translations ?? {})) set.add(lang);
    }
    return Array.from(set).filter(Boolean).sort();
  }, [captions, captionLanguages, activeCaptionLanguage]);

  const refreshRecovery = useCallback(async () => {
    try {
      const sessions = (await listStoredSessions()).filter((session) => session.id.startsWith('creator-') && session.status !== 'complete');
      sessions.sort((a, b) => b.updatedAt - a.updatedAt);
      setRecoveries(sessions);
      setAttempt(await readLatestExportAttempt());
    } catch {
      setRecoveries([]);
    }
  }, []);

  // Create the preview engine once the canvas is mounted.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const initialProject = useStudio.getState().project;
    const initialCreator = creatorOf(initialProject);
    const engine = new TimelineEngine(initialProject, {
      canvas,
      width: initialProject.settings.width,
      height: initialProject.settings.height,
      fps: initialProject.settings.fps,
      captions: initialCreator.captions,
      captionLanguage: initialCreator.activeCaptionLanguage,
      onFrame: (state) => {
        frameRef.current = state.frame;
        setFrame(state.frame);
        setTotalFrames(state.totalFrames);
      },
      onEnded: () => {
        setPlaying(false);
        setTotalFrames(engineRef.current?.totalFrames ?? 1);
      },
    });
    engineRef.current = engine;
    setEngineVersion((value) => value + 1);
    return () => {
      engine.pause();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, []);

  // Keep the engine in sync with timeline, caption and project edits.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setProject(project);
    engine.setClips(timeline);
    engine.setCaptions(captions, activeCaptionLanguage);
    const target = Math.min(frameRef.current, Math.max(0, engine.totalFrames - 1));
    engine.seek(target);
    frameRef.current = target;
    setFrame(target);
    setTotalFrames(engine.totalFrames);
  }, [project, timeline, captions, activeCaptionLanguage, engineVersion]);

  // Restore an edit draft only when the current project still contains every clip source.
  useEffect(() => {
    let cancelled = false;
    void restoreCreatorDraft(useStudio.getState().project)
      .then((restored) => {
        if (cancelled || !restored?.project.creator) return;
        const current = useStudio.getState().project;
        const currentCreator = creatorOf(current);
        // Never overwrite creator edits that came from an opened project.
        if (currentCreator.timeline.length > 0 || currentCreator.captions.length > 0) return;
        const draftCreator = restored.project.creator;
        const valid = draftCreator.timeline.every((clip) => current.inputs.some((input) => input.id === clip.inputId));
        if (!valid || (draftCreator.timeline.length === 0 && draftCreator.captions.length === 0)) return;
        useStudio.getState().updateCreator(draftCreator, false);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Redraw the paused preview when a clip's media finishes loading or seeking.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return undefined;
    const redraw = () => {
      if (engineRef.current !== engine || playingRef.current) return;
      engine.seek(frameRef.current);
    };
    const media: HTMLMediaElement[] = [];
    const images: HTMLImageElement[] = [];
    for (const clip of timeline) {
      const input = project.inputs.find((item) => item.id === clip.inputId);
      const runtime = getMediaRuntime(clip.inputId);
      const element = input?.type === 'audio' ? runtime?.audio : runtime?.video;
      if (element) {
        element.addEventListener('loadeddata', redraw);
        element.addEventListener('canplay', redraw);
        element.addEventListener('seeked', redraw);
        media.push(element);
      }
      if (runtime?.image) {
        runtime.image.addEventListener('load', redraw);
        images.push(runtime.image);
      }
    }
    const timer = window.setTimeout(redraw, 200);
    return () => {
      window.clearTimeout(timer);
      for (const element of media) {
        element.removeEventListener('loadeddata', redraw);
        element.removeEventListener('canplay', redraw);
        element.removeEventListener('seeked', redraw);
      }
      for (const image of images) image.removeEventListener('load', redraw);
    };
  }, [timeline, project.inputs, engineVersion]);

  // Persist timeline and caption edits as a creator draft for the current project.
  useEffect(() => {
    if (timeline.length === 0 && captions.length === 0) return undefined;
    const handle = window.setTimeout(() => {
      const current = useStudio.getState().project;
      void saveCreatorEdit(creatorEditFromProject(current, frameRef.current / Math.max(1, current.settings.fps))).catch(() => undefined);
    }, 350);
    return () => window.clearTimeout(handle);
  }, [timeline, captions, captionLanguages, activeCaptionLanguage]);

  useEffect(() => {
    void refreshRecovery();
    return () => {
      abortRef.current?.abort();
    };
  }, [refreshRecovery]);

  const onMediaPicked = async (fileList: FileList | null) => {
    const files = Array.from(fileList ?? []);
    if (mediaInputRef.current) mediaInputRef.current.value = '';
    if (files.length === 0) return;
    const before = new Set(useStudio.getState().project.inputs.map((input) => input.id));
    await handleDroppedFiles(files);
    const added = useStudio.getState().project.inputs.filter((input) => !before.has(input.id));
    let cursor = timelineDuration(creatorOf(useStudio.getState().project).timeline);
    for (const input of added) {
      const seconds = await sourceDuration(input);
      useStudio.getState().addTimelineClip(makeTimelineClip(input.id, cursor, seconds, 0, 1));
      cursor += seconds;
    }
    if (added.length > 0) {
      pushToast(`${added.length} media ${added.length === 1 ? 'source' : 'sources'} added to the timeline.`, 'success');
    }
  };

  const addSourceToTimeline = async (input: InputDef) => {
    const seconds = await sourceDuration(input);
    const start = timelineDuration(creatorOf(useStudio.getState().project).timeline);
    addTimelineClip(makeTimelineClip(input.id, start, seconds, 0, 1));
  };

  const onCaptionPicked = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (captionInputRef.current) captionInputRef.current.value = '';
    if (!file) return;
    const text = await file.text();
    const parsed = /^\s*WEBVTT/.test(text) ? parseVtt(text) : parseSrt(text);
    if (parsed.length === 0) {
      pushToast('No caption cues were found in that file.', 'warn');
      return;
    }
    const cues = parsed.map((cue) => makeCue(uid('cue'), cue.start, cue.end, cue.text, cue.lang || 'en', cue.translations ?? {}));
    updateCreator((previous) => ({ ...previous, captions: [...previous.captions, ...cues] }));
    pushToast(`${cues.length} caption ${cues.length === 1 ? 'cue' : 'cues'} imported.`, 'success');
  };

  const addCueFromForm = () => {
    const text = cueInput.trim();
    const start = Math.max(0, Number(cueStart) || 0);
    const end = Math.max(0, Number(cueEnd) || 0);
    if (!text) {
      pushToast('Enter caption text before adding a cue.', 'warn');
      return;
    }
    const translations: Record<string, string> = {};
    if (trLang.trim() && trText.trim()) translations[trLang.trim().toLowerCase()] = trText.trim();
    addCaptionCue(makeCue(uid('cue'), start, end, text, (cueLang.trim() || 'en').toLowerCase(), translations));
    setCueInput('');
    setTrText('');
  };

  const addRequiredLanguage = () => {
    const language = newLanguage.trim().toLowerCase();
    if (!language) return;
    if (!isLanguageTag(language)) {
      pushToast('Use a language tag like en, es, fr or pt-BR.', 'warn');
      return;
    }
    if (captionLanguages.includes(language)) return;
    setCaptionLanguages([...captionLanguages, language]);
    setNewLanguage('');
  };

  const removeRequiredLanguage = (language: string) => {
    setCaptionLanguages(captionLanguages.filter((item) => item !== language));
    if (activeCaptionLanguage === language) setActiveCaptionLanguage(captionLanguages.find((item) => item !== language) ?? 'en');
  };

  const downloadCaptions = (format: 'srt' | 'vtt') => {
    const result = buildCaptionExport(captions, captionLanguages, activeCaptionLanguage, duration, format);
    if (!result.ok) {
      pushToast(result.reason, 'warn');
      return;
    }
    downloadText(result.content, result.fileName, result.mimeType);
  };

  const togglePlayback = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (playing) {
      engine.pause();
      setPlaying(false);
      return;
    }
    await audioEngine.resume().catch(() => undefined);
    engine.play();
    setPlaying(true);
  };

  const seekTo = (nextFrame: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.seek(nextFrame);
    frameRef.current = Math.max(0, Math.min(engine.totalFrames - 1, Math.round(nextFrame)));
    setFrame(frameRef.current);
  };

  const runExport = async () => {
    const engine = engineRef.current;
    if (exporting) return;
    if (playing) {
      engine?.pause();
      setPlaying(false);
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setExporting(true);
    setProgress({ phase: 'preparing', frame: 0, totalFrames: Math.max(1, Math.ceil(duration * project.settings.fps)), elapsedSeconds: 0 });
    try {
      const result = await exportCreatorTimeline(project, timeline, setProgress, undefined, { signal: controller.signal });
      setLastExport({ fileName: result.fileName, receipt: result.receipt });
      setAttempt(undefined);
      pushToast(`Exported ${result.fileName} (${formatBytes(result.receipt.sizeBytes)}).`, 'success');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') pushToast('Export cancelled. Partial chunks were kept for recovery.', 'warn');
      else pushToast(`Export failed: ${error instanceof Error ? error.message : 'unknown error'}`, 'error');
    } finally {
      abortRef.current = null;
      setExporting(false);
      setProgress(null);
      void refreshRecovery();
    }
  };

  const cancelExport = () => {
    abortRef.current?.abort();
  };

  const recoverSession = async (sessionId: string) => {
    try {
      const result = await recoverCreatorExport(sessionId);
      if (result) pushToast(`Recovered ${result.fileName} (${formatBytes(result.receipt.sizeBytes)}).`, 'success');
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Recovery failed', 'error');
    } finally {
      await refreshRecovery();
    }
  };

  const discardSession = async (sessionId: string) => {
    await discardCreatorRecovery(sessionId);
    await refreshRecovery();
  };

  const currentTime = frame / Math.max(1, project.settings.fps);
  const exportFrameTotal = Math.max(1, Math.ceil(duration * project.settings.fps));
  const inputName = (inputId: string) => project.inputs.find((input) => input.id === inputId)?.name ?? 'Missing source';

  return (
    <div className="creator-shell" data-testid="creator-panel">
      <header className="creator-header">
        <div className="creator-title">
          <span className="eyebrow">CREATOR WORKFLOW</span>
          <h1>
            <Film size={18} /> Creator timeline
          </h1>
          <span className="creator-project-name">{project.name}</span>
        </div>
        <div className="creator-header-actions">
          <button type="button" className="creator-btn" onClick={toggleCreator} aria-label="Back to Live Studio" title="Back to Live Studio">
            <ArrowLeft size={15} /> Live Studio
          </button>
        </div>
      </header>

      <div className="creator-body">
        <div className="creator-main">
          <section className="creator-card creator-preview-card">
            <div className="creator-card-head">
              <h2>Preview</h2>
              <span className="creator-time" data-testid="creator-time">
                {secondsToTimecode(currentTime, project.settings.fps)} / {secondsToTimecode(duration, project.settings.fps)} · frame {frame + 1}/{totalFrames}
              </span>
            </div>
            <div className="creator-canvas-wrap">
              <canvas ref={canvasRef} aria-label="Creator preview" className="creator-canvas" />
            </div>
            <div className="creator-transport">
              <button type="button" className="creator-btn primary" onClick={() => void togglePlayback()} aria-label={playing ? 'Pause timeline' : 'Play timeline'}>
                {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Pause' : 'Play'}
              </button>
              <input
                type="range"
                className="creator-seek"
                aria-label="Timeline playhead"
                min={0}
                max={Math.max(0, totalFrames - 1)}
                step={1}
                value={Math.min(frame, Math.max(0, totalFrames - 1))}
                onChange={(event) => seekTo(Number(event.target.value))}
              />
              <span className="creator-duration">{duration.toFixed(1)}s timeline</span>
            </div>
            <div className="creator-export-row">
              <button
                type="button"
                className="creator-btn primary"
                onClick={() => void runExport()}
                disabled={exporting || !exportGate.ok}
                aria-label="Export timeline"
                title={exportGate.ok ? 'Export the timeline to WebM with a receipt' : exportGate.reason}
              >
                <Download size={15} /> {exporting ? 'Exporting…' : 'Export timeline'}
              </button>
              {exporting && (
                <button type="button" className="creator-btn danger" onClick={cancelExport} aria-label="Cancel export">
                  Cancel export
                </button>
              )}
              {exporting && progress && (
                <span className="creator-export-progress" data-testid="creator-export-progress">
                  {progress.phase}: frame {progress.frame}/{Math.max(progress.totalFrames, exportFrameTotal)} · {progress.elapsedSeconds.toFixed(1)}s
                </span>
              )}
              {!exportGate.ok && !exporting && <span className="creator-gate-reason">{exportGate.reason}</span>}
            </div>
            {lastExport && (
              <div className="creator-export-result" data-testid="creator-export-result">
                <CheckCircle2 size={15} /> Exported <strong>{lastExport.fileName}</strong> · {lastExport.receipt.sizeBytes} bytes · SHA-256{' '}
                <code data-testid="creator-export-sha">{lastExport.receipt.sha256}</code>
              </div>
            )}
          </section>

          <section className="creator-card creator-timeline-card">
            <div className="creator-card-head">
              <h2>Timeline</h2>
              <div className="creator-inline-actions">
                <label className="creator-btn">
                  <Upload size={14} /> Import media
                  <input
                    ref={mediaInputRef}
                    type="file"
                    className="creator-file-input"
                    aria-label="Import media"
                    accept="video/*,image/*,audio/*"
                    multiple
                    onChange={(event) => void onMediaPicked(event.target.files)}
                  />
                </label>
              </div>
            </div>
            <p className="creator-hint">Imported files are added to the timeline in order. Edit start, duration, trim offset and gain for each clip.</p>
            <div className="creator-clip-list" data-testid="creator-clips">
              {timeline.length === 0 && <div className="creator-empty">No clips yet. Import media or add a source below.</div>}
              {timeline.map((clip, index) => {
                const name = inputName(clip.inputId);
                return (
                  <div className="creator-clip" key={clip.id} data-testid={`creator-clip-${index}`}>
                    <div className="creator-clip-title">
                      <strong>{name}</strong>
                      <span className="creator-clip-index">Clip {index + 1}</span>
                      <button type="button" className="creator-icon-btn" onClick={() => removeTimelineClip(clip.id)} aria-label={`Remove clip ${name}`} title="Remove clip">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="creator-clip-grid">
                      <label>
                        Start (s)
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          aria-label={`Start for ${name}`}
                          value={clip.start}
                          onChange={(event) => updateTimelineClip(clip.id, { start: Math.max(0, Number(event.target.value) || 0) })}
                        />
                      </label>
                      <label>
                        Duration (s)
                        <input
                          type="number"
                          min={0.1}
                          step={0.1}
                          aria-label={`Duration for ${name}`}
                          value={clip.duration}
                          onChange={(event) => updateTimelineClip(clip.id, { duration: Math.max(0.1, Number(event.target.value) || 0.1) })}
                        />
                      </label>
                      <label>
                        Trim offset (s)
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          aria-label={`Offset for ${name}`}
                          value={clip.offset}
                          onChange={(event) => updateTimelineClip(clip.id, { offset: Math.max(0, Number(event.target.value) || 0) })}
                        />
                      </label>
                      <label>
                        Gain
                        <input
                          type="number"
                          min={0}
                          max={1}
                          step={0.05}
                          aria-label={`Gain for ${name}`}
                          value={clip.gain}
                          onChange={(event) => updateTimelineClip(clip.id, { gain: Math.max(0, Math.min(1, Number(event.target.value) || 0)) })}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="creator-sources">
              <h3>Sources</h3>
              <div className="creator-source-list">
                {sources.length === 0 && <span className="creator-empty">No media sources in this project yet.</span>}
                {sources.map((input) => (
                  <button
                    type="button"
                    key={input.id}
                    className="creator-chip-btn"
                    onClick={() => void addSourceToTimeline(input)}
                    aria-label={`Add ${input.name} to timeline`}
                  >
                    <Plus size={13} /> {input.name}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="creator-card creator-captions-card">
            <div className="creator-card-head">
              <h2>Captions &amp; localization</h2>
              <div className="creator-inline-actions">
                <label className="creator-btn">
                  <Upload size={14} /> Import SRT/VTT
                  <input
                    ref={captionInputRef}
                    type="file"
                    className="creator-file-input"
                    aria-label="Import captions"
                    accept=".srt,.vtt,text/vtt,application/x-subrip,text/plain"
                    onChange={(event) => void onCaptionPicked(event.target.files)}
                  />
                </label>
                <button type="button" className="creator-btn" onClick={() => downloadCaptions('srt')} aria-label="Download captions as SRT">
                  Download SRT
                </button>
                <button type="button" className="creator-btn" onClick={() => downloadCaptions('vtt')} aria-label="Download captions as VTT">
                  Download VTT
                </button>
              </div>
            </div>

            <div className="creator-language-row">
              <label>
                Preview language
                <select aria-label="Active caption language" value={activeCaptionLanguage} onChange={(event) => setActiveCaptionLanguage(event.target.value)}>
                  {languageOptions.map((language) => (
                    <option key={language} value={language}>
                      {language}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Required language
                <span className="creator-inline-field">
                  <input
                    type="text"
                    aria-label="Required caption language"
                    placeholder="e.g. es"
                    value={newLanguage}
                    onChange={(event) => setNewLanguage(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        addRequiredLanguage();
                      }
                    }}
                  />
                  <button type="button" className="creator-btn" onClick={addRequiredLanguage} aria-label="Add required caption language">
                    <Plus size={14} /> Add
                  </button>
                </span>
              </label>
              <div className="creator-language-chips">
                {captionLanguages.length === 0 && <span className="creator-empty">No required translation languages.</span>}
                {captionLanguages.map((language) => (
                  <span className="creator-language-chip" key={language}>
                    {language}
                    <button type="button" onClick={() => removeRequiredLanguage(language)} aria-label={`Remove required language ${language}`} title="Remove required language">
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className={`creator-qa ${qa.errors > 0 ? 'has-errors' : 'is-clean'}`} data-testid="creator-qa">
              {qa.errors > 0 ? <AlertTriangle size={15} /> : <CheckCircle2 size={15} />}
              <div>
                <strong>
                  Caption QA: {qa.errors} {qa.errors === 1 ? 'error' : 'errors'}, {qa.warnings} {qa.warnings === 1 ? 'warning' : 'warnings'}
                </strong>
                {qa.issues.length > 0 && (
                  <ul>
                    {qa.issues.slice(0, 8).map((issue, index) => (
                      <li key={`${issue.cueId}:${issue.code}:${index}`}>
                        {issue.severity}: {issue.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="creator-cue-form">
              <label>
                Start (s)
                <input type="number" min={0} step={0.1} aria-label="New cue start" value={cueStart} onChange={(event) => setCueStart(event.target.value)} />
              </label>
              <label>
                End (s)
                <input type="number" min={0} step={0.1} aria-label="New cue end" value={cueEnd} onChange={(event) => setCueEnd(event.target.value)} />
              </label>
              <label className="creator-cue-text">
                Text
                <input type="text" aria-label="New cue text" placeholder="Caption text" value={cueInput} onChange={(event) => setCueInput(event.target.value)} />
              </label>
              <label>
                Language
                <input type="text" aria-label="New cue language" value={cueLang} onChange={(event) => setCueLang(event.target.value)} />
              </label>
              <label>
                Translation language
                <input type="text" aria-label="New cue translation language" placeholder="e.g. es" value={trLang} onChange={(event) => setTrLang(event.target.value)} />
              </label>
              <label className="creator-cue-text">
                Translation
                <input type="text" aria-label="New cue translation text" placeholder="Translated caption text" value={trText} onChange={(event) => setTrText(event.target.value)} />
              </label>
              <button type="button" className="creator-btn primary" onClick={addCueFromForm} aria-label="Add caption cue">
                <Plus size={14} /> Add cue
              </button>
            </div>

            <div className="creator-cue-list" data-testid="creator-cues">
              {captions.length === 0 && <div className="creator-empty">No caption cues yet.</div>}
              {captions.map((cue, index) => {
                const requiredTranslations = captionLanguages.filter((language) => language && language !== cue.lang);
                return (
                  <div className="creator-cue" key={cue.id} data-testid={`creator-cue-${index}`}>
                    <div className="creator-cue-row">
                      <span className="creator-clip-index">Cue {index + 1}</span>
                      <label>
                        Start
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          aria-label={`Cue ${index + 1} start`}
                          value={cue.start}
                          onChange={(event) => updateCaptionCue(cue.id, { start: Math.max(0, Number(event.target.value) || 0) })}
                        />
                      </label>
                      <label>
                        End
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          aria-label={`Cue ${index + 1} end`}
                          value={cue.end}
                          onChange={(event) => updateCaptionCue(cue.id, { end: Math.max(0, Number(event.target.value) || 0) })}
                        />
                      </label>
                      <label>
                        Language
                        <input
                          type="text"
                          aria-label={`Cue ${index + 1} language`}
                          value={cue.lang}
                          onChange={(event) => updateCaptionCue(cue.id, { lang: event.target.value.trim().toLowerCase() || 'en' })}
                        />
                      </label>
                      <button type="button" className="creator-icon-btn" onClick={() => removeCaptionCue(cue.id)} aria-label={`Remove cue ${index + 1}`} title="Remove cue">
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <label className="creator-cue-text-row">
                      Text
                      <input
                        type="text"
                        aria-label={`Cue ${index + 1} text`}
                        value={cue.text}
                        onChange={(event) => updateCaptionCue(cue.id, { text: event.target.value })}
                      />
                    </label>
                    {requiredTranslations.length > 0 && (
                      <div className="creator-cue-translations">
                        {requiredTranslations.map((language) => (
                          <label key={language} className="creator-cue-text-row">
                            Translation ({language})
                            <input
                              type="text"
                              aria-label={`Cue ${index + 1} translation ${language}`}
                              value={cue.translations?.[language] ?? ''}
                              onChange={(event) =>
                                updateCaptionCue(cue.id, { translations: { ...(cue.translations ?? {}), [language]: event.target.value } })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="creator-side">
          <section className="creator-card creator-recovery-card">
            <div className="creator-card-head">
              <h2>
                <RotateCcw size={15} /> Export recovery
              </h2>
              <button type="button" className="creator-btn" onClick={() => void refreshRecovery()} aria-label="Refresh recovery list">
                Refresh
              </button>
            </div>
            {attempt && (
              <div className="creator-attempt" data-testid="creator-attempt">
                <AlertTriangle size={14} />
                <div>
                  <strong>
                    Last export {attempt.status}: {attempt.reason}
                  </strong>
                  <span>
                    {attempt.chunkCount} chunks · {formatBytes(attempt.totalBytes)}
                  </span>
                </div>
              </div>
            )}
            <div className="creator-recovery-list" data-testid="creator-recoveries">
              {recoveries.length === 0 && <div className="creator-empty">No recoverable exports. Interrupted exports keep their chunks here.</div>}
              {recoveries.map((session) => {
                const recovered = session.status === 'recovered';
                return (
                  <div className="creator-recovery-row" key={session.id} data-testid="creator-recovery-row">
                    <div>
                      <strong>{session.name}</strong>
                      <span>
                        {session.status} · {session.chunkCount} chunks · {formatBytes(session.totalBytes)}
                      </span>
                    </div>
                    <div className="creator-recovery-actions">
                      {!recovered && (
                        <button
                          type="button"
                          className="creator-btn primary"
                          onClick={() => void recoverSession(session.id)}
                          aria-label={`Recover ${session.name}`}
                        >
                          <Download size={14} /> Recover
                        </button>
                      )}
                      <button
                        type="button"
                        className="creator-btn danger"
                        onClick={() => void discardSession(session.id)}
                        aria-label={`Discard ${session.name}`}
                      >
                        <Trash2 size={14} /> Discard
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="creator-card creator-summary-card">
            <h2>Export summary</h2>
            <dl>
              <div>
                <dt>Timeline</dt>
                <dd>
                  {timeline.length} {timeline.length === 1 ? 'clip' : 'clips'} · {duration.toFixed(2)}s
                </dd>
              </div>
              <div>
                <dt>Captions</dt>
                <dd>
                  {captions.length} {captions.length === 1 ? 'cue' : 'cues'} · {captionLanguages.length} required{' '}
                  {captionLanguages.length === 1 ? 'language' : 'languages'}
                </dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>
                  {project.settings.width}×{project.settings.height} · {project.settings.fps} fps · WebM
                </dd>
              </div>
              <div>
                <dt>Output name</dt>
                <dd>{fileNameBase(project.name, 'creator')}-&lt;timestamp&gt;.webm + .receipt.json</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
