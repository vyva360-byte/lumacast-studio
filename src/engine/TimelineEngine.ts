import type { CaptionCue, InputDef, Project, TimelineClip } from '../types';
import { getMediaRuntime } from '../lib/media';
import { audioEngine } from '../audio/AudioEngine';
import { renderCreatorInput } from './CreatorRenderer';
import { activeClipAt, normalizeTimeline, sourceTimeForClip } from '../lib/timeline';
import { captionAt } from '../lib/captions';
import { drawCaption } from '../lib/captionsCanvas';
import { clamp } from '../lib/utils';

export interface TimelineEngineOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  captions?: CaptionCue[];
  captionLanguage?: string;
  onFrame?: (state: { frame: number; totalFrames: number; time: number; clip?: TimelineClip }) => void;
  onEnded?: () => void;
  /** Called after pixels for the current frame have been drawn. */
  onRendered?: () => void;
}

/**
 * Creator timeline player/exporter. It seeks real media elements to each clip's
 * trimmed source time, draws them through the creator renderer, and routes clip
 * gain through AudioEngine so preview and exported output contain real audio.
 */
export class TimelineEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width: number;
  private height: number;
  private fps: number;
  private clips: TimelineClip[] = [];
  private frame = 0;
  private running = false;
  private raf = 0;
  private playStartedAt = 0;
  private playStartFrame = 0;
  private lastRenderedFrame = -1;
  private project: Project;
  private onFrame?: TimelineEngineOptions['onFrame'];
  private onEnded?: () => void;
  private onRendered?: () => void;
  private activeClipId: string | null = null;
  private captions: CaptionCue[] = [];
  private captionLanguage = '';
  private lastCaption = '';

  constructor(project: Project, options: TimelineEngineOptions) {
    this.project = project;
    this.canvas = options.canvas;
    this.width = options.width;
    this.height = options.height;
    this.fps = Math.max(1, options.fps);
    this.onFrame = options.onFrame;
    this.onEnded = options.onEnded;
    this.onRendered = options.onRendered;
    this.captions = options.captions ?? [];
    this.captionLanguage = options.captionLanguage ?? '';
    this.canvas.width = options.width;
    this.canvas.height = options.height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
  }

  setProject(project: Project): void {
    this.project = project;
  }

  setClips(clips: TimelineClip[]): void {
    this.clips = normalizeTimeline(clips);
    this.frame = 0;
    this.lastRenderedFrame = -1;
    this.activeClipId = null;
  }

  setCaptions(captions: CaptionCue[], language: string): void {
    this.captions = captions;
    this.captionLanguage = language;
    this.lastRenderedFrame = -1;
  }

  get totalFrames(): number {
    const duration = this.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
    return Math.max(1, Math.ceil(duration * this.fps));
  }

  get currentTime(): number {
    return this.frame / this.fps;
  }

  get activeClip(): TimelineClip | undefined {
    return activeClipAt(this.clips, this.currentTime);
  }

  seek(frame: number): void {
    const next = Math.max(0, Math.min(this.totalFrames - 1, Math.round(frame)));
    this.frame = next;
    this.lastRenderedFrame = -1;
    this.renderFrame();
  }

  play(): void {
    if (this.running) return;
    this.running = true;
    this.playStartedAt = performance.now();
    this.playStartFrame = this.frame;
    this.lastRenderedFrame = -1;
    this.renderFrame();
    this.schedule();
  }

  pause(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.pauseAudio();
  }

  /** Start media explicitly and surface autoplay/decode failures to the caller. */
  startAudio(): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const clip of this.clips) {
      const input = this.project.inputs.find((item) => item.id === clip.inputId);
      if (!input?.hasAudio) continue;
      const runtime = getMediaRuntime(input.id);
      const media = input.type === 'audio' ? runtime?.audio : runtime?.video;
      if (media) {
        media.muted = false;
        media.volume = 1;
        pending.push(media.play().then(() => undefined));
      }
    }
    return Promise.all(pending).then(() => undefined);
  }

  stop(): void {
    this.pause();
    this.frame = 0;
    this.lastRenderedFrame = -1;
    this.renderFrame();
  }

  private schedule(): void {
    if (!this.running) return;
    this.raf = requestAnimationFrame(() => this.tick());
  }

  private tick(): void {
    if (!this.running) return;
    const elapsedFrames = Math.floor(((performance.now() - this.playStartedAt) / 1000) * this.fps);
    const next = this.playStartFrame + elapsedFrames;
    if (next >= this.totalFrames) {
      this.frame = this.totalFrames - 1;
      this.renderFrame();
      this.running = false;
      this.pauseAudio();
      this.onFrame?.({ frame: this.frame, totalFrames: this.totalFrames, time: this.currentTime, clip: this.activeClip });
      this.onEnded?.();
      return;
    }
    this.frame = next;
    if (this.frame !== this.lastRenderedFrame) this.renderFrame();
    this.schedule();
  }

  renderFrame(): void {
    const clip = this.activeClip;
    if (!clip) {
      this.ctx.fillStyle = '#000';
      this.ctx.fillRect(0, 0, this.width, this.height);
      this.drawCaption(undefined);
      this.onFrame?.({ frame: this.frame, totalFrames: this.totalFrames, time: this.currentTime });
      this.lastRenderedFrame = this.frame;
      this.onRendered?.();
      return;
    }
    const input = this.project.inputs.find((item) => item.id === clip.inputId);
    if (!input) {
      this.ctx.fillStyle = '#111';
      this.ctx.fillRect(0, 0, this.width, this.height);
      this.lastRenderedFrame = this.frame;
      this.onRendered?.();
      return;
    }
    const sourceTime = sourceTimeForClip(clip, this.currentTime);
    const gain = this.syncSource(input, sourceTime, clip);
    if (this.running) {
      // Only the active clip is audible; clip gain combines with the input's own volume.
      const mix = new Map<string, number>();
      mix.set(input.id, gain);
      audioEngine.setCreatorMix(mix);
    }
    renderCreatorInput(this.ctx, input, this.width, this.height, sourceTime);
    this.drawCaption(captionAt(this.captions, this.captionLanguage, this.currentTime));
    this.onFrame?.({ frame: this.frame, totalFrames: this.totalFrames, time: this.currentTime, clip });
    this.lastRenderedFrame = this.frame;
    this.onRendered?.();
  }

  private drawCaption(cue: CaptionCue | undefined): void {
    const text = cue ? (this.captionLanguage === cue.lang ? cue.text : cue.translations?.[this.captionLanguage] ?? '') : '';
    if (text !== this.lastCaption || text) drawCaption(this.ctx, text, this.width, this.height);
    this.lastCaption = text;
  }

  /** Seeks and plays/pauses the active clip's real media element. Returns the effective clip gain. */
  private syncSource(input: InputDef, sourceTime: number, clip: TimelineClip): number {
    const runtime = getMediaRuntime(input.id);
    const gain = clamp((input.muted ? 0 : input.volume) * clip.gain);
    if (input.type === 'video' && runtime?.video) {
      const video = runtime.video;
      video.loop = false;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const target = Math.max(0, Math.min(sourceTime, duration > 0 ? Math.max(0, duration - 0.001) : sourceTime));
      if (clip.id !== this.activeClipId || Math.abs(video.currentTime - target) > 0.08) {
        try {
          video.currentTime = target;
        } catch {
          // The element is not seekable yet.
        }
      }
      if (this.running) {
        if (video.paused) void video.play().catch(() => undefined);
      } else if (!video.paused) {
        video.pause();
      }
      if (input.hasAudio) {
        video.muted = false;
        video.volume = 1;
      }
    } else if (input.type === 'audio' && runtime?.audio) {
      const audio = runtime.audio;
      audio.loop = false;
      const target = Math.max(0, sourceTime);
      if (clip.id !== this.activeClipId || Math.abs(audio.currentTime - target) > 0.12) {
        try {
          audio.currentTime = target;
        } catch {
          // The element is not seekable yet.
        }
      }
      if (this.running) {
        if (audio.paused) void audio.play().catch(() => undefined);
      } else if (!audio.paused) {
        audio.pause();
      }
    }
    if (clip.id !== this.activeClipId) {
      this.pauseInactive(clip.id);
      this.activeClipId = clip.id;
    }
    return gain;
  }

  private pauseInactive(nextClipId: string): void {
    const nextInputId = this.clips.find((clip) => clip.id === nextClipId)?.inputId;
    for (const clip of this.clips) {
      // Clips that share one source share one media element; never pause the active source.
      if (clip.id === nextClipId || clip.inputId === nextInputId) continue;
      const runtime = getMediaRuntime(clip.inputId);
      try {
        runtime?.video?.pause();
      } catch {
        // already paused
      }
      try {
        runtime?.audio?.pause();
      } catch {
        // already paused
      }
    }
  }

  private pauseAudio(): void {
    for (const clip of this.clips) {
      const runtime = getMediaRuntime(clip.inputId);
      try {
        runtime?.video?.pause();
      } catch {
        // already paused
      }
      try {
        runtime?.audio?.pause();
      } catch {
        // already paused
      }
    }
    audioEngine.setCreatorMix(null);
  }
}
