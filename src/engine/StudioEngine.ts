import { audioEngine } from '../audio/AudioEngine';
import { getDemoImage } from '../lib/demoAssets';
import { getMediaRuntime } from '../lib/media';
import { multiviewMeterRects, multiviewPage, multiviewRects } from '../lib/multiview';
import { drawTitle } from '../lib/titles';
import { clamp, coverCrop, easeInOut, easeOut, hexToRgb, lerp, presetBox, smoothstep, uid } from '../lib/utils';
import { useStudio } from '../state/store';
import type {
  Box,
  InputDef,
  LayerPreset,
  Output2Settings,
  Project,
  ReplayClip,
  ReplayClipMeta,
  ReplayFrame,
  TransitionType,
} from '../types';
import { drawAudioCard, drawChecker, drawDemoFeed, drawPlaceholder, rr } from './feeds';

interface TransitionState {
  fromId: string | null;
  toId: string | null;
  type: TransitionType;
  manual: boolean;
  start: number;
  duration: number;
  progress: number;
  fromBaseline: number;
  toBaseline: number;
  settle?: { from: number; to: number; start: number; dur: number; cancel: boolean };
}

interface LayerBuffer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

interface ReplayRuntime extends ReplayClipMeta {
  frames: ReplayFrame[];
  urls: string[];
  images: Map<number, HTMLImageElement>;
  width: number;
  height: number;
}

interface ReplayPlayback {
  nonce: number;
  start: number;
}

const MAX_DEPTH = 3;
const REPLAY_MAX_AGE = 30;
const REPLAY_INTERVAL = 0.1;
const MV_WIDTH = 1600;
const MV_HEIGHT = 900;
const MV_MARGIN = 18;
const MV_GAP = 12;
const MV_SANS = '"Inter Variable", "Inter", system-ui, "Segoe UI", sans-serif';
const MV_MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export class StudioEngine {
  private initialized = false;
  private raf = 0;
  private unsubscribe: (() => void) | null = null;

  private W = 1280;
  private H = 720;
  private programBuffer!: HTMLCanvasElement;
  private pctx!: CanvasRenderingContext2D;
  private previewBuffer!: HTMLCanvasElement;
  private vctx!: CanvasRenderingContext2D;
  private bufFrom!: HTMLCanvasElement;
  private bufTo!: HTMLCanvasElement;
  private tctxFrom!: CanvasRenderingContext2D;
  private tctxTo!: CanvasRenderingContext2D;
  private replaySnap!: HTMLCanvasElement;
  private mvScratch: HTMLCanvasElement | null = null;

  private layerCache = new Map<string, LayerBuffer>();
  private keyCache = new Map<string, LayerBuffer>();

  private programDisplays = new Set<HTMLCanvasElement>();
  private previewDisplays = new Set<HTMLCanvasElement>();

  private transition: TransitionState | null = null;
  private hasRendered = false;
  private lastRender = 0;
  private lastNow = 0;
  private ftbLevel = 0;

  private programBase = new Map<string, number>();
  private previewBase = new Map<string, number>();
  private overlayBaselines = new Map<string, number>();
  private prevOverlayIds: (string | null)[] = [null, null, null, null];

  private replayLibrary = new Map<string, ReplayRuntime>();
  private replayPlayback = new Map<string, ReplayPlayback>();
  private replayCounter = 0;

  private replayCapturing = false;
  private capturingBusy = false;
  private replayFrames: ReplayFrame[] = [];
  private nextReplayAt = 0;

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    this.programBuffer = makeCanvas(1280, 720);
    this.previewBuffer = makeCanvas(1280, 720);
    this.bufFrom = makeCanvas(1280, 720);
    this.bufTo = makeCanvas(1280, 720);
    this.replaySnap = makeCanvas(640, 360);

    const state = useStudio.getState();
    this.resize(state.project.settings.width, state.project.settings.height);
    this.setReplayCapture(state.replay.armed);

    this.unsubscribe = useStudio.subscribe((next, prev) => {
      if (next.replay.armed !== prev.replay.armed) this.setReplayCapture(next.replay.armed);
      const a = next.project.settings;
      const b = prev.project.settings;
      if (a.width !== b.width || a.height !== b.height) {
        this.resize(a.width, a.height);
      } else if (a.fps !== b.fps) {
        // Applied automatically on the next frame.
      }
    });

    this.raf = requestAnimationFrame(this.loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.initialized = false;
  }

  private resize(width: number, height: number): void {
    const W = Math.max(320, Math.round(width));
    const H = Math.max(180, Math.round(height));
    this.W = W;
    this.H = H;

    this.programBuffer.width = W;
    this.programBuffer.height = H;
    this.previewBuffer.width = W;
    this.previewBuffer.height = H;
    this.bufFrom.width = W;
    this.bufFrom.height = H;
    this.bufTo.width = W;
    this.bufTo.height = H;
    this.pctx = this.programBuffer.getContext('2d', { alpha: false })!;
    this.vctx = this.previewBuffer.getContext('2d', { alpha: false })!;
    this.tctxFrom = this.bufFrom.getContext('2d', { alpha: false })!;
    this.tctxTo = this.bufTo.getContext('2d', { alpha: false })!;

    const snapW = Math.min(640, W);
    this.replaySnap.width = snapW;
    this.replaySnap.height = Math.max(2, Math.round((snapW * H) / W));

    this.layerCache.clear();
    this.keyCache.clear();

    for (const canvas of this.programDisplays) {
      canvas.width = W;
      canvas.height = H;
    }
    for (const canvas of this.previewDisplays) {
      canvas.width = W;
      canvas.height = H;
    }
  }

  addProgramDisplay(canvas: HTMLCanvasElement): void {
    canvas.width = this.W;
    canvas.height = this.H;
    this.programDisplays.add(canvas);
  }

  removeProgramDisplay(canvas: HTMLCanvasElement): void {
    this.programDisplays.delete(canvas);
  }

  addPreviewDisplay(canvas: HTMLCanvasElement): void {
    canvas.width = this.W;
    canvas.height = this.H;
    this.previewDisplays.add(canvas);
  }

  removePreviewDisplay(canvas: HTMLCanvasElement): void {
    this.previewDisplays.delete(canvas);
  }

  getProgramBuffer(): HTMLCanvasElement {
    return this.programBuffer;
  }

  captureProgramStream(fps?: number): MediaStream {
    const rate = Math.min(60, Math.max(24, Math.round(fps ?? useStudio.getState().project.settings.fps)));
    return this.programBuffer.captureStream(rate);
  }

  /** Draws one page of the multiview grid (inputs in deck order) into a 1600x900 canvas. */
  renderMultiview(target: HTMLCanvasElement, page = 0): { pages: number; page: number } {
    const state = useStudio.getState();
    const project = state.project;
    const { items, page: currentPage, grid } = multiviewPage(project.inputs, page);
    if (target.width !== MV_WIDTH || target.height !== MV_HEIGHT) {
      target.width = MV_WIDTH;
      target.height = MV_HEIGHT;
    }
    const ctx = target.getContext('2d');
    if (!ctx) return { pages: grid.pages, page: currentPage };

    const now = performance.now() / 1000;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = '#05090e';
    ctx.fillRect(0, 0, MV_WIDTH, MV_HEIGHT);

    const rects = multiviewRects(grid.cols, grid.rows, MV_WIDTH, MV_HEIGHT, MV_MARGIN, MV_GAP);
    if (!this.mvScratch) this.mvScratch = makeCanvas(480, 270);
    const scratch = this.mvScratch;
    const sw = scratch.width;
    const sh = scratch.height;
    const sctx = scratch.getContext('2d');
    const radius = Math.max(6, Math.round(MV_WIDTH * 0.007));
    const baseIndex = currentPage * grid.pageSize;

    for (let i = 0; i < rects.length; i += 1) {
      const rect = rects[i];
      if (i >= items.length) {
        ctx.save();
        rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.022)';
        ctx.fill();
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.stroke();
        ctx.restore();
        continue;
      }

      const input = items[i];
      const isProgram = project.programId === input.id;
      const isPreview = project.previewId === input.id;
      const overlayChannels: number[] = [];
      project.overlays.forEach((id, channel) => {
        if (id === input.id && project.overlayActive[channel]) overlayChannels.push(channel);
      });
      const meter = input.hasAudio ? multiviewMeterRects(rect) : null;
      const levels = meter ? audioEngine.getInputLevels(input.id) : null;

      if (sctx) {
        sctx.save();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.globalAlpha = 1;
        sctx.globalCompositeOperation = 'source-over';
        sctx.filter = 'none';
        sctx.clearRect(0, 0, sw, sh);
        sctx.fillStyle = '#04070b';
        sctx.fillRect(0, 0, sw, sh);
        this.renderInput(sctx, input, sw, sh, now, { baseline: now - 3, depth: 0 });
        sctx.restore();
      }

      ctx.save();
      rr(ctx, rect.x, rect.y, rect.w, rect.h, radius);
      ctx.clip();
      ctx.fillStyle = '#04070b';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.drawImage(scratch, 0, 0, sw, sh, rect.x, rect.y, rect.w, rect.h);

      // Bottom name plate with the input number and name.
      const plateH = Math.min(64, rect.h * 0.3);
      const plateGrad = ctx.createLinearGradient(0, rect.y + rect.h - plateH, 0, rect.y + rect.h);
      plateGrad.addColorStop(0, 'rgba(3, 7, 11, 0)');
      plateGrad.addColorStop(0.45, 'rgba(3, 7, 11, 0.68)');
      plateGrad.addColorStop(1, 'rgba(3, 7, 11, 0.94)');
      ctx.fillStyle = plateGrad;
      ctx.fillRect(rect.x, rect.y + rect.h - plateH, rect.w, plateH);

      const chip = 22;
      const chipX = rect.x + 10;
      const chipY = rect.y + rect.h - chip - 10;
      rr(ctx, chipX, chipY, chip, chip, 5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fill();
      ctx.fillStyle = '#eef2f4';
      ctx.font = `800 12px ${MV_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(baseIndex + i + 1), chipX + chip / 2, chipY + chip / 2 + 0.5);

      ctx.font = `700 15px ${MV_SANS}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f5f7f4';
      const nameStart = chipX + chip + 8;
      const nameMax = meter
        ? Math.max(24, meter.left.x - 10 - nameStart)
        : Math.max(24, rect.w - (chip + 10 + 8) - 12);
      ctx.fillText(this.truncateText(ctx, input.name, nameMax), nameStart, chipY + chip / 2 + 0.5);

      // Stereo audio level bars sit at the right edge of the name plate for channels with audio.
      if (meter && levels) {
        const drawMeterBar = (bar: { x: number; y: number; w: number; h: number }, level: number) => {
          const radius = Math.min(bar.w / 2, 2);
          rr(ctx, bar.x, bar.y, bar.w, bar.h, radius);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.fill();
          const value = clamp(level);
          if (value > 0.015) {
            const fillH = Math.max(1.5, bar.h * value);
            rr(ctx, bar.x, bar.y + bar.h - fillH, bar.w, fillH, radius);
            ctx.fillStyle = '#38e08f';
            ctx.fill();
          }
        };
        drawMeterBar(meter.left, levels.l);
        drawMeterBar(meter.right, levels.r);
      }

      // Tally pills in the top-right corner.
      const pills: { text: string; bg: string; fg: string }[] = [];
      if (isProgram) pills.push({ text: 'PGM', bg: '#38e08f', fg: '#052216' });
      if (isPreview) pills.push({ text: 'PVW', bg: '#ffb340', fg: '#221503' });
      for (const channel of overlayChannels) pills.push({ text: `OV ${channel + 1}`, bg: '#c8f560', fg: '#0b1305' });
      if (pills.length > 0) {
        ctx.font = `800 12px ${MV_MONO}`;
        const pillH = 22;
        const padX = 7;
        const pillGap = 5;
        const widths = pills.map((item) => Math.ceil(ctx.measureText(item.text).width) + padX * 2);
        const total = widths.reduce((sum, width) => sum + width, 0) + pillGap * (pills.length - 1);
        let px = rect.x + rect.w - 10 - total;
        const py = rect.y + 10;
        for (let p = 0; p < pills.length; p += 1) {
          rr(ctx, px, py, widths[p], pillH, 5);
          ctx.fillStyle = pills[p].bg;
          ctx.fill();
          ctx.fillStyle = pills[p].fg;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pills[p].text, px + widths[p] / 2, py + pillH / 2 + 0.5);
          px += widths[p] + pillGap;
        }
      }
      ctx.restore();

      const border = isProgram
        ? '#38e08f'
        : isPreview
          ? '#ffb340'
          : overlayChannels.length > 0
            ? '#c8f560'
            : 'rgba(255, 255, 255, 0.14)';
      ctx.save();
      rr(ctx, rect.x + 2, rect.y + 2, rect.w - 4, rect.h - 4, Math.max(2, radius - 2));
      ctx.lineWidth = 4;
      ctx.strokeStyle = border;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    return { pages: grid.pages, page: currentPage };
  }

  /** Draws the Output 2 source at project resolution into a window canvas. */
  renderOutputFrame(target: HTMLCanvasElement, source: Output2Settings): void {
    const state = useStudio.getState();
    const project = state.project;
    const W = this.W;
    const H = this.H;
    if (target.width !== W || target.height !== H) {
      target.width = W;
      target.height = H;
    }
    const ctx = target.getContext('2d');
    if (!ctx) return;
    const now = performance.now() / 1000;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    if (source.source === 'preview') {
      ctx.drawImage(this.previewBuffer, 0, 0, W, H);
    } else if (source.source === 'input') {
      ctx.fillStyle = '#04070b';
      ctx.fillRect(0, 0, W, H);
      const input = source.inputId ? project.inputs.find((item) => item.id === source.inputId) : null;
      if (input) this.renderInput(ctx, input, W, H, now, { baseline: now - 3, depth: 0 });
      else drawPlaceholder(ctx, W, H, 'OUTPUT 2', 'Source not found');
    } else {
      ctx.drawImage(this.programBuffer, 0, 0, W, H);
    }
    ctx.restore();
  }

  private truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? `${text.slice(0, lo)}…` : '…';
  }

  nowSeconds(): number {
    return performance.now() / 1000;
  }

  // ---------------------------------------------------------------- switching

  startTransition(fromId: string | null, toId: string | null, type: TransitionType, durationMs: number, now = this.nowSeconds()): void {
    this.transition = {
      fromId,
      toId,
      type,
      manual: false,
      start: now,
      duration: Math.max(0.08, durationMs / 1000),
      progress: 0,
      fromBaseline: this.programBase.get(fromId ?? '') ?? now - 3,
      toBaseline: this.previewBase.get(toId ?? '') ?? now - 3,
    };
  }

  beginManual(fromId: string | null, toId: string | null, type: TransitionType): void {
    const now = this.nowSeconds();
    this.transition = {
      fromId,
      toId,
      type,
      manual: true,
      start: now,
      duration: 0,
      progress: 0,
      fromBaseline: this.programBase.get(fromId ?? '') ?? now - 3,
      toBaseline: this.previewBase.get(toId ?? '') ?? now - 3,
    };
  }

  isManualTransition(): boolean {
    return !!this.transition?.manual;
  }

  setManualProgress(progress: number): void {
    const tr = this.transition;
    if (!tr?.manual) return;
    tr.settle = undefined;
    tr.progress = clamp(progress);
  }

  regrabManual(progress: number): void {
    const tr = this.transition;
    if (!tr?.manual) return;
    tr.settle = undefined;
    tr.progress = clamp(progress);
  }

  releaseManual(progress: number): void {
    const tr = this.transition;
    if (!tr?.manual) return;
    const target = progress >= 0.5 ? 1 : 0;
    tr.settle = {
      from: tr.progress,
      to: target,
      start: this.nowSeconds(),
      dur: 0.12 + 0.14 * Math.abs(target - tr.progress),
      cancel: target === 0,
    };
  }

  completeTransitionNow(): void {
    // Program/preview buses were already swapped when the transition began.
    // Dropping the active transition therefore commits the new program source.
    this.transition = null;
  }

  // ------------------------------------------------------------------- replay

  private setReplayCapture(armed: boolean): void {
    if (armed && !this.replayCapturing) {
      this.replayFrames = [];
      this.nextReplayAt = 0;
      this.capturingBusy = false;
    }
    this.replayCapturing = armed;
    if (!armed) {
      this.replayFrames = [];
      this.capturingBusy = false;
    }
  }

  getReplayStatus(): { armed: boolean; frameCount: number; oldest: number | null; newest: number | null; maxAge: number } {
    const frames = this.replayFrames;
    return {
      armed: this.replayCapturing,
      frameCount: frames.length,
      oldest: frames[0]?.t ?? null,
      newest: frames[frames.length - 1]?.t ?? null,
      maxAge: REPLAY_MAX_AGE,
    };
  }

  createReplayClip(opts: { markIn?: number | null; markOut?: number | null; presetSeconds?: number }): { clip: ReplayClip; meta: ReplayClipMeta } | null {
    if (!this.replayCapturing) return null;
    const now = this.nowSeconds();
    const preset = opts.presetSeconds ?? 10;
    let start: number;
    let end: number;

    if (opts.markIn != null && opts.markOut != null) {
      start = Math.min(opts.markIn, opts.markOut);
      end = Math.max(opts.markIn, opts.markOut);
    } else if (opts.markIn != null) {
      start = opts.markIn;
      end = now;
    } else if (opts.markOut != null) {
      end = opts.markOut;
      start = end - preset;
    } else {
      end = now;
      start = now - preset;
    }
    end = Math.min(end, now);
    if (end - start < 0.5) {
      end = now;
      start = now - Math.max(1, preset);
    }
    start = Math.max(start, now - REPLAY_MAX_AGE);

    const selected = this.replayFrames.filter((f) => f.t >= start - 0.02 && f.t <= end + 0.03).sort((a, b) => a.t - b.t);
    if (selected.length < 2) return null;

    const firstT = selected[0].t;
    const lastT = selected[selected.length - 1].t;
    const duration = Math.max(0.5, lastT - firstT + REPLAY_INTERVAL);
    const frames = selected.map((f) => ({ t: Math.max(0, f.t - firstT), blob: f.blob }));
    const id = uid('replay');
    this.replayCounter += 1;
    const name = `Replay ${String(this.replayCounter).padStart(2, '0')}`;
    const urls = frames.map((f) => URL.createObjectURL(f.blob));
    const runtime: ReplayRuntime = {
      id,
      name,
      duration,
      createdAt: Date.now(),
      speed: 0.5,
      frames,
      urls,
      images: new Map(),
      width: this.replaySnap.width,
      height: this.replaySnap.height,
    };
    this.replayLibrary.set(id, runtime);
    while (this.replayLibrary.size > 12) {
      const oldest = this.replayLibrary.keys().next().value as string | undefined;
      if (!oldest) break;
      this.disposeReplayClip(oldest);
    }

    const meta: ReplayClipMeta = { id, name, duration, createdAt: runtime.createdAt, speed: 0.5 };
    const clip: ReplayClip = { ...meta, frames, width: runtime.width, height: runtime.height };
    return { clip, meta };
  }

  disposeReplayClip(id: string): void {
    const runtime = this.replayLibrary.get(id);
    if (!runtime) return;
    runtime.urls.forEach((url) => URL.revokeObjectURL(url));
    runtime.images.clear();
    this.replayLibrary.delete(id);
  }

  disposeAllReplays(): void {
    for (const id of [...this.replayLibrary.keys()]) this.disposeReplayClip(id);
    this.replayPlayback.clear();
    this.replayCounter = 0;
  }

  private maybeCaptureReplay(now: number): void {
    if (!this.replayCapturing || this.capturingBusy) return;
    if (!useStudio.getState().replay.armed) return;
    if (now < this.nextReplayAt) return;
    this.nextReplayAt = now + REPLAY_INTERVAL;

    const snap = this.replaySnap;
    const sctx = snap.getContext('2d');
    if (!sctx) return;
    sctx.drawImage(this.programBuffer, 0, 0, snap.width, snap.height);
    const capturedAt = now;
    this.capturingBusy = true;
    snap.toBlob(
      (blob) => {
        this.capturingBusy = false;
        if (!blob || !this.replayCapturing || !useStudio.getState().replay.armed) return;
        this.replayFrames.push({ t: capturedAt, blob });
        const cutoff = capturedAt - REPLAY_MAX_AGE - 0.05;
        while (this.replayFrames.length && this.replayFrames[0].t < cutoff) this.replayFrames.shift();
        const maxFrames = Math.ceil(REPLAY_MAX_AGE / REPLAY_INTERVAL) + 8;
        if (this.replayFrames.length > maxFrames) this.replayFrames.splice(0, this.replayFrames.length - maxFrames);
      },
      'image/jpeg',
      0.74,
    );
  }

  // ---------------------------------------------------------------- render loop

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now() / 1000;
    const targetFps = Math.max(24, Math.min(60, useStudio.getState().project.settings.fps));
    const minInterval = (1 / targetFps) * 0.82;
    if (now - this.lastRender < minInterval) return;
    this.lastRender = now;
    this.render(now);
  };

  private ensureBaseBaseline(role: 'program' | 'preview', id: string | null, now: number): number {
    if (!id) return now - 3;
    const map = role === 'program' ? this.programBase : this.previewBase;
    const existing = map.get(id);
    if (existing !== undefined) return existing;
    const baseline = this.hasRendered ? now : now - 3;
    map.set(id, baseline);
    return baseline;
  }

  private syncOverlayBaselines(project: Project, now: number): void {
    const active = project.overlays.map((id, i) => (id && project.overlayActive[i] ? id : null));
    if (!this.hasRendered) {
      active.forEach((id) => {
        if (id) this.overlayBaselines.set(id, now - 3);
      });
    } else {
      active.forEach((id, i) => {
        if (id && this.prevOverlayIds[i] !== id) this.overlayBaselines.set(id, now);
      });
    }
    // Drop stale baselines for inputs that are no longer assigned.
    const stillAssigned = new Set(project.overlays.filter(Boolean) as string[]);
    for (const id of [...this.overlayBaselines.keys()]) {
      if (!stillAssigned.has(id)) this.overlayBaselines.delete(id);
    }
    this.prevOverlayIds = active;
  }

  private updateTransition(now: number): void {
    const tr = this.transition;
    if (!tr) return;
    if (tr.settle) {
      const s = tr.settle;
      const t = clamp((now - s.start) / s.dur);
      tr.progress = lerp(s.from, s.to, easeOut(t));
      if (t >= 1) {
        const cancel = s.cancel;
        this.transition = null;
        if (cancel) useStudio.getState().swapBuses();
      }
      return;
    }
    if (tr.manual) return;
    const raw = tr.duration <= 0 ? 1 : (now - tr.start) / tr.duration;
    tr.progress = clamp(raw);
    if (raw >= 1) this.transition = null;
  }

  private render(now: number): void {
    const state = useStudio.getState();
    const project = state.project;

    if (project.settings.width !== this.W || project.settings.height !== this.H) {
      this.resize(project.settings.width, project.settings.height);
    }

    const dt = Math.min(0.15, Math.max(0, now - this.lastNow));
    this.lastNow = now;

    this.syncOverlayBaselines(project, now);
    const programBaseline = this.ensureBaseBaseline('program', project.programId, now);
    const previewBaseline = this.ensureBaseBaseline('preview', project.previewId, now);

    this.updateTransition(now);

    const pctx = this.pctx;
    pctx.save();
    pctx.globalAlpha = 1;
    pctx.globalCompositeOperation = 'source-over';
    pctx.filter = 'none';

    const tr = this.transition;
    if (tr) {
      this.renderBase(this.tctxFrom, tr.fromId, this.W, this.H, now, tr.fromBaseline, 'No source');
      this.renderBase(this.tctxTo, tr.toId, this.W, this.H, now, tr.toBaseline, 'No source');
      this.drawTransition(pctx, this.bufFrom, this.bufTo, tr.type, tr.progress);
    } else {
      this.renderBase(pctx, project.programId, this.W, this.H, now, programBaseline, 'No source selected');
    }

    // Active overlay channels sit above the base and above an in-flight transition.
    for (let i = 0; i < project.overlays.length; i++) {
      const id = project.overlays[i];
      if (!id || !project.overlayActive[i]) continue;
      const input = project.inputs.find((item) => item.id === id);
      if (!input) continue;
      const preset: LayerPreset = input.type === 'title' || input.type === 'scene' ? 'full' : input.overlayPreset ?? 'pip';
      const baseline = this.overlayBaselines.get(input.id) ?? now - 3;
      this.compositeInput(pctx, input, preset, this.W, this.H, now, 1, baseline, 0);
    }

    // Fade to black (FTB)
    const ftbTarget = state.ftb ? 1 : 0;
    if (this.ftbLevel !== ftbTarget) {
      const step = dt / 0.42;
      if (this.ftbLevel < ftbTarget) this.ftbLevel = Math.min(ftbTarget, this.ftbLevel + step);
      else this.ftbLevel = Math.max(ftbTarget, this.ftbLevel - step);
    }
    if (this.ftbLevel > 0.001) {
      pctx.fillStyle = `rgba(0, 0, 0, ${easeInOut(this.ftbLevel)})`;
      pctx.fillRect(0, 0, this.W, this.H);
    }
    pctx.restore();

    // Preview monitor
    const vctx = this.vctx;
    vctx.save();
    drawChecker(vctx, this.W, this.H, Math.max(8, this.W / 40));
    const preview = project.previewId ? project.inputs.find((i) => i.id === project.previewId) : null;
    if (preview) {
      if (preview.type === 'scene') {
        vctx.fillStyle = 'rgba(4, 7, 11, 0.9)';
        vctx.fillRect(0, 0, this.W, this.H);
      }
      this.renderInput(vctx, preview, this.W, this.H, now, { baseline: previewBaseline, depth: 0 });
    } else {
      drawPlaceholder(vctx, this.W, this.H, 'PREVIEW', 'Select an input to queue it');
    }
    vctx.restore();

    this.blit();
    this.maybeCaptureReplay(now);
    this.hasRendered = true;
  }

  private blit(): void {
    const W = this.W;
    const H = this.H;
    for (const canvas of this.programDisplays) {
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(this.programBuffer, 0, 0);
        ctx.restore();
      }
    }
    for (const canvas of this.previewDisplays) {
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(this.previewBuffer, 0, 0);
        ctx.restore();
      }
    }
  }

  // ------------------------------------------------------------- base & inputs

  private renderBase(
    ctx: CanvasRenderingContext2D,
    inputId: string | null,
    W: number,
    H: number,
    now: number,
    baseline: number,
    emptyLabel: string,
  ): void {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.fillStyle = '#04070b';
    ctx.fillRect(0, 0, W, H);
    const input = inputId ? useStudio.getState().project.inputs.find((i) => i.id === inputId) : null;
    if (input) {
      this.renderInput(ctx, input, W, H, now, { baseline, depth: 0 });
    } else {
      drawPlaceholder(ctx, W, H, 'PROGRAM', emptyLabel);
    }
    ctx.restore();
  }

  renderThumbnail(canvas: HTMLCanvasElement, inputId: string): void {
    const input = useStudio.getState().project.inputs.find((i) => i.id === inputId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawChecker(ctx, W, H, Math.max(6, W / 16));
    if (input) {
      if (input.type === 'scene') {
        ctx.fillStyle = 'rgba(4, 7, 11, 0.92)';
        ctx.fillRect(0, 0, W, H);
      }
      this.renderInput(ctx, input, W, H, this.nowSeconds(), { baseline: 0, depth: 0 });
    }
    ctx.restore();
  }

  private renderInput(
    ctx: CanvasRenderingContext2D,
    input: InputDef,
    W: number,
    H: number,
    now: number,
    opts: { baseline: number; depth: number },
  ): void {
    switch (input.type) {
      case 'demo':
        drawDemoFeed(ctx, input.demoKind, input.name, W, H, now);
        return;
      case 'color': {
        const color = input.color || '#14405c';
        const [r, g, b] = hexToRgb(color);
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, color);
        grad.addColorStop(1, `rgb(${Math.max(0, r - 26)}, ${Math.max(0, g - 26)}, ${Math.max(0, b - 26)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        const glow = ctx.createRadialGradient(W * 0.35, H * 0.28, 0, W * 0.35, H * 0.28, W * 0.65);
        glow.addColorStop(0, 'rgba(255,255,255,0.22)');
        glow.addColorStop(0.45, 'rgba(255,255,255,0.04)');
        glow.addColorStop(1, 'rgba(0,0,0,0.28)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
        return;
      }
      case 'title':
        drawTitle(ctx, W, H, input, now, opts.baseline);
        return;
      case 'image': {
        const runtime = getMediaRuntime(input.id);
        const img = runtime?.image;
        if (img && img.complete && img.naturalWidth > 0) {
          const fx = input.effects;
          const filter = fx
            ? `brightness(${fx.brightness}%) contrast(${fx.contrast}%) saturate(${fx.saturation}%)`
            : 'none';
          ctx.save();
          ctx.filter = filter;
          if (input.kenBurns === false) {
            this.drawCover(ctx, img, img.naturalWidth, img.naturalHeight, W, H);
          } else {
            const zoom = 1.035 + 0.03 * Math.sin(now * 0.07);
            const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * zoom;
            const dw = img.naturalWidth * scale;
            const dh = img.naturalHeight * scale;
            ctx.drawImage(img, (W - dw) / 2 + Math.sin(now * 0.09) * W * 0.008, (H - dh) / 2, dw, dh);
          }
          ctx.restore();
        } else {
          drawPlaceholder(ctx, W, H, input.loadError ? 'MEDIA OFFLINE' : 'IMAGE SOURCE', input.name);
        }
        return;
      }
      case 'camera':
      case 'screen':
      case 'video': {
        const runtime = getMediaRuntime(input.id);
        const video = runtime?.video;
        if (!video || video.readyState < 2 || video.videoWidth === 0) {
          drawPlaceholder(
            ctx,
            W,
            H,
            input.loading ? 'LOADING MEDIA' : input.loadError ? 'MEDIA OFFLINE' : 'VIDEO SOURCE',
            input.name,
          );
          return;
        }
        if (input.chroma?.enabled && this.renderChroma(ctx, input, video, W, H)) return;
        const fx = input.effects;
        const filter = fx
          ? `brightness(${fx.brightness}%) contrast(${fx.contrast}%) saturate(${fx.saturation}%)`
          : 'none';
        ctx.save();
        ctx.filter = filter;
        this.drawCover(ctx, video, video.videoWidth, video.videoHeight, W, H);
        ctx.restore();
        return;
      }
      case 'audio':
      case 'mic': {
        const spectrum = audioEngine.getSpectrum(input.id, 56);
        drawAudioCard(ctx, input, W, H, now, spectrum);
        return;
      }
      case 'scene': {
        if (opts.depth >= MAX_DEPTH) {
          drawPlaceholder(ctx, W, H, 'SCENE LIMIT', input.name);
          return;
        }
        const layers = input.sceneLayers ?? [];
        if (layers.length === 0) {
          drawPlaceholder(ctx, W, H, 'EMPTY SCENE', input.name);
          return;
        }
        const project = useStudio.getState().project;
        for (const layer of layers) {
          const child = project.inputs.find((i) => i.id === layer.inputId);
          if (!child) continue;
          this.compositeInput(ctx, child, layer.preset, W, H, now, layer.opacity ?? 1, 0, opts.depth, layer.box);
        }
        return;
      }
      case 'replay':
        this.drawReplayInput(ctx, input, W, H, now);
        return;
      default:
        drawPlaceholder(ctx, W, H, 'SOURCE', input.name);
    }
  }

  private drawCover(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sw: number, sh: number, W: number, H: number): void {
    const crop = coverCrop(sw, sh, W, H);
    ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, W, H);
  }

  private compositeInput(
    ctx: CanvasRenderingContext2D,
    input: InputDef,
    preset: LayerPreset,
    W: number,
    H: number,
    now: number,
    opacity: number,
    baseline: number,
    parentDepth: number,
    boxOverride?: Box,
  ): void {
    if (parentDepth >= MAX_DEPTH) return;
    const box = boxOverride ?? presetBox(preset);
    const full = box.x === 0 && box.y === 0 && box.w === 1 && box.h === 1;
    const transparentKey = Boolean(
      input.chroma?.enabled &&
        input.chroma.background === 'transparent' &&
        (input.type === 'camera' || input.type === 'screen' || input.type === 'video'),
    );

    if (full) {
      ctx.save();
      ctx.globalAlpha *= clamp(opacity);
      this.renderInput(ctx, input, W, H, now, { baseline, depth: parentDepth + 1 });
      ctx.restore();
      return;
    }

    const childDepth = parentDepth + 1;
    const key = `${childDepth}:${W}x${H}`;
    let buffer = this.layerCache.get(key);
    if (!buffer) {
      const canvas = makeCanvas(W, H);
      const bctx = canvas.getContext('2d')!;
      buffer = { canvas, ctx: bctx };
      this.layerCache.set(key, buffer);
    }
    buffer.ctx.save();
    buffer.ctx.setTransform(1, 0, 0, 1, 0, 0);
    buffer.ctx.globalAlpha = 1;
    buffer.ctx.globalCompositeOperation = 'source-over';
    buffer.ctx.filter = 'none';
    buffer.ctx.clearRect(0, 0, W, H);
    this.renderInput(buffer.ctx, input, W, H, now, { baseline, depth: childDepth });
    buffer.ctx.restore();

    const dx = box.x * W;
    const dy = box.y * H;
    const dw = box.w * W;
    const dh = box.h * H;
    const crop = coverCrop(W, H, dw, dh);
    const radius = Math.max(4, Math.min(W, H) * 0.014);

    // A transparent chroma layer must show whatever sits behind it, so it gets no backing card or border.
    if (!transparentKey) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = W * 0.028;
      ctx.shadowOffsetY = H * 0.017;
      ctx.fillStyle = 'rgba(4, 8, 12, 0.92)';
      rr(ctx, dx, dy, dw, dh, radius);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha *= clamp(opacity);
    rr(ctx, dx, dy, dw, dh, radius);
    ctx.clip();
    ctx.drawImage(buffer.canvas, crop.sx, crop.sy, crop.sw, crop.sh, dx, dy, dw, dh);
    ctx.restore();

    if (!transparentKey) {
      ctx.save();
      ctx.globalAlpha *= clamp(opacity);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
      ctx.lineWidth = Math.max(1, W * 0.0014);
      rr(ctx, dx, dy, dw, dh, radius);
      ctx.stroke();
      ctx.restore();
    }
  }

  private getKeyBuffer(cw: number, ch: number): LayerBuffer {
    const key = `${cw}x${ch}`;
    let buffer = this.keyCache.get(key);
    if (!buffer) {
      const canvas = makeCanvas(cw, ch);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      buffer = { canvas, ctx };
      this.keyCache.set(key, buffer);
    }
    return buffer;
  }

  private renderChroma(ctx: CanvasRenderingContext2D, input: InputDef, video: HTMLVideoElement, W: number, H: number): boolean {
    const chroma = input.chroma;
    if (!chroma?.enabled) return false;
    const cw = Math.max(64, Math.round(W * 0.5));
    const ch = Math.max(36, Math.round(H * 0.5));
    const kb = this.getKeyBuffer(cw, ch);
    const kctx = kb.ctx;
    kctx.save();
    kctx.setTransform(1, 0, 0, 1, 0, 0);
    kctx.globalAlpha = 1;
    kctx.clearRect(0, 0, cw, ch);
    this.drawCover(kctx, video, video.videoWidth, video.videoHeight, cw, ch);
    kctx.restore();

    let imageData: ImageData;
    try {
      imageData = kctx.getImageData(0, 0, cw, ch);
    } catch {
      return false;
    }
    const data = imageData.data;
    const [kr, kg, kbCol] = hexToRgb(chroma.color || '#00b140');
    const tolerance = clamp(chroma.tolerance ?? 0.34, 0.02, 1);
    const low = tolerance * 0.4 * 255;
    const high = low + 0.18 * 255;
    const low2 = low * low;
    const high2 = high * high;
    const spill = clamp(chroma.spill ?? 0.45);

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dr = r - kr;
      const dg = g - kg;
      const db = b - kbCol;
      const dist2 = dr * dr + dg * dg + db * db;
      const alpha = smoothstep(low2, high2, dist2);
      if (alpha < 0.999) {
        const keyAmount = 1 - alpha;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const mix = spill * keyAmount * 0.86;
        data[i] = Math.round(lerp(r, lum, mix));
        data[i + 1] = Math.round(lerp(g, lum, mix));
        data[i + 2] = Math.round(lerp(b, lum, mix));
      }
      data[i + 3] = Math.round(alpha * 255);
    }
    kctx.putImageData(imageData, 0, 0);

    if (chroma.background !== 'transparent') {
      const key = chroma.background === 'virtual' ? 'virtual' : chroma.background === 'skyline' ? 'skyline' : 'wide';
      const bg = getDemoImage(key);
      if (bg) {
        this.drawCover(ctx, bg, bg.naturalWidth, bg.naturalHeight, W, H);
        const shade = ctx.createLinearGradient(0, H * 0.45, 0, H);
        shade.addColorStop(0, 'rgba(4, 9, 14, 0)');
        shade.addColorStop(1, 'rgba(4, 9, 14, 0.35)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, W, H);
      } else {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, '#0c3a3f');
        grad.addColorStop(1, '#071019');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
      }
    }
    ctx.drawImage(kb.canvas, 0, 0, cw, ch, 0, 0, W, H);
    return true;
  }

  private drawReplayInput(ctx: CanvasRenderingContext2D, input: InputDef, W: number, H: number, now: number): void {
    const runtime = input.replayClipId ? this.replayLibrary.get(input.replayClipId) : undefined;
    if (!runtime || runtime.frames.length === 0) {
      drawPlaceholder(ctx, W, H, 'REPLAY SOURCE', input.replayClipId ? 'Replay clip is not available in this session' : input.name);
      return;
    }
    const speed = Math.max(0.1, input.replaySpeed ?? 0.5);
    const nonce = input.replayNonce ?? 0;
    let playback = this.replayPlayback.get(input.id);
    if (!playback || playback.nonce !== nonce) {
      playback = { nonce, start: now };
      this.replayPlayback.set(input.id, playback);
    }
    const elapsed = Math.max(0, (now - playback.start) * speed);
    const localT = runtime.duration > 0 ? elapsed % runtime.duration : 0;

    let lo = 0;
    let hi = runtime.frames.length - 1;
    let idx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (runtime.frames[mid].t <= localT) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    let img = runtime.images.get(idx);
    if (!img) {
      img = new Image();
      img.decoding = 'async';
      img.src = runtime.urls[idx];
      runtime.images.set(idx, img);
    }
    if (img.complete && img.naturalWidth > 0) {
      this.drawCover(ctx, img, img.naturalWidth, img.naturalHeight, W, H);
    } else {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#18232f');
      grad.addColorStop(1, '#090e14');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    const badgeW = W * 0.185;
    const badgeH = H * 0.062;
    const bx = W - badgeW - W * 0.036;
    const by = H * 0.045;
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 17, 0.84)';
    rr(ctx, bx, by, badgeW, badgeH, badgeH * 0.28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 179, 64, 0.65)';
    ctx.lineWidth = Math.max(1, W * 0.0012);
    ctx.stroke();
    ctx.fillStyle = '#ffb340';
    ctx.beginPath();
    ctx.arc(bx + badgeH * 0.52, by + badgeH * 0.5, badgeH * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5f7f4';
    ctx.font = `700 ${H * 0.025}px ${'"JetBrains Mono Variable", ui-monospace, monospace'}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`REPLAY  ${speed.toFixed(2).replace(/0$/, '')}×`, bx + badgeW * 0.56, by + badgeH * 0.52);
    ctx.restore();
  }

  // -------------------------------------------------------------- transitions

  private drawTransition(ctx: CanvasRenderingContext2D, from: HTMLCanvasElement, to: HTMLCanvasElement, type: TransitionType, raw: number): void {
    const W = this.W;
    const H = this.H;
    const p = clamp(raw);
    ctx.save();
    ctx.fillStyle = '#04070b';
    ctx.fillRect(0, 0, W, H);

    const drawFace = (
      canvas: HTMLCanvasElement,
      dx = 0,
      dy = 0,
      scale = 1,
      rotate = 0,
      alpha = 1,
    ): void => {
      if (alpha <= 0.001) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(W / 2 + dx, H / 2 + dy);
      if (rotate !== 0) ctx.rotate(rotate);
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.drawImage(canvas, -W / 2, -H / 2, W, H);
      ctx.restore();
    };

    switch (type) {
      case 'fade': {
        const pe = easeInOut(p);
        drawFace(from, 0, 0, 1, 0, 1);
        drawFace(to, 0, 0, 1, 0, pe);
        break;
      }
      case 'zoom': {
        const pin = easeOut(p);
        drawFace(from, 0, 0, 1 + 0.26 * p, 0, 1 - p * 0.92);
        drawFace(to, 0, 0, lerp(0.8, 1, pin), 0, smoothstep(0, 0.72, p));
        break;
      }
      case 'crosszoom': {
        const pin = easeInOut(p);
        drawFace(from, 0, 0, 1 + 0.6 * pin, 0, 1 - pin);
        drawFace(to, 0, 0, lerp(0.66, 1, easeOut(p)), 0, easeOut(p));
        break;
      }
      case 'wipe':
      case 'wipeV': {
        const pe = easeInOut(p);
        ctx.drawImage(from, 0, 0, W, H);
        ctx.save();
        if (type === 'wipe') {
          ctx.beginPath();
          ctx.rect(0, 0, W * pe, H);
          ctx.clip();
          ctx.drawImage(to, 0, 0, W, H);
          ctx.restore();
          if (p > 0.002 && p < 0.998) {
            ctx.save();
            ctx.shadowColor = 'rgba(200, 245, 96, 0.85)';
            ctx.shadowBlur = W * 0.018;
            ctx.fillStyle = '#c8f560';
            ctx.fillRect(W * pe - W * 0.002, 0, W * 0.004, H);
            ctx.restore();
          }
        } else {
          ctx.beginPath();
          ctx.rect(0, 0, W, H * pe);
          ctx.clip();
          ctx.drawImage(to, 0, 0, W, H);
          ctx.restore();
          if (p > 0.002 && p < 0.998) {
            ctx.save();
            ctx.shadowColor = 'rgba(200, 245, 96, 0.85)';
            ctx.shadowBlur = W * 0.018;
            ctx.fillStyle = '#c8f560';
            ctx.fillRect(0, H * pe - H * 0.003, W, H * 0.006);
            ctx.restore();
          }
        }
        break;
      }
      case 'slide': {
        const pe = easeInOut(p);
        drawFace(from, -W * pe, 0, 1, 0, 1);
        drawFace(to, W * (1 - pe), 0, 1, 0, 1);
        break;
      }
      case 'slideV': {
        const pe = easeInOut(p);
        drawFace(from, 0, -H * pe, 1, 0, 1);
        drawFace(to, 0, H * (1 - pe), 1, 0, 1);
        break;
      }
      case 'fly': {
        const pe = easeInOut(p);
        drawFace(from, -W * 0.58 * pe, -H * 0.05 * pe, 1 - 0.2 * pe, -0.055 * pe, 1 - 0.7 * pe);
        drawFace(to, W * 0.58 * (1 - pe), H * 0.05 * (1 - pe), 0.82 + 0.18 * pe, 0.065 * (1 - pe), clamp(pe * 1.55));
        break;
      }
      case 'flyrotate': {
        const pe = easeInOut(p);
        drawFace(from, -W * 0.48 * pe, 0, 1 - 0.3 * pe, -0.62 * pe, 1 - 0.78 * pe);
        drawFace(to, W * 0.48 * (1 - pe), 0, 0.7 + 0.3 * pe, 0.62 * (1 - pe), clamp(pe * 1.7));
        break;
      }
      case 'cube':
      case 'cubezoom': {
        const zoom = type === 'cubezoom' ? 1 + 0.14 * Math.sin(Math.PI * p) : 1;
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(-W / 2, -H / 2);
        ctx.fillStyle = '#04070b';
        ctx.fillRect(0, 0, W, H);
        const theta = p * (Math.PI / 2);
        const sinT = Math.sin(theta);
        const wF = W * Math.cos(theta);
        const wT = W * sinT;
        if (wF > 0.5) {
          ctx.drawImage(from, 0, 0, W, H, 0, 0, wF, H);
          const shade = ctx.createLinearGradient(0, 0, Math.max(1, wF), 0);
          shade.addColorStop(0, 'rgba(0,0,0,0)');
          shade.addColorStop(0.72, 'rgba(0,0,0,0.08)');
          shade.addColorStop(1, `rgba(0,0,0,${0.62 * sinT})`);
          ctx.fillStyle = shade;
          ctx.fillRect(0, 0, wF, H);
        }
        if (wT > 0.5) {
          const dxT = W - wT;
          ctx.drawImage(to, 0, 0, W, H, dxT, 0, wT, H);
          const shade = ctx.createLinearGradient(dxT, 0, W, 0);
          shade.addColorStop(0, `rgba(255,255,255,${0.16 * sinT})`);
          shade.addColorStop(0.35, 'rgba(0,0,0,0)');
          shade.addColorStop(1, 'rgba(0,0,0,0.16)');
          ctx.fillStyle = shade;
          ctx.fillRect(dxT, 0, wT, H);
        }
        ctx.restore();
        break;
      }
      case 'merge':
      default: {
        const pe = easeInOut(p);
        drawFace(from, 0, 0, 1 - 0.42 * pe, 0, 1 - pe);
        drawFace(to, 0, 0, 0.58 + 0.42 * pe, 0, pe);
        break;
      }
    }
    ctx.restore();
  }
}

export const engine = new StudioEngine();
