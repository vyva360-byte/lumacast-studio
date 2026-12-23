import { useCallback, useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { onAirIds } from '../lib/utils';
import { audioEngine } from '../audio/AudioEngine';
import { drawTransition, renderInput, renderOverlay } from './Renderer';
import type { ReplayClip, TransitionType } from '../types';
import { uid } from '../lib/utils';

interface EngineHandles {
  previewRef: React.RefObject<HTMLCanvasElement | null>;
  programRef: React.RefObject<HTMLCanvasElement | null>;
  outputRef: React.RefObject<HTMLCanvasElement | null>;
  startTransition: (toId: string, type?: TransitionType) => void;
  cut: (toId: string) => void;
  setTransitionType: (type: TransitionType) => void;
  setTbar: (value: number) => void;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  captureReplay: (seconds?: number) => Promise<void>;
  openCleanOutput: () => void;
  startWhip: (endpoint: string, token: string) => Promise<void>;
  stopWhip: () => Promise<void>;
}

const REPLAY_FPS = 10;
const REPLAY_SECONDS = 30;
const REPLAY_WIDTH = 640;
const REPLAY_HEIGHT = 360;

class StudioEngine {
  private initialized = false;
  private raf = 0;
  private unsubscribe: (() => void) | null = null;
  private width = 1280;
  private height = 720;
  private programCanvas: HTMLCanvasElement;
  private previewCanvas: HTMLCanvasElement;
  private outputCanvas: HTMLCanvasElement;
  private bufFrom: HTMLCanvasElement;
  private bufTo: HTMLCanvasElement;
  private tctx: CanvasRenderingContext2D;
  private lastNow = 0;
  private ftbLevel = 0;
  private overlayCanvases = new Map<string, HTMLCanvasElement>();
  private replayFrames: HTMLCanvasElement[] = [];
  private replayTimer = 0;
  private replayLastCapture = 0;
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private outputWindow: Window | null = null;
  private outputVideo: HTMLVideoElement | null = null;
  private outputStream: MediaStream | null = null;
  private recordingStream: MediaStream | null = null;
  private whipStream: MediaStream | null = null;
  private whipPeer: RTCPeerConnection | null = null;
  private whipResource: string | null = null;
  private whipRun = 0;
  private whipTimer = 0;
  private whipStatsTimer = 0;
  private whipLastBytes = 0;
  private whipLastStatsAt = 0;
  private transitionType: TransitionType = 'fade';

  constructor(programCanvas: HTMLCanvasElement, previewCanvas: HTMLCanvasElement, outputCanvas: HTMLCanvasElement) {
    this.programCanvas = programCanvas;
    this.previewCanvas = previewCanvas;
    this.outputCanvas = outputCanvas;
    const make = () => document.createElement('canvas');
    this.bufFrom = make();
    this.bufTo = make();
    this.tctx = this.programCanvas.getContext('2d', { alpha: false })!;
    this.resize(1280, 720);
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height && this.initialized) return;
    this.width = width;
    this.height = height;
    for (const canvas of [this.programCanvas, this.previewCanvas, this.outputCanvas, this.bufFrom, this.bufTo]) {
      canvas.width = width;
      canvas.height = height;
    }
    this.replayFrames = [];
  }

  start(): void {
    if (this.initialized) return;
    this.initialized = true;
    if (typeof window !== 'undefined') {
      this.unsubscribe = useStore.subscribe((state, previous) => {
        const { settings } = state.project;
        if (settings.width !== this.width || settings.height !== this.height) this.resize(settings.width, settings.height);
        if (state.project !== previous.project) {
          const project = state.project;
          const onAir = onAirIds(project, true);
          for (const input of project.inputs) {
            if (!input.hasAudio) continue;
            const muted = input.muted || (project.settings.autoFollow && !onAir.has(input.id));
            audioEngine.setInputState(input.id, { volume: input.volume, muted, solo: input.solo });
          }
          audioEngine.setMaster(project.settings.masterVolume);
        }
      });
      const project = useStore.getState().project;
      const onAir = onAirIds(project, true);
      for (const input of project.inputs) {
        if (!input.hasAudio) continue;
        const muted = input.muted || (project.settings.autoFollow && !onAir.has(input.id));
        audioEngine.setInputState(input.id, { volume: input.volume, muted, solo: input.solo });
      }
      audioEngine.setMaster(project.settings.masterVolume);
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  destroy(): void {
    this.unsubscribe?.();
    cancelAnimationFrame(this.raf);
    window.clearInterval(this.replayTimer);
    window.clearTimeout(this.whipTimer);
    window.clearInterval(this.whipStatsTimer);
    this.recorder?.stop();
    this.recordingStream?.getVideoTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
    this.recordingStream = null;
    this.stopWhip().catch(() => undefined);
    this.outputStream?.getVideoTracks().forEach((track) => track.stop());
    this.outputStream = null;
    this.outputWindow?.close();
    this.initialized = false;
  }

  private renderSourceTo(ctx: CanvasRenderingContext2D, id: string, w: number, h: number, time: number): void {
    const project = useStore.getState().project;
    const input = project.inputs.find((item) => item.id === id);
    if (!input) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    renderInput(ctx, input, project, w, h, time);
  }

  private renderOverlays(ctx: CanvasRenderingContext2D, w: number, h: number, time: number): void {
    const { project } = useStore.getState();
    for (const slot of project.overlays) {
      if (!slot.active || !slot.inputId) continue;
      const input = project.inputs.find((item) => item.id === slot.inputId);
      if (!input) continue;
      let canvas = this.overlayCanvases.get(slot.id);
      if (!canvas) {
        canvas = document.createElement('canvas');
        this.overlayCanvases.set(slot.id, canvas);
      }
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const octx = canvas.getContext('2d', { alpha: true })!;
      renderOverlay(octx, input, project, w, h, time);
      ctx.drawImage(canvas, 0, 0, w, h);
    }
  }

  private loop = (now: number): void => {
    const state = useStore.getState();
    const project = state.project;
    const time = now / 1000;
    const dt = this.lastNow ? Math.min(0.1, (now - this.lastNow) / 1000) : 0;
    this.lastNow = now;

    const previewCtx = this.previewCanvas.getContext('2d', { alpha: false })!;
    const outputCtx = this.outputCanvas.getContext('2d', { alpha: false })!;

    this.renderSourceTo(previewCtx, project.previewId, this.width, this.height, time);

    const transition = state.transition;
    if (transition && transition.fromId !== transition.toId) {
      const fromCtx = this.bufFrom.getContext('2d', { alpha: false })!;
      const toCtx = this.bufTo.getContext('2d', { alpha: false })!;
      this.renderSourceTo(fromCtx, transition.fromId, this.width, this.height, time);
      this.renderSourceTo(toCtx, transition.toId, this.width, this.height, time);
      let progress = transition.progress;
      if (!transition.manual) {
        progress = Math.min(1, (now - transition.start) / transition.duration);
        if (progress !== transition.progress) useStore.getState().setTransition({ ...transition, progress });
      }
      drawTransition(this.tctx, transition.type, this.bufFrom, this.bufTo, this.width, this.height, progress);
      if (progress >= 1 && !transition.manual) {
        const toId = transition.settle?.to ?? transition.toId;
        useStore.getState().setProgram(toId);
        useStore.getState().setTransition(null);
      }
    } else {
      this.renderSourceTo(this.tctx, project.programId, this.width, this.height, time);
    }

    this.renderOverlays(this.tctx, this.width, this.height, time);
    const ftbTarget = state.ftb;
    const ftbStep = dt * 1000 / Math.max(1, project.settings.transitionMs);
    if (this.ftbLevel < ftbTarget) this.ftbLevel = Math.min(ftbTarget, this.ftbLevel + ftbStep);
    else if (this.ftbLevel > ftbTarget) this.ftbLevel = Math.max(ftbTarget, this.ftbLevel - ftbStep);
    if (this.ftbLevel > 0) {
      this.tctx.fillStyle = `rgba(0,0,0,${this.ftbLevel})`;
      this.tctx.fillRect(0, 0, this.width, this.height);
    }

    outputCtx.drawImage(this.programCanvas, 0, 0, this.width, this.height);

    if (state.recording && now - this.replayLastCapture >= 1000 / REPLAY_FPS) {
      this.captureReplayFrame();
      this.replayLastCapture = now;
    }

    if (this.outputVideo && this.outputVideo.srcObject) {
      // Keep the pop-out stream live even if the browser throttles timers.
    }

    this.raf = requestAnimationFrame(this.loop);
  };

  private estimateBitrate(): number {
    return 0;
  }

  private captureReplayFrame(): void {
    if (typeof document === 'undefined') return;
    const frame = document.createElement('canvas');
    frame.width = REPLAY_WIDTH;
    frame.height = REPLAY_HEIGHT;
    const ctx = frame.getContext('2d', { alpha: false })!;
    ctx.drawImage(this.programCanvas, 0, 0, REPLAY_WIDTH, REPLAY_HEIGHT);
    this.replayFrames.push(frame);
    const max = REPLAY_SECONDS * REPLAY_FPS;
    if (this.replayFrames.length > max) {
      this.replayFrames.splice(0, this.replayFrames.length - max);
    }
  }

  startTransition(toId: string, type?: TransitionType): void {
    const state = useStore.getState();
    const project = state.project;
    if (!project.inputs.some((input) => input.id === toId)) return;
    const transitionType = type ?? this.transitionType;
    if (transitionType === 'cut' || project.programId === toId) {
      this.cut(toId);
      return;
    }
    useStore.getState().setPreview(toId);
    useStore.getState().setTransition({
      id: uid('transition'),
      fromId: project.programId,
      toId,
      type: transitionType,
      manual: false,
      start: performance.now(),
      duration: project.settings.transitionMs,
      progress: 0,
    });
  }

  cut(toId: string): void {
    if (!useStore.getState().project.inputs.some((input) => input.id === toId)) return;
    useStore.getState().setTransition(null);
    useStore.getState().setProgram(toId);
    useStore.getState().setPreview(toId);
  }

  setTransitionType(type: TransitionType): void {
    this.transitionType = type;
  }

  setTbar(value: number): void {
    const state = useStore.getState();
    const progress = Math.min(1, Math.max(0, value));
    if (!state.transition || !state.transition.manual) {
      const targetId = state.project.previewId;
      if (!targetId || targetId === state.project.programId) return;
      useStore.getState().setTransition({
        id: uid('transition'),
        fromId: state.project.programId,
        toId: targetId,
        type: this.transitionType,
        manual: true,
        start: performance.now(),
        duration: state.project.settings.transitionMs,
        progress,
      });
    } else {
      useStore.getState().setTransition({ ...state.transition, progress });
    }
    if (progress >= 0.995) {
      const transition = useStore.getState().transition;
      if (transition) {
        const committedTo = transition.toId;
        useStore.getState().setProgram(committedTo);
        useStore.getState().setTransition(null);
      }
    } else if (progress <= 0.005) {
      const transition = useStore.getState().transition;
      if (transition) {
        useStore.getState().setPreview(transition.fromId);
        useStore.getState().setTransition(null);
      }
    }
  }

  async startRecording(): Promise<void> {
    if (this.recorder?.state === 'recording') return;
    const stream = this.programCanvas.captureStream(useStore.getState().project.settings.fps);
    this.recordingStream = stream;
    for (const track of audioEngine.getAudioTracks()) stream.addTrack(track);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
    this.recordedChunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.recordedChunks.push(event.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(this.recordedChunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `lumacast-program-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.recordingStream?.getVideoTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
      this.recordingStream = null;
      useStore.getState().toast('Program recording saved', 'success');
      useStore.getState().setRecording(false);
    };
    recorder.onerror = () => {
      this.recordingStream?.getVideoTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
      this.recordingStream = null;
      this.recorder = null;
      useStore.getState().setRecording(false);
      useStore.getState().toast('Recording failed', 'error');
    };
    recorder.start(1000);
    this.recorder = recorder;
    useStore.getState().setRecording(true);
    useStore.getState().toast('Recording program output', 'info');
  }

  stopRecording(): void {
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.recorder = null;
  }

  async captureReplay(seconds = 8): Promise<void> {
    const count = Math.min(this.replayFrames.length, Math.max(1, Math.floor(seconds * REPLAY_FPS)));
    if (count === 0) {
      useStore.getState().toast('Replay buffer is empty. Start recording to arm it.', 'warn');
      return;
    }
    const frames = this.replayFrames.slice(-count);
    const canvas = document.createElement('canvas');
    canvas.width = REPLAY_WIDTH;
    canvas.height = REPLAY_HEIGHT;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const stream = canvas.captureStream(REPLAY_FPS);
    // Replay currently buffers Program video only; audio is intentionally not paired from the present.
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
    const chunks: Blob[] = [];
    const done = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    });
    recorder.start();
    let index = 0;
    const timer = window.setInterval(() => {
      ctx.drawImage(frames[index], 0, 0);
      index += 1;
      if (index >= frames.length) {
        window.clearInterval(timer);
        window.setTimeout(() => recorder.stop(), 1000 / REPLAY_FPS);
      }
    }, 1000 / REPLAY_FPS);
    ctx.drawImage(frames[0], 0, 0);
    const blob = await done;
    stream.getVideoTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
    const url = URL.createObjectURL(blob);
    const clip: ReplayClip = {
      id: uid('clip'),
      name: `Replay ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`,
      createdAt: Date.now(),
      duration: frames.length / REPLAY_FPS,
      blob,
      url,
    };
    useStore.getState().addClip(clip);
    useStore.getState().toast(`Replay clip captured (${clip.duration.toFixed(1)}s)`, 'success');
  }

  openCleanOutput(): void {
    if (this.outputWindow && !this.outputWindow.closed) {
      this.outputWindow.focus();
      return;
    }
    const popup = window.open('', 'lumacast-output', 'popup=yes,width=960,height=540');
    if (!popup) {
      useStore.getState().toast('Popup blocked. Allow pop-ups for this site and try again.', 'warn');
      return;
    }
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>LumaCast Output</title><style>html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden}video{width:100%;height:100%;object-fit:contain;display:block}</style></head><body><video id="out" autoplay playsinline></video></body></html>`);
    popup.document.close();
    const video = popup.document.getElementById('out') as HTMLVideoElement;
    const stream = this.programCanvas.captureStream(useStore.getState().project.settings.fps);
    for (const track of audioEngine.getAudioTracks()) stream.addTrack(track);
    video.srcObject = stream;
    video.play().catch(() => {
      video.muted = true;
      video.play().catch(() => undefined);
    });
    this.outputWindow = popup;
    this.outputVideo = video;
    this.outputStream = stream;
    popup.addEventListener('beforeunload', () => {
      stream.getVideoTracks().forEach((track) => track.stop());
      if (this.outputWindow === popup) {
        this.outputWindow = null;
        this.outputVideo = null;
        this.outputStream = null;
      }
    });
  }

  async startWhip(endpoint: string, token: string): Promise<void> {
    await this.stopWhip();
    if (!/^https:\/\//i.test(endpoint)) throw new Error('WHIP endpoint must use HTTPS');
    const run = ++this.whipRun;
    const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    this.whipPeer = peer;
    const stream = this.programCanvas.captureStream(useStore.getState().project.settings.fps);
    this.whipStream = stream;
    for (const track of stream.getVideoTracks()) peer.addTrack(track, stream);
    for (const track of audioEngine.getAudioTracks()) peer.addTrack(track, stream);
    useStore.getState().setStream({ status: 'connecting', startedAt: Date.now(), error: null, bitrateKbps: 0 });
    const fail = (message: string) => {
      if (this.whipPeer !== peer || run !== this.whipRun) return;
      ++this.whipRun;
      useStore.getState().setStream({ status: 'error', error: message, startedAt: null, bitrateKbps: 0 });
      this.closeWhip(peer);
    };
    peer.onconnectionstatechange = () => {
      if (this.whipPeer !== peer || run !== this.whipRun) return;
      if (peer.connectionState === 'connected') {
        useStore.getState().setStream({ status: 'onair', error: null });
        this.startWhipStats(peer, run);
      } else if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
        fail('WebRTC connection failed');
      }
    };
    this.whipTimer = window.setTimeout(() => {
      if (run === this.whipRun && useStore.getState().stream.status === 'connecting') fail('Connection timed out after 15 seconds');
    }, 15000);
    try {
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await new Promise<void>((resolve) => {
        if (peer.iceGatheringState === 'complete') return resolve();
        const listener = () => {
          if (peer.iceGatheringState === 'complete') {
            peer.removeEventListener('icegatheringstatechange', listener);
            resolve();
          }
        };
        peer.addEventListener('icegatheringstatechange', listener);
        window.setTimeout(resolve, 5000);
      });
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Accept: 'application/sdp',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: peer.localDescription?.sdp ?? offer.sdp ?? '',
      });
      if (run !== this.whipRun) return;
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`WHIP ingest rejected the offer (${response.status})${text ? `: ${text.slice(0, 140)}` : ''}`);
      }
      const answer = await response.text();
      if (run !== this.whipRun) return;
      await peer.setRemoteDescription({ type: 'answer', sdp: answer });
      this.whipResource = response.headers.get('Location');
    } catch (error) {
      if (run === this.whipRun) {
        const message = error instanceof Error ? error.message : 'Could not start WHIP stream';
        useStore.getState().setStream({ status: 'error', error: message, startedAt: null, bitrateKbps: 0 });
        this.closeWhip(peer);
      }
      throw error;
    }
  }

  private closeWhip(peer: RTCPeerConnection): void {
    if (this.whipPeer === peer) this.whipPeer = null;
    peer.getSenders().forEach((sender) => {
      if (sender.track?.kind === 'video') {
        try { sender.track.stop(); } catch { /* already stopped */ }
      }
    });
    try { peer.close(); } catch { /* already closed */ }
    this.whipStream?.getVideoTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
    this.whipStream = null;
    window.clearTimeout(this.whipTimer);
    window.clearInterval(this.whipStatsTimer);
    this.whipStatsTimer = 0;
  }

  private startWhipStats(peer: RTCPeerConnection, run: number): void {
    window.clearInterval(this.whipStatsTimer);
    this.whipLastBytes = 0;
    this.whipLastStatsAt = performance.now();
    this.whipStatsTimer = window.setInterval(async () => {
      if (run !== this.whipRun || this.whipPeer !== peer) {
        window.clearInterval(this.whipStatsTimer);
        return;
      }
      try {
        const stats = await peer.getStats();
        let bytes = 0;
        stats.forEach((report) => {
          if (report.type === 'outbound-rtp') bytes += Number((report as RTCStats & { bytesSent?: number }).bytesSent ?? 0);
        });
        const now = performance.now();
        const elapsed = (now - this.whipLastStatsAt) / 1000;
        if (elapsed > 0 && this.whipLastBytes > 0 && bytes >= this.whipLastBytes) {
          const kbps = Math.round(((bytes - this.whipLastBytes) * 8) / elapsed / 1000);
          if (useStore.getState().stream.bitrateKbps !== kbps) useStore.getState().setStream({ bitrateKbps: kbps });
        }
        this.whipLastBytes = bytes;
        this.whipLastStatsAt = now;
      } catch { /* stats unavailable */ }
    }, 2000);
  }

  async stopWhip(): Promise<void> {
    ++this.whipRun;
    window.clearTimeout(this.whipTimer);
    window.clearInterval(this.whipStatsTimer);
    const peer = this.whipPeer;
    this.whipPeer = null;
    if (peer) this.closeWhip(peer);
    else {
      this.whipStream?.getVideoTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
      this.whipStream = null;
    }
    if (this.whipResource) {
      try {
        await fetch(this.whipResource, { method: 'DELETE' });
      } catch { /* best effort */ }
      this.whipResource = null;
    }
    useStore.getState().setStream({ status: 'idle', startedAt: null, error: null, bitrateKbps: 0 });
  }
}

let singleton: StudioEngine | null = null;

export function getStudioEngine(program: HTMLCanvasElement, preview: HTMLCanvasElement, output: HTMLCanvasElement): StudioEngine {
  if (!singleton) singleton = new StudioEngine(program, preview, output);
  return singleton;
}

export function resetStudioEngine(): void {
  singleton?.destroy();
  singleton = null;
}

export function useStudioEngine(): EngineHandles {
  const programRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const outputRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<StudioEngine | null>(null);

  useEffect(() => {
    if (!programRef.current || !previewRef.current || !outputRef.current) return;
    const engine = getStudioEngine(programRef.current, previewRef.current, outputRef.current);
    engineRef.current = engine;
    const settings = useStore.getState().project.settings;
    engine.resize(settings.width, settings.height);
    engine.start();
  }, []);

  const startTransition = useCallback((toId: string, type?: TransitionType) => engineRef.current?.startTransition(toId, type), []);
  const cut = useCallback((toId: string) => engineRef.current?.cut(toId), []);
  const setTransitionType = useCallback((type: TransitionType) => engineRef.current?.setTransitionType(type), []);
  const setTbar = useCallback((value: number) => engineRef.current?.setTbar(value), []);
  const startRecording = useCallback(async () => { await engineRef.current?.startRecording(); }, []);
  const stopRecording = useCallback(() => engineRef.current?.stopRecording(), []);
  const captureReplay = useCallback(async (seconds?: number) => { await engineRef.current?.captureReplay(seconds); }, []);
  const openCleanOutput = useCallback(() => engineRef.current?.openCleanOutput(), []);
  const startWhip = useCallback(async (endpoint: string, token: string) => { await engineRef.current?.startWhip(endpoint, token); }, []);
  const stopWhip = useCallback(async () => { await engineRef.current?.stopWhip(); }, []);

  return { previewRef, programRef, outputRef, startTransition, cut, setTransitionType, setTbar, startRecording, stopRecording, captureReplay, openCleanOutput, startWhip, stopWhip };
}

export function useOnAir(includeAudio = false): Set<string> {
  const project = useStore((state) => state.project);
  return onAirIds(project, includeAudio);
}