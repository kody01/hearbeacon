/**
 * HearBeacon local audio DSP engine & Sound Lab synthesizer.
 * Zero audio leaves the browser. All analysis uses Web Audio API FFT buffers.
 */

export const SOUND_PROFILES = {
  smoke_alarm: {
    id: "smoke_alarm",
    label: "Smoke alarm",
    tier: "urgent",
    tierLabel: "Life safety alert",
    action: "Check your surroundings for smoke or heat immediately and follow your exit plan.",
    freqHint: 3120,
    confidenceBase: 96,
  },
  siren: {
    id: "siren",
    label: "Emergency siren",
    tier: "urgent",
    tierLabel: "Life safety alert",
    action: "An emergency vehicle or outdoor warning siren is nearby. Pause audio and check visually.",
    freqHint: 1180,
    confidenceBase: 92,
  },
  glass_break: {
    id: "glass_break",
    label: "Glass break",
    tier: "urgent",
    tierLabel: "Life safety alert",
    action: "Sharp high-frequency shatter detected. Check windows, doors, and floor hazards safely.",
    freqHint: 4850,
    confidenceBase: 89,
  },
  doorbell: {
    id: "doorbell",
    label: "Doorbell",
    tier: "daily",
    tierLabel: "Home cue",
    action: "Someone is ringing at your entrance.",
    freqHint: 659,
    confidenceBase: 94,
  },
  kettle: {
    id: "kettle",
    label: "Boiling kettle",
    tier: "daily",
    tierLabel: "Home cue",
    action: "High sustained whistle detected in the kitchen. Turn off the stove or kettle.",
    freqHint: 2460,
    confidenceBase: 91,
  },
  baby_cry: {
    id: "baby_cry",
    label: "Baby crying",
    tier: "daily",
    tierLabel: "Care cue",
    action: "Rhythmic crying pattern detected. Check on the nursery or child.",
    freqHint: 540,
    confidenceBase: 87,
  },
  door_knock: {
    id: "door_knock",
    label: "Knock on door",
    tier: "social",
    tierLabel: "Social cue",
    action: "Three rhythmic knocks detected. Someone may be waiting at your door.",
    freqHint: 195,
    confidenceBase: 86,
  },
};

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.micStream = null;
    this.micSource = null;
    this.freqData = null;
    this.timeData = null;
    this.isMicActive = false;
    this.isSimulating = false;
    this.simTimer = null;
    this.activeSimId = null;

    this.baselineDb = -52;
    this.sensitivityMargin = 14;
    this.lastTriggerAt = 0;
    this.hitStreak = new Map();
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.72;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
    }
    if (this.ctx.state === "suspended") {
      return this.ctx.resume();
    }
    return Promise.resolve();
  }

  async startMic() {
    await this.ensureContext();
    if (this.isMicActive) return true;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    this.micStream = stream;
    this.micSource = this.ctx.createMediaStreamSource(stream);
    this.micSource.connect(this.analyser);
    this.isMicActive = true;
    return true;
  }

  stopMic() {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.micSource = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    this.isMicActive = false;
  }

  getFrame() {
    if (!this.analyser || !this.freqData || !this.timeData) {
      return {
        db: -96,
        peakFreq: 0,
        centroid: 0,
        tonality: 0,
        zcr: 0,
        bins: null,
        snr: 0,
      };
    }

    this.analyser.getByteFrequencyData(this.freqData);
    this.analyser.getFloatTimeDomainData(this.timeData);

    // RMS in dBFS
    let sumSq = 0;
    let zeroCrossings = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const sample = this.timeData[i];
      sumSq += sample * sample;
      if (i > 0 && ((sample >= 0) !== (this.timeData[i - 1] >= 0))) {
        zeroCrossings++;
      }
    }
    const rms = Math.sqrt(sumSq / this.timeData.length);
    const db = rms > 1e-5 ? 20 * Math.log10(rms) : -96;
    const zcr = zeroCrossings / this.timeData.length;

    // Spectral features
    const nyquist = this.ctx.sampleRate / 2;
    const binHz = nyquist / this.freqData.length;
    let maxVal = 0;
    let maxIdx = 0;
    let weightedSum = 0;
    let magSum = 0;

    for (let i = 1; i < this.freqData.length; i++) {
      const val = this.freqData[i];
      if (val > maxVal) {
        maxVal = val;
        maxIdx = i;
      }
      weightedSum += val * (i * binHz);
      magSum += val;
    }

    const peakFreq = maxIdx * binHz;
    const centroid = magSum > 0 ? weightedSum / magSum : 0;
    const meanMag = magSum / this.freqData.length;
    const tonality = meanMag > 1 ? Math.min(1, maxVal / (meanMag * 14)) : 0;
    const snr = db - this.baselineDb;

    return {
      db,
      peakFreq: Math.round(peakFreq),
      centroid: Math.round(centroid),
      tonality,
      zcr,
      bins: this.freqData,
      snr,
    };
  }

  /**
   * Local heuristic + spectral classifier for live microphone audio.
   * Returns a profile event only when sound exceeds baseline + margin consistently.
   */
  classifyLive(frame, now = performance.now()) {
    if (!this.isMicActive || this.isSimulating) return null;
    if (frame.snr < this.sensitivityMargin) {
      this.hitStreak.clear();
      return null;
    }
    if (now - this.lastTriggerAt < 2600) return null;

    let candidateId = null;
    const { peakFreq, centroid, tonality, snr, zcr } = frame;

    if (peakFreq >= 2600 && peakFreq <= 4100 && tonality > 0.55) {
      candidateId = "smoke_alarm";
    } else if (peakFreq >= 3900 && centroid >= 2600 && zcr > 0.14 && tonality < 0.45) {
      candidateId = "glass_break";
    } else if (peakFreq >= 1900 && peakFreq <= 2650 && tonality > 0.6) {
      candidateId = "kettle";
    } else if (peakFreq >= 700 && peakFreq <= 1650 && tonality > 0.52) {
      candidateId = "siren";
    } else if (peakFreq >= 420 && peakFreq <= 720 && tonality > 0.42 && snr >= this.sensitivityMargin + 2) {
      candidateId = "baby_cry";
    } else if (peakFreq >= 100 && peakFreq <= 320 && snr >= this.sensitivityMargin + 3) {
      candidateId = "door_knock";
    }

    if (!candidateId) return null;

    const streak = (this.hitStreak.get(candidateId) || 0) + 1;
    this.hitStreak.set(candidateId, streak);

    // Require a few consecutive frames so brief microphone clicks do not cause false alarms
    const requiredFrames = candidateId === "glass_break" || candidateId === "door_knock" ? 2 : 7;
    if (streak >= requiredFrames) {
      this.hitStreak.clear();
      this.lastTriggerAt = now;
      const profile = SOUND_PROFILES[candidateId];
      const confidence = Math.min(98, Math.max(70, Math.round(profile.confidenceBase - 12 + snr * 0.45 + tonality * 10)));
      return {
        ...profile,
        peakFreq,
        snr: Math.round(snr),
        confidence,
        source: "Live mic",
      };
    }

    return null;
  }

  /**
   * Play a synthesized realistic household sound through the AnalyserNode
   * so the visual radar reacts to the real FFT spectrum.
   */
  async simulateScenario(scenarioId, { silent = false } = {}) {
    const profile = SOUND_PROFILES[scenarioId];
    if (!profile) return null;

    await this.ensureContext();
    this.clearSimTimer();

    this.isSimulating = true;
    this.activeSimId = scenarioId;

    const now = this.ctx.currentTime;
    const masterGain = this.ctx.createGain();
    masterGain.gain.value = 0.24;

    // Always feed the analyser for real FFT radar visualization
    masterGain.connect(this.analyser);
    if (!silent) {
      const speakerGain = this.ctx.createGain();
      speakerGain.gain.value = 0.22;
      masterGain.connect(speakerGain);
      speakerGain.connect(this.ctx.destination);
    }

    let durationSec = 2.0;

    if (scenarioId === "smoke_alarm") {
      // Classic T3 temporal three beep pattern @ 3.12 kHz
      durationSec = 2.2;
      for (let i = 0; i < 3; i++) {
        const start = now + i * 0.62;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "square";
        osc.frequency.setValueAtTime(3120, start);
        env.gain.setValueAtTime(0.0001, start);
        env.gain.exponentialRampToValueAtTime(0.65, start + 0.02);
        env.gain.setValueAtTime(0.65, start + 0.34);
        env.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
        osc.connect(env);
        env.connect(masterGain);
        osc.start(start);
        osc.stop(start + 0.42);
      }
    } else if (scenarioId === "siren") {
      durationSec = 2.4;
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.linearRampToValueAtTime(1520, now + 0.9);
      osc.frequency.linearRampToValueAtTime(740, now + 1.8);
      osc.frequency.linearRampToValueAtTime(1420, now + 2.35);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.55, now + 0.08);
      env.gain.setValueAtTime(0.55, now + 2.15);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 2.38);
      osc.connect(env);
      env.connect(masterGain);
      osc.start(now);
      osc.stop(now + 2.4);
    } else if (scenarioId === "glass_break") {
      durationSec = 1.4;
      // Filtered noise burst + high metallic shards
      const bufSize = this.ctx.sampleRate * 0.55;
      const buffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.1));
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.setValueAtTime(2400, now);
      noise.connect(hp);
      hp.connect(masterGain);
      noise.start(now);

      const shardFreqs = [4200, 5350, 6100, 4780];
      shardFreqs.forEach((f, idx) => {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const t = now + idx * 0.07;
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f, t);
        env.gain.setValueAtTime(0.35, t);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
        osc.connect(env);
        env.connect(masterGain);
        osc.start(t);
        osc.stop(t + 0.35);
      });
    } else if (scenarioId === "doorbell") {
      durationSec = 1.9;
      const notes = [
        { f: 659.25, t: 0, d: 0.7 },
        { f: 523.25, t: 0.52, d: 1.15 },
      ];
      notes.forEach((n) => {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(n.f, now + n.t);
        env.gain.setValueAtTime(0.0001, now + n.t);
        env.gain.exponentialRampToValueAtTime(0.8, now + n.t + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
        osc.connect(env);
        env.connect(masterGain);
        osc.start(now + n.t);
        osc.stop(now + n.t + n.d + 0.05);
      });
    } else if (scenarioId === "kettle") {
      durationSec = 2.3;
      const osc = this.ctx.createOscillator();
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      const env = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(2440, now);
      osc.frequency.exponentialRampToValueAtTime(2520, now + 1.8);
      lfo.frequency.setValueAtTime(6.5, now);
      lfoGain.gain.setValueAtTime(22, now);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.55, now + 0.45);
      env.gain.setValueAtTime(0.55, now + 1.9);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 2.25);
      osc.connect(env);
      env.connect(masterGain);
      osc.start(now);
      lfo.start(now);
      osc.stop(now + 2.3);
      lfo.stop(now + 2.3);
    } else if (scenarioId === "baby_cry") {
      durationSec = 2.2;
      for (let i = 0; i < 3; i++) {
        const t = now + i * 0.7;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "sawtooth";
        const bp = this.ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(680, t);
        bp.Q.setValueAtTime(2.5, t);
        osc.frequency.setValueAtTime(480, t);
        osc.frequency.exponentialRampToValueAtTime(610, t + 0.25);
        osc.frequency.exponentialRampToValueAtTime(450, t + 0.52);
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(0.7, t + 0.08);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.56);
        osc.connect(bp);
        bp.connect(env);
        env.connect(masterGain);
        osc.start(t);
        osc.stop(t + 0.58);
      }
    } else if (scenarioId === "door_knock") {
      durationSec = 1.4;
      for (let i = 0; i < 3; i++) {
        const t = now + i * 0.34;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(220, t);
        osc.frequency.exponentialRampToValueAtTime(75, t + 0.11);
        env.gain.setValueAtTime(0.95, t);
        env.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        osc.connect(env);
        env.connect(masterGain);
        osc.start(t);
        osc.stop(t + 0.15);
      }
    }

    this.simTimer = window.setTimeout(() => {
      this.isSimulating = false;
      this.activeSimId = null;
    }, durationSec * 1000 + 250);

    return {
      ...profile,
      peakFreq: profile.freqHint,
      snr: Math.max(18, this.sensitivityMargin + 12),
      confidence: profile.confidenceBase,
      source: "Sound lab",
    };
  }

  clearSimTimer() {
    if (this.simTimer) {
      window.clearTimeout(this.simTimer);
      this.simTimer = null;
    }
  }
}
