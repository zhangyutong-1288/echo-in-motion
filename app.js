const TAU = Math.PI * 2;

const TRACK = Object.freeze({
  title: "轨道来信",
  subtitle: "ORBIT LETTER",
  bpm: 96,
  beat: 60 / 96,
  bar: 2.5,
  duration: 70,
  totalBars: 28,
});

const UNIT = TRACK.beat / 2;
const UNITS_PER_BAR = 8;

const COLORS = Object.freeze({
  ink: "#070a0d",
  paper: "#f3eddd",
  coral: "#ff5c3a",
  lime: "#d7ff5f",
  cyan: "#4ad7ff",
  amber: "#ffbd4a",
});

const SECTIONS = Object.freeze([
  { id: "intro", index: "01", label: "INTRO / 入夜", start: 0, end: 7.5, accent: "paper", padLevel: 0.044, cutoff: 960, airLevel: 0.025 },
  { id: "verse", index: "02", label: "VERSE / 寻频", start: 7.5, end: 25, accent: "lime", padLevel: 0.038, cutoff: 1380, airLevel: 0.03 },
  { id: "chorus", index: "03", label: "CHORUS / 回声", start: 25, end: 45, accent: "coral", padLevel: 0.032, cutoff: 2500, airLevel: 0.042 },
  { id: "bridge", index: "04", label: "BRIDGE / 留白", start: 45, end: 52.5, accent: "cyan", padLevel: 0.041, cutoff: 760, airLevel: 0.018 },
  { id: "final", index: "05", label: "CHORUS+ / 共振", start: 52.5, end: 65, accent: "lime", padLevel: 0.034, cutoff: 2950, airLevel: 0.048 },
  { id: "outro", index: "06", label: "OUTRO / 余震", start: 65, end: 70, accent: "amber", padLevel: 0.046, cutoff: 920, airLevel: 0.03 },
]);

const LYRICS = Object.freeze([
  { start: 0, end: 4.5, text: "轨道来信", accent: "paper", scale: 1.08 },
  { start: 4.5, end: 9.3, text: "把夜色折成一束信号", accent: "lime" },
  { start: 9.4, end: 14.2, text: "向没有回音的远处呼叫", accent: "lime" },
  { start: 14.3, end: 19.1, text: "每个心跳 都有微小的坐标", accent: "lime" },
  { start: 19.2, end: 24.7, text: "在沉默里 慢慢发亮", accent: "lime" },
  { start: 25.0, end: 29.8, text: "如果风也会交换频率", accent: "coral" },
  { start: 29.9, end: 34.7, text: "就让霓虹沿着指尖呼吸", accent: "coral" },
  { start: 34.8, end: 39.6, text: "穿过人群 穿过失真的噪音", accent: "coral" },
  { start: 39.7, end: 44.9, text: "你会听见 我藏好的旋律", accent: "coral" },
  { start: 45.2, end: 49.9, text: "我们沿着光 逆着时间奔跑", accent: "cyan" },
  { start: 50.0, end: 54.8, text: "把所有来不及 写成此刻的暗号", accent: "cyan" },
  { start: 55.0, end: 59.7, text: "当世界静音 还有这一拍心跳", accent: "lime" },
  { start: 59.8, end: 64.7, text: "在黑暗中央 为我们照亮", accent: "lime" },
  { start: 65.0, end: 67.65, text: "别怕回声 迟到", accent: "amber" },
  { start: 67.75, end: 70.01, text: "它正在来的路上", accent: "amber" },
]);

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (a, b, amount) => a + (b - a) * amount;
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
const easeInCubic = (x) => Math.pow(clamp(x), 3);
const midiToHz = (note) => 440 * Math.pow(2, (note - 69) / 12);

function rgba(hex, alpha) {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function formatTime(seconds) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getSectionAt(time) {
  return SECTIONS.find((section) => time >= section.start && time < section.end) || SECTIONS[SECTIONS.length - 1];
}

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHORDS = Object.freeze([
  { root: midiToHz(38), notes: [50, 53, 57, 60, 64].map(midiToHz) },
  { root: midiToHz(34), notes: [46, 50, 53, 57, 60].map(midiToHz) },
  { root: midiToHz(41), notes: [41, 48, 52, 57, 64].map(midiToHz) },
  { root: midiToHz(36), notes: [48, 52, 55, 62, 67].map(midiToHz) },
]);

class EchoAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.analyser = null;
    this.delay = null;
    this.delayInput = null;
    this.noiseBuffer = null;
    this.frequencyData = null;
    this.waveformData = null;
    this.nodes = new Set();
    this.scheduled = false;
    this.isPlaying = false;
    this.ended = false;
    this.baseOffset = 0;
    this.startCtxTime = 0;
    this.nextUnit = 0;
    this.nextBar = 0;
    this.volume = 0.68;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error("当前浏览器不支持 Web Audio API");

    this.ctx = new AudioCtx({ latencyHint: "interactive" });
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.18;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -10;

    this.master.connect(this.compressor);
    this.compressor.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    this.delay = this.ctx.createDelay(1);
    this.delay.delayTime.value = 0.32;
    const feedback = this.ctx.createGain();
    feedback.gain.value = 0.3;
    const wet = this.ctx.createGain();
    wet.gain.value = 0.24;
    this.delayInput = this.ctx.createGain();
    this.delayInput.gain.value = 1;
    this.delayInput.connect(this.delay);
    this.delay.connect(feedback);
    feedback.connect(this.delay);
    this.delay.connect(wet);
    wet.connect(this.master);

    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
    this.waveformData = new Uint8Array(this.analyser.fftSize);

    const length = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    this.applyGain();
  }

  effectiveGain() {
    if (this.muted) return 0;
    return Math.pow(this.volume, 1.45) * 0.92;
  }

  applyGain() {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(this.effectiveGain(), now, 0.018);
  }

  setVolume(value) {
    this.volume = clamp(value);
    this.applyGain();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.applyGain();
  }

  trackSource(source, cleanup = []) {
    this.nodes.add(source);
    source.addEventListener(
      "ended",
      () => {
        this.nodes.delete(source);
        try {
          source.disconnect();
        } catch {
          // The source may already be disconnected during a seek.
        }
        cleanup.forEach((node) => {
          try {
            node.disconnect();
          } catch {
            // Cleanup is best-effort when rebuilding the graph.
          }
        });
      },
      { once: true },
    );
  }

  stopNodes() {
    for (const node of [...this.nodes]) {
      try {
        node.stop();
      } catch {
        // A node can finish between the check and stop call.
      }
    }
    this.nodes.clear();
  }

  ctxTimeFor(eventTime) {
    return this.startCtxTime + (eventTime - this.baseOffset);
  }

  scheduleFrom(offset) {
    this.ensure();
    this.stopNodes();
    this.baseOffset = clamp(offset, 0, TRACK.duration);
    this.startCtxTime = this.ctx.currentTime + 0.06;
    this.scheduled = true;
    this.ended = false;

    const barIndex = Math.floor(this.baseOffset / TRACK.bar);
    this.nextBar = barIndex;
    this.nextUnit = Math.floor(this.baseOffset / UNIT);
    this.schedulePad(barIndex, this.baseOffset);
    this.nextBar = barIndex + 1;
    this.scheduleAhead();
  }

  play() {
    this.ensure();
    if (this.ended) return this.restart();
    if (!this.scheduled) this.scheduleFrom(this.baseOffset);
    this.ctx.resume();
    this.isPlaying = true;
    this.ended = false;
  }

  pause() {
    if (!this.ctx || !this.isPlaying) return;
    const pausedAt = clamp(this.getTime(), 0, TRACK.duration);
    this.startCtxTime = this.ctx.currentTime;
    this.baseOffset = pausedAt;
    this.isPlaying = false;
    this.ctx.suspend();
  }

  seek(offset) {
    const target = clamp(offset, 0, TRACK.duration);
    this.baseOffset = target;
    this.ended = false;
    if (this.isPlaying) {
      this.scheduleFrom(target);
      this.ctx.resume();
    } else {
      this.stopNodes();
      this.scheduled = false;
    }
  }

  restart() {
    this.ensure();
    this.scheduleFrom(0);
    this.ctx.resume();
    this.isPlaying = true;
    this.ended = false;
  }

  finish() {
    if (!this.ctx) return;
    this.baseOffset = TRACK.duration;
    this.isPlaying = false;
    this.scheduled = false;
    this.ended = true;
    this.stopNodes();
    this.ctx.suspend();
  }

  getTime() {
    if (this.ctx && this.scheduled && this.ctx.state === "running") {
      return clamp(this.baseOffset + (this.ctx.currentTime - this.startCtxTime), 0, TRACK.duration);
    }
    return clamp(this.baseOffset, 0, TRACK.duration);
  }

  readFrame() {
    if (!this.ctx || !this.analyser || this.ctx.state !== "running" || !this.isPlaying) return null;
    this.analyser.getByteFrequencyData(this.frequencyData);
    this.analyser.getByteTimeDomainData(this.waveformData);
    return { frequency: this.frequencyData, waveform: this.waveformData };
  }

  scheduleAhead() {
    if (!this.ctx || !this.scheduled || this.ctx.state !== "running") return;
    const ctxHorizon = this.ctx.currentTime + 0.58;
    const eventHorizon = this.baseOffset + (ctxHorizon - this.startCtxTime);

    while (this.nextUnit * UNIT <= eventHorizon) {
      const eventTime = this.nextUnit * UNIT;
      if (eventTime >= this.baseOffset - 0.005 && eventTime < TRACK.duration) {
        this.scheduleUnit(this.nextUnit, eventTime);
      }
      this.nextUnit += 1;
    }

    while (this.nextBar * TRACK.bar <= eventHorizon && this.nextBar < TRACK.totalBars) {
      const eventTime = this.nextBar * TRACK.bar;
      if (eventTime >= this.baseOffset) this.schedulePad(this.nextBar, eventTime);
      this.nextBar += 1;
    }
  }

  schedulePad(barIndex, effectiveStart) {
    if (barIndex < 0 || barIndex >= TRACK.totalBars) return;
    const barStart = barIndex * TRACK.bar;
    const barEnd = barStart + TRACK.bar;
    const startEvent = Math.max(effectiveStart, barStart);
    const remaining = barEnd - startEvent;
    if (remaining < 0.22) return;

    const section = getSectionAt(startEvent);
    const chord = CHORDS[barIndex % CHORDS.length];
    const time = this.ctxTimeFor(startEvent) + 0.012;
    const attack = Math.min(section.id === "bridge" ? 0.24 : 0.5, remaining * 0.34);
    const release = Math.min(0.62, remaining * 0.3);
    const holdEnd = Math.max(time + attack + 0.02, time + remaining - release);

    chord.notes.forEach((frequency, noteIndex) => {
      for (const detune of [-5, 6]) {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const cutoff = this.ctx.createBiquadFilter();
        osc.type = noteIndex % 2 === 0 ? "triangle" : "sawtooth";
        osc.frequency.value = frequency;
        osc.detune.value = detune;
        cutoff.type = "lowpass";
        cutoff.frequency.setValueAtTime(section.cutoff, time);
        cutoff.Q.value = 0.7;
        cutoff.frequency.linearRampToValueAtTime(section.cutoff * (section.id === "bridge" ? 0.72 : 1.14), time + remaining);
        const level = section.padLevel * (noteIndex === 0 ? 0.95 : 0.64);
        env.gain.setValueAtTime(0.0001, time);
        env.gain.exponentialRampToValueAtTime(level, time + attack);
        env.gain.setValueAtTime(level, holdEnd);
        env.gain.exponentialRampToValueAtTime(0.0001, time + remaining);
        osc.connect(env);
        env.connect(cutoff);
        cutoff.connect(this.master);
        osc.start(time);
        osc.stop(time + remaining + 0.06);
        this.trackSource(osc, [env, cutoff]);
      }
    });

    this.scheduleAirBed(time, remaining, section.airLevel);
  }

  scheduleAirBed(time, duration, level) {
    if (!level || duration < 0.25) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.55;
    filter.frequency.setValueAtTime(1900, time);
    filter.frequency.exponentialRampToValueAtTime(6200, time + duration);
    const env = this.ctx.createGain();
    const airAttack = Math.min(0.28, duration * 0.34);
    const airRelease = Math.min(0.42, duration * 0.32);
    const holdEnd = Math.max(time + airAttack + 0.02, time + duration - airRelease);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(level, time + airAttack);
    env.gain.setValueAtTime(level, holdEnd);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(time, Math.random() * 1.1);
    source.stop(time + duration + 0.05);
    this.trackSource(source, [filter, env]);
  }

  scheduleUnit(unitIndex, eventTime) {
    const barIndex = Math.floor(unitIndex / UNITS_PER_BAR);
    const u = unitIndex % UNITS_PER_BAR;
    const section = getSectionAt(eventTime);
    const chord = CHORDS[barIndex % CHORDS.length];
    const time = this.ctxTimeFor(eventTime);
    const id = section.id;

    const isChorus = id === "chorus" || id === "final";
    const inVerse = id === "verse";
    const inBridge = id === "bridge";
    const inOutro = id === "outro";
    const inIntro = id === "intro";

    if (inVerse) {
      const earlyKick = barIndex < 6;
      const kick = earlyKick ? u === 0 || u === 4 : u === 0 || u === 3 || u === 4 || u === 6;
      if (kick) this.scheduleKick(time, u === 0 ? 0.25 : 0.21);
      if (barIndex >= 5 && (u === 2 || u === 6)) this.scheduleClap(time, 0.15);
      if (u % 2 === 0) this.scheduleHat(time, barIndex >= 6 ? 0.045 : 0.036, false);
      if (barIndex >= 6 && u % 2 === 1) this.scheduleHat(time, 0.03, false);
    }

    if (isChorus) {
      if (u % 2 === 0) this.scheduleKick(time, u === 0 ? 0.29 : 0.25);
      if (id === "final" && barIndex >= 24 && u === 7) this.scheduleKick(time, 0.18);
      if (u === 2 || u === 6) this.scheduleClap(time, 0.18);
      this.scheduleHat(time, u % 2 === 0 ? 0.052 : 0.038, u === 3 || u === 7);
    }

    if (inBridge) {
      if (u === 0) this.scheduleKick(time, 0.19);
      if (u === 4) this.scheduleClap(time, 0.095);
      if (u === 2 || u === 6) this.scheduleHat(time, 0.032, false);
    }

    if (inOutro && (barIndex === 26 || barIndex === 27) && u === 0) {
      this.scheduleKick(time, 0.16);
    }

    let bassDegree = null;
    let bassLength = 0.28;
    let bassGain = 0.105;

    if (inIntro && barIndex >= 2 && (u === 0 || u === 4)) {
      bassDegree = 0;
      bassLength = 1.05;
      bassGain = 0.082;
    } else if (inVerse) {
      if (u === 0 || u === 4) {
        bassDegree = 0;
        bassLength = 0.44;
        bassGain = 0.1;
      } else if (u === 3 || u === 6) {
        bassDegree = 7;
        bassLength = 0.23;
        bassGain = 0.078;
      }
    } else if (isChorus) {
      if (u % 2 === 0) {
        const pattern = [0, 0, 7, 0, 12, 7, 0, 10];
        bassDegree = pattern[u];
        bassLength = UNIT * 0.92;
        bassGain = 0.108;
      } else if (u === 7) {
        bassDegree = 12;
        bassLength = 0.16;
        bassGain = 0.072;
      }
    } else if (inBridge) {
      if (u === 0 || u === 4) {
        bassDegree = 0;
        bassLength = 0.95;
        bassGain = 0.096;
      } else if (u === 6) {
        bassDegree = 7;
        bassLength = 0.3;
        bassGain = 0.068;
      }
    } else if (inOutro) {
      if (u === 0) {
        bassDegree = 0;
        bassLength = 1.1;
        bassGain = 0.09;
      } else if (u === 4) {
        bassDegree = 7;
        bassLength = 1.0;
        bassGain = 0.075;
      }
    }

    if (bassDegree !== null) {
      const bassFrequency = chord.root * Math.pow(2, bassDegree / 12);
      this.scheduleBass(time, bassFrequency, bassLength, bassGain);
    }

    let pluckFrequency = null;
    let pluckGain = 0;
    let pluckLength = 0.26;
    const noteCount = chord.notes.length;

    if (inIntro && barIndex >= 1 && (u === 2 || u === 4 || u === 6)) {
      pluckFrequency = chord.notes[(barIndex + u) % noteCount];
      pluckGain = 0.066;
      pluckLength = 0.42;
    } else if (inVerse && barIndex >= 4) {
      if (barIndex >= 6 ? u % 2 === 0 || u === 3 || u === 5 : u % 2 === 0) {
        const index = (barIndex * 2 + Math.floor(u / 2)) % noteCount;
        pluckFrequency = chord.notes[index] * ((barIndex + u) % 3 === 0 ? 2 : 1);
        pluckGain = barIndex >= 6 ? 0.06 : 0.048;
        pluckLength = 0.32;
      }
    } else if (isChorus) {
      const index = (barIndex * 3 + unitIndex) % noteCount;
      const octave = u === 3 || u === 7 || id === "final" && u % 2 === 1 ? 2 : 1;
      pluckFrequency = chord.notes[index] * octave;
      pluckGain = id === "final" ? 0.074 : 0.066;
      pluckLength = 0.29;
    } else if (inBridge && u % 2 === 1) {
      const index = (barIndex + u) % noteCount;
      pluckFrequency = chord.notes[index] * 2;
      pluckGain = 0.072;
      pluckLength = 0.5;
    } else if (inOutro && (u === 0 || u === 3 || u === 6)) {
      const index = (barIndex + u) % noteCount;
      pluckFrequency = chord.notes[index] * (u === 6 ? 2 : 1);
      pluckGain = 0.062;
      pluckLength = 0.54;
    }

    if (pluckFrequency) {
      this.schedulePluck(time, pluckFrequency, pluckLength, pluckGain);
    }

    if (barIndex === 2 && u === 0) this.scheduleSweep(time, 2.5, 0.032, 260, 1800);
    if (barIndex === 9 && u === 0) this.scheduleSweep(time, 2.5, 0.078, 260, 5200);
    if (barIndex === 20 && u === 0) this.scheduleSweep(time, 2.5, 0.066, 240, 6500);
    if (u === 0 && (barIndex === 10 || barIndex === 21)) this.scheduleCrash(time, 0.07);
    if (u === 0 && barIndex === 18) this.scheduleCrash(time, 0.032);
  }

  scheduleKick(time, gain) {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(148, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.14);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.3);
    osc.connect(env);
    env.connect(this.master);
    osc.start(time);
    osc.stop(time + 0.34);
    this.trackSource(osc, [env]);
  }

  scheduleClap(time, gain) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1650;
    filter.Q.value = 0.9;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + 0.006);
    env.gain.exponentialRampToValueAtTime(gain * 0.42, time + 0.045);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(time, Math.random() * 0.6, 0.22);
    source.stop(time + 0.23);
    this.trackSource(source, [filter, env]);
  }

  scheduleHat(time, gain, open) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = open ? 6200 : 7600;
    const env = this.ctx.createGain();
    const length = open ? 0.13 : 0.048;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + length);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(time, Math.random(), length + 0.03);
    source.stop(time + length + 0.04);
    this.trackSource(source, [filter, env]);
  }

  scheduleBass(time, frequency, duration, gain) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(280, time);
    filter.frequency.exponentialRampToValueAtTime(100, time + duration);
    filter.Q.value = 0.8;
    filter.connect(this.master);

    for (const [type, multiplier, level] of [
      ["sine", 1, 1],
      ["triangle", 1, 0.34],
    ]) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = frequency;
      env.gain.setValueAtTime(0.0001, time);
      env.gain.exponentialRampToValueAtTime(gain * level, time + 0.025);
      env.gain.setValueAtTime(gain * level, time + Math.max(0.04, duration * 0.55));
      env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      osc.connect(env);
      env.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.04);
      this.trackSource(osc, [env]);
    }
  }

  schedulePluck(time, frequency, duration, gain) {
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    const send = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(frequency, time);
    osc.detune.value = Math.random() * 8 - 4;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(5400, time);
    filter.frequency.exponentialRampToValueAtTime(1250, time + duration);
    filter.Q.value = 1.4;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    send.gain.value = 0.42;
    osc.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    env.connect(send);
    send.connect(this.delayInput);
    osc.start(time);
    osc.stop(time + duration + 0.04);
    this.trackSource(osc, [filter, env, send]);
  }

  scheduleSweep(time, duration, gain, fromHz, toHz) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.15;
    filter.frequency.setValueAtTime(fromHz, time);
    filter.frequency.exponentialRampToValueAtTime(toHz, time + duration * 0.94);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + duration * 0.9);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.03);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(time);
    source.stop(time + duration + 0.06);
    this.trackSource(source, [filter, env]);
  }

  scheduleCrash(time, gain) {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 4300;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(gain, time + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 1.7);
    source.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    source.start(time, Math.random() * 0.2, 1.8);
    source.stop(time + 1.85);
    this.trackSource(source, [filter, env]);
  }
}

class EchoVisual {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.mode = "orbit";
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.mobile = false;
    this.sceneX = 0;
    this.sceneY = 0;
    this.sceneR = 0;
    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    this.smooth = new Float32Array(96);
    this.target = new Float32Array(96);
    this.pulse = 0;
    this.lastBeat = -1;
    this.pulseRings = [];
    this.frameIndex = 0;

    const rng = makeRng(240702140107);
    this.particles = Array.from({ length: 420 }, (_, index) => ({
      angle: rng() * TAU,
      radius: [0.62, 0.82, 1.02, 1.12][index % 4] + (rng() - 0.5) * 0.07,
      height: (rng() - 0.5) * 0.16,
      speed: (0.09 + rng() * 0.15) * (index % 3 === 0 ? -1 : 1),
      phase: rng() * TAU,
      size: 0.7 + rng() * 1.7,
      color: index % 9 === 0 ? COLORS.coral : index % 7 === 0 ? COLORS.lime : index % 11 === 0 ? COLORS.cyan : COLORS.paper,
      alpha: 0.25 + rng() * 0.55,
    }));

    this.resize();
    this.bindPointer();
  }

  resize() {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.mobile = this.w < 760;
    this.sceneX = this.mobile ? this.w * 0.5 : this.w * 0.69;
    this.sceneY = this.mobile ? this.h * 0.265 : this.h * 0.49;
    this.sceneR = this.mobile ? Math.min(this.w * 0.37, this.h * 0.19) : Math.min(this.w * 0.3, this.h * 0.385);
    this.ctx.fillStyle = COLORS.ink;
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  bindPointer() {
    this.canvas.addEventListener("pointermove", (event) => {
      const nx = (event.clientX / this.w) * 2 - 1;
      const ny = (event.clientY / this.h) * 2 - 1;
      this.pointer.tx = clamp(nx, -1, 1);
      this.pointer.ty = clamp(ny, -1, 1);
    });

    this.canvas.addEventListener("pointerleave", () => {
      this.pointer.tx = 0;
      this.pointer.ty = 0;
    });

    this.canvas.addEventListener("pointerdown", (event) => {
      this.pulseRings.push({
        age: 0,
        max: 1.35,
        x: event.clientX,
        y: event.clientY,
        color: event.clientX > this.sceneX ? COLORS.lime : COLORS.coral,
        radius: 12,
      });
    });
  }

  spectrumColor(index) {
    if (index < 21) return COLORS.coral;
    if (index < 50) return COLORS.lime;
    if (index < 77) return COLORS.cyan;
    return COLORS.amber;
  }

  render(data) {
    const ctx = this.ctx;
    const dt = Math.min(data.dt, 0.05);
    this.frameIndex += 1;
    this.pointer.x += (this.pointer.tx - this.pointer.x) * 0.065;
    this.pointer.y += (this.pointer.ty - this.pointer.y) * 0.065;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = rgba(COLORS.ink, 0.42);
    ctx.fillRect(0, 0, this.w, this.h);

    this.updateSpectrum(data);

    const beatPosition = data.time / TRACK.beat;
    const beatIndex = Math.floor(beatPosition);
    const beatFrac = beatPosition - beatIndex;
    const hit = data.playing ? Math.exp(-beatFrac * 8.5) : Math.exp(-beatFrac * 5.2) * 0.54;
    if (beatIndex !== this.lastBeat) {
      this.lastBeat = beatIndex;
      if (!data.reducedMotion) {
        this.pulseRings.push({
          age: 0,
          max: 2.15,
          x: this.sceneX,
          y: this.sceneY,
          color: data.section.id === "chorus" ? COLORS.coral : data.section.id === "bridge" ? COLORS.cyan : COLORS.lime,
          kind: "beat",
        });
      }
    }
    this.pulse = Math.max(hit, this.pulse * Math.exp(-dt * 6.8));
    if (data.reducedMotion) this.pulse *= 0.55;

    let bass = 0;
    let mid = 0;
    let treble = 0;
    for (let i = 0; i < 22; i += 1) bass += this.smooth[i];
    for (let i = 28; i < 61; i += 1) mid += this.smooth[i];
    for (let i = 68; i < this.smooth.length; i += 1) treble += this.smooth[i];
    bass /= 22;
    mid /= 33;
    treble /= 28;
    const energy = clamp(bass * 0.55 + mid * 0.3 + treble * 0.15);

    this.drawGrid(data.time);

    if (this.mode === "tide") {
      this.drawTide(data, energy);
    } else if (this.mode === "slice") {
      this.drawSlice(data, energy);
    } else {
      this.drawOrbit(data, energy);
    }

    this.drawPulseRings(dt);
    this.drawSceneLabel(data);

    return { pulse: this.pulse, bass, mid, treble, energy, beatFrac };
  }

  updateSpectrum(data) {
    const count = this.smooth.length;
    if (data.spectrum && data.spectrum.length) {
      // The synth's useful energy lives below roughly 8 kHz; spending display bins above that leaves half the scene empty.
      const maxBin = Math.max(32, Math.floor(data.spectrum.length * 0.34));
      for (let i = 0; i < count; i += 1) {
        const normalized = i / (count - 1);
        const bin = Math.min(maxBin, Math.floor(Math.pow(normalized, 1.55) * maxBin));
        const value = data.spectrum[bin] / 255;
        this.target[i] = clamp(Math.pow(value, 1.18) * (0.9 + normalized * 0.55), 0, 1);
      }
    } else {
      const time = data.time;
      const beatFrac = (time / TRACK.beat) % 1;
      const idlePulse = Math.exp(-beatFrac * 4.8);
      const strength = data.playing ? 0.34 : 0.92;
      for (let i = 0; i < count; i += 1) {
        const x = i / (count - 1);
        const lowLobe = Math.exp(-Math.pow((x - 0.2) / 0.17, 2));
        const midLobe = Math.exp(-Math.pow((x - 0.5) / 0.2, 2));
        const highLobe = Math.exp(-Math.pow((x - 0.78) / 0.22, 2));
        const drift = 0.5 + 0.5 * Math.sin(time * (1.5 + x * 2.7) + i * 0.34);
        const fine = 0.5 + 0.5 * Math.sin(time * 5.2 - i * 0.19);
        const value = lowLobe * (0.35 + idlePulse * 0.55 + drift * 0.14) + midLobe * (0.16 + drift * 0.26) + highLobe * (0.08 + fine * 0.19) + 0.035;
        this.target[i] = clamp(value * strength, 0, 1);
      }
    }

    const factor = data.playing ? 0.27 : 0.11;
    for (let i = 0; i < count; i += 1) {
      this.smooth[i] += (this.target[i] - this.smooth[i]) * factor;
    }
  }

  waveformSample(data, position) {
    if (data.waveform && data.waveform.length) {
      const index = Math.floor(clamp(position) * (data.waveform.length - 1));
      return (data.waveform[index] - 128) / 128;
    }
    return Math.sin(position * TAU * 5 + data.time * 3.2) * 0.42 + Math.sin(position * TAU * 11 - data.time * 2.1) * 0.18;
  }

  drawGrid(time) {
    const ctx = this.ctx;
    const spacing = this.mobile ? 48 : 64;
    const driftX = (this.pointer.x * 9 + time * 1.5) % spacing;
    const driftY = (this.pointer.y * 7 - time * 0.9) % spacing;
    ctx.save();
    ctx.strokeStyle = "rgba(243, 237, 221, 0.036)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -spacing + driftX; x < this.w + spacing; x += spacing) {
      ctx.moveTo(Math.round(x) + 0.5, 0);
      ctx.lineTo(Math.round(x) + 0.5, this.h);
    }
    for (let y = -spacing + driftY; y < this.h + spacing; y += spacing) {
      ctx.moveTo(0, Math.round(y) + 0.5);
      ctx.lineTo(this.w, Math.round(y) + 0.5);
    }
    ctx.stroke();

    ctx.fillStyle = "rgba(243, 237, 221, 0.16)";
    const markSpacing = spacing * 3;
    for (let x = spacing; x < this.w; x += markSpacing) {
      for (let y = spacing; y < this.h; y += markSpacing) {
        ctx.fillRect(x - 2, y, 5, 1);
        ctx.fillRect(x, y - 2, 1, 5);
      }
    }
    ctx.restore();
  }

  drawOrbit(data, energy) {
    const ctx = this.ctx;
    const time = data.time;
    const R = this.sceneR;
    const cx = this.sceneX + this.pointer.x * 11;
    const cy = this.sceneY + this.pointer.y * 8;
    const pulse = this.pulse;
    const energyLift = 1 + energy * 0.12;

    ctx.save();
    ctx.strokeStyle = "rgba(243, 237, 221, 0.14)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - R * 1.28, cy);
    ctx.lineTo(cx + R * 1.28, cy);
    ctx.moveTo(cx, cy - R * 1.28);
    ctx.lineTo(cx, cy + R * 1.28);
    ctx.stroke();
    ctx.restore();

    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * (0.55 + pulse * 0.16));
    glow.addColorStop(0, rgba(COLORS.coral, 0.13 + pulse * 0.08));
    glow.addColorStop(0.42, rgba(COLORS.amber, 0.055));
    glow.addColorStop(1, rgba(COLORS.ink, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(cx - R * 0.8, cy - R * 0.8, R * 1.6, R * 1.6);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(time * 0.045 + this.pointer.x * 0.08);
    const barCount = 64;
    for (let i = 0; i < barCount; i += 1) {
      const angle = (i / barCount) * TAU - Math.PI / 2;
      const spectrumIndex = Math.min(this.smooth.length - 1, Math.floor((i / barCount) * this.smooth.length));
      const amp = this.smooth[spectrumIndex];
      const inner = R * (0.5 + pulse * 0.008);
      const length = R * (0.055 + amp * 0.46) * energyLift;
      const x1 = Math.cos(angle) * inner;
      const y1 = Math.sin(angle) * inner;
      const x2 = Math.cos(angle) * (inner + length);
      const y2 = Math.sin(angle) * (inner + length);
      const color = this.spectrumColor(i);
      ctx.strokeStyle = rgba(color, 0.28 + amp * 0.62);
      ctx.lineWidth = 1.8 + amp * 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (amp > 0.42) {
        ctx.fillStyle = rgba(color, 0.72);
        ctx.beginPath();
        ctx.arc(x2, y2, 1.3 + amp * 1.6, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    const yaw = this.pointer.x * 0.36 + Math.sin(time * 0.22) * 0.08;
    const pitch = this.pointer.y * 0.2 + 0.34;
    const focal = R * 2.7;
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const particleStep = data.reducedMotion ? 3 : 1;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < this.particles.length; i += particleStep) {
      const particle = this.particles[i];
      const radius = R * particle.radius * (1 + pulse * 0.045 + energy * 0.02);
      const angle = particle.angle + time * particle.speed * (0.75 + energy * 0.65);
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * 0.36 + particle.height * R + Math.sin(angle * 2 + particle.phase) * R * 0.026;
      const z = Math.sin(angle) * radius * 0.96;
      const rotX = x * cosYaw - z * sinYaw;
      const rotZ = x * sinYaw + z * cosYaw;
      const rotY = y * cosPitch - rotZ * sinPitch;
      const depth = y * sinPitch + rotZ * cosPitch;
      const perspective = focal / (focal + depth);
      const sx = cx + rotX * perspective;
      const sy = cy + rotY * perspective;
      const depthAlpha = clamp(0.5 - depth / (R * 3.6), 0.14, 0.92);
      const alpha = particle.alpha * depthAlpha * (0.64 + energy * 0.55 + pulse * 0.2);
      const size = particle.size * (0.72 + perspective * 0.5);
      ctx.fillStyle = rgba(particle.color, alpha);
      ctx.beginPath();
      ctx.arc(sx, sy, size, 0, TAU);
      ctx.fill();
      if (i % 21 === 0) {
        ctx.strokeStyle = rgba(particle.color, alpha * 0.24);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(cx, cy);
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    const outer = R * (0.96 + pulse * 0.024);
    ctx.strokeStyle = "rgba(243, 237, 221, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, outer, 0, TAU);
    ctx.stroke();

    const arcColors = [COLORS.coral, COLORS.paper, COLORS.lime, COLORS.cyan, COLORS.coral, COLORS.amber];
    for (let i = 0; i < 6; i += 1) {
      const direction = i % 2 === 0 ? 1 : -1;
      const start = time * 0.085 * direction + (i / 6) * TAU;
      const span = 0.48 + Math.sin(time * 0.55 + i) * 0.06 + energy * 0.12;
      ctx.strokeStyle = rgba(arcColors[i], 0.64 + pulse * 0.16);
      ctx.lineWidth = i % 2 === 0 ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, outer * (1 + i * 0.011), start, start + span);
      ctx.stroke();
    }

    for (let i = 0; i < 72; i += 1) {
      const angle = (i / 72) * TAU + time * 0.018;
      const major = i % 6 === 0;
      const inner = outer * 1.065;
      const length = major ? 8 : 4;
      ctx.strokeStyle = major ? "rgba(243, 237, 221, 0.44)" : "rgba(243, 237, 221, 0.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * (inner + length), Math.sin(angle) * (inner + length));
      ctx.stroke();
    }

    for (let ring = 0; ring < 3; ring += 1) {
      const sides = ring === 1 ? 4 : 6;
      const radius = R * (0.275 + ring * 0.056) * (1 + pulse * 0.055);
      const rotation = -time * (0.17 + ring * 0.09) * (ring % 2 === 0 ? 1 : -1) + this.pointer.x * 0.25;
      const colors = [COLORS.lime, COLORS.coral, COLORS.cyan];
      ctx.strokeStyle = rgba(colors[ring], 0.72 - ring * 0.12);
      ctx.lineWidth = ring === 0 ? 2 : 1.25;
      ctx.beginPath();
      for (let i = 0; i < sides; i += 1) {
        const angle = rotation + (i / sides) * TAU - Math.PI / 2;
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }

    const scopeRadius = R * 0.19;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, scopeRadius, 0, TAU);
    ctx.clip();
    ctx.strokeStyle = rgba(COLORS.paper, 0.16);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-scopeRadius, 0);
    ctx.lineTo(scopeRadius, 0);
    ctx.stroke();
    ctx.strokeStyle = rgba(COLORS.lime, 0.88);
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    const waveformPoints = 72;
    for (let i = 0; i < waveformPoints; i += 1) {
      const normalized = i / (waveformPoints - 1);
      const wx = lerp(-scopeRadius, scopeRadius, normalized);
      const wave = this.waveformSample(data, normalized);
      const wy = wave * scopeRadius * (0.38 + energy * 0.25) + Math.sin(time * 4 + normalized * 14) * 1.2;
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = rgba(COLORS.coral, 0.7 + pulse * 0.2);
    ctx.beginPath();
    ctx.arc(0, 0, 2.3 + pulse * 1.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawTide(data, energy) {
    const ctx = this.ctx;
    const time = data.time;
    const R = this.sceneR;
    const cx = this.sceneX;
    const cy = this.sceneY;
    const pulse = this.pulse;
    const xStart = this.mobile ? 22 : Math.max(this.w * 0.34, cx - R * 1.25);
    const xEnd = this.mobile ? this.w - 22 : Math.min(this.w - 28, cx + R * 1.34);
    const width = xEnd - xStart;

    ctx.save();
    const horizonY = cy + R * 0.47;
    ctx.strokeStyle = "rgba(243, 237, 221, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xStart, horizonY);
    ctx.lineTo(xEnd, horizonY);
    ctx.stroke();

    const barCount = this.mobile ? 38 : 52;
    const gap = width / barCount;
    const barWidth = Math.max(2, gap * 0.5);
    for (let i = 0; i < barCount; i += 1) {
      const normalized = i / (barCount - 1);
      const spectrumIndex = Math.min(this.smooth.length - 1, Math.floor(normalized * this.smooth.length));
      const amp = this.smooth[spectrumIndex];
      const height = R * (0.05 + amp * 0.7) * (0.92 + pulse * 0.12);
      const x = xStart + (i + 0.5) * gap;
      const color = this.spectrumColor(spectrumIndex);
      ctx.fillStyle = rgba(color, 0.2 + amp * 0.64);
      ctx.fillRect(x - barWidth / 2, horizonY - height, barWidth, height);
      ctx.fillStyle = rgba(color, 0.92);
      ctx.fillRect(x - barWidth / 2, horizonY - height - 2, barWidth, 2);
    }

    const layers = this.mobile ? 5 : 7;
    const waveColors = [COLORS.coral, COLORS.amber, COLORS.lime, COLORS.paper, COLORS.cyan, COLORS.coral, COLORS.lime];
    const points = this.mobile ? 46 : 86;
    for (let layer = 0; layer < layers; layer += 1) {
      const baseY = cy - R * 0.5 + layer * (R * 0.16);
      ctx.beginPath();
      for (let i = 0; i < points; i += 1) {
        const normalized = i / (points - 1);
        const x = lerp(xStart, xEnd, normalized);
        const spectrumIndex = Math.min(this.smooth.length - 1, Math.floor(normalized * this.smooth.length));
        const amp = this.smooth[spectrumIndex];
        const wave = this.waveformSample(data, normalized);
        const y =
          baseY +
          Math.sin(normalized * 10.5 + time * (0.72 + layer * 0.08) + layer * 1.16) * R * (0.055 + amp * 0.095) +
          wave * R * (0.024 + amp * 0.065) +
          Math.sin(normalized * 27 - time * 0.9 + layer * 0.7) * R * 0.018;
        if (i === 0) ctx.moveTo(x, y);
        else {
          const prevNormalized = (i - 1) / (points - 1);
          const prevX = lerp(xStart, xEnd, prevNormalized);
          const controlX = (prevX + x) / 2;
          const lastY = ctx.__tideLastY ?? y;
          ctx.quadraticCurveTo(prevX, lastY, controlX, (lastY + y) / 2);
        }
        ctx.__tideLastY = y;
        if (i === points - 1) ctx.lineTo(x, y);
      }
      ctx.__tideLastY = null;
      ctx.strokeStyle = rgba(waveColors[layer], 0.25 + layer * 0.075 + pulse * 0.09);
      ctx.lineWidth = layer === 3 ? 2.5 : 1.2 + (layer % 2) * 0.5;
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const dotCount = data.reducedMotion ? 26 : 74;
    for (let i = 0; i < dotCount; i += 1) {
      const seed = (i * 0.61803398875) % 1;
      const x = lerp(xStart, xEnd, seed);
      const spectrumIndex = Math.min(this.smooth.length - 1, Math.floor(seed * this.smooth.length));
      const amp = this.smooth[spectrumIndex];
      const y = cy + R * (0.58 + Math.sin(seed * 17 + time * 0.9 + i) * 0.18) - amp * R * (0.14 + (i % 5) * 0.03);
      const color = i % 5 === 0 ? COLORS.coral : i % 3 === 0 ? COLORS.lime : COLORS.paper;
      ctx.fillStyle = rgba(color, 0.16 + amp * 0.58);
      ctx.beginPath();
      ctx.arc(x, y, 1 + (i % 4) * 0.55 + amp * 1.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawSlice(data, energy) {
    const ctx = this.ctx;
    const time = data.time;
    const R = this.sceneR;
    const cx = this.sceneX;
    const cy = this.sceneY;
    const pulse = this.pulse;
    const columns = this.mobile ? 26 : 34;
    const totalWidth = R * 1.92;
    const baseY = R * (0.54 + pulse * 0.02);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.transform(1, 0, this.pointer.x * -0.055, 1, this.pointer.x * 12, this.pointer.y * 8);

    ctx.strokeStyle = "rgba(243, 237, 221, 0.12)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i += 1) {
      const xBottom = lerp(-totalWidth * 0.62, totalWidth * 0.62, i / 10);
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.56);
      ctx.lineTo(xBottom, baseY + R * 0.32);
      ctx.stroke();
    }
    for (let i = 0; i < 5; i += 1) {
      const y = baseY + R * 0.06 + i * R * 0.066;
      const spread = 0.4 + i * 0.155;
      ctx.beginPath();
      ctx.moveTo(-totalWidth * spread, y);
      ctx.lineTo(totalWidth * spread, y);
      ctx.stroke();
    }

    for (let layer = 2; layer >= 0; layer -= 1) {
      const depthFactor = 1 - layer * 0.13;
      const layerOffset = -layer * R * 0.055;
      const alphaBoost = layer === 0 ? 1 : 0.28 - layer * 0.05;
      for (let i = 0; i < columns; i += 1) {
        const normalized = i / (columns - 1);
        const spectrumIndex = Math.min(this.smooth.length - 1, Math.floor(normalized * this.smooth.length));
        const amp = this.smooth[spectrumIndex];
        const columnSpan = (totalWidth * depthFactor) / columns;
        const bottomX = lerp((-totalWidth * depthFactor) / 2, (totalWidth * depthFactor) / 2, normalized);
        const topX = bottomX * 0.72;
        const bottomY = baseY + R * 0.17 + layerOffset;
        const height = R * (0.075 + amp * 0.83) * (0.95 + pulse * 0.1) * depthFactor;
        const topY = bottomY - height;
        const bottomHalf = columnSpan * 0.34;
        const topHalf = bottomHalf * 0.62;
        const color = layer === 0 ? this.spectrumColor(spectrumIndex) : layer === 1 ? COLORS.cyan : COLORS.coral;
        const alpha = (layer === 0 ? 0.23 + amp * 0.58 : 0.07 + amp * 0.12) * alphaBoost;
        ctx.fillStyle = rgba(color, clamp(alpha, 0.025, 0.86));
        ctx.beginPath();
        ctx.moveTo(topX - topHalf, topY);
        ctx.lineTo(topX + topHalf, topY);
        ctx.lineTo(bottomX + bottomHalf, bottomY);
        ctx.lineTo(bottomX - bottomHalf, bottomY);
        ctx.closePath();
        ctx.fill();

        if (layer === 0 && amp > 0.3) {
          ctx.strokeStyle = rgba(color, 0.6 + amp * 0.3);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(topX - topHalf, topY);
          ctx.lineTo(topX + topHalf, topY);
          ctx.stroke();
        }
      }
    }

    const scanX = lerp(-totalWidth * 0.52, totalWidth * 0.52, 0.5 + 0.5 * Math.sin(time * 0.52));
    const scanTop = -R * 0.5;
    const scanBottom = baseY + R * 0.32;
    ctx.strokeStyle = rgba(COLORS.lime, 0.58 + pulse * 0.22);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(scanX * 0.72, scanTop);
    ctx.lineTo(scanX, scanBottom);
    ctx.stroke();
    ctx.fillStyle = rgba(COLORS.lime, 0.14);
    ctx.beginPath();
    ctx.moveTo(scanX * 0.72 - 18, scanTop);
    ctx.lineTo(scanX * 0.72 + 4, scanTop);
    ctx.lineTo(scanX + 12, scanBottom);
    ctx.lineTo(scanX - 4, scanBottom);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgba(COLORS.paper, 0.38);
    for (let i = 0; i < 14; i += 1) {
      const px = Math.sin(i * 4.17 + time * (0.22 + (i % 4) * 0.03)) * totalWidth * 0.54;
      const py = Math.cos(i * 2.71 + time * 0.31) * R * 0.5 - R * 0.08;
      const size = 1.5 + (i % 3);
      ctx.fillRect(px, py, size, size);
    }

    ctx.restore();
    ctx.save();
    ctx.strokeStyle = rgba(COLORS.paper, 0.12);
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - R * 1.13, cy - R * 0.78, R * 2.26, R * 1.62);
    ctx.restore();

    const energyLineHeight = R * (0.12 + energy * 0.22);
    ctx.fillStyle = rgba(COLORS.coral, 0.08 + pulse * 0.06);
    ctx.fillRect(cx - R * 1.12, cy + R * 0.84 - energyLineHeight, R * 2.24, energyLineHeight);
  }

  drawPulseRings(dt) {
    const ctx = this.ctx;
    this.pulseRings = this.pulseRings.filter((ring) => ring.age < ring.max);
    for (const ring of this.pulseRings) {
      ring.age += dt;
      if (ring.age >= ring.max) continue;
      const progress = ring.age / ring.max;
      const eased = easeOutCubic(progress);
      const alpha = (1 - progress) * (ring.kind === "beat" ? 0.34 : 0.58);
      let radius;
      if (ring.kind === "beat") {
        radius = lerp(this.sceneR * 0.48, this.sceneR * 1.42, eased);
      } else {
        radius = ring.radius + eased * lerp(100, 210, clamp(ring.x / Math.max(1, this.w)));
      }
      ctx.save();
      ctx.strokeStyle = rgba(ring.color, alpha);
      ctx.lineWidth = ring.kind === "beat" ? 1.4 : 2;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawSceneLabel(data) {
    const ctx = this.ctx;
    const R = this.sceneR;
    const cx = this.sceneX;
    const cy = this.sceneY;
    const labels = {
      orbit: "ORBIT / ROTATING ARRAY",
      tide: "TIDE / HORIZON SCAN",
      slice: "SLICE / DEPTH STACK",
    };
    ctx.save();
    ctx.font = `9px ${getComputedStyle(document.documentElement).getPropertyValue("--mono-font") || "monospace"}`;
    ctx.fillStyle = "rgba(243, 237, 221, 0.4)";
    ctx.textBaseline = "middle";
    const left = this.mobile ? 20 : cx - R * 1.16;
    const top = this.mobile ? this.sceneY + this.sceneR * 1.15 : cy - R * 1.18;
    ctx.fillText(labels[this.mode], left, top);
    const rightText = `R ${String(Math.round(R)).padStart(3, "0")} / 96 BPM`;
    ctx.textAlign = "right";
    ctx.fillText(rightText, this.mobile ? this.w - 20 : cx + R * 1.14, this.mobile ? top : cy + R * 1.2);
    ctx.restore();
  }
}

class EchoApp {
  constructor() {
    this.app = document.getElementById("app");
    this.canvas = document.getElementById("stage");
    this.lyricStage = document.getElementById("lyricStage");
    this.sectionIndex = document.getElementById("sectionIndex");
    this.sectionName = document.getElementById("sectionName");
    this.beatDots = [...document.querySelectorAll("#beatDots i")];
    this.startButton = document.getElementById("startButton");
    this.startLabel = document.getElementById("startLabel");
    this.playButton = document.getElementById("playButton");
    this.restartButton = document.getElementById("restartButton");
    this.muteButton = document.getElementById("muteButton");
    this.fullscreenButton = document.getElementById("fullscreenButton");
    this.scrubber = document.getElementById("scrubber");
    this.volumeSlider = document.getElementById("volumeSlider");
    this.timeCurrent = document.getElementById("timeCurrent");
    this.timeTotal = document.getElementById("timeTotal");
    this.statusText = document.getElementById("statusText");
    this.signalState = document.getElementById("signalState");
    this.lowMeter = document.getElementById("lowMeter");
    this.midMeter = document.getElementById("midMeter");
    this.highMeter = document.getElementById("highMeter");
    this.lowValue = document.getElementById("lowValue");
    this.midValue = document.getElementById("midValue");
    this.highValue = document.getElementById("highValue");
    this.fpsRead = document.getElementById("fpsRead");
    this.toast = document.getElementById("toast");
    this.modeButtons = [...document.querySelectorAll(".mode-btn")];

    this.audio = new EchoAudio();
    this.visual = new EchoVisual(this.canvas);
    this.lyricLines = [];
    this.currentLyricIndex = -1;
    this.currentSectionId = "";
    this.state = "idle";
    this.offset = 0;
    this.visualClock = 0;
    this.lastNow = performance.now();
    this.lastFpsTime = this.lastNow;
    this.fpsFrames = 0;
    this.toastTimer = 0;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    this.buildLyrics();
    this.bindEvents();
    this.applyQueryPreview();
    this.updateTransportUI();
    this.timeTotal.textContent = formatTime(TRACK.duration);
    this.timeTotal.dateTime = `PT${TRACK.duration}S`;
    this.scrubber.max = String(TRACK.duration);
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  buildLyrics() {
    LYRICS.forEach((entry, lineIndex) => {
      const el = document.createElement("p");
      el.className = "lyric-line";
      el.dataset.line = String(lineIndex);
      el.dataset.accent = entry.accent;
      el.setAttribute("aria-hidden", "true");
      const characters = Array.from(entry.text);
      const visibleCount = characters.filter((char) => char !== " ").length;
      const typeScale = entry.scale || (visibleCount > 15 ? 0.68 : visibleCount > 12 ? 0.78 : visibleCount > 9 ? 0.9 : 1);
      el.style.setProperty("--type-scale", String(typeScale));

      const chars = characters.map((char, charIndex) => {
        const span = document.createElement("span");
        const isSpace = char === " ";
        span.className = `lyric-char${isSpace ? " is-space" : ""}`;
        span.textContent = isSpace ? "\u00a0" : char;
        el.appendChild(span);
        return { el: span, charIndex, isSpace };
      });

      this.lyricStage.appendChild(el);
      this.lyricLines.push({ ...entry, el, chars, lineIndex });
    });
  }

  bindEvents() {
    this.startButton.addEventListener("click", () => this.startPlayback());
    this.playButton.addEventListener("click", () => this.togglePlayback());
    this.restartButton.addEventListener("click", () => this.restartPlayback());
    this.muteButton.addEventListener("click", () => this.toggleMute());
    this.fullscreenButton.addEventListener("click", () => this.toggleFullscreen());

    this.modeButtons.forEach((button) => {
      button.addEventListener("click", () => this.setMode(button.dataset.mode, true));
    });

    this.volumeSlider.addEventListener("input", () => {
      this.audio.setVolume(Number(this.volumeSlider.value));
      this.updateRangeFill(this.volumeSlider);
    });

    this.scrubber.addEventListener("input", () => {
      this.seekTo(Number(this.scrubber.value));
    });

    window.addEventListener("keydown", (event) => this.handleKeydown(event));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.state === "playing") {
        this.pausePlayback();
      }
    });

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    motionQuery.addEventListener?.("change", (event) => {
      this.reducedMotion = event.matches;
    });

    window.addEventListener("resize", () => {
      this.visual.resize();
    });
  }

  applyQueryPreview() {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    if (["orbit", "tide", "slice"].includes(mode)) {
      this.setMode(mode, false);
    }
    const previewTime = Number(params.get("t"));
    if (Number.isFinite(previewTime)) {
      this.offset = clamp(previewTime, 0, TRACK.duration);
      this.audio.baseOffset = this.offset;
      this.scrubber.value = String(this.offset);
      this.timeCurrent.textContent = formatTime(this.offset);
    }
    if (params.get("preview") === "1") {
      this.app.classList.add("is-preview");
    }
  }

  startPlayback() {
    try {
      if (this.state === "ended" || this.offset >= TRACK.duration - 0.03) {
        this.offset = 0;
        this.audio.restart();
      } else {
        this.audio.baseOffset = this.offset;
        this.audio.play();
      }
      this.state = "playing";
      this.app.classList.remove("is-preview");
      this.updateTransportUI();
    } catch (error) {
      this.showToast("浏览器未能启动音频，请点击页面后重试");
      console.error(error);
    }
  }

  togglePlayback() {
    if (this.state === "playing") {
      this.pausePlayback();
    } else {
      this.startPlayback();
    }
  }

  pausePlayback() {
    if (this.state !== "playing") return;
    this.audio.pause();
    this.offset = clamp(this.audio.getTime(), 0, TRACK.duration);
    this.state = "paused";
    this.updateTransportUI();
  }

  restartPlayback() {
    try {
      this.offset = 0;
      this.audio.restart();
      this.state = "playing";
      this.app.classList.remove("is-preview");
      this.updateTransportUI();
    } catch (error) {
      this.showToast("请先点击页面以启用声音");
      console.error(error);
    }
  }

  seekTo(value) {
    const target = clamp(value, 0, TRACK.duration);
    this.offset = target;
    this.audio.baseOffset = target;
    if (this.state === "playing") {
      this.audio.seek(target);
    } else {
      this.audio.seek(target);
      if (this.state === "ended" && target < TRACK.duration - 0.03) {
        this.state = "paused";
      }
    }
    this.updateTransportUI();
  }

  handleEnded() {
    this.audio.finish();
    this.offset = TRACK.duration;
    this.state = "ended";
    this.updateTransportUI();
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    this.updateTransportUI();
    this.showToast(this.audio.muted ? "已静音" : "声音已开启");
  }

  async toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await this.app.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      this.showToast("当前环境不支持全屏");
    }
  }

  setMode(mode, announce) {
    if (!["orbit", "tide", "slice"].includes(mode)) return;
    this.visual.mode = mode;
    this.app.dataset.mode = mode;
    this.modeButtons.forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    if (announce) {
      const names = { orbit: "轨道", tide: "潮汐", slice: "切片" };
      this.showToast(`${names[mode]}模式`);
    }
  }

  handleKeydown(event) {
    const target = event.target;
    const isInput = target instanceof HTMLInputElement;
    const isButton = target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;
    if (event.code === "Space" && !isInput && !isButton) {
      event.preventDefault();
      this.togglePlayback();
      return;
    }
    if (isInput) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      this.seekTo(this.offset + 5);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      this.seekTo(this.offset - 5);
    } else if (event.key.toLowerCase() === "m") {
      this.toggleMute();
    } else if (event.key.toLowerCase() === "f") {
      this.toggleFullscreen();
    } else if (["1", "2", "3"].includes(event.key)) {
      this.setMode(["orbit", "tide", "slice"][Number(event.key) - 1], true);
    }
  }

  updateTransportUI() {
    const isPlaying = this.state === "playing";
    this.app.classList.toggle("is-idle", this.state === "idle");
    this.app.classList.toggle("is-playing", isPlaying);
    this.app.classList.toggle("is-paused", this.state === "paused");
    this.app.classList.toggle("is-ended", this.state === "ended");
    this.app.classList.toggle("is-muted", this.audio.muted);
    this.playButton.setAttribute("aria-label", isPlaying ? "暂停" : this.state === "ended" ? "重播" : "播放");
    this.muteButton.setAttribute("aria-label", this.audio.muted ? "取消静音" : "静音");
    this.startLabel.textContent = this.state === "ended" ? "重播回声" : this.state === "paused" ? "继续回声" : "启动回声";
    this.statusText.textContent =
      this.state === "playing" ? "正在接收" : this.state === "paused" ? "信号暂停" : this.state === "ended" ? "回声结束" : "等待启动";
    this.signalState.textContent =
      this.state === "playing" ? "RECEIVING" : this.state === "paused" ? "HOLD" : this.state === "ended" ? "COMPLETE" : "STANDBY";
    this.updateRangeFill(this.scrubber);
    this.updateRangeFill(this.volumeSlider);
  }

  updateRangeFill(input) {
    const min = Number(input.min || 0);
    const max = Number(input.max || 1);
    const value = Number(input.value);
    const fill = clamp((value - min) / Math.max(0.0001, max - min)) * 100;
    input.style.setProperty("--range-fill", `${fill}%`);
  }

  updateLyrics(time, pulse, energy) {
    let index = this.lyricLines.findIndex((line) => time >= line.start && time < line.end);
    if (index < 0) {
      for (let lineIndex = this.lyricLines.length - 1; lineIndex >= 0; lineIndex -= 1) {
        if (time >= this.lyricLines[lineIndex].start) {
          index = lineIndex;
          break;
        }
      }
    }
    if (index < 0) index = 0;

    if (index !== this.currentLyricIndex) {
      this.currentLyricIndex = index;
      this.lyricLines.forEach((line, lineIndex) => {
        const active = lineIndex === index;
        line.el.classList.toggle("is-current", active);
        line.el.setAttribute("aria-hidden", String(!active));
      });
    }

    const line = this.lyricLines[index];
    const accentColor = COLORS[line.accent] || COLORS.paper;
    const local = time - line.start;
    const duration = Math.max(0.1, line.end - line.start);
    const visibleChars = line.chars.filter((char) => !char.isSpace);
    const hotIndex = Math.floor(clamp(local / duration, 0, 0.999) * visibleChars.length);
    const isTitleLine = line.lineIndex === 0;
    const stagger = isTitleLine ? 0.032 : visibleChars.length > 11 ? 0.045 : 0.058;
    const enterDuration = isTitleLine ? 0.38 : 0.64;
    const exitStart = line.end - 0.62;
    const out = clamp((time - exitStart) / 0.62);
    const outEase = easeInCubic(out);
    let visibleIndex = 0;

    for (const char of line.chars) {
      if (char.isSpace) continue;
      const p = clamp((local - visibleIndex * stagger) / enterDuration);
      const enter = easeOutCubic(p);
      const isHot = visibleIndex === hotIndex && local < duration - 0.45 && time >= line.start;
      const wave = Math.sin(local * 4.4 + visibleIndex * 0.52) * (0.4 + energy * 0.85) * (p > 0.82 ? 1 : 0.34);
      const y = (1 - enter) * 0.68 + outEase * 0.38 - wave * 0.46;
      const rotate = (1 - enter) * -7 + Math.sin(local * 2.2 + visibleIndex * 0.7) * 0.8 * (visibleIndex % 2 === 0 ? 1 : -1);
      const scale = 0.91 + enter * 0.09 + pulse * 0.026 + (isHot ? 0.06 : 0) - outEase * 0.055;
      const skew = (1 - enter) * 4 + (isHot ? Math.sin(local * 6.2) * 1.6 : 0);
      const opacity = clamp((0.14 + enter * 0.86) * (1 - outEase * 0.92));
      const blur = this.reducedMotion ? 0 : (1 - enter) * 7 + outEase * 5;

      char.el.style.setProperty("--char-color", isHot ? accentColor : COLORS.paper);
      char.el.style.setProperty("--char-opacity", opacity.toFixed(3));
      char.el.style.setProperty("--char-blur", `${blur.toFixed(2)}px`);
      char.el.style.setProperty("--char-y", `${y.toFixed(3)}em`);
      char.el.style.setProperty("--char-rotate", `${rotate.toFixed(2)}deg`);
      char.el.style.setProperty("--char-scale", scale.toFixed(3));
      char.el.style.setProperty("--char-skew", `${skew.toFixed(2)}deg`);
      visibleIndex += 1;
    }
  }

  updateHud(time, visual, now, playing) {
    const section = getSectionAt(time);
    if (section.id !== this.currentSectionId) {
      this.currentSectionId = section.id;
      this.sectionIndex.textContent = section.index;
      this.sectionName.textContent = section.label;
    }

    const beatIndex = Math.floor(time / TRACK.beat) % 4;
    this.beatDots.forEach((dot, dotIndex) => {
      dot.classList.toggle("is-on", playing && dotIndex === beatIndex);
    });

    this.scrubber.value = String(time);
    this.timeCurrent.textContent = formatTime(time);
    this.timeCurrent.dateTime = `PT${time.toFixed(2)}S`;
    this.updateRangeFill(this.scrubber);

    const bass = Math.round(clamp(visual.bass) * 100);
    const mid = Math.round(clamp(visual.mid) * 100);
    const treble = Math.round(clamp(visual.treble) * 100);
    this.lowMeter.style.width = `${bass}%`;
    this.midMeter.style.width = `${mid}%`;
    this.highMeter.style.width = `${treble}%`;
    this.lowValue.textContent = String(bass).padStart(2, "0");
    this.midValue.textContent = String(mid).padStart(2, "0");
    this.highValue.textContent = String(treble).padStart(2, "0");

    this.fpsFrames += 1;
    if (now - this.lastFpsTime >= 650) {
      const fps = Math.round((this.fpsFrames * 1000) / (now - this.lastFpsTime));
      this.fpsRead.textContent = `${Math.min(120, fps)} FPS`;
      this.fpsFrames = 0;
      this.lastFpsTime = now;
    }
  }

  showToast(message) {
    window.clearTimeout(this.toastTimer);
    this.toast.textContent = message;
    this.toast.classList.add("is-visible");
    this.toastTimer = window.setTimeout(() => {
      this.toast.classList.remove("is-visible");
    }, 1500);
  }

  loop(now) {
    const dt = Math.min((now - this.lastNow) / 1000, 0.05);
    this.lastNow = now;
    this.visualClock += dt;

    let time = this.offset;
    const playing = this.state === "playing";

    if (playing) {
      this.audio.scheduleAhead();
      time = this.audio.getTime();
      if (time >= TRACK.duration - 0.025) {
        this.handleEnded();
        time = TRACK.duration;
      } else {
        this.offset = time;
      }
    }

    const frame = playing ? this.audio.readFrame() : null;
    const visual = this.visual.render({
      time: playing ? time : this.visualClock,
      audioTime: time,
      playing,
      spectrum: frame?.frequency || null,
      waveform: frame?.waveform || null,
      section: getSectionAt(time),
      dt,
      reducedMotion: this.reducedMotion,
    });

    const lyricTime = this.state === "idle" && this.offset < 0.05 ? Math.min(4.49, this.visualClock + 0.34) : time;
    this.updateLyrics(lyricTime, visual.pulse, visual.energy);
    this.updateHud(time, visual, now, playing);
    requestAnimationFrame(this.loop);
  }
}

window.__echoApp = new EchoApp();
