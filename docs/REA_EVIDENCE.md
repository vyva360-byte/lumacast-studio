# REA evidence and clean-room record

Date: 2026-12-23
Target: public vMix product information and workflow at `https://www.vmix.com/`
Output: **LumaCast Studio**, an original browser-native live production mixer

## 1. Purpose and boundary

The task was to use the REA (`reverse-engineer-anything`) method to understand the published workflow of vMix and deliver a working recreation. The recreation had to be original: no copied code, branding, artwork, copy, or other proprietary material, and no claim of protocol or file compatibility with the commercial product.

REA was used as the evidence discipline: define the target, gather observable behavior from public sources, map features to an independent implementation, and record what could not be observed. All product code and assets in this repository were written or generated for this project.

## 2. REA skill and tooling

- Loaded the `reverse-engineer-anything` skill and used its guidance for JavaScript/browser targets and evidence workflows (`runtime-observation.md`, `javascript-applications.md`, `evidence-workflows.md`).
- Verified the REA CLI with `npx -y rea-agents@6.5.0 doctor --json` and inspected the command list with `npx -y rea-agents@6.5.0 --help`.
- REA browser runtime capture was attempted for the public site. Playwright Chromium (`chromium-1187`) downloaded, but the host lacks the shared libraries Chromium needs (`libX11.so.6`, `libXcomposite.so.1`, `libXdamage.so.1`, `libXfixes.so.3`, `libXrandr.so.2`, `libasound.so.2`, `libatk-1.0.so.0`, `libgbm.so.1`, `libnss3.so`, `libxcb.so.1`, `libxkbcommon.so.0`, and others). `sudo` is unavailable, package lists cannot be updated as an unprivileged user, and the command-line `apt-get download` route could not resolve packages. REA's `capture-browser-scenario` could therefore not launch a browser, and no REA capture Evidence JSON was produced for `vmix.com`.
- Because live runtime capture was blocked, the evidence base is public product documentation and help pages, read as text. This limitation is carried forward: no claim in this repository depends on undocumented internals, private APIs, or decompiled vMix software.

## 3. Public sources examined

All pages were accessed on 2026-12-23.

| Source | What was taken from it |
| --- | --- |
| `https://www.vmix.com/` | Product positioning: live video production, switching, recording and streaming software |
| `http://help.vmix.com/` | Manual table of contents and feature map (inputs, transitions, audio, outputs) |
| `http://www.vmix.com/help/GettingStarted.html` | Main window model: Preview and Output windows, center transition controls, input tabs, dock tabs, footer bar with Add Input, Recording, Streaming and External Output |
| `http://www.vmix.com/help29/TransitionsMenu.html` | Transition family: Cut, Fade/Transition buttons, Merge, Stinger, FTB |
| `https://www.vmix.com/help30/Mixer.html` | Audio mixer model: per-input faders and meters, master and bus outputs, headphone volume |
| `http://www.vmix.com/help/AddNewInput.html` | Input categories available from Add Input |
| `https://www.vmix.com/help25/toc.html` | Broader manual scope, used to identify features that are out of browser scope |

No vMix page markup, stylesheets, scripts, images, logos, or downloadable files were reused. Wording in this repository is original.

## 4. Behavior-to-implementation map

| Observed workflow | LumaCast Studio implementation | Status |
| --- | --- | --- |
| Preview and Output/Program monitors with source names and input grid | Two live monitors, per-source tiles, Preview and Program highlights, right-click actions | Implemented |
| Cut and Fade/Transition buttons | Cut, Take, and 12 original procedural Canvas transitions: Fade, Zoom, Wipe, Vertical wipe, Slide, Vertical slide, Fly, Cross zoom, Fly rotate, Cube, Cube zoom, Merge | Implemented; transitions are original effects, not copies |
| Manual transition control | Draggable T-bar with commit/cancel at the halfway point and arrow-key stepping | Implemented |
| Fade to black | FTB toggle with animated fade and status indicators | Implemented |
| Add Input variety | Camera, microphone, screen capture, video file, image, audio file, solid colour, built-in graphics, scenes, demo feeds | Implemented for browser-available sources; native capture cards and NDI are out of scope |
| Inputs are organised into tabs | Filter chips (All, Live, Media, Graphics, Scenes) and a draggable deck | Implemented in a simplified form; manual tab creation and categories are not included |
| Overlays above Program | Four overlay channels with full-frame and picture-in-picture layouts, active state, and Preview-to-empty-slot assignment | Implemented |
| Audio mixer with inputs, master, meters | Web Audio mixer with per-input volume, mute, solo, stereo meters, gain trim, 3-band EQ, compressor, noise gate, and Master / Bus A / Bus B sends; master fader, meter and bypassable limiter; Bus A and Bus B faders and meters; local headphone cue with Master / Bus A / Bus B selector and volume; Follow Program and Solo on every bus | Implemented; one audio device per page, no sidechain, insert effects, or extra EQ bands |
| Recording and External Output | MediaRecorder Program capture with master mix, pause/resume, recording bitrate setting and automatic download; clean Output and pop-out browser window with fullscreen; Multiview tally grid with audio level bars in-app and in a pop-out window, with 16-input pages and fullscreen; extra Output 2 window with Program/Preview/input source, visual output only and fullscreen | Implemented with browser limits |
| Streaming | WHIP over WebRTC with optional bearer token and live statistics | Implemented for WHIP-capable endpoints; RTMP/SRT/NDI need an external relay |
| Instant replay controller | Independent rolling 30-second Program buffer at 10 fps, mark in/out, presets, replay clips, queue and take live | Partially covered; simplified video-only replay, not full multi-angle replay |
| Titles and graphics | Original lower third, scoreboard, news ticker and station ident with live text editing, style and accent controls | Implemented |
| Scenes and layers | Scene builder with visual layout preview, nine layouts plus imported custom boxes, editable layer order, opacity and source | Implemented |
| Chroma key and picture controls | Browser-side chroma key with tolerance, spill and backdrop choice; brightness, contrast and saturation | Implemented as original Canvas processing |
| Project save and open | JSON project files plus browser IndexedDB for imported media, with reference cleanup on load and stored-media cleanup after removed inputs leave undo/redo history | Implemented |
| Virtual sets, PTZ, scripting, remote callers, NDI, multi-corder | Not built | Out of scope; listed in README feature boundaries |

## 5. Clean-room safeguards

- **No proprietary code or assets.** The repository contains only original TypeScript, CSS, generated demo images, and a generated favicon.
- **No brand reuse.** The product is named LumaCast Studio and uses an original wordmark, logo mark, dark control-room palette, and copy. No vMix logo, icon, screenshot, or tagline is used.
- **Original demo content.** Studio, skyline, guest and virtual-set images were generated for this project. Colour bars, countdown, and synth pad are drawn or synthesised locally.
- **Independent protocols.** Projects use a plain `.lumacast.json` format owned by this app; streaming uses the public WHIP specification. There is no attempt to read vMix preset files or talk to vMix's API.
- **Documented gaps.** Missing desktop-only features are stated in the README instead of being emulated with misleading labels.

## 6. Runtime verification of the delivered app

Checks run on 2026-12-23 on the build in this repository:

- `npm run build` — TypeScript check and Vite production build pass.
- `npm test` — 5 focused tests pass for project round trip, live/asset cleanup, reference repair, settings defaults, and Follow Program on-air resolution.
- `npm run dev` on port 3000 — app loaded in a cloud Chromium browser at 1024×693. The following were exercised through real clicks, key presses, pointer events, and the app's modules:
  - demo production renders all 11 inputs; Preview and Program show live rendered canvases
  - tile click queues Preview; `T` takes with transition; T-bar arrow stepping commits at 100% and swaps buses; `F` toggles FTB and restores
  - transition effect buttons update the selected effect and labels
  - Add Input adds colour, scoreboard, and other sources; right-click menu duplicates and removes inputs
  - title text edits update Preview and Program monitors live; overlay assignment, activation, reassignment, and clearing work
  - scene builder creates a two-layer scene; the new scene appears in the Scenes strip and can be taken live
  - Control inspector switches by input type; mixer faders, mute, solo, and Follow Program toggle
  - replay buffer arms, buffers frames, and creates a playable replay clip that can be taken live
  - recording starts, captures Program for a few seconds, stops, downloads, lists in Recordings, and can be re-added as a video input
  - Settings changes the compositor from 1280×720 to 1920×1080 and updates displays
  - project serialization and reload round trip preserves saved inputs and rehydrates a recorded video asset from IndexedDB; invalid files show an error toast
  - Clean output opens with live Program canvas; Pop out creates a second document with a live 1280×720 video track; `Esc` exits
  - WHIP form reports a clear CORS/connection error for an unreachable endpoint and returns to the form

Additional checks after the first audit pass:

- Keyboard shortcuts still respond after a mixer fader is focused, and number keys follow the active Input deck filter
- Transparent chroma-keyed picture-in-picture layers and overlays show the layers behind them instead of a dark backing card
- Scoreboard and lower-third layouts fit their team names and long headings without overflowing
- Mono sources show levels on both left and right meters
- A mock WHIP ingest in the same browser page received the offer with the bearer token and live audio and video tracks. ICE did not complete in this sandbox, so the UI stayed in CONNECTING and then reported the connection timeout instead of falsely claiming ON AIR. Cancelling returned the studio to READY.
- More than 12 replay clips keep the replay list, input deck, and runtime library in sync
- A real OS file picker opened a saved project and a malformed file, and pointer drags reordered input tiles and moved the T-bar with commit and cancel at the halfway threshold (verified in a browser automation pass)

### Merge with the earlier `main` build (2026-12-27)

The branch merged selected features from the earlier LumaCast Studio build on `main` while keeping this branch's features: undo/redo history, the Playwright browser smoke script and CI pipeline, window-level file drag-and-drop, video loop and playback speed controls, input search, and project interchange with the earlier `main` build.

Checks run on 2026-12-27:

- `npm run typecheck` — passed.
- `npm test` — 27 unit tests passed: project round trips, earlier-main import/export compatibility (including ident taglines and scoreboard labels), legacy raw project files, validation, reference repair, undo/redo, coalescing, live bus and overlay on/off preservation, stored-media cleanup when removed inputs leave undo/redo history, deck search/filtering, and Follow Program on-air resolution.
- `npm run build` — passed.
- `npm run test:browser` — 22 browser checks passed in headless Chromium with 0 page errors and 0 console errors: seeded render, Cut/Take and transition effect, T-bar keyboard mix and scene render, add with button and keyboard undo/redo, live lower-third edit with canvas pixel checks and overlay toggle, undo/redo keeping live Program and overlay on/off state, search with digit shortcuts, mixer pad meters, drag-and-drop image and generated WebM video, video Loop/speed card, undo of a removed media input rehydrated from IndexedDB, recording, Save/Open round trip, replay buffer and live replay clip, Production settings, import of an earlier-main interchange file, Clean output with the pop-out window, WHIP form validation plus a mocked HTTP 500 rejection, IndexedDB cleanup of removed media after it leaves undo/redo history, and cleanup after a reload clears history. This sandbox lacks Chromium system libraries and fonts and has no root; the run used libraries and fonts extracted from Ubuntu packages under `/tmp` through `LD_LIBRARY_PATH` and `FONTCONFIG_FILE`. The workflow runs on Buildkite through GitHub Actions Compatibility and installs Chromium and its system dependencies with `npx playwright install --with-deps chromium`.
- Project files exported by this branch were checked against the field shape of the earlier `main` build in unit tests and in the browser smoke test; test fixtures exercise earlier-main scene lists, layer preset names, `virtualBackground`, lower-third, ticker, ident and scoreboard titles, overlay object arrays, `transitionMs`, and the virtual demo kind.
- Undo/redo stores edit snapshots while preserving current Program and Preview buses and overlay on/off state, detaches media for inputs removed by a history step, and reattaches media restored from IndexedDB. Removed media stays in IndexedDB while a past or future snapshot references it, then is deleted when it drops out of history. Regression tests cover both confirmed failure modes (an effect edit undo after a live Cut, and a headline undo after a live overlay toggle).

### Buildkite CI and stored-media cleanup (2026-12-27)

- Stored media removed from the live project is recorded as pending cleanup in browser storage and deleted from IndexedDB when no live input, undo snapshot or redo snapshot references it. This happens when history trimming drops the last snapshot, when a new edit clears the redo branch, when history resets, and on the next page load if the tab reloads while the removed media is still only in history. Media of the current project stays in the store when another project opens, so saved project files can reopen their media in the same browser. An older saved file that still references removed media opens with that media missing.
- CI uses the GitHub Actions workflow in `.github/workflows/ci.yml`. Buildkite runs that workflow through GitHub Actions Compatibility, so the workflow file stays in the repository and no `.buildkite/pipeline.yml` is needed. The workflow runs dependency install, typecheck, unit tests, build, Chromium install, and the browser smoke test on Buildkite runners.
- Buildkite's first build on `02a4c9a` passed in 1m 37s in the Buildkite UI. `workflow_dispatch` was removed from the workflow so manual Buildkite runs can use the push definition. Pushes to `main` and `freebuff/**` and same-repository pull requests still start builds; fork pull requests are rejected by Buildkite GitHub Actions Compatibility. The Buildkite run for the latest commit was not visible from this sandbox because Buildkite requires sign-in.
- Re-run checks: `npm run typecheck` passed; `npm test` passed 27 tests; `npm run build` passed; `npm run test:browser` passed 22 browser checks, including IndexedDB cleanup after a removed input leaves history and after a reload clears history, with 0 page errors and 0 console errors.

Not verified for the merged build:

- A live Buildkite run of the latest commit (the workflow is restored for Buildkite GitHub Actions Compatibility; Buildkite build #1 on `02a4c9a` passed, but the new build after this commit needs a check in Buildkite).
- Undo of a removed camera or screen input resuming its capture, and restoring disposed replay clip frames; see the README feature boundaries.

### Release 1.1 audio mixer, Multiview and Output 2 (2026-12-27; browser checks updated 2026-12-28)

- Mixer: each audio channel has an optional `audio` field (gain trim, 3-band EQ, compressor, noise gate, routing to Master, Bus A, and Bus B). Project settings have optional `audioBuses` (Bus A and Bus B volumes, headphone volume and cue). The Web Audio chain is source → gain trim → low shelf 180 Hz → peak 1 kHz → high shelf 6.5 kHz → compressor → noise gate → fader → three sends → Master / Bus A / Bus B. Master feeds only the recording and stream destination; the headphone cue selects Master, Bus A, or Bus B and plays through the local output device. Follow Program and Solo close the fader on every bus.
- Multiview: one Canvas renderer places inputs in a centred 16:9 grid (up to 16 per page, fixed 4×4 pages above 16) with green Program, amber Preview, and lime active-overlay borders and pills. The in-app overlay and the pop-out window show the same grid; pages change every 9 seconds when there is more than one page.
- Output 2: optional `settings.output2` selects Program, Preview, or an input. The pop-out window draws the selected source at the project format and is visual only. A missing or removed input reference resets to Program on load, save, and input removal.
- Compatibility: all new project fields are optional and omitted when unset. Files from the earlier `main` build and earlier builds of this branch open unchanged; earlier-build fields stay in exported files and the earlier build ignores the new fields.

Checks run on 2026-12-27; the browser smoke run was repeated on 2026-12-28 with the follow-up checks below:

- `npm run typecheck` — passed.
- `npm test` — 56 unit tests passed. New coverage: channel audio defaults, normalization, clamping and cloning; bus/headphone normalization; dB conversion; noise-gate envelope; fader gain with mute, solo and Follow Program; has-processing checks; Output 2 normalization, resolution, select values and labels; multiview grids for 0–33 inputs, page clamping/slicing, and 16:9 rect layout; optional-field save/open round trip, omission when unset, hand-edited value clamping, and dangling Output 2 reset; store undo/redo for channel audio and buses, live view toggles kept out of history, and Output 2 reset when its input is removed.
- `npm run build` — passed.
- `npm run test:browser` — 31 browser checks passed in headless Chromium with 0 page errors and 0 console errors. New checks: pad channel sends, Master meter falloff when the Master send closes, Bus A meter movement with the Bus A meter quiet while its send is off, headphone cue moving on Master, staying quiet on Master when Master closes and rising on Bus A, Bus A and headphone volume sliders, channel strip validation of gain trim, EQ, compressor and gate readouts and switches, saved channel audio/bus/headphone/Output 2 values in the interchange file, restored mixer values after Open, Output 2 window defaulting to Program and switching to Preview, restored Output 2 Preview source and switching to an input, Multiview canvas pixels for green Program border, amber Preview border, lime overlay border and neutral plain cell, Multiview with 17 inputs (previous and next page buttons, `1 / 2` and `2 / 2` labels, page 2 showing the 17th input in cell 0 of the fixed 4×4 grid with a neutral border and an empty cell 1, in-app auto-advance about 9 seconds after a manual page change, and pop-out `Page 1 / 2` → `Page 2 / 2` auto-advance with the same cell checks), removal followed by Undo of the unmuted pad channel (the live meter returns without another edit and saved processing returns), pad gain trim attenuation (+6 dB versus -24 dB meter levels and recovery), and the noise gate closing at 0 dB then reopening at -70 dB. A follow-up run on 2026-12-28 added live audio checks for the remaining mixer controls: gate release timing (1000 ms holds the closing pad above 20 ms), compressor on a loud pad (+6 dB trim, 100% fader) staying level at a 0 dB threshold, dropping at -60 dB and 20:1, returning at 1:1, and recovering on bypass, channel fader (100% versus 10% versus 40%), mute falloff and return, Follow Program closing the off-air pad, Master volume (82% versus 20%), Bus A volume (60% versus 10%) driving the headphone cue on Bus A, headphone volume (70% versus 10%) without changing Bus A, Bus B send and meter, the headphone cue on Bus B rising with Bus B and falling to the floor when Bus B volume is 0% while Master and Bus A stay live, a generated 70 Hz / 1 kHz / 11 kHz WAV input proving each EQ band boosts and cuts a live meter, Solo on the pad closing the probe channel while the pad stays live, and Reset channel lowering the boosted probe (EQ low +15 dB, +12 dB gain trim, Bus B send on) back to its default level while restoring the Master send. The gate check found that gate gain updates stopped at about a -34 dB leak when closing; the engine now measures real elapsed time between timer ticks, uses a smaller update step, and snaps a nearly closed gate to zero, so a closed gate does not leak signal. Chromium system libraries and fonts were extracted from Ubuntu packages under `/tmp` and supplied through `LD_LIBRARY_PATH` and `FONTCONFIG_FILE`, as in the earlier run.

Not verified for Release 1.1:

- Real listening on speakers or headphones: the sandbox has no audio device. Browser checks confirm meter levels, Web Audio routing changes, and persistence, not audible sound quality.
- Separate hardware outputs or multi-device routing; the headphone cue shares the page's Web Audio output.
- A live Buildkite run of the Release 1.1 commit.

### Release 1.2 follow-up workflows (2026-12-28)

Follow-up work after the Release 1.1 browser smoke pass. Six additions fit in the browser and were ranked by value and browser fit (highest first):

1. Clip transport and Restart on take — direct control over every video and audio clip.
2. Master limiter — protects Record, Stream, and the Master cue from clipping.
3. Recording pause/resume and bitrate controls — useful in every recording session.
4. Microphone input — adds a live voice source with only a microphone.
5. Fullscreen for Clean Output, Multiview, and Output 2 — better monitoring and output on any display.
6. Multiview audio meters — live audio levels at a glance.

All six were added:

- Clip transport: video files have Play/Pause and Restart in Control, a live position readout, and optional `restartOnTake`. Cut, Take, and T-bar commits restart a marked clip from the start; a T-bar cancelled below halfway does not restart. Audio files have Play/Pause and Restart in Control. Loop and speed edits apply to the loaded video element as well.
- Microphone input: Add Input → Microphone requests audio-only `getUserMedia` with echo cancellation, noise suppression, and auto gain control. It is an audio channel in the Mixer and is live-only, so save drops it like camera and screen inputs.
- Master limiter: optional `settings.masterLimiter` (`enabled`, `threshold` -36..0 dB, default -6) places a 20:1 DynamicsCompressor between Master and the Master meter, Record, Stream, and Master cue. Off is a hard bypass; the Mixer shows the threshold and live gain reduction. The browser run found residual compressor reduction even at neutral settings, so the engine bypasses the node directly and reports 0.0 dB while off.
- Recording pause/resume and bitrates: `RecordState` carries `paused` and `pausedAt`; the footer and Recordings dialog pause and resume one MediaRecorder file, and the timer and saved duration omit paused time. Settings adds recording bitrate (2–20 Mbps, default 6 at 720p and 10 at 1080p). The Stream dialog adds a video bitrate cap (Auto or 2–10 Mbps) applied through `RTCRtpSender.setParameters` before the offer when supported. Optional `settings.encoding` stores both.
- Fullscreen: Clean Output, Multiview, and Output 2 (in-app and pop-out windows) have Fullscreen buttons; `Esc` exits fullscreen before it closes the overlay. All pop-out windows share one fullscreen button helper.
- Microphone recovery: Undo of a removed microphone marks the restored channel offline and shows guidance to reconnect it, like camera and screen inputs.
- Default omission: Parsing and saving drop limiter and bitrate objects that match defaults, including explicit default values in hand-edited files. Changing the output format moves an unchanged recording bitrate to the new format default while keeping custom values.
- Multiview audio meters: `multiviewMeterRects` places two slim stereo bars at the bottom-right of each name plate for inputs with audio, drawn from the same smoothed levels as the Mixer.

Checks run on 2026-12-28:

- `npm run typecheck` — passed.
- `npm test` — 75 unit tests passed across 8 files. New tests cover encoding defaults (720p and 1080p), clamping, nearest-choice snapping, labels, format-change defaults and custom-value preservation; limiter defaults, clamping and default detection; multiview meter rect geometry; media time formatting; the Microphone deck filter and label; optional-field round trips, omission (including explicit default values) and clamping for Restart on take, limiter and encoding; and undo/redo of those edits.
- `npm run build` — passed.
- `npm run test:browser` — 36 browser checks passed in headless Chromium with 0 page errors and 0 console errors. The run used Playwright Chromium with extracted system libraries and fonts, a generated 48 kHz WAV as the fake microphone file (`--use-fake-device-for-media-stream --use-file-for-fake-audio-capture`), and the existing mocked WHIP endpoint. New checks cover video transport Pause/Play/Restart and the position readout, Restart on take on Cut and T-bar, recording pause/resume with a frozen timer and the Recordings dialog controls, recording and stream bitrate settings in Save, fullscreen toggles in Output 2, Multiview and Clean Output (in-app and pop-out) plus Escape exiting fullscreen first, audio clip transport in Control, Master limiter reduction at -6 dB and -24 dB and 0.0 dB after bypass, fake microphone live metering, mute/unmute and remove/undo recovery with offline guidance, and Multiview green meter pixels on the live pad with no green fill after muting.

Not verified for Release 1.2:

- Real listening on speakers or headphones, real microphone hardware, and camera or screen permission flows; the sandbox has no audio or capture devices, and the microphone check uses Chromium's fake capture device.
- A live WebRTC peer to confirm stream bitrate capping end to end, and actual MediaRecorder file bitrate or size at each setting.
- Fullscreen behaviour in Firefox and Safari, and fullscreen requested from a cross-origin embedded frame.
- A live Buildkite run of the Release 1.2 commit.

Not verified in this environment:

- Camera and screen capture permission flows (no device or user consent available in the cloud browser)
- A WHIP publish to a third-party production ingest service over the public internet
- A WHIP session on a connected WebRTC peer (reaching ON AIR and showing live bitrate); only the offer/answer, track delivery, timeout, and cancel paths were exercised
- Touch input, Firefox, and Safari behaviour, and widths other than 1024×693 and 1280×800

## 7. Open questions and limits of this record

- A live DOM/network capture of `vmix.com` with REA was not possible here due to missing Chromium system libraries and no root access. The public documentation map above is the full evidence base for competitor behavior.
- No compatibility testing was done against vMix hardware, software, presets, or NDI/RTMP/SRT endpoints.
- Feature parity is intentionally limited to what a browser can do safely and legally; the README lists those boundaries for users.

## 8. P0 continuation (2027-01-01, private branch `lumacast/p0-continuation-20270101`)

Base: public `freebuff/lumacast-studio` `1293e0adf10c9b338969a962ef9e3b75db6d4bdb` / tree `d562ef4368bc30d0940caae461e6c3fae33b5992`. The Gitea `lumacast/creator-edit-recovery-20270101` candidate `2a7bb976b57ded4d9a48d55f5eb02ccd81bdb11b` has a separate root and no merge base with this branch; it is preserved on Gitea and is not merged here. The earlier local candidates `fbe72f42`, `0e5278b`, `26625ada` and the ZIP/patch hashes were not present in any fetched GitHub or Gitea ref. See `C:\agent-sync\reports\lumacast-20270101\LINEAGE.md`.

Changes in this continuation:

- **Program audio boundary.** `effectiveFaderGain` now gives Mute priority over Solo. `isSoloEligible` and `hasEligibleSolo` count a solo only for an unmuted channel that has audio and passes Follow Program. `AudioEngine` requires an attached source entry for a solo to count, recalculates the mix when a channel detaches, and recalculates the whole mix after a channel is attached again. The mixer labels show the effective state (`SOLO`, `MUTED · SOLO`, `CLOSED BY SOLO`, `MUTED`); a channel closed by another channel's solo is no longer mislabelled as muted.
- **Recording interruption recovery.** The recorder output tracks and live camera, screen and microphone capture stream tracks bind `ended`; a MediaRecorder error or a track end flushes the encoder, keeps all collected chunks, marks the clip `INTERRUPTED`, guards against duplicate finalize, and gives every file a unique name. A second Stop click while the encoder flushes waits for the recorder's own stop event instead of finalizing early. Encoder chunks are appended to the IndexedDB `lumacast-recordings` store; a reload rebuilds an unfinished or interrupted session as a `RECOVERED` clip, and both interrupted and recovered clips keep their stored session and chunks until the user deletes the clip in Recordings (which drops the stored session too).

Managed evidence on AWS Build Box (account 214161650864, `us-east-2`):

- Job `2fadeeb3-f8fa-4f05-b3b2-de56e5e1118f` Success, commit `4a5185019c57b2591b9f688428d46dbe9b7efb8e` / tree `d35b0d67d89da7da18d125d943afa1fe7da4380e`: `npm ci`, typecheck passed, 94/94 unit tests passed (9 files), production Vite build passed.
- Jobs `77216689-d35b-4ac1-b1c2-1c0c049f7d1b` and `8c65634c-f407-4433-90b2-d4cd399eda44` Success at the same commit: `npm run test:browser` passed 36 checks with 0 page errors and 0 console errors (Playwright 1.66.1).
- Job `5be276e4-84d0-45bd-be9a-42450cb4f833` Success, commit `72542be5d5016d428d5896adb647c5828b3beeb9` / tree `18f7e620f7b40f7aa913fb49ead2bdc902012c9f`: `npm ci`, typecheck passed, 9 files / 94 tests passed, production Vite build passed, and browser smoke passed 37 checks with 0 page errors and 0 console errors (new check 37: an interrupted recording kept in browser storage is recovered across reloads and dropped on delete).

Audit pass on the first implementation found and fixed: stale solo gain after a channel is attached again, early finalize on a second Stop click, recovered clips losing their stored chunks on the first reload, ambiguous mixer labels, recovery watching only the recorder's output tracks, and the stored-session filter that dropped recovered sessions.

Not verified for this continuation:

- A browser fixture that ends a real camera, screen or microphone capture track mid-recording (unit tests cover the track-end binding and flush; the browser suite covers stored-session recovery, not a live device track ending).
- Decoded audio analysis of a recorded WebM (the suite checks meter levels and routing, not the encoded PCM).
- Real camera, microphone or screen hardware, a real WHIP peer, Firefox or Safari, and a 10-minute show run.

### Creator workflow (2027-01-02)

A synthetic creator workflow now runs end to end inside the app: import a local video, image or audio file onto the timeline; edit a clip's start, duration, trim offset and gain; preview real decoded media with captions and audio; add captions by hand or from SRT/VTT, require translation languages, run caption QA and download SRT/VTT; export the timeline in real time to WebM with a `.receipt.json`; recover an interrupted export from IndexedDB chunks with `recovered-interrupted` provenance and discard it when done.

- **Boundary.** Creator export sessions use `creator-` ids in the existing `lumacast-recordings` IndexedDB store. Program recording auto-recovery skips those ids, so the Creator panel owns creator recovery and the user sees one recovery row with explicit provenance instead of a duplicate RECOVERED Program clip.
- **Focused tests.** 19 new unit tests across `src/lib/timeline.test.ts` (6), `src/lib/captions.test.ts` (8) and `src/lib/receipts.test.ts` (5), plus 4 new browser checks (38 import/preview frames, 39 caption QA gate and export, 40 cancelled export recovery and discard, 41 seeded chunk recovery and discard). Broader suite: 12 files / 113 unit tests and 41 browser checks.
- **Managed evidence on AWS Build Box.** Job `a9a8f449-9a5e-4e3d-a9eb-42f3f35e9789` Success (attempt 1), commit `973794b77a6740a4c074a2f30aee8ea80bcf0c3c` / tree `8ea4bc481d23e0132a02c19a1588d91b2e9d93dd`: `npm ci`, typecheck passed, 12 files / 113 tests passed, production Vite build passed, Playwright passed 40 checks with 0 page errors and 0 console errors. The browser export produced 701,881 bytes at 1280x720; measured duration 3.24 s (receipt 3.24 s, drift 1.24 s), playback advanced 0.56 s, decoded audio RMS 0.1109. The interrupted-export check rebuilt the same SHA-256, downloaded it with `recovered-interrupted` provenance and removed the session and chunks on Discard.
- **Retained artifact.** `artifacts/lumacast-studio-dist-973794b.zip`, 5,981,739 bytes, SHA-256 `c83ec26dbec128861653d98420d7be22aa38b10fefd7cd64405d119d00757aea`, was copied from build lane `i-07e5a4d6230c49f9b` to `s3://habiff-build-box-214161650864-us-east-2/lumacast-artifacts/a9a8f449-9a5e-4e3d-a9eb-42f3f35e9789/lumacast-studio-dist-973794b.zip`, downloaded again from S3, and matched on size and SHA-256.
- **Iteration record.** Job `a099436c-a4a0-409f-a093-0812c80a1a21` passed the build and 113 unit tests, failed only the new browser check 38 because the MediaRecorder WebM reported an indefinite `video.duration`; job `141faaff-90e1-4e90-a39b-044861d28578` failed only the new duration assertion because real-time capture measured 3.24 s for a 2.0 s timeline. Job `029a0424-a4b5-4c1f-a36e-e9f0124faae3` passed checks 1-39 and exposed program auto-recovery claiming the seeded `creator-` session on reload; `973794b` skips `creator-` ids. The 94 existing unit tests and 37 existing browser checks passed in each of these jobs. Job `ef21e392-cd19-482d-af21-8ee78fbfed70` passed at docs commit `c511d7a` (12 files / 113 tests, 40 browser checks, 0 page/console errors) and its dist ZIP `lumacast-studio-dist-c511d7a.zip` (5,981,739 bytes, SHA-256 `f951fe4300f852fe6b1a06b394371cc0186f63889657f04f9ac6fa698809c9d9`) was retained in the same S3 prefix and matched on re-download. A follow-up audit commit fixes the gaps found in the first creator pass: one normalized timeline now feeds the UI, caption QA gate, preview and export; draft restore no longer overwrites creator edits from an opened project; export sessions store fps, clip count, cue count, caption languages and timeline duration so recovered receipts report them instead of zeroes; earlier failed-attempt banners clear when a later export succeeds or its chunks are discarded; `formatTimestamp` carries millisecond rounding into the next second; clips that share one source no longer pause the active media element; and browser check 40 now cancels a real running export with the Cancel export button instead of seeding the interrupted session, then reloads, recovers and discards it. Check 41 keeps the seeded chunk-recovery path. Final counts and retained artifact for that follow-up commit are recorded in the continuation receipts.

Not verified for the creator workflow:

- Browser coverage for overlapping multi-clip video compositing and caption rendering in a second language (timeline normalization, caption QA and SRT/VTT serialization are unit-tested).
- Real camera/microphone hardware, a real WHIP peer, Firefox or Safari, and a 10-minute show run.
- The dist ZIP is retained in private S3 and reports only; nothing was published, released or deployed.
