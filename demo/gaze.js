"use strict";

const GazeTyping = (() => {
  const DWELL_MS = 650;
  const MAX_SAMPLE_GAP_MS = 250;
  const CSV_COLUMNS = ["timestamp", "seeso_timestamp", "seeso_x", "seeso_y"];

  class DwellSelector {
    constructor(dwellMs = DWELL_MS, maxGapMs = MAX_SAMPLE_GAP_MS) {
      this.dwellMs = dwellMs;
      this.maxGapMs = maxGapMs;
      this.reset();
    }

    reset() {
      this.key = null;
      this.startedAt = null;
      this.lastSampleAt = null;
      this.committed = false;
    }

    update(key, timeMs) {
      if (key === null || !Number.isFinite(timeMs)) {
        this.reset();
        return { progress: 0, selected: null };
      }

      if (key !== this.key || timeMs < this.lastSampleAt ||
          timeMs - this.lastSampleAt > this.maxGapMs) {
        this.key = key;
        this.startedAt = timeMs;
        this.committed = false;
      }

      this.lastSampleAt = timeMs;
      const progress = Math.min(1, (timeMs - this.startedAt) / this.dwellMs);
      if (progress === 1 && !this.committed) {
        this.committed = true;
        return { progress, selected: key };
      }
      return { progress, selected: null };
    }
  }

  function csvFields(line) {
    // The native logger writes four numeric fields or one calibration marker.
    return line.split(",").map((field) => field.trim().replace(/^"(.*)"$/, "$1"));
  }

  function isHeader(fields) {
    return fields.length === CSV_COLUMNS.length &&
      CSV_COLUMNS.every((column, index) => fields[index] === column);
  }

  function parseSeesoLine(line) {
    if (!line.trim()) return undefined;
    const fields = csvFields(line);
    if (isHeader(fields)) return undefined;
    if (fields.length !== CSV_COLUMNS.length || fields.slice(1).includes("")) return null;

    const [timeMs, x, y] = fields.slice(1).map(Number);
    if (!Number.isSafeInteger(timeMs) || timeMs < 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
      return null;
    }
    return { timeMs, x, y };
  }

  function parseSeesoCsv(text) {
    const lines = text.trim().split(/\r\n?|\n/);
    if (!isHeader(csvFields(lines[0]))) {
      throw new Error("请使用包含 timestamp、seeso_timestamp、seeso_x 和 seeso_y 的 SeeSo CSV。");
    }
    const samples = lines.slice(1).map(parseSeesoLine).filter((sample) => sample !== undefined);
    if (!samples.some(Boolean)) throw new Error("CSV 中没有可回放的视线样本。");
    return samples;
  }

  function makeSchedule(samples) {
    let at = 0;
    let previousTime = null;
    return samples.map((sample) => {
      if (sample !== null) {
        if (previousTime !== null) at += Math.max(0, sample.timeMs - previousTime);
        previousTime = sample.timeMs;
      }
      return { at, sample };
    });
  }

  function applyKey(text, key) {
    if (key === "backspace") return text.slice(0, -1);
    return text + (key === "space" ? " " : key);
  }

  return { DWELL_MS, MAX_SAMPLE_GAP_MS, DwellSelector, parseSeesoLine, parseSeesoCsv, makeSchedule, applyKey };
})();

if (typeof module === "object") module.exports = GazeTyping;
