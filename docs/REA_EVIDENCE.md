# REA Evidence and Scope

## Reference

- Product: vMix live production software
- Public site: <https://www.vmix.com/>
- Public feature page: <https://www.vmix.com/software/features.aspx>
- Public user guide: <https://www.vmix.com/help/>
- Reference date: 2026-12-23

Only public documentation was used. No vMix binary, private source, account, license, or proprietary asset was copied.

## Observed vMix capability surface

Public documentation describes camera and capture inputs, NDI, video/audio files, playlists, instant replay, video calls, Zoom, browser inputs, 13 transition effects, stingers, titles, desktop capture, audio mixing, video effects, layers/multiview, 8 overlay channels, web control, colour correction, SRT, telestration, recording, streaming, and external outputs.

## LumaCast implementation map

| vMix capability | LumaCast browser implementation | Status |
| --- | --- | --- |
| Preview / Program switching | Dual canvas monitors, Cut, Take | Implemented |
| 13 transitions | 13 canvas transition renderers plus T-bar | Implemented |
| Fade to Black | Program-level black overlay | Implemented |
| Inputs | Camera, screen, video, image, audio, colour, demo, title, scene, replay | Implemented |
| Layers / Multiview | Scene layers with full, PiP, split, lower-third presets | Implemented |
| Overlay channels | Four overlay channels with independent assignment | Implemented |
| Chroma key | Canvas keying, tolerance, spill, virtual backgrounds | Implemented |
| Titles | Lower third, scoreboard, ticker, corner ident with live text | Implemented |
| Audio mixer | Volume, mute, solo, stereo meters, master, Follow Program | Implemented |
| Instant replay | 30-second rolling buffer, clip capture, replay input | Implemented |
| Recording | WebM Program recording | Implemented |
| Streaming | WHIP offer/answer with timeout and disconnect handling | Implemented |
| Clean output | Program-only pop-out browser window | Implemented |
| Project persistence | `.lumacast.json` plus IndexedDB media | Implemented |
| Shortcuts | Global keyboard shortcuts, fader-safe, filter-aware number keys | Implemented |
| NDI / SRT / RTMP / SDI / capture cards | Not available in this browser app | Excluded |
| vMix Call / Zoom / Social / native PTZ | Out of scope | Excluded |
| Stinger transitions, VST, ISO, native external outputs | Out of scope | Excluded |

## Verification boundary

- Build, type-check, and unit tests run on the AWS Build Box (lane `i-0886d950c729f2bad`, `us-east-2`).
- Verified at commit `5ac55e6`: typecheck passed, 17 unit tests passed, and the production Vite build passed.
- The production bundle was exercised in headless Chromium with a 26-check smoke suite covering canvas pixels, Cut/Take, Wipe transition, T-bar, animated fade to black, scene compositing, title and audio controls, WebM recording download, replay capture/insertion, project save/reopen, clean output with video/audio tracks, and WHIP validation/failure/timeout behavior. All checks passed.
- Camera/screen permission flows, a successful real WHIP peer connection, Firefox/Safari, touch input, and long-duration resource use remain unverified.
- Replay clips buffer Program video only; historical audio is not claimed. Program recording and clean output include Program audio.
- GitHub Actions runs currently fail before executing steps (account-level runner/billing issue); the AWS Build Box is the authoritative verification path.
- No claim is made of native vMix feature parity or of copying vMix internals.
