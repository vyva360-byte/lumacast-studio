# LumaCast Studio

A clean-room, browser-native live production mixer for multi-source switching, scenes, titles, audio, recording, instant replay, and WHIP streaming. It runs fully in the browser with React, TypeScript, Canvas, Web Audio, and WebRTC. No server or install is needed.

![LumaCast Studio](docs/screenshot.png)

> **Clean-room notice.** LumaCast Studio is an independent implementation inspired by the workflow of professional live production mixers. It is not affiliated with, endorsed by, or connected to StudioCoast Pty Ltd or the vMix product. It does not use vMix code, branding, logos, screenshots, or other assets. The name, interface, artwork, demo feeds, and source code are original. See [docs/REA_EVIDENCE.md](docs/REA_EVIDENCE.md) for the research method and scope.

**Scope.** LumaCast Studio covers the core live-switching workflow inside a browser. It is not a feature-for-feature replacement for the desktop vMix product. Native-only features and browser limits are listed under [Feature boundaries](#feature-boundaries).

## Highlights

- **Switching** — Preview and Program buses, instant Cut, Take with 12 transitions (Fade, Zoom, Wipe, Vertical wipe, Slide, Vertical slide, Fly, Cross zoom, Fly rotate, Cube, Cube zoom, Merge), a draggable T-bar with keyboard control, and Fade to Black.
- **Inputs** — Camera capture, microphone, screen or tab capture, video files, images, audio files, solid colours, four built-in graphics, multi-layer scenes, procedural demo feeds, and replay clips. File inputs are stored in IndexedDB so they reopen with your project in the same browser.
- **Input deck** — Filter chips and name search; digit shortcuts follow the filtered order. Drag tiles to reorder, and drag video, image, or audio files from your desktop straight onto the window to add them.
- **Editing history** — Undo and redo for edits such as adding, removing, or reordering inputs, inspector changes, overlay assignments, transitions, and settings. Use the header buttons or `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, and `Ctrl/Cmd+Y`.
- **Scenes** — Build multi-layer compositions with a visual layout preview. Nine layer layout presets: full frame, all four picture-in-picture corners, left/right split, right sidebar, and lower third. Edit, reorder, change layouts, and adjust opacity in Control. Custom layer boxes from imported files are preserved.
- **Overlays** — Four overlay channels with full-frame and picture-in-picture presets. Click an empty slot on Program to pin the Preview source, or assign any source from Control or the right-click menu.
- **Graphics** — Lower third, scoreboard, news ticker, and station ident. Edit text, score, period, clock, template style, accent colour, and overlay layout live.
- **Video tools** — Chroma key for green or blue screens (tolerance, spill reduction, transparent/virtual/studio/skyline backgrounds), brightness, contrast, and saturation controls. Video files have Loop, Playback speed from 0.25× to 2× with 0.5×, 1×, 1.5×, and 2× presets, and Restart on take for Cut, Take, and T-bar takes.
- **Clip transport** — Video files have Play, Pause, and Restart in Control with a live position readout. Audio files have Play, Pause, and Restart in Control. Restart on take starts a video clip from the beginning when it goes on Program.
- **Audio mixer** — Per-input fader, mute, solo, stereo level meter, and an expandable channel strip with gain trim, 3-band EQ (low shelf, mid peak, high shelf), compressor, noise gate, and Master / Bus A / Bus B sends. Master fader and meter with a Master limiter (hard bypass when off, threshold -36 to 0 dB, default -6 dB, live gain-reduction readout), Bus A and Bus B faders and meters, and a local headphone cue with its own volume and Master / Bus A / Bus B selector. Includes a built-in synth pad source, a microphone input, and Follow Program and Solo, which act on every bus. Mute always wins over Solo: a muted, off-Program (with Follow Program on) or detached solo button stays silent and does not close the rest of the mix. Detaching a channel or attaching one again recalculates the whole mix at once. A channel closed by another channel's solo is labelled CLOSED BY SOLO, and a muted solo channel is labelled MUTED · SOLO.
- **Recording** — One-click Program capture with the Master mix through MediaRecorder. Pause and Resume from the footer or Recordings keep one file while the timer freezes during the pause. Recording video bitrate is set in Settings (2–20 Mbps; default 6 Mbps at 720p and 10 Mbps at 1080p). Files download automatically, stay listed in Recordings, and can be reloaded as video inputs. If a source track ends or the recorder reports an error, the recoverable part of the recording is flushed, saved, and marked INTERRUPTED instead of being discarded. A second Stop click while the encoder flushes cannot cut off the last chunk. Encoder chunks are backed up to IndexedDB while recording, so a reload or crash can recover an unfinished recording on the next launch. Interrupted and recovered clips stay in browser storage until you delete them in Recordings, so a later reload can rebuild them again.
- **Instant replay** — A rolling 30-second Program buffer at 10 fps. Mark in and out points, create clips from presets, queue or take them live. Replay clips are video-only and last for the session.
- **Creator workflow** — Open it with **Creator** in the header. Import video, image, or audio files straight onto a timeline; edit each clip's start, duration, trim offset, and gain; preview with real media, captions, and audio. Add captions manually or from SRT/VTT, require translation languages, pass caption QA, and download SRT/VTT. Export records the timeline in real time to WebM and downloads a `.receipt.json` with SHA-256, byte size, track counts, timeline duration, and provenance. Encoder chunks are saved to IndexedDB so an interrupted export can be recovered with an explicit `recovered-interrupted` receipt and discarded when no longer needed.
- **Streaming** — WHIP (WebRTC-HTTP Ingestion Protocol) output with optional bearer token, video bitrate cap (Auto or 2–10 Mbps), connection state, elapsed timer, and live bitrate.
- **Multiview and Output 2** — Multiview shows every input in a tally grid (green PGM, amber PVW, lime active overlays) with stereo level bars for channels that have audio, in the app or in a pop-out window, with pages of 16 inputs when the deck is larger. Output 2 opens a separate visual-only window whose source can be Program, Preview, or any input.
- **Output** — Clean full-screen Program view, plus a pop-out browser window with live video only. Clean Output, Multiview, and Output 2 offer Fullscreen in the app and in their pop-out windows. `Esc` leaves fullscreen first, then closes the overlay.
- **Projects** — Save and open `.lumacast.json` project files. Files interchange with the earlier LumaCast Studio build on `main`, and raw project files from earlier builds of this branch still open. New mixer, bus, Output 2, clip transport, limiter, and bitrate fields are optional and written only when used. Runtime-only sources and live state are cleaned up safely on save and reload.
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

Camera, screen and microphone capture need `http://localhost` or HTTPS. Use a current Chromium browser (Chrome or Edge) for the widest codec support.

## Quick guide

| Action | How |
| --- | --- |
| Queue a source in Preview | Click a tile in the Input deck, press `1`–`9` for the visible order, or right-click → Queue in Preview |
| Find an input | Type in the Find input box above the deck. Digit shortcuts follow the filtered results; the clear button restores all inputs |
| Add a media file | Add Input → Video file / Image / Audio file, or drag files from your desktop onto the studio window |
| Add a microphone | Add Input → Microphone. The live audio-only channel appears in the Mixer and is not saved in project files |
| Cut Preview to Program | `C` or the Cut button |
| Take with the selected transition | `T` or the Take button |
| Choose a transition and duration | Effect buttons and the `-` / `+` stepper in the Transition rack |
| Manual mix | Drag the T-bar. Release past halfway to finish, before halfway to cancel. With focus on the T-bar, use arrow keys |
| Fade to black | `F` or FTB |
| Show an overlay | Click an overlay slot on Program, or assign a source in Control → Overlay channels |
| Edit a source | Double-click its tile, or select it and open the Control tab |
| Video playback controls | Double-click a video input tile. Control → Playback has Loop video, Playback speed (slider or 0.5×–2× presets), Restart on take, and Play / Pause / Restart with a live position readout |
| Audio clip transport | Double-click an audio file tile. Control → Audio level has Play / Pause and Restart with a live position readout |
| Undo or redo an edit | The arrow buttons beside Save, `Ctrl/Cmd+Z` to undo, `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` to redo. Live cuts, takes, T-bar moves, overlay toggles, and FTB stay out of history |
| Work with scenes | Click a scene to queue it, double-click to cut it live, or use the edit button to open layers in Control |
| Record | `R` or Record. Pause and Resume from the footer or Recordings while keeping one file; click Stop to finish and download. Set Recording bitrate in Settings. Open Recordings from the list button next to Record |
| Stream | Stream in the footer, enter a WHIP endpoint and optional token, choose a Video bitrate cap if needed, then Go live |
| Clean output | Output in the footer. Use Fullscreen in the view or Pop out for a separate visual-only window. The pop-out window also has a Fullscreen button. `Esc` leaves fullscreen first, then exits |
| Process a channel | Mixer → sliders button on a channel strip. Set gain trim, EQ, compressor, gate, and Master / Bus A / Bus B sends |
| Master limiter | Mixer → Master output. Turn LIMITER on, set the threshold from -36 to 0 dB, and read gain reduction (GR) beside it |
| Listen on headphones | Mixer → Headphone cue: choose Master, Bus A, or Bus B and set Headphone volume. Only the local headphone output changes |
| Multiview | Multiview in the footer. Tiles show PGM, PVW, and OV tallies plus stereo level bars on audio channels. Use Fullscreen or Pop out for a separate window. `Esc` exits fullscreen first, then the view |
| Extra output window | Output 2 in the footer. Pick Program, Preview, or an input in the new window; use Fullscreen in that window to fill the screen |
| Save or open a project | Open / Save in the header. Saved files use the `.lumacast.json` interchange format |
| Start over or switch production | Open a saved project, or load the demo production from Settings. Both clear the undo history |

Single-key shortcuts pause while typing in a field, while a dialog is open, or while Clean output or Multiview is showing. The app’s undo and redo shortcuts also pause in text fields, so normal text editing keeps its own undo. Rapid edits to the same field or slider are grouped into one undo step.

### Project file compatibility

- Saved files use a `{ "format": "lumacast", "version": 1, "project": … }` wrapper. A project exported here opens in the earlier build on `main`: inputs, scenes and layers (with earlier layout names), overlay channels, Program and Preview selections, transition type, and settings (`transitionMs`, frame rate, size, master volume, Follow Program) are written in the fields that build reads.
- Files saved by the earlier build on `main` open here. Main layout names, scene lists, `virtualBackground` values, ticker text and label, ident taglines, scoreboard labels, earlier title fields, overlay arrays of objects, demo kinds, and `transitionMs` are mapped on load.
- Extra fields used only by this branch (custom scene boxes, video loop and speed, chroma background names, ticker text and kicker, scoreboard period and clock, effects, overlay presets, and transition names such as `wipeV`) stay in the file and survive a round trip through this branch. The earlier build ignores them.
- Release 1.1 fields are optional: per-input `audio` (gain trim, EQ, compressor, gate, sends), `settings.audioBuses` (Bus A and Bus B volumes, headphone volume and cue), and `settings.output2` (source). They are written only when set and ignored by earlier builds. Files without them open with neutral channel settings, buses at 82%, headphone volume at 100% on Master, and Output 2 on Program. An Output 2 input reference that no longer matches an input resets to Program on load or save.
- Additional optional fields: `restartOnTake` on video inputs, `settings.masterLimiter` (`enabled` and `threshold` from -36 to 0 dB), and `settings.encoding` (`recordBitrateKbps` from 2000 to 20000, `streamMaxBitrateKbps` from 0 to 10000). They are written only when set and ignored by earlier builds. Files without them open with Restart on take off, the Master limiter off at -6 dB, and recording bitrate at 6 Mbps for 720p or 10 Mbps for 1080p with Auto stream bitrate. Microphone inputs are live-only like camera and screen capture and are dropped on save.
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

Other browser limits to know:

- **Audio routing** uses one Web Audio graph per page. Master feeds Record and Stream. Bus A and Bus B are alternate mixes that only reach the local headphone cue; they are not separate hardware outputs. The headphone cue plays through this computer's default audio output, so it shares that device with speakers. The Master limiter sits between the Master fader and the Master meter, Record, Stream, and Master cue; when it is off, Master feeds the output through a hard bypass. The limiter is a single 20:1 Web Audio compressor with a fixed -6 dB default threshold, not a look-ahead brick-wall limiter. Multi-device routing, sidechain inputs, extra EQ bands, insert effects, sample-accurate gating, and multitrack audio recording are not included. The noise gate updates on a 25 ms timer. Follow Program and Solo close channel sends on all three buses, including the headphone cue.
- **Output 2** is visual only: it has no audio, and it does not feed recording or streaming. It draws at the project format. Both Multiview and Output 2 open in browser pop-up windows, so the browser must allow pop-ups for the site; a blocked pop-up shows a warning.
- **Multiview** is for monitoring only and does not add an output signal. It shows up to 16 inputs per page; decks with more than 16 inputs use fixed 4×4 pages that change every 9 seconds. The in-app grid redraws about 5 times per second and the pop-out about 5–6 times per second. Tally colours, labels, and stereo level bars for audio channels are drawn into the canvas. Level bars use the same smoothed input meters as the Mixer.
- **Recording bitrate and pause** — Recording bitrate is a requested MediaRecorder video bitrate; the actual bitrate and file size depend on the content and the browser encoder. Pause keeps one MediaRecorder file open, freezes the timer, and resumes the same file; changes to Program while paused are not captured. The stream video bitrate cap is applied to the WebRTC video sender when the browser supports sender parameters; Auto leaves WebRTC adaptation free.
- **Interrupted recordings** — A source track that ends (for example a stopped capture) or a MediaRecorder error flushes the encoder and keeps the partial file; the clip is labelled INTERRUPTED and can still be downloaded or reused. A partial WebM file can end early, and playback of its last buffered frame depends on the browser. Crash backup stores encoder chunks in this browser's IndexedDB and rebuilds an unfinished or interrupted recording on each launch until you delete the clip in Recordings; clearing site data removes that backup. The recorder's output tracks and live camera, screen and microphone capture tracks are watched for a real `ended` event; removing an input inside the app stops its track without firing `ended`, so use Stop for a planned removal. The backup is not an export of completed recordings.
- **Fullscreen** — Fullscreen uses the browser Fullscreen API and needs a click. If the browser or an embedded frame blocks it, a warning shows and the view stays windowed. Clean Output, Multiview, and the pop-out windows request fullscreen inside their own document. `Esc` leaves fullscreen first, then closes the overlay; pop-out windows keep their own Exit fullscreen button or the browser's `Esc` behaviour.
- **Creator export** — Creator exports record the timeline in real time through MediaRecorder in the foreground, so a 2 s timeline takes about 2 s to export. Live canvas WebM output can report an indefinite video duration in some players because MediaRecorder omits a duration header for streamed input; the receipt measures duration from decoded audio when available. Re-export after a reload needs the source files in this browser's IndexedDB and the timeline or caption edits in the project file or creator draft. Recovery rebuilds the WebM from encoder chunks written before the interruption, and a partial last cluster may not decode in every player.
- **Codecs** depend on the browser. MediaRecorder chooses a supported WebM or MP4 profile. Recording captures the composited Program canvas and the Web Audio master mix.
- **Background tabs** may throttle timers and rendering. Keep the studio tab visible while recording or live.
- **Replay** keeps the latest 30 seconds at 10 fps, uses more memory as it fills, and is cleared on reload. Clips have no audio.
- **File inputs** live in this browser's IndexedDB asset store. A project opened in a different browser or profile reports missing assets instead of failing.
- **Undo history** is kept in memory for the current session (up to 60 steps) and resets when a project is opened or the demo production is loaded. Removed media stays in the local asset store while Undo or Redo can bring it back, then is deleted when it drops out of the undo/redo history. If the page reloads while removed media is still waiting in history, the cleanup finishes on the next load. A saved project file that still references media you removed and let leave history opens with that media missing. Media that belongs to the open project stays in the store when another project is opened, so saved project files can reopen it in the same browser. A restored camera or screen input needs its capture started again, and a removed replay input returns offline because replay clips are session-only.
- **Camera, screen, and microphone capture** need permission and a secure page. Microphone inputs are live-only and are dropped on save. Screen capture stops if the user selects “Stop sharing” in the browser.
- **Layout** is designed for desktop control-room screens. Narrow windows stack the dock under the stage and allow scrolling.

## How the studio is organized

| Area | Role |
| --- | --- |
| Header | Production name, format pills, Creator, Open, Save, Undo, Redo, Shortcuts, Settings |
| Preview / Program monitors | Live monitors with source names, PVW/PGM badges, and overlay slots |
| Transition rack | Cut, Take, 12 effects, duration stepper, FTB, T-bar |
| Scenes strip | Scene thumbnails, double-click to cut, edit layers, create scenes |
| Input deck | Filterable and searchable source tiles, drag to reorder, right-click actions, inline mute; drop files onto the window |
| Right dock | Mixer, Control (inspector), Replay |
| Footer | Add Input, Record + Recordings, Stream, Output, Multiview, Output 2, production status, clock |
| Creator panel | Timeline clips, real-time preview, captions and QA, WebM export with receipt, export recovery |

## Project structure

```
src/
  audio/AudioEngine.ts       Web Audio graph: channel strips, buses, headphone cue, meters, synth pad, stream output
  engine/StudioEngine.ts     Canvas compositor, transitions, scenes, overlays, replay, multiview and Output 2 drawing
  engine/feeds.ts            Procedural demo feeds, colour bars, countdown, placeholders
  engine/TimelineEngine.ts   Creator timeline playback, clip sync and real-time export capture
  engine/CreatorRenderer.ts  Video, image, audio, demo, colour and title drawing for creator clips
  lib/                       Constants, project serialization, audio/output/multiview helpers, pop-outs, media helpers, IndexedDB, titles, utils
  state/                     Zustand store, seed production, side-effecting actions
  components/                Studio UI, monitors, deck, mixer, Multiview overlay, inspector, replay, modals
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

The unit suite (113 tests across 12 files) covers project save/load round trips, interchange with the earlier `main` build (virtual demo, scene layer names, custom boxes, lower-third, ticker, ident tagline and scoreboard label titles, chroma, overlays, settings), legacy raw project files, live-only and asset-less source cleanup, reference repair, undo/redo history, coalescing and live bus/overlay preservation, stored-media cleanup after removed inputs leave undo/redo history, deck filtering and search, and Follow Program on-air resolution. It also covers the optional Release 1.1 fields: channel audio normalization and clamping, gate envelope, fader gain with mute/solo/Follow Program, bus and headphone defaults, Output 2 normalization and fallback, multiview grid/paging/layout maths, optional-field round trips, dangling Output 2 reference reset, and undo/redo of channel audio, buses, and Output 2. New coverage covers recording and stream bitrate defaults for 720p and 1080p, clamping, labels, nearest-choice snapping, format-change defaults and custom-value preservation; Master limiter defaults, clamping, resolution and default detection; multiview meter rect placement; clip position formatting; the Microphone deck filter and label; and optional-field round trips, clamping and omission (including explicit default values) for `restartOnTake`, `settings.masterLimiter`, and `settings.encoding`, plus undo/redo of those edits. Creator coverage adds timeline ordering, clamping and frame maths; SRT/VTT parsing, serialization and caption localization QA with export gating; and export receipt SHA-256, size, track and provenance validation.

The P0 continuation adds coverage for the solo eligibility boundary (mute wins over Solo, an off-Program solo with Follow Program, detached channels), pause and duration accounting, partial-recording recovery on error or track end, duplicate finalize protection, unique recording file names, source track end binding, the MediaRecorder flush, and the durable recovery filter that keeps a recovered session recoverable until the user deletes it.

The browser smoke test (`npm run build && npm run test:browser`) starts the production preview and drives Chromium with Playwright. It checks 41 flows (including the mixer solo boundary: a muted soloed channel stays silent, a channel closed by another channel's solo is labelled CLOSED BY SOLO, and a seeded interrupted recording in browser storage is rebuilt as RECOVERED across two reloads and dropped when deleted): seeded render, Cut/Take/transition, T-bar keyboard mix and scene render, add with button and keyboard undo/redo, live title edit and overlay toggle pixels, undo/redo keeping live Program and overlay on/off state, input search and digit shortcuts, mixer meters, mixer bus routing, headphone cue switching, channel processing with gain trim, EQ, compressor and gate, image and video drag-and-drop, video Loop, speed, Play/Pause/Restart transport, live position readout and Restart on take (Cut and T-bar), undo of a removed media input, recording pause/resume with a frozen timer and the Recordings dialog, Recording bitrate and Stream video bitrate cap settings, Output 2 source switching and fullscreen button in the pop-up, Save and Open round trip (including channel audio, bus/headphone settings, Output 2, Restart on take, and bitrate settings), replay buffer and live replay clip, Production settings, Output 2 source restore, Multiview tally border pixels, fullscreen, paging, page labels, auto-advance and pop-out with 17 inputs (including pop-out fullscreen), undo of a removed audio channel restoring its live meter and processing, pad gain trim attenuation and noise gate closing and reopening, gate release timing, compressor reduction of a loud pad signal (0 dB versus -60 dB, 1:1 versus 20:1 and bypass recovery), channel fader, mute and Follow Program live levels, Master, Bus A, Bus B and headphone volume live levels, Bus B send with the headphone cue on Bus B falling when Bus B volume is 0% while Master and Bus A stay live, a generated three-tone audio input for all three EQ bands, Solo and Reset channel, audio file Play/Pause/Restart transport in Control, Master limiter gain reduction on a loud probe (off, -6 dB versus -24 dB, and bypass back to 0.0 dB), a fake-device microphone input with live metering, mute and unmute plus remove/undo offline guidance, Multiview green level bars on the live pad and no green fill when muted, import of an earlier-main file, Clean output with pop-out, fullscreen in-app and in the pop-out, and `Esc` exiting fullscreen before the overlay, WHIP form validation plus a mocked HTTP 500 rejection, IndexedDB cleanup of removed media after it leaves undo/redo history, cleanup after a reload clears history, recovery of a stored interrupted recording across reloads with deletion cleanup, and four creator checks: a synthetic WebM imports into the timeline and previews decoded frames while playing; caption QA gates a real WebM export whose downloaded receipt SHA-256 and size match the file bytes and whose decoded audio has non-zero RMS after playback; a real export cancelled with Cancel export keeps encoder chunks in IndexedDB, survives a reload, and recovers into a `RECOVERED` WebM plus a `recovered-interrupted` receipt that keeps the clip, cue, format and language metadata, then Discard removes the session, chunks and attempt banner; and seeded interrupted creator chunks recover with the same provenance and are removed by Discard. Buildkite runs it together with typecheck, unit tests, and build through the workflow in `.github/workflows/ci.yml`. See [docs/REA_EVIDENCE.md](docs/REA_EVIDENCE.md) for QA notes.

## License

MIT. See [LICENSE](LICENSE).
