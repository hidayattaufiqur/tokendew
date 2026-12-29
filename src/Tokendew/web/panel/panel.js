const { el, morphChildren } = Dom;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SILENT_HOST_AFTER = 30_000;
const PROVIDERS = [["claude", "Claude"], ["gemini", "Gemini"], ["commandcode", "Command Code"]];
const MACHINES = [["laptop", "Laptop", "laptop"], ["vps", "VPS", "server"]];
const WORKING = new Set(["thinking", "coding", "running", "reading", "searching", "writing", "delegating"]);
const ACTIVITY_ORDER = ["waiting", "error", "coding", "writing", "running", "thinking", "reading", "searching", "delegating"];
const ACTIVITY_TEXT = { waiting: "needs you", error: "hit an error" };
const VISIBLE_WORKERS = 4;
const SSH_TARGET = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}@[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
const PHONE_URL = /^https:\/\/([A-Za-z0-9][A-Za-z0-9-]{0,62}\.){1,4}ts\.net(:([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5]))?$/;

const byId = (id) => document.getElementById(id);
const startedAt = Date.now();
let state = null;
let receivedAt = 0;
let link = "open";
let showTable = false;

const now = () => Date.parse(state.now) + (Date.now() - receivedAt);

const compactNumber = new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 3 });
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const clockSeconds = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fullTime = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const tokensText = (value) => (value == null ? "–" : compactNumber.format(value));
const moneyText = (value) => (value == null ? null : money.format(value));

function durationText(ms) {
  if (ms < MINUTE) return "<1 m";
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (days >= 1) return `${days} d ${hours} h`;
  return hours ? `${hours} h ${minutes} m` : `${minutes} m`;
}

function agoText(iso) {
  const elapsed = now() - Date.parse(iso);
  return elapsed < MINUTE ? "just now" : `${durationText(elapsed)} ago`;
}

function clockText(at) {
  const isToday = new Date(at).toDateString() === new Date(now()).toDateString();
  if (isToday) return clock.format(at);
  return at - now() < 6 * DAY ? `${weekday.format(at)} ${clock.format(at)}` : dayMonth.format(at);
}

function leftPercent(window) {
  return window.usedPercent == null ? null : Math.min(100, Math.max(0, 100 - window.usedPercent));
}

function percentText(left) {
  if (left === null) return "–";
  if (left > 0 && left < 0.1) return "<0.1%";
  if (left > 99 && left < 100) return ">99%";
  return `${left < 20 ? Math.round(left * 10) / 10 : Math.round(left)}%`;
}

function toneOf(window) {
  const left = leftPercent(window);
  if (left === null) return "unknown";
  if (left <= 5) return "critical";
  return window.usedPercent >= state.settings.notifyAt ? "low" : "ok";
}

function resetParts(window) {
  if (!window.resetsAt) {
    return window.usedPercent === 0 ? { wait: "starts on next use", at: "" } : { wait: "reset unknown", at: "" };
  }
  const at = Date.parse(window.resetsAt);
  return at <= now() ? { wait: "reset due", at: clockText(at) } : { wait: `in ${durationText(at - now())}`, at: clockText(at) };
}

function spendText(window) {
  if (window.usedUsd == null) return null;
  return window.limitUsd == null ? `${moneyText(window.usedUsd)} used` : `${moneyText(window.usedUsd)} of ${moneyText(window.limitUsd)} used`;
}

function windowTip(window) {
  const used = window.usedPercent == null ? "Usage unknown" : `${Math.round(window.usedPercent * 10) / 10}% used`;
  const reset = window.resetsAt ? `Resets ${fullTime.format(Date.parse(window.resetsAt))}` : resetParts(window).wait;
  return [used, spendText(window), reset].filter(Boolean).join("\n");
}

function lettering(text, scale) {
  const art = Pixel.lettering(text, scale);
  if (!art) return [text];
  return [el("span", { class: "lettering" }, art), el("span", { class: "visually-hidden" }, text)];
}

function tightestWindow() {
  const candidates = state.limits.flatMap((provider) =>
    provider.windows.filter((window) => window.usedPercent != null).map((window) => ({ provider, window })));
  const resetTime = ({ window }) => Date.parse(window.resetsAt ?? 0);
  return candidates.sort((a, b) => b.window.usedPercent - a.window.usedPercent || resetTime(b) - resetTime(a))[0] ?? null;
}

function heroView(tightest) {
  if (!tightest) {
    return el("div", { class: "hero pixel-box", "data-tone": "unknown" },
      el("div", { class: "hero-barrel" }, Pixel.barrel(null, "ok")),
      el("div", { class: "hero-text" },
        el("h2", {}, lettering("No limits yet", 2)),
        el("p", {}, "None of the providers has reported how much is left.")));
  }
  const { provider, window } = tightest;
  const tone = toneOf(window);
  const left = leftPercent(window);
  const { wait, at } = resetParts(window);
  const headline = left === 0 ? "Empty" : { ok: "Tightest limit", low: "Running low", critical: "Almost empty" }[tone];
  const isStale = provider.status === "stale";
  const spend = window.limitUsd == null || window.usedUsd == null ? null
    : `${moneyText(Math.max(0, window.limitUsd - window.usedUsd))} of ${moneyText(window.limitUsd)} left`;
  return el("div", { class: "hero pixel-box", "data-tone": tone },
    el("div", { class: "hero-barrel" }, Pixel.barrel(left, tone)),
    el("div", { class: "hero-text" },
      el("h2", {}, tone === "ok" ? null : Pixel.icon("warn", 1.5), lettering(headline, 2)),
      el("p", { class: "hero-name" }, `${provider.name}, ${window.label.toLowerCase()}`,
        isStale && el("span", { class: "hero-doubt" }, " stale")),
      el("p", { class: "hero-reset" }, window.resetsAt ? "Refills " : "", el("b", {}, wait), at && ` · ${at}`)),
    el("div", { class: "hero-value" },
      el("p", {}, el("b", {}, `${provider.estimated ? "≈" : ""}${percentText(left)}`), " left"),
      spend && el("p", { class: "hero-spend" }, spend)));
}

function freshness(provider) {
  const age = provider.checkedAt ? agoText(provider.checkedAt) : null;
  const withAge = (word) => (age ? `${word} · ${age}` : word);
  if (provider.status === "unavailable") return { kind: "none", icon: "warn", text: "no data" };
  if (provider.status === "stale") return { kind: "stale", icon: "clock", text: withAge("stale") };
  if (provider.estimated) return { kind: "estimate", icon: null, text: age ? `≈ estimate · checked ${age}` : "≈ estimate" };
  if (link !== "open") return { kind: "last", icon: null, text: withAge("last known") };
  return { kind: "live", icon: null, text: withAge("live") };
}

function moodOf(provider) {
  const tones = provider.windows.map(toneOf).filter((tone) => tone !== "unknown");
  if (!tones.length) return "unknown";
  if (tones.includes("critical")) return "dry";
  return tones.includes("low") ? "thirsty" : "fresh";
}

function windowRow(window, isTightest) {
  const left = leftPercent(window);
  const { wait, at } = resetParts(window);
  const tone = toneOf(window);
  return el("li", {
    class: "window", "data-tone": tone, "data-tightest": isTightest, "data-tip": windowTip(window), tabindex: "0",
    "aria-label": `${window.label}: ${left === null ? "unknown" : percentText(left)} left, ${wait} ${at}. ${windowTip(window).replaceAll("\n", ", ")}`,
  },
    el("span", { class: "window-label" }, window.label),
    el("span", { class: "trough" }, left ? el("span", { class: "water", style: `width:${left}%` }) : null),
    el("span", { class: "window-left" }, el("b", {}, percentText(left)), left === null ? null : " left"),
    el("span", { class: "window-wait" }, wait),
    el("span", { class: "window-at" }, at));
}

function providerCard(provider, tightest) {
  const fresh = freshness(provider);
  return el("article", { class: "provider pixel-box", "data-key": provider.id, "data-status": provider.status },
    el("div", { class: "provider-head" },
      el("span", { class: "crop" }, Pixel.crop(provider.id, moodOf(provider), 2)),
      el("h2", {}, lettering(provider.name, 2)),
      el("span", { class: "badge", "data-kind": fresh.kind },
        fresh.icon ? Pixel.icon(fresh.icon, 1.25) : fresh.kind === "live" ? el("i", { class: "live-dot" }) : null, fresh.text),
      provider.note && el("p", { class: "note", "data-tip": provider.note }, provider.note)),
    provider.windows.length
      ? el("ul", {}, provider.windows.map((window) => windowRow(window, window === tightest?.window)))
      : el("p", { class: "note" }, "No limit windows reported."));
}

function machineTip(name, host, load) {
  if (!load) return [name, noReadingText(host), lastSeenText(host)].join("\n");
  return [
    name,
    ...Load.parts(load).map((part) => `${part.name} ${Load.usedText(part)}`),
    load.swap && `Swap ${Load.percentText((load.swap.used / load.swap.total) * 100)} used, ${Load.amountText(load.swap)}`,
    `Up ${durationText(load.uptimeSeconds * 1000)}`,
    `Measured ${clockSeconds.format(Date.parse(load.at))}`,
    "Chart: CPU over the last 10 min",
  ].filter(Boolean).join("\n");
}

function noReadingText(host) {
  return host?.ok ? "No reading right now" : `No reading. ${host?.note ?? "Offline"}`;
}

function loadCell({ id, name, percent, tone }, load) {
  return el("span", { class: "load", "data-tone": tone },
    el("span", { class: "load-name" }, name),
    id === "cpu" ? Pixel.chart(load.cpuHistory) : el("span", { class: "gauge" }, el("span", { style: `width:${percent}%` })),
    tone === "ok" ? null : Pixel.icon("warn", 1.25),
    el("span", { class: "load-used" }, el("b", {}, Load.percentText(percent)), percent === null ? null : el("span", { class: "load-word" }, " used")));
}

function machineRow([hostId, name, icon]) {
  const host = state.hosts[hostId];
  const load = Load.reading(host, now());
  const tip = machineTip(name, host, load);
  return el("li", { class: "machine", "data-tip": tip, tabindex: "0", "aria-label": tip.replaceAll("\n", ", ") },
    el("span", { class: "machine-name" }, Pixel.icon(icon, 1.5), el("b", {}, name)),
    load ? Load.parts(load).map((part) => loadCell(part, load)) : el("span", { class: "no-reading" }, noReadingText(host)));
}

function machinesView() {
  return [
    el("div", { class: "section-head machine-heads" },
      el("h2", {}, lettering("Machines", 2)),
      el("span", { class: "section-note chart-note" }, "CPU chart: last 10 min"),
      ["CPU used", "Memory used", "Disk used"].map((text) => el("span", { class: "section-note column-head" }, text))),
    el("ul", {}, MACHINES.map(machineRow)),
  ];
}

function dayDate(day) {
  return new Date(`${day}T12:00:00`);
}

function plotView(id, name, days) {
  const values = days.map((day) => day[id] ?? null);
  const peak = Math.max(0, ...values);
  const today = state.limits.find((provider) => provider.id === id)?.today;
  const bars = days.map((day, index) => {
    const value = values[index];
    const label = `${fullDay(day.day)}\n${value === null ? "no data" : `${value.toLocaleString("en")} tokens`}`;
    return el("li", { "data-tip": label, "data-today": index === days.length - 1 },
      el("span", { class: "slot" }, el("span", { class: "bar", "data-empty": !value, style: `height:${peak && value ? Math.max(4, (value / peak) * 100) : 0}%` })),
      el("span", { class: "day" }, weekday.format(dayDate(day.day))[0]));
  });
  return el("div", { class: "plot", style: `--series:var(--${id})` },
    el("h3", {}, el("i", { class: "swatch" }), name),
    el("p", { class: "today" }, el("b", {}, tokensText(today?.tokens)), today?.costUsd == null ? null : ` ${moneyText(today.costUsd)}`),
    el("p", { class: "peak" }, peak ? `top ${tokensText(peak)}` : values.some((value) => value !== null) ? "none this week" : "no data"),
    el("ol", { class: "bars", role: "img", "aria-label": `${name}: tokens per day, last 7 days, highest ${tokensText(peak)}` }, bars));
}

const fullDay = (day) => `${weekday.format(dayDate(day))} ${dayMonth.format(dayDate(day))}`;

function historyTable(days) {
  return el("table", {},
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Tokens"),
      days.map((day) => el("th", { scope: "col" }, weekday.format(dayDate(day.day)))))),
    el("tbody", {}, PROVIDERS.map(([id, name]) => el("tr", {},
      el("th", { scope: "row" }, name),
      days.map((day) => el("td", {}, tokensText(day[id])))))));
}

function todayCost() {
  const costs = state.limits.map((provider) => provider.today?.costUsd).filter((cost) => cost != null);
  return costs.length ? moneyText(costs.reduce((sum, cost) => sum + cost, 0)) : null;
}

function crewTokensView(crew) {
  const busy = crew.members.filter((member) => member.tokens);
  const quiet = crew.members.filter((member) => member.tokens === 0).map((member) => member.name);
  const total = crew.tokens ? `≈${tokensText(crew.tokens)}` : tokensText(crew.tokens);
  return el("div", { class: "crew-tokens" },
    el("p", { "data-tip": "Tokens of every Hermes model call today.\nMost of them are also in the Command Code number, so do not add them up.", tabindex: "0" },
      el("b", {}, `${crew.lead} and crew`), " ", el("b", { class: "crew-total" }, total), " today",
      el("span", { class: "section-note" }, crew.note ?? "mostly counted in Command Code")),
    el("ul", {},
      busy.map((member) => el("li", { "data-tip": `${member.name}\nabout ${member.tokens.toLocaleString("en")} tokens today` },
        member.name, " ", el("b", {}, tokensText(member.tokens)))),
      quiet.length ? el("li", { class: "quiet-crew", "data-tip": quiet.join("\n") }, `${quiet.length} quiet`) : null));
}

function harvestView() {
  const days = state.history.slice(-7);
  const cost = todayCost();
  return [
    el("div", { class: "section-head" },
      el("h2", {}, lettering("Today", 2)),
      el("span", { class: "section-note" }, [cost, showTable ? "tokens per day" : "last 7 days, own scale each"].filter(Boolean).join(" · ")),
      el("button", { type: "button", class: "icon-button", "data-action": "table", "aria-pressed": String(showTable),
        "aria-label": "Show the week as a table", "data-tip": showTable ? "Show charts" : "Show as table" },
      Pixel.icon(showTable ? "bars" : "table", 1.5))),
    showTable ? historyTable(days) : el("div", { class: "plots" }, PROVIDERS.map(([id, name]) => plotView(id, name, days))),
    state.crew && crewTokensView(state.crew),
  ].filter(Boolean);
}

function workerChip(agent) {
  const doing = ACTIVITY_TEXT[agent.activity] ?? agent.activity;
  const title = state.settings.hideTitles ? null : agent.title;
  const since = agent.since ? `for ${durationText(Math.max(0, now() - Date.parse(agent.since)))}` : null;
  const tip = [agent.name, title, [doing, since].filter(Boolean).join(" "), agent.model].filter(Boolean).join("\n");
  return el("li", { class: "worker", "data-activity": agent.activity, "data-tip": tip, tabindex: "0", "aria-label": tip.replaceAll("\n", ", ") },
    agent.activity === "waiting" || agent.activity === "error" ? Pixel.icon("warn", 1.25) : el("i", { class: "live-dot" }),
    el("span", {}, agent.name));
}

function hostSummary(agents) {
  const count = (test) => agents.filter(test).length;
  const working = count((agent) => WORKING.has(agent.activity));
  const waiting = count((agent) => agent.activity === "waiting");
  const failed = count((agent) => agent.activity === "error");
  return [
    `${working} working`,
    waiting && `${waiting} ${waiting === 1 ? "needs" : "need"} you`,
    failed && `${failed} in trouble`,
  ].filter(Boolean).join(", ");
}

const lastSeenText = (host) => (host?.seenAt ? `last seen ${agoText(host.seenAt)}` : "never seen");

function hostRow([hostId, name, icon]) {
  const host = state.hosts[hostId];
  const agents = state.agents.filter((agent) => agent.host === hostId);
  const shown = agents.filter((agent) => ACTIVITY_ORDER.includes(agent.activity))
    .sort((a, b) => ACTIVITY_ORDER.indexOf(a.activity) - ACTIVITY_ORDER.indexOf(b.activity));
  const hidden = shown.slice(VISIBLE_WORKERS);
  const resting = agents.length - shown.length;
  const link = host?.ok ? "linked" : "link down";
  const workers = shown.length
    ? el("ul", { class: "workers" }, shown.slice(0, VISIBLE_WORKERS).map(workerChip),
      hidden.length ? el("li", { class: "more", tabindex: "0", "data-tip": hidden.map((agent) => agent.name).join("\n") }, `+${hidden.length}`) : null)
    : el("p", { class: "quiet" }, resting ? `All ${resting} resting.` : "Nobody here.");
  return el("div", { class: "host", "data-ok": String(Boolean(host?.ok)) },
    el("div", { class: "host-head" },
      Pixel.icon(icon, 1.5),
      el("b", {}, name),
      hostId === "vps" ? el("span", { class: "link" }, el("i", { class: "link-lamp" }), link) : null,
      el("span", { class: "host-summary" }, host?.ok ? hostSummary(agents) : lastSeenText(host))),
    host?.ok ? workers : el("p", { class: "quiet" }, host?.note ?? "No connection."));
}

function crewView() {
  return [
    el("div", { class: "section-head" },
      el("h2", {}, lettering("Working now", 2)),
      el("button", { type: "button", class: "farm-button", "data-action": "openFarm" }, Pixel.icon("barn", 1.5), "Open farm")),
    ...MACHINES.map(hostRow),
  ];
}

function pulseText(silence, isSilent) {
  if (Bridge.isDemo) return "demo data";
  if (link === "lost") return "no connection";
  if (link === "connecting") return "updating…";
  return isSilent ? `no update for ${durationText(silence)}` : clock.format(now());
}

function renderPulse() {
  const silence = Date.now() - receivedAt;
  const isSilent = link === "lost" || (Bridge.mode === "app" && silence > SILENT_HOST_AFTER);
  byId("pulse").textContent = pulseText(silence, isSilent);
  byId("pulse").classList.toggle("silent", isSilent);
}

function renderWaiting() {
  if (Bridge.mode === "live") {
    byId("waiting-text").textContent = link === "lost" ? "No connection to the server. Is Tailscale on?" : "Waiting for the first numbers.";
  } else if (Date.now() - startedAt > SILENT_HOST_AFTER) {
    byId("waiting-text").textContent = "Still no numbers. Quit Tokendew from the tray and start it again.";
  }
}

function render() {
  if (!state) return renderWaiting();
  const tightest = tightestWindow();
  morphChildren(byId("hero"), [heroView(tightest)]);
  morphChildren(byId("providers"), state.limits.map((provider) => providerCard(provider, tightest)));
  morphChildren(byId("machines"), machinesView());
  morphChildren(byId("harvest"), harvestView());
  morphChildren(byId("crew"), crewView());
  refreshTip();
  renderPulse();
}

const form = byId("settings-form");
const field = (name) => form.elements[name];

function showNotifyValue() {
  const used = Number(field("notifyAt").value);
  byId("notify-value").textContent = `${used}% used (${100 - used}% left)`;
}

const changeSettings = (settings) => Bridge.send({ type: "setSettings", settings });

function addressField(name, formId, messageId, isValid, hint) {
  const input = byId(formId).elements[name];
  const say = (text) => { byId(messageId).textContent = text; };
  let synced = "";
  let saving = null;

  byId(formId).addEventListener("submit", (event) => {
    event.preventDefault();
    const address = input.value.trim();
    const isAccepted = isValid(address);
    input.setAttribute("aria-invalid", String(!isAccepted));
    say(isAccepted ? "Saving…" : hint);
    saving = isAccepted ? address : null;
    if (isAccepted) changeSettings({ [name]: address });
  });

  return {
    sync(address = "") {
      if (input.value === synced) input.value = address;
      synced = address;
      if (saving !== address) return;
      saving = null;
      say("Saved.");
    },
    forget() {
      saving = null;
      say("");
    },
  };
}

const vpsTarget = addressField("vpsTarget", "settings-form", "vps-message", (address) => SSH_TARGET.test(address), "Use user@host, without a port.");
const phoneUrl = addressField("phoneUrl", "phone-form", "phone-message", (address) => !address || PHONE_URL.test(address), "Use https://name.ts.net, with a port if needed and nothing after it.");

function syncSettings() {
  const { settings } = state;
  document.querySelector('[data-action="pin"]').setAttribute("aria-pressed", String(settings.panelPinned));
  field("hideTitles").checked = settings.hideTitles;
  field("startWithWindows").checked = settings.startWithWindows;
  if (document.activeElement !== field("notifyAt")) field("notifyAt").value = settings.notifyAt;
  vpsTarget.sync(settings.vpsTarget);
  phoneUrl.sync(settings.phoneUrl);
  showNotifyValue();
}

function showSettings(isOpen) {
  byId("settings").hidden = !isOpen;
  byId("limits").hidden = isOpen || !state;
  byId("waiting").hidden = isOpen || Boolean(state);
  vpsTarget.forget();
  phoneUrl.forget();
  document.querySelector('nav [data-action="settings"]').setAttribute("aria-expanded", String(isOpen));
  hideTip();
}

const actions = {
  refresh(button) {
    button.classList.add("busy");
    Bridge.send({ type: "refresh" });
  },
  pin: () => state && changeSettings({ panelPinned: !state.settings.panelPinned }),
  settings: () => state && showSettings(byId("settings").hidden),
  hide() {
    showSettings(false);
    Bridge.send({ type: "hide" });
  },
  table() {
    showTable = !showTable;
    render();
    hideTip();
  },
  openFarm: () => Bridge.send({ type: "openFarm" }),
};

const tooltip = byId("tooltip");

let tipTarget = null;
let isTouch = false;

function hideTip() {
  tipTarget = null;
  tooltip.hidden = true;
}

function showTip(target) {
  tipTarget = target;
  tooltip.textContent = target.dataset.tip;
  tooltip.hidden = false;
  const anchor = target.getBoundingClientRect();
  const { width, height } = tooltip.getBoundingClientRect();
  const left = Math.min(innerWidth - width - 8, Math.max(8, anchor.left + anchor.width / 2 - width / 2));
  const top = anchor.top - height - 8 > 0 ? anchor.top - height - 6 : Math.min(anchor.bottom + 6, innerHeight - height - 8);
  tooltip.style.left = `${Math.round(left)}px`;
  tooltip.style.top = `${Math.round(top)}px`;
}

function refreshTip() {
  if (!tipTarget) return;
  if (!tipTarget.isConnected || !tipTarget.dataset.tip) hideTip();
  else if (tipTarget.dataset.tip !== tooltip.textContent) showTip(tipTarget);
}

function onTipTarget(event) {
  const target = event.target.closest?.("[data-tip]");
  if (target) showTip(target);
  else hideTip();
}

function onTap(event) {
  if (event.target.closest("[data-tip]") === tipTarget) hideTip();
  else onTipTarget(event);
}

const byMouse = (listener) => (event) => event.pointerType !== "touch" && listener(event);
document.addEventListener("pointerover", byMouse(onTipTarget));
document.addEventListener("pointerleave", byMouse(hideTip));
document.addEventListener("pointerdown", (event) => { isTouch = event.pointerType === "touch"; });
document.addEventListener("focusin", (event) => event.target.matches(":focus-visible") && onTipTarget(event));
document.addEventListener("focusout", hideTip);
document.addEventListener("scroll", hideTip, true);

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (button) actions[button.dataset.action](button);
  else if (isTouch) onTap(event);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") actions.hide();
});
document.querySelector("[data-drag]").addEventListener("mousedown", (event) => {
  if (event.button === 0 && !event.target.closest("button")) Bridge.send({ type: "drag" });
});

field("notifyAt").addEventListener("input", showNotifyValue);
field("notifyAt").addEventListener("change", () => changeSettings({ notifyAt: Number(field("notifyAt").value) }));
for (const name of ["hideTitles", "startWithWindows"]) {
  field(name).addEventListener("change", () => changeSettings({ [name]: field(name).checked }));
}

for (const node of document.querySelectorAll("[data-lettering]")) {
  node.replaceChildren(...lettering(node.textContent, Number(node.dataset.lettering)));
}
for (const node of document.querySelectorAll("[data-icon]")) node.prepend(Pixel.icon(node.dataset.icon, 1.5));
for (const patch of document.querySelectorAll(".patch")) {
  patch.append(...["claude", "gemini", "commandcode", "claude", "gemini", "commandcode"].map((id) => Pixel.crop(id, "fresh", 3)));
}
byId("waiting-sprite").append(Pixel.crop(null, "fresh", 4));

Bridge.subscribe((next) => {
  const isFirst = !state;
  state = next;
  receivedAt = Date.now();
  document.querySelector('[data-action="refresh"]').classList.remove("busy");
  if (isFirst) showSettings(false);
  syncSettings();
  render();
});
Bridge.watchLink((next) => {
  link = next;
  if (link === "lost") document.querySelector('[data-action="refresh"]').classList.remove("busy");
  render();
});
setInterval(render, 5_000);
Bridge.send({ type: "ready" });
