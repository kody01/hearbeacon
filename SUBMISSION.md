# HearBeacon — Devpost Submission Pack

## Track (required in Devpost description)
**AI for People (Health, Science & Accessibility)**

---

## Devpost Tagline
Local-first ambient sound radar that turns critical sounds into calm, prioritized visual alerts — zero audio leaves your device.

## Devpost Project Description (ready to paste)

**Track: AI for People (Health, Science & Accessibility)**

### Inspiration
Most of everyday safety and awareness assumes you can hear: a smoke alarm pulsing at 3.1 kHz, a boiling kettle, a baby crying, or someone knocking on the door. For Deaf and Hard-of-Hearing people — as well as anyone wearing noise-canceling headphones or sleeping deeply — missing a single cue can be frustrating or dangerous. Existing sound-captioning tools often stream continuous microphone audio to the cloud (raising privacy concerns and failing offline) or flood users with undifferentiated notifications that cause alert fatigue.

### What It Does
**HearBeacon** is a privacy-first, real-time ambient sound radar and priority alert companion that runs 100% locally in the browser:
- **Adaptive Noise Floor Calibration:** Samples your room's baseline (AC, fan, traffic) in ~2 seconds and only triggers when a distinct sound rises cleanly above your chosen dB margin.
- **Tiered Priority System:** Separates alerts into **Life Safety** (smoke alarm, emergency siren, glass break), **Home & Care** (doorbell, boiling kettle, baby crying), and **Social** (knock on door).
- **Visual Radar & Emergency Strobe:** Displays a live circular FFT spectrum radar, actionable guidance cards, and an optional full-screen high-contrast strobe takeover for urgent life-safety events (dismissible via click or `Esc`).
- **Quiet Digest:** Logs every detected cue with timestamps, peak frequency, and confidence — complete with tier filters, an auto-generated summary sentence, and JSON export.
- **Built-in Sound Lab:** Synthesizes realistic household sound signatures through Web Audio API so anyone can immediately test and verify every alert mode (including a **Silent simulation** option).
- **Accessibility Controls:** Daylight Desk and high-contrast Bedside dark modes, Comfort Type letter-spacing toggle, keyboard shortcuts (`M`, `C`, `D`, `Esc`), and full `prefers-reduced-motion` support.

### How We Built It
HearBeacon uses zero external APIs and zero backend servers:
- **Web Audio API** (`AnalyserNode`, `fftSize = 2048`) captures raw audio in memory without echo cancellation or auto-gain distortion.
- **Local DSP Feature Extraction** computes RMS level (dBFS), dominant frequency peak, spectral centroid, zero-crossing rate, and harmonic tonality ratio per frame.
- **Multi-frame Temporal Classifier** matches spectral profiles over consecutive frames to prevent single-click false alarms while reacting rapidly to sharp transients like glass breaks or door knocks.
- **Canvas 2D High-DPI Radar** visualizes real-time frequency bins and directional alert ripples with clean Swiss-inspired assistive hardware typography.

### Challenges We Ran Into
Tuning false-positive suppression against realistic room noise was the biggest challenge. Adding median-based baseline calibration alongside a user-adjustable SNR margin and per-class frame streaks made detection far calmer and more trustworthy.

### What's Next
- On-device **TensorFlow.js / YAMNet** neural model upgrade for even broader sound classes (microwave beep, dog bark, name called).
- Progressive Web App (PWA) install + **Web Vibration API** haptic patterns for mobile devices.
- Optional smart-home webhook (e.g. flashing Philips Hue bulbs on Life Safety alerts).

---

## 2–4 Minute Video Script (The ONLY Directly Scored Component!)

Target duration: **3:05** (sweet spot inside the 2–4 min window).

| Time | Visual on Screen | Spoken Script / Narration |
|---|---|---|
| **0:00–0:30** | Quick everyday shots or clean opening screen of HearBeacon in Daylight mode | "Imagine cooking dinner, studying with headphones on, or falling asleep — and not knowing a smoke alarm is going off, a kettle is boiling over, or someone is knocking at the door. For millions of Deaf and Hard-of-Hearing people, the world runs on audio cues without a visual backup. And existing sound apps either upload your microphone audio to the cloud or spam you with every tiny noise." |
| **0:30–1:00** | Show HearBeacon main radar screen, highlight the 3 tiers & status pill | "That's why I built **HearBeacon** — for the **AI for People** track. It's a local-first ambient sound radar that turns important sounds into calm, prioritized visual alerts, right in your browser, with zero audio ever leaving your device." |
| **1:00–1:40** | Click **Calibrate room**, adjust **Alert trigger margin** slider | "First, HearBeacon adapts to your space. With one click, it measures your room's baseline noise floor — fans, AC, traffic — and only triggers when a real sound rises above your margin. That dramatically cuts down alert fatigue." |
| **1:40–2:25** | Click **Doorbell** in Sound Lab (amber pulse + card), then **Smoke alarm** (full-screen red strobe takeover → press `Esc`), then toggle **Bedside mode** | "Watch what happens with the built-in Sound Lab. When a **doorbell** rings, you get a calm amber home cue and an action card. When a **smoke alarm** sounds at 3.1 kilohertz, HearBeacon immediately takes over with a high-contrast visual strobe and clear safety instructions — dismissible with one click or Escape. And at night, **Bedside mode** switches to a glare-free high-contrast dark display." |
| **2:25–2:55** | Scroll to **Quiet Digest**, click filters (`Safety`, `Home & care`), point to **How it works** strip | "Everything you missed while focused or sleeping is saved in your **Quiet Digest** — summarized, filterable, and exportable as JSON. Under the hood, a local Web Audio FFT pipeline extracts peak frequency, spectral centroid, zero-crossing rate, and harmonic purity directly in memory. Raw audio is never recorded or uploaded." |
| **2:55–3:15** | Closing shot on HearBeacon live radar | "Next, I plan to pair this local DSP front-end with an on-device YAMNet model, mobile haptics, and smart-bulb alerts. Because safety and everyday awareness should be accessible, private, and calm — for everyone. Thanks for watching." |

### Recording Tips
- Record at **1920×1080** in a clean maximized browser window.
- Keep **Silent simulation** *unchecked* briefly if you want judges to hear the realistic smoke alarm/doorbell tones matching the radar spikes (or turn speaker volume slightly down so your voiceover stays crisp).
- Put **Track: AI for People** in the first line of your Devpost description AND mention it in the video!
