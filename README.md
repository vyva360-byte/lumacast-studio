# LumaCast Studio

A clean-room, browser-native live production mixer for multi-source switching, scenes, titles, audio, recording, instant replay, and WHIP streaming. It runs fully in the browser with React, TypeScript, Canvas, Web Audio, and WebRTC. No server or install is needed.

![LumaCast Studio](docs/screenshot.png)

> **Clean-room notice.** LumaCast Studio is an independent implementation inspired by the workflow of professional live production mixers. It is not affiliated with, endorsed by, or connected to StudioCoast Pty Ltd or the vMix product. It does not use vMix code, branding, logos, screenshots, or other assets. The name, interface, artwork, demo feeds, and source code are original. See [docs/REA_EVIDENCE.md](docs/REA_EVIDENCE.md) for the research method and scope.

**Scope.** LumaCast Studio covers the core live-switching workflow inside a browser. It is not a feature-for-feature replacement for the desktop vMix product. Native-only features and browser limits are listed under [Feature boundaries](#feature-boundaries).

## Highlights

- **Switching** — Preview and Program buses, instant Cut, Take with 12 transitions (Fade, Zoom, Wipe, Vertical wipe, Slide, Vertical slide, Fly, Cross zoom, Fly rotate, Cube, Cube zoom, Merge), a draggable T-bar with keyboard control, and Fade to Black.
- **Inputs** — Camera capture, screen or tab capture, video files, images, audio files, solid colours, four built-in graphics, multi-layer scenes, procedural demo feeds, and replay clips. File inputs are stored in IndexedDB so they reopen with your project in the same browser.
- **Input deck** — Filter chips and name search; digit shortcuts follow the filtered order. Drag tiles to reorder, and drag video, image, or audio files from your desktop straight onto the window to add them.
- **Editing history** — Undo and redo for edits such as adding, removing, or reordering inputs, inspector changes, overlay assignments, transitions, and settings. Use the header buttons or `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, and `Ctrl/Cmd+Y`.
- **Scenes** — Build multi-layer compositions with a visual layout preview. Nine layer layout presets: full frame, all four picture-in-picture corners, left/right split, right sidebar, and lower third. Edit, reorder, change layouts, and adjust opacity in Control. Custom layer boxes from imported files are preserved.
- **Overlays** — Four overlay channels with full-frame and picture-in-picture presets. Click an empty slot on Program to pin the Preview source, or assign any source from Control or the right-click menu.
- **Graphics** — Lower third, scoreboard, news ticker, and station ident. Edit text, score, period, clock, template style, accent colour, and overlay layout live.
- **Video tools** — Chroma key for green or blue screens (tolerance, spill reduction, transparent/virtual/studio/skyline backgrounds), brightness, contrast, and saturation controls. Video files have a Loop switch and Playback speed from 0.25× to 2×, with 0.5×, 1×, 1.5×, and 2× presets.
- **Audio mixer** — Per-input fader, mute, solo, stereo level meter, master fader and meter, a built-in synth pad source, and Follow Program to gate non-on-air sources at Master (this affects local listening as well as Record and Stream).
- **Recording** — One-click Program capture with the Master mix through MediaRecorder. Files download automatically, stay listed in Recordings, and can be reloaded as video inputs.
- **Instant replay** — A rolling 30-second Program buffer at 10 fps. Mark in and out points, create clips from presets, queue or take them live. Replay clips are video-only and last for the session.
- **Streaming** — WHIP (WebRTC-HTTP Ingestion Protocol) output with optional bearer token, connection state, elapsed timer, and live bitrate.
- **Output** — Clean full-screen Program view, plus a pop-out browser window with live video only.
- **Projects** — Save and open `.lumacast.json` project files. Files interchange with the earlier LumaCast Studio build on `main`, and raw project files from earlier builds of this branch still open. Runtime-only sources and live state are cleaned up safely on save and reload.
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

Other scripts: `npm run typecheck`, `npm test`, and `npm run test:browser` (a Playwright smoke test; run `npm run build` first and install Chromium once with `npx playwright install chromium`). The workflow in `.github/workflows/ci.yml` runs typecheck, unit tests, build, and the browser smoke test on Buildkite through GitHub Actions Compatibility. Buildkite starts builds on pushes to `main` and `freebuff/**` branches and on same-repository pull requests. For a manual run, use New Build → Run a workflow in Buildkite on a branch that matches the push filter.

Camera and screen capture need `http://localhost` or HTTPS. Use a current Chromium browser (Chrome or Edge) for the widest codec support.

## Quick guide

| Action | How |
| --- | --- |
| Queue a source in Preview | Click a tile in the Input deck, press `1`–`9` for the visible order, or right-click → Queue in Preview |
| Find an input | Type in the Find input box above the deck. Digit shortcuts follow the filtered results; the clear button restores all inputs |
| Add a media file | Add Input → Video file / Image / Audio file, or drag files from your desktop onto the studio window |
| Cut Preview to Program | `C` or the Cut button |
| Take with the selected transition | `T` or the Take button |
| Choose a transition and duration | Effect buttons and the `-` / `+` stepper in the Transition rack |
| Manual mix | Drag the T-bar. Release past halfway to finish, before halfway to cancel. With focus on the T-bar, use arrow keys |
| Fade to black | `F` or FTB |
| Show an overlay | Click an overlay slot on Program, or assign a source in Control → Overlay channels |
| Edit a source | Double-click its tile, or select it and open the Control tab |
| Video loop and speed | Double-click a video input tile. Control → Playback has Loop video and Playback speed (slider or 0.5×–2× presets) |
| Undo or redo an edit | The arrow buttons beside Save, `Ctrl/Cmd+Z` to undo, `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` to redo. Live cuts, takes, T-bar moves, overlay toggles, and FTB stay out of history |
| Work with scenes | Click a scene to queue it, double-click to cut it live, or use the edit button to open layers in Control |
| Record | `R` or Record. Click Stop to finish and download. Open Recordings from the list button next to Record |
| Stream | Stream in the footer, enter a WHIP endpoint and optional token, then Go live |
| Clean output | Output in the footer. Use Pop out for a separate visual-only window. `Esc` exits |
| Save or open a project | Open / Save in the header. Saved files use the `.lumacast.json` interchange format |
| Start over or switch production | Open a saved project, or load the demo production from Settings. Both clear the undo history |

Single-key shortcuts pause while typing in a field, while a dialog is open, or while Clean output is showing. The app’s undo and redo shortcuts also pause in text fields, so normal text editing keeps its own undo. Rapid edits to the same field or slider are grouped into one undo step.

### Project file compatibility

- Saved files use a `{ "format": "lumacast", "version": 1, "project": … }` wrapper. A project exported here opens in the earlier build on `main`: inputs, scenes and layers (with earlier layout names), overlay channels, Program and Preview selections, transition type, and settings (`transitionMs`, frame rate, size, master volume, Follow Program) are written in the fields that build reads.
- Files saved by the earlier build on `main` open here. Main layout names, scene lists, `virtualBackground` values, ticker text and label, ident taglines, scoreboard labels, earlier title fields, overlay arrays of objects, demo kinds, and `transitionMs` are mapped on load.
- Extra fields used only by this branch (custom scene boxes, video loop and speed, chroma background names, ticker text and kicker, scoreboard period and clock, effects, overlay presets, and transition names such as `wipeV`) stay in the file and survive a round trip through this branch. The earlier build ignores them.
- Raw project JSON from the first build of this branch still opens. Runtime-only sources (camera, screen capture, replay) and media without stored browser assets are dropped on save; a project opened in a different browser reports missing media instead of failing.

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
- **Undo history** is kept in memory for the current session (up to 60 steps) and resets when a project is opened or the demo production is loaded. Removed media stays in the local asset store while Undo or Redo can bring it back, then is deleted when it drops out of the undo/redo history. If the page reloads while removed media is still waiting in history, the cleanup finishes on the next load. A saved project file that still references media you removed and let leave history opens with that media missing. Media that belongs to the open project stays in the store when another project is opened, so saved project files can reopen it in the same browser. A restored camera or screen input needs its capture started again, and a removed replay input returns offline because replay clips are session-only.
- **Camera and screen capture** need permission and a secure page. Screen capture stops if the user selects “Stop sharing” in the browser.
- **Layout** is designed for desktop control-room screens. Narrow windows stack the dock under the stage and allow scrolling.

## How the studio is organized

| Area | Role |
| --- | --- |
| Header | Production name, format pills, Open, Save, Undo, Redo, Shortcuts, Settings |
| Preview / Program monitors | Live monitors with source names, PVW/PGM badges, and overlay slots |
| Transition rack | Cut, Take, 12 effects, duration stepper, FTB, T-bar |
| Scenes strip | Scene thumbnails, double-click to cut, edit layers, create scenes |
| Input deck | Filterable and searchable source tiles, drag to reorder, right-click actions, inline mute; drop files onto the window |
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
.github/workflows/
  ci.yml                     CI workflow, run on Buildkite runners
```

The compositor renders every source into off-screen 16:9 canvases, then composites Preview and Program into registered display canvases. Transitions are computed per frame from captured source baselines, so overlays stay above an in-flight transition. Audio nodes are created once and reconnected by input id; master output feeds both the on-page analyser and the MediaStream destination used by recording and WHIP.

## Tests

```bash
npm test
```

The unit suite (27 tests) covers project save/load round trips, interchange with the earlier `main` build (virtual demo, scene layer names, custom boxes, lower-third, ticker, ident tagline and scoreboard label titles, chroma, overlays, settings), legacy raw project files, live-only and asset-less source cleanup, reference repair, undo/redo history, coalescing and live bus/overlay preservation, stored-media cleanup after removed inputs leave undo/redo history, deck filtering and search, and Follow Program on-air resolution.

The browser smoke test (`npm run build && npm run test:browser`) starts the production preview and drives Chromium with Playwright. It checks 22 flows: seeded render, Cut/Take/transition, T-bar keyboard mix and scene render, add with button and keyboard undo/redo, live title edit and overlay toggle pixels, undo/redo keeping live Program and overlay on/off state, input search and digit shortcuts, mixer meters, image and video drag-and-drop, video Loop and speed controls, undo of a removed media input, recording and Recordings, Save and Open round trip, replay buffer and live replay clip, Production settings, import of an earlier-main file, Clean output with pop-out, WHIP form validation plus a mocked HTTP 500 rejection, IndexedDB cleanup of removed media after it leaves undo/redo history, and cleanup after a reload clears history. Buildkite runs it together with typecheck, unit tests, and build through the workflow in `.github/workflows/ci.yml`. See [docs/REA_EVIDENCE.md](docs/REA_EVIDENCE.md) for QA notes.

## License

MIT. See [LICENSE](LICENSE).
