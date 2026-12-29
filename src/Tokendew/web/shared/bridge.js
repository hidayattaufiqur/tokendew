(() => {
  const host = window.chrome?.webview ?? null;
  const subscribers = new Set();
  let latest = null;

  function publish(state) {
    latest = state;
    for (const callback of subscribers) callback(state);
  }

  function onHostMessage(event) {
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

  function subscribe(callback) {
    subscribers.add(callback);
    if (latest) callback(latest);
    return () => subscribers.delete(callback);
  }

  function send(message) {
    if (host) host.postMessage(message);
    else answerDemo(message);
  }

  window.Bridge = { subscribe, send, isDemo: !host };

  if (host) host.addEventListener("message", onHostMessage);
  else loadDemoState().then(publish);
})();
