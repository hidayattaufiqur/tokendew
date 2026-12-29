(function (F) {
  'use strict';

  const { C, Pix, makeCanvas, sky, drawSprite } = F;
  const HOUSE = { x: 58, y: 80 }, HUT = { x: 354, y: 86 }, SERVER = { x: 399, y: 94 };
  const GROWTH_TOKENS = [2e6, 25e6, 80e6];
  const SIDES = { laptop: { x: 128, y: 132 }, vps: { x: 354, y: 132 } };
  const STRIKE_AT = { hoe: 480, axe: 460, pick: 440 };

  const litWindow = new Pix(10, 9).rect(0, 0, 10, 9, '#ffdf86').rect(0, 0, 10, 3, '#fff3bd').rect(5, 0, 1, 9, C.wood[2]).rect(0, 4, 10, 1, C.wood[2]).canvas();
  const litRound = new Pix(7, 7).ellipse(3, 3, 3, 3, '#ffe9a6').rect(3, 0, 1, 7, C.wood[2]).rect(0, 3, 7, 1, C.wood[2]).canvas();
  const litPaper = (() => {
    const p = new Pix(14, 18).rect(0, 0, 14, 18, '#ffe3a0').rect(2, 4, 10, 11, '#fff2c4');
    for (let y = 0; y < 18; y += 5) p.rect(0, y, 14, 1, C.wood[3]);
    return p.rect(3, 0, 1, 18, C.wood[3]).rect(7, 0, 1, 18, C.wood[2]).rect(11, 0, 1, 18, C.wood[3]).canvas();
  })();

  class Labels {
    constructor() { this.cache = new Map(); }
    get(text, ink, plate, edge) {
      const key = [text, ink, plate, edge].join('|');
      let img = this.cache.get(key);
      if (img) return img;
      if (this.cache.size > 160) this.cache.delete(this.cache.keys().next().value);
      const w = F.textWidth(text), p = new Pix(w + (plate ? 8 : 2), plate ? 12 : 9);
      if (plate) {
        p.rect(1, 0, p.w - 2, 12, plate).rect(0, 1, p.w, 10, plate).rect(1, 11, p.w - 2, 1, edge);
        F.stamp(p, 4, 2, text, ink);
      } else {
        F.stamp(p, 1, 1, text, ink);
        p.outline(F.INK, 1);
      }
      img = p.canvas();
      this.cache.set(key, img);
      return img;
    }
  }

  const tightest = limit => {
    const used = (limit.windows || []).map(w => w.usedPercent).filter(v => v !== null && v !== undefined);
    return limit.status === 'unavailable' || !used.length ? null : Math.max(0, Math.min(100, 100 - Math.max(...used)));
  };

  class Scene {
    constructor(canvas) {
      this.canvas = canvas;
      this.g = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      this.labels = new Labels();
      this.life = new F.Life();
      this.crew = null;
      this.bridges = { true: F.buildBridge(true), false: F.buildBridge(false) };
      this.bells = { bell: F.props.bell(false), gong: F.props.bell(true) };
      this.bubbles = { alert: F.props.bubble('alert'), think: [0, 1, 2, 3].map(i => F.props.bubble('think', i)), cloud: F.props.raincloud() };
      this.noLinkSign = F.props.signpost('no link');
      this.nameVps('vps');
      this.plaques = F.TANKS.map(t => this.plaque(F.PROVIDER[t.id]));
      this.levels = new Map();
      this.camera = { x: 0, y: 0 };
      this.state = null;
      this.vpsUp = true;
      this.crops = [];
      this.cropKey = '';
      this.tagRects = [];
      this.lightFrame = -1;
      this.reduced = false;
    }

    nameVps(name) {
      if (name === this.vpsName) return;
      this.vpsName = name;
      this.vpsSign = F.props.signpost(F.fit(name, 56));
    }

    signFor(item) {
      if (item.id === 'vpsSign') return this.vpsSign;
      return item.id === 'laptopSign' && !this.vpsUp ? this.noLinkSign : item.sprite;
    }

    plaque({ lines, ramp }) {
      const w = Math.max(...lines.map(F.textWidth)) + 6, h = lines.length * 8 + 5, p = new Pix(w + 2, h + 2);
      p.rect(1, 1, w, h, C.wood[3]).rect(1, 1, w, 1, C.wood[5]).rect(1, h, w, 1, C.wood[1]).rect(1, 2, 2, h - 2, ramp[2]).rect(w - 1, 2, 2, h - 2, ramp[2]);
      lines.forEach((line, i) => F.stamp(p, 1 + Math.round((w - F.textWidth(line)) / 2), 4 + i * 8, line, C.wood[0]));
      return p.outline(F.INK).sprite((w + 2) >> 1, 0);
    }

    resize(w, h, season) {
      const { CORE } = F;
      this.vw = w;
      this.vh = h;
      this.season = season;
      this.canvas.width = w;
      this.canvas.height = h;
      const worldW = Math.max(w, CORE.w), worldH = Math.max(h, CORE.h);
      const spareX = worldW - CORE.w;
      this.world = { x0: -Math.min(Math.floor(spareX / 2), 44 + Math.floor(Math.max(0, spareX - 88) * 0.35)), y0: -Math.floor((worldH - CORE.h) / 2), w: worldW, h: worldH };
      this.layers = F.buildScene(this.world, season);
      this.backdrop = makeCanvas(worldW, worldH);
      this.backdropG = this.backdrop.getContext('2d');
      this.wave = -1;
      this.tagsSettled = false;
      this.light = makeCanvas(w, h);
      this.lightG = this.light.getContext('2d');
      this.steadyLight = makeCanvas(w, h);
      this.steadyG = this.steadyLight.getContext('2d');
      this.steadyKey = '';
      this.lightFrame = -1;
      if (!this.crew) this.crew = new F.Crew(this.layers.solids);
      this.cropKey = '';
      if (this.state) this.plantCrops();
      this.aimCamera(this.isHalfView ? this.look || SIDES[this.side] : null, true);
    }

    setState(state, clock) {
      this.state = state;
      this.tagsSettled = false;
      this.vpsUp = state.hosts?.vps?.ok !== false;
      this.nameVps(state.hosts?.vps?.name || 'vps');
      this.crew.sync(state.agents || [], clock);
      this.chooseSide(state.agents || []);
      this.plantCrops();
    }

    plantCrops() {
      const limits = Object.fromEntries((this.state.limits || []).map(l => [l.id, l]));
      const today = (this.state.history || []).at(-1) || {};
      const plan = [...F.PLOTS, { ...F.ISLAND_PLOT, id: 'commandcode', island: true }].map(plot => {
        const limit = limits[plot.id], tokens = limit?.today?.tokens ?? today[plot.id] ?? 0, left = limit ? tightest(limit) : null;
        return { plot, tokens, stage: GROWTH_TOKENS.filter(t => tokens >= t).length, wilted: left !== null && left < 12 };
      });
      const key = plan.map(p => `${p.stage}${p.wilted}${p.tokens > 0}`).join();
      if (key === this.cropKey) return;
      this.cropKey = key;
      const art = new Map(), sprite = (kind, stage, wilted) => {
        const k = kind + stage + wilted;
        if (!art.has(k)) art.set(k, F.props.crop(kind, stage, wilted));
        return art.get(k);
      };
      this.crops = plan.flatMap(({ plot, tokens, stage, wilted }) => {
        if (!tokens) return [];
        const kind = F.PROVIDER[plot.id].crop, list = [];
        for (let y = plot.y + 8, row = 0; y < plot.y + plot.h; y += 9, row++) for (const dx of [6, plot.w - 6]) {
          const vary = F.cell(row, dx, plot.x), s = Math.max(0, Math.min(3, stage + (vary > 0.8 && stage < 3 ? 1 : vary < 0.2 ? -1 : 0)));
          list.push({ sprite: sprite(kind, s, wilted), x: plot.x + dx, y, z: y });
        }
        return list;
      });
    }

    chooseSide(agents) {
      const waiting = agents.filter(a => a.activity === 'waiting'), isFirst = !this.side;
      if (!isFirst && !waiting.length) return;
      const wanted = waiting.length ? waiting : agents.filter(a => !['idle', 'sleeping'].includes(a.activity));
      this.side = wanted.filter(a => a.host === 'vps').length > wanted.length / 2 ? 'vps' : 'laptop';
      if (isFirst && this.isHalfView) this.aimCamera(SIDES[this.side], true);
    }

    lookFrom(x, y) {
      this.aimCamera({ x: x + this.vw / 2, y: y + this.vh / 2 }, true);
      this.look = { x: this.camera.x + this.vw / 2, y: this.camera.y + this.vh / 2 };
    }

    aimCamera(focus, snap = false) {
      const { CORE } = F, { world } = this;
      const target = focus || { x: CORE.w / 2, y: CORE.h / 2 };
      const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
      const x = clamp(target.x - this.vw / 2, world.x0, world.x0 + world.w - this.vw), y = clamp(target.y - this.vh / 2, world.y0, world.y0 + world.h - this.vh);
      const ease = snap || this.reduced ? 1 : 0.06;
      this.camera.x += (x - this.camera.x) * ease;
      this.camera.y += (y - this.camera.y) * ease;
    }

    get lively() { return this.crew.visible().some(m => m.busy); }

    get resting() { return !this.crew.visible().some(m => m.busy || !['idle', 'sleeping'].includes(m.agent.activity)); }

    get isHalfView() { return this.vw < F.CORE.w * 0.75; }

    get cropped() { return this.world.w > this.vw || this.world.h > this.vh; }

    step(dt, clock, night) {
      this.crew.instant = this.reduced;
      this.crew.step(dt, clock);
      if (!this.reduced) this.life.step(dt, night);
      for (const limit of this.state?.limits || []) {
        const goal = tightest(limit), now = this.levels.get(limit.id);
        this.levels.set(limit.id, goal === null ? null : now === undefined || now === null || this.reduced ? goal : now + (goal - now) * Math.min(1, dt / 900));
      }
      if (this.cropped) {
        const waiting = this.crew.visible().filter(m => m.agent.activity === 'waiting');
        const center = this.look || (this.isHalfView ? SIDES[this.side] : waiting.length ? { x: average(waiting, 'x'), y: average(waiting, 'y') } : this.pointer);
        this.aimCamera(center);
      }
    }

    draw(clock, hour, weather) {
      const { g, world } = this, x0 = Math.round(this.camera.x), y0 = Math.round(this.camera.y);
      const view = { x0, y0, w: this.vw, h: this.vh }, light = sky.lightAt(hour), t = this.reduced ? 0 : clock;
      this.view = view;
      this.night = light.night;
      g.setTransform(1, 0, 0, 1, 0, 0);
      this.lapWaves(t);
      g.drawImage(this.backdrop, world.x0 - x0, world.y0 - y0);
      g.translate(-x0, -y0);
      this.life.drawWater(g, t, view, this.season === 'winter');
      this.drawBridge(t);
      F.drawPondWhale(g, t, F.POND.x - 5 + Math.sin(t / 7000) * 3, F.POND.y + 13);
      F.drawPondWhale(g, t + 1900, 297 + Math.sin(t / 9000) * 9, Math.min(284, world.y0 + world.h - 10));
      if (this.resting && !this.reduced) F.drawTinyAnts(g, t);
      this.drawActors(clock, t);
      if (light.night < 0.6 && weather !== 'rain') sky.drawCloudShadows(g, view, t, 1 - light.night);
      this.life.drawAir(g, t, view, this.season, light.night, weather);
      if (this.crew.indoors('vps').length || light.night > 0.4) F.smoke(g, t, 368, 42, light.night, 4);
      this.applyLight(light, clock, weather);
      this.drawGlowing(t, light.night);
      sky.drawFireflies(g, view, t, this.season === 'winter' || weather === 'rain' ? 0 : light.night);
      sky.drawMoonPath(g, t, light.night);
      if (!this.vpsUp) sky.drawFog(g, t);
      if (!this.reduced) sky.drawWeather(g, view, weather, t, this.season);
      this.drawLevels();
      this.drawTags(clock);
      this.drawSignals(clock, t);
    }

    lapWaves(t) {
      const wave = Math.floor(t / 300) % 15;
      if (wave === this.wave) return;
      this.wave = wave;
      const { backdropG: b, layers } = this, k = Math.floor(wave / 5), f = wave % 5 / 5;
      b.globalAlpha = 1;
      b.drawImage(layers.ground, 0, 0);
      b.globalAlpha = 1 - f * 0.8;
      b.drawImage(layers.foam[2 - k], 0, 0);
      b.globalAlpha = f * 0.8;
      b.drawImage(layers.foam[(4 - k) % 3], 0, 0);
    }

    drawBridge(t) {
      const { g } = this, bridge = this.bridges[this.vpsUp], { arch } = bridge;
      g.drawImage(bridge.back, bridge.x, bridge.y);
      g.drawImage(bridge.front, bridge.x, bridge.y);
      if (!this.vpsUp) return;
      for (let i = 0; i < 3; i++) {
        const p = (t / 2600 + i / 3) % 1, east = i % 2 === 0, x = east ? p * 50 : 50 - p * 50, y = bridge.y + 11 - arch(x);
        g.fillStyle = east ? '#ffe98a' : '#8ff0ea';
        g.fillRect(Math.round(bridge.x + 5 + x), y, 2, 2);
      }
    }

    drawActors(clock, t) {
      const { g } = this, members = this.crew.visible(), list = [...this.layers.items, ...this.crops, ...this.life.sprites(t, this.night, this.reduced)];
      for (const member of members) {
        const { shadow } = member.wardrobe.body, [sway] = member.wardrobe.sway(member.pose, t);
        if (member.pose !== 'sleep') g.drawImage(shadow, Math.round(member.x) + sway - (shadow.width >> 1), Math.round(member.y) - (shadow.height >> 1));
        list.push({ member, z: member.pose === 'sleep' ? member.y - 6 : member.y });
      }
      F.TANKS.forEach((tank, i) => list.push({ sprite: this.plaques[i], x: tank.x, y: tank.y + 3, z: tank.y + 19 }));
      list.sort((a, b) => a.z - b.z);
      for (const item of list) {
        if (item.member) this.drawMember(item.member, clock);
        else {
          drawSprite(g, this.signFor(item), item.x, item.y);
          if (item.id) this.drawExtras(item, clock, t);
        }
      }
    }

    drawMember(member, clock) {
      const { g } = this, { AX, FEET } = F.CHAR, x = Math.round(member.x), y = Math.round(member.y), hop = this.reduced ? 0 : member.hop(clock);
      const shown = this.reduced ? Math.floor(member.poseSince) + 400 : clock;
      const [dx, dy] = member.wardrobe.sway(member.pose, this.reduced ? 0 : clock);
      g.drawImage(member.image(shown), x - AX + dx, y - FEET - hop + dy);
      if (this.reduced) return;
      this.drawWork(member, clock, x, y);
    }

    drawWork(member, clock, x, y) {
      const { g } = this, side = member.dir === 'left' ? -1 : 1, at = member.phase(clock) % (F.POSE_LENGTH[member.pose] || 1);
      const speck = (dx, dy, color, size = 1) => { g.fillStyle = color; g.fillRect(Math.round(x + dx), Math.round(y + dy), size, size); };
      const strike = STRIKE_AT[member.pose], [reach] = member.wardrobe.body.strike;
      if (strike && at > strike && at < strike + 300) {
        const p = (at - strike) / 300, colors = member.pose === 'hoe' ? [C.soil[3], C.soil[2]] : member.pose === 'axe' ? [C.wood[5], C.wood[3]] : [C.stone[4], C.gold[3]];
        for (let i = 0; i < 5; i++) speck(side * (reach + (i - 2) * 3 * p * 2), -2 - Math.sin(p * Math.PI) * (4 + i * 2) + (i % 2), colors[i % 2], i < 2 ? 2 : 1);
      }
      if (member.pose === 'fish') this.drawLine(member, clock, x, y, side);
    }

    drawLine(member, clock, x, y, side) {
      const { g } = this, vertical = member.dir === 'up' || member.dir === 'down', { look, body } = member.wardrobe;
      const [tx, ty] = F.rodTip(look, member.dir, F.frameIndex('fish', member.phase(clock))), tip = [x + tx, y + ty];
      const cast = (clock + member.seed) % 15000, biting = cast > 13200;
      const float = vertical ? [x + tx, y + (member.dir === 'up' ? -body.h - 11 : 14)] : [x + tx + side * 8, y + 3];
      float[1] += biting ? Math.floor(clock / 110) % 2 * 2 : Math.round(Math.sin(clock / 640 + member.seed));
      g.fillStyle = 'rgba(255,255,255,0.75)';
      const n = Math.max(Math.abs(float[0] - tip[0]), Math.abs(float[1] - tip[1]), 1);
      for (let i = 0; i <= n; i++) {
        const p = i / n, sag = vertical ? 0 : Math.sin(p * Math.PI) * 3;
        g.fillRect(Math.round(tip[0] + (float[0] - tip[0]) * p), Math.round(tip[1] + (float[1] - tip[1]) * p + sag), 1, 1);
      }
      g.fillStyle = '#e2504a';
      g.fillRect(float[0] - 1, float[1] - 2, 3, 2);
      g.fillStyle = '#ffffff';
      g.fillRect(float[0] - 1, float[1], 3, 1);
      const ring = (clock / 1200) % 1;
      g.globalAlpha = 1 - ring;
      g.fillStyle = C.water[5];
      g.fillRect(float[0] - 3 - Math.round(ring * 3), float[1] + 2, 2, 1);
      g.fillRect(float[0] + 2 + Math.round(ring * 3), float[1] + 2, 2, 1);
      g.globalAlpha = 1;
      if (cast > 14300) {
        const p = (cast - 14300) / 700, fx = float[0] + (x - float[0]) * p * 0.7, fy = float[1] - Math.sin(p * Math.PI) * 16;
        g.fillStyle = '#f59a56';
        g.fillRect(Math.round(fx) - 2, Math.round(fy), 5, 2);
        g.fillStyle = '#ffd9a0';
        g.fillRect(Math.round(fx) - 1, Math.round(fy) + 2, 3, 1);
        g.fillStyle = '#f59a56';
        g.fillRect(Math.round(fx) + 3, Math.round(fy) - 1, 1, 4);
      }
    }

    drawExtras(item, clock, t) {
      const { g } = this;
      if (item.id.startsWith('tank:')) return this.drawTank(item, t);
      if (item.id === 'fire' || item.id === 'islandFire') {
        if (this.reduced || item.id === 'fire' || this.vpsUp) drawSprite(g, F.FLAMES[Math.floor(t / 130) % 4], item.x, item.y - 2);
        if (!this.reduced) for (let i = 0; i < 3; i++) {
          const p = (t / 1500 + i / 3) % 1;
          g.fillStyle = p < 0.5 ? C.fire[2] : C.fire[1];
          g.fillRect(Math.round(item.x + Math.sin(p * 6 + i * 2) * 4), Math.round(item.y - 9 - p * 16), 1, 1);
        }
      }
      if (item.id === 'bell' || item.id === 'gong') {
        const host = item.id === 'bell' ? 'laptop' : 'vps';
        const ringing = this.crew.visible().some(m => m.pose === 'ring' && m.host === host);
        const sway = ringing && !this.reduced ? Math.round(Math.sin(clock / 130) * 2) : 0;
        drawSprite(g, this.bells[item.id], item.x + sway, item.y - 25);
        if (ringing && !this.reduced) for (let i = 0; i < 2; i++) {
          const p = (clock / 700 + i / 2) % 1, spread = 9 + p * 9;
          g.globalAlpha = 1 - p;
          g.fillStyle = C.gold[3];
          for (const s of [-1, 1]) for (let k = -2; k <= 2; k++) g.fillRect(Math.round(item.x + s * (spread - Math.abs(k) * 0.8)), item.y - 17 + k * 2, 1, 2);
          g.globalAlpha = 1;
        }
      }
      const door = item.id === 'house' ? this.crew.doorOpenUntil.laptop : item.id === 'hut' ? this.crew.doorOpenUntil.vps : 0;
      if (door > clock) {
        const [x, y, w, h] = item.id === 'house' ? [51, 57, 14, 21] : [347, 64, 14, 18];
        g.fillStyle = '#3a2230';
        g.fillRect(x, y, w, h);
        g.fillStyle = '#ffcf7a';
        g.fillRect(x + 2, y + 3, w - 4, h - 3);
        g.fillStyle = '#b8473f';
        g.fillRect(x, y, 3, h);
      }
      if (item.id === 'server') this.drawLeds(t);
    }

    drawLeds(t) {
      const { g } = this, busy = this.crew.visible().filter(m => m.host === 'vps' && !['idle', 'sleeping'].includes(m.agent.activity)).length;
      const blink = 700 - 6 * (this.state?.hosts?.vps?.load?.cpu ?? 0);
      F.LED_ROWS.forEach((row, r) => {
        for (let i = 0; i < 4; i++) {
          const on = this.vpsUp && F.cell(Math.floor(t / blink) + i * 3, r, i) > (busy ? 0.4 : 0.55);
          g.fillStyle = !this.vpsUp ? (r === 0 && i === 0 && Math.floor(t / 600) % 2 === 0 ? '#ff5a4a' : '#23274a') : on ? (i === 3 ? '#ffd23f' : '#6ff0b0') : '#2b6a5c';
          g.fillRect(SERVER.x - 15 + 11 + i * 2, SERVER.y - 39 + row, 1, 1);
        }
      });
    }

    drawTank(item, t) {
      const { g } = this, id = item.id.slice(5), limit = (this.state?.limits || []).find(l => l.id === id), level = this.levels.get(id);
      const x = item.x - 11, top = item.y - 32, h = 24, w = 22;
      if (!limit || level === null || level === undefined) {
        g.fillStyle = 'rgba(210,214,226,0.35)';
        for (let i = 0; i < h; i += 4) g.fillRect(x, top + i, w, 2);
        return;
      }
      const ramp = level < 10 ? ['#8c2436', '#d6414a', '#ff8a78'] : level < 25 ? ['#a8612f', '#e79a35', '#ffd873'] : ['#2c62a0', '#3f97d0', '#a5e3f0'];
      const depth = Math.max(level > 0 ? 2 : 0, Math.round(h * level / 100)), surface = top + h - depth;
      g.fillStyle = ramp[1];
      g.fillRect(x, surface, w, depth);
      g.fillStyle = ramp[0];
      g.fillRect(x, surface + Math.floor(depth * 0.62), w, depth - Math.floor(depth * 0.62));
      g.fillStyle = ramp[2];
      for (let i = 0; i < w; i++) if (depth) g.fillRect(x + i, surface + (Math.sin(i * 0.75 + t / 420 + item.x) > 0.25 ? 0 : -1), 1, 1);
      for (let i = 0; i < 3 && depth > 6; i++) {
        const p = (t / (2600 + i * 500) + i * 0.4) % 1;
        g.fillRect(x + 4 + i * 6, Math.round(top + h - 2 - p * (depth - 4)), 1, 1);
      }
      g.fillStyle = 'rgba(255,255,255,0.34)';
      g.fillRect(x + 2, top + 2, 2, h - 5);
      g.fillRect(x + 5, top + 2, 1, h - 9);
      if (level < 25) {
        const p = (t / 1500 + item.x * 0.13) % 1;
        g.fillStyle = ramp[1];
        g.fillRect(item.x + 9, Math.round(item.y - 5 + p * p * 9), 1, 2);
      }
    }

    drawLevels() {
      const { g } = this;
      for (const tank of F.TANKS) {
        const level = this.levels.get(tank.id), limit = this.state?.limits?.find(l => l.id === tank.id);
        const text = this.labels.get(!limit || level === null || level === undefined ? '?' : `${Math.round(level)}%`, C.white);
        g.globalAlpha = limit?.status === 'stale' ? 0.65 : 1;
        g.drawImage(text, tank.x - (text.width >> 1), tank.y - 23);
      }
      g.globalAlpha = 1;
    }

    applyLight(light, clock, weather) {
      const { g, lightG: l } = this, gloomy = weather === 'rain', active = light.night > 0 || gloomy || light.color[2] < 254 || !this.vpsUp;
      if (!active) return;
      const beat = this.reduced ? 0 : Math.floor(clock / (this.lively ? 160 : 300)), { x0, y0, w, h } = this.view;
      const base = light.color.map((v, i) => Math.round(v * (gloomy ? [0.74, 0.8, 0.9][i] : 1)));
      const steady = [base, this.vpsUp, x0, y0].join();
      if (steady !== this.steadyKey) {
        this.steadyKey = steady;
        this.lightFrame = -1;
        const s = this.steadyG;
        s.setTransform(1, 0, 0, 1, 0, 0);
        s.globalCompositeOperation = 'source-over';
        s.globalAlpha = 1;
        s.fillStyle = `rgb(${base.join()})`;
        s.fillRect(0, 0, w, h);
        s.translate(-x0, -y0);
        if (!this.vpsUp) this.dimIsland(s);
        s.globalCompositeOperation = 'lighter';
        if (light.night > 0.05) this.castSteadyLights(s, light.night);
      }
      if (beat !== this.lightFrame) {
        this.lightFrame = beat;
        l.setTransform(1, 0, 0, 1, 0, 0);
        l.globalAlpha = 1;
        l.globalCompositeOperation = 'copy';
        l.drawImage(this.steadyLight, 0, 0);
        l.translate(-x0, -y0);
        l.globalCompositeOperation = 'lighter';
        if (light.night > 0.05) this.castMovingLights(l, light.night, beat);
      }
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'multiply';
      g.drawImage(this.light, 0, 0);
      g.restore();
    }

    dimIsland(l) {
      const { ISLAND: I } = F;
      const shade = l.createRadialGradient(0, 0, I.rx * 0.8, 0, 0, I.rx * 1.6);
      shade.addColorStop(0, '#8792b8');
      shade.addColorStop(1, '#ffffff');
      l.save();
      l.globalCompositeOperation = 'multiply';
      l.translate(I.x, I.y - 6);
      l.scale(1, I.ry / I.rx);
      l.fillStyle = shade;
      l.beginPath();
      l.arc(0, 0, I.rx * 1.6, 0, Math.PI * 2);
      l.fill();
      l.restore();
    }

    castSteadyLights(l, night) {
      const put = (...light) => putLight(l, night, ...light), vps = this.vpsUp;
      for (const lamp of this.layers.lights) if (vps || lamp.x < 280) put(lamp.x, lamp.y + 12, lamp.r + 6, 'warm', 0.85);
      put(HOUSE.x - 21, 84, 26, 'warm', 0.8);
      put(HOUSE.x + 22, 84, 26, 'warm', 0.8);
      put(HOUSE.x, 88, 24, 'warm', 0.7);
      if (vps) {
        put(HUT.x, 86, 38, 'warm', 0.9);
        put(SERVER.x, 86, 26, 'cool', 0.6);
      }
      for (const t of F.TANKS) {
        put(t.x, t.y - 16, 24, 'cool', 0.4);
        put(t.x, t.y + 8, 22, 'warm', 0.45);
      }
    }

    castMovingLights(l, night, beat) {
      const put = (...light) => putLight(l, night, ...light), flicker = k => 0.88 + 0.12 * F.cell(beat, k, 6);
      put(146, 216, 52, 'fire', flicker(1));
      if (this.vpsUp) put(334, 187, 46, 'fire', flicker(2));
      for (const m of this.crew.visible()) if (this.vpsUp || m.host === 'laptop') {
        if (m.agent.activity === 'waiting') put(m.x, m.y - 10, 34, 'alarm', 0.95);
        else put(m.x, m.y - 10, 20, 'person', m.pose === 'sleep' ? 0.3 : 0.55);
      }
    }

    drawGlowing(t, night) {
      const { g } = this, on = Math.min(1, night * 1.6), vps = this.vpsUp;
      if (on > 0.05) {
        g.globalAlpha = on;
        g.drawImage(litWindow, 32, 58);
        g.drawImage(litWindow, 75, 58);
        g.fillStyle = '#ffe28a';
        g.fillRect(55, 59, 2, 2);
        g.fillRect(56, 59, 2, 2);
        g.fillRect(59, 59, 2, 2);
        g.fillRect(55, 62, 2, 2);
        g.fillRect(59, 62, 2, 2);
        if (vps) {
          if (this.crew.doorOpenUntil.vps <= t) g.drawImage(litPaper, 347, 64);
          g.drawImage(litRound, 335, 67);
          g.drawImage(litRound, 366, 67);
          for (const x of [325, 383]) {
            g.fillStyle = '#ff8a5a';
            g.fillRect(x - 2, 65, 5, 5);
            g.fillStyle = '#ffe08a';
            g.fillRect(x - 1, 66, 3, 3);
          }
        }
        for (const lamp of this.layers.lights) if (lamp.head && (vps || lamp.x < 280)) {
          g.fillStyle = '#fff0b0';
          g.fillRect(lamp.x - 3, lamp.y - 1, 2, 6);
          g.fillRect(lamp.x, lamp.y - 1, 3, 6);
        }
        g.globalAlpha = 1;
        drawSprite(g, F.FLAMES[Math.floor(t / 130) % 4], 146, 217);
        if (vps) drawSprite(g, F.FLAMES[Math.floor(t / 130 + 2) % 4], 334, 188);
      }
      if (night > 0.3) this.drawLeds(t);
    }

    drawSignals(clock, t) {
      const { g } = this;
      for (const m of this.crew.visible()) {
        const x = Math.round(m.x), y = Math.round(m.y), { activity } = m.agent, top = y - m.wardrobe.heightOf(m.pose), half = m.wardrobe.body.w >> 1;
        if (activity === 'waiting' && !m.leaving) {
          const bob = this.reduced ? 0 : m.hop(clock) + Math.round(Math.sin(clock / 260));
          drawSprite(g, this.bubbles.alert, x + 1, top - 3 - bob);
        } else if (activity === 'thinking' && !m.leaving) drawSprite(g, this.bubbles.think[Math.floor(t / 420) % 4], x + (half >> 1) + 2, top + 1);
        else if (activity === 'error' && !m.busy) this.drawRain(x, top - 2, t);
        else if (m.pose === 'sleep') this.drawSnores(x + (half >> 1) + 2, top + 1, t + m.seed % 3000, 3);
      }
      for (const [host, x, y] of [['laptop', 84, 16], ['vps', 374, 34]]) {
        const count = this.crew.indoors(host).length;
        if (!count) continue;
        this.drawSnores(x, y, t, 3);
        const text = this.labels.get(`+${count} asleep`, C.white, '#3b3560', '#8b84c8');
        g.drawImage(text, (host === 'vps' ? HUT.x : HOUSE.x) - (text.width >> 1), host === 'vps' ? 47 : 46);
      }
    }

    drawRain(x, y, t) {
      const { g } = this;
      g.fillStyle = '#8fd0f0';
      for (let i = 0; i < 7; i++) {
        const p = (t / 620 + i * 0.29) % 1;
        g.fillRect(x - 9 + i * 3, Math.round(y - 1 + p * 24), 1, 3);
      }
      drawSprite(g, this.bubbles.cloud, x + Math.round(Math.sin(t / 900) * 1.5), y);
      if (t % 5200 > 5000) {
        g.fillStyle = C.gold[3];
        for (const [dx, dy] of [[0, 0], [-1, 1], [-2, 2], [0, 3], [1, 3], [0, 4], [-1, 5], [-2, 6]]) g.fillRect(x + 2 + dx, y + 1 + dy, 2, 1);
      }
    }

    drawSnores(x, y, t, count) {
      const { g } = this;
      for (let i = 0; i < count; i++) {
        const p = (t / 3300 + i / count) % 1, img = this.labels.get(p > 0.45 ? 'Z' : 'z', '#e8f0ff');
        g.globalAlpha = p < 0.12 ? p / 0.12 : Math.min(1, (1 - p) * 2);
        g.drawImage(img, Math.round(x + p * 9 + Math.sin(p * 7) * 2), Math.round(y - p * 17));
      }
      g.globalAlpha = 1;
    }

    drawTags(clock) {
      const { g, view } = this, members = this.crew.visible().sort((a, b) => (b.agent.activity === 'waiting') - (a.agent.activity === 'waiting') || a.y - b.y);
      const bodies = members.map(m => { const w = m.wardrobe.widthOf(m.dir), h = m.wardrobe.heightOf(m.pose); return [m.x - w / 2 + 3, m.y - h + 4, w - 6, h - 4, m]; });
      const placed = [...this.reservedRects(view)];
      for (const m of members) {
        const name = F.fit(m.agent.name || F.harnessOf(m.agent.harness).label, 66), waiting = m.agent.activity === 'waiting', hot = this.hovered === m.id;
        const ramp = m.wardrobe.look.kind === 'panda' ? m.wardrobe.look.scarf : m.wardrobe.look.cloth.slice(1);
        const img = this.labels.get(name, waiting ? '#4a1c2c' : C.white, waiting ? C.alarm : hot ? '#5b4a80' : '#2f2747', waiting ? '#b0263a' : ramp[1]);
        const w = img.width, h = img.height, x = Math.round(m.x), y = Math.round(m.y), half = m.wardrobe.widthOf(m.dir) >> 1, top = y - m.wardrobe.heightOf(m.pose);
        const spots = [[x - (w >> 1), y + 4], [x - (w >> 1), y + 10], [x - (w >> 1), top - 13], [x + half + 1, y - 9], [x - half - 1 - w, y - 9], [x - (w >> 1), y + 16], [x + 4, y + 6], [x - 4 - w, y + 6], [x + half + 1, y - 20], [x - half - 1 - w, y - 20], [x - (w >> 1), y + 23], [x - (w >> 1), top - 23]];
        const cost = i => {
          const [sx, sy] = spots[i];
          let c = i * 3 + (i === m.tagSpot ? -14 : 0);
          if (sx < view.x0 + 1 || sx + w > view.x0 + view.w - 1 || sy < view.y0 + 1 || sy + h > view.y0 + view.h - 1) c += 400;
          for (const [rx, ry, rw, rh] of placed) c += overlap(sx - 1, sy, w + 2, h, rx, ry, rw, rh) * 4;
          for (const [rx, ry, rw, rh, who] of bodies) if (who !== m) c += overlap(sx, sy, w, h, rx, ry, rw, rh) * 1.4;
          return c;
        };
        let best = this.tagsSettled ? m.tagSpot : 0, bestCost = Infinity;
        if (!this.tagsSettled) for (let i = 0; i < spots.length; i++) {
          const c = cost(i);
          if (c < bestCost) { best = i; bestCost = c; }
        }
        m.tagSpot = best;
        const [sx, sy] = spots[best];
        placed.push([sx, sy, w, h]);
        g.globalAlpha = m.host === 'vps' && !this.vpsUp ? 0.6 : 1;
        g.drawImage(img, sx, sy);
        g.globalAlpha = 1;
      }
      this.tagsSettled = !this.lively && !this.cropped;
    }

    reservedRects(view) {
      const signals = this.crew.visible().filter(m => m.agent.activity === 'waiting' || m.agent.activity === 'thinking').map(m => {
        const top = m.y - m.wardrobe.heightOf(m.pose);
        return m.agent.activity === 'waiting' ? [m.x - 10, top - 25, 21, 24] : [m.x + (m.wardrobe.body.w >> 2) - 6, top - 21, 23, 24];
      });
      return [...signals, ...F.TANKS.map(t => [t.x - 17, t.y - 34, 34, 44]), ...(this.hudRects || []).map(([x, y, w, h]) => [x + view.x0, y + view.y0, w, h])];
    }

    memberAt(x, y, slack) {
      const near = this.crew.visible().filter(m => Math.abs(m.x - x) <= m.wardrobe.widthOf(m.dir) / 2 + slack && y < m.y + 13 + slack
        && y > m.y - m.wardrobe.heightOf(m.pose) - (m.agent.activity === 'waiting' ? 22 : 1) - slack);
      const distance = m => Math.hypot(m.x - x, m.y - m.wardrobe.heightOf(m.pose) / 2 - y);
      return near.sort((a, b) => slack ? distance(a) - distance(b) : b.y - a.y)[0];
    }

    pick(px, py, slack = 0) {
      const x = px + this.view.x0, y = py + this.view.y0;
      const hit = this.memberAt(x, y, 0) || this.memberAt(x, y, slack);
      if (hit) return { kind: 'agent', id: hit.id, x: hit.x, y: hit.y - hit.wardrobe.heightOf(hit.pose) + 2 };
      const tank = F.TANKS.find(t => Math.abs(t.x - x) < 17 && y > t.y - 44 && y < t.y + 22);
      if (tank) return { kind: 'limit', id: tank.id, x: tank.x, y: tank.y - 40 };
      const plot = F.PLOTS.find(p => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
      if (plot) return { kind: 'crop', id: plot.id, x: plot.x + plot.w / 2, y: plot.y };
      if (Math.abs(x - HOUSE.x) < 40 && y > 16 && y < 82) return { kind: 'host', id: 'laptop', x: HOUSE.x, y: 26 };
      if ((Math.abs(x - HUT.x) < 32 && y > 30 && y < 88) || (Math.abs(x - SERVER.x) < 13 && y > 54 && y < 98) || (x > 250 && x < 300 && y > 126 && y < 170)) return { kind: 'host', id: 'vps', x: Math.max(275, Math.min(x, 390)), y: y - 14 };
      return null;
    }

    toScreen(x, y) { return { x: x - this.view.x0, y: y - this.view.y0 }; }
  }

  function putLight(g, night, x, y, radius, kind, strength) {
    const img = sky.glow(radius, kind);
    g.globalAlpha = Math.min(1, strength) * night;
    g.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height / 2));
  }

  const average = (list, key) => list.reduce((sum, m) => sum + m[key], 0) / list.length;

  function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
    const w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx), h = Math.min(ay + ah, by + bh) - Math.max(ay, by);
    return w > 0 && h > 0 ? w * h : 0;
  }

  Object.assign(F, { Scene, tightest });
})(window.Farm);
