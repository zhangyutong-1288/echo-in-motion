import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)));
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Users\\zhang\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const chrome = chromeCandidates.find((candidate) => existsSync(candidate));
if (!chrome) {
  console.error("Chrome or Edge was not found. Set CHROME_PATH to a Chromium executable and run again.");
  process.exit(1);
}
const port = 9333;
const appPort = 4174;
const profileDir = resolve(root, ".chrome-verify");
const screenshotDir = resolve(root, "screenshots");
const appRoot = `http://localhost:${appPort}`;
const appUrl = `${appRoot}/?preview=1&t=27.2&mode=orbit`;
const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

if (resolve(profileDir).startsWith(`${root}${sep}`) && basename(profileDir) === ".chrome-verify" && existsSync(profileDir)) {
  rmSync(profileDir, { recursive: true, force: true });
}
if (!existsSync(screenshotDir)) mkdirSync(screenshotDir, { recursive: true });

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
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome may need a short moment to expose the DevTools endpoint.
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
      // The static server may need a short moment to bind its port.
    }
    await sleep(100);
  }
  throw new Error("Static verification server did not start");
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
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--autoplay-policy=no-user-gesture-required",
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
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  client.on("Runtime.exceptionThrown", (event) => {
    errors.push(event.exceptionDetails?.text || "Runtime exception");
  });
  client.on("Log.entryAdded", (event) => {
    if (event.entry?.level === "error") errors.push(event.entry.text);
  });

  const evaluate = async (expression) => {
    const result = await client.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || "Evaluation failed");
    }
    return result.result.value;
  };

  const waitForApp = async () => {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      await sleep(100);
      try {
        if (await evaluate("Boolean(window.__echoApp)")) return true;
      } catch {
        // Navigation can briefly replace the execution context while the next document loads.
      }
    }
    return false;
  };

  await client.send("Page.navigate", { url: `${appRoot}/` });
  if (!(await waitForApp())) throw new Error("Idle page did not initialize in the browser");
  await sleep(900);
  const desktopIdleShot = await client.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(resolve(screenshotDir, "desktop-idle.png"), Buffer.from(desktopIdleShot.data, "base64"));

  await client.send("Page.navigate", { url: appUrl });
  if (!(await waitForApp())) throw new Error("EchoApp did not initialize in the browser");
  await sleep(250);

  const initial = await evaluate(`(() => {
    const app = window.__echoApp;
    const modeRect = document.querySelector(".mode-switch").getBoundingClientRect();
    return {
      state: app.state,
      time: app.offset,
      mode: app.visual.mode,
      lyric: document.querySelector(".lyric-line.is-current")?.textContent,
      section: document.getElementById("sectionName").textContent,
      inner: [window.innerWidth, window.innerHeight],
      modeRight: Math.round(modeRect.right),
      startDisplay: getComputedStyle(document.getElementById("startButton")).display
    };
  })()`);

  await evaluate(`document.getElementById("startButton").click(); true`);
  await sleep(1350);
  const playing = await evaluate(`(() => {
    const app = window.__echoApp;
    const frame = app.audio.readFrame();
    const analyserPeak = frame ? Math.max(...frame.frequency) : 0;
    const visualPeak = Math.max(...app.visual.smooth);
    const average = (start, end) => {
      if (!frame) return 0;
      let total = 0;
      for (let i = start; i < end; i += 1) total += frame.frequency[i];
      return Math.round(total / Math.max(1, end - start));
    };
    return {
      state: app.state,
      time: app.audio.getTime(),
      offset: app.offset,
      ctxState: app.audio.ctx?.state,
      scheduled: app.audio.scheduled,
      activeNodes: app.audio.nodes.size,
      lyric: document.querySelector(".lyric-line.is-current")?.textContent,
      section: document.getElementById("sectionName").textContent,
      analyserPeak,
      visualPeak,
      bands: { low: average(2, 14), mid: average(20, 120), high: average(140, 340) }
    };
  })()`);
  const desktopOrbitShot = await client.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(resolve(screenshotDir, "desktop-orbit.png"), Buffer.from(desktopOrbitShot.data, "base64"));

  await evaluate(`window.__echoApp.togglePlayback(); true`);
  await sleep(350);
  const paused = await evaluate(`(() => {
    const app = window.__echoApp;
    return { state: app.state, time: app.offset, ctxState: app.audio.ctx?.state };
  })()`);
  await sleep(450);
  const pausedLater = await evaluate(`window.__echoApp.offset`);

  await evaluate(`window.__echoApp.togglePlayback(); true`);
  await sleep(700);
  const resumed = await evaluate(`(() => {
    const app = window.__echoApp;
    return { state: app.state, time: app.offset, ctxState: app.audio.ctx?.state };
  })()`);

  await evaluate(`window.__echoApp.seekTo(35.0); true`);
  await sleep(750);
  const sought = await evaluate(`(() => {
    const app = window.__echoApp;
    return {
      state: app.state,
      time: app.offset,
      lyric: document.querySelector(".lyric-line.is-current")?.textContent,
      section: document.getElementById("sectionName").textContent
    };
  })()`);

  await evaluate(`window.__echoApp.setMode("slice", false); window.__echoApp.seekTo(57.2); true`);
  await sleep(900);
  const sliceBands = await evaluate(`(() => {
    const frame = window.__echoApp.audio.readFrame();
    if (!frame) return { low: 0, mid: 0, high: 0 };
    const average = (start, end) => {
      let total = 0;
      for (let i = start; i < end; i += 1) total += frame.frequency[i];
      return Math.round(total / Math.max(1, end - start));
    };
    return { low: average(2, 14), mid: average(20, 120), high: average(140, 340) };
  })()`);
  const desktopSliceShot = await client.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(resolve(screenshotDir, "desktop-slice.png"), Buffer.from(desktopSliceShot.data, "base64"));

  await evaluate(`window.__echoApp.setMode("tide", false); window.__echoApp.pausePlayback(); window.__echoApp.seekTo(36.4); true`);
  await client.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await sleep(800);

  const mobile = await evaluate(`(() => {
    const rect = (selector) => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height) };
    };
    const app = window.__echoApp;
    return {
      inner: [window.innerWidth, window.innerHeight],
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      modeSwitch: rect(".mode-switch"),
      lyric: rect(".lyric-panel"),
      transport: rect(".transport"),
      currentLyric: document.querySelector(".lyric-line.is-current")?.textContent,
      mode: app.visual.mode,
      scene: { x: Math.round(app.visual.sceneX), y: Math.round(app.visual.sceneY), r: Math.round(app.visual.sceneR) }
    };
  })()`);

  const screenshot = await client.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(resolve(screenshotDir, "mobile-tide.png"), Buffer.from(screenshot.data, "base64"));

  await evaluate(`window.__echoApp.seekTo(69.45); window.__echoApp.startPlayback(); true`);
  await sleep(1100);
  const ended = await evaluate(`(() => {
    const app = window.__echoApp;
    return { state: app.state, offset: app.offset, audioEnded: app.audio.ended, ctxState: app.audio.ctx?.state };
  })()`);

  const report = {
    initial,
    playing,
    paused: { ...paused, offsetAfterWait: pausedLater, drift: Math.abs(pausedLater - paused.time) },
    resumed,
    sought,
    sliceBands,
    mobile,
    ended,
    errors,
    assertions: {
      audioStarted: playing.state === "playing" && playing.ctxState === "running" && playing.time > initial.time + 0.7,
      audioScheduled: playing.scheduled && playing.activeNodes > 0,
      analyserReceivesSignal: playing.analyserPeak > 20 && playing.visualPeak > 0.08,
      pauseHeld: paused.state === "paused" && Math.abs(pausedLater - paused.time) < 0.03,
      resumeAdvanced: resumed.state === "playing" && resumed.time > paused.time + 0.35,
      seekWorked: sought.time >= 35.2 && sought.time < 37.2,
      lyricFollowed: sought.lyric?.includes("穿过人群"),
      endHandled: ended.state === "ended" && ended.audioEnded && ended.offset >= 69.95,
      mobileNoOverflow: mobile.overflowX <= 0,
      mobileModesInside: mobile.modeSwitch.left >= 0 && mobile.modeSwitch.right <= 390,
      mobileTransportInside: mobile.transport.left >= 0 && mobile.transport.right <= 390,
      noRuntimeErrors: errors.length === 0,
    },
  };

  console.log(JSON.stringify(report, null, 2));
  if (Object.values(report.assertions).some((value) => !value)) process.exitCode = 1;
} finally {
  client?.close();
  browser.kill();
  server.kill();
  await sleep(600);
  if (resolve(profileDir).startsWith(`${root}${sep}`) && basename(profileDir) === ".chrome-verify" && existsSync(profileDir)) {
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Chrome can briefly keep profile files open after the process exits.
    }
  }
}
