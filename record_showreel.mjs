import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)));
const probeOnly = process.argv.includes("--probe");
const testMode = process.argv.includes("--test");
const keepTest = process.argv.includes("--keep-test");
const port = 9334;
const appPort = 4175;
const profileDir = resolve(root, ".chrome-record");
const recordingDir = resolve(root, "recordings");
const appRoot = `http://localhost:${appPort}`;
const appUrl = `${appRoot}/?preview=1&t=25&mode=orbit`;
const requestedFileName = testMode ? "echo-in-motion-test.mp4" : "echo-in-motion-showreel.mp4";
const stopAt = testMode ? 29.25 : 69.35;
const targetFps = 30;
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

const endCardCss = `
html, body {
  width: 1920px !important;
  height: 1080px !important;
  min-height: 0 !important;
  overflow: hidden !important;
}
.app {
  width: 1920px !important;
  height: 1080px !important;
  min-height: 0 !important;
  transform: translateY(-32px) !important;
}
#showreelEnd {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: clamp(56px, 5vw, 96px);
  overflow: hidden;
  background:
    linear-gradient(90deg, rgba(255, 92, 58, 0.08), transparent 34%),
    #070a0d;
  color: #f3eddd;
  opacity: 0;
  pointer-events: none;
  transition: opacity 620ms cubic-bezier(0.22, 1, 0.36, 1);
}
#showreelEnd::before {
  content: "";
  position: absolute;
  inset: 0;
  opacity: 0.16;
  background-image:
    linear-gradient(rgba(243, 237, 221, 0.09) 1px, transparent 1px),
    linear-gradient(90deg, rgba(243, 237, 221, 0.09) 1px, transparent 1px);
  background-size: 96px 96px;
}
#showreelEnd.is-visible { opacity: 1; }
.showreel-end-inner { position: relative; z-index: 1; width: min(1500px, 92vw); }
.showreel-end-kicker {
  color: #ff5c3a;
  font-family: "Cascadia Mono", Consolas, monospace;
  font-size: clamp(13px, 0.9vw, 18px);
  font-weight: 700;
}
.showreel-end-title {
  margin: clamp(18px, 2.2vw, 36px) 0 0;
  font-family: "Arial Black", "Microsoft YaHei", "PingFang SC", sans-serif;
  font-size: clamp(96px, 11.3vw, 220px);
  font-weight: 900;
  line-height: 0.98;
  letter-spacing: 0;
  opacity: 0;
  transform: translateY(30px);
  transition: opacity 520ms ease 90ms, transform 620ms cubic-bezier(0.22, 1, 0.36, 1) 90ms;
}
#showreelEnd.is-visible .showreel-end-title { opacity: 1; transform: translateY(0); }
.showreel-end-en {
  margin-top: clamp(12px, 1.5vw, 24px);
  color: #d7ff5f;
  font-family: "Arial Black", "Microsoft YaHei", "PingFang SC", sans-serif;
  font-size: clamp(28px, 3.1vw, 60px);
  font-weight: 900;
  line-height: 1;
}
.showreel-end-rule {
  width: 100%;
  height: 1px;
  margin: clamp(30px, 3.2vw, 58px) 0 clamp(18px, 2vw, 32px);
  background: rgba(243, 237, 221, 0.22);
}
.showreel-end-desc {
  margin: 0;
  font-size: clamp(20px, 1.7vw, 34px);
  font-weight: 700;
}
.showreel-end-tools {
  margin-top: clamp(12px, 1.2vw, 22px);
  color: rgba(243, 237, 221, 0.62);
  font-family: "Cascadia Mono", Consolas, monospace;
  font-size: clamp(11px, 0.78vw, 15px);
}
.showreel-end-badge {
  position: absolute;
  top: clamp(42px, 4vw, 76px);
  right: clamp(42px, 4vw, 76px);
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  color: rgba(243, 237, 221, 0.72);
  font-family: "Cascadia Mono", Consolas, monospace;
  font-size: clamp(10px, 0.72vw, 14px);
}
.showreel-end-badge::before {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #d7ff5f;
}
@media (prefers-reduced-motion: reduce) {
  #showreelEnd, .showreel-end-title { transition-duration: 1ms !important; }
}
`;

const endCardHtml = `
<div id="showreelEnd" aria-hidden="true">
  <div class="showreel-end-badge">70 SEC PLAYABLE EXPERIENCE</div>
  <div class="showreel-end-inner">
    <div class="showreel-end-kicker">MOTION STUDY / 01</div>
    <h1 class="showreel-end-title">轨道来信</h1>
    <div class="showreel-end-en">ECHO IN MOTION</div>
    <div class="showreel-end-rule"></div>
    <p class="showreel-end-desc">音乐可视化与歌词动效网页</p>
    <div class="showreel-end-tools">HTML / CSS / JAVASCRIPT / WEB AUDIO API / CANVAS 2D</div>
  </div>
</div>
`;

function boxesIn(buffer, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({ type, offset, size, header, payload: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

function inspectMp4(filePath) {
  const buffer = readFileSync(filePath);
  const top = boxesIn(buffer, 0, buffer.length);
  const moov = top.find((box) => box.type === "moov");
  const result = {
    fragmented: top.some((box) => box.type === "moof"),
    movieTimescale: null,
    movieDurationTicks: null,
    headerDuration: null,
    tracks: [],
    videoFrames: 0,
    audioFrames: 0,
    videoLastTfdtTicks: 0,
    audioLastTfdtTicks: 0,
    videoTimescale: null,
    audioTimescale: null,
  };
  const trackKinds = new Map();

  if (moov) {
    const moovChildren = boxesIn(buffer, moov.payload, moov.end);
    const mvhd = moovChildren.find((box) => box.type === "mvhd");
    if (mvhd) {
      const version = buffer[mvhd.payload];
      const timescale = version === 1 ? buffer.readUInt32BE(mvhd.payload + 20) : buffer.readUInt32BE(mvhd.payload + 12);
      const duration = version === 1 ? Number(buffer.readBigUInt64BE(mvhd.payload + 24)) : buffer.readUInt32BE(mvhd.payload + 16);
      result.movieTimescale = timescale;
      result.movieDurationTicks = duration;
      result.headerDuration = duration / timescale;
    }
    for (const [trackIndex, trak] of moovChildren.filter((box) => box.type === "trak").entries()) {
      const trakChildren = boxesIn(buffer, trak.payload, trak.end);
      const tkhd = trakChildren.find((box) => box.type === "tkhd");
      const mdia = trakChildren.find((box) => box.type === "mdia");
      const mdiaChildren = mdia ? boxesIn(buffer, mdia.payload, mdia.end) : [];
      const mdhd = mdiaChildren.find((box) => box.type === "mdhd");
      const hdlr = mdiaChildren.find((box) => box.type === "hdlr");
      if (!mdhd) continue;
      const tkhdVersion = tkhd ? buffer[tkhd.payload] : 0;
      const trackId = tkhd ? buffer.readUInt32BE(tkhd.payload + (tkhdVersion === 1 ? 20 : 12)) : trackIndex + 1;
      const kind = hdlr ? buffer.toString("ascii", hdlr.payload + 8, hdlr.payload + 12) : "unknown";
      const version = buffer[mdhd.payload];
      const timescale = version === 1 ? buffer.readUInt32BE(mdhd.payload + 20) : buffer.readUInt32BE(mdhd.payload + 12);
      const duration = version === 1 ? Number(buffer.readBigUInt64BE(mdhd.payload + 24)) : buffer.readUInt32BE(mdhd.payload + 16);
      result.tracks.push({ index: trackIndex, trackId, kind, timescale, durationTicks: duration, duration: duration / timescale });
      trackKinds.set(trackId, kind);
      if (kind === "vide") result.videoTimescale = timescale;
      if (kind === "soun") result.audioTimescale = timescale;
    }
  }

  for (const moof of top.filter((box) => box.type === "moof")) {
    const trafs = boxesIn(buffer, moof.payload, moof.end).filter((box) => box.type === "traf");
    trafs.forEach((traf) => {
      const children = boxesIn(buffer, traf.payload, traf.end);
      const tfhd = children.find((box) => box.type === "tfhd");
      const tfdt = children.find((box) => box.type === "tfdt");
      const trun = children.find((box) => box.type === "trun");
      if (!tfhd || !tfdt || !trun) return;
      const trackId = buffer.readUInt32BE(tfhd.payload + 4);
      const kind = trackKinds.get(trackId);
      const version = buffer[tfdt.payload];
      const baseTicks = version === 1 ? Number(buffer.readBigUInt64BE(tfdt.payload + 4)) : buffer.readUInt32BE(tfdt.payload + 4);
      const sampleCount = buffer.readUInt32BE(trun.payload + 4);
      if (kind === "vide") {
        result.videoFrames += sampleCount;
        result.videoLastTfdtTicks = Math.max(result.videoLastTfdtTicks, baseTicks);
      } else if (kind === "soun") {
        result.audioFrames += sampleCount;
        result.audioLastTfdtTicks = Math.max(result.audioLastTfdtTicks, baseTicks);
      }
    });
  }

  return result;
}

function patchFragmentedMp4Duration(filePath, durationSeconds) {
  const buffer = readFileSync(filePath);
  const top = boxesIn(buffer, 0, buffer.length);
  const moov = top.find((box) => box.type === "moov");
  if (!moov) throw new Error("MP4 is missing a moov box");
  const moovChildren = boxesIn(buffer, moov.payload, moov.end);
  const mvhd = moovChildren.find((box) => box.type === "mvhd");
  if (!mvhd) throw new Error("MP4 is missing an mvhd box");
  const mvhdVersion = buffer[mvhd.payload];
  const movieTimescale = mvhdVersion === 1 ? buffer.readUInt32BE(mvhd.payload + 20) : buffer.readUInt32BE(mvhd.payload + 12);
  const movieTicks = Math.round(durationSeconds * movieTimescale);
  if (mvhdVersion === 1) buffer.writeBigUInt64BE(BigInt(movieTicks), mvhd.payload + 24);
  else buffer.writeUInt32BE(movieTicks, mvhd.payload + 16);

  for (const trak of moovChildren.filter((box) => box.type === "trak")) {
    const trakChildren = boxesIn(buffer, trak.payload, trak.end);
    const tkhd = trakChildren.find((box) => box.type === "tkhd");
    if (tkhd) {
      const version = buffer[tkhd.payload];
      if (version === 1) buffer.writeBigUInt64BE(BigInt(movieTicks), tkhd.payload + 28);
      else buffer.writeUInt32BE(movieTicks, tkhd.payload + 20);
    }
    const mdia = trakChildren.find((box) => box.type === "mdia");
    const mdhd = mdia ? boxesIn(buffer, mdia.payload, mdia.end).find((box) => box.type === "mdhd") : null;
    if (mdhd) {
      const version = buffer[mdhd.payload];
      const mediaTimescale = version === 1 ? buffer.readUInt32BE(mdhd.payload + 20) : buffer.readUInt32BE(mdhd.payload + 12);
      const mediaTicks = Math.round(durationSeconds * mediaTimescale);
      if (version === 1) buffer.writeBigUInt64BE(BigInt(mediaTicks), mdhd.payload + 24);
      else buffer.writeUInt32BE(mediaTicks, mdhd.payload + 16);
    }
  }
  writeFileSync(filePath, buffer);
  return inspectMp4(filePath);
}

const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Users\\zhang\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const chrome = chromeCandidates.find((candidate) => existsSync(candidate));
if (!chrome) throw new Error("Chrome or Edge was not found. Set CHROME_PATH and run again.");

if (resolve(profileDir).startsWith(`${root}${sep}`) && basename(profileDir) === ".chrome-record" && existsSync(profileDir)) {
  rmSync(profileDir, { recursive: true, force: true });
}
if (!existsSync(recordingDir)) mkdirSync(recordingDir, { recursive: true });

class CdpClient {
  constructor(url) {
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.socket = new WebSocket(url);
    this.ready = new Promise((resolveReady, rejectReady) => {
      this.socket.addEventListener("open", resolveReady, { once: true });
      this.socket.addEventListener("error", rejectReady, { once: true });
    });
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${message.error.message}: ${message.error.data || ""}`));
        else pending.resolve(message.result);
        return;
      }
      const handlers = this.listeners.get(message.method) || [];
      handlers.forEach((handler) => handler(message.params));
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolvePromise, rejectPromise) => {
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    const handlers = this.listeners.get(method) || [];
    handlers.push(handler);
    this.listeners.set(method, handlers);
  }

  close() {
    this.socket.close();
  }
}

async function waitForDebugger() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome may need a moment to expose its DevTools endpoint.
    }
    await sleep(100);
  }
  throw new Error("Chrome DevTools endpoint did not become available");
}

async function waitForServer() {
  for (let attempt = 0; attempt < 45; attempt += 1) {
    try {
      const response = await fetch(appRoot);
      if (response.ok) return;
    } catch {
      // The static server may need a moment to bind its port.
    }
    await sleep(100);
  }
  throw new Error("Static recording server did not start");
}

const server = spawn(process.execPath, ["server.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(appPort) },
  stdio: "ignore",
});

const browser = spawn(
  chrome,
  [
    "--headless=new",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-features=CalculateNativeWinOcclusion",
    "--autoplay-policy=no-user-gesture-required",
    "--auto-accept-this-tab-capture",
    "--allow-http-screen-capture",
    "--enable-usermedia-screen-capturing",
    "--auto-select-tab-capture-source-by-title=轨道来信 · Echo in Motion",
    "--window-size=1942,1178",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const errors = [];
let client;

try {
  await waitForServer();
  const wsUrl = await waitForDebugger();
  client = new CdpClient(wsUrl);
  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("Log.enable");
  await client.send("Emulation.setDeviceMetricsOverride", {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
  });

  client.on("Runtime.exceptionThrown", (event) => {
    errors.push(event.exceptionDetails?.text || "Runtime exception");
  });
  client.on("Log.entryAdded", (event) => {
    if (event.entry?.level === "error") errors.push(event.entry.text);
  });

  const evaluate = async (expression, userGesture = false) => {
    const result = await client.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
      throw new Error(detail || "Evaluation failed");
    }
    return result.result.value;
  };

  const waitForApp = async () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await sleep(100);
      try {
        if (await evaluate("Boolean(window.__echoApp)")) return true;
      } catch {
        // Navigation briefly replaces the execution context.
      }
    }
    return false;
  };

  await client.send("Page.navigate", { url: appUrl });
  if (!(await waitForApp())) throw new Error("Echo in Motion did not initialize");
  await sleep(500);

  const getDisplayMediaOptions = `{
    video: {
      displaySurface: "browser",
      cursor: "never",
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: ${targetFps}, max: ${targetFps} }
    },
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
      sampleRate: { ideal: 48000 }
    },
    preferCurrentTab: true,
    selfBrowserSurface: "include",
    surfaceSwitching: "exclude",
    systemAudio: "include"
  }`;

  if (probeOnly) {
    const probe = await evaluate(
      `(async () => {
        try {
          const stream = await navigator.mediaDevices.getDisplayMedia(${getDisplayMediaOptions});
          const info = {
            videoTracks: stream.getVideoTracks().map((track) => ({
              label: track.label,
              settings: track.getSettings(),
              muted: track.muted,
              readyState: track.readyState
            })),
            audioTracks: stream.getAudioTracks().map((track) => ({
              label: track.label,
              settings: track.getSettings(),
              muted: track.muted,
              readyState: track.readyState
            })),
            mediaRecorder: {
              vp9: MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus"),
              webm: MediaRecorder.isTypeSupported("video/webm"),
              mp4: MediaRecorder.isTypeSupported("video/mp4"),
              mp4h264: MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.42E01E,mp4a.40.2"),
              mp4avc: MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.640033,mp4a.40.2"),
              mp4avc3: MediaRecorder.isTypeSupported("video/mp4;codecs=avc3.640033,mp4a.40.2"),
              userAgent: navigator.userAgent
            }
          };
          stream.getTracks().forEach((track) => track.stop());
          return { ok: true, info };
        } catch (error) {
          return { ok: false, name: error.name, message: error.message };
        }
      })()`,
      true,
    );
    console.log(JSON.stringify({ probe, errors }, null, 2));
    if (!probe.ok || !probe.info.videoTracks.length || !probe.info.audioTracks.length) process.exitCode = 1;
  } else {
    try {
      await client.send("Browser.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: recordingDir,
        eventsEnabled: false,
      });
    } catch {
      await client.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: recordingDir });
    }

    for (const candidate of [requestedFileName, requestedFileName.replace(/\.mp4$/, ".webm")]) {
      const candidatePath = resolve(recordingDir, candidate);
      if (candidatePath.startsWith(`${recordingDir}${sep}`) && existsSync(candidatePath)) unlinkSync(candidatePath);
    }

    await evaluate(`(() => {
      if (document.getElementById("showreelEnd")) return true;
      const style = document.createElement("style");
      style.id = "showreelStyle";
      style.textContent = ${JSON.stringify(endCardCss)};
      document.head.appendChild(style);
      document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(endCardHtml)});
      return true;
    })()`);

    const directorMarks = testMode
      ? [{ t: 27.55, type: "pulse", x: 1580, y: 540 }]
      : [
          { t: 26.8, type: "pointer", x: 1510, y: 530 },
          { t: 27.55, type: "pulse", x: 1580, y: 540 },
          { t: 31.2, type: "pointer", x: 1680, y: 650 },
          { t: 35.0, type: "mode", mode: "tide" },
          { t: 35.05, type: "pointer", x: 1460, y: 610 },
          { t: 37.55, type: "pulse", x: 1710, y: 470 },
          { t: 41.0, type: "pointer", x: 1550, y: 680 },
          { t: 45.0, type: "mode", mode: "slice" },
          { t: 45.05, type: "pointer", x: 1700, y: 460 },
          { t: 48.2, type: "pointer", x: 1470, y: 620 },
          { t: 50.1, type: "pulse", x: 1560, y: 500 },
          { t: 55.0, type: "mode", mode: "orbit" },
          { t: 55.05, type: "pointer", x: 1640, y: 600 },
          { t: 56.45, type: "pulse", x: 1510, y: 500 },
          { t: 60.0, type: "pointer", x: 1410, y: 640 },
          { t: 65.05, type: "endcard" },
        ];

    const startInfo = await evaluate(
      `(async () => {
        try {
          const app = window.__echoApp;
          const stream = await navigator.mediaDevices.getDisplayMedia(${getDisplayMediaOptions});
          const videoTrack = stream.getVideoTracks()[0];
          const audioTrack = stream.getAudioTracks()[0];
          if (!videoTrack || !audioTrack) throw new Error("The capture stream is missing video or audio");

          const meterContext = new AudioContext({ sampleRate: 48000 });
          await meterContext.resume();
          const meterSource = meterContext.createMediaStreamSource(stream);
          const analyser = meterContext.createAnalyser();
          analyser.fftSize = 2048;
          const silentSink = meterContext.createGain();
          silentSink.gain.value = 0;
          const meterData = new Float32Array(analyser.fftSize);
          meterSource.connect(analyser);
          analyser.connect(silentSink);
          silentSink.connect(meterContext.destination);

          const meter = {
            peak: 0,
            sumRms: 0,
            count: 0,
            sample() {
              analyser.getFloatTimeDomainData(meterData);
              let peak = 0;
              let sumSquares = 0;
              for (let i = 0; i < meterData.length; i += 1) {
                const value = meterData[i];
                const magnitude = Math.abs(value);
                if (magnitude > peak) peak = magnitude;
                sumSquares += value * value;
              }
              const rms = Math.sqrt(sumSquares / meterData.length);
              this.peak = Math.max(this.peak, peak);
              this.sumRms += rms;
              this.count += 1;
              return { peak, rms, maxPeak: this.peak, avgRms: this.sumRms / Math.max(1, this.count), samples: this.count };
            },
            snapshot() {
              return { maxPeak: this.peak, avgRms: this.sumRms / Math.max(1, this.count), samples: this.count };
            }
          };

          const mimeCandidates = [
            "video/mp4;codecs=avc3.640033,mp4a.40.2",
            "video/mp4;codecs=avc3.4D402A,mp4a.40.2",
            "video/mp4;codecs=avc1.640033,mp4a.40.2",
            "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
            "video/mp4",
            "video/webm;codecs=vp9,opus",
            "video/webm"
          ];
          const mimeType = mimeCandidates.find((candidate) => MediaRecorder.isTypeSupported(candidate));
          if (!mimeType) throw new Error("No supported MediaRecorder MIME type");
          const downloadName = ${JSON.stringify(requestedFileName)}.replace(/\\.mp4$/, mimeType.startsWith("video/mp4") ? ".mp4" : ".webm");
          const recorder = new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 14000000,
            audioBitsPerSecond: 320000
          });
          const chunks = [];
          recorder.addEventListener("dataavailable", (event) => {
            if (event.data && event.data.size) chunks.push(event.data);
          });

          window.__recording = {
            stream,
            recorder,
            chunks,
            mimeType,
            downloadName,
            meterContext,
            meter,
            directorLog: []
          };

          const finalMarks = ${JSON.stringify(directorMarks)};
          const directorLog = window.__recording.directorLog;
          const stage = document.getElementById("stage");
          const movePointer = (x, y) => stage.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, bubbles: true }));
          const triggerPulse = (x, y) => stage.dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: y, bubbles: true }));
          let markIndex = 0;
          const direct = () => {
            const t = app.audio.getTime();
            while (markIndex < finalMarks.length && t >= finalMarks[markIndex].t) {
              const mark = finalMarks[markIndex];
              if (mark.type === "pointer") movePointer(mark.x, mark.y);
              else if (mark.type === "pulse") triggerPulse(mark.x, mark.y);
              else if (mark.type === "mode") app.setMode(mark.mode, false);
              else if (mark.type === "endcard") {
                document.getElementById("showreelEnd")?.classList.add("is-visible");
                app.app.classList.add("is-ended");
              }
              directorLog.push({
                mark: mark.t,
                actual: Number(t.toFixed(3)),
                type: mark.type,
                value: mark.mode || null,
                mode: app.visual.mode
              });
              markIndex += 1;
            }
            if (t < ${testMode ? "29.6" : "69.6"} && app.state === "playing") requestAnimationFrame(direct);
          };

          recorder.start(1000);
          app.setMode("orbit", false);
          app.startPlayback();
          requestAnimationFrame(direct);

          return {
            mimeType,
            downloadName,
            recorderState: recorder.state,
            video: {
              label: videoTrack.label,
              settings: videoTrack.getSettings(),
              muted: videoTrack.muted,
              readyState: videoTrack.readyState
            },
            audio: {
              label: audioTrack.label,
              settings: audioTrack.getSettings(),
              muted: audioTrack.muted,
              readyState: audioTrack.readyState
            },
            layout: (() => {
              const appRect = document.getElementById("app").getBoundingClientRect();
              const transportRect = document.querySelector(".transport").getBoundingClientRect();
              return {
                innerWidth: window.innerWidth,
                innerHeight: window.innerHeight,
                app: { top: appRect.top, left: appRect.left, width: appRect.width, height: appRect.height },
                transport: { top: transportRect.top, bottom: transportRect.bottom, height: transportRect.height },
                scrollHeight: document.documentElement.scrollHeight
              };
            })(),
            audioContextState: meterContext.state,
            startTrackTime: app.audio.getTime()
          };
        } catch (error) {
          return { ok: false, name: error.name, message: error.message, stack: error.stack };
        }
      })()`,
      true,
    );

    if (!startInfo || startInfo.ok === false) {
      throw new Error(`Recording failed to start: ${startInfo?.name || "Error"}: ${startInfo?.message || "Unknown error"}`);
    }

    const recordingPath = resolve(recordingDir, startInfo.downloadName);
    if (!recordingPath.startsWith(`${recordingDir}${sep}`)) throw new Error("Unsafe recording output path");

    let lastStatus = { t: startInfo.startTrackTime, state: "playing", mode: "orbit" };
    let meterPeak = 0;
    let meterRmsMax = 0;
    let meterRmsTotal = 0;
    let meterSamples = 0;
    const deadline = Date.now() + (testMode ? 10000 : 48500);

    while (Date.now() < deadline) {
      await sleep(120);
      const status = await evaluate(`(() => {
        const app = window.__echoApp;
        const meter = window.__recording.meter.sample();
        return {
          t: app.audio.getTime(),
          state: app.state,
          mode: app.visual.mode,
          recorderState: window.__recording.recorder.state,
          meter
        };
      })()`);
      lastStatus = status;
      meterPeak = Math.max(meterPeak, status.meter.peak || 0);
      meterRmsMax = Math.max(meterRmsMax, status.meter.rms || 0);
      meterRmsTotal += status.meter.rms || 0;
      meterSamples += 1;
      if (status.state === "ended" || status.t >= stopAt) break;
    }

    if (lastStatus.state !== "ended" && lastStatus.t < stopAt - 0.2) {
      throw new Error(`Recording stopped before the target: ${lastStatus.t.toFixed(2)} / ${stopAt}`);
    }

    const finalize = await evaluate(`(async () => {
      const recording = window.__recording;
      if (recording.recorder.state !== "inactive") {
        await new Promise((resolveStop) => {
          recording.recorder.addEventListener("stop", resolveStop, { once: true });
          recording.recorder.stop();
        });
      }
      const blob = new Blob(recording.chunks, { type: recording.mimeType.split(";")[0] });
      const size = blob.size;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = recording.downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      const snapshot = recording.meter.snapshot();
      recording.stream.getTracks().forEach((track) => track.stop());
      if (recording.meterContext.state !== "closed") await recording.meterContext.close();
      return {
        size,
        chunks: recording.chunks.length,
        downloadName: recording.downloadName,
        meter: snapshot,
        directorLog: recording.directorLog
      };
    })()`);

    let fileSize = 0;
    let stableChecks = 0;
    let previousSize = -1;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await sleep(100);
      if (!existsSync(recordingPath)) continue;
      fileSize = statSync(recordingPath).size;
      if (fileSize > 0 && fileSize === previousSize) stableChecks += 1;
      else stableChecks = 0;
      previousSize = fileSize;
      if (stableChecks >= 4) break;
    }
    if (!existsSync(recordingPath) || fileSize < 100000) {
      throw new Error(`Recording download did not complete: ${fileSize} bytes`);
    }

    const validation = await evaluate(
      `(async () => {
        const url = ${JSON.stringify(`${appRoot}/recordings/${startInfo.downloadName}`)} + "?v=" + Date.now();
        const video = document.createElement("video");
        video.preload = "metadata";
        video.muted = true;
        video.src = url;
        document.body.appendChild(video);
        const metadata = await new Promise((resolveMetadata) => {
          const timer = window.setTimeout(() => resolveMetadata({ error: "metadata timeout" }), 12000);
          video.addEventListener("loadedmetadata", () => {
            window.clearTimeout(timer);
            resolveMetadata({
              duration: video.duration,
              width: video.videoWidth,
              height: video.videoHeight,
              readyState: video.readyState
            });
          }, { once: true });
          video.addEventListener("error", () => {
            window.clearTimeout(timer);
            resolveMetadata({ error: video.error?.message || "video error" });
          }, { once: true });
        });
        video.remove();

        let audio = null;
        try {
          const response = await fetch(url, { cache: "no-store" });
          const bytes = await response.arrayBuffer();
          const audioContext = new AudioContext({ sampleRate: 48000 });
          const buffer = await audioContext.decodeAudioData(bytes.slice(0));
          let peak = 0;
          let sumSquares = 0;
          let count = 0;
          for (let channel = 0; channel < Math.min(2, buffer.numberOfChannels); channel += 1) {
            const data = buffer.getChannelData(channel);
            for (let i = 0; i < data.length; i += 19) {
              const value = data[i];
              const magnitude = Math.abs(value);
              if (magnitude > peak) peak = magnitude;
              sumSquares += value * value;
              count += 1;
            }
          }
          audio = {
            duration: buffer.duration,
            sampleRate: buffer.sampleRate,
            channels: buffer.numberOfChannels,
            peak,
            rms: Math.sqrt(sumSquares / Math.max(1, count))
          };
          await audioContext.close();
        } catch (error) {
          audio = { error: error.name + ": " + error.message };
        }
        return { metadata, audio };
      })()`,
      true,
    );

    let mp4Info = recordingPath.toLowerCase().endsWith(".mp4") ? inspectMp4(recordingPath) : null;
    let containerPatched = false;
    if (
      mp4Info?.fragmented &&
      Number.isFinite(validation.audio?.duration) &&
      Number.isFinite(validation.metadata?.duration) &&
      Math.abs(validation.metadata.duration - validation.audio.duration) > 0.25
    ) {
      const initialMetadata = validation.metadata;
      mp4Info = patchFragmentedMp4Duration(recordingPath, validation.audio.duration);
      containerPatched = true;
      validation.initialMetadata = initialMetadata;
      validation.metadata = await evaluate(
        `(async () => {
          const url = ${JSON.stringify(`${appRoot}/recordings/${startInfo.downloadName}`)} + "?v=" + Date.now() + "-patched";
          const video = document.createElement("video");
          video.preload = "metadata";
          video.muted = true;
          video.src = url;
          document.body.appendChild(video);
          const metadata = await new Promise((resolveMetadata) => {
            const timer = window.setTimeout(() => resolveMetadata({ error: "metadata timeout" }), 12000);
            video.addEventListener("loadedmetadata", () => {
              window.clearTimeout(timer);
              resolveMetadata({
                duration: video.duration,
                width: video.videoWidth,
                height: video.videoHeight,
                readyState: video.readyState
              });
            }, { once: true });
            video.addEventListener("error", () => {
              window.clearTimeout(timer);
              resolveMetadata({ error: video.error?.message || "video error" });
            }, { once: true });
          });
          video.remove();
          return metadata;
        })()`,
        true,
      );
    }

    const deliveredDuration = validation.audio?.duration || validation.metadata?.duration || 0;
    const playbackDuration = Math.max(0.001, lastStatus.t - startInfo.startTrackTime);
    const estimatedVideoFps = mp4Info?.videoFrames ? mp4Info.videoFrames / playbackDuration : null;
    const averageContainerFps = mp4Info?.videoFrames ? mp4Info.videoFrames / Math.max(0.001, deliveredDuration) : null;
    const actualFileSize = statSync(recordingPath).size;
    const testFileRemoved = testMode && !keepTest
      ? (() => {
          if (recordingPath.startsWith(`${recordingDir}${sep}`) && existsSync(recordingPath)) unlinkSync(recordingPath);
          return !existsSync(recordingPath);
        })()
      : false;

    const report = {
      mode: testMode ? "test" : "showreel",
      startInfo,
      audioMeter: {
        peak: meterPeak,
        rmsMax: meterRmsMax,
        avgRms: meterRmsTotal / Math.max(1, meterSamples),
        samples: meterSamples,
        recorderSnapshot: finalize.meter,
      },
      directorLog: finalize.directorLog,
      lastStatus,
      output: {
        path: recordingPath,
        name: startInfo.downloadName,
        bytes: actualFileSize,
        chunks: finalize.chunks,
        kept: !testMode,
        testFileRemoved,
        containerPatched,
      },
      mp4Info,
      estimatedVideoFps,
      averageContainerFps,
      validation,
      errors,
      assertions: {
        capturedVideoFormat:
          startInfo.video.settings.width === 1920 &&
          startInfo.video.settings.height === 1080 &&
          startInfo.video.settings.frameRate === targetFps,
        frameRateSufficient: !mp4Info || estimatedVideoFps >= targetFps * 0.8,
        capturedTabAudio: startInfo.audio.label === "Tab audio" && startInfo.audio.readyState === "live",
        audioSignalPresent: meterPeak > 0.005 && meterRmsTotal / Math.max(1, meterSamples) > 0.0003,
        fileWritten: actualFileSize > 100000,
        metadataValid:
          !validation.metadata.error &&
          validation.metadata.width === 1920 &&
          validation.metadata.height === 1080 &&
          Number.isFinite(validation.metadata.duration) &&
          validation.metadata.duration >= (testMode ? 4 : 42),
        decodedAudioPresent: !validation.audio?.error && validation.audio?.peak > 0.005 && validation.audio?.rms > 0.0003,
        noRuntimeErrors: errors.length === 0,
      },
    };

    console.log(JSON.stringify(report, null, 2));
    if (Object.values(report.assertions).some((value) => !value)) process.exitCode = 1;
  }
} finally {
  client?.close();
  browser.kill();
  server.kill();
  await sleep(600);
  if (resolve(profileDir).startsWith(`${root}${sep}`) && basename(profileDir) === ".chrome-record" && existsSync(profileDir)) {
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Chrome can briefly keep profile files open after exit.
    }
  }
}
