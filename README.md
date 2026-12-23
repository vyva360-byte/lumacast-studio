# LumaCast Studio

A clean-room, browser-native live production and streaming studio. LumaCast recreates the **workflow** of a professional video switcher with original code, UI, and demo assets. It does not copy vMix code, branding, or assets and is not affiliated with StudioCoast or vMix.

## What works

- Preview and Program monitors with Cut, Take, Fade to Black, 13 transition effects, duration control, and manual T-bar.
- Camera, screen, video, image, audio, colour, demo feeds, titles, scenes, and replay inputs.
- Multi-layer scene composition with full-screen, picture-in-picture, split-screen, and lower-third presets.
- Chroma key with tolerance, spill suppression, and virtual backgrounds.
- Four overlay channels with independent input assignment.
- Audio mixer with per-input volume, mute, solo, stereo meters, master fader, and Follow Program.
- 30-second replay buffer with clip capture and replay-input insertion.
- Program recording to WebM, clean Program output in a pop-out window, and WHIP streaming with connection state and timeout handling.
- Project save/open as `.lumacast.json`. Imported media is stored in browser IndexedDB; live-only camera, screen, and replay inputs are excluded from saved projects.
- Keyboard shortcuts, undo/redo, drag-and-drop media, responsive studio layout.

## Quick start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Verification

```bash
npm run typecheck
npm test
npm run build
```

## Browser and platform limits

- Use a current Chromium browser for the widest codec and capture support. Camera and screen capture require `http://localhost` or HTTPS.
- WHIP needs an ingest endpoint with CORS enabled and a reachable WebRTC path. STUN is configured; TURN is not bundled.
- WebM is the recording/replay container. MP4, NDI, SDI, SRT, RTMP, capture cards, ISO recording, multi-bitrate streaming, and native vMix-style outputs are outside this browser implementation.
- Live camera/screen permissions and a real WHIP peer must be tested on the target machine and network.
- This is a compact browser production tool, not a full vMix replacement.

## REA and clean-room scope

The reference application is **vMix** at <https://www.vmix.com/>. Public pages, the public feature list, and the public user guide were used to map general capabilities. This project is an original implementation of those general workflows. It does not contain vMix source code or private implementation details.

See `docs/REA_EVIDENCE.md` for the capability map and verification boundary.
