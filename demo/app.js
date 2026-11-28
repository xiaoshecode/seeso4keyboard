"use strict";

const {
  DWELL_MS, MAX_SAMPLE_GAP_MS, DwellSelector, parseSeesoLine, parseSeesoCsv, makeSchedule, applyKey,
} = GazeTyping;

const keyboard = document.getElementById("keyboard");
const panel = document.getElementById("keyboard-panel");
const dot = document.getElementById("gaze-dot");
const transcript = document.getElementById("transcript");
const status = document.getElementById("status");
const fileInput = document.getElementById("csv-file");
const screenWidth = document.getElementById("screen-width");
const screenHeight = document.getElementById("screen-height");
const liveButton = document.getElementById("connect-live");
const selector = new DwellSelector();
const buttons = new Map();

for (const keys of ["QWERTYUIOP".split(""), "ASDFGHJKL".split(""),
                    [..."ZXCVBNM", "backspace"], ["space"]]) {
  const row = document.createElement("div");
  row.className = "key-row";
  for (const key of keys) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "key";
    button.dataset.key = key;
    button.textContent = { backspace: "退格", space: "空格" }[key] ?? key;
    row.append(button);
    buttons.set(key, button);
  }
  keyboard.append(row);
}

let mode = "pointer";
let modeVersion = 0;
let pointer = null;
let activeButton = null;
let playback = null;
let liveSource = null;
let lastLiveArrival = null;

screenWidth.value = Math.round(window.screen.width * window.devicePixelRatio);
screenHeight.value = Math.round(window.screen.height * window.devicePixelRatio);
liveButton.hidden = !(location.protocol === "http:" && location.hostname === "127.0.0.1");

function getDisplaySize() {
  const width = screenWidth.valueAsNumber;
  const height = screenHeight.valueAsNumber;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    throw new Error("请填写采集视线时的屏幕像素宽度和高度。");
  }
  return { width, height };
}

function fromDisplay(point, display) {
  return {
    x: point.x / display.width * window.innerWidth,
    y: point.y / display.height * window.innerHeight,
  };
}

function typeKey(key) {
  transcript.textContent = applyKey(transcript.textContent, key);
  transcript.scrollTop = transcript.scrollHeight;
}

function useSample(point, timeMs) {
  const button = point ? document.elementFromPoint(point.x, point.y)?.closest(".key") ?? null : null;
  const { progress, selected } = selector.update(button?.dataset.key ?? null, timeMs);
  if (button !== activeButton) {
    activeButton?.classList.remove("gazing", "committed");
    activeButton = button;
  }
  if (button) {
    button.classList.add("gazing");
    button.classList.toggle("committed", progress === 1);
    button.style.setProperty("--dwell-progress", (progress * 100) + "%");
    const bounds = panel.getBoundingClientRect();
    dot.style.left = (point.x - bounds.left - panel.clientLeft) + "px";
    dot.style.top = (point.y - bounds.top - panel.clientTop) + "px";
  }
  dot.hidden = !button;
  if (selected !== null) typeKey(selected);
}

function changeMode(next, message) {
  liveSource?.close();
  liveSource = null;
  lastLiveArrival = null;
  playback = null;
  pointer = null;
  useSample(null);
  mode = next;
  status.textContent = message;
  modeVersion += 1;
  return modeVersion;
}

function usePointer() {
  changeMode("pointer", "鼠标模拟。把指针停在键位上。");
}

function startReplay(samples, toClient, message, speed = 1) {
  changeMode("replay", message);
  transcript.textContent = "";
  playback = {
    samples: makeSchedule(samples), toClient, speed, startedAt: performance.now(), next: 0,
  };
}

function playExample() {
  const bounds = panel.getBoundingClientRect();
  const samples = [];
  let timeMs = 0;
  for (const char of "HELLO WORLD") {
    const target = buttons.get(char === " " ? "space" : char).getBoundingClientRect();
    const x = (target.left + target.width / 2 - bounds.left) / bounds.width;
    const y = (target.top + target.height / 2 - bounds.top) / bounds.height;
    for (let dwell = 0; dwell <= DWELL_MS + 100; dwell += 50) {
      samples.push({ timeMs, x, y });
      timeMs += 50;
    }
    samples.push(null);
    timeMs += 100;
  }
  startReplay(samples, (point) => {
    const current = panel.getBoundingClientRect();
    return { x: current.left + point.x * current.width, y: current.top + point.y * current.height };
  }, "正在回放内置视线轨迹。", 1.5);
}

async function openRecordedGaze(file) {
  const request = changeMode("loading", "正在读取 CSV。");
  try {
    const display = getDisplaySize();
    const samples = parseSeesoCsv(await file.text());
    if (request !== modeVersion) return;
    startReplay(samples, (point) => fromDisplay(point, display), "正在回放本地 CSV。");
  } catch (error) {
    if (request === modeVersion) changeMode("pointer", error.message);
  }
}

async function connectLive() {
  const request = changeMode("connecting", "正在打开实时视线。");
  try {
    const display = getDisplaySize();
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    if (request !== modeVersion) return;

    const source = new EventSource("/live");
    changeMode("live", "已打开全屏，等待 SeeSo 视线数据。按 Esc 可退出。");
    liveSource = source;
    source.onmessage = ({ data }) => {
      if (source !== liveSource || document.hidden) return;
      const { reset, lines } = JSON.parse(data);
      if (reset) useSample(null);
      for (const line of lines) {
        const sample = parseSeesoLine(line);
        if (sample === undefined) continue;
        useSample(sample && fromDisplay(sample, display), sample?.timeMs);
        if (sample) lastLiveArrival = performance.now();
      }
      if (lastLiveArrival !== null) status.textContent = "正在接收 SeeSo 视线。按 Esc 可退出。";
    };
    source.onerror = () => {
      if (source !== liveSource) return;
      lastLiveArrival = null;
      useSample(null);
      status.textContent = "等待本地采集服务连接。按 Esc 可退出。";
    };
  } catch (error) {
    if (request === modeVersion) changeMode("pointer", error.message || "无法启动全屏实时模式。");
  }
}

function animate(now) {
  if (mode === "pointer" && pointer) {
    useSample(pointer, now);
  } else if (playback) {
    const elapsed = (now - playback.startedAt) * playback.speed;
    while (playback.next < playback.samples.length && playback.samples[playback.next].at <= elapsed) {
      const { sample } = playback.samples[playback.next++];
      useSample(sample && playback.toClient(sample), sample?.timeMs);
    }
    if (playback.next === playback.samples.length) {
      changeMode("pointer", "回放完成。把鼠标指针停在键位上可以继续输入。");
    }
  } else if (lastLiveArrival !== null && now - lastLiveArrival > MAX_SAMPLE_GAP_MS) {
    lastLiveArrival = null;
    useSample(null);
    status.textContent = "等待有效视线样本。按 Esc 可退出。";
  }
  requestAnimationFrame(animate);
}

window.addEventListener("pointermove", (event) => {
  if (mode === "pointer") pointer = { x: event.clientX, y: event.clientY };
});
function dropPointer() {
  pointer = null;
  useSample(null);
}
window.addEventListener("pointerout", (event) => {
  if (mode === "pointer" && !event.relatedTarget) dropPointer();
});
window.addEventListener("blur", dropPointer);
document.addEventListener("fullscreenchange", () => {
  if (mode === "live" && !document.fullscreenElement) usePointer();
});
keyboard.addEventListener("click", (event) => {
  const button = event.target.closest(".key");
  if (mode !== "pointer" || !button || event.detail !== 0) return;
  dropPointer();
  typeKey(button.dataset.key);
});

document.getElementById("play-demo").addEventListener("click", playExample);
document.getElementById("open-csv").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (file) openRecordedGaze(file);
  fileInput.value = "";
});
document.getElementById("simulate").addEventListener("click", usePointer);
liveButton.addEventListener("click", connectLive);
document.getElementById("clear").addEventListener("click", () => {
  usePointer();
  transcript.textContent = "";
});
requestAnimationFrame(animate);
