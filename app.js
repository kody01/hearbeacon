import { AudioEngine } from "./audio-engine.js";

const STORAGE_KEY = "hearbeacon.events.v1";
const PREFS_KEY = "hearbeacon.prefs.v1";

const engine = new AudioEngine();

// DOM references
const canvas = document.getElementById("radar-canvas");
const ctx = canvas.getContext("2d");

const statusPill = document.getElementById("status-pill");
const statusText = document.getElementById("status-text");
const radarPanel = document.getElementById("radar-panel");
const activeCard = document.getElementById("active-card");

const readoutDb = document.getElementById("readout-db");
const readoutState = document.getElementById("readout-state");
const readoutFreq = document.getElementById("readout-freq");

const activeTier = document.getElementById("active-tier");
const activeConfidence = document.getElementById("active-confidence");
const activeTitle = document.getElementById("active-title");
const activeAction = document.getElementById("active-action");
const metricFreq = document.getElementById("metric-freq");
const metricSnr = document.getElementById("metric-snr");
const metricTime = document.getElementById("metric-time");

const micBtn = document.getElementById("mic-btn");
const calibrateBtn = document.getElementById("calibrate-btn");
const calibrationBanner = document.getElementById("calibration-banner");
const calibrationFill = document.getElementById("calibration-fill");
const calibrationProgress = document.getElementById("calibration-progress");

const themeToggle = document.getElementById("theme-toggle");
const spacingToggle = document.getElementById("spacing-toggle");
const strobeToggle = document.getElementById("strobe-toggle");

const sensitivitySlider = document.getElementById("sensitivity-slider");
const sensitivityValue = document.getElementById("sensitivity-value");
const muteSynthCheckbox = document.getElementById("mute-synth-audio");

const scenarioList = document.getElementById("scenario-list");
const eventList = document.getElementById("event-list");
const digestSummary = document.getElementById("digest-summary");
const exportBtn = document.getElementById("export-btn");
const clearLogBtn = document.getElementById("clear-log-btn");
const filterChips = Array.from(document.querySelectorAll(".filter-chip"));

const alertStrobe = document.getElementById("alert-strobe");
const strobeTier = document.getElementById("strobe-tier");
const strobeTitle = document.getElementById("strobe-title");
const strobeAction = document.getElementById("strobe-action");
const strobeConfidence = document.getElementById("strobe-confidence");
const strobeFreq = document.getElementById("strobe-freq");
const strobeTime = document.getElementById("strobe-time");
const dismissStrobeBtn = document.getElementById("dismiss-strobe-btn");

// State
let events = loadEvents();
let prefs = loadPrefs();
let currentFilter = "all";
let currentTier = "calm";
let pulseEnergy = 0;
let sweepAngle = -Math.PI / 2;
let activeEventResetTimer = null;
let isCalibrating = false;
let calibrationSamples = [];
let calibrationStart = 0;
let lastFocusedBeforeStrobe = null;

// Apply saved preferences
applyPrefs();
renderEvents();
updateBaselineReadout();

function loadEvents() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveEvents() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(0, 80)));
  } catch {
    // ignore storage quota errors
  }
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw
      ? JSON.parse(raw)
      : { theme: "daylight", comfort: false, strobe: true, margin: 14, silentSim: false };
  } catch {
    return { theme: "daylight", comfort: false, strobe: true, margin: 14, silentSim: false };
  }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function applyPrefs() {
  const isBedside = prefs.theme === "bedside";
  document.documentElement.dataset.theme = isBedside ? "bedside" : "";
  themeToggle.setAttribute("aria-pressed", String(isBedside));
  themeToggle.textContent = isBedside ? "Daylight mode" : "Bedside mode";

  document.documentElement.dataset.comfort = prefs.comfort ? "on" : "";
  spacingToggle.setAttribute("aria-pressed", String(Boolean(prefs.comfort)));

  strobeToggle.setAttribute("aria-pressed", String(Boolean(prefs.strobe)));
  strobeToggle.textContent = prefs.strobe ? "Flash alerts: On" : "Flash alerts: Off";

  engine.sensitivityMargin = Number(prefs.margin) || 14;
  sensitivitySlider.value = String(engine.sensitivityMargin);
  sensitivityValue.textContent = `+${engine.sensitivityMargin} dB`;

  muteSynthCheckbox.checked = Boolean(prefs.silentSim);
}

function updateBaselineReadout() {
  readoutFreq.textContent = `Baseline: ${Math.round(engine.baselineDb)} dB`;
}

function setStatus(state, text) {
  statusPill.dataset.state = state;
  statusText.textContent = text;
}

function formatClock(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function getTierColor(tier) {
  const styles = getComputedStyle(document.documentElement);
  if (tier === "urgent") return styles.getPropertyValue("--tier-urgent").trim();
  if (tier === "daily") return styles.getPropertyValue("--tier-daily").trim();
  if (tier === "social") return styles.getPropertyValue("--tier-social").trim();
  return styles.getPropertyValue("--tier-calm").trim();
}

function handleDetectedEvent(evt) {
  const timestamp = Date.now();
  const record = {
    id: `${timestamp}-${Math.random().toString(16).slice(2, 6)}`,
    timestamp,
    label: evt.label,
    tier: evt.tier,
    tierLabel: evt.tierLabel,
    action: evt.action,
    peakFreq: evt.peakFreq,
    snr: evt.snr,
    confidence: evt.confidence,
    source: evt.source,
  };

  events.unshift(record);
  if (events.length > 80) events.length = 80;
  saveEvents();
  renderEvents();

  // Visual updates on the main instrument
  currentTier = record.tier;
  pulseEnergy = 1;
  radarPanel.dataset.tier = record.tier;
  activeCard.dataset.tier = record.tier;

  activeTier.textContent = record.tierLabel;
  activeConfidence.textContent = `${record.confidence}% · ${record.source}`;
  activeTitle.textContent = record.label;
  activeAction.textContent = record.action;
  metricFreq.textContent = `${record.peakFreq.toLocaleString()} Hz`;
  metricSnr.textContent = `+${record.snr} dB`;
  metricTime.textContent = formatClock(record.timestamp);

  readoutState.textContent = record.label;

  if (record.tier === "urgent") {
    setStatus("alert", `Alert — ${record.label}`);
    if (prefs.strobe) {
      openStrobe(record);
    }
  } else if (record.tier === "daily") {
    setStatus("daily", `Home cue — ${record.label}`);
  } else {
    setStatus("listening", `Social cue — ${record.label}`);
  }

  // Soft auto-return to monitoring state after 9 seconds
  if (activeEventResetTimer) window.clearTimeout(activeEventResetTimer);
  activeEventResetTimer = window.setTimeout(() => {
    currentTier = "calm";
    radarPanel.dataset.tier = "calm";
    activeCard.dataset.tier = "calm";
    activeTier.textContent = "Monitoring";
    setStatus(
      engine.isMicActive ? "listening" : "idle",
      engine.isMicActive ? "Listening locally" : "Standby — Ready"
    );
  }, 9000);
}

function openStrobe(record) {
  lastFocusedBeforeStrobe = document.activeElement;
  strobeTier.textContent = record.tierLabel;
  strobeTitle.textContent = `${record.label} detected`;
  strobeAction.textContent = record.action;
  strobeConfidence.textContent = `${record.confidence}% confidence`;
  strobeFreq.textContent = `${record.peakFreq.toLocaleString()} Hz`;
  strobeTime.textContent = formatClock(record.timestamp);
  alertStrobe.hidden = false;
  dismissStrobeBtn.focus();
}

function closeStrobe() {
  if (alertStrobe.hidden) return;
  alertStrobe.hidden = true;
  if (lastFocusedBeforeStrobe && typeof lastFocusedBeforeStrobe.focus === "function") {
    lastFocusedBeforeStrobe.focus();
  }
}

function buildDigestSummary(list) {
  if (list.length === 0) {
    return "No sounds logged yet. Your room has been quiet.";
  }
  const urgentCount = list.filter((e) => e.tier === "urgent").length;
  const dailyCount = list.filter((e) => e.tier === "daily").length;
  const socialCount = list.filter((e) => e.tier === "social").length;

  const parts = [];
  if (urgentCount > 0) parts.push(`${urgentCount} safety ${urgentCount === 1 ? "alert" : "alerts"}`);
  if (dailyCount > 0) parts.push(`${dailyCount} home/care ${dailyCount === 1 ? "cue" : "cues"}`);
  if (socialCount > 0) parts.push(`${socialCount} social ${socialCount === 1 ? "cue" : "cues"}`);

  const latest = list[0];
  const eventWord = list.length === 1 ? "event" : "events";
  return `Logged ${list.length} ${eventWord} (${parts.join(", ")}). Most recent: ${latest.label} at ${formatClock(latest.timestamp)}.`;
}

function renderEvents() {
  digestSummary.textContent = buildDigestSummary(events);
  const filtered =
    currentFilter === "all" ? events : events.filter((evt) => evt.tier === currentFilter);

  eventList.innerHTML = "";
  if (filtered.length === 0) {
    const empty = document.createElement("li");
    empty.className = "event-empty";
    empty.textContent =
      events.length === 0
        ? "Trigger a scenario in the Sound lab or enable the microphone to start building your timeline."
        : "No events match this filter yet.";
    eventList.appendChild(empty);
    return;
  }

  for (const evt of filtered) {
    const li = document.createElement("li");
    li.className = "event-item";

    const time = document.createElement("span");
    time.className = "event-time";
    time.textContent = formatClock(evt.timestamp);

    const dot = document.createElement("span");
    dot.className = `event-dot ${evt.tier}`;
    dot.setAttribute("aria-hidden", "true");

    const body = document.createElement("div");
    body.className = "event-body";
    const strong = document.createElement("strong");
    strong.textContent = evt.label;
    const desc = document.createElement("span");
    desc.textContent = evt.action;
    body.append(strong, desc);

    const meta = document.createElement("div");
    meta.className = "event-meta";
    meta.textContent = `${evt.peakFreq.toLocaleString()} Hz · ${evt.confidence}% · ${evt.source}`;

    li.append(time, dot, body, meta);
    eventList.appendChild(li);
  }
}

// Calibration flow
async function startCalibration() {
  if (isCalibrating) return;

  if (!engine.isMicActive) {
    // Allow quick room baseline calibration even before mic is on by offering mic start
    try {
      await engine.startMic();
      micBtn.setAttribute("aria-pressed", "true");
      micBtn.textContent = "Stop microphone";
    } catch {
      // Fallback: gently reset simulated baseline if mic is unavailable
      engine.baselineDb = -52;
      updateBaselineReadout();
      setStatus("idle", "Microphone unavailable — default baseline set");
      return;
    }
  }

  isCalibrating = true;
  calibrationSamples = [];
  calibrationStart = performance.now();
  calibrationBanner.hidden = false;
  calibrationFill.style.width = "0%";
  calibrationProgress.setAttribute("aria-valuenow", "0");
  setStatus("listening", "Calibrating room noise floor…");
}

// Mic toggle
async function toggleMic() {
  if (engine.isMicActive) {
    engine.stopMic();
    micBtn.setAttribute("aria-pressed", "false");
    micBtn.textContent = "Start microphone";
    setStatus("idle", "Standby — Ready");
    readoutState.textContent = "Quiet room";
    return;
  }

  try {
    await engine.startMic();
    micBtn.setAttribute("aria-pressed", "true");
    micBtn.textContent = "Stop microphone";
    setStatus("listening", "Listening locally");
    readoutState.textContent = "Listening";
  } catch (err) {
    console.warn("Microphone error:", err);
    setStatus("idle", "Mic permission blocked — use Sound lab");
    activeTitle.textContent = "Microphone access unavailable";
    activeAction.textContent =
      "Allow microphone access in your browser to monitor live room sounds, or test all alerts right away using the Sound lab.";
  }
}

// Circular acoustic radar rendering
function resizeCanvasIfNeeded() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(200, Math.round(rect.width * dpr));
  const h = Math.max(200, Math.round(rect.height * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function drawRadar(frame) {
  resizeCanvasIfNeeded();
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(w, h) * 0.46;
  const innerR = maxR * 0.56;

  ctx.clearRect(0, 0, w, h);

  const rootStyles = getComputedStyle(document.documentElement);
  const borderCol = rootStyles.getPropertyValue("--border").trim();
  const accent = getTierColor(currentTier);

  // Subtle concentric rings
  ctx.lineWidth = Math.max(1, w * 0.003);
  ctx.strokeStyle = borderCol;
  for (const ratio of [0.56, 0.74, 0.92]) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * ratio, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Slow radar sweep arc while active
  if (engine.isMicActive || engine.isSimulating) {
    sweepAngle = (sweepAngle + 0.024) % (Math.PI * 2);
    ctx.beginPath();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = Math.max(2, w * 0.008);
    ctx.arc(cx, cy, maxR * 0.92, sweepAngle - 0.55, sweepAngle);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Alert ripple pulse
  if (pulseEnergy > 0.01) {
    const r = innerR + (1 - pulseEnergy) * (maxR - innerR + w * 0.05);
    ctx.beginPath();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = pulseEnergy * 0.7;
    ctx.lineWidth = Math.max(2, w * 0.012);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    pulseEnergy *= 0.95;
  }

  // Radial FFT bars
  const barCount = 64;
  const bins = frame.bins;
  const hasSignal = Boolean(bins && (engine.isMicActive || engine.isSimulating));
  ctx.strokeStyle = accent;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2.5, (Math.PI * 2 * innerR) / (barCount * 2.15));

  for (let i = 0; i < barCount; i++) {
    const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
    let mag = 0.06;

    if (hasSignal) {
      // Map bars across low-to-mid-high audible spectrum (bins 2..360)
      const binIndex = Math.floor(2 + Math.pow(i / barCount, 1.35) * 340);
      mag = Math.max(0.06, bins[Math.min(binIndex, bins.length - 1)] / 255);
    }

    const len = mag * (maxR - innerR) * 0.95;
    const x1 = cx + Math.cos(angle) * (innerR + 2);
    const y1 = cy + Math.sin(angle) * (innerR + 2);
    const x2 = cx + Math.cos(angle) * (innerR + 2 + len);
    const y2 = cy + Math.sin(angle) * (innerR + 2 + len);

    ctx.globalAlpha = hasSignal ? 0.35 + mag * 0.65 : 0.22;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// Main animation loop
function tick(now) {
  const frame = engine.getFrame();

  if (engine.isMicActive || engine.isSimulating) {
    readoutDb.textContent = frame.db <= -88 ? "— dB" : `${Math.round(frame.db)} dB`;
  } else {
    readoutDb.textContent = "— dB";
  }

  // Handle ambient calibration window (2.2s)
  if (isCalibrating) {
    const elapsed = now - calibrationStart;
    const pct = Math.min(100, Math.round((elapsed / 2200) * 100));
    calibrationFill.style.width = `${pct}%`;
    calibrationProgress.setAttribute("aria-valuenow", String(pct));
    if (frame.db > -92) calibrationSamples.push(frame.db);

    if (elapsed >= 2200) {
      isCalibrating = false;
      calibrationBanner.hidden = true;
      if (calibrationSamples.length > 0) {
        const sorted = [...calibrationSamples].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length * 0.55)];
        engine.baselineDb = Math.max(-75, Math.min(-24, median));
      }
      updateBaselineReadout();
      setStatus("listening", `Calibrated — baseline ${Math.round(engine.baselineDb)} dB`);
    }
  } else {
    const detected = engine.classifyLive(frame, now);
    if (detected) {
      handleDetectedEvent(detected);
    }
  }

  drawRadar(frame);
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);

// Event listeners
micBtn.addEventListener("click", toggleMic);
calibrateBtn.addEventListener("click", startCalibration);

themeToggle.addEventListener("click", () => {
  prefs.theme = prefs.theme === "bedside" ? "daylight" : "bedside";
  applyPrefs();
  savePrefs();
});

spacingToggle.addEventListener("click", () => {
  prefs.comfort = !prefs.comfort;
  applyPrefs();
  savePrefs();
});

strobeToggle.addEventListener("click", () => {
  prefs.strobe = !prefs.strobe;
  applyPrefs();
  savePrefs();
});

sensitivitySlider.addEventListener("input", () => {
  const val = Number(sensitivitySlider.value);
  prefs.margin = val;
  engine.sensitivityMargin = val;
  sensitivityValue.textContent = `+${val} dB`;
  savePrefs();
});

muteSynthCheckbox.addEventListener("change", () => {
  prefs.silentSim = muteSynthCheckbox.checked;
  savePrefs();
});

scenarioList.addEventListener("click", async (event) => {
  const btn = event.target.closest("[data-scenario]");
  if (!btn) return;
  const id = btn.dataset.scenario;
  const result = await engine.simulateScenario(id, { silent: prefs.silentSim });
  if (result) {
    handleDetectedEvent(result);
  }
});

filterChips.forEach((chip) => {
  chip.addEventListener("click", () => {
    currentFilter = chip.dataset.filter;
    filterChips.forEach((c) => {
      const isSelected = c === chip;
      c.classList.toggle("active", isSelected);
      c.setAttribute("aria-selected", String(isSelected));
    });
    renderEvents();
  });
});

exportBtn.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ app: "HearBeacon", exportedAt: new Date().toISOString(), events }, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `hearbeacon-digest-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
});

clearLogBtn.addEventListener("click", () => {
  events = [];
  saveEvents();
  renderEvents();
});

dismissStrobeBtn.addEventListener("click", closeStrobe);

window.addEventListener("keydown", (event) => {
  const tag = event.target && event.target.tagName;
  if (event.key === "Escape") {
    closeStrobe();
    return;
  }
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  const key = event.key.toLowerCase();
  if (key === "m") toggleMic();
  if (key === "c") startCalibration();
  if (key === "d") {
    prefs.theme = prefs.theme === "bedside" ? "daylight" : "bedside";
    applyPrefs();
    savePrefs();
  }
});
