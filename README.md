# SnapX Pro

<p align="center">
  <img src="src/assets/app-icon.png" width="96" height="96" alt="SnapX Pro icon">
</p>

<h3 align="center">Capture Everything. Miss Nothing.</h3>

<p align="center">
  A premium, local-first screenshot and screen-recording studio for Windows and macOS.<br>
  Built with Electron, vanilla ES modules, and a glass-and-gold interface that feels at home next to Discord, Windows 11, and macOS.
</p>

<p align="center"><b>New in 1.3.0</b> — a full recording studio: up to 120 fps, webcam overlay, audio mixer, system-audio capture, noise suppression, click and keystroke effects, and chapter markers.<br>
<b>1.2.1</b> — duplicate-frame protection, automatic stitched previews, and microphone recording preview fixes.</p>

---

## Why SnapX Pro

Snipping Tool gets the rectangle. SnapX Pro gets the whole workflow: capture, annotate, redact, organize, analyze, record, and share without opening five different apps. Everything is designed to be one shortcut away, with a gallery that stays fast at thousands of captures and a local-first privacy model.

- **Capture anything** — rectangle, window, full display, every monitor, freeform lasso, scrolling capture, timer, video, and GIF.
- **Edit like a pro** — crop, pen, arrows, shapes, highlights, text, blur, pixelate, magnifier, color picker, layers, undo history, watermarks, and 25%–5000% zoom.
- **Measure and sample** — a full-screen ruler with native pixel dimensions, diagonal and area, plus a system-wide color picker that copies HEX, RGB, or HSL.
- **Generate QR codes** — turn links, text, Wi-Fi credentials, and email addresses into high-contrast PNG codes without leaving the app.
- **AI when you want it** — on-device color extraction, 2× upscaling, and QR scanning work with no key. Connect an OpenAI key for OCR, summaries, code detection, sensitive-region detection, and removal planning.
- **A library, not a folder** — instant search, favorites, tags, smart collections, timeline views, previews, drag-and-drop import, and local storage in your Pictures folder.
- **Batch actions and version history** — multi-select captures to favorite, tag, export, or delete together, and roll any capture back through up to 20 archived versions.
- **Pin to screen** — float any capture above other apps, drag it anywhere, then copy, save, or close it from the hover toolbar.
- **Share without friction** — clipboard, drag-and-drop, Discord webhooks, Imgur uploads, Google Drive handoff, and instant links.
- **Make it yours** — 11 signature themes, 3 community themes, corner radius, density, motion, acrylic, and a floating capture toolbar.
- **Stay current** — built-in GitHub Releases updates with background checks, download progress, and one-click restart on installed Windows builds.

## Screenshots

| Dashboard | Capture Studio |
| --- | --- |
| ![SnapX Pro dashboard](docs/screenshots/dashboard.webp) | ![SnapX Pro capture studio](docs/screenshots/capture-studio.webp) |
| **Library** | **AI Studio** |
| ![SnapX Pro library](docs/screenshots/library.webp) | ![SnapX Pro AI Studio](docs/screenshots/ai-studio.webp) |
| **Editor** | **Themes** |
| ![SnapX Pro editor](docs/screenshots/editor.webp) | ![SnapX Pro themes](docs/screenshots/themes.webp) |

## Capture modes

| Mode | Shortcut | What it does |
| --- | --- | --- |
| Region | `Ctrl/Cmd + Shift + 1` | Pixel-precise rectangle with live dimensions, crosshair, magnifier, and arrow-key nudging. |
| Full display | `Ctrl/Cmd + Shift + 2` | Native-resolution capture of the current monitor. |
| Window | `Ctrl/Cmd + Shift + 3` | Pick any open window from a live thumbnail grid. SnapX hides itself first for a clean shot. |
| Floating toolbar | `Ctrl/Cmd + Shift + 4` | A tiny always-on-top capture bar for region, window, display, record, and GIF. |
| All displays | — | Captures every connected monitor at full resolution. |
| Scrolling | — | Pick a window, scroll it while the floating controller captures overlapping frames, then stitch one tall PNG. |
| Freeform lasso | — | Draw around any shape and capture only what is inside. |
| Delayed | — | 1, 3, 5, or 10 second countdown with a cancelable ring. |
| Video | — | Local WebM recording with 24/30/60/120 fps, quality presets, pause/resume, audio mixer, webcam overlay, effects, and chapters. |
| GIF | — | Animated GIF with 10/12/15 fps and small/medium/large presets, saved straight into the library. |

## Scrolling capture

Choose **Scrolling** in Capture Studio or search the command palette, then pick the window with the long page. SnapX hides its main window and opens a small always-on-top controller. Scroll the target window normally:

- **Auto** grabs a frame every 1.4 seconds; turn it off to capture frames manually with **Grab frame**
- Row-level overlap detection matches each frame against the previous one, so repeated layouts, sticky headers, and browser chrome do not confuse the stitch
- **Finish & stitch** writes one tall PNG to the library with `scrolling`, `long capture`, and `stitched` tags
- Backward or duplicate scrolls are skipped instead of being appended
- The controller stops at 30 frames or 20,000 px and warns before either limit
- Stitched captures open in the preview automatically when they finish

## Recording studio

The recorder captures a display locally as WebM or GIF:

- **Pause/resume** with the on-screen button or `P`; the timer and saved duration only count active time
- **Video quality**: High (12 Mbps), Balanced (7 Mbps), or Compact (3.5 Mbps)
- **Frame rate**: 24, 30, 60, or 120 fps for video (actual rate depends on display and hardware); 10, 12, or 15 fps for GIF
- **GIF size and palette**: Large 1080 px / 256 colors, Medium 760 px / 128 colors, Small 480 px / 64 colors
- **Audio mixer**: microphone and system audio captured as separate channels with independent 0–200% gain, live level meters, and a mixed output track
- **System audio**: loopback capture on Windows and macOS 14.2+ when the display provides it, with a clear fallback if it does not
- **Noise suppression**: microphone cleanup toggle, remembered between sessions
- **Webcam overlay**: circle or rounded bubble, four corners, adjustable size, mirror, and camera picker; composited locally into the recording
- **Click effects**: a ripple appears wherever you click while recording
- **Keystroke display**: on-screen key pills for shortcuts and typing; bare modifier keys are skipped
- **Chapters**: add named markers with the button, the `C` shortcut, or the chapter field; they are saved beside the video as `*.chapters.json` and shown in the result card with a copy-list action
- Recordings are written directly to `Videos/SnapX Pro`; GIFs are saved into the library

Click and keystroke capture uses a local global input hook only while recording and only when those effects are enabled. It requires Accessibility permission on macOS; Windows works without an extra prompt. Nothing is uploaded.

**Virtual camera:** a real camera device requires a signed Windows media-source driver or a notarized macOS Camera Extension. SnapX does not install system drivers, so the virtual-camera row is explicitly marked as unavailable; share your screen or window in Zoom, Meet, or Teams instead. This is not faked in the UI.

## Pro tools

Open **Capture Studio → Pro tools** or press `Ctrl/Cmd + K` and search for any tool:

- **Screen ruler** — drag over any part of the screen to measure width, height, diagonal, area, and position at native pixel resolution. The full measurement is copied to your clipboard automatically.
- **Color picker** — hover the frozen desktop frame to sample any pixel, then click to copy its HEX value. RGB, HSL, and a recent-colors palette are available in the result card.
- **QR generator** — link, Wi-Fi, email, and plain-text templates with adjustable size, error correction, and colors. Download the PNG, copy it to the clipboard, or save it straight to the library. All codes are generated locally.

The ruler and picker reuse the capture overlay, so they work across every monitor without a separate window or permission prompt.

## Editor

The canvas editor is built for real work, not demos:

- Crop, pen, arrow, line, rectangle, ellipse, and highlight tools
- Blur and pixelate with adjustable strength and block size
- Text annotations with size, color, and font controls
- Magnifier callouts for zoomed details
- Eyedropper color picker with hex/rgb copy
- Layer list with visibility toggles, selection, and deletion
- Full undo/redo history, watermarking, and PNG export
- Zoom from 25% to 5000%, fit-to-screen, and 1:1 pixel inspection

## AI Studio

SnapX Pro separates **on-device tools** from **optional cloud AI**:

| Tool | Runs locally | Notes |
| --- | --- | --- |
| Color palette | Yes | Extracts real colors from the selected pixels. |
| Smart upscale | Yes | 2× high-quality resampling, saveable to the library. |
| QR scanner | Yes | Uses jsQR locally; no image leaves the device. |
| OCR | With OpenAI key | Without a key, a clearly labeled sample result is shown. |
| Screenshot summary | With OpenAI key | Without a key, a clearly labeled sample result is shown. |
| Code detection | With OpenAI key | Extracts code and an explanation. |
| Sensitive-region detection | With OpenAI key | Returns regions for local pixel blur. |
| Object removal | With OpenAI key | Generates a removal plan. Generative fill is on the roadmap. |

API keys are stored with Electron `safeStorage` and never exposed to the renderer. Sample results are always labeled **Demo**; they are never presented as analysis of your capture.

## Library and themes

- Search across titles, tags, sources, and capture types
- Smart collections for favorites, design, code, gaming, and long captures
- Tag editing, favorite toggles, rename-free simplicity, and instant previews
- Multi-select mode with one-click select all, batch favorite, add/remove tags, export to a folder, and delete
- Drag-and-drop import from Explorer/Finder
- Timeline-aware sorting and list/grid views
- 11 signature themes plus 3 community editions, with live preview cards
- Local vault count and storage meter

Sample captures ship with the app so the gallery never looks empty. Every sample card and preview is labeled **Sample capture**, and samples stay read-only in batch actions.

## Version history

Every capture can keep up to **20 archived versions**:

- **Editor → Update** saves your edit over the current capture and archives the previous image first
- **Preview → Version history** or the editor's history button lists every saved version with thumbnail, dimensions, size, and time
- Selecting a version shows a full preview, lets you reveal the file in Explorer/Finder, or restore it
- Restoring also archives the current image as **Before restore**, so switching back is always possible
- Deleting a capture, clearing the library, or trimming old versions removes the associated files

## Pin to screen

Open any capture and press **Pin** to float it above other windows. Drag from anywhere on the image; hover for **Copy**, **Save**, and **Close** (or press `Esc`). Pinned samples keep their sample badge and disable copy/save.

## Sharing

- Copy any capture to the clipboard as an image
- Drag captures out to Discord, Slack, Figma, or any app that accepts files
- Discord: paste a webhook URL in Settings → AI & integrations
- Imgur: add a client ID in Settings → AI & integrations
- Google Drive: saves a local copy and opens Drive for a manual upload (direct OAuth upload is on the roadmap)
- Instant links: copy the local `snapx://` capture path

## Getting started

### Requirements

- Node.js 20 or newer
- Windows 10/11 or macOS 12+
- For macOS screen capture, grant **Screen Recording** permission in System Settings → Privacy & Security

### Run locally

```bash
npm install
npm run dev
```

If your environment blocks npm lifecycle scripts, install Electron manually or run:

```bash
npm rebuild electron
```

### Build installers

```bash
npm run dist:win   # NSIS installer + portable EXE
npm run dist:mac   # DMG + ZIP for arm64 and x64
```

Artifacts are written to `release/`.

### Validate the source

```bash
npm run check
```

## Keyboard shortcuts

| Action | Default |
| --- | --- |
| Region capture | `Ctrl/Cmd + Shift + 1` |
| Full display | `Ctrl/Cmd + Shift + 2` |
| Window capture | `Ctrl/Cmd + Shift + 3` |
| Floating toolbar | `Ctrl/Cmd + Shift + 4` |
| Command palette | `Ctrl/Cmd + K` |
| Cancel overlay | `Esc` |
| Confirm capture | `Enter` |

Shortcuts can be remapped in Settings → Shortcuts.

## Data and privacy

SnapX Pro is local-first by default:

- Captures are stored in `Pictures/SnapX Pro`
- Recordings are stored in `Videos/SnapX Pro`
- Gallery metadata, settings, and secrets live in Electron's per-user `userData` folder
- No telemetry, no analytics, no background uploads
- Cloud AI only runs when you explicitly connect an OpenAI key
- Discord/Imgur sharing only runs when you configure credentials and press Share

The renderer is sandboxed with `contextIsolation`, no Node integration, a strict CSP, and a narrow preload bridge. Capture images are served through a custom `snapx://` protocol with path traversal protection.

## Architecture

```
electron/
  main.js          Main process, windows, IPC, capture, gallery, AI, sharing, tray
  preload.js       Narrow renderer bridge
  pin-preload.js   Bridge for floating pinned captures
  overlay.html/js  Full-screen capture overlay with crosshair, magnifier, lasso
  overlay.js       Ruler, picker, and overlay behavior
  toolbar.html/js  Floating always-on-top capture bar
  scroll.html/js   Scrolling-capture controller and stitcher
  scroll-preload.js Bridge for the scrolling controller
src/
  index.html       App shell, CSP, titlebar, sidebar, overlays
  pin.html         Floating pinned capture window
  styles.css       Design system, themes, layouts, responsive rules
  pin.css          Pinned capture styling
  js/
    app.js         Boot, routing, command palette, activity, drag/drop
    state.js       Normalized settings and capture state
    capture.js     Capture flows and result modals
    tools.js       Screen ruler, color picker, and QR generator UI
    versions.js    Per-capture version history
    recorder.js    WebM and GIF recording, audio mixer, overlays, chapters
    preview.js     Gallery preview modal
    pin.js         Pinned capture controls
    editor.js      Canvas editor
    themes.js      11 signature + 3 community themes
    data.js        Modes, tools, sample captures, demo AI results
    views/         Dashboard, gallery, capture, studio, themes, settings
```

## Updates

Installed Windows builds check GitHub Releases on launch and every six hours, then surface new versions in **Settings → About**. You can check manually, download in the background with live progress, and restart straight into the new version. The checksum published in `latest.yml` is verified before an installer runs.

- **Installed Windows builds** — full auto-update support.
- **Portable Windows builds** — no silent updates; the About card links to the latest portable download.
- **macOS builds** — the current DMGs are unsigned, so macOS cannot install updates silently. The About card explains this and links to GitHub Releases. Add Developer ID signing and notarization to enable in-app macOS updates later.

Release builds generate `latest.yml`, `latest-mac.yml`, and blockmaps. The release workflow attaches them alongside the installers; without those files the updater reports that no update metadata exists yet.

## CI builds

`.github/workflows/build.yml` builds Windows installers on `windows-latest` and macOS DMGs/ZIPs on `macos-latest` for every push, pull request, tag, or manual dispatch. Artifacts are uploaded to the workflow run, and pushing a `v*` tag publishes a GitHub Release with every installer, update manifest, and blockmap attached.

macOS builds are unsigned by default. For distribution, add an Apple Developer ID certificate and notarization secrets, then set `CSC_IDENTITY_AUTO_DISCOVERY` and `APPLE_ID`/`APPLE_APP_SPECIFIC_PASSWORD` in the workflow.

## Roadmap

- Direct Google Drive OAuth upload
- Encrypted cloud sync across devices
- Generative object removal
- Plugin system and theme marketplace downloads
- Game-capture profiles
- Signed/notarized release pipeline
- Virtual camera output (requires a signed system camera driver)

## License

MIT © 2026 SnapX Labs
