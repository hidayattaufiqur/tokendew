import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const web = new URL("../src/Tokendew/web/", import.meta.url);

function openPanel() {
  const nodes = new Map();
  const node = (key) => {
    if (!nodes.has(key)) {
      nodes.set(key, {
        value: "", textContent: "", dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, attributes: {}, listeners: {},
        elements: new Proxy({}, { get: (_, name) => node(`field ${String(name)}`) }),
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(type, listener) { this.listeners[type] = listener; },
        append() {}, prepend() {}, replaceChildren() {},
      });
    }
    return nodes.get(key);
  };
  const sent = [];
  let receive;
  const context = vm.createContext({
    document: { getElementById: node, querySelector: node, querySelectorAll: () => [], addEventListener() {}, activeElement: null },
    Dom: { el: () => ({}), morphChildren() {} },
    Pixel: new Proxy({}, { get: () => () => ({}) }),
    Bridge: { isDemo: false, send: (message) => sent.push(message), subscribe: (callback) => { receive = callback; } },
    setInterval() {}, Intl, console,
  });
  vm.runInContext(readFileSync(new URL("panel/panel.js", web), "utf8"), context);
  const settings = { vpsTarget: "old@box", hideTitles: false, panelPinned: false, notifyAt: 80, startWithWindows: false };
  const push = (changes) => receive({ now: "2026-12-28T19:10:00.000Z", limits: [], history: [], agents: [], hosts: {}, settings: { ...settings, ...changes } });
  push({});
  return {
    push,
    save(target) {
      sent.length = 0;
      node("field vpsTarget").value = target;
      node("settings-form").listeners.submit({ preventDefault() {} });
      return sent.map((message) => message.settings.vpsTarget);
    },
    message: () => node("vps-message").textContent,
  };
}

test("only user@host is sent", () => {
  const panel = openPanel();
  for (const target of ["pandabox", "me@box:22", "-oX=y@z", "me@box other", ""]) {
    assert.deepEqual(panel.save(target), [], target);
    assert.match(panel.message(), /user@host/);
  }
  assert.deepEqual(panel.save(" me@box.lan "), ["me@box.lan"]);
});

test("Saved is said only when the host has it", () => {
  const panel = openPanel();
  panel.save("new@box");
  assert.equal(panel.message(), "Saving…");
  panel.push({});
  assert.equal(panel.message(), "Saving…");
  panel.push({ vpsTarget: "new@box" });
  assert.equal(panel.message(), "Saved.");
});
