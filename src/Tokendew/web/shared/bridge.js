(() => {
  const FIRST_PAUSE = 2_000;
  const LONGEST_PAUSE = 15_000;
  const SILENT_SERVER_AFTER = 15_000;

  const host = window.chrome?.webview ?? null;
  const mode = host ? "app" : location.protocol.startsWith("http") ? "live" : "demo";
  const subscribers = new Set();
  const linkWatchers = new Set();
  let latest = null;
  let link = mode === "live" ? "connecting" : "open";

  function publish(state) {
    latest = state;
    for (const callback of subscribers) callback(state);
  }

  function setLink(next) {
    if (next === link) return;
    link = next;
    for (const callback of linkWatchers) callback(link);
  }

  function onMessage(event) {
    const message = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
    if (message?.type === "state") publish(message);
  }

  function loadDemoState() {
    return new Promise((resolve, reject) => {
      if (window.DEMO_STATE) return resolve(window.DEMO_STATE);
      const script = document.createElement("script");
      script.src = "../shared/demo-state.js";
      script.onload = () => resolve(window.DEMO_STATE);
      script.onerror = () => reject(new Error("demo-state.js could not be loaded"));
      document.head.append(script);
    });
  }

  function answerDemo(message) {
    console.info("[bridge demo]", message);
    if (!latest) return;
    if (message.type === "setSettings") {
      publish({ ...latest, settings: { ...latest.settings, ...message.settings } });
    }
    if (message.type === "refresh") publish({ ...latest });
  }

  function openStream() {
    let source = null;
    let timer = 0;
    let pause = FIRST_PAUSE;

    function close() {
      clearTimeout(timer);
      source?.close();
      source = null;
    }

    function expectMessage() {
      clearTimeout(timer);
      timer = setTimeout(onLost, SILENT_SERVER_AFTER);
    }

    function onLost() {
      close();
      setLink("lost");
      timer = setTimeout(connect, pause);
      pause = Math.min(pause * 2, LONGEST_PAUSE);
    }

    function connect() {
      close();
      source = new EventSource("../api/events");
      source.onmessage = (event) => {
        pause = FIRST_PAUSE;
        expectMessage();
        setLink("open");
        onMessage(event);
      };
      source.onerror = onLost;
      expectMessage();
    }

    function restart() {
      close();
      if (document.hidden) return;
      pause = FIRST_PAUSE;
      setLink("connecting");
      connect();
    }

    document.addEventListener("visibilitychange", restart);
    restart();
    return restart;
  }

  function subscribe(callback) {
    subscribers.add(callback);
    if (latest) callback(latest);
    return () => subscribers.delete(callback);
  }

  function watchLink(callback) {
    linkWatchers.add(callback);
    callback(link);
    return () => linkWatchers.delete(callback);
  }

  function connectApp() {
    host.addEventListener("message", onMessage);
    return (message) => host.postMessage(message);
  }

  function connectLive() {
    const answers = {
      refresh: openStream(),
      openFarm: () => location.assign("../farm/index.html"),
      openPanel: () => location.assign("../panel/index.html"),
    };
    return (message) => answers[message.type]?.();
  }

  function connectDemo() {
    loadDemoState().then(publish);
    return answerDemo;
  }

  document.documentElement.dataset.mode = mode;
  const send = { app: connectApp, live: connectLive, demo: connectDemo }[mode]();
  window.Bridge = { subscribe, watchLink, send, mode, isDemo: mode === "demo" };
})();
