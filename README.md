# LumaCast Studio

A clean-room, browser-native live production mixer for multi-source switching, scenes, titles, audio, recording, instant replay, and WHIP streaming. It runs fully in the browser with React, TypeScript, Canvas, Web Audio, and WebRTC. No server or install is needed.

![LumaCast Studio](docs/screenshot.png)

> **Clean-room notice.** LumaCast Studio is an independent implementation inspired by the workflow of professional live production mixers. It is not affiliated with, endorsed by, or connected to StudioCoast Pty Ltd or the vMix product. It does not use vMix code, branding, logos, screenshots, or other assets. The name, interface, artwork, demo feeds, and source code are original. See [docs/REA_EVIDENCE.md](docs/REA_EVIDENCE.md) for the research method and scope.

**Scope.** LumaCast Studio covers the core live-switching workflow inside a browser. It is not a feature-for-feature replacement for the desktop vMix product. Native-only features and browser limits are listed under [Feature boundaries](#feature-boundaries).

## Highlights

- **Switching** — Preview and Program buses, instant Cut, Take with 12 transitions (Fade, Zoom, Wipe, Vertical wipe, Slide, Vertical slide, Fly, Cross zoom, Fly rotate, Cube, Cube zoom, Merge), a draggable T-bar with keyboard control, and Fade to Black.
- **Inputs** — Camera capture, screen or tab capture, video files, images, audio files, solid colours, four built-in graphics, multi-layer scenes, procedural demo feeds, and replay clips. File inputs are stored in IndexedDB so they reopen with your project in the same browser.
- **Scenes** — Build multi-layer compositions with a visual layout preview. Seven layer layouts: full frame, three picture-in-picture corners, left/right split, and right sidebar. Edit, reorder, change layouts, and adjust opacity in Control.
- **Overlays** — Four overlay channels with full-frame and picture-in-picture presets. Click an empty slot on Program to pin the Preview source, or assign any source from Control or the right-click menu.
- **Graphics** — Lower third, scoreboard, news ticker, and station ident. Edit text, score, period, clock, template style, accent colour, and overlay layout live.
- **Video tools** — Chroma key for green or blue screens (tolerance, spill reduction, transparent/virtual/studio/skyline backgrounds) and brightness, contrast, and saturation controls.
- **Audio mixer** — Per-input fader, mute, solo, stereo level meter, master fader and meter, a built-in synth pad source, and Follow Program to gate non-on-air sources at Master (this affects local listening as well as Record and Stream).
- **Recording** — One-click Program capture with the Master mix through MediaRecorder. Files download automatically, stay listed in Recordings, and can be reloaded as video inputs.
- **Instant replay** — A rolling 30-second Program buffer at 10 fps. Mark in and out points, create clips from presets, queue or take them live. Replay clips are video-only and last for the session.
- **Streaming** — WHIP (WebRTC-HTTP Ingestion Protocol) output with optional bearer token, connection state, elapsed timer, and live bitrate.
- **Output** — Clean full-screen Program view, plus a pop-out browser window with live video only.
- **Projects** — Save and open `.lumacast.json` project files. Runtime-only sources and live state are cleaned up safely on save and reload.
- **Demo production** — The app opens with a ready-made show: studio, skyline, guest, test bars, countdown, graphics, two scenes, and a control-room pad.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the printed URL (default `http://localhost:3000`). For a production build:

```bash
npm run build
npm run preview
```

Other scripts: `npm run typecheck`, `npm test`.

Camera and screen capture need `http://localhost` or HTTPS. Use a current Chromium browser (Chrome or Edge) for the widest codec support.

## Quick guide

| Action | How |
| --- | --- |
| Queue a source in Preview | Click a tile in the Input deck, press `1`–`9` for the visible order, or right-click → Queue in Preview |
| Cut Preview to Program | `C` or the Cut button |
| Take with the selected transition | `T` or the Take button |
| Choose a transition and duration | Effect buttons and the `-` / `+` stepper in the Transition rack |
| Manual mix | Drag the T-bar. Release past halfway to finish, before halfway to cancel. With focus on the T-bar, use arrow keys |
| Fade to black | `F` or FTB |
| Show an overlay | Click an overlay slot on Program, or assign a source in Control → Overlay channels |
| Edit a source | Double-click its tile, or select it and open the Control tab |
| Work with scenes | Click a scene to queue it, double-click to cut it live, or use the edit button to open layers in Control |
| Record | `R` or Record. Click Stop to finish and download. Open Recordings from the list button next to Record |
| Stream | Stream in the footer, enter a WHIP endpoint and optional token, then Go live |
| Clean output | Output in the footer. Use Pop out for a separate visual-only window. `Esc` exits |
| Save or open a project | Open / Save in the header |
| Start over or switch production | There is no undo history. Load the demo production from Settings, or open a saved project |

Single-key shortcuts pause while typing in a field, while a dialog is open, or while Clean output is showing.

### Streaming note

This browser build streams with **WHIP over WebRTC** only. Use a provider or relay that accepts WHIP and allows browser (CORS) requests. The status changes to **ON AIR** only after the WebRTC connection is established. If ICE cannot connect within 15 seconds, or the connection drops, the app reports it and returns to Ready. Only a public STUN server is configured, so networks that require a TURN relay may fail to connect. The bearer token is kept in memory only and is never written into the project file. RTMP, SRT, and NDI cannot be opened directly from a normal browser tab; they need a native relay outside the browser.

## Feature boundaries

LumaCast Studio covers the switching, composition, audio, recording, and streaming workflow of a desktop live mixer within browser limits. These desktop-only capabilities are intentionally not included:

- NDI, SDI/HDMI capture-card input, and hardware device routing
- RTMP, SRT, and RTMPS output without a relay
- 3D virtual sets with camera tracking, and GPU-accelerated video effects
- Full instant-replay controller features such as multi-angle editing, playlist transport, and slow-motion audio
- Multi-corder ISO recording, PTZ control, scripting/API automation, and remote guest callers
- Advanced audio DSP (EQ, compression, noise gate, gain), bus routing, and headphones monitoring

Other browser limits to know:

- **Codecs** depend on the browser. MediaRecorder chooses a supported WebM or MP4 profile. Recording captures the composited Program canvas and the Web Audio master mix.
- **Background tabs** may throttle timers and rendering. Keep the studio tab visible while recording or live.
- **Replay** keeps the latest 30 seconds at 10 fps, uses more memory as it fills, and is cleared on reload. Clips have no audio.
- **File inputs** live in this browser's IndexedDB asset store. A project opened in a different browser or profile reports missing assets instead of failing.
- **Camera and screen capture** need permission and a secure page. Screen capture stops if the user selects “Stop sharing” in the browser.
- **Layout** is designed for desktop control-room screens. Narrow windows stack the dock under the stage and allow scrolling.

## How the studio is organized

| Area | Role |
| --- | --- |
| Header | Production name, format pills, Open, Save, Shortcuts, Settings |
| Preview / Program monitors | Live monitors with source names, PVW/PGM badges, and overlay slots |
| Transition rack | Cut, Take, 12 effects, duration stepper, FTB, T-bar |
| Scenes strip | Scene thumbnails, double-click to cut, edit layers, create scenes |
| Input deck | Filterable source tiles, drag to reorder, right-click actions, inline mute |
| Right dock | Mixer, Control (inspector), Replay |
| Footer | Add Input, Record + Recordings, Stream, Output, production status, clock |

## Project structure

```
src/
  audio/AudioEngine.ts       Web Audio graph, faders, meters, synth pad, stream output
  engine/StudioEngine.ts     Canvas compositor, transitions, scenes, overlays, replay
  engine/feeds.ts            Procedural demo feeds, colour bars, countdown, placeholders
  lib/                       Constants, project serialization, media helpers, IndexedDB, titles, utils
  state/                     Zustand store, seed production, side-effecting actions
  components/                Studio UI, monitors, deck, mixer, inspector, replay, modals
  styles/                    Design tokens, layout, panels, dialogs, responsive rules
  types.ts                   Shared domain types
docs/
  REA_EVIDENCE.md            Research method, public sources, implementation map, QA notes
  screenshot.png             Studio screenshot
public/demo/                 Original demo still images and favicon
```

The compositor renders every source into off-screen 16:9 canvases, then composites Preview and Program into registered display canvases. Transitions are computed per frame from captured source baselines, so overlays stay above an in-flight transition. Audio nodes are created once and reconnected by input id; master output feeds both the on-page analyser and the MediaStream destination used by recording and WHIP.

## Tests

```bash
npm test
```

The focused suite covers project save/load round trips, live-only and asset-less source cleanup, reference repair, settings normalisation, and Follow Program on-air resolution. Browser-level behaviour was exercised separately in Chromium; see [docs/REA_EVIDENCE.md](docs/REA_EVIDENCE.md).

## License

MIT. See [LICENSE](LICENSE).
