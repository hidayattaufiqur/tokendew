(function (F) {
  'use strict';

  const LIVELY_MS = 1000 / 20, QUIET_MS = 1000 / 10, RESTING_MS = 1000 / 6, STILL_MS = 1000, RENDER_BUDGET_MS = 4;
  const query = new URLSearchParams(location.search);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = document.getElementById('scene');
  const scene = new F.Scene(canvas);
  const timing = { frames: 0, total: 0, worst: 0 };

  let clock = 0, last = performance.now(), scale = 2, timer = 0, state = null, pinned = null, pointed = null, season = '', present = null, shownMinute = 0;

  const hud = new F.Hud({
    onFocusAgent: id => { pinned = { kind: 'agent', id }; },
    onBlurAgent: () => { pinned = null; }
  });

  function moment() {
    const date = new Date(), minute = Math.floor(date / 60000);
    if (minute !== present?.minute) present = { minute, ...describeMoment(date) };
    return present;
  }

  function describeMoment(date) {
    const forced = query.has('hour') ? parseFloat(query.get('hour')) : NaN;
    const hour = Number.isFinite(forced) ? ((forced % 24) + 24) % 24 : date.getHours() + date.getMinutes() / 60;
    const wanted = query.get('season'), now = F.SEASONS[wanted] ? wanted : F.seasonOfMonth(date.getMonth());
    return { date, hour, season: now, weather: query.get('weather') || F.sky.weatherAt(date, hour, now) };
  }

  function fit() {
    const dpr = devicePixelRatio || 1, w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
    if (!w || !h) return;
    const roomy = Math.min(w / F.CORE.w, h / F.CORE.h);
    scale = Math.max(1, Math.floor(roomy + 0.06));
    if (scale === 1 && roomy > 1.55) scale = 2;
    season = moment().season;
    const vw = Math.ceil(w / scale), vh = Math.ceil(h / scale);
    scene.resize(vw, vh, season);
    canvas.style.width = `${vw * scale / dpr}px`;
    canvas.style.height = `${vh * scale / dpr}px`;
    measureHud();
  }

  const cssPerPixel = () => scale / (devicePixelRatio || 1);

  function measureHud() {
    scene.tagsSettled = false;
    const unit = cssPerPixel();
    scene.hudRects = [...document.querySelectorAll('#hud .sign')].map(node => {
      const r = node.getBoundingClientRect();
      return [r.x / unit - 2, r.y / unit - 2, r.width / unit + 4, r.height / unit + 4];
    });
  }

  function advance(ms) {
    clock += ms;
    scene.reduced = calm.matches;
    scene.step(ms, clock, F.sky.lightAt(moment().hour).night);
  }

  function paint() {
    const now = moment();
    if (now.season !== season) fit();
    scene.hovered = (pointed || pinned)?.kind === 'agent' ? (pointed || pinned).id : null;
    scene.draw(clock, now.hour, now.weather);
    if (now.minute !== shownMinute) {
      shownMinute = now.minute;
      hud.showClock(now.date, now.hour, now.season, now.weather);
    }
    hud.nudge(!calm.matches && clock % 1200 >= 600);
    showCard();
  }

  function frame() {
    timer = 0;
    if (document.hidden) return;
    const start = performance.now();
    advance(Math.min(120, start - last));
    last = start;
    F.renderUntil(calm.matches ? Infinity : start + RENDER_BUDGET_MS);
    paint();
    F.renderUntil(Infinity);
    const spent = performance.now() - start;
    timing.frames++;
    timing.total += spent;
    timing.worst = Math.max(timing.worst, spent);
    schedule(Math.max(4, (calm.matches ? STILL_MS : scene.lively ? LIVELY_MS : scene.resting ? RESTING_MS : QUIET_MS) - spent));
  }

  function schedule(wait) {
    if (!timer && !document.hidden) timer = setTimeout(() => requestAnimationFrame(frame), wait);
  }

  function anchorOf(target) {
    const unit = cssPerPixel();
    if (target.kind === 'agent') {
      const member = scene.crew.members.get(target.id);
      if (!member) return null;
      const at = scene.toScreen(member.x, member.y - member.wardrobe.heightOf(member.pose));
      return { x: at.x * unit, y: at.y * unit, half: member.wardrobe.widthOf(member.dir) / 2 * unit };
    }
    const at = scene.toScreen(target.x, target.y);
    return { x: at.x * unit, y: at.y * unit, half: 20 * unit };
  }

  function showCard() {
    const target = pointed || pinned, anchor = target && state && anchorOf(target);
    hud.showCard(anchor ? target : null, anchor, state);
  }

  function pickAt(event) {
    const unit = cssPerPixel();
    return scene.pick(event.clientX / unit, event.clientY / unit);
  }

  canvas.addEventListener('pointermove', event => {
    pointed = pickAt(event);
    canvas.classList.toggle('pointing', !!pointed);
    const unit = cssPerPixel();
    scene.pointer = { x: scene.world.x0 + event.clientX / unit / scene.vw * scene.world.w, y: scene.world.y0 + event.clientY / unit / scene.vh * scene.world.h };
  });
  canvas.addEventListener('pointerleave', () => { pointed = null; });
  canvas.addEventListener('click', event => {
    const hit = pickAt(event);
    pinned = hit && !(pinned && pinned.id === hit.id && pinned.kind === hit.kind) ? hit : null;
  });
  addEventListener('keydown', event => { if (event.key === 'Escape') pinned = null; });
  document.getElementById('openPanel').addEventListener('click', () => window.Bridge.send({ type: 'openPanel' }));
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    schedule(0);
  });

  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(fit, 90);
  });
  calm.addEventListener('change', () => { schedule(0); });

  function receive(next) {
    state = { ...next, receivedAt: performance.now() };
    scene.setState(state, clock);
    hud.showState(state);
    measureHud();
  }

  if (query.has('debug')) window.FARM_DEBUG = {
    scene, timing, receive,
    get state() { return state; },
    step(ms) {
      for (let left = ms; left > 0; left -= 40) advance(Math.min(40, left));
      paint();
    }
  };

  fit();
  window.Bridge.subscribe(receive);
  window.Bridge.send({ type: 'ready' });
  schedule(0);
})(window.Farm);
