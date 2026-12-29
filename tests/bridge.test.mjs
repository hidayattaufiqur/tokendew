import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../src/Tokendew/web/shared/bridge.js", import.meta.url), "utf8");
const STATE = { type: "state", now: "2026-12-28T19:10:00.000Z" };

function openPage({ protocol = "https:", webview, hidden = false } = {}) {
  let clock = 0;
  let lastTimer = 0;
  const timers = new Map();
  const listeners = {};
  const streams = [];
  const visited = [];
  class EventSource {
    constructor(url) {
      this.url = url;
      this.isOpen = true;
      streams.push(this);
    }
    close() { this.isOpen = false; }
    push(state = STATE) { this.onmessage({ data: JSON.stringify(state) }); }
    fail() { this.onerror({}); }
  }
  const document = {
    hidden,
    documentElement: { dataset: {} },
    addEventListener: (type, listener) => { listeners[type] = listener; },
  };
  const window = { DEMO_STATE: STATE, chrome: webview && { webview } };
  vm.runInNewContext(source, {
    window, document, EventSource, console: { info() {} },
    location: { protocol, assign: (url) => visited.push(url) },
    setTimeout(callback, ms) {
      timers.set(++lastTimer, { callback, at: clock + ms });
      return lastTimer;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  const links = [];
  const states = [];
  window.Bridge.watchLink((link) => links.push(link));
  window.Bridge.subscribe((state) => states.push(state));
  return {
    bridge: window.Bridge, streams, visited, links, states,
    pageMode: () => document.documentElement.dataset.mode,
    open: () => streams.filter((stream) => stream.isOpen),
    show(isVisible) {
      document.hidden = !isVisible;
      listeners.visibilitychange();
    },
    wait(ms) {
      const end = clock + ms;
      for (;;) {
        const [id, next] = [...timers].filter(([, timer]) => timer.at <= end).sort(([, a], [, b]) => a.at - b.at)[0] ?? [];
        if (!next) break;
        timers.delete(id);
        clock = next.at;
        next.callback();
      }
      clock = end;
    },
  };
}

test("inside WebView2 the page talks to the app and opens no stream", () => {
  const posted = [];
  let receive;
  const page = openPage({ webview: { addEventListener: (_, listener) => { receive = listener; }, postMessage: (message) => posted.push(message) } });
  assert.equal(page.bridge.mode, "app");
  assert.equal(page.pageMode(), "app");
  assert.equal(page.bridge.isDemo, false);
  page.bridge.send({ type: "openFarm" });
  assert.deepEqual(posted, [{ type: "openFarm" }]);
  receive({ data: STATE });
  assert.deepEqual(page.states, [STATE]);
  assert.deepEqual(page.links, ["open"]);
  assert.equal(page.streams.length, 0);
});

test("from a file the page shows the demo", async () => {
  const page = openPage({ protocol: "file:" });
  await new Promise(setImmediate);
  assert.equal(page.bridge.mode, "demo");
  assert.equal(page.bridge.isDemo, true);
  assert.deepEqual(page.states, [STATE]);
  assert.equal(page.streams.length, 0);
});

test("over http the page reads the event stream", () => {
  for (const protocol of ["http:", "https:"]) {
    const page = openPage({ protocol });
    assert.equal(page.bridge.mode, "live");
    assert.equal(page.bridge.isDemo, false);
    assert.deepEqual(page.streams.map((stream) => stream.url), ["../api/events"]);
    page.streams[0].push();
    assert.deepEqual(page.states.map((state) => state.now), [STATE.now]);
    assert.deepEqual(page.links, ["connecting", "open"]);
  }
});

test("live mode only reads: pages are links and nothing else is sent", () => {
  const page = openPage();
  page.bridge.send({ type: "openFarm" });
  page.bridge.send({ type: "openPanel" });
  for (const type of ["ready", "hide", "drag", "setSettings"]) page.bridge.send({ type, settings: {} });
  assert.deepEqual(page.visited, ["../farm/index.html", "../panel/index.html"]);
  assert.equal(page.streams.length, 1);
});

test("a failed stream is closed, reported and opened again with growing pauses", () => {
  const page = openPage();
  page.streams[0].push();
  const pauses = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    page.streams.at(-1).fail();
    assert.equal(page.open().length, 0);
    let waited = 0;
    while (page.open().length === 0) {
      page.wait(1_000);
      waited += 1_000;
    }
    pauses.push(waited);
  }
  assert.deepEqual(pauses, [2_000, 4_000, 8_000, 15_000, 15_000]);
  assert.deepEqual(page.links, ["connecting", "open", "lost"]);
  page.streams.at(-1).push();
  assert.equal(page.links.at(-1), "open");
  page.streams.at(-1).fail();
  page.wait(2_000);
  assert.equal(page.open().length, 1);
});

test("a stream that goes silent counts as lost", () => {
  const page = openPage();
  for (let i = 0; i < 6; i++) {
    page.streams[0].push();
    page.wait(5_000);
  }
  assert.deepEqual(page.links, ["connecting", "open"]);
  page.wait(10_000);
  assert.equal(page.links.at(-1), "lost");
  page.wait(2_000);
  assert.equal(page.streams.length, 2);
  assert.equal(page.open().length, 1);
});

test("a hidden page holds no stream and does not retry", () => {
  const page = openPage();
  page.streams[0].push();
  page.show(false);
  page.wait(600_000);
  assert.equal(page.open().length, 0);
  assert.equal(page.streams.length, 1);
  page.show(true);
  assert.equal(page.open().length, 1);
  assert.equal(page.links.at(-1), "connecting");
  page.streams.at(-1).fail();
  page.show(false);
  page.wait(600_000);
  assert.equal(page.streams.length, 2);
});

test("a page that starts hidden connects once it is seen", () => {
  const page = openPage({ hidden: true });
  assert.equal(page.streams.length, 0);
  page.show(true);
  assert.equal(page.open().length, 1);
});

test("refresh connects again at once", () => {
  const page = openPage();
  page.streams[0].fail();
  page.bridge.send({ type: "refresh" });
  assert.equal(page.streams.length, 2);
  assert.equal(page.open().length, 1);
  assert.equal(page.links.at(-1), "connecting");
});
