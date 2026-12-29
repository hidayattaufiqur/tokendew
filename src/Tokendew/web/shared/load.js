(() => {
  const FRESH_FOR = 15_000;
  const HIGH = 85;
  const CRITICAL = 95;
  const MINUTE = 6;
  const ENOUGH_OF_A_MINUTE = 5;

  function reading(host, now) {
    const load = host?.load;
    if (!load) return null;
    return window.Bridge.isDemo || now - Date.parse(load.at) <= FRESH_FOR ? load : null;
  }

  function toneOf(percent) {
    const shown = Math.round(percent);
    return shown >= CRITICAL ? "critical" : shown >= HIGH ? "high" : "ok";
  }

  function cpuOverMinute(load) {
    const known = load.cpuHistory.slice(-MINUTE).filter((percent) => percent !== null);
    return known.length < ENOUGH_OF_A_MINUTE ? null : known.reduce((sum, percent) => sum + percent, 0) / known.length;
  }

  const percentText = (percent) => (percent === null ? "–" : `${Math.round(percent)}%`);

  // Windows and df -h count a GB as 1024^3 bytes too.
  function amountText({ used, total }) {
    const [part, all] = [used, total].map((bytes) => bytes / 1024 ** 3);
    return `${part.toFixed(part < 10 ? 1 : 0)} of ${all.toFixed(all < 10 ? 1 : 0)} GB`;
  }

  function store(id, name, amount) {
    const percent = (amount.used / amount.total) * 100;
    const tone = toneOf(percent);
    return { id, name, percent, tone, warning: tone === "ok" ? null : tone, detail: amountText(amount) };
  }

  function parts(load) {
    const tone = toneOf(cpuOverMinute(load));
    return [
      { id: "cpu", name: "CPU", percent: load.cpu, tone, warning: tone === "ok" ? null : `${tone} for a minute`, detail: `${load.cores} cores` },
      store("memory", "Memory", load.memory),
      store("disk", "Disk", load.disk),
    ];
  }

  function usedText({ percent, warning, detail }) {
    return [percent === null ? "not measured yet" : `${percentText(percent)} used`, warning, detail].filter(Boolean).join(", ");
  }

  window.Load = { reading, parts, percentText, amountText, usedText };
})();
