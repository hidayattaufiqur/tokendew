import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../src/Tokendew/web/shared/load.js", import.meta.url), "utf8");
const AT = "2026-12-28T19:10:00.000Z";
const GB = 1024 ** 3;

function openLoad({ isDemo = false } = {}) {
  const window = { Bridge: { isDemo } };
  vm.runInNewContext(source, { window });
  return window.Load;
}

const load = (changes) => ({
  at: AT, cpu: 20, cores: 4, memory: { used: 2 * GB, total: 8 * GB }, swap: null, disk: { used: 50 * GB, total: 100 * GB },
  uptimeSeconds: 60, cpuHistory: Array(60).fill(20), ...changes,
});
const partOf = (id, changes) => openLoad().parts(load(changes)).find((part) => part.id === id);
const lastMinute = (...percents) => ({ cpuHistory: [...Array(60 - percents.length).fill(20), ...percents] });

test("memory and disk warn from 85 % and are critical from 95 %, as shown", () => {
  for (const id of ["memory", "disk"]) {
    for (const [used, tone] of [[0, "ok"], [84.4, "ok"], [84.5, "high"], [85, "high"], [94.4, "high"], [94.5, "critical"], [100, "critical"]]) {
      assert.equal(partOf(id, { [id]: { used: used * GB, total: 100 * GB } }).tone, tone, `${id} ${used}`);
    }
  }
});

test("the CPU warns only when the last minute was high", () => {
  assert.equal(partOf("cpu", { cpu: 100, ...lastMinute(20, 20, 20, 20, 20, 100) }).tone, "ok");
  assert.equal(partOf("cpu", { cpu: 100, cpuHistory: [...Array(54).fill(100), 20, 20, 20, 20, 20, 20] }).tone, "ok");
  assert.equal(partOf("cpu", { cpu: 40, ...lastMinute(90, 90, 90, 90, 90, 90) }).tone, "high");
  assert.equal(partOf("cpu", lastMinute(97, 97, 97, 97, 97, 97)).tone, "critical");
});

test("a minute that was not measured is not judged", () => {
  assert.equal(partOf("cpu", lastMinute(null, null, null, null, 100, 100)).tone, "ok");
  assert.equal(partOf("cpu", lastMinute(100, 100, 100, 100, 100, null)).tone, "critical");
});

test("an unknown CPU percent is never shown as zero", () => {
  const cpu = partOf("cpu", { cpu: null });
  assert.equal(openLoad().percentText(cpu.percent), "–");
  assert.equal(openLoad().usedText(cpu), "not measured yet, 4 cores");
});

test("the text says used, and names a warning", () => {
  assert.equal(openLoad().usedText(partOf("memory")), "25% used, 2.0 of 8.0 GB");
  assert.equal(openLoad().usedText(partOf("disk", { disk: { used: 96 * GB, total: 100 * GB } })), "96% used, critical, 96 of 100 GB");
  assert.equal(openLoad().usedText(partOf("cpu", { cpu: 91, ...lastMinute(90, 90, 90, 90, 90, 90) })), "91% used, high for a minute, 4 cores");
});

test("a reading older than 15 s, or none, is no reading", () => {
  const { reading } = openLoad(), at = Date.parse(AT), host = { ok: true, load: load() };
  assert.equal(reading(host, at + 15_000), host.load);
  assert.equal(reading(host, at + 15_001), null);
  assert.equal(reading({ ok: true, load: null }, at), null);
  assert.equal(reading(undefined, at), null);
  assert.equal(openLoad({ isDemo: true }).reading(host, at + 600_000), host.load);
});
