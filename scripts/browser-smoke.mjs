#!/usr/bin/env node
// End-to-end browser smoke test for LumaCast Studio.
// Run `npm run build` first, then `npm run test:browser` (needs Playwright Chromium: `npx playwright install chromium`).

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lumacast-smoke-'));
const PROGRAM = 'canvas[aria-label="Program monitor"]';
const PREVIEW = 'canvas[aria-label="Preview monitor"]';

/** Writes a mono 16-bit PCM sine WAV so Chromium's fake microphone has a steady signal. */
function writeToneWav(filePath, sampleRate = 48000, seconds = 2, frequency = 440, amplitude = 0.35) {
  const frames = Math.floor(sampleRate * seconds);
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + frames * 2, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i += 1) {
    buffer.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * frequency * i) / sampleRate) * 32767), 44 + i * 2);
  }
  writeFileSync(filePath, buffer);
}

const fakeMicWavPath = path.join(tmpDir, 'fake-mic.wav');
writeToneWav(fakeMicWavPath);

let creatorExportPath = '';
let creatorReceiptPath = '';
let creatorExportSha = '';

/** Records a real 2.4s WebM (moving canvas + 440Hz tone) inside the page for the creator import test. */
async function makeSyntheticWebm(page, seconds = 2.4) {
  const base64 = await page.evaluate(async ({ seconds }) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(30);
    const audioCtx = new AudioContext();
    await audioCtx.resume().catch(() => undefined);
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 440;
    gain.gain.value = 0.35;
    const dest = audioCtx.createMediaStreamDestination();
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
    for (const track of dest.stream.getAudioTracks()) stream.addTrack(track);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 800_000 });
    const chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    const stopped = new Promise((resolve) => {
      recorder.onstop = resolve;
    });
    recorder.start(200);
    const started = performance.now();
    await new Promise((resolve) => {
      const draw = () => {
        const t = (performance.now() - started) / 1000;
        const grad = ctx.createLinearGradient(0, 0, 320, 180);
        grad.addColorStop(0, `hsl(${(t * 120) % 360}, 80%, 45%)`);
        grad.addColorStop(1, `hsl(${(t * 120 + 120) % 360}, 80%, 30%)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 320, 180);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(20 + ((t * 120) % 240), 60, 60, 60);
        if (performance.now() - started < seconds * 1000) requestAnimationFrame(draw);
        else resolve();
      };
      draw();
    });
    recorder.stop();
    await stopped;
    try {
      osc.stop();
    } catch {
      // already stopped
    }
    await audioCtx.close().catch(() => undefined);
    stream.getTracks().forEach((track) => track.stop());
    const blob = new Blob(chunks, { type: 'video/webm' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }, { seconds });
  return Buffer.from(base64, 'base64');
}

/** Loads a WebM file in the page, plays it, and decodes its audio to measure real RMS. */
async function analyseWebmInPage(page, base64) {
  return page.evaluate(async (encoded) => {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'video/webm' });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.src = URL.createObjectURL(blob);
    document.body.appendChild(video);
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error('Exported WebM could not be decoded'));
      setTimeout(() => reject(new Error('Exported WebM metadata timed out')), 6000);
    });
    const width = video.videoWidth;
    const height = video.videoHeight;
    const duration = video.duration;
    await video.play();
    const first = video.currentTime;
    await new Promise((resolve) => setTimeout(resolve, 600));
    const second = video.currentTime;
    video.pause();
    const audioCtx = new AudioContext();
    const decoded = await audioCtx.decodeAudioData(await blob.arrayBuffer());
    let sum = 0;
    let count = 0;
    for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
      const data = decoded.getChannelData(channel);
      for (let i = 0; i < data.length; i += 7) {
        sum += data[i] * data[i];
        count += 1;
      }
    }
    const result = {
      width,
      height,
      duration: decoded.duration,
      videoDuration: Number.isFinite(duration) ? duration : null,
      advanced: second - first,
      rms: Math.sqrt(sum / Math.max(1, count)),
      channels: decoded.numberOfChannels,
    };
    URL.revokeObjectURL(video.src);
    video.remove();
    await audioCtx.close().catch(() => undefined);
    return result;
  }, base64);
}

function watchDownloads(page) {
  const items = [];
  const handler = (download) => items.push(download);
  page.on('download', handler);
  return { items, stop: () => page.off('download', handler) };
}

async function waitForDownloads(watcher, count, timeoutMs = 20000) {
  const started = Date.now();
  while (watcher.items.length < count) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Expected ${count} downloads, saw ${watcher.items.length}: ${watcher.items.map((item) => item.suggestedFilename()).join(', ')}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return watcher.items.slice(0, count);
}

let server = null;
let browser = null;
let passed = 0;
let failedStep = '';
const pageErrors = [];
const consoleErrors = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok ${String(passed).padStart(2, '0')} - ${name}`);
  } catch (error) {
    failedStep = name;
    console.error(`  FAIL - ${name}`);
    throw error;
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(`Preview server exited early with code ${server.exitCode}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Preview server did not answer at ${url}`);
}

async function stopServer() {
  if (!server) return;
  const proc = server;
  server = null;
  if (process.platform !== 'win32' && proc.pid) {
    try {
      process.kill(-proc.pid, 'SIGTERM');
      return;
    } catch {
      // Fall through to a direct kill.
    }
  }
  try {
    proc.kill('SIGTERM');
  } catch {
    // Already gone.
  }
}

const tile = (page, name) => page.locator(`.input-tile[aria-label^="${name}."]`);
const tileNames = (page) =>
  page.locator('.input-tile .tile-name').evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()));
const sourceName = (page, bus) =>
  page.locator(bus === 'program' ? '.monitor-program .monitor-source-name' : '.monitor-preview .monitor-source-name').innerText();

async function canvasStats(page, selector, region = [0, 0, 1, 1]) {
  return page.evaluate(
    ({ selector, region }) => {
      const canvas = document.querySelector(selector);
      if (!(canvas instanceof HTMLCanvasElement)) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const x0 = Math.max(0, Math.floor(canvas.width * region[0]));
      const y0 = Math.max(0, Math.floor(canvas.height * region[1]));
      const x1 = Math.min(canvas.width, Math.ceil(canvas.width * region[2]));
      const y1 = Math.min(canvas.height, Math.ceil(canvas.height * region[3]));
      const data = ctx.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
      let count = 0;
      let total = 0;
      let nonBlack = 0;
      let hash = 2166136261;
      for (let i = 0; i < data.length; i += 4 * 11) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        total += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (r + g + b > 36) nonBlack += 1;
        count += 1;
        hash ^= (r << 16) ^ (g << 8) ^ b;
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      return { avg: total / count, nonBlack: nonBlack / count, hash, width: canvas.width, height: canvas.height };
    },
    { selector, region },
  );
}

async function setRange(locator, value) {
  await locator.evaluate((el, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, String(next));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function meterLevels(locator) {
  return locator.evaluate((root) =>
    Array.from(root.querySelectorAll('.stereo-meter .meter-fill')).map((fill) => {
      const match = /scaleY\(([^)]+)\)/.exec(fill.style.transform || '');
      return match ? Number(match[1]) : 0;
    }),
  );
}

/** Samples a meter over a short window so the slow pad modulation does not decide one reading. */
async function meterWindow(locator, durationMs = 900) {
  const samples = [];
  const end = Date.now() + durationMs;
  while (Date.now() < end) {
    const levels = await meterLevels(locator);
    samples.push(levels.length ? Math.max(...levels) : 0);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  const avg = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return { avg, min: Math.min(...samples), max: Math.max(...samples) };
}

function windowText(stats) {
  return `avg ${stats.avg.toFixed(3)}, min ${stats.min.toFixed(3)}, max ${stats.max.toFixed(3)}`;
}

async function canvasPixels(page, selector, points) {
  return page.evaluate(
    ({ selector, points }) => {
      const canvas = document.querySelector(selector);
      if (!(canvas instanceof HTMLCanvasElement)) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      return points.map(([x, y]) => Array.from(ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data));
    },
    { selector, points },
  );
}

async function greenPixelCount(page, selector, region) {
  return page.evaluate(
    ({ selector, region }) => {
      const canvas = document.querySelector(selector);
      if (!(canvas instanceof HTMLCanvasElement)) return -1;
      const ctx = canvas.getContext('2d');
      if (!ctx) return -1;
      const [x, y, w, h] = region;
      const data = ctx.getImageData(x, y, w, h).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (g > 150 && g > r + 60 && g > b + 25) count += 1;
      }
      return count;
    },
    { selector, region },
  );
}

/** Reads the Master limiter gain-reduction readout over a window and returns its most negative value. */
async function limiterReductionMin(page) {
  let min = 0;
  const end = Date.now() + 950;
  while (Date.now() < end) {
    const text = await page.locator('.limiter-gr').innerText();
    const match = /(-?\d+(?:\.\d+)?)\s*dB/.exec(text);
    if (match) min = Math.min(min, Number(match[1]));
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return min;
}

async function clipPosition(page) {
  const span = page.locator('.clip-transport .clip-time').first();
  return {
    current: Number(await span.getAttribute('data-current')),
    duration: Number(await span.getAttribute('data-duration')),
  };
}

async function waitForTileReady(page, name, timeout = 12000) {
  await page.waitForFunction(
    (tileName) => {
      const el = document.querySelector(`.input-tile[aria-label^="${tileName}."]`);
      return Boolean(el) && !el.querySelector('.tile-status') && !el.classList.contains('has-error');
    },
    name,
    { timeout },
  );
}

async function dispatchFileDragStart(page, name, mime, bytes) {
  await page.evaluate(
    ({ name, mime, bytes }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type: mime }));
      window.__lumacastSmokeTransfer = transfer;
      const target = document.querySelector('.app-shell');
      for (const type of ['dragenter', 'dragover']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
      }
    },
    { name, mime, bytes: Array.from(bytes) },
  );
}

async function dispatchFileDrop(page) {
  await page.evaluate(() => {
    const transfer = window.__lumacastSmokeTransfer;
    const target = document.querySelector('.app-shell');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    delete window.__lumacastSmokeTransfer;
  });
}

async function storedAssetKeys(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-assets', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('assets')) request.result.createObjectStore('assets');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('assets', 'readonly');
          const keys = tx.objectStore('assets').getAllKeys();
          keys.onerror = () => reject(keys.error);
          keys.onsuccess = () => {
            db.close();
            resolve(keys.result.map((key) => String(key)));
          };
        };
      }),
  );
}

async function solidPngBytes(page, fill) {
  return page.evaluate(async (color) => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 48, 48);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, fill);
}

async function main() {
  const distIndex = path.join(root, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    throw new Error('dist/index.html is missing. Run "npm run build" before the browser smoke test.');
  }

  const port = await getFreePort();
  const url = `http://127.0.0.1:${port}/`;
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  server = spawn(npx, ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: root,
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });

  await waitForServer(url);

  const executablePath = process.env.CHROMIUM_EXECUTABLE || undefined;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${fakeMicWavPath}`,
      ],
    });
  } catch (error) {
    const hint = executablePath
      ? `Could not start CHROMIUM_EXECUTABLE=${executablePath}: ${error.message}`
      : `Could not start Playwright Chromium. Run "npx playwright install chromium" (Linux CI also needs "npx playwright install-deps chromium"). ${error.message.split('\n')[0]}`;
    throw new Error(hint);
  }

  const context = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    const text = message.text();
    // The mocked WHIP endpoint answers 500 on purpose; the browser logs that failed request.
    if (message.type() === 'error' && !/favicon/i.test(text) && !/status of 500/i.test(text) && !/whip-smoke/.test(message.location().url ?? '')) {
      consoleErrors.push(text);
    }
  });

  console.log('LumaCast Studio browser smoke test');

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.app-shell');
  await page.waitForFunction(
    (selector) => {
      const canvas = document.querySelector(selector);
      return canvas instanceof HTMLCanvasElement && canvas.width >= 320 && canvas.height >= 180;
    },
    PROGRAM,
    { timeout: 15000 },
  );
  await page.waitForTimeout(1100);

  await step('app loads with the seeded production and live canvases', async () => {
    assert((await page.title()).includes('LumaCast Studio'), 'Page title is missing LumaCast Studio');
    assert((await page.locator('input[aria-label="Production name"]').inputValue()) === 'Evening Edition', 'Seeded production name');
    assert((await tileNames(page)).length === 11, `Expected 11 seeded inputs, saw ${(await tileNames(page)).length}`);
    const preview = await canvasStats(page, PREVIEW);
    const program = await canvasStats(page, PROGRAM);
    assert(preview && preview.width === 1280 && preview.height === 720, 'Preview canvas is not 1280x720');
    assert(program && program.width === 1280 && program.height === 720, 'Program canvas is not 1280x720');
    assert(preview.avg > 8 && preview.nonBlack > 0.2, `Preview canvas looks blank (avg ${preview?.avg})`);
    assert(program.avg > 8 && program.nonBlack > 0.2, `Program canvas looks blank (avg ${program?.avg})`);
  });

  await step('queue, Cut, transition effect and Take drive the Program bus', async () => {
    await tile(page, 'Skyline Live').click();
    assert((await sourceName(page, 'preview')) === 'Skyline Live', 'Clicking a tile should queue it in Preview');
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Skyline Live', 'Cut should move Preview to Program');
    await page.waitForTimeout(250);
    const cutStats = await canvasStats(page, PROGRAM);
    assert(cutStats && cutStats.avg > 8, 'Program canvas went blank after Cut');

    await tile(page, 'Studio Wide').click();
    const wipe = page.getByRole('button', { name: 'Wipe transition', exact: true });
    await wipe.click();
    assert((await wipe.getAttribute('aria-pressed')) === 'true', 'Wipe effect should be selected');
    await page.locator('.take-btn').click();
    await page.waitForTimeout(1300);
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Take should move the queued source to Program');
    const takeStats = await canvasStats(page, PROGRAM);
    assert(takeStats && takeStats.avg > 8, 'Program canvas went blank after Take');
  });

  await step('T-bar keyboard mix commits and a scene renders on Program', async () => {
    await tile(page, 'Test Bars').click();
    const tbar = page.locator('[aria-label="Manual transition T-bar"]');
    await tbar.focus();
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(1200);
    assert((await sourceName(page, 'program')) === 'Test Bars', 'T-bar at 100% should commit Preview to Program');

    await tile(page, 'Anchor + Guest').click();
    await page.locator('.take-btn').click();
    await page.waitForTimeout(1300);
    assert((await sourceName(page, 'program')) === 'Anchor + Guest', 'Take should put the scene on Program');
    const sceneStats = await canvasStats(page, PROGRAM);
    assert(sceneStats && sceneStats.avg > 8 && sceneStats.nonBlack > 0.2, 'Scene should render non-blank Program video');
  });

  let addedColour = '';
  await step('added Colour input can be undone and redone from buttons and keyboard', async () => {
    const before = await tileNames(page);
    await page.locator('.footer-add').click();
    await page.getByRole('dialog', { name: 'Add an input' }).waitFor({ state: 'visible' });
    await page.locator('.add-card', { hasText: 'Colour' }).first().click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before.length);
    addedColour = (await tileNames(page)).find((name) => !before.includes(name)) ?? '';
    assert(addedColour.startsWith('Colour'), `New colour input name was "${addedColour}"`);
    assert((await page.getByRole('dialog').count()) === 0, 'Add Input dialog should close after adding');

    const undoBtn = page.getByRole('button', { name: 'Undo last edit' });
    const redoBtn = page.getByRole('button', { name: 'Redo last undone edit' });
    await undoBtn.click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count, before.length);
    assert(await redoBtn.isEnabled(), 'Redo should be enabled after Undo');
    await redoBtn.click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before.length);

    await page.locator('.deck-hint').click();
    await page.keyboard.press('Control+z');
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count, before.length);
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before.length);
  });

  await step('title edits and overlay toggles redraw the Program canvas on a static colour source', async () => {
    await tile(page, addedColour).click();
    await page.locator('.cut-btn').click();
    await page.waitForTimeout(350);
    // Stop before the right edge of the panel: the bold template pulses its accent strip there.
    const region = [0.055, 0.66, 0.405, 0.9];
    const solidA = await canvasStats(page, PROGRAM, [0.3, 0.05, 0.7, 0.35]);
    await page.waitForTimeout(220);
    const solidB = await canvasStats(page, PROGRAM, [0.3, 0.05, 0.7, 0.35]);
    assert(solidA.hash === solidB.hash && solidA.avg > 5, 'Colour source should paint a steady solid frame');

    await page.waitForTimeout(700);
    const baseA = await canvasStats(page, PROGRAM, region);
    await page.waitForTimeout(180);
    const baseB = await canvasStats(page, PROGRAM, region);
    assert(baseA.hash === baseB.hash, 'Lower third should settle after its entrance');

    await tile(page, 'Lower Third').dblclick();
    const headline = page.getByLabel('Headline', { exact: true });
    await headline.waitFor({ state: 'visible' });
    assert((await headline.inputValue()) === 'Maya Chen', 'Lower third editor should show the seeded headline');
    await headline.fill('Browser QA Anchor');
    await page.waitForTimeout(300);
    const edited = await canvasStats(page, PROGRAM, region);
    assert(edited.hash !== baseA.hash, 'Program canvas did not change after editing the title');

    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForTimeout(300);
    assert((await headline.inputValue()) === 'Maya Chen', 'Undo should restore the title text');
    const undone = await canvasStats(page, PROGRAM, region);
    assert(undone.hash === baseA.hash, 'Undo did not restore the title pixels');
    await page.getByRole('button', { name: 'Redo last undone edit' }).click();
    await page.waitForTimeout(300);
    assert((await headline.inputValue()) === 'Browser QA Anchor', 'Redo should reapply the title text');
    const redone = await canvasStats(page, PROGRAM, region);
    assert(redone.hash === edited.hash, 'Redo did not restore the edited title pixels');

    const slot = page.locator('.ovr-slot').first();
    await slot.locator('.ovr-main').click();
    await page.waitForTimeout(320);
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Overlay slot should turn off');
    const hidden = await canvasStats(page, PROGRAM, region);
    assert(hidden.hash !== edited.hash, 'Hiding Overlay 1 did not change the Program canvas');
    await slot.locator('.ovr-main').click();
    await page.waitForTimeout(900);
    assert(await slot.evaluate((el) => el.classList.contains('is-active')), 'Overlay slot should turn back on');
    const shown = await canvasStats(page, PROGRAM, region);
    assert(shown.hash === edited.hash, 'Showing Overlay 1 did not restore the title');
  });

  await step('undo and redo keep live Program and overlay on/off state', async () => {
    // Live Cut, a recorded transition edit, then another live Cut.
    await tile(page, 'Skyline Live').click();
    await page.locator('.cut-btn').click();
    await page.getByRole('button', { name: 'Fade transition', exact: true }).click();
    await tile(page, 'Studio Wide').click();
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Second Cut should put Studio Wide on Program');

    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForTimeout(200);
    const undoBtn = page.getByRole('button', { name: 'Undo last edit' });
    const redoBtn = page.getByRole('button', { name: 'Redo last undone edit' });
    assert((await page.getByRole('button', { name: 'Wipe transition', exact: true }).getAttribute('aria-pressed')) === 'true', 'Undo should restore the previous transition effect');
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Undo of an effect edit must keep the live Program source');
    await redoBtn.click();
    await page.waitForTimeout(200);
    assert((await page.getByRole('button', { name: 'Fade transition', exact: true }).getAttribute('aria-pressed')) === 'true', 'Redo should reapply the transition effect');
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Redo of an effect edit must keep the live Program source');

    // Record a fresh headline edit, hide Overlay 1 (live), then undo and redo the headline edit.
    const slot = page.locator('.ovr-slot').first();
    await tile(page, 'Lower Third').dblclick();
    const headline = page.getByLabel('Headline', { exact: true });
    await headline.waitFor({ state: 'visible' });
    await headline.fill('QA Live Undo');
    await page.waitForTimeout(200);
    await slot.locator('.ovr-main').click();
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Overlay 1 should be hidden before Undo');
    await undoBtn.click();
    await page.waitForTimeout(250);
    assert((await headline.inputValue()) === 'Browser QA Anchor', 'Undo should restore the earlier headline');
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Undo of a headline edit must keep Overlay 1 off');
    await redoBtn.click();
    await page.waitForTimeout(250);
    assert((await headline.inputValue()) === 'QA Live Undo', 'Redo should reapply the headline');
    assert(!(await slot.evaluate((el) => el.classList.contains('is-active'))), 'Redo of a headline edit must keep Overlay 1 off');
    await slot.locator('.ovr-main').click();
    await page.waitForTimeout(250);
    assert(await slot.evaluate((el) => el.classList.contains('is-active')), 'Overlay 1 should show again for later checks');
  });

  await step('input search narrows the deck and digit shortcuts follow the filtered order', async () => {
    const search = page.getByLabel('Find inputs');
    await search.fill('skyline');
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 1);
    assert((await tileNames(page))[0] === 'Skyline Live', 'Search should leave only Skyline Live');
    assert((await page.locator('.input-deck .deck-title .strip-count').innerText()).trim() === '1/12', 'Search count badge should show 1/12');

    const previewBefore = await sourceName(page, 'preview');
    await search.press('1');
    assert((await search.inputValue()) === 'skyline1', 'Typing a digit in the search box should edit the query, not trigger a shortcut');
    assert((await sourceName(page, 'preview')) === previewBefore, 'Digit typed in the search box must not queue a source');
    await search.press('Backspace');
    assert((await tileNames(page)).length === 1, 'Deleting the typed digit should restore the one match');

    await page.locator('.deck-hint').click();
    await page.keyboard.press('1');
    await page.waitForTimeout(180);
    assert((await sourceName(page, 'preview')) === 'Skyline Live', 'Digit 1 should queue the first filtered source');

    await page.getByRole('button', { name: 'Clear input search' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 12);

    await page.locator('.filter-chip', { hasText: 'Scenes' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 2);
    await search.fill('anchor');
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 1);
    assert((await tileNames(page))[0] === 'Anchor + Guest', 'Category and search text should combine');
    await page.getByRole('button', { name: 'Clear input search' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 2);

    await page.locator('.filter-chip', { hasText: 'All' }).click();
    await search.fill('zzzz');
    await page.locator('.deck-empty').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Show all inputs' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.input-tile').length === 12);
    assert((await search.inputValue()) === '', 'Show all inputs should clear the search');
  });

  await step('mixer pad unmute produces live stereo meter movement', async () => {
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.waitFor({ state: 'visible' });
    await channel.getByRole('button', { name: 'Unmute Control Room Pad' }).click();
    await page.waitForTimeout(650);
    const levels = await channel.evaluate((el) =>
      Array.from(el.querySelectorAll('.stereo-meter .meter-fill')).map((fill) => {
        const match = /scaleY\(([^)]+)\)/.exec(fill.style.transform || '');
        return match ? Number(match[1]) : 0;
      }),
    );
    assert(levels.length === 2, 'Pad channel should show a stereo meter');
    assert(levels.some((level) => level > 0.015), `Pad meter should move after unmute (levels ${levels.join(', ')})`);
  });

  await step('mixer buses, headphone cue and channel processing route levels', async () => {
    const masterMeter = page.locator('.master-card .stereo-meter');
    const busAMeter = page.locator('.mixer-bus-card[data-bus="a"] .stereo-meter');
    const headphoneCard = page.locator('.mixer-headphone-card');
    const headphoneMeter = headphoneCard.locator('.stereo-meter');
    const masterStart = await meterLevels(masterMeter);
    assert(masterStart.some((level) => level > 0.015), `Master meter should move with the pad unmuted (levels ${masterStart.join(', ')})`);
    const headphoneOnMaster = await meterLevels(headphoneMeter);
    assert(headphoneOnMaster.some((level) => level > 0.015), `Headphone cue on Master should move with Master (levels ${headphoneOnMaster.join(', ')})`);

    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    const masterSend = channel.getByRole('button', { name: 'Send Control Room Pad to Master' });
    const busASend = channel.getByRole('button', { name: 'Send Control Room Pad to Bus A' });
    const busBSend = channel.getByRole('button', { name: 'Send Control Room Pad to Bus B' });
    assert((await masterSend.getAttribute('aria-pressed')) === 'true', 'Channels should send to Master by default');
    assert((await busASend.getAttribute('aria-pressed')) === 'false', 'Bus A send should be off by default');
    assert((await busBSend.getAttribute('aria-pressed')) === 'false', 'Bus B send should be off by default');

    await masterSend.click();
    await page.waitForTimeout(2700);
    const masterAfter = await meterLevels(masterMeter);
    assert(masterAfter.every((level) => level < 0.05), `Master meter should fall after the Master send turns off (levels ${masterAfter.join(', ')})`);
    const headAfterMasterOff = await meterLevels(headphoneMeter);
    assert(headAfterMasterOff.every((level) => level < 0.05), `Headphone cue on Master should fall with Master (levels ${headAfterMasterOff.join(', ')})`);
    const busAOff = await meterLevels(busAMeter);
    assert(busAOff.every((level) => level < 0.05), `Bus A meter should stay quiet while its send is off (levels ${busAOff.join(', ')})`);

    await busASend.click();
    await page.waitForTimeout(800);
    const busA = await meterLevels(busAMeter);
    assert(busA.some((level) => level > 0.05), `Bus A meter should move after its send opens (levels ${busA.join(', ')})`);
    const headOnMaster = await meterLevels(headphoneMeter);
    assert(headOnMaster.every((level) => level < 0.05), `Headphone cue on Master should stay quiet while Bus A plays (levels ${headOnMaster.join(', ')})`);

    await headphoneCard.getByRole('button', { name: 'Bus A', exact: true }).click();
    await page.waitForTimeout(700);
    const headOnBusA = await meterLevels(headphoneMeter);
    assert(headOnBusA.some((level) => level > 0.05), `Headphone cue on Bus A should move (levels ${headOnBusA.join(', ')})`);

    await setRange(page.getByLabel('Bus A volume', { exact: true }), 0.6);
    await setRange(page.getByLabel('Headphone volume', { exact: true }), 0.7);
    assert((await page.getByLabel('Bus A volume', { exact: true }).inputValue()) === '0.6', 'Bus A volume should be 60%');
    assert((await headphoneCard.getByRole('button', { name: 'Bus A', exact: true }).getAttribute('aria-pressed')) === 'true', 'Headphone cue should stay on Bus A');
    await masterSend.click();
    assert((await masterSend.getAttribute('aria-pressed')) === 'true', 'Master send should turn back on');
    assert((await busASend.getAttribute('aria-pressed')) === 'true', 'Bus A send should stay on');

    await setRange(channel.getByLabel('Control Room Pad gain trim'), 6);
    await setRange(channel.getByLabel('Control Room Pad EQ low'), 3);
    await setRange(channel.getByLabel('Control Room Pad EQ mid'), -2);
    await setRange(channel.getByLabel('Control Room Pad EQ high'), 4.5);
    await channel.getByRole('switch', { name: 'Control Room Pad compressor' }).click();
    await setRange(channel.getByLabel('Control Room Pad compressor threshold'), -30);
    await setRange(channel.getByLabel('Control Room Pad compressor ratio'), 6);
    await channel.getByRole('switch', { name: 'Control Room Pad gate' }).click();
    await setRange(channel.getByLabel('Control Room Pad gate threshold'), -55);
    await setRange(channel.getByLabel('Control Room Pad gate release'), 300);
    const fxText = await channel.innerText();
    assert((await channel.getByLabel('Control Room Pad gain trim').inputValue()) === '6', 'Gain trim should be +6 dB');
    assert(fxText.includes('+6.0 dB') && fxText.includes('+4.5 dB') && fxText.includes('-2.0 dB'), 'EQ and gain trim readouts should show the set values');
    assert((await channel.getByRole('switch', { name: 'Control Room Pad compressor' }).getAttribute('aria-checked')) === 'true', 'Compressor should be on');
    assert((await channel.getByRole('switch', { name: 'Control Room Pad gate' }).getAttribute('aria-checked')) === 'true', 'Gate should be on');
    assert((await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).getAttribute('aria-expanded')) === 'true', 'Channel processing panel should stay open');
    await page.waitForTimeout(500);
    const padAfterFx = await meterLevels(channel);
    assert(padAfterFx.some((level) => level > 0.015), `Pad channel should still pass audio after processing (levels ${padAfterFx.join(', ')})`);
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('dropping an image file adds a ready image input', async () => {
    const pngBytes = await solidPngBytes(page, '#c8f560');
    const before = (await tileNames(page)).length;
    await dispatchFileDragStart(page, 'Dropped Logo.png', 'image/png', pngBytes);
    assert(await page.locator('.app-shell').evaluate((el) => el.classList.contains('is-dragging')), 'Drag overlay should show while a file is dragged over the window');
    await dispatchFileDrop(page);
    assert(!(await page.locator('.app-shell').evaluate((el) => el.classList.contains('is-dragging'))), 'Drag overlay should hide after drop');
    await waitForTileReady(page, 'Dropped Logo');
    assert((await tileNames(page)).length === before + 1, 'Image drop should add one input');
    await page.waitForTimeout(250);
    const dropped = tile(page, 'Dropped Logo');
    assert(!(await dropped.evaluate((el) => el.classList.contains('has-error'))), 'Dropped image should not show Offline');
  });

  await step('dropping a video file adds a ready input', async () => {
    const webmBytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 90;
      const ctx = canvas.getContext('2d');
      let frame = 0;
      const paint = () => {
        ctx.fillStyle = `hsl(${(frame * 37) % 360}, 65%, 45%)`;
        ctx.fillRect(0, 0, 160, 90);
        frame += 1;
      };
      paint();
      const stream = canvas.captureStream(12);
      const mime = ['video/webm;codecs=vp8', 'video/webm'].find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? '';
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 400_000 } : { videoBitsPerSecond: 400_000 });
      const chunks = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      const stopped = new Promise((resolve) => recorder.addEventListener('stop', resolve, { once: true }));
      recorder.start();
      const timer = setInterval(paint, 70);
      await new Promise((resolve) => setTimeout(resolve, 900));
      clearInterval(timer);
      recorder.stop();
      await stopped;
      const blob = new Blob(chunks, { type: 'video/webm' });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const before = (await tileNames(page)).length;
    await dispatchFileDragStart(page, 'Dropped Clip.webm', 'video/webm', webmBytes);
    await dispatchFileDrop(page);
    await waitForTileReady(page, 'Dropped Clip', 15000);
    assert((await tileNames(page)).length === before + 1, 'Video drop should add one input');
  });

  await step('video Playback card controls Loop, speed, transport and Restart on take', async () => {
    await tile(page, 'Dropped Clip').dblclick();
    const card = page.locator('.insp-card', { hasText: 'PLAYBACK' });
    await card.waitFor({ state: 'visible' });
    const loop = card.getByRole('switch', { name: 'Loop video' });
    assert((await loop.getAttribute('aria-checked')) === 'true', 'Loop video should default to on');
    await loop.click();
    assert((await loop.getAttribute('aria-checked')) === 'false', 'Loop video switch should turn off');
    await card.getByRole('button', { name: '1.5×', exact: true }).click();
    await page.waitForTimeout(120);
    assert((await card.locator('.insp-badge').innerText()).trim() === '1.50×', 'Playback badge should show 1.50×');
    assert((await card.getByLabel('Playback speed', { exact: true }).inputValue()) === '1.5', 'Playback speed slider should be 1.5');
    assert((await card.getByRole('button', { name: '1.5×', exact: true }).getAttribute('aria-pressed')) === 'true', '1.5× speed preset should be active');

    const restart = card.getByRole('switch', { name: 'Restart on take' });
    assert((await restart.getAttribute('aria-checked')) === 'false', 'Restart on take should default to off');
    await restart.click();
    assert((await restart.getAttribute('aria-checked')) === 'true', 'Restart on take should turn on');

    // Slow the clip down so the play head can be read between transport and take checks.
    await setRange(card.getByLabel('Playback speed', { exact: true }), 0.25);
    await page.waitForTimeout(150);
    assert((await card.locator('.insp-badge').innerText()).trim() === '0.25×', 'Playback badge should show 0.25×');
    const transport = card.locator('.clip-transport');
    await transport.waitFor({ state: 'visible' });
    const timeLabel = (await transport.locator('.clip-time').innerText()).trim();
    assert(/^\d+:\d{2}\.\d \/ \d+:\d{2}\.\d$/.test(timeLabel), `Clip position readout should show current / duration, saw "${timeLabel}"`);
    assert((await clipPosition(page)).duration > 0.2, 'Dropped clip should report a playable duration');
    assert((await transport.getAttribute('aria-label')) === 'Clip transport for Dropped Clip', 'Clip transport should name the input');

    // Pause freezes the position, Play resumes it, and Restart starts the clip from the beginning.
    // The readout polls every 120 ms, so wait for its position to reset before waiting for a later position.
    await transport.getByRole('button', { name: 'Restart clip' }).click();
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) < 0.2;
    }, undefined, { timeout: 1500 });
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) >= 0.55;
    }, undefined, { timeout: 8000 });
    await transport.getByRole('button', { name: 'Pause clip' }).click();
    await transport.getByRole('button', { name: 'Play clip' }).waitFor({ state: 'visible' });
    const pausedAt = (await clipPosition(page)).current;
    assert(pausedAt > 0.4, `Clip should pause past the halfway point, saw ${pausedAt}`);
    await page.waitForTimeout(220);
    const stillPaused = (await clipPosition(page)).current;
    assert(Math.abs(stillPaused - pausedAt) < 0.02, `Paused clip position moved from ${pausedAt} to ${stillPaused}`);

    await transport.getByRole('button', { name: 'Play clip' }).click();
    await transport.getByRole('button', { name: 'Pause clip' }).waitFor({ state: 'visible' });
    await page.waitForTimeout(260);
    await transport.getByRole('button', { name: 'Pause clip' }).click();
    await transport.getByRole('button', { name: 'Play clip' }).waitFor({ state: 'visible' });
    const played = (await clipPosition(page)).current;
    assert(played > pausedAt + 0.03, `Play should advance the clip (paused ${pausedAt}, played ${played})`);

    await transport.getByRole('button', { name: 'Restart clip' }).click();
    await transport.getByRole('button', { name: 'Pause clip' }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) < 0.35;
    }, undefined, { timeout: 1500 });
    const restarted = (await clipPosition(page)).current;
    assert(restarted < 0.45 && restarted < played - 0.1, `Restart clip should start over (was ${played}, now ${restarted})`);
    await page.waitForTimeout(420);
    const afterRestart = (await clipPosition(page)).current;
    assert(afterRestart > restarted + 0.04, `Restarted clip should keep playing (${restarted} to ${afterRestart})`);

    // Studio Wide is on Program and the clip is queued in Preview: Cut it live to check Restart on take.
    const transportCard = page.locator('.insp-card', { hasText: 'PLAYBACK' });
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) >= 0.55;
    }, undefined, { timeout: 8000 });
    await page.waitForTimeout(140);
    const beforeCut = (await clipPosition(page)).current;
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Dropped Clip', 'Cut should put Dropped Clip on Program');
    await page.waitForFunction((prev) => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) < prev - 0.15;
    }, beforeCut, { timeout: 2000 });
    const afterCut = (await clipPosition(page)).current;
    assert(afterCut < 0.5, `Cut should restart the clip from the start (before ${beforeCut}, after ${afterCut})`);

    // Cut Studio Wide back, then take the clip with the T-bar to check the manual transition hook.
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Studio Wide should return to Program before the T-bar take');
    await transportCard.getByRole('button', { name: 'Restart clip' }).click();
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) < 0.2;
    }, undefined, { timeout: 1500 });
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) >= 0.55;
    }, undefined, { timeout: 8000 });
    await page.waitForTimeout(140);
    const beforeTbar = (await clipPosition(page)).current;
    const tbar = page.locator('[aria-label="Manual transition T-bar"]');
    await tbar.focus();
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowUp');
    assert((await sourceName(page, 'program')) === 'Dropped Clip', 'T-bar at 100% should take Dropped Clip to Program');
    await page.waitForFunction((prev) => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) < prev - 0.15;
    }, beforeTbar, { timeout: 2000 });
    const afterTbar = (await clipPosition(page)).current;
    assert(afterTbar < 0.5, `T-bar take should restart the clip from the start (before ${beforeTbar}, after ${afterTbar})`);

    // Leave Studio Wide on Program, the clip queued in Preview, speed at 1.5× and Restart on take on.
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Studio Wide should be back on Program before Save');
    await transportCard.getByRole('button', { name: '1.5×', exact: true }).click();
    await page.waitForTimeout(150);
    assert((await transportCard.locator('.insp-badge').innerText()).trim() === '1.50×', 'Playback badge should return to 1.50×');
    assert((await transportCard.getByRole('switch', { name: 'Restart on take' }).getAttribute('aria-checked')) === 'true', 'Restart on take should stay on');
    await tile(page, 'Dropped Clip').click();
    await transportCard.waitFor({ state: 'visible' });
  });

  await step('undo restores a removed media input from the local asset store', async () => {
    await page.getByRole('button', { name: 'Remove input' }).click();
    await page.waitForFunction(() => !document.querySelector('.input-tile[aria-label^="Dropped Clip."]'));
    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await waitForTileReady(page, 'Dropped Clip', 12000);
    await tile(page, 'Dropped Clip').dblclick();
    const card = page.locator('.insp-card', { hasText: 'PLAYBACK' });
    await card.waitFor({ state: 'visible' });
    assert((await card.getByRole('switch', { name: 'Loop video' }).getAttribute('aria-checked')) === 'false', 'Restored clip should keep Loop off');
    assert((await card.getByLabel('Playback speed', { exact: true }).inputValue()) === '1.5', 'Restored clip should keep its speed');
    assert((await card.getByRole('switch', { name: 'Restart on take' }).getAttribute('aria-checked')) === 'true', 'Restored clip should keep Restart on take');
  });

  await step('recording pauses, resumes with the timer frozen and still downloads a file', async () => {
    const before = await tileNames(page);
    await page.locator('.rec-action').click();
    await page.waitForFunction(() => document.querySelector('.rec-action')?.classList.contains('is-recording'));
    await page.waitForSelector('.monitor-program .screen-chip.is-rec', { timeout: 5000 });
    await page.waitForTimeout(650);
    await page.locator('.rec-pause').click();
    await page.waitForFunction(() => document.querySelector('.rec-pause')?.getAttribute('aria-label') === 'Resume recording');
    assert((await page.locator('.footer-status').innerText()).includes('PAUSED'), 'Footer status should show PAUSED');
    assert((await page.locator('.monitor-program .screen-chip.is-rec').innerText()).includes('PAUSED'), 'Program monitor chip should show PAUSED');
    const pausedTimer = (await page.locator('.rec-action .tabular').innerText()).trim();
    await page.waitForTimeout(600);
    assert(
      (await page.locator('.rec-action .tabular').innerText()).trim() === pausedTimer,
      'Recording timer should stay frozen while paused',
    );

    // The Recordings dialog offers the same Pause and Resume control while the recording is open.
    await page.locator('.rec-caret').click();
    const recDialog = page.getByRole('dialog', { name: 'Recordings' });
    await recDialog.waitFor({ state: 'visible' });
    assert(
      (await recDialog.locator('.callout.is-rec').innerText()).includes('Recording is paused'),
      'Recordings dialog should show the paused callout',
    );
    await recDialog.getByRole('button', { name: 'Resume', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.rec-pause')?.getAttribute('aria-label') === 'Pause recording');
    assert(
      (await recDialog.locator('.callout.is-rec').innerText()).includes('Recording is in progress'),
      'Recordings dialog should show recording in progress after Resume',
    );
    await page.waitForTimeout(1150);
    assert(
      (await recDialog.locator('.callout.is-rec .tabular').innerText()).trim() !== pausedTimer,
      'Recording timer should advance after Resume',
    );
    await recDialog.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.rec-pause')?.getAttribute('aria-label') === 'Resume recording');
    await recDialog.getByRole('button', { name: 'Close dialog' }).click();
    await recDialog.waitFor({ state: 'hidden' });
    await page.locator('.rec-pause').click();
    await page.waitForFunction(() => document.querySelector('.rec-pause')?.getAttribute('aria-label') === 'Pause recording');
    await page.waitForTimeout(900);

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      page.locator('.rec-action').click(),
    ]);
    const filename = download.suggestedFilename();
    assert(/\.(webm|mp4)$/i.test(filename), `Unexpected recording filename: ${filename}`);
    const downloadPath = path.join(tmpDir, 'recording-download');
    await download.saveAs(downloadPath);
    assert(statSync(downloadPath).size > 500, 'Recording download is unexpectedly small');
    await page.waitForFunction(() => !document.querySelector('.rec-action')?.classList.contains('is-recording'));

    await page.getByRole('button', { name: 'Open recordings library' }).click();
    await page.getByRole('dialog', { name: 'Recordings' }).waitFor({ state: 'visible' });
    assert((await page.locator('.rec-row').count()) >= 1, 'Recordings library should list the new clip');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    assert((await tileNames(page)).length === before.length, 'Recording should not add studio inputs');
  });

  await step('Output 2 window shows Program by default and switches its source', async () => {
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('.app-footer button', { hasText: 'Output 2' }).click(),
    ]);
    await popup.waitForSelector('#lumacast-out2');
    await popup.waitForFunction(
      () => {
        const canvas = document.getElementById('lumacast-out2');
        return canvas instanceof HTMLCanvasElement && canvas.width >= 640 && canvas.height >= 360;
      },
      undefined,
      { timeout: 8000 },
    );
    await popup.waitForTimeout(600);
    const select = popup.locator('#lumacast-out2-source');
    assert((await select.inputValue()) === 'program', 'Output 2 should start on Program');
    const options = await select.locator('option').allTextContents();
    assert(options[0] === 'Program' && options[1] === 'Preview' && options.length >= 4, `Output 2 source list mismatch: ${options.join(', ')}`);
    const programFrame = await canvasStats(popup, '#lumacast-out2');
    assert(programFrame && programFrame.width === 1280 && programFrame.height === 720, `Output 2 canvas should use the project format, saw ${programFrame?.width}x${programFrame?.height}`);
    assert(programFrame.avg > 6 && programFrame.nonBlack > 0.15, `Output 2 Program frame looks blank (avg ${programFrame?.avg})`);

    await select.selectOption('preview');
    await popup.waitForTimeout(650);
    assert((await select.inputValue()) === 'preview', 'Output 2 select should show Preview');
    const previewFrame = await canvasStats(popup, '#lumacast-out2');
    assert(previewFrame && previewFrame.avg > 6, `Output 2 Preview frame looks blank (avg ${previewFrame?.avg})`);
    assert(previewFrame.hash !== programFrame.hash, 'Output 2 should change when the source changes from Program to Preview');
    const outFs = popup.locator('#lumacast-out2-fs');
    assert((await outFs.innerText()).trim() === 'Fullscreen', 'Output 2 window should start with a Fullscreen button');
    await outFs.click();
    await popup.waitForFunction(
      () => Boolean(document.fullscreenElement) && document.getElementById('lumacast-out2-fs')?.textContent?.trim() === 'Exit fullscreen',
    );
    await outFs.click();
    await popup.waitForFunction(
      () => !document.fullscreenElement && document.getElementById('lumacast-out2-fs')?.textContent?.trim() === 'Fullscreen',
    );
    await popup.close();
    await page.waitForTimeout(150);
  });

  await step('Settings and Stream modal save recording and stream bitrate choices', async () => {
    await page.locator('.header-actions button', { hasText: 'Settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Production settings' });
    await dialog.waitFor({ state: 'visible' });
    const recordBitrate = dialog.getByLabel('Recording bitrate');
    assert((await recordBitrate.inputValue()) === '6', `Default recording bitrate should be 6 Mbps at 720p, saw ${await recordBitrate.inputValue()}`);
    await setRange(recordBitrate, 8);
    await page.waitForTimeout(120);
    assert((await recordBitrate.inputValue()) === '8', 'Recording bitrate slider should move to 8 Mbps');
    const readout = dialog.locator('.settings-section', { hasText: 'Recording bitrate' }).locator('.fader-value');
    assert((await readout.innerText()).trim() === '8.0 Mbps', `Recording bitrate readout was ${await readout.innerText()}`);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await dialog.waitFor({ state: 'hidden' });

    await page.locator('.stream-action').click();
    const streamDialog = page.getByRole('dialog', { name: 'Go live' });
    await streamDialog.waitFor({ state: 'visible' });
    const cap = streamDialog.getByLabel('Stream video bitrate');
    assert((await cap.inputValue()) === '0', 'Stream video bitrate should default to Auto');
    const choices = await cap.locator('option').allTextContents();
    assert(choices.join('|') === 'Auto (no cap)|2 Mbps|4 Mbps|6 Mbps|8 Mbps|10 Mbps', `Stream bitrate options were ${choices.join(', ')}`);
    await cap.selectOption('6000');
    assert((await cap.inputValue()) === '6000', 'Stream video bitrate should select 6 Mbps');
    await streamDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await streamDialog.waitFor({ state: 'hidden' });
  });

  let savedPath = '';
  let savedCount = 0;
  await step('Save downloads a lumacast v1 interchange file with earlier-build fields', async () => {
    await page.locator('input[aria-label="Production name"]').fill('Browser QA Show');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.header-actions button', { hasText: 'Save' }).click(),
    ]);
    assert(download.suggestedFilename() === 'browser-qa-show.lumacast.json', `Unexpected save filename: ${download.suggestedFilename()}`);
    savedPath = path.join(tmpDir, 'browser-qa.lumacast.json');
    await download.saveAs(savedPath);
    const file = JSON.parse(readFileSync(savedPath, 'utf8'));
    assert(file.format === 'lumacast' && file.version === 1, 'Saved file should be lumacast version 1');
    const project = file.project;
    assert(project.name === 'Browser QA Show', 'Saved project name mismatch');
    assert(project.settings.width === 1280 && project.settings.height === 720 && project.settings.fps === 30, 'Saved settings mismatch');
    assert(project.settings.transitionMs === 700 && project.transitionDurationMs === 700, 'Saved transition timing is missing');
    assert(Array.isArray(project.overlays) && project.overlays[0]?.inputId === 'title-lower' && project.overlays[0]?.active === true, 'Overlays should export as { id, inputId, active }');
    assert(Array.isArray(project.scenes) && project.scenes.length === 2, 'Scenes should export in the scenes list');
    const pipScene = project.scenes.find((scene) => scene.id === 'scene-pip');
    assert(pipScene && pipScene.layers.map((layer) => layer.preset).join(',') === 'full,pip-tr', 'Scene layer presets should use earlier-build names');
    const pipSceneInput = project.inputs.find((input) => input.id === 'scene-pip');
    assert(pipSceneInput?.type === 'scene' && pipSceneInput.sceneId === 'scene-pip', 'Scene inputs should carry sceneId');
    const clip = project.inputs.find((input) => input.name === 'Dropped Clip');
    assert(
      clip && clip.type === 'video' && clip.loop === false && clip.playbackRate === 1.5 && clip.restartOnTake === true && clip.assetId,
      'Saved video should keep loop, speed, Restart on take and assetId',
    );
    assert(
      project.settings.encoding && project.settings.encoding.recordBitrateKbps === 8000 && project.settings.encoding.streamMaxBitrateKbps === 6000,
      `Saved encoding settings mismatch: ${JSON.stringify(project.settings.encoding)}`,
    );
    assert(project.inputs.some((input) => input.name === 'Dropped Logo' && input.type === 'image'), 'Saved image input missing');
    assert(!JSON.stringify(project.inputs).match(/loadError|loading|replayNonce|assetUrl/), 'Saved inputs should not contain runtime-only fields');
    const padInput = project.inputs.find((input) => input.name === 'Control Room Pad');
    assert(padInput && padInput.audio, 'Saved pad should keep its channel audio settings');
    assert(
      padInput.audio.gainDb === 6 && padInput.audio.eq.low === 3 && padInput.audio.eq.mid === -2 && padInput.audio.eq.high === 4.5,
      `Saved pad gain/EQ mismatch: ${JSON.stringify(padInput.audio)}`,
    );
    assert(
      padInput.audio.compressor.enabled === true && padInput.audio.compressor.threshold === -30 && padInput.audio.compressor.ratio === 6,
      'Saved pad compressor mismatch',
    );
    assert(padInput.audio.gate.enabled === true && padInput.audio.gate.threshold === -55 && padInput.audio.gate.releaseMs === 300, 'Saved pad gate mismatch');
    assert(
      padInput.audio.routing.master === true && padInput.audio.routing.a === true && padInput.audio.routing.b === false,
      `Saved pad bus sends mismatch: ${JSON.stringify(padInput.audio.routing)}`,
    );
    assert(
      project.settings.audioBuses &&
        project.settings.audioBuses.aVolume === 0.6 &&
        project.settings.audioBuses.bVolume === 0.82 &&
        project.settings.audioBuses.headphoneVolume === 0.7 &&
        project.settings.audioBuses.headphoneCue === 'a',
      `Saved bus/headphone settings mismatch: ${JSON.stringify(project.settings.audioBuses)}`,
    );
    assert(project.settings.output2 && project.settings.output2.source === 'preview', 'Saved project should keep Output 2 on Preview');
    savedCount = project.inputs.length;
  });

  await step('Open restores the saved project, clears history and rehydrates dropped media', async () => {
    const extras = (await tileNames(page)).length;
    await page.locator('.footer-add').click();
    await page.locator('.add-card', { hasText: 'Colour' }).first().click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, extras);
    assert((await tileNames(page)).some((name) => name.startsWith('Colour 2')), 'Second colour input should be added before reopening');

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.header-actions button', { hasText: 'Open' }).click(),
    ]);
    await chooser.setFiles(savedPath);
    await page.waitForFunction(
      (count) => document.querySelectorAll('.input-tile').length === count && document.querySelector('input[aria-label="Production name"]')?.value === 'Browser QA Show',
      savedCount,
      { timeout: 12000 },
    );
    await waitForTileReady(page, 'Dropped Clip');
    await waitForTileReady(page, 'Dropped Logo');
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const restored = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    assert((await restored.getByLabel('Control Room Pad gain trim').inputValue()) === '6', 'Reopened project should restore the gain trim');
    assert((await restored.getByLabel('Control Room Pad EQ high').inputValue()) === '4.5', 'Reopened project should restore EQ high');
    assert((await restored.getByRole('button', { name: 'Send Control Room Pad to Master' }).getAttribute('aria-pressed')) === 'true', 'Reopened project should restore the Master send');
    assert((await restored.getByRole('button', { name: 'Send Control Room Pad to Bus A' }).getAttribute('aria-pressed')) === 'true', 'Reopened project should restore the Bus A send');
    assert((await restored.getByRole('button', { name: 'Send Control Room Pad to Bus B' }).getAttribute('aria-pressed')) === 'false', 'Reopened project should keep the Bus B send off');
    assert((await restored.getByRole('switch', { name: 'Control Room Pad compressor' }).getAttribute('aria-checked')) === 'true', 'Reopened project should restore the compressor switch');
    assert((await restored.getByRole('switch', { name: 'Control Room Pad gate' }).getAttribute('aria-checked')) === 'true', 'Reopened project should restore the gate switch');
    assert((await restored.getByLabel('Control Room Pad compressor ratio').inputValue()) === '6', 'Reopened project should restore the compressor ratio');
    assert((await restored.getByLabel('Control Room Pad gate release').inputValue()) === '300', 'Reopened project should restore the gate release');
    assert((await page.getByLabel('Bus A volume', { exact: true }).inputValue()) === '0.6', 'Reopened project should restore Bus A volume');
    assert((await page.locator('.mixer-headphone-card').getByRole('button', { name: 'Bus A', exact: true }).getAttribute('aria-pressed')) === 'true', 'Reopened project should restore the headphone cue');
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    assert(!(await tileNames(page)).some((name) => name.startsWith('Colour 2')), 'Reopened project should drop the unsaved colour');
    assert(!(await page.getByRole('button', { name: 'Undo last edit' }).isEnabled()), 'Undo should be disabled after opening a project');
    assert(!(await page.getByRole('button', { name: 'Redo last undone edit' }).isEnabled()), 'Redo should be disabled after opening a project');
  });

  await step('replay buffer arms, creates a clip and takes it live', async () => {
    await page.locator('[role="tab"]', { hasText: 'Replay' }).click();
    await page.getByRole('button', { name: 'Arm buffer' }).click();
    await page.waitForFunction(
      () => {
        const text = document.querySelector('.replay-buffer-meta .mono')?.textContent ?? '';
        const frames = Number.parseInt(text, 10);
        return Number.isFinite(frames) && frames >= 8;
      },
      undefined,
      { timeout: 12000 },
    );
    await page.waitForFunction(
      () => {
        const button = document.querySelector('.preset-buttons button');
        return button instanceof HTMLButtonElement && !button.disabled;
      },
      undefined,
      { timeout: 6000 },
    );
    await page.locator('.preset-buttons button').first().click();
    await page.waitForSelector('.replay-event');
    assert((await page.locator('.replay-event').count()) >= 1, 'Replay clip should appear in the event list');
    const replayTile = page.locator('.input-tile[aria-label^="Replay"]').first();
    assert((await replayTile.count()) === 1, 'Replay clip should add an input tile');
    const replayName = (await replayTile.locator('.tile-name').innerText()).trim();
    await page.locator('.replay-event').first().getByRole('button', { name: 'Take live' }).click();
    await page.waitForTimeout(1000);
    assert((await sourceName(page, 'program')) === replayName, 'Take live should put the replay clip on Program');
    const replayStats = await canvasStats(page, PROGRAM);
    assert(replayStats && replayStats.avg > 4, 'Replay clip should render Program frames');
  });

  await step('Production settings change the compositor format and header pills', async () => {
    await page.locator('.header-actions button', { hasText: 'Settings' }).click();
    const dialog = page.getByRole('dialog', { name: 'Production settings' });
    await dialog.waitFor({ state: 'visible' });
    await dialog.getByRole('button', { name: /1920 × 1080/ }).click();
    await page.waitForFunction(() => document.querySelector('.header-center')?.textContent?.includes('1920 × 1080'));
    await dialog.getByRole('button', { name: /60 fps/ }).click();
    await page.waitForFunction(() => document.querySelector('.header-center')?.textContent?.includes('60 fps'));
    await page.waitForTimeout(300);
    const wideProgram = await canvasStats(page, PROGRAM);
    assert(wideProgram && wideProgram.width === 1920 && wideProgram.height === 1080, `Program canvas should be 1920x1080, saw ${wideProgram?.width}x${wideProgram?.height}`);
    await dialog.getByRole('button', { name: /1280 × 720/ }).click();
    await dialog.getByRole('button', { name: /30 fps/ }).click();
    await page.waitForFunction(() => {
      const text = document.querySelector('.header-center')?.textContent ?? '';
      return text.includes('1280 × 720') && text.includes('30 fps');
    });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('Output 2 window restores its saved source and can show an input', async () => {
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('.app-footer button', { hasText: 'Output 2' }).click(),
    ]);
    await popup.waitForSelector('#lumacast-out2');
    await popup.waitForFunction(
      () => {
        const canvas = document.getElementById('lumacast-out2');
        return canvas instanceof HTMLCanvasElement && canvas.width >= 640;
      },
      undefined,
      { timeout: 8000 },
    );
    await popup.waitForTimeout(400);
    const select = popup.locator('#lumacast-out2-source');
    assert((await select.inputValue()) === 'preview', 'Output 2 should restore the saved Preview source');
    const previewFrame = await canvasStats(popup, '#lumacast-out2');
    assert(previewFrame && previewFrame.avg > 5, 'Output 2 Preview frame should not be blank');
    await select.selectOption('input:demo-bars');
    await popup.waitForTimeout(650);
    assert((await select.inputValue()) === 'input:demo-bars', 'Output 2 select should show the chosen input');
    const inputFrame = await canvasStats(popup, '#lumacast-out2');
    assert(inputFrame && inputFrame.avg > 5, `Output 2 input frame should not be blank (avg ${inputFrame?.avg})`);
    assert(inputFrame.hash !== previewFrame.hash, 'Output 2 should change when it switches to an input');
    await popup.close();
    await page.waitForTimeout(150);
  });

  await step('Multiview pages, auto-advance, tallies and pop-out work above 16 inputs', async () => {
    // Grow the deck from 15 to 17 inputs so Multiview must use two fixed 4x4 pages.
    for (let i = 0; i < 2; i += 1) {
      const before = (await tileNames(page)).length;
      await page.locator('.footer-add').click();
      await page.getByRole('dialog', { name: 'Add an input' }).waitFor({ state: 'visible' });
      await page.locator('.add-card', { hasText: 'Colour' }).first().click();
      await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before);
      assert((await page.getByRole('dialog').count()) === 0, 'Add Input dialog should close after adding a colour');
    }
    assert((await tileNames(page)).length === 17, `Expected 17 inputs before Multiview, saw ${(await tileNames(page)).length}`);

    await tile(page, 'Studio Wide').click();
    await page.locator('.cut-btn').click();
    assert((await sourceName(page, 'program')) === 'Studio Wide', 'Studio Wide should be on Program before opening Multiview');
    await tile(page, 'Test Bars').click();
    assert((await sourceName(page, 'preview')) === 'Test Bars', 'Test Bars should be queued in Preview before opening Multiview');

    await page.getByRole('button', { name: 'Multiview', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Multiview' });
    await dialog.waitFor({ state: 'visible' });
    const gridSelector = '.multiview-view canvas[aria-label="Multiview grid"]';
    await page.waitForTimeout(600);
    const gridStats = await canvasStats(page, gridSelector);
    assert(gridStats && gridStats.width === 1600 && gridStats.height === 900, `Multiview canvas should be 1600x900, saw ${gridStats?.width}x${gridStats?.height}`);
    assert(gridStats.avg > 5 && gridStats.nonBlack > 0.2, `Multiview canvas looks blank (avg ${gridStats?.avg})`);

    await dialog.getByRole('button', { name: 'Fullscreen', exact: true }).click();
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains('multiview-view') === true);
    await page.waitForTimeout(250);
    const fullscreenGrid = await canvasStats(page, gridSelector);
    assert(
      fullscreenGrid && fullscreenGrid.width === 1600 && fullscreenGrid.height === 900 && fullscreenGrid.avg > 5,
      'Multiview should keep drawing in fullscreen',
    );
    await dialog.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
    await page.waitForFunction(() => document.fullscreenElement === null);

    // Above 16 inputs the grid stays 4x4: cell 0 is x=46..414, y=18..225. Sample top borders of cells.
    const cellTop = (col, row) => [46 + col * 380 + 184, 18 + row * 219 + 2];
    const tally = await canvasPixels(page, gridSelector, [
      cellTop(0, 0), // Studio Wide on Program
      cellTop(3, 0), // Test Bars in Preview
      cellTop(1, 1), // Lower Third with active Overlay 1
      cellTop(0, 1), // Show Countdown, plain input
    ]);
    assert(tally, 'Multiview canvas pixels could not be read');
    const [pr, pg, pb] = tally[0];
    assert(pg > pr + 80 && pg > pb + 40, `Program cell border should be green, saw rgb(${tally[0].slice(0, 3).join(', ')})`);
    const [yR, yG, yB] = tally[1];
    assert(yR > 220 && yG > 120 && yG < 215 && yB < 110, `Preview cell border should be amber, saw rgb(${tally[1].slice(0, 3).join(', ')})`);
    const [oR, oG, oB] = tally[2];
    assert(oR > 160 && oG > 220 && oB < 130, `Overlay cell border should be lime, saw rgb(${tally[2].slice(0, 3).join(', ')})`);
    const [nR, nG, nB] = tally[3];
    assert(!(nG > nR + 80) && !(nR > 220 && nB < 110), `Plain cell border should be neutral, saw rgb(${tally[3].slice(0, 3).join(', ')})`);

    const pageLabel = dialog.locator('.mv-page-label');
    const prevPage = dialog.getByRole('button', { name: 'Previous multiview page' });
    const nextPage = dialog.getByRole('button', { name: 'Next multiview page' });
    assert((await prevPage.count()) === 1 && (await nextPage.count()) === 1, 'Two pages should show previous and next page buttons');
    assert((await pageLabel.innerText()).trim() === '1 / 2', `Multiview should start on page 1 / 2, saw "${(await pageLabel.innerText()).trim()}"`);

    await nextPage.click();
    await page.waitForFunction(() => document.querySelector('.multiview-view .mv-page-label')?.textContent?.trim() === '2 / 2');
    await page.waitForTimeout(450);
    const pageTwoStats = await canvasStats(page, gridSelector);
    assert(pageTwoStats && pageTwoStats.avg > 4, `Multiview page 2 looks blank (avg ${pageTwoStats?.avg})`);
    assert(pageTwoStats.hash !== gridStats.hash, 'Multiview page 2 should draw a different picture than page 1');
    const pageTwoPixels = await canvasPixels(page, gridSelector, [
      [230, 20], // cell 0 top border
      [230, 120], // cell 0 picture (the 17th input)
      [610, 120], // cell 1 stays empty
    ]);
    assert(pageTwoPixels, 'Multiview page 2 pixels could not be read');
    const [bR, bG, bB] = pageTwoPixels[0];
    assert(
      !(bG > bR + 80) && !(bR > 220 && bB < 110) && !(bR > 160 && bG > 220 && bB < 130),
      `Page 2 cell 0 should have a neutral border, saw rgb(${pageTwoPixels[0].slice(0, 3).join(', ')})`,
    );
    const fillSum = pageTwoPixels[1][0] + pageTwoPixels[1][1] + pageTwoPixels[1][2];
    assert(fillSum > 45, `Page 2 cell 0 should show the 17th input, saw rgb(${pageTwoPixels[1].slice(0, 3).join(', ')})`);
    const emptySum = pageTwoPixels[2][0] + pageTwoPixels[2][1] + pageTwoPixels[2][2];
    assert(emptySum < 70, `Page 2 cell 1 should stay empty, saw rgb(${pageTwoPixels[2].slice(0, 3).join(', ')})`);

    await prevPage.click();
    await page.waitForFunction(() => document.querySelector('.multiview-view .mv-page-label')?.textContent?.trim() === '1 / 2');
    // A manual page change restarts the 9-second auto-advance timer.
    await page.waitForTimeout(1000);
    assert((await pageLabel.innerText()).trim() === '1 / 2', 'Multiview should stay on the chosen page before the auto-advance delay');
    await page.waitForFunction(() => document.querySelector('.multiview-view .mv-page-label')?.textContent?.trim() === '2 / 2', undefined, {
      timeout: 15000,
    });

    const [mvPopup] = await Promise.all([
      context.waitForEvent('page'),
      dialog.getByRole('button', { name: /Pop out/ }).click(),
    ]);
    await mvPopup.waitForSelector('#lumacast-multiview');
    await mvPopup.waitForFunction(
      () => {
        const canvas = document.getElementById('lumacast-multiview');
        return canvas instanceof HTMLCanvasElement && canvas.width === 1600 && canvas.height === 900;
      },
      undefined,
      { timeout: 8000 },
    );
    await mvPopup.waitForFunction(() => document.getElementById('lumacast-mv-page')?.textContent?.trim() === 'Page 1 / 2', undefined, {
      timeout: 8000,
    });
    const popupPageOne = await canvasStats(mvPopup, '#lumacast-multiview');
    assert(popupPageOne && popupPageOne.avg > 5 && popupPageOne.nonBlack > 0.2, `Multiview pop-out canvas looks blank (avg ${popupPageOne?.avg})`);
    await mvPopup.waitForFunction(() => document.getElementById('lumacast-mv-page')?.textContent?.trim() === 'Page 2 / 2', undefined, {
      timeout: 15000,
    });
    await mvPopup.waitForTimeout(500);
    const popupPageTwo = await canvasStats(mvPopup, '#lumacast-multiview');
    assert(popupPageTwo && popupPageTwo.avg > 4, `Multiview pop-out page 2 looks blank (avg ${popupPageTwo?.avg})`);
    assert(popupPageTwo.hash !== popupPageOne.hash, 'Multiview pop-out should change its picture when auto-advance moves to page 2');
    const popupPageTwoPixels = await canvasPixels(mvPopup, '#lumacast-multiview', [
      [230, 20],
      [230, 120],
      [610, 120],
    ]);
    assert(popupPageTwoPixels, 'Multiview pop-out page 2 pixels could not be read');
    const [qR, qG, qB] = popupPageTwoPixels[0];
    assert(
      !(qG > qR + 80) && !(qR > 220 && qB < 110) && !(qR > 160 && qG > 220 && qB < 130),
      `Pop-out page 2 cell 0 should have a neutral border, saw rgb(${popupPageTwoPixels[0].slice(0, 3).join(', ')})`,
    );
    assert(
      popupPageTwoPixels[1][0] + popupPageTwoPixels[1][1] + popupPageTwoPixels[1][2] > 45,
      `Pop-out page 2 cell 0 should show the 17th input, saw rgb(${popupPageTwoPixels[1].slice(0, 3).join(', ')})`,
    );
    assert(
      popupPageTwoPixels[2][0] + popupPageTwoPixels[2][1] + popupPageTwoPixels[2][2] < 70,
      `Pop-out page 2 cell 1 should stay empty, saw rgb(${popupPageTwoPixels[2].slice(0, 3).join(', ')})`,
    );
    const mvFs = mvPopup.locator('#lumacast-mv-fs');
    assert((await mvFs.innerText()).trim() === 'Fullscreen', 'Multiview pop-out should start with a Fullscreen button');
    await mvFs.click();
    await mvPopup.waitForFunction(
      () => Boolean(document.fullscreenElement) && document.getElementById('lumacast-mv-fs')?.textContent?.trim() === 'Exit fullscreen',
    );
    await mvFs.click();
    await mvPopup.waitForFunction(
      () => !document.fullscreenElement && document.getElementById('lumacast-mv-fs')?.textContent?.trim() === 'Fullscreen',
    );
    await mvPopup.close();
    await page.waitForTimeout(150);

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('undo restores a removed audio channel with live level and saved processing', async () => {
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
    const before = await meterLevels(channel);
    assert(before.some((level) => level > 0.015), `Pad should meter before removal (levels ${before.join(', ')})`);

    await tile(page, 'Control Room Pad').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Remove input' }).click();
    await page.waitForFunction(() =>
      !Array.from(document.querySelectorAll('.mix-channel-title')).some((el) => el.textContent?.includes('Control Room Pad')),
    );
    await page.getByRole('button', { name: 'Undo last edit' }).click();
    const restored = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await restored.waitFor({ state: 'visible' });
    await page.waitForTimeout(1100);
    const after = await meterLevels(restored);
    assert(after.some((level) => level > 0.015), `Undo of a removed audio input should restore live meter level (levels ${after.join(', ')})`);
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    assert((await restored.getByLabel('Control Room Pad gain trim').inputValue()) === '6', 'Undo should restore channel processing');
    await restored.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('pad gain trim attenuates and the noise gate closes and reopens', async () => {
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    const compressor = channel.getByRole('switch', { name: 'Control Room Pad compressor' });
    const gate = channel.getByRole('switch', { name: 'Control Room Pad gate' });
    assert((await compressor.getAttribute('aria-checked')) === 'true', 'Pad compressor should be on before this check');
    assert((await gate.getAttribute('aria-checked')) === 'true', 'Pad gate should be on before this check');

    // Turn off dynamics first so the meter shows the gain trim alone.
    await compressor.click();
    await gate.click();
    const trim = channel.getByLabel('Control Room Pad gain trim');
    await setRange(trim, 6);
    await page.waitForTimeout(800);
    const loud = await meterLevels(channel);
    assert(loud.some((level) => level > 0.05), `Pad at +6 dB gain trim should meter clearly (levels ${loud.join(', ')})`);

    await setRange(trim, -24);
    await page.waitForTimeout(1400);
    const quiet = await meterLevels(channel);
    assert(
      Math.max(...quiet) < Math.max(...loud) * 0.55,
      `Gain trim at -24 dB should attenuate the pad meter (loud ${loud.join(', ')}, quiet ${quiet.join(', ')})`,
    );
    assert(Math.min(...quiet) >= 0.0119, `Attenuated meter should stay above the display floor (levels ${quiet.join(', ')})`);

    await setRange(trim, 6);
    await page.waitForTimeout(800);
    const restored = await meterLevels(channel);
    assert(
      Math.max(...restored) > Math.max(...quiet) * 2,
      `Gain trim back at +6 dB should raise the pad meter (quiet ${quiet.join(', ')}, restored ${restored.join(', ')})`,
    );

    // Noise gate: open at -70 dB, closed at 0 dB, then open again.
    await gate.click();
    await setRange(channel.getByLabel('Control Room Pad gate threshold'), -70);
    await setRange(channel.getByLabel('Control Room Pad gate release'), 300);
    assert((await gate.getAttribute('aria-checked')) === 'true', 'Gate should be on for the gate check');
    assert(
      (await channel.innerText()).includes('300 ms'),
      'Gate release readout should show 300 ms',
    );
    await page.waitForTimeout(800);
    const gateOpen = await meterLevels(channel);
    assert(gateOpen.some((level) => level > 0.05), `Gate open at -70 dB should pass the pad (levels ${gateOpen.join(', ')})`);

    await setRange(channel.getByLabel('Control Room Pad gate threshold'), 0);
    assert((await channel.getByLabel('Control Room Pad gate threshold').inputValue()) === '0', 'Gate threshold should be 0 dB');
    await page.waitForTimeout(2000);
    const gateClosed = await meterLevels(channel);
    assert(gateClosed.every((level) => level < 0.04), `Gate at 0 dB should close the pad (levels ${gateClosed.join(', ')})`);

    await setRange(channel.getByLabel('Control Room Pad gate threshold'), -70);
    await page.waitForTimeout(900);
    const gateReopened = await meterLevels(channel);
    assert(gateReopened.some((level) => level > 0.05), `Gate back at -70 dB should reopen the pad (levels ${gateReopened.join(', ')})`);
    assert(
      gateReopened.some((level) => level > Math.max(...gateClosed) * 2.5),
      `Gate reopen should raise the meter well above the closed level (closed ${gateClosed.join(', ')}, open ${gateReopened.join(', ')})`,
    );
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('compressor reduces a loud pad and channel fader, mute, gate release and Follow Program change live levels', async () => {
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    const padMeter = channel.locator('.stereo-meter');
    const masterMeter = page.locator('.master-card .stereo-meter');
    const busAMeter = page.locator('.mixer-bus-card[data-bus="a"] .stereo-meter');
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    const compressor = channel.getByRole('switch', { name: 'Control Room Pad compressor' });
    const gate = channel.getByRole('switch', { name: 'Control Room Pad gate' });
    const gateThreshold = channel.getByLabel('Control Room Pad gate threshold');
    const gateRelease = channel.getByLabel('Control Room Pad gate release');
    assert((await gate.getAttribute('aria-checked')) === 'true', 'Pad gate should be on after the gate check');
    assert((await compressor.getAttribute('aria-checked')) === 'false', 'Pad compressor should be off before the compressor check');

    // Gate release: a 1000 ms release keeps the pad audible longer after the gate closes than a 20 ms release.
    await setRange(gateThreshold, -70);
    await setRange(gateRelease, 1000);
    assert((await channel.innerText()).includes('1000 ms'), 'Gate release readout should show 1000 ms');
    await page.waitForTimeout(900);
    await setRange(gateThreshold, 0);
    await page.waitForTimeout(350);
    const slowRelease = await meterWindow(padMeter, 400);
    assert(slowRelease.avg > 0.12, `Gate with a 1000 ms release should close slowly (${windowText(slowRelease)})`);
    await setRange(gateThreshold, -70);
    await page.waitForTimeout(900);
    await setRange(gateRelease, 20);
    assert((await channel.innerText()).includes('20 ms'), 'Gate release readout should show 20 ms');
    await page.waitForTimeout(150);
    await setRange(gateThreshold, 0);
    await page.waitForTimeout(350);
    const fastRelease = await meterWindow(padMeter, 400);
    assert(fastRelease.avg < 0.3, `Gate with a 20 ms release should close quickly (${windowText(fastRelease)})`);
    assert(
      slowRelease.avg > fastRelease.avg * 1.5,
      `Gate release time should change the closing level (slow ${windowText(slowRelease)}, fast ${windowText(fastRelease)})`,
    );
    await setRange(gateRelease, 300);
    await setRange(gateThreshold, -70);
    await gate.click();
    assert((await gate.getAttribute('aria-checked')) === 'false', 'Gate should turn off before the compressor check');
    await page.waitForTimeout(700);

    // Compressor: a loud pad (+6 dB trim, 100% fader) stays level at 0 dB or 1:1, drops at -60 dB and 20:1, and recovers on bypass.
    const padVolume = channel.getByLabel('Control Room Pad volume', { exact: true });
    const compThreshold = channel.getByLabel('Control Room Pad compressor threshold');
    const compRatio = channel.getByLabel('Control Room Pad compressor ratio');
    await setRange(padVolume, 1);
    await setRange(compThreshold, 0);
    await setRange(compRatio, 20);
    assert((await channel.innerText()).includes('20.0 : 1'), 'Compressor ratio readout should show 20.0 : 1');
    await page.waitForTimeout(900);
    const loud = await meterWindow(padMeter, 900);
    assert(loud.avg > 0.8, `Pad at 100% fader and +6 dB trim should meter loud (${windowText(loud)})`);

    await compressor.click();
    assert((await compressor.getAttribute('aria-checked')) === 'true', 'Compressor switch should turn on');
    assert(
      (await compThreshold.inputValue()) === '0' && (await compRatio.inputValue()) === '20',
      'Compressor controls should hold 0 dB and 20',
    );
    await page.waitForTimeout(900);
    const thresholdZero = await meterWindow(padMeter, 900);
    assert(thresholdZero.avg > 0.8, `A 0 dB threshold should not lower the loud pad (${windowText(thresholdZero)})`);

    await setRange(compThreshold, -60);
    assert((await channel.innerText()).includes('-60 dB'), 'Compressor threshold readout should show -60 dB');
    await page.waitForTimeout(1800);
    const compressed = await meterWindow(padMeter, 1000);
    assert(
      compressed.avg < thresholdZero.avg * 0.75,
      `20:1 compression at -60 dB should lower the loud pad (0 dB ${windowText(thresholdZero)}, -60 dB ${windowText(compressed)})`,
    );
    assert(compressed.max < thresholdZero.avg * 0.8, `Compressed pad peaks should stay below the uncompressed level (${windowText(compressed)})`);
    assert(compressed.avg > 0.05, `Compressed pad should still pass audio above the meter floor (${windowText(compressed)})`);

    await setRange(compRatio, 1);
    assert((await channel.innerText()).includes('1.0 : 1'), 'Compressor ratio readout should show 1.0 : 1');
    await page.waitForTimeout(1000);
    const ratioOne = await meterWindow(padMeter, 900);
    assert(ratioOne.avg > 0.8, `A 1:1 compressor ratio should not lower the loud pad at -60 dB (${windowText(ratioOne)})`);

    await compressor.click();
    assert((await compressor.getAttribute('aria-checked')) === 'false', 'Compressor switch should turn off');
    await page.waitForTimeout(900);
    const released = await meterWindow(padMeter, 900);
    assert(
      released.avg > compressed.avg * 1.5,
      `Bypassing the compressor should raise the loud pad (compressed ${windowText(compressed)}, released ${windowText(released)})`,
    );
    assert(released.max > 0.85, `Bypassed loud pad should meter near full scale (${windowText(released)})`);
    await setRange(compThreshold, -30);
    await setRange(compRatio, 6);

    // Channel fader: 10% is much quieter than 100%, then 40% raises the pad again.
    await setRange(padVolume, 0.1);
    await page.waitForTimeout(1000);
    const faderQuiet = await meterWindow(padMeter, 900);
    assert(
      faderQuiet.avg < released.avg * 0.6,
      `Pad fader at 10% should lower the pad meter (100% ${windowText(released)}, 10% ${windowText(faderQuiet)})`,
    );
    await setRange(padVolume, 0.4);
    await page.waitForTimeout(900);
    const faderMid = await meterWindow(padMeter, 900);
    assert(faderMid.avg > 0.3, `Pad fader at 40% should pass audio (${windowText(faderMid)})`);
    assert(
      faderMid.avg > faderQuiet.avg * 1.5,
      `Pad fader at 40% should raise the pad meter (10% ${windowText(faderQuiet)}, 40% ${windowText(faderMid)})`,
    );

    // Mute closes the channel and its Master send; unmute reopens both.
    await channel.getByRole('button', { name: 'Mute Control Room Pad' }).click();
    await page.waitForTimeout(2600);
    const muted = await meterLevels(padMeter);
    assert(muted.every((level) => level < 0.04), `Muting the pad should close its meter (levels ${muted.join(', ')})`);
    const masterMuted = await meterLevels(masterMeter);
    assert(masterMuted.every((level) => level < 0.05), `Muting the pad should close the Master meter (levels ${masterMuted.join(', ')})`);
    await channel.getByRole('button', { name: 'Unmute Control Room Pad' }).click();
    await page.waitForTimeout(900);
    const unmuted = await meterWindow(padMeter, 800);
    assert(unmuted.avg > 0.3, `Unmuting the pad should reopen its meter (${windowText(unmuted)})`);

    // Follow Program closes the off-air pad on every bus until it is turned off.
    const follow = page.getByRole('switch', { name: 'Follow Program audio' });
    assert((await follow.getAttribute('aria-checked')) === 'false', 'Follow Program should start off');
    await follow.click();
    assert((await follow.getAttribute('aria-checked')) === 'true', 'Follow Program should turn on');
    await page.waitForTimeout(2200);
    const padOffAir = await meterLevels(padMeter);
    const busAOffAir = await meterLevels(busAMeter);
    const masterOffAir = await meterLevels(masterMeter);
    assert(padOffAir.every((level) => level < 0.04), `Follow Program should close the off-air pad meter (levels ${padOffAir.join(', ')})`);
    assert(busAOffAir.every((level) => level < 0.05), `Follow Program should close the off-air Bus A meter (levels ${busAOffAir.join(', ')})`);
    assert(masterOffAir.every((level) => level < 0.05), `Follow Program should close the off-air Master meter (levels ${masterOffAir.join(', ')})`);
    await follow.click();
    assert((await follow.getAttribute('aria-checked')) === 'false', 'Follow Program should turn off');
    await page.waitForTimeout(900);
    const followBack = await meterWindow(padMeter, 800);
    assert(followBack.avg > 0.3, `Turning Follow Program off should reopen the pad meter (${windowText(followBack)})`);
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('Master, bus and headphone volumes and the headphone cue on Bus B change live levels', async () => {
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    const padMeter = channel.locator('.stereo-meter');
    const masterMeter = page.locator('.master-card .stereo-meter');
    const busAMeter = page.locator('.mixer-bus-card[data-bus="a"] .stereo-meter');
    const busBMeter = page.locator('.mixer-bus-card[data-bus="b"] .stereo-meter');
    const headphoneCard = page.locator('.mixer-headphone-card');
    const headphoneMeter = headphoneCard.locator('.stereo-meter');
    const masterVolume = page.getByLabel('Master volume', { exact: true });
    const busAVolume = page.getByLabel('Bus A volume', { exact: true });
    const busBVolume = page.getByLabel('Bus B volume', { exact: true });
    const headphoneVolume = page.getByLabel('Headphone volume', { exact: true });
    const cueA = headphoneCard.getByRole('button', { name: 'Bus A', exact: true });
    const cueB = headphoneCard.getByRole('button', { name: 'Bus B', exact: true });
    assert((await cueA.getAttribute('aria-pressed')) === 'true', 'Headphone cue should start on Bus A');
    assert(
      (await masterVolume.inputValue()) === '0.82' &&
        (await busAVolume.inputValue()) === '0.6' &&
        (await busBVolume.inputValue()) === '0.82' &&
        (await headphoneVolume.inputValue()) === '0.7',
      'Mixer volume sliders should keep the values set earlier',
    );

    // Master volume changes Record and Stream output only, not the channel meter.
    const masterHigh = await meterWindow(masterMeter, 900);
    assert(masterHigh.avg > 0.3, `Master meter should move on the pad (${windowText(masterHigh)})`);
    await setRange(masterVolume, 0.2);
    assert((await masterVolume.inputValue()) === '0.2', 'Master volume should be 20%');
    await page.waitForTimeout(900);
    const masterLow = await meterWindow(masterMeter, 900);
    assert(
      masterLow.avg < masterHigh.avg * 0.6,
      `Master volume at 20% should lower the Master meter (82% ${windowText(masterHigh)}, 20% ${windowText(masterLow)})`,
    );
    const padWithMasterLow = await meterWindow(padMeter, 400);
    assert(padWithMasterLow.avg > 0.2, `Master volume should not change the channel meter (${windowText(padWithMasterLow)})`);
    await setRange(masterVolume, 0.82);
    await page.waitForTimeout(900);
    const masterBack = await meterWindow(masterMeter, 900);
    assert(
      masterBack.avg > masterLow.avg * 1.6,
      `Restoring Master volume should raise the Master meter (20% ${windowText(masterLow)}, 82% ${windowText(masterBack)})`,
    );

    // Bus A volume drives the Bus A meter and the headphone cue while the cue listens to Bus A.
    const busAHigh = await meterWindow(busAMeter, 900);
    const headphoneOnA = await meterWindow(headphoneMeter, 900);
    assert(busAHigh.avg > 0.25, `Bus A meter should move on the pad (${windowText(busAHigh)})`);
    assert(headphoneOnA.avg > 0.2, `Headphone cue on Bus A should move (${windowText(headphoneOnA)})`);
    await setRange(busAVolume, 0.1);
    assert((await busAVolume.inputValue()) === '0.1', 'Bus A volume should be 10%');
    await page.waitForTimeout(900);
    const busALow = await meterWindow(busAMeter, 900);
    const headphoneOnALow = await meterWindow(headphoneMeter, 900);
    assert(
      busALow.avg < busAHigh.avg * 0.6,
      `Bus A volume at 10% should lower the Bus A meter (60% ${windowText(busAHigh)}, 10% ${windowText(busALow)})`,
    );
    assert(
      headphoneOnALow.avg < headphoneOnA.avg * 0.65,
      `Headphone cue on Bus A should follow the Bus A volume (60% ${windowText(headphoneOnA)}, 10% ${windowText(headphoneOnALow)})`,
    );
    const masterWithBusALow = await meterWindow(masterMeter, 400);
    assert(masterWithBusALow.avg > 0.2, `Bus A volume should not change the Master meter (${windowText(masterWithBusALow)})`);
    await setRange(busAVolume, 0.6);
    await page.waitForTimeout(900);
    const busABack = await meterWindow(busAMeter, 800);
    const headphoneBackOnA = await meterWindow(headphoneMeter, 800);
    assert(
      busABack.avg > busALow.avg * 1.6,
      `Restoring Bus A volume should raise the Bus A meter (10% ${windowText(busALow)}, 60% ${windowText(busABack)})`,
    );
    assert(
      headphoneBackOnA.avg > headphoneOnALow.avg * 1.6,
      `Restoring Bus A volume should raise the headphone cue on Bus A (10% ${windowText(headphoneOnALow)}, 60% ${windowText(headphoneBackOnA)})`,
    );

    // Headphone volume changes only the local cue, not Bus A.
    await setRange(headphoneVolume, 0.1);
    assert((await headphoneVolume.inputValue()) === '0.1', 'Headphone volume should be 10%');
    await page.waitForTimeout(900);
    const headphoneQuiet = await meterWindow(headphoneMeter, 800);
    assert(
      headphoneQuiet.avg < headphoneBackOnA.avg * 0.6,
      `Headphone volume at 10% should lower the headphone meter (70% ${windowText(headphoneBackOnA)}, 10% ${windowText(headphoneQuiet)})`,
    );
    const busAWithHeadphoneQuiet = await meterWindow(busAMeter, 400);
    assert(busAWithHeadphoneQuiet.avg > 0.2, `Headphone volume should not change the Bus A meter (${windowText(busAWithHeadphoneQuiet)})`);
    await setRange(headphoneVolume, 0.7);
    await page.waitForTimeout(900);
    const headphoneBack = await meterWindow(headphoneMeter, 800);
    assert(
      headphoneBack.avg > headphoneQuiet.avg * 1.6,
      `Restoring Headphone volume should raise the headphone meter (10% ${windowText(headphoneQuiet)}, 70% ${windowText(headphoneBack)})`,
    );

    // Bus B send and headphone cue on Bus B: muting Bus B volume silences the cue while Master and Bus A stay live.
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
    const busBSend = channel.getByRole('button', { name: 'Send Control Room Pad to Bus B' });
    assert((await busBSend.getAttribute('aria-pressed')) === 'false', 'Bus B send should start off');
    await busBSend.click();
    assert((await busBSend.getAttribute('aria-pressed')) === 'true', 'Bus B send should turn on');
    await page.waitForTimeout(900);
    const busBOn = await meterWindow(busBMeter, 800);
    assert(busBOn.avg > 0.25, `Bus B meter should move after its send opens (${windowText(busBOn)})`);

    await cueB.click();
    assert(
      (await cueB.getAttribute('aria-pressed')) === 'true' && (await cueA.getAttribute('aria-pressed')) === 'false',
      'Headphone cue should switch to Bus B',
    );
    await page.waitForTimeout(900);
    const headphoneOnB = await meterWindow(headphoneMeter, 800);
    assert(headphoneOnB.avg > 0.2, `Headphone cue on Bus B should move (${windowText(headphoneOnB)})`);

    await setRange(busBVolume, 0);
    assert((await busBVolume.inputValue()) === '0', 'Bus B volume should be 0%');
    await page.waitForTimeout(2000);
    const busBSilent = await meterWindow(busBMeter, 800);
    const headphoneOnBSilent = await meterWindow(headphoneMeter, 800);
    assert(busBSilent.avg < 0.05, `Bus B at 0% should close the Bus B meter (${windowText(busBSilent)})`);
    assert(
      headphoneOnBSilent.avg < 0.05,
      `Headphone cue on Bus B should fall when Bus B volume is 0% (${windowText(headphoneOnBSilent)})`,
    );
    const busAWhileBQuiet = await meterWindow(busAMeter, 400);
    const masterWhileBQuiet = await meterWindow(masterMeter, 400);
    assert(busAWhileBQuiet.avg > 0.15, `Bus A should stay live while the headphone cue on Bus B is quiet (${windowText(busAWhileBQuiet)})`);
    assert(
      masterWhileBQuiet.avg > 0.15,
      `Master should stay live while the headphone cue on Bus B is quiet (${windowText(masterWhileBQuiet)})`,
    );

    await setRange(busBVolume, 0.82);
    await page.waitForTimeout(1000);
    const busBBack = await meterWindow(busBMeter, 800);
    const headphoneBackOnB = await meterWindow(headphoneMeter, 800);
    assert(busBBack.avg > 0.25, `Restoring Bus B volume should raise the Bus B meter (${windowText(busBBack)})`);
    assert(
      headphoneBackOnB.avg > headphoneOnBSilent.avg * 4,
      `Restoring Bus B volume should raise the headphone cue on Bus B (${windowText(headphoneBackOnB)})`,
    );

    await cueA.click();
    assert((await cueA.getAttribute('aria-pressed')) === 'true', 'Headphone cue should switch back to Bus A');
    await page.waitForTimeout(900);
    const headphoneBackOnAAgain = await meterWindow(headphoneMeter, 800);
    assert(headphoneBackOnAAgain.avg > 0.2, `Headphone cue on Bus A should move again (${windowText(headphoneBackOnAAgain)})`);
    await busBSend.click();
    assert((await busBSend.getAttribute('aria-pressed')) === 'false', 'Bus B send should turn off');
    await page.waitForTimeout(2000);
    const busBOff = await meterLevels(busBMeter);
    assert(busBOff.every((level) => level < 0.05), `Bus B meter should fall after its send closes (levels ${busBOff.join(', ')})`);
    const headphoneAfterB = await meterWindow(headphoneMeter, 400);
    assert(headphoneAfterB.avg > 0.2, `Headphone cue on Bus A should stay live after Bus B closes (${windowText(headphoneAfterB)})`);
    await channel.getByRole('button', { name: 'Channel processing for Control Room Pad' }).click();
  });

  await step('three-tone audio probe proves EQ bands, Solo and Reset channel change live levels', async () => {
    const channel = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    const padMeter = channel.locator('.stereo-meter');
    // A generated WAV with 70 Hz, 1 kHz and 11 kHz tones gives each EQ band its own steady signal.
    const probeWav = (() => {
      const sampleRate = 44100;
      const frames = sampleRate;
      const buffer = Buffer.alloc(44 + frames * 2);
      buffer.write('RIFF', 0);
      buffer.writeUInt32LE(36 + frames * 2, 4);
      buffer.write('WAVE', 8);
      buffer.write('fmt ', 12);
      buffer.writeUInt32LE(16, 16);
      buffer.writeUInt16LE(1, 20);
      buffer.writeUInt16LE(1, 22);
      buffer.writeUInt32LE(sampleRate, 24);
      buffer.writeUInt32LE(sampleRate * 2, 28);
      buffer.writeUInt16LE(2, 32);
      buffer.writeUInt16LE(16, 34);
      buffer.write('data', 36);
      buffer.writeUInt32LE(frames * 2, 40);
      for (let i = 0; i < frames; i += 1) {
        const t = i / sampleRate;
        const sample = 0.06 * (Math.sin(2 * Math.PI * 70 * t) + Math.sin(2 * Math.PI * 1000 * t) + Math.sin(2 * Math.PI * 11000 * t));
        buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
      }
      return buffer;
    })();
    const tilesBefore = (await tileNames(page)).length;
    await page.evaluate(
      ({ bytes }) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array(bytes)], 'EQ Probe.wav', { type: 'audio/wav' }));
        const target = document.querySelector('.app-shell');
        for (const type of ['dragenter', 'dragover']) {
          target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
        }
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      },
      { bytes: Array.from(probeWav) },
    );
    await waitForTileReady(page, 'EQ Probe');
    assert((await tileNames(page)).length === tilesBefore + 1, 'Dropping the probe audio file should add one input');
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const probe = page.locator('.mix-channel', { hasText: 'EQ Probe' });
    await probe.waitFor({ state: 'visible' });
    const probeMeter = probe.locator('.stereo-meter');
    const probeVolume = probe.getByLabel('EQ Probe volume', { exact: true });
    await setRange(probeVolume, 0.4);
    assert((await probeVolume.inputValue()) === '0.4', 'Probe volume should be 40%');
    await page.waitForTimeout(900);
    const probeBase = await meterWindow(probeMeter, 900);
    assert(probeBase.avg > 0.15 && probeBase.avg < 0.45, `Probe should meter at a mid level (${windowText(probeBase)})`);

    await probe.getByRole('button', { name: 'Channel processing for EQ Probe' }).click();
    for (const band of ['low', 'mid', 'high']) {
      const slider = probe.getByLabel(`EQ Probe EQ ${band}`);
      await setRange(slider, 15);
      await page.waitForTimeout(600);
      const boosted = await meterWindow(probeMeter, 700);
      assert(
        boosted.avg > probeBase.avg * 1.45,
        `EQ ${band} at +15 dB should raise the probe meter (base ${windowText(probeBase)}, boosted ${windowText(boosted)})`,
      );
      await setRange(slider, -15);
      await page.waitForTimeout(600);
      const cut = await meterWindow(probeMeter, 700);
      assert(
        cut.avg < probeBase.avg * 0.96,
        `EQ ${band} at -15 dB should lower the probe meter (base ${windowText(probeBase)}, cut ${windowText(cut)})`,
      );
      assert(cut.avg < boosted.avg * 0.65, `EQ ${band} should swing between boost and cut (boosted ${windowText(boosted)}, cut ${windowText(cut)})`);
      await setRange(slider, 0);
      assert((await slider.inputValue()) === '0', `EQ ${band} should return to 0 dB`);
      await page.waitForTimeout(400);
    }

    // Solo on the pad closes the other audio channel on every bus; stopping Solo reopens it.
    const beforeSolo = await meterWindow(probeMeter, 700);
    assert(beforeSolo.avg > 0.15, `Probe should be live before Solo (${windowText(beforeSolo)})`);
    const soloPad = channel.getByRole('button', { name: 'Solo Control Room Pad' });
    await soloPad.click();
    assert((await soloPad.getAttribute('aria-pressed')) === 'true', 'Solo should turn on for the pad');
    await page.waitForTimeout(1600);
    const probeSoloed = await meterWindow(probeMeter, 700);
    assert(probeSoloed.avg < 0.05, `Solo on the pad should close the other audio channel (${windowText(probeSoloed)})`);
    const padSoloed = await meterWindow(padMeter, 700);
    assert(padSoloed.avg > 0.2, `Solo on the pad should keep the pad live (${windowText(padSoloed)})`);
    const probeClosedTag = (await page.locator('.mix-channel', { hasText: 'EQ Probe' }).locator('.mix-state').innerText()).trim();
    assert(
      probeClosedTag === 'CLOSED BY SOLO',
      `A channel closed by another channel's solo should be labelled CLOSED BY SOLO, saw ${probeClosedTag}`,
    );
    await soloPad.click();
    assert((await soloPad.getAttribute('aria-pressed')) === 'false', 'Solo should turn off for the pad');
    await page.waitForTimeout(1000);
    const afterSolo = await meterWindow(probeMeter, 700);
    assert(afterSolo.avg > 0.15, `Stopping Solo should reopen the other audio channel (${windowText(afterSolo)})`);

    // Mute wins over Solo: a muted soloed pad stays silent and no longer closes the other channel.
    const mutePad = channel.getByRole('button', { name: 'Mute Control Room Pad' });
    await soloPad.click();
    await page.waitForTimeout(900);
    await mutePad.click();
    await page.waitForTimeout(1600);
    const padMutedSolo = await meterWindow(padMeter, 700);
    assert(padMutedSolo.avg < 0.05, `A muted soloed pad should stay silent (${windowText(padMutedSolo)})`);
    const probeAfterMutedSolo = await meterWindow(probeMeter, 700);
    assert(
      probeAfterMutedSolo.avg > 0.15,
      `A muted solo should not close the other audio channel (${windowText(probeAfterMutedSolo)})`,
    );
    assert(
      (await channel.locator('.mix-state').innerText()).trim() === 'MUTED · SOLO',
      'Mixer should label a muted solo channel as MUTED · SOLO',
    );
    await mutePad.click();
    await page.waitForTimeout(1100);
    const padAfterUnmuteSolo = await meterWindow(padMeter, 700);
    assert(
      padAfterUnmuteSolo.avg > 0.2,
      `Unmuting the soloed pad should bring the pad back (${windowText(padAfterUnmuteSolo)})`,
    );
    const probeUnderSolo = await meterWindow(probeMeter, 700);
    assert(
      probeUnderSolo.avg < 0.05,
      `An unmuted pad solo should close the other channel again (${windowText(probeUnderSolo)})`,
    );
    await soloPad.click();
    await page.waitForTimeout(1000);
    const probeRestored = await meterWindow(probeMeter, 700);
    assert(probeRestored.avg > 0.15, `Stopping the pad solo should reopen the other channel (${windowText(probeRestored)})`);

    // Reset channel returns a boosted EQ, +12 dB gain trim and Bus B send to their defaults.
    const probeLow = probe.getByLabel('EQ Probe EQ low');
    const probeGain = probe.getByLabel('EQ Probe gain trim');
    const probeBusB = probe.getByRole('button', { name: 'Send EQ Probe to Bus B' });
    await setRange(probeLow, 15);
    await setRange(probeGain, 12);
    await probeBusB.click();
    assert((await probeBusB.getAttribute('aria-pressed')) === 'true', 'Probe Bus B send should turn on before Reset');
    await page.waitForTimeout(700);
    const boostedLow = await meterWindow(probeMeter, 700);
    await probe.getByRole('button', { name: 'Reset channel', exact: true }).click();
    assert((await probeLow.inputValue()) === '0', 'Reset channel should zero the EQ sliders');
    assert((await probeGain.inputValue()) === '0', 'Reset channel should zero the gain trim');
    assert((await probeBusB.getAttribute('aria-pressed')) === 'false', 'Reset channel should turn off the Bus B send');
    assert(
      (await probe.getByRole('button', { name: 'Send EQ Probe to Master' }).getAttribute('aria-pressed')) === 'true',
      'Reset channel should keep the Master send on',
    );
    await page.waitForTimeout(800);
    const afterReset = await meterWindow(probeMeter, 700);
    assert(
      afterReset.avg < boostedLow.avg * 0.6,
      `Reset channel should lower the boosted probe (boosted ${windowText(boostedLow)}, reset ${windowText(afterReset)})`,
    );
    await probe.getByRole('button', { name: 'Channel processing for EQ Probe' }).click();
  });

  await step('audio file Play, Pause and Restart control the probe clip in Control', async () => {
    await tile(page, 'EQ Probe').dblclick();
    await page.locator('[role="tab"]', { hasText: 'Control' }).click();
    const card = page.locator('.insp-card', { hasText: 'AUDIO LEVEL' });
    await card.waitFor({ state: 'visible' });
    assert((await card.locator('.insp-badge').innerText()).trim() === 'MEDIA AUDIO', 'Audio file should show the MEDIA AUDIO badge');
    const transport = card.locator('.clip-transport');
    await transport.waitFor({ state: 'visible' });
    assert((await transport.getAttribute('aria-label')) === 'Clip transport for EQ Probe', 'Audio clip transport should name the input');
    const duration = Number(await transport.locator('.clip-time').getAttribute('data-duration'));
    assert(duration > 0.5, `Audio probe duration should load, saw ${duration}`);

    const pauseButton = transport.getByRole('button', { name: 'Pause clip' });
    const playButton = transport.getByRole('button', { name: 'Play clip' });
    await pauseButton.waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) >= 0.15;
    }, undefined, { timeout: 4000 });
    await pauseButton.click();
    await playButton.waitFor({ state: 'visible' });
    const pausedAt = (await clipPosition(page)).current;
    await page.waitForTimeout(220);
    assert(Math.abs((await clipPosition(page)).current - pausedAt) < 0.02, `Paused audio clip should hold its position (${pausedAt})`);

    await playButton.click();
    await pauseButton.waitFor({ state: 'visible' });
    await page.waitForTimeout(90);
    await pauseButton.click();
    await playButton.waitFor({ state: 'visible' });
    const played = (await clipPosition(page)).current;
    const advance = played > pausedAt ? played - pausedAt : played + duration - pausedAt;
    assert(advance > 0.03, `Play should advance the audio clip (paused ${pausedAt}, played ${played})`);

    await playButton.click();
    await pauseButton.waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) >= 0.62;
    }, undefined, { timeout: 4000 });
    await pauseButton.click();
    await playButton.waitFor({ state: 'visible' });
    const late = (await clipPosition(page)).current;
    assert(late > 0.55, `Audio clip should reach the later part before Restart, saw ${late}`);

    await transport.getByRole('button', { name: 'Restart clip' }).click();
    await pauseButton.waitFor({ state: 'visible' });
    const resetBelow = Math.min(0.4, late - 0.15);
    await page.waitForFunction((below) => {
      const el = document.querySelector('.clip-transport .clip-time');
      return Boolean(el) && Number(el.getAttribute('data-current')) < below;
    }, resetBelow, { timeout: 1500 });
    const restarted = (await clipPosition(page)).current;
    assert(restarted < resetBelow, `Restart clip should start the audio over (was ${late}, now ${restarted})`);
    await page.waitForTimeout(150);
    const afterRestart = (await clipPosition(page)).current;
    assert(afterRestart > restarted + 0.03, `Restarted audio clip should keep playing (${restarted} to ${afterRestart})`);
    assert((await pauseButton.count()) === 1, 'Audio clip should be playing at the end of the transport checks');
  });

  await step('Master limiter catches a loud probe and lowers Master level', async () => {
    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const probe = page.locator('.mix-channel', { hasText: 'EQ Probe' });
    await probe.waitFor({ state: 'visible' });
    const probeFx = probe.getByRole('button', { name: 'Channel processing for EQ Probe' });
    if ((await probeFx.getAttribute('aria-expanded')) !== 'true') await probeFx.click();
    const probeVolume = probe.getByLabel('EQ Probe volume', { exact: true });
    const probeGain = probe.getByLabel('EQ Probe gain trim');
    await setRange(probeVolume, 1);
    await setRange(probeGain, 24);
    const limiterSwitch = page.getByRole('switch', { name: 'Master limiter' });
    const threshold = page.getByLabel('Limiter threshold');
    const gr = page.locator('.limiter-gr');
    assert((await limiterSwitch.getAttribute('aria-checked')) === 'false', 'Master limiter should start off');
    assert((await threshold.inputValue()) === '-6', `Limiter threshold should default to -6 dB, saw ${await threshold.inputValue()}`);
    assert((await gr.innerText()).includes('0.0 dB'), `Limiter readout should start at 0.0 dB, saw ${await gr.innerText()}`);
    await page.waitForTimeout(600);
    const offMin = await limiterReductionMin(page);
    assert(offMin === 0, `Limiter readout should stay at 0.0 dB while off, saw ${offMin}`);

    await limiterSwitch.click();
    assert((await limiterSwitch.getAttribute('aria-checked')) === 'true', 'Master limiter should turn on');
    await page.waitForTimeout(500);
    const atMinus6 = await limiterReductionMin(page);
    assert(atMinus6 < -1, `Limiter should show gain reduction on a loud probe, saw ${atMinus6} dB`);
    assert((await page.locator('.limiter-gr.is-active').count()) === 1, 'Limiter readout should highlight while reducing gain');

    await setRange(threshold, -24);
    assert((await threshold.inputValue()) === '-24', 'Limiter threshold should set to -24 dB');
    await page.waitForTimeout(500);
    const atMinus24 = await limiterReductionMin(page);
    assert(atMinus24 < atMinus6 - 4, `Lower threshold should add gain reduction (at -6: ${atMinus6}, at -24: ${atMinus24})`);

    await setRange(threshold, -6);
    await limiterSwitch.click();
    assert((await limiterSwitch.getAttribute('aria-checked')) === 'false', 'Master limiter should turn off again');
    await page.waitForTimeout(700);
    const offAgain = await limiterReductionMin(page);
    assert(offAgain === 0, `Limiter readout should return to 0.0 dB when off, saw ${offAgain}`);

    // Restore the probe channel so the microphone and Multiview checks start from the earlier mix.
    await setRange(probeGain, 0);
    await setRange(probeVolume, 0.4);
    await probeFx.click();
  });

  await step('Microphone input captures audio, meters live and mutes cleanly', async () => {
    const before = (await tileNames(page)).length;
    await page.locator('.footer-add').click();
    const addDialog = page.getByRole('dialog', { name: 'Add an input' });
    await addDialog.waitFor({ state: 'visible' });
    await addDialog.locator('.add-card', { hasText: 'Microphone' }).first().click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count + 1, before, { timeout: 12000 });
    await waitForTileReady(page, 'Microphone 1');
    assert((await tileNames(page)).includes('Microphone 1'), 'Add Input should create Microphone 1');
    assert((await addDialog.count()) === 0, 'Add Input dialog should close after adding a microphone');

    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const mic = page.locator('.mix-channel', { hasText: 'Microphone 1' });
    await mic.waitFor({ state: 'visible' });
    assert((await mic.locator('.mix-channel-kind').innerText()).trim().toLowerCase() === 'microphone', 'Mic channel should show the Microphone kind');
    const meter = mic.locator('.stereo-meter');
    await page.waitForTimeout(900);
    const live = await meterWindow(meter, 800);
    assert(live.avg > 0.08, `Fake microphone should meter live (${windowText(live)})`);

    const mute = mic.getByRole('button', { name: 'Mute Microphone 1' });
    await mute.click();
    const unmute = mic.getByRole('button', { name: 'Unmute Microphone 1' });
    assert((await unmute.getAttribute('aria-pressed')) === 'false', 'Microphone mute button should show muted');
    await page.waitForTimeout(1900);
    const muted = await meterWindow(meter, 700);
    assert(muted.avg < 0.05, `Muted microphone should stop metering (${windowText(muted)})`);
    await unmute.click();
    await page.waitForTimeout(700);
    const reopened = await meterWindow(meter, 800);
    assert(reopened.avg > 0.08, `Unmuted microphone should meter again (${windowText(reopened)})`);

    // Undo of a removed live microphone must not leave a silent channel with no feedback.
    await mic.locator('.mix-channel-name').click();
    const audioCard = page.locator('.insp-card', { hasText: 'AUDIO LEVEL' });
    await audioCard.waitFor({ state: 'visible' });
    assert((await audioCard.locator('.insp-badge').innerText()).trim() === 'LIVE MIC', 'Control should show the live microphone card');
    await page.getByRole('button', { name: 'Remove input' }).click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count - 1, before + 1);
    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForFunction((count) => document.querySelectorAll('.input-tile').length === count, before + 1);
    const restoredMic = page.locator('.input-tile[aria-label^="Microphone 1."]');
    await restoredMic.locator('.tile-status.is-error').waitFor({ state: 'visible' });
    assert((await restoredMic.locator('.tile-status.is-error').innerText()).includes('Offline'), 'Restored microphone tile should show Offline');
    await restoredMic.dblclick();
    await page.waitForFunction(() =>
      document.querySelector('.control-pane .callout.is-warn')?.textContent?.includes('microphone needs to connect again'),
    );
    assert(
      (await page.locator('.control-pane .callout.is-warn').innerText()).includes('microphone needs to connect again'),
      'Restored microphone should explain that it must reconnect',
    );
  });

  await step('Multiview shows live level bars for audio channels and hides them when muted', async () => {
    await page.getByRole('button', { name: 'Multiview', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Multiview' });
    await dialog.waitFor({ state: 'visible' });
    const gridSelector = '.multiview-view canvas[aria-label="Multiview grid"]';
    await page.waitForTimeout(500);
    // Page 1 is a 4x4 grid. Control Room Pad is input 11 (row 2, column 2 of the grid); the stereo bars sit bottom-right.
    const padMeterRegion = [1149, 625, 18, 30];
    let liveGreen = 0;
    for (let i = 0; i < 16 && liveGreen === 0; i += 1) {
      await page.waitForTimeout(150);
      liveGreen = Math.max(liveGreen, await greenPixelCount(page, gridSelector, padMeterRegion));
    }
    assert(liveGreen > 0, 'Multiview should draw green level bars for the live pad');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    await page.locator('[role="tab"]', { hasText: 'Mixer' }).click();
    const pad = page.locator('.mix-channel', { hasText: 'Control Room Pad' });
    await pad.waitFor({ state: 'visible' });
    const padMeter = pad.locator('.stereo-meter');
    await pad.getByRole('button', { name: 'Mute Control Room Pad' }).click();
    let quiet = false;
    for (let i = 0; i < 60 && !quiet; i += 1) {
      const levels = await meterLevels(padMeter);
      quiet = levels.length > 0 && Math.max(...levels) <= 0.013;
      if (!quiet) await page.waitForTimeout(100);
    }
    assert(quiet, 'Pad meter should fall to its floor after muting');
    await page.waitForTimeout(250);

    await page.getByRole('button', { name: 'Multiview', exact: true }).click();
    const mutedDialog = page.getByRole('dialog', { name: 'Multiview' });
    await mutedDialog.waitFor({ state: 'visible' });
    await page.waitForTimeout(450);
    let mutedGreen = 0;
    for (let i = 0; i < 8; i += 1) {
      await page.waitForTimeout(150);
      mutedGreen = Math.max(mutedGreen, await greenPixelCount(page, gridSelector, padMeterRegion));
    }
    assert(mutedGreen === 0, `Muted pad should show no green meter fill in Multiview, saw ${mutedGreen} green pixels`);
    await page.keyboard.press('Escape');
    await mutedDialog.waitFor({ state: 'hidden' });
    await pad.getByRole('button', { name: 'Unmute Control Room Pad' }).click();
  });

  await step('Open reads an earlier-main interchange file with scenes, virtual demo, chroma and title fields', async () => {
    const earlier = {
      format: 'lumacast',
      version: 1,
      project: {
        id: 'project-earlier',
        name: 'Earlier Import',
        inputs: [
          { id: 'demo-virtual', name: 'Virtual Set', type: 'demo', demoKind: 'virtual', volume: 1, muted: false, solo: false, hasAudio: false, createdAt: 1 },
          {
            id: 'title-main', name: 'Main Lower Third', type: 'title', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1,
            title: { kind: 'lower', style: 'glass', heading: 'From Main', subheading: 'LIVE', home: 'HOME', away: 'AWAY', homeScore: 0, awayScore: 0, accent: '#c8f560' },
          },
          { id: 'scene-main', name: 'Main Scene', type: 'scene', sceneId: 'scene-main', volume: 0.8, muted: false, solo: false, hasAudio: false, createdAt: 1 },
        ],
        scenes: [
          {
            id: 'scene-main', name: 'Main Scene', createdAt: 1,
            layers: [
              { id: 'l1', inputId: 'demo-virtual', preset: 'pip-br', x: 0.66, y: 0.64, width: 0.31, height: 0.31, opacity: 1 },
              { id: 'l2', inputId: 'title-main', preset: 'lower-third', x: 0.06, y: 0.68, width: 0.62, height: 0.22, opacity: 1 },
            ],
          },
        ],
        overlays: [
          { id: 'overlay-1', inputId: 'title-main', active: true },
          { id: 'overlay-2', inputId: null, active: false },
          { id: 'overlay-3', inputId: null, active: false },
          { id: 'overlay-4', inputId: null, active: false },
        ],
        previewId: 'scene-main',
        programId: 'scene-main',
        settings: { width: 1920, height: 1080, fps: 25, transitionMs: 900, masterVolume: 0.7, autoFollow: true },
      },
    };
    const fixturePath = path.join(tmpDir, 'earlier-main.lumacast.json');
    writeFileSync(fixturePath, JSON.stringify(earlier, null, 2));

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('.header-actions button', { hasText: 'Open' }).click(),
    ]);
    await chooser.setFiles(fixturePath);
    await page.waitForFunction(
      () => document.querySelector('input[aria-label="Production name"]')?.value === 'Earlier Import',
      undefined,
      { timeout: 12000 },
    );
    assert((await tileNames(page)).join('|') === 'Virtual Set|Main Lower Third|Main Scene', `Imported tiles were ${(await tileNames(page)).join(', ')}`);
    assert((await sourceName(page, 'program')) === 'Main Scene', 'Imported scene should be on Program');
    assert((await page.locator('.app-header').innerText()).includes('1920 × 1080'), 'Header should show the imported size');
    assert((await page.locator('.app-header').innerText()).includes('25 fps'), 'Header should show the imported frame rate');
    await page.waitForTimeout(900);
    const pipLayer = await canvasStats(page, PROGRAM, [0.67, 0.65, 0.96, 0.95]);
    assert(pipLayer && pipLayer.avg > 8 && pipLayer.nonBlack > 0.4, 'Imported scene should render the pip-br virtual demo layer');
    const wholeProgram = await canvasStats(page, PROGRAM);
    assert(wholeProgram && wholeProgram.nonBlack > 0.04, 'Imported scene Program canvas should not be empty');
    const activeSlots = page.locator('.ovr-slot.is-active');
    assert((await activeSlots.count()) === 1, 'Imported overlay 1 should be active');
    assert((await activeSlots.first().innerText()).includes('Main Lower Third'), 'Active overlay should hold Main Lower Third');

    await tile(page, 'Main Scene').dblclick();
    assert((await page.getByLabel('Layer 1 layout').inputValue()) === 'pip-bottom-right', 'Main pip-br layer should map to pip-bottom-right');
    assert((await page.getByLabel('Layer 2 layout').inputValue()) === 'lower-third', 'Main lower-third layer should stay lower-third');

    await tile(page, 'Main Lower Third').dblclick();
    assert((await page.getByLabel('Headline', { exact: true }).inputValue()) === 'From Main', 'Imported headline mismatch');
    assert((await page.getByLabel('Subheading', { exact: true }).inputValue()) === 'LIVE', 'Imported subheading mismatch');
    assert((await page.getByLabel('Kicker', { exact: true }).inputValue()) === '', 'Earlier files had no kicker, so it should start empty');
  });

  await step('Clean output shows the Program feed and exits with Escape', async () => {
    await page.getByRole('button', { name: 'Output', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Clean program output' });
    await dialog.waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    assert((await dialog.locator('.clean-source').innerText()).trim() === 'Main Scene', 'Clean output should name the Program source');
    const clean = await canvasStats(page, '.clean-canvas', [0.67, 0.65, 0.96, 0.95]);
    assert(clean && clean.avg > 8 && clean.nonBlack > 0.4, 'Clean output canvas should show the Program scene');

    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      dialog.getByRole('button', { name: /Pop out/ }).click(),
    ]);
    await popup.waitForSelector('#lumacast-out');
    await popup.waitForFunction(
      () => {
        const video = document.getElementById('lumacast-out');
        return video instanceof HTMLVideoElement && video.videoWidth > 0;
      },
      undefined,
      { timeout: 10000 },
    );
    const outFs = popup.locator('#lumacast-out-fs');
    assert((await outFs.innerText()).trim() === 'Fullscreen', 'Clean output pop-out should start with a Fullscreen button');
    await outFs.click();
    await popup.waitForFunction(
      () => Boolean(document.fullscreenElement) && document.getElementById('lumacast-out-fs')?.textContent?.trim() === 'Exit fullscreen',
    );
    await outFs.click();
    await popup.waitForFunction(
      () => !document.fullscreenElement && document.getElementById('lumacast-out-fs')?.textContent?.trim() === 'Fullscreen',
    );
    await popup.close();

    const fsButton = dialog.getByRole('button', { name: 'Fullscreen', exact: true });
    await fsButton.click();
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains('clean-output') === true);
    assert(await dialog.locator('.clean-fs-exit').isVisible(), 'Fullscreen clean output should show the exit control');
    assert(
      (await dialog.locator('.clean-bar').evaluate((el) => getComputedStyle(el).display)) === 'none',
      'Fullscreen clean output should hide the top bar',
    );
    const fullscreenStats = await canvasStats(page, '.clean-canvas', [0.67, 0.65, 0.96, 0.95]);
    assert(fullscreenStats && fullscreenStats.avg > 8, 'Fullscreen clean output should keep drawing Program');
    await dialog.locator('.clean-fs-exit').click();
    await page.waitForFunction(() => document.fullscreenElement === null);
    assert(await dialog.isVisible(), 'Leaving fullscreen should keep clean output open');

    await fsButton.click();
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains('clean-output') === true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.fullscreenElement === null);
    assert(await dialog.isVisible(), 'The first Escape should exit fullscreen only');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('WHIP form rejects an unsupported protocol and reports a server rejection', async () => {
    await page.route('**/whip-smoke', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'text/plain',
        headers: { 'access-control-allow-origin': '*' },
        body: 'ingest unavailable',
      }),
    );
    await page.locator('.stream-action').click();
    const dialog = page.getByRole('dialog', { name: 'Go live' });
    await dialog.waitFor({ state: 'visible' });
    const endpoint = dialog.locator('input[type="url"]');
    await endpoint.fill('ftp://example.com/whip');
    await dialog.getByRole('button', { name: /Go live/ }).click();
    const errorCallout = dialog.locator('.callout.is-error');
    await errorCallout.waitFor({ state: 'visible', timeout: 8000 });
    assert((await errorCallout.innerText()).includes('must use http:// or https://'), 'Unsupported protocol should show a clear validation error');

    await endpoint.fill(`http://127.0.0.1:${port}/whip-smoke`);
    await dialog.getByRole('button', { name: /Go live/ }).click();
    await page.waitForFunction(
      () => document.querySelector('.modal .callout.is-error')?.textContent?.includes('HTTP 500'),
      undefined,
      { timeout: 15000 },
    );
    assert((await errorCallout.innerText()).includes('ingest unavailable'), 'HTTP 500 body detail should be shown');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.unroute('**/whip-smoke');
  });

  await step('removed media is deleted from IndexedDB after it leaves undo/redo history', async () => {
    const keysBefore = await storedAssetKeys(page);
    const pngBytes = await solidPngBytes(page, '#38bdf8');
    await dispatchFileDragStart(page, 'Cleanup Logo.png', 'image/png', pngBytes);
    await dispatchFileDrop(page);
    await waitForTileReady(page, 'Cleanup Logo');

    let addedKeys = [];
    for (let i = 0; i < 40 && addedKeys.length === 0; i += 1) {
      addedKeys = (await storedAssetKeys(page)).filter((key) => !keysBefore.includes(key));
      if (addedKeys.length === 0) await page.waitForTimeout(100);
    }
    assert(addedKeys.length === 1, `Expected one new stored asset key, saw ${addedKeys.length}`);
    const assetKey = addedKeys[0];

    await page.getByRole('button', { name: 'Undo last edit' }).click();
    await page.waitForFunction(() => !document.querySelector('.input-tile[aria-label^="Cleanup Logo."]'));
    assert((await storedAssetKeys(page)).includes(assetKey), 'Undone media should stay in IndexedDB while Redo can restore it');

    // A new edit replaces the redo branch, so the snapshot that holds the media leaves history.
    await page.locator('input[aria-label="Production name"]').fill('Earlier Import Cleanup');
    let deleted = false;
    for (let i = 0; i < 40 && !deleted; i += 1) {
      deleted = !(await storedAssetKeys(page)).includes(assetKey);
      if (!deleted) await page.waitForTimeout(100);
    }
    assert(deleted, 'Removed media should be deleted from IndexedDB once it leaves undo/redo history');
    assert(!(await page.getByRole('button', { name: 'Redo last undone edit' }).isEnabled()), 'Redo should be disabled after the new edit');
  });

  await step('removed media left in history is cleaned from IndexedDB after a reload', async () => {
    const keysBefore = await storedAssetKeys(page);
    const pngBytes = await solidPngBytes(page, '#f472b6');
    await dispatchFileDragStart(page, 'Reload Cleanup.png', 'image/png', pngBytes);
    await dispatchFileDrop(page);
    await waitForTileReady(page, 'Reload Cleanup');

    let addedKeys = [];
    for (let i = 0; i < 40 && addedKeys.length === 0; i += 1) {
      addedKeys = (await storedAssetKeys(page)).filter((key) => !keysBefore.includes(key));
      if (addedKeys.length === 0) await page.waitForTimeout(100);
    }
    assert(addedKeys.length === 1, `Expected one new stored asset key before reload, saw ${addedKeys.length}`);
    const assetKey = addedKeys[0];

    await page.getByRole('button', { name: 'Remove input' }).click();
    await page.waitForFunction(() => !document.querySelector('.input-tile[aria-label^="Reload Cleanup."]'));
    assert((await storedAssetKeys(page)).includes(assetKey), 'Removed media should stay in IndexedDB while Undo can restore it');
    const pendingBefore = (await page.evaluate(() => localStorage.getItem('lumacast-removed-assets'))) ?? '';
    assert(pendingBefore.includes(assetKey), 'Pending cleanup should be saved so a reload can finish it');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell');
    await page.waitForFunction(
      (selector) => {
        const canvas = document.querySelector(selector);
        return canvas instanceof HTMLCanvasElement && canvas.width >= 320 && canvas.height >= 180;
      },
      PROGRAM,
      { timeout: 15000 },
    );
    assert((await page.locator('input[aria-label="Production name"]').inputValue()) === 'Evening Edition', 'Reload should start a fresh session');

    let deleted = false;
    for (let i = 0; i < 40 && !deleted; i += 1) {
      const keys = await storedAssetKeys(page);
      const pendingAfter = (await page.evaluate(() => localStorage.getItem('lumacast-removed-assets'))) ?? '';
      deleted = !keys.includes(assetKey) && !pendingAfter.includes(assetKey);
      if (!deleted) await page.waitForTimeout(100);
    }
    assert(deleted, 'Removed media still awaiting Undo should be deleted after a reload clears history');
    const keysAfter = await storedAssetKeys(page);
    for (const key of keysBefore) {
      assert(keysAfter.includes(key), `Saved project asset ${key} should stay in IndexedDB after reload cleanup`);
    }
  });

  await step('an interrupted recording kept in browser storage is recovered across reloads and dropped on delete', async () => {
    const sessionId = 'rec-browser-recovery-1';
    await page.evaluate(async ({ id }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-recordings', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['sessions', 'chunks'], 'readwrite');
        const now = Date.now();
        tx.objectStore('sessions').put(
          {
            id,
            name: 'Recovered QA.webm',
            projectName: 'Recovered QA',
            mime: 'video/webm',
            startedAt: now - 5000,
            updatedAt: now - 2000,
            status: 'recording',
            chunkCount: 1,
            totalBytes: 4096,
          },
          id,
        );
        const bytes = new Uint8Array(4096);
        bytes[0] = 0x1a;
        bytes[1] = 0x45;
        bytes[2] = 0xdf;
        bytes[3] = 0xa3;
        tx.objectStore('chunks').put({ bytes: bytes.buffer, type: 'video/webm' }, `${id}:00000000`);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, { id: sessionId });

    const readRecovered = async () => {
      await page.waitForSelector('.app-shell');
      for (let i = 0; i < 30; i += 1) {
        await page.getByRole('button', { name: 'Open recordings library' }).click().catch(() => undefined);
        const dialog = page.getByRole('dialog', { name: 'Recordings' });
        const visible = await dialog.waitFor({ state: 'visible', timeout: 3000 }).then(() => true).catch(() => false);
        if (visible) {
          const text = await dialog.innerText();
          if (text.includes('RECOVERED')) return text;
          await page.getByRole('button', { name: 'Close dialog' }).click().catch(() => undefined);
        }
        await page.waitForTimeout(150);
      }
      return '';
    };

    await page.reload({ waitUntil: 'domcontentloaded' });
    const first = await readRecovered();
    assert(
      first.includes('Recovered QA-interrupted.webm'),
      `Recovered clip should be listed with the interruption marker, saw: ${first.slice(0, 200)}`,
    );

    await page.reload({ waitUntil: 'domcontentloaded' });
    const second = await readRecovered();
    assert(
      second.includes('Recovered QA-interrupted.webm'),
      'The stored partial recording should survive a second reload until it is deleted',
    );

    await page.locator('.rec-row', { hasText: 'RECOVERED' }).first().locator('.icon-btn.danger').click();
    await page.waitForFunction(() =>
      !Array.from(document.querySelectorAll('.rec-row')).some((row) => row.textContent?.includes('RECOVERED')),
    );
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.waitForTimeout(400);
    const stored = await page.evaluate(async ({ id }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-recordings', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const session = await new Promise((resolve, reject) => {
        const request = db.transaction('sessions', 'readonly').objectStore('sessions').get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const keys = await new Promise((resolve, reject) => {
        const request = db.transaction('chunks', 'readonly').objectStore('chunks').getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return { hasSession: Boolean(session), hasChunk: keys.some((key) => String(key).startsWith(`${id}:`)) };
    }, { id: sessionId });
    assert(
      !stored.hasSession && !stored.hasChunk,
      `Deleting a recovered clip should drop its stored session and chunks, saw ${JSON.stringify(stored)}`,
    );
  });

  await step('creator: a synthetic WebM imports into the timeline and previews decoded frames', async () => {
    await page.getByRole('button', { name: 'Open creator timeline' }).click();
    await page.waitForSelector('.creator-shell');
    const webm = await makeSyntheticWebm(page, 2.4);
    assert(
      webm.length > 3000 && webm[0] === 0x1a && webm[1] === 0x45 && webm[2] === 0xdf && webm[3] === 0xa3,
      'Synthetic WebM fixture was not written as an EBML file',
    );
    const syntheticPath = path.join(tmpDir, 'synthetic-creator.webm');
    writeFileSync(syntheticPath, webm);
    await page.locator('input[aria-label="Import media"]').setInputFiles(syntheticPath);
    await page.waitForSelector('.creator-clip');
    assert((await page.locator('.creator-clip').count()) === 1, 'Imported media should add one timeline clip');
    assert((await page.locator('.creator-clip').innerText()).includes('synthetic-creator'), 'Timeline clip should show the imported source name');
    const durationValue = await page.locator('input[aria-label="Duration for synthetic-creator"]').inputValue();
    assert(Number(durationValue) > 1.5, `Imported clip duration should come from file metadata, saw ${durationValue}`);
    await page.waitForTimeout(600);
    const preview = await canvasStats(page, 'canvas[aria-label="Creator preview"]');
    assert(preview && preview.width === 1280 && preview.height === 720, 'Creator preview canvas should be 1280x720');
    assert(preview.nonBlack > 0.2 && preview.avg > 12, `Creator preview looks blank (avg ${preview.avg}, nonBlack ${preview.nonBlack})`);
    await page.getByRole('button', { name: 'Play timeline' }).click();
    await page.waitForTimeout(800);
    const during = await canvasStats(page, 'canvas[aria-label="Creator preview"]');
    const timeText = await page.locator('[data-testid="creator-time"]').innerText();
    const frameMatch = /frame (\d+)\/(\d+)/.exec(timeText);
    assert(frameMatch && Number(frameMatch[1]) > 5, `Preview playback should advance frames, saw ${timeText}`);
    assert(during && during.hash !== preview.hash, 'Preview canvas should change while the timeline plays');
    await page.getByRole('button', { name: 'Pause timeline' }).click();
  });

  await step('creator: trim, caption QA gate and export produce real WebM bytes with a matching receipt', async () => {
    const durationInput = page.locator('input[aria-label="Duration for synthetic-creator"]');
    await durationInput.fill('2');
    await page.locator('input[aria-label="New cue start"]').fill('0');
    await page.locator('input[aria-label="New cue end"]').fill('1.6');
    await page.locator('input[aria-label="New cue text"]').fill('Synthetic creator caption');
    await page.locator('input[aria-label="New cue translation language"]').fill('es');
    await page.locator('input[aria-label="New cue translation text"]').fill('Subtítulo sintético');
    await page.getByRole('button', { name: 'Add caption cue' }).click();
    await page.waitForSelector('[data-testid="creator-cue-0"]');
    await page.locator('input[aria-label="Required caption language"]').fill('fr');
    await page.getByRole('button', { name: 'Add required caption language' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="creator-qa"]')?.textContent?.includes('1 error'));
    assert(await page.getByRole('button', { name: 'Export timeline' }).isDisabled(), 'Export should be blocked while caption QA has errors');
    await page.getByRole('button', { name: 'Remove required language fr' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="creator-qa"]')?.textContent?.includes('0 errors'));
    await page.locator('input[aria-label="Required caption language"]').fill('es');
    await page.getByRole('button', { name: 'Add required caption language' }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="creator-qa"]')?.textContent?.includes('0 errors') &&
        document.querySelector('.creator-language-chip')?.textContent?.includes('es'),
    );
    assert(!(await page.getByRole('button', { name: 'Export timeline' }).isDisabled()), 'Export should be enabled when caption QA is clean');
    const watcher = watchDownloads(page);
    try {
      await page.getByRole('button', { name: 'Export timeline' }).click();
      await page.waitForSelector('[data-testid="creator-export-result"]', { timeout: 30000 });
      const files = await waitForDownloads(watcher, 2, 20000);
      const webmDownload = files.find((item) => item.suggestedFilename().endsWith('.webm'));
      const receiptDownload = files.find((item) => item.suggestedFilename().endsWith('.receipt.json'));
      assert(
        webmDownload && receiptDownload,
        `Expected WebM and receipt downloads, saw ${files.map((item) => item.suggestedFilename()).join(', ')}`,
      );
      creatorExportPath = path.join(tmpDir, 'creator-export.webm');
      creatorReceiptPath = path.join(tmpDir, 'creator-export.receipt.json');
      await webmDownload.saveAs(creatorExportPath);
      await receiptDownload.saveAs(creatorReceiptPath);
    } finally {
      watcher.stop();
    }
    const receipt = JSON.parse(readFileSync(creatorReceiptPath, 'utf8'));
    const webmBytes = readFileSync(creatorExportPath);
    creatorExportSha = createHash('sha256').update(webmBytes).digest('hex');
    assert(receipt.format === 'lumacast-export-receipt' && receipt.version === 1, 'Receipt should be a version 1 lumacast-export-receipt');
    assert(receipt.provenance === 'complete', `Expected complete provenance, saw ${receipt.provenance}`);
    assert(receipt.sha256 === creatorExportSha, 'Receipt SHA-256 must match the downloaded WebM bytes');
    assert(receipt.sizeBytes === webmBytes.length, 'Receipt sizeBytes must match the downloaded WebM bytes');
    assert(
      webmBytes.length > 4000 && webmBytes[0] === 0x1a && webmBytes[1] === 0x45 && webmBytes[2] === 0xdf && webmBytes[3] === 0xa3,
      'Downloaded export should be a real EBML WebM file',
    );
    assert(receipt.videoTrackCount === 1 && receipt.audioTrackCount >= 1, `Receipt tracks video=${receipt.videoTrackCount} audio=${receipt.audioTrackCount}`);
    assert(receipt.clipCount === 1 && receipt.captionCueCount === 1, 'Receipt should record one clip and one caption cue');
    assert(Array.isArray(receipt.captionLanguages) && receipt.captionLanguages.includes('es'), 'Receipt should list required caption languages');
    assert(Math.abs(receipt.expectedDurationSeconds - 2) < 0.05, `Expected timeline duration 2s, saw ${receipt.expectedDurationSeconds}`);
    assert(
      Number.isFinite(receipt.durationSeconds) && receipt.durationSeconds > 1.2 && receipt.durationSeconds < 5,
      `Receipt duration should be finite measured capture length, saw ${receipt.durationSeconds}`,
    );
    assert(
      Number.isFinite(receipt.driftSeconds) &&
        Math.abs(receipt.driftSeconds - Math.abs(receipt.durationSeconds - receipt.expectedDurationSeconds)) < 0.01,
      `Receipt drift should equal measured minus expected duration, saw ${receipt.driftSeconds}`,
    );
    if (receipt.driftSeconds > 1) {
      assert(
        Array.isArray(receipt.warnings) && receipt.warnings.some((warning) => /differed/.test(warning)),
        'Large real-time drift should be recorded as a receipt warning',
      );
    }
    const uiSha = (await page.locator('[data-testid="creator-export-sha"]').innerText()).trim();
    assert(uiSha === creatorExportSha, 'UI export SHA should match the receipt and downloaded bytes');
    const analysis = await analyseWebmInPage(page, webmBytes.toString('base64'));
    console.log(
      `    exported ${webmBytes.length} bytes sha256 ${creatorExportSha.slice(0, 16)}… · ${analysis.width}x${analysis.height} ${Number(analysis.duration).toFixed(2)}s (receipt ${receipt.durationSeconds}s, drift ${receipt.driftSeconds}s) · advanced ${analysis.advanced.toFixed(2)}s · audio RMS ${analysis.rms.toFixed(4)}`,
    );
    assert(analysis.width === 1280 && analysis.height === 720, `Exported video dimensions ${analysis.width}x${analysis.height}`);
    assert(analysis.duration > 1.5 && analysis.duration < 5, `Exported decoded audio duration ${analysis.duration}`);
    assert(analysis.advanced > 0.15, `Exported video did not advance during playback (${analysis.advanced})`);
    assert(analysis.rms > 0.001, `Decoded audio RMS too low (${analysis.rms})`);
  });

  await step('creator: a cancelled export retains chunks, recovers with interrupted provenance and can be discarded', async () => {
    assert((await page.locator('.creator-clip').count()) === 1, 'The exported timeline should still be open for the cancel check');
    await page.getByRole('button', { name: 'Export timeline' }).click();
    await page.waitForSelector('[aria-label="Cancel export"]');
    await page.waitForFunction(
      () => {
        const text = document.querySelector('[data-testid="creator-export-progress"]')?.textContent ?? '';
        const elapsed = /([0-9.]+)s\b/.exec(text);
        return text.includes('recording:') && Boolean(elapsed) && Number(elapsed[1]) >= 1.3;
      },
      null,
      { timeout: 15000 },
    );
    await page.getByRole('button', { name: 'Cancel export' }).click();
    await page.waitForFunction(
      () => {
        const attempt = document.querySelector('[data-testid="creator-attempt"]')?.textContent ?? '';
        const row = document.querySelector('[data-testid="creator-recovery-row"]')?.textContent ?? '';
        return !document.querySelector('[aria-label="Cancel export"]') && attempt.includes('cancelled') && row.includes('interrupted');
      },
      null,
      { timeout: 20000 },
    );
    const cancelledSessions = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-recordings', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const sessions = await new Promise((resolve, reject) => {
        const request = db.transaction('sessions', 'readonly').objectStore('sessions').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return sessions.filter((session) => String(session.id).startsWith('creator-') && session.status === 'interrupted');
    });
    assert(cancelledSessions.length === 1, `Cancel should leave one interrupted creator session, saw ${cancelledSessions.length}`);
    const session = cancelledSessions[0];
    assert(
      session.chunkCount >= 1 && session.totalBytes > 0,
      `Cancelled export should persist encoder chunks, saw ${session.chunkCount} chunks / ${session.totalBytes} bytes`,
    );
    assert(String(session.name).includes('interrupted'), `Interrupted session name ${session.name}`);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Open creator timeline' }).click();
    await page.waitForSelector('[data-testid="creator-panel"]');
    await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="creator-recovery-row"]')));
    const rowText = await page.locator('[data-testid="creator-recovery-row"]').first().innerText();
    assert(
      rowText.includes(session.name) && rowText.includes('interrupted'),
      `Recovery row should show the cancelled session, saw ${rowText.slice(0, 140)}`,
    );
    const watcher = watchDownloads(page);
    let recoveredWebmPath = '';
    let recoveredReceiptPath = '';
    try {
      await page.getByRole('button', { name: `Recover ${session.name}` }).click();
      const files = await waitForDownloads(watcher, 2, 20000);
      const webmDownload = files.find((item) => item.suggestedFilename().endsWith('RECOVERED.webm'));
      const receiptDownload = files.find((item) => item.suggestedFilename().endsWith('RECOVERED.receipt.json'));
      assert(
        webmDownload && receiptDownload,
        `Expected RECOVERED WebM and receipt downloads, saw ${files.map((item) => item.suggestedFilename()).join(', ')}`,
      );
      recoveredWebmPath = path.join(tmpDir, 'creator-recovered.webm');
      recoveredReceiptPath = path.join(tmpDir, 'creator-recovered.receipt.json');
      await webmDownload.saveAs(recoveredWebmPath);
      await receiptDownload.saveAs(recoveredReceiptPath);
    } finally {
      watcher.stop();
    }
    const receipt = JSON.parse(readFileSync(recoveredReceiptPath, 'utf8'));
    const recoveredBytes = readFileSync(recoveredWebmPath);
    const recoveredSha = createHash('sha256').update(recoveredBytes).digest('hex');
    assert(
      recoveredBytes.length > 1000 && recoveredBytes[0] === 0x1a && recoveredBytes[1] === 0x45 && recoveredBytes[2] === 0xdf && recoveredBytes[3] === 0xa3,
      'Recovered file should be a real EBML WebM',
    );
    assert(receipt.provenance === 'recovered-interrupted', `Recovered receipt provenance ${receipt.provenance}`);
    assert(receipt.sha256 === recoveredSha, 'Recovered receipt SHA-256 must match the recovered WebM bytes');
    assert(receipt.sizeBytes === recoveredBytes.length, 'Recovered receipt sizeBytes must match the recovered WebM bytes');
    assert(receipt.warnings.some((warning) => /interrupted/i.test(warning)), 'Recovered receipt should explain the interruption');
    assert(
      receipt.clipCount === 1 && receipt.captionCueCount === 1,
      `Recovered receipt should keep clip/cue metadata, saw ${receipt.clipCount}/${receipt.captionCueCount}`,
    );
    assert(receipt.fps === 30 && receipt.width === 1280 && receipt.height === 720, `Recovered receipt format ${receipt.width}x${receipt.height}@${receipt.fps}`);
    assert(Array.isArray(receipt.captionLanguages) && receipt.captionLanguages.includes('es'), 'Recovered receipt should keep required caption languages');
    assert(
      Number.isFinite(receipt.expectedDurationSeconds) && Math.abs(receipt.expectedDurationSeconds - 2) < 0.05,
      `Recovered receipt should keep the timeline duration, saw ${receipt.expectedDurationSeconds}`,
    );
    await page.waitForFunction(() => document.querySelector('[data-testid="creator-recovery-row"]')?.textContent?.includes('recovered'));
    await page.getByRole('button', { name: `Discard ${session.name}` }).click();
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="creator-recovery-row"]') && !document.querySelector('[data-testid="creator-attempt"]'),
      null,
      { timeout: 10000 },
    );
    const stored = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-recordings', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const sessions = await new Promise((resolve, reject) => {
        const request = db.transaction('sessions', 'readonly').objectStore('sessions').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const keys = await new Promise((resolve, reject) => {
        const request = db.transaction('chunks', 'readonly').objectStore('chunks').getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return {
        hasCreatorSession: sessions.some((item) => String(item.id).startsWith('creator-')),
        hasCreatorChunk: keys.some((key) => String(key).startsWith('creator-')),
      };
    });
    assert(!stored.hasCreatorSession && !stored.hasCreatorChunk, `Discard should drop creator sessions and chunks, saw ${JSON.stringify(stored)}`);
  });

  await step('creator: seeded interrupted chunks recover with interrupted provenance and can be discarded', async () => {
    const sessionId = 'creator-smoke-interrupted-1';
    const exportedBytes = readFileSync(creatorExportPath);
    const split = Math.floor(exportedBytes.length / 2);
    await page.evaluate(
      async ({ id, base64, splitAt }) => {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open('lumacast-recordings', 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        await new Promise((resolve, reject) => {
          const tx = db.transaction(['sessions', 'chunks'], 'readwrite');
          const now = Date.now();
          tx.objectStore('sessions').put(
            {
              id,
              name: 'Creator interrupted export.webm',
              projectName: 'Evening Edition',
              mime: 'video/webm',
              startedAt: now - 6000,
              updatedAt: now - 2000,
              status: 'interrupted',
              chunkCount: 2,
              totalBytes: bytes.length,
            },
            id,
          );
          const first = bytes.slice(0, splitAt);
          const second = bytes.slice(splitAt);
          tx.objectStore('chunks').put({ bytes: first.buffer, type: 'video/webm' }, `${id}:00000000`);
          tx.objectStore('chunks').put({ bytes: second.buffer, type: 'video/webm' }, `${id}:00000001`);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      },
      { id: sessionId, base64: exportedBytes.toString('base64'), splitAt: split },
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Open creator timeline' }).click();
    await page.waitForSelector('[data-testid="creator-panel"]');
    await page.waitForFunction(() => Boolean(document.querySelector('[data-testid="creator-recovery-row"]')));
    const rowText = await page.locator('[data-testid="creator-recovery-row"]').first().innerText();
    assert(
      rowText.includes('Creator interrupted export.webm') && rowText.includes('interrupted'),
      `Recovery row should show the interrupted session, saw ${rowText.slice(0, 140)}`,
    );
    const watcher = watchDownloads(page);
    let recoveredWebmPath = '';
    let recoveredReceiptPath = '';
    try {
      await page.getByRole('button', { name: 'Recover Creator interrupted export.webm' }).click();
      const files = await waitForDownloads(watcher, 2, 20000);
      const webmDownload = files.find((item) => item.suggestedFilename().endsWith('RECOVERED.webm'));
      const receiptDownload = files.find((item) => item.suggestedFilename().endsWith('RECOVERED.receipt.json'));
      assert(
        webmDownload && receiptDownload,
        `Expected RECOVERED WebM and receipt downloads, saw ${files.map((item) => item.suggestedFilename()).join(', ')}`,
      );
      recoveredWebmPath = path.join(tmpDir, 'creator-recovered.webm');
      recoveredReceiptPath = path.join(tmpDir, 'creator-recovered.receipt.json');
      await webmDownload.saveAs(recoveredWebmPath);
      await receiptDownload.saveAs(recoveredReceiptPath);
    } finally {
      watcher.stop();
    }
    const receipt = JSON.parse(readFileSync(recoveredReceiptPath, 'utf8'));
    const recoveredSha = createHash('sha256').update(readFileSync(recoveredWebmPath)).digest('hex');
    assert(receipt.provenance === 'recovered-interrupted', `Recovered receipt provenance ${receipt.provenance}`);
    assert(receipt.sha256 === recoveredSha && recoveredSha === creatorExportSha, 'Recovered bytes should rebuild the same media hash');
    assert(receipt.warnings.some((warning) => /interrupted/i.test(warning)), 'Recovered receipt should explain the interruption');
    await page.waitForFunction(() => document.querySelector('[data-testid="creator-recovery-row"]')?.textContent?.includes('recovered'));
    await page.getByRole('button', { name: 'Discard Creator interrupted export.webm' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="creator-recovery-row"]'));
    const stored = await page.evaluate(async ({ id }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('lumacast-recordings', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const session = await new Promise((resolve, reject) => {
        const request = db.transaction('sessions', 'readonly').objectStore('sessions').get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const keys = await new Promise((resolve, reject) => {
        const request = db.transaction('chunks', 'readonly').objectStore('chunks').getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return { hasSession: Boolean(session), hasChunk: keys.some((key) => String(key).startsWith(`${id}:`)) };
    }, { id: sessionId });
    assert(!stored.hasSession && !stored.hasChunk, `Discard should drop stored session and chunks, saw ${JSON.stringify(stored)}`);
  });

  assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
  assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
  console.log(`\nBrowser smoke passed: ${passed} checks, 0 page errors, 0 console errors.`);
}

let exitCode = 0;
try {
  await main();
} catch (error) {
  exitCode = 1;
  console.error(`\nBrowser smoke failed${failedStep ? ` at "${failedStep}"` : ''}: ${error.message}`);
  if (pageErrors.length > 0) console.error(`Page errors: ${pageErrors.join(' | ')}`);
  if (consoleErrors.length > 0) console.error(`Console errors: ${consoleErrors.join(' | ')}`);
} finally {
  try {
    await browser?.close();
  } catch {
    // Ignore close errors.
  }
  await stopServer();
  try {
    rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
}
process.exit(exitCode);
