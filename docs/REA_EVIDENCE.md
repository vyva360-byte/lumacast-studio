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
| Add Input variety | Camera, screen capture, video file, image, audio file, solid colour, built-in graphics, scenes, demo feeds | Implemented for browser-available sources; native capture cards and NDI are out of scope |
| Inputs are organised into tabs | Filter chips (All, Live, Media, Graphics, Scenes) and a draggable deck | Implemented in a simplified form; manual tab creation and categories are not included |
| Overlays above Program | Four overlay channels with full-frame and picture-in-picture layouts, active state, and Preview-to-empty-slot assignment | Implemented |
| Audio mixer with inputs, master, meters | Web Audio mixer with per-input volume, mute, solo, stereo meters, master fader and meter, plus Follow Program (on-air-only send) | Implemented; EQ, compression, buses and headphones monitoring are not included |
| Recording and External Output | MediaRecorder Program capture with master mix and automatic download; clean full-screen Output and pop-out browser window | Implemented with browser limits |
| Streaming | WHIP over WebRTC with optional bearer token and live statistics | Implemented for WHIP-capable endpoints; RTMP/SRT/NDI need an external relay |
| Instant replay controller | Independent rolling 30-second Program buffer at 10 fps, mark in/out, presets, replay clips, queue and take live | Partially covered; simplified video-only replay, not full multi-angle replay |
| Titles and graphics | Original lower third, scoreboard, news ticker and station ident with live text editing, style and accent controls | Implemented |
| Scenes and layers | Scene builder with visual layout preview, seven layouts, editable layer order, opacity and source | Implemented |
| Chroma key and picture controls | Browser-side chroma key with tolerance, spill and backdrop choice; brightness, contrast and saturation | Implemented as original Canvas processing |
| Project save and open | JSON project files plus browser IndexedDB for imported media, with reference cleanup on load | Implemented |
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

Not verified in this environment:

- Camera and screen capture permission flows (no device or user consent available in the cloud browser)
- A WHIP publish to a third-party production ingest service over the public internet
- A WHIP session on a connected WebRTC peer (reaching ON AIR and showing live bitrate); only the offer/answer, track delivery, timeout, and cancel paths were exercised
- Touch input, Firefox, and Safari behaviour, and widths other than 1024×693 and 1280×800

## 7. Open questions and limits of this record

- A live DOM/network capture of `vmix.com` with REA was not possible here due to missing Chromium system libraries and no root access. The public documentation map above is the full evidence base for competitor behavior.
- No compatibility testing was done against vMix hardware, software, presets, or NDI/RTMP/SRT endpoints.
- Feature parity is intentionally limited to what a browser can do safely and legally; the README lists those boundaries for users.
