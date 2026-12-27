# HearBeacon

**Track:** AI for People (Health, Science & Accessibility)  
**Hackathon:** 12 Days of AI (Westwood AI Club)

HearBeacon is a local-first, privacy-preserving ambient sound radar and priority alert companion built for Deaf and Hard-of-Hearing users (and anyone wearing noise-canceling headphones or caring for young children).

## Why HearBeacon?
Most sound-captioning tools either stream continuous microphone audio to the cloud (privacy risk, fails offline) or dump every sound with equal visual weight (alert fatigue).

HearBeacon solves both:
- **Adaptive noise floor calibration:** Learns your room's baseline (AC, fan, street noise) in ~2 seconds and ignores steady background sounds.
- **Prioritized visual cues:** Separates **Life Safety** (smoke alarm, siren, glass break), **Home & Care** (doorbell, boiling kettle, baby crying), and **Social** (knock on door).
- **Emergency flash strobe takeover:** High-contrast full-screen alert for life-safety events, dismissible via click or `Esc`.
- **Quiet Digest:** Summarizes what happened while you were focused or sleeping, with tier filters and JSON export.
- **Accessibility built in:** Daylight & Bedside high-contrast dark modes, comfort letter spacing toggle, full keyboard shortcuts (`M`, `C`, `D`, `Esc`), and `prefers-reduced-motion` support.
- **100% local:** Zero audio leaves your device. No backend, no API keys, no build step required.

## Running Locally
Open `index.html` in a modern browser, or serve the folder over HTTP (recommended for microphone permissions):

```bash
python -m http.server 8080
```

Then visit `http://localhost:8080`.

## Sound Lab Demo Mode
You can test every alert immediately using the built-in **Sound lab**, which synthesizes realistic household sound signatures via Web Audio API and feeds them through the exact same FFT radar pipeline used by the live microphone. Toggle **Silent simulation** if you want visual-only testing without speaker output.

## Files
- `index.html` — Accessible semantic layout and landmarks
- `styles.css` — Daylight & Bedside design tokens, responsive grid, emergency strobe overlay
- `audio-engine.js` — Web Audio API FFT feature extractor, heuristic spectral classifier, and Sound Lab synthesizer
- `app.js` — Circular acoustic radar canvas, calibration flow, Quiet Digest log, and keyboard controls
