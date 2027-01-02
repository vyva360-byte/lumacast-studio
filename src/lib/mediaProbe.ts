export interface ProbedMedia {
  durationSeconds?: number;
  width?: number;
  height?: number;
  hasAudio: boolean;
  audioDurationSeconds?: number;
  /** RMS of decoded PCM, a non-silence check in addition to track presence. */
  audioRms?: number;
}

/** Decode container metadata/audio to verify that an output is usable media. */
export async function probeMediaBlob(blob: Blob): Promise<ProbedMedia> {
  const url = URL.createObjectURL(blob);
  try {
    if (!blob.size) throw new Error('Cannot probe an empty media file');
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.src = url;
    const metadata = await new Promise<ProbedMedia>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Timed out reading exported media metadata')), 8000);
      const done = () => {
        window.clearTimeout(timer);
        resolve({
          durationSeconds: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
          width: video.videoWidth || undefined,
          height: video.videoHeight || undefined,
          hasAudio: true,
        });
      };
      video.addEventListener('loadedmetadata', done, { once: true });
      video.addEventListener('error', () => {
        window.clearTimeout(timer);
        reject(new Error('Exported media cannot be decoded'));
      }, { once: true });
    });
    let audioDurationSeconds: number | undefined;
    let audioRms: number | undefined;
    try {
      const AudioContextCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const context = new AudioContextCtor();
        const audio = await context.decodeAudioData(await blob.arrayBuffer());
        audioDurationSeconds = audio.duration;
        const samples = audio.getChannelData(0);
        let squares = 0;
        for (let i = 0; i < samples.length; i++) squares += samples[i] * samples[i];
        audioRms = Math.sqrt(squares / Math.max(1, samples.length));
        await context.close();
      }
    } catch {
      // Video metadata is still useful; caller records missing audio proof as a warning.
    }
    return {
      ...metadata,
      hasAudio: audioRms !== undefined && audioRms > 1e-6,
      audioDurationSeconds,
      audioRms,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

