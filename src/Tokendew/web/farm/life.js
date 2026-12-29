(function (F) {
  'use strict';

  const { C, POND } = F;

  class Life {
    constructor() {
      const P = F.props;
      this.hens = [0, 1, 2].map(v => ({
        x: 218 + v * 11, y: 82 + (v % 2) * 7, goal: null, wait: 500 + v * 900, flip: v === 1, pose: 'stand',
        art: Object.fromEntries(['stand', 'peck', 'walk'].map(k => [k, [P.chicken(v, k, false), P.chicken(v, k, true)]]))
      }));
      this.catArt = { sleep: P.cat('sleep', false), walk: [P.cat('walk', false), P.cat('walk', true)], stand: [P.cat('stand', false), P.cat('stand', true)] };
      this.duckArt = [P.duck(false), P.duck(true)];
      this.boat = P.sailboat();
      this.random = F.rng(5);
    }

    step(dt, night) {
      for (const hen of this.hens) {
        if (night > 0.8) { hen.pose = 'stand'; hen.goal = null; continue; }
        if (hen.goal) {
          const dx = hen.goal.x - hen.x, dy = hen.goal.y - hen.y, d = Math.hypot(dx, dy), move = dt * 0.012;
          hen.flip = dx < 0;
          if (d <= move) { hen.goal = null; hen.wait = 700 + this.random() * 2600; hen.pose = 'stand'; }
          else { hen.x += dx / d * move; hen.y += dy / d * move; hen.pose = 'walk'; }
        } else if ((hen.wait -= dt) < 0) {
          if (this.random() < 0.45) { hen.pose = hen.pose === 'peck' ? 'stand' : 'peck'; hen.wait = 260 + this.random() * 500; }
          else hen.goal = { x: 214 + this.random() * 34, y: 80 + this.random() * 11 };
        }
      }
    }

    sprites(clock, night, still) {
      const list = [];
      if (night <= 0.8) for (const hen of this.hens) {
        const pose = hen.pose === 'walk' && Math.floor(clock / 140) % 2 ? 'stand' : hen.pose;
        list.push({ sprite: hen.art[pose][hen.flip ? 1 : 0], x: hen.x, y: hen.y, z: hen.y });
      }
      const cycle = (clock / 1000) % 80, beds = [[190, 242], [92, 82]];
      const [from, to] = cycle < 40 ? beds : [beds[1], beds[0]], t = cycle % 40;
      if (t < 28 || still) list.push({ sprite: this.catArt.sleep, x: from[0], y: from[1] + 1, z: from[1], asleep: true });
      else {
        const route = cycle < 40 ? [from, [83, 196], [83, 112], to] : [from, [83, 112], [83, 196], to];
        const at = along(route, (t - 28) / 12), flip = at.dx < 0;
        list.push({ sprite: this.catArt[Math.floor(clock / 150) % 2 ? 'walk' : 'stand'][flip ? 1 : 0], x: at.x, y: at.y, z: at.y });
      }
      return list;
    }

    drawWater(g, clock, view, winter) {
      const ducks = winter ? 1 : 2;
      for (let i = 0; i < ducks; i++) {
        const a = clock / (9000 + i * 2600) + i * 3, x = POND.x - 16 + i * 22 + Math.cos(a) * 5, y = POND.y - 8 + Math.sin(a) * 2;
        const flip = Math.sin(a) > 0;
        g.fillStyle = C.water[4];
        g.fillRect(Math.round(x) - 6, Math.round(y) + 1, 12, 1);
        F.drawSprite(g, this.duckArt[flip ? 1 : 0], x, y + Math.round(Math.sin(clock / 500 + i)));
      }
      g.fillStyle = C.water[4];
      for (let i = 0; i < 46; i++) {
        const cycle = clock / 2600 + i * 0.41, n = Math.floor(cycle), t = cycle - n;
        const x = view.x0 + F.cell(i, n, 61) * view.w, y = view.y0 + F.cell(n, i, 62) * view.h;
        if (F.shoreDistance(x, y) > -9 || F.shoreDistance(x + 6, y) > -9) continue;
        const len = Math.round(Math.sin(t * Math.PI) * 6);
        g.globalAlpha = 0.65;
        g.fillRect(Math.round(x + t * 3), Math.round(y), len, 1);
        if (len > 3) g.fillRect(Math.round(x + t * 3) + 2, Math.round(y) + 1, len - 3, 1);
      }
      g.globalAlpha = 1;
      const lap = (clock / 1000 * 3.4) % (view.h + 260), by = view.y0 + view.h + 60 - lap, bx = Math.max(436, view.x0 + view.w - 34);
      if (bx < view.x0 + view.w - 4) {
        g.fillStyle = C.water[4];
        g.fillRect(bx - 14, Math.round(by), 28, 1);
        F.drawSprite(g, this.boat, bx, by + Math.round(Math.sin(clock / 800)));
      }
    }

    drawAir(g, clock, view, season, night, weather) {
      smoke(g, clock, 81, 6, night, 5);
      if (night > 0.5 || weather === 'rain') return;
      if (season !== 'winter') for (let i = 0; i < 4; i++) {
        const t = clock / 1000 + i * 40, x = 40 + i * 62 + Math.sin(t * 0.33 + i) * 34, y = 150 + Math.cos(t * 0.47 + i * 2) * 60 + Math.sin(t * 3) * 3;
        const open = Math.floor(clock / 130 + i) % 2;
        g.fillStyle = ['#ffd84a', '#ff9ac2', '#fff', '#9fc4ff'][i];
        g.fillRect(Math.round(x) - (open ? 2 : 1), Math.round(y) - 1, open ? 2 : 1, 2);
        g.fillRect(Math.round(x) + 1, Math.round(y) - 1, open ? 2 : 1, 2);
        g.fillStyle = F.INK;
        g.fillRect(Math.round(x), Math.round(y) - 1, 1, 3);
      }
      const pass = (clock / 1000) % 46;
      if (pass < 22) for (let i = 0; i < 5; i++) {
        const x = view.x0 - 20 + pass / 22 * (view.w + 60) - Math.abs(i - 2) * 9, y = view.y0 + 60 + (i - 2) * 8 + Math.sin(pass + i) * 3, up = Math.floor(clock / 170 + i) % 2;
        g.fillStyle = '#3a3550';
        g.fillRect(Math.round(x), Math.round(y), 2, 1);
        g.fillRect(Math.round(x) - 2, Math.round(y) + (up ? -1 : 1), 2, 1);
        g.fillRect(Math.round(x) + 2, Math.round(y) + (up ? -1 : 1), 2, 1);
      }
    }
  }

  function along(route, t) {
    const lengths = route.slice(1).map((p, i) => Math.hypot(p[0] - route[i][0], p[1] - route[i][1]));
    let left = lengths.reduce((a, b) => a + b, 0) * Math.min(1, t);
    for (let i = 0; i < lengths.length; i++) {
      const [ax, ay] = route[i], [bx, by] = route[i + 1];
      if (left <= lengths[i]) return { x: ax + (bx - ax) * left / lengths[i], y: ay + (by - ay) * left / lengths[i], dx: bx - ax };
      left -= lengths[i];
    }
    return { x: route.at(-1)[0], y: route.at(-1)[1], dx: 1 };
  }

  function smoke(g, clock, x, y, night, count) {
    for (let i = 0; i < count; i++) {
      const t = (clock / 5200 + i / count) % 1, r = 1.5 + t * 4.5, cx = x + Math.sin(t * 5 + i) * 3 + t * 13, cy = y - t * 34;
      g.globalAlpha = (1 - t) * 0.7;
      g.fillStyle = night > 0.5 ? '#aeb4d6' : '#f2eef2';
      for (let j = -Math.ceil(r); j <= r; j++) {
        const half = Math.round(Math.sqrt(Math.max(0, r * r - j * j)));
        if (half) g.fillRect(Math.round(cx) - half, Math.round(cy) + j, half * 2, 1);
      }
    }
    g.globalAlpha = 1;
  }

  Object.assign(F, { Life, smoke });
})(window.Farm);
