"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  DwellSelector, DWELL_MS, parseSeesoCsv, makeSchedule, applyKey,
} = require("../demo/gaze.js");

function hold(selector, key, from) {
  return [0, 200, 400, 600, DWELL_MS].map((elapsed) =>
    selector.update(key, from + elapsed).selected);
}

test("a continuous gaze commits once and leaving permits the same key again", () => {
  const selector = new DwellSelector();
  assert.deepEqual(hold(selector, "L", 0), [null, null, null, null, "L"]);
  assert.equal(selector.update("L", 800).selected, null);
  selector.update(null, 830);
  assert.deepEqual(hold(selector, "L", 900), [null, null, null, null, "L"]);
});

test("a key change, tracking gap, or backward timestamp restarts dwell", () => {
  const selector = new DwellSelector();
  selector.update("A", 0);
  selector.update("A", 200);
  assert.equal(selector.update("A", 500).progress, 0);
  assert.equal(selector.update("A", 700).selected, null);
  assert.equal(selector.update("B", 750).progress, 0);
  assert.equal(selector.update("B", 800).selected, null);
  assert.equal(selector.update("B", 790).progress, 0);
  assert.equal(selector.update("B", 790).selected, null);
});

test("replay accepts the native quoted CSV and keeps calibration and timing breaks", () => {
  const csv = '\ufeff"timestamp","seeso_timestamp","seeso_x","seeso_y"\r\n' +
    '"1000000","900","125.5","200"\r\n"Calibration Finished"\r\n' +
    '"1300000","1200","300","250"\r\n"1350000","1250","","250"\r\n';
  const samples = parseSeesoCsv(csv);
  assert.deepEqual(samples, [
    { timeMs: 900, x: 125.5, y: 200 },
    null,
    { timeMs: 1200, x: 300, y: 250 },
    null,
  ]);
  assert.deepEqual(makeSchedule(samples).map(({ at }) => at), [0, 0, 300, 300]);
  assert.throws(() => parseSeesoCsv("x,y\n10,20"));
  assert.throws(() => parseSeesoCsv("timestamp,seeso_timestamp,seeso_x,seeso_y\n"));
});

test("gaze keys can insert a space and correct text with backspace", () => {
  const keys = ["H", "I", "space", "A", "X", "backspace", "I"];
  assert.equal(keys.reduce(applyKey, ""), "HI AI");
  assert.equal(applyKey("", "backspace"), "");
});
