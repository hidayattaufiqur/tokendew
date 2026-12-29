(function (F) {
  'use strict';

  const { Pix, C, INK, mix } = F;
  const W = 96, H = 78, AX = 48, FEET = 66;
  const CACHE_LIMIT = 480;
  const LIGHT = [-0.46, -0.62, 0.635];
  const TAU = Math.PI * 2, RAD = Math.PI / 180;

  const scratch = new Uint8Array(W * H);

  function tube(points, r0, r1 = r0) {
    const shapes = [];
    let total = 0, walked = 0;
    for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(d));
      for (let j = i > 1 ? 1 : 0; j <= n; j++) {
        const t = j / n;
        shapes.push([ax + (bx - ax) * t, ay + (by - ay) * t, r0 + (r1 - r0) * (walked + d * t) / total]);
      }
      walked += d;
    }
    return shapes;
  }

  class Sculpt {
    constructor(scale = 1) {
      this.p = new Pix(W, H);
      this.scale = scale;
      this.tilt = 0;
      this.pivot = [0, 0];
      this.sx = 1;
      this.sy = 1;
      this.dx = 0;
      this.dy = 0;
      this.overlays = [];
      this.mask = new Uint8Array(W * H);
    }

    at(x, y) {
      const { scale: k, pivot: [px, py] } = this, a = this.tilt * RAD, c = Math.cos(a), s = Math.sin(a);
      const u = (x - px) * k * this.sx, v = (y - py) * k * this.sy;
      return [AX + px * k + u * c - v * s + this.dx, FEET + py * k * this.sy + u * s + v * c + this.dy];
    }

    blob(ramp, shapes, { clip = false, edge = mix(ramp[0], INK, 0.22), flat = 0 } = {}) {
      const { p, scale: k } = this;
      const list = shapes.map(([x, y, rx, ry = rx, a = 0]) => {
        const [cx, cy] = this.at(x, y), t = (a + this.tilt) * RAD;
        return { cx, cy, rx: rx * k * this.sx, ry: ry * k * this.sy, c: Math.cos(t), s: Math.sin(t) };
      });
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (const e of list) {
        const r = Math.max(e.rx, e.ry) + 1;
        x0 = Math.max(0, Math.min(x0, Math.floor(e.cx - r)));
        y0 = Math.max(0, Math.min(y0, Math.floor(e.cy - r)));
        x1 = Math.min(W - 1, Math.max(x1, Math.ceil(e.cx + r)));
        y1 = Math.min(H - 1, Math.max(y1, Math.ceil(e.cy + r)));
      }
      scratch.fill(0);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        let best = -1, lum = 0;
        for (const e of list) {
          const dx = x - e.cx, dy = y - e.cy, u = (dx * e.c + dy * e.s) / e.rx, v = (dy * e.c - dx * e.s) / e.ry, d = u * u + v * v;
          if (d > 0.985) continue;
          const nz = Math.sqrt(1 - d), height = nz * Math.min(e.rx, e.ry);
          if (height <= best) continue;
          best = height;
          lum = LIGHT[0] * (u * e.c - v * e.s) + LIGHT[1] * (u * e.s + v * e.c) + LIGHT[2] * nz;
        }
        if (best < 0 || (clip && !this.mask[y * W + x])) continue;
        lum += flat;
        scratch[y * W + x] = lum > 0.9 ? 4 : lum > 0.34 ? 3 : lum > -0.12 ? 2 : 1;
      }
      if (!clip) this.mask.set(scratch);
      const covered = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !scratch[y * W + x] && p.has(x, y);
      const rim = [];
      if (edge) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++)
        if (scratch[y * W + x] && (covered(x + 1, y) || covered(x - 1, y) || covered(x, y + 1) || covered(x, y - 1))) rim.push(x, y);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const tone = scratch[y * W + x];
        if (tone) p.set(x, y, ramp[Math.min(ramp.length, tone) - 1]);
      }
      for (let i = 0; i < rim.length; i += 2) p.set(rim[i], rim[i + 1], edge);
      return this;
    }

    limb(ramp, points, r0, r1 = r0, options) { return this.blob(ramp, tube(points, r0, r1), options); }

    art(x, y, rows, colors, flip = false) {
      const [cx, cy] = this.at(x, y);
      this.p.art(Math.round(cx - (rows[0].length - 1) / 2), Math.round(cy - (rows.length - 1) / 2), rows, colors, flip);
      return this;
    }

    dot(x, y, color, w = 1, h = 1) {
      const [cx, cy] = this.at(x, y);
      this.p.rect(Math.round(cx), Math.round(cy), w, h, color);
      return this;
    }

    late(draw) { this.overlays.push(draw); }

    finish() {
      this.p.outline(INK);
      for (const draw of this.overlays) draw(this.p);
      return this.p;
    }
  }

  const DINO = [
    ['#a43f30', '#dc6a30', '#f79240', '#ffbd6c'], ['#a6562a', '#e08532', '#faab46', '#ffd67e'], ['#a03e34', '#de683a', '#fb8f50', '#ffbb80']];
  const BELLY = ['#d9995f', '#f4cd8c', '#ffeabb', '#fff8df'];
  const PLATES = [['#7c2348', '#c23d63', '#f0788c', '#ffb1b1'], ['#a5642a', '#eaa93c', '#ffdc78', '#fff3bd'], ['#2c6b4b', '#49a35c', '#8ed376', '#caf0a0'], ['#4a357f', '#7b5abb', '#b193ee', '#dcc9ff']];
  const SHELL = ['#b5a08f', '#dfd0b8', '#f8efda', '#fffdf4'];
  const FUR = ['#a79db4', '#d8d0dd', '#f7f1ec', '#ffffff'];
  const DARK = ['#1a1524', '#2a2435', '#3d364c', '#5d5570'];
  const SCARVES = [['#8c2436', '#d6414a', '#ff8a78'], ['#1f6a8a', '#32a8c4', '#8fe3e6'], ['#a85f1f', '#f0a02e', '#ffdc72'],
    ['#4d2f8f', '#8357d0', '#c0a0f5'], ['#2b7043', '#4fb35c', '#a8e383'], ['#a03276', '#e566a6', '#ffb0cf'],
    ['#2f4a9c', '#5380e0', '#a6c8ff'], ['#8d8a94', '#e4e1dc', '#ffffff']];
  const ANT = [['#14465a', '#1c7a80', '#2bb3a6', '#8ef2dc'], ['#17405e', '#1f7391', '#30adc0', '#98eef0'], ['#1d4a4c', '#268a7c', '#41c4a4', '#b2f7d6']];
  const BOOTS = [['#a5642a', '#eaa93c', '#ffdc78', '#fff3bd'], ['#7c2338', '#d04a50', '#f58a78', '#ffc4a8'], ['#8c7a86', '#d8cdc8', '#fbf4e6', '#ffffff']];
  const WHALE = [['#263a80', '#3a62bd', '#5b98ea', '#a9d6fc'], ['#2f3787', '#5160c4', '#7b93ee', '#bccdfd'], ['#1f4a80', '#2f7cb4', '#50b2dc', '#a5e8f2']];
  const WHALE_BELLY = ['#8fa8cf', '#c3d8ee', '#eaf5fb', '#ffffff'];
  const CHICK = [['#b8722a', '#efae37', '#ffd957', '#fff2a4'], ['#b07a4c', '#e6bd85', '#fbe4b4', '#fffbe4'], ['#a8692c', '#e8b446', '#fbe07a', '#fff7c6']];
  const BEAK = ['#a8452a', '#e8712e', '#ff9f45', '#ffc978'];
  const GUMS = { k: '#5c2038', p: '#ff9fb0', P: '#f27a93', r: '#8a2744', t: '#ff7d93', c: '#ff8f86' };
  const BLUSH = '#ff8b8b';

  const EYE = {
    open: ['.kk.', 'wwkk', 'wkkk', 'kkkk', '.kb.'], shut: ['.....', '.....', 'k...k', '.kkk.', '.....'], happy: ['.....', '.kkk.', 'k...k', '.....', '.....'],
    sad: ['..kk', '.kkk', 'wwkk', 'wkkk', '.kb.'], up: ['.ww.', 'kwwk', 'kkkk', 'kkkk', '.kk.']
  };
  const BIG_EYE = {
    open: ['.kkk.', 'kwwkk', 'kwwkk', 'kkkkk', 'kkkbk', '.kbb.'], shut: ['.....', '.....', '.....', 'k...k', '.kkk.', '.....'],
    happy: ['.....', '.....', '.kkk.', 'k...k', '.....', '.....'], sad: ['.....', '.kkkk', 'kwwkk', 'kwwkk', 'kkkbk', '.kbb.'],
    dizzy: ['.wwwww.', 'wkwwwkw', 'wwkwkww', 'wwwkwww', 'wwkwkww', 'wkwwwkw', '.wwwww.'], up: ['.kwk.', 'kwwwk', 'kwwkk', 'kkkkk', 'kkkkk', '.kkk.']
  };
  const DOT_EYE = { open: ['wk', 'kk', 'kk'], shut: ['..', 'kk', '..'], happy: ['..', 'kk', '..'], sad: ['.k', 'wk', 'kk'], dizzy: ['k.', '.k', 'k.'], up: ['ww', 'wk', 'kk'] };
  const eyeInk = { k: INK, w: '#ffffff', b: '#7d5a78' };
  const mirrored = rows => rows.map(r => [...r].reverse().join(''));

  function motion(pose, i, view) {
    const o = { pose, i, view, bob: 0, squash: 0, tilt: 0, hx: 0, hy: 0, lag: 0, phi: null, sit: false, eyes: 'open', mouth: 'smile', tool: null, hands: null };
    const pick = list => list[i % list.length];
    if (pose === 'walk' || pose === 'haul') {
      o.phi = i / 8 * TAU;
      o.bob = pick([0, -1, -2, -1, 0, -1, -2, -1]);
      o.squash = pick([0.06, 0, -0.04, 0, 0.06, 0, -0.04, 0]);
      o.tilt = view === 'side' ? pick([2, 1, 0, 1, 2, 1, 0, 1]) : Math.sin(o.phi) * 4;
      o.lag = Math.sin(o.phi - 1.1);
      o.hy = pick([1, 0, 0, 0, 1, 0, 0, 0]);
      o.mouth = 'grin';
    } else if (pose === 'stand' || pose === 'think') {
      o.squash = pick([0, 0.03, 0.06, 0.03]);
      o.hy = pick([0, 0, 1, 1]);
      o.lag = pick([-1, -0.2, 1, 0.2]);
      if (pose === 'think') Object.assign(o, { eyes: 'up', mouth: 'small', tilt: pick([3, 4, 5, 4]) });
    } else if (pose === 'hoe' || pose === 'axe' || pose === 'pick') {
      const s = [
        { angle: -48, hand: [9, -9], tilt: -2, squash: 0 }, { angle: -84, hand: [9, -13], tilt: -9, squash: -0.07 },
        { angle: -30, hand: [11, -12], tilt: 4, squash: -0.04 }, { angle: 4, hand: [10, -8], tilt: 9, squash: 0.12 },
        { angle: 2, hand: [10, -8], tilt: 6, squash: 0.05 }][i];
      Object.assign(o, { tilt: s.tilt, squash: s.squash, tool: { kind: pose, angle: s.angle, hand: s.hand, smear: i === 2 }, lag: [0, 1, 0.4, -1, -0.5][i],
        mouth: i === 1 || i === 2 ? 'open' : 'smile', eyes: i === 3 ? 'shut' : 'open', hy: i === 3 ? 1 : 0 });
    } else if (pose === 'water') {
      Object.assign(o, { squash: pick([0.04, 0.02, 0, 0.02]), tilt: pick([8, 7, 2, 5]), lag: pick([0.6, 1, -0.4, 0]), can: { hand: [10, -13 + pick([1, 0, 2, 1])], pour: i < 2 } });
    } else if (pose === 'plant') {
      Object.assign(o, { sit: true, tilt: pick([6, 9, 6, 4]), hy: pick([0, 1, 0, 0]), lag: pick([-1, 0, 1, 0]), sow: { hand: [11 + pick([0, 0, 1, 0]), pick([-4, -2, -3, -5])], press: i % 4 === 1 } });
    } else if (pose === 'fish') {
      Object.assign(o, { squash: pick([0, 0.03, 0.05, 0.02]), lag: pick([-0.6, 0, 0.6, 0]), rod: pick([0, 1, 2, 1]), mouth: 'small' });
    } else if (pose === 'sit') {
      Object.assign(o, { sit: true, hy: pick([0, 0, 1, 0, 1, 0]), squash: pick([0, 0.03, 0.05, 0.03, 0.05, 0.02]), lag: pick([-1, -0.4, 0.4, 1, 0.4, -0.4]), eyes: i > 2 ? 'happy' : 'open', bite: i });
    } else if (pose === 'read') {
      Object.assign(o, { sit: true, hy: pick([1, 1, 1, 0]), lag: pick([-0.6, 0.6, -0.6, 0]), book: i, mouth: 'small', eyes: 'open' });
    } else if (pose === 'write') {
      Object.assign(o, { hy: pick([1, 1, 1, 0]), lag: pick([-0.5, 0, 0.5, 0]), quill: i, mouth: 'tongue' });
    } else if (pose === 'wave') {
      Object.assign(o, { squash: pick([0.08, -0.06, -0.08, -0.04]), bob: pick([0, -1, -2, -1]), tilt: pick([-5, -2, 5, 2]), lag: pick([-1, 0.5, 1, -0.5]), cheer: i, mouth: 'open' });
    } else if (pose === 'ring') {
      Object.assign(o, { squash: pick([-0.06, 0, 0.09, 0.02]), tilt: pick([-3, 1, 7, 3]), lag: pick([1, 0, -1, 0]), pull: pick([0, 2, 6, 3]), mouth: 'open' });
    } else if (pose === 'offer') {
      Object.assign(o, { squash: pick([0, 0.03, 0.05, 0.02]), tilt: pick([1, 3, 5, 3]), lag: pick([-1, 0, 1, 0]), offer: pick([0, -1, -2, -1]), mouth: 'open', eyes: i === 2 ? 'happy' : 'open' });
    } else if (pose === 'sad') {
      Object.assign(o, { sit: true, squash: pick([0.05, 0.02, 0.05, 0.08]), hy: pick([2, 1, 2, 3]), eyes: i === 3 ? 'shut' : 'sad', mouth: 'sad', lag: pick([-0.3, 0, 0.3, 0]), sob: i });
    } else if (pose === 'sleep') {
      Object.assign(o, { squash: pick([0, -0.04, -0.07, -0.03]), eyes: 'shut', mouth: 'small', breathe: pick([0, 1, 2, 1]), lag: pick([-0.5, 0, 0.5, 0]) });
    }
    return o;
  }

  const step = (o, offset, stride, lift) => {
    if (o.phi === null) return [0, 0];
    const a = o.phi + offset;
    return [Math.cos(a) * stride, -Math.max(0, Math.sin(a)) * lift];
  };

  function applyMotion(s, o) {
    s.tilt = o.tilt;
    s.sx = 1 + o.squash * 0.8;
    s.sy = 1 - o.squash;
    s.dy = o.bob;
  }

  function drawTool(s, tool, size = 1) {
    const { p } = s, [hx, hy] = s.at(...tool.hand), a = tool.angle * RAD, ux = Math.cos(a), uy = Math.sin(a);
    const len = Math.round((tool.kind === 'axe' ? 11 : 13) * size), wide = Math.round(5 * size), [, m, l, h] = C.metal;
    const put = (d, t, color) => p.set(hx + ux * d - uy * t, hy + uy * d + ux * t, color);
    for (let d = -4 * size; d <= len; d += 0.5) { put(d, 0, C.wood[4]); put(d, size > 1.2 ? 1.6 : 1, C.wood[2]); if (size > 1.2) put(d, 0.8, C.wood[3]); }
    if (tool.kind === 'hoe') for (let t = 0; t <= wide; t += 0.5) for (let d = 0; d < 2 * size; d += 0.5) put(len - d, t, t > wide - 2 ? h : d < 1 ? l : m);
    if (tool.kind === 'pick') for (let t = -wide; t <= wide; t += 0.5) for (let d = 0; d < 2 * size; d += 0.5) put(len - d - Math.abs(t) * 0.42, t, Math.abs(t) > wide - 1.5 ? h : d < 1 ? l : m);
    if (tool.kind === 'axe') for (let t = 0; t <= wide; t += 0.5) for (let d = -1.4 * size - t * 0.45; d <= 1.4 * size + t * 0.45; d += 0.5) put(len - 1.5 * size + d, t, t > wide - 1.4 ? h : t > 1.5 ? l : m);
    if (tool.smear) s.late(q => {
      const r = len + 1;
      for (let deg = -84; deg < tool.angle - 6; deg += 2) for (let w = 0; w < 1 + (deg + 90) / 22; w++)
        q.set(hx + Math.cos(deg * RAD) * (r - w), hy + Math.sin(deg * RAD) * (r - w), w ? '#dfe8f2' : '#ffffff');
    });
  }

  function drawCan(s, { hand, pour }, size = 1) {
    const { p } = s, at = s.at(...hand), x = Math.round(at[0]), y = Math.round(at[1]), w = Math.round(7 * size), h = Math.round(6 * size), [d, m, l, hi] = ['#2f5470', '#4b8aa6', '#7cc0cf', '#c9f1ee'];
    p.rect(x + 1, y - 2, w - 2, 1, d).set(x, y - 1, d).set(x + w - 1, y - 1, d);
    p.rect(x, y, w, h, m).rect(x, y, w, 1, hi).rect(x, y + 1, Math.max(2, w >> 2), h - 1, l).rect(x + w - 1, y + 1, 1, h - 1, d).rect(x, y + h - 1, w, 1, d);
    const sx = x + w, reach = Math.round(4 * size);
    if (pour) {
      p.line(sx, y + h - 3, sx + reach, y + h - 2, m, 1).line(sx, y + h - 4, sx + reach, y + h - 3, l).rect(sx + reach, y + h - 4, 2, 4, hi);
      s.late(q => {
        for (let k = 0; k < 9; k++) {
          const t = ((k * 0.37 + s.phase * 0.18) % 1), dx = sx + reach + 2 + k % 4 + Math.round(t * 2), dy = y + h - 3 + Math.round(t * t * (FEET - y - h + 3));
          q.rect(dx, dy, 1, 2, k % 2 ? '#a5e3f2' : '#4a9fdc');
        }
      });
    }
    else { p.line(sx, y + h - 2, sx + reach, y + 1, m).line(sx, y + h - 3, sx + reach, y, l).rect(sx + reach - 1, y - 1, 3, 2, hi); }
  }

  function drawBook(s, x, y, page, cover, size = 1) {
    const { p } = s, at = s.at(x, y), cx = Math.round(at[0]), cy = Math.round(at[1]), w = Math.round(7 * size), h = Math.round(8 * size);
    p.rect(cx - w - 1, cy, w * 2 + 3, h, cover[1]).rect(cx - w - 1, cy, w * 2 + 3, 1, cover[2]).rect(cx - w - 1, cy + h - 1, w * 2 + 3, 1, cover[0]).rect(cx, cy, 1, h, cover[0]);
    p.rect(cx - w, cy - 1, w, 2, '#fffdf2').rect(cx + 1, cy - 1, w, 2, '#e9dfcc');
    p.rect(cx - (w >> 1) - 1, cy + 3, 3, Math.max(2, h - 6), C.gold[2]).rect(cx + (w >> 1), cy + 3, 3, Math.max(2, h - 6), cover[2]);
    if (page === 3) p.rect(cx - 1, cy - 4, 4, 5, '#fffdf2').rect(cx - 1, cy - 4, 1, 5, '#d8ccba');
  }

  function drawPaper(s, x, y, stroke, size = 1) {
    const { p } = s, at = s.at(x, y), px = Math.round(at[0]), py = Math.round(at[1]), w = Math.round(8 * size), h = Math.round(8 * size);
    p.rect(px, py, w, h, '#fffaf0').rect(px + w - 1, py, 1, h, '#d9cdbd').rect(px, py + h - 1, w, 1, '#d9cdbd');
    for (let j = 0; j * 2 + 2 < h - 1; j++) p.rect(px + 1, py + 2 + j * 2, j === 1 ? 2 + stroke : w - 3 - (j % 2), 1, '#8d86a8');
    const qx = px + 4 + stroke, qy = py + 4;
    p.set(qx, qy, INK).set(qx + 1, qy - 1, INK).line(qx + 2, qy - 2, qx + 5, qy - 7 * size, '#6a48b4', 2).line(qx + 2, qy - 3, qx + 5, qy - 7 * size, '#b99cf4').set(qx + 5, qy - 7 * size - 1, '#e2d2ff');
  }

  function drawLetter(s, x, y, size) {
    const { p } = s, at = s.at(x, y), w = Math.round(11 * size), h = Math.round(7 * size), px = Math.round(at[0]) - (w >> 1), py = Math.round(at[1]) - (h >> 1);
    p.rect(px, py, w, h, '#fffaf0').rect(px, py + h - 1, w, 1, '#d9cdbd').line(px, py, px + (w >> 1), py + (h >> 1), '#b9a7b4').line(px + w - 1, py, px + (w >> 1), py + (h >> 1), '#b9a7b4');
    p.rect(px + (w >> 1) - 1, py + (h >> 1) - 1, 3, 2, '#d6414a');
  }

  const RODS = { dino: [28, -19], hatchling: [30, -20], panda: [25, -18], ant: [40, -29], whale: [31, -18], chick: [19, -13] };
  function drawRod(s, from, tip, dip) {
    const { p } = s, [x, y] = s.at(...from), tx = AX + tip[0] * s.scale, ty = FEET + tip[1] * s.scale + dip;
    p.line(x - 2, y + 1, tx, ty, C.wood[4]).line(x - 2, y + 2, (x + tx) / 2, (y + ty) / 2 + 1, C.wood[2]);
    p.rect(Math.round(x), Math.round(y) + 1, 2, 2, C.metal[3]);
  }

  function rodTip(look, dir, index) {
    const [x, y] = RODS[look.kind], k = look.scale;
    if (dir === 'up') return [3, -bodyFor(look).h - 5];
    if (dir === 'down') return [2, 2];
    return [Math.round(x * k) * (dir === 'left' ? -1 : 1), Math.round(y * k) + [0, 1, 2, 1][index % 4]];
  }

  function drawSeedling(s, x, press) {
    s.late(p => {
      const px = AX + Math.round(x), py = FEET;
      p.rect(px - 4, py - 1, 9, 2, C.soil[1]).rect(px - 3, py - 2, 7, 1, C.soil[2]).rect(px - 2, py - 3, 4, 1, C.soil[3]).rect(px - 3, py + 1, 7, 1, C.soil[0]);
      if (press) return;
      p.rect(px, py - 7, 1, 4, '#2b5a44').rect(px - 3, py - 7, 3, 2, '#2b5a44').rect(px + 1, py - 8, 3, 2, '#2b5a44').rect(px - 3, py - 8, 3, 2, '#68af55').rect(px + 1, py - 9, 3, 2, '#8ed376').rect(px - 3, py - 8, 2, 1, '#caf0a0').rect(px + 2, py - 9, 2, 1, '#caf0a0');
    });
  }

  function tears(s, points, i, size = 1) {
    s.late(p => {
      for (const [x, y, side] of points) {
        const [px, py] = s.at(x, y).map(Math.round), fall = (i * 2) % 7;
        p.rect(px, py, size, 2 + fall % 3, '#8fdcf7').set(px, py, '#e6fbff');
        p.rect(px + side * (1 + (fall >> 1)), py + 1 + fall, 1, 2, '#bdf0ff');
      }
    });
  }

  function puddle(s, r, i) {
    s.late(p => {
      const under = new Pix(W, H).ellipse(AX, FEET, r + (i & 1), 2.2, '#5cb2e0').ellipse(AX - 1, FEET - 0.4, r - 2, 1.2, '#a5e3f2');
      for (let j = 0; j < under.d.length; j++) if (under.d[j] && !p.d[j]) p.d[j] = under.d[j];
    });
  }

  function nightcap(s, x, y, width, ramp, droop) {
    const w = width / 2;
    s.limb(ramp, [[x, y - 2.6], [x + w * 0.5, y - 5.6], [x + w * 1.05, y - 5 + droop * 0.4], [x + w * 1.45, y - 1 + droop]], w * 0.74, 1.5);
    s.blob([C.snow[1], '#e8e4ee', '#ffffff', '#ffffff'], [[x + w * 1.5, y + 1 + droop, 2]]);
    s.limb([C.snow[1], '#e8e4ee', '#ffffff', '#ffffff'], [[x - w * 0.85, y + 0.6], [x + w * 0.85, y + 0.6]], 1.8);
  }

  function noseBubble(s, x, y, breathe) {
    s.late(p => {
      const [cx, cy] = s.at(x, y).map(Math.round), r = 1.6 + breathe * 0.9;
      p.ellipse(cx + r, cy - r, r + 0.4, r + 0.4, '#8fcbe8').ellipse(cx + r, cy - r, r - 0.6, r - 0.6, '#d9f5fb').set(cx + r - 1, cy - r - 1, '#ffffff');
    });
  }

  function bubbles(s, list) {
    s.late(p => {
      for (const [x, y, r] of list) {
        const [cx, cy] = s.at(x, y).map(Math.round);
        if (r < 1) { p.set(cx, cy, '#c9f1fb'); continue; }
        p.ellipse(cx, cy, r + 0.3, r + 0.3, '#7fc4ea').ellipse(cx, cy, r - 0.7, r - 0.7, '#d5f4fc').set(cx - 1, cy - 1, '#ffffff');
      }
    });
  }

  const GRIN = ['k...........k', 'kpppppppppppk', '.krrrrrrrrrk.', '.krrtttttrrk.', '..kPPPPPPPk..', '...kkkkkkk...'];
  const GRIN_SMALL = ['k.....k', 'kpppppk', '.krtrk.', '..kPk..'];
  const OPEN = ['.kkkkkkk.', 'kpppppppk', 'krrrrrrrk', 'krrtttrrk', '.kPtttPk.', '..kkkkk..'];
  const OPEN_SMALL = ['.kkkk.', 'kppppk', 'krttrk', '.kkkk.'];
  const GRIN_SIDE = ['k.........', 'kkpppppppp', '.krrrrrrr.', '.krrttttt.', '..kPPPPk..', '...kkkk...'];
  const OPEN_SIDE = ['.kkkkkkkk..', 'kppppppppp.', 'krrrrrrrrrk', '.krrtttrrk.', '..kPttPkk..', '...kkkk....'];
  const mouths = {
    front: { smile: GRIN, grin: GRIN, open: OPEN, small: ['k.....k', '.kkkkk.'], sad: ['..kkkkk..', '.kPpppPk.', 'k.k.k.k.k'], tongue: ['k.......k', '.kkkkkkk.', '....ttt..', '....ttt..'] },
    baby: { smile: GRIN_SMALL, grin: GRIN_SMALL, open: OPEN_SMALL, small: ['k...k', '.kkk.'], sad: ['.kkk.', 'k.k.k'], tongue: ['k...k', '.kkk.', '..tt.'] },
    side: { smile: GRIN_SIDE, grin: GRIN_SIDE, open: OPEN_SIDE, small: ['k......', '.kkkkkk'], sad: ['...kkkkk', '.kk.....', 'k.......'], tongue: ['k.......', '.kkkkkkk', '....ttt.'] },
    babySide: { smile: ['k.....', 'kppppp', '.krrrk', '..kkk.'], grin: ['k.....', 'kppppp', '.krrrk', '..kkk.'], open: ['.kkkk.', 'kppppp', 'krttrk', '.kkkk.'], small: ['k....', '.kkkk'], sad: ['..kkk', 'kk...'], tongue: ['k....', '.kkkk', '..tt.'] }
  };

  function dino(s, look, o) {
    const baby = look.kind === 'hatchling', { skin, plates } = look, { view, lag, hx, hy } = o;
    const down = o.sit ? 2 : 0, big = baby ? 1.12 : 1, hY = -19 + down + hy, bend = baby ? 1 : 0;
    const spot = (list) => { if (look.spots) s.blob([skin[0], skin[1], skin[1], skin[1]], list, { clip: true, edge: null }); };
    const plate = list => list.forEach(([x, y, r]) => s.blob(plates, [[x, y, r]]));
    const arm = (from, to, far) => s.limb(far ? [skin[0], skin[0], skin[1], skin[1]] : skin, [from, to], 1.9, 1.7);
    const foot = (x, y, far) => s.blob(far ? [skin[0], skin[0], skin[1], skin[1]] : skin, [[x, y, 3.7, 2.3]]);
    if (o.pose === 'sleep') return dinoAsleep(s, look, o);

    if (view === 'side') {
      const [f1, l1] = step(o, 0, 5, 4), [f2, l2] = step(o, Math.PI, 5, 4), sway = lag * 2;
      const tail = [[-5, -5 + down / 2], [-10, -4.2], [-14, -5.5 - sway * 0.4], [-17, -9 - sway]];
      plate([[-9.5, -8.5, 1.9], [-14.5, -9.5 - sway * 0.5, 1.6], [-7.5, -13.5 + down, 2.2]]);
      if (o.arms !== 'none') arm([3, -11 + down], o.farHand || [8, -9 + down], true);
      if (o.sit) s.blob([skin[0], skin[0], skin[1], skin[1]], [[6, -1.6, 4, 2.3]]);
      else { s.limb([skin[0], skin[0], skin[1], skin[1]], [[1, -5], [2.5 + f2, -2 + l2]], 3, 2.4); foot(3.4 + f2, -1.5 + l2, true); }
      s.blob(skin, [...tube(tail, 4.2, 1.2), [-1, -8.2 + down / 2, 7.4, 6.6 - down / 3], [1, -11.5 + down, 5.6, 5]]);
      s.blob(BELLY, [[4.2, -8 + down / 2, 3.8, 6]], { clip: true, edge: null });
      spot([[-5, -9, 1.7], [-3, -5, 1.2]]);
      if (o.sit) { s.blob(skin, [[2, -4, 4.4, 3.4]]); s.blob(skin, [[8, -1.8, 4, 2.4]]); toes(s, 10, -1.2, 'side'); }
      else { s.limb(skin, [[-2, -5], [-2 + f1, -2 + l1]], 3.6, 2.6, { edge: skin[0] }); foot(-0.8 + f1, -1.5 + l1); toes(s, 1.6 + f1, -0.9 + l1, 'side'); }
      const X = hx + (o.sit ? 1 : 0);
      plate([[-6.5 * big + X, -21.5 * 1 + down + hy, 2.4], [-3 + X, -25.6 - bend + down + hy, 2.6], [2 + X, -27 - bend + down + hy, 2.2]]);
      s.blob(skin, [[1.5 + X, hY - bend, 8.6 * big, 7.6 * big], [7.4 + X, hY + 2.6, 6.8 * big, 5.8 * big], [10.6 + X, hY + 2.4, 4.6 * big, 4.8 * big]]);
      spot([[-3 + X, hY - 3, 1.8], [-4.5 + X, hY + 1, 1.2], [0 + X, hY - 5, 1.1]]);
      s.dot(12.4 + X, hY - 0.8, skin[0]);
      s.art(4 + X, hY - 1.6, EYE[o.eyes], eyeInk);
      s.dot(0.4 + X, hY + 2.6, BLUSH, 3, 2);
      const mouth = (baby ? mouths.babySide : mouths.side)[o.mouth];
      s.art((baby ? 9.6 : 9.4) + X, hY + (baby ? 4.4 : 3.8), mouth, GUMS);
      headwear(s, look, view, 1.5 + X, hY - bend - 7.6 * big);
    } else {
      const back = view === 'up', [, l1] = step(o, 0, 1, 3), [, l2] = step(o, Math.PI, 1, 3), sway = lag * 3;
      if (!back) { plate([[13, -7 - lag, 1.6]]); s.limb(skin, [[5, -4], [10, -3.4], [13.4, -6 - lag]], 3.4, 1.2); }
      if (!back) plate([[0, -27 - bend + down + hy, 2.6], [-4.4, -25.6 - bend + down + hy, 1.8], [4.4, -25.6 - bend + down + hy, 1.8]]);
      const legs = () => {
        if (o.sit) for (const side of [-1, 1]) { s.blob(skin, [[side * 6.6, -2.4, 3.6, 3.2]]); s.blob([skin[1], BELLY[1], BELLY[1], BELLY[2]], [[side * 6.6, -2.2, 1.9, 1.7]], { clip: true, edge: null }); }
        else { foot(-4.6, -1.5 + l1); foot(4.6, -1.5 + l2); if (!back) { toes(s, -4.6, -0.9 + l1); toes(s, 4.6, -0.9 + l2); } }
      };
      if (!o.sit || back) legs();
      s.blob(skin, [[0, -7.4 + down / 2, 8.2, 7.1 - down / 3], [0, -11 + down, 6.4, 5]]);
      if (!back) s.blob(BELLY, [[0, -6.6 + down / 2, 5.6, 6]], { clip: true, edge: null });
      if (o.sit && !back) legs();
      const hands = o.hands || [[-9, -7.5 + down + (o.phi === null ? 0 : Math.sin(o.phi))], [9, -7.5 + down - (o.phi === null ? 0 : Math.sin(o.phi))]];
      const reach = () => { arm([-6.6, -11 + down], hands[0]); arm([6.6, -11 + down], hands[1]); };
      if (o.cheer === undefined) reach();
      if (back) {
        s.limb(skin, [[0, -7], [sway * 0.6, -4], [sway * 1.6, -1.4]], 4.8, 2, { edge: skin[0] });
        plate([[0, -12 + down, 2.2], [sway * 0.4, -7.6, 2.1], [sway * 1.2, -3.2, 1.7]]);
      }
      s.blob(skin, [[hx, hY - bend, 10 * big, 7.7 * big], [hx, hY + 2.6, 9 * big, 5.4 * big]]);
      spot([[-6 + hx, hY - 4, 1.8], [-3 + hx, hY - 6, 1.2], [7.5 + hx, hY - 2, 1.3]]);
      if (back) plate([[hx, -26.4 - bend + down + hy, 2.8], [hx, -21.8 + down + hy, 2.8], [hx, -17 + down + hy, 2.6]]);
      else {
        const wide = baby ? 6 : 5.6;
        s.art(hx - wide, hY - 1.4, EYE[o.eyes], eyeInk);
        s.art(hx + wide, hY - 1.4, o.eyes === 'sad' ? ['kk..', 'kkk.', 'wwkk', 'wkkk', '.kb.'] : EYE[o.eyes], eyeInk);
        s.dot(hx - 10, hY + 1.8, BLUSH, 3, 2).dot(hx + 8, hY + 1.8, BLUSH, 3, 2);
        s.dot(hx - 1, hY - 1, skin[0]).dot(hx + 1, hY - 1, skin[0]);
        s.art(hx, hY + (baby ? 3.8 : 3.6), (baby ? mouths.baby : mouths.front)[o.mouth], GUMS);
      }
      if (o.cheer !== undefined) reach();
      headwear(s, look, view, hx, hY - bend - 7.6 * big);
    }
    if (o.sob !== undefined && view === 'down') { tears(s, [[-7, hY + 2, -1], [6, hY + 2, 1]], o.sob, 2); puddle(s, 15 * look.scale, o.sob); }
  }

  function toes(s, x, y, view) {
    if (view === 'side') s.dot(x, y, BELLY[2], 1, 1).dot(x - 2, y + 0.4, BELLY[2], 1, 1);
    else s.dot(x - 2, y, BELLY[2]).dot(x, y + 0.5, BELLY[2]).dot(x + 2, y, BELLY[2]);
  }

  function headwear(s, look, view, x, top) {
    if (look.shell !== 'cap') return;
    s.blob(SHELL, [[x, top + 2.6, 7, 4.6]]);
    const [cx, cy] = s.at(x, top + 5).map(Math.round), { p } = s;
    for (let i = -7; i <= 7; i++) for (let y = -1; y < 5; y++) if (y >= ((i + 21) % 4 < 2 ? 1 : 0) && p.has(cx + i, cy + y) && SHELL_RGBA.has(p.d[(cy + y) * W + cx + i])) p.set(cx + i, cy + y, look.skin[2]);
    p.line(cx + 2, cy - 5, cx + 1, cy - 3, SHELL[0]).line(cx + 1, cy - 3, cx + 3, cy - 1, SHELL[0]);
  }
  const SHELL_RGBA = new Set(SHELL.map(F.rgba));

  function dinoAsleep(s, look, o) {
    const { skin, plates } = look, b = o.breathe * 0.4;
    nest(s, 18);
    for (const [x, y, r] of [[4, -16 - b, 2.4], [9, -14 - b, 2.2], [12.5, -9.5, 1.8]]) s.blob(plates, [[x, y, r]]);
    s.blob(skin, [[3, -8.5 - b * 0.5, 10.4, 7.2 + b]]);
    if (look.spots) s.blob([skin[0], skin[1], skin[1], skin[1]], [[6, -12, 1.8], [9, -8, 1.3]], { clip: true, edge: null });
    s.limb(skin, [[12, -5], [8, -2.2], [2, -1.4], [-3, -2 - o.lag * 0.4]], 3, 1.2);
    s.blob(skin, [[-6, -9 + b * 0.4, 9, 6.8], [-7, -6.6 + b * 0.4, 8.6, 4.8]]);
    s.art(-10.5, -7.6, EYE.shut, eyeInk).art(-2, -7.6, EYE.shut, eyeInk);
    s.dot(-14, -5, BLUSH, 3, 2).dot(-1, -5, BLUSH, 3, 2);
    s.art(-6.4, -4.2, ['k.....k', '.kkkkk.'], GUMS);
    if (look.shell === 'cap') s.blob(SHELL, [[-6, -14.4, 6.4, 3.6]]);
    else nightcap(s, -6, -14, 13, look.plates, o.breathe * 0.5);
  }

  function nest(s, r) {
    const straw = ['#8f5a2c', '#c98f3c', '#eebf5c', '#ffe08c'];
    s.blob(straw, [[0, -1.6, r, 3.6]]);
    s.late(p => {
      for (let i = 0; i < r * 1.5; i++) {
        const x = AX + Math.round((F.cell(i, 3, 5) * 2 - 1) * r * 0.86), y = FEET - Math.round(F.cell(i, 4, 5) * 2.4);
        if (p.has(x, y) && straw.some(c => F.rgba(c) === p.d[y * W + x])) p.rect(x, y, 3, 1, straw[i % 2 ? 0 : 3]);
      }
    });
  }

  const PANDA_MOUTH = {
    smile: ['.nnn.', '..n..', 'n.n.n', '.n.n.'], grin: ['.nnn.', '..n..', 'nrrrn', '.ntn.'], open: ['.nnn.', '..n..', 'nrrrn', 'nrtrn', '.nnn.'], small: ['.nnn.', '..n..', '.nnn.', '.....'],
    sad: ['.nnn.', '..n..', '.nnn.', 'n...n'], tongue: ['.nnn.', '..n..', 'nnnnn', '...tt'], chew: ['.nnn.', '..n..', '.nnn.', '.nnn.']
  };
  const PANDA_COLORS = { n: '#2c2438', r: '#8a2744', t: '#ff7d93' };

  function pandaEye(s, x, y, state, tilt) {
    s.blob([DARK[0], DARK[1], DARK[1], DARK[2]], [[x, y, 2.7, 3.2, tilt]], { edge: null });
    if (state === 'open') s.dot(x - 1, y - 1, '#ffffff', 2, 2).dot(x, y, '#120d1a').dot(x + 1, y + 1, '#8d84a4');
    else if (state === 'up') s.dot(x - 1, y - 2, '#ffffff', 2, 2).dot(x, y - 1, '#120d1a');
    else if (state === 'sad') s.dot(x - 1, y, '#ffffff', 2, 1).dot(x, y + 1, '#8fdcf7', 1, 1);
    else if (state === 'happy') s.dot(x - 1, y, '#efe8f2').dot(x, y - 1, '#efe8f2').dot(x + 1, y, '#efe8f2');
    else s.dot(x - 2, y, '#b9afc6').dot(x - 1, y + 1, '#e6dfee', 2, 1).dot(x + 1, y, '#b9afc6');
  }

  function panda(s, look, o) {
    const { view, lag, hx, hy } = o, down = o.sit ? 2 : 0, hY = -15.8 + down + hy, scarf = [look.scarf[0], look.scarf[1], look.scarf[1], look.scarf[2]];
    if (o.pose === 'sleep') return pandaAsleep(s, look, o, scarf);
    const arm = (from, to) => s.limb(DARK, [from, to], 2.3, 2);
    const foot = (x, y) => s.blob(DARK, [[x, y, 3.4, 2.4]]);
    if (view === 'side') {
      const [f1, l1] = step(o, 0, 3.6, 3), [f2, l2] = step(o, Math.PI, 3.6, 3);
      s.blob(FUR, [[-8, -5 + down / 2 - lag * 0.5, 2.1]]);
      arm([3, -9 + down], o.farHand || [7, -7 + down]);
      if (o.sit) s.blob(DARK, [[7, -1.8, 3.6, 2.2]]);
      else foot(3.6 + f2, -1.6 + l2);
      s.blob(FUR, [[-1, -6.2 + down / 2, 7.3, 6.2 - down / 4]]);
      s.blob(DARK, [[1, -10 + down, 5.6, 3.4]], { clip: true, edge: null });
      if (o.sit) { s.blob(DARK, [[3, -3, 4.4, 2.8]]); s.blob(DARK, [[8.4, -2.4, 2.4, 2.9]]); s.dot(9, -2.6, '#8d7d90', 1, 2); }
      else s.limb(DARK, [[-2.4, -4], [-2.4 + f1, -1.8 + l1]], 3, 2.7);
      s.blob(DARK, [[5 + hx, -21.6 + down + hy, 2.6]]);
      s.blob(FUR, [[1.6 + hx, hY, 8.4, 7.2], [7.6 + hx, hY + 2.2, 4, 3.6]]);
      s.blob(DARK, [[-2.6 + hx, -21.4 + down + hy, 3.1, 3]]);
      pandaEye(s, 5 + hx, hY - 0.4, o.eyes, 20);
      s.dot(10.4 + hx, hY + 0.6, '#2c2438', 2, 2).dot(1 + hx, hY + 3, '#ffb3ad', 3, 2);
      if (o.mouth === 'grin' || o.mouth === 'open') s.dot(7 + hx, hY + 4, '#2c2438', 4, 1).dot(8 + hx, hY + 5, '#e0506c', 2, 1);
      else if (o.mouth === 'chew') s.dot(8 + hx, hY + 4, '#2c2438', 2, 2);
      else s.dot(7 + hx, hY + 3.4, '#2c2438').dot(8 + hx, hY + 4.4, '#2c2438', 3, 1);
      s.limb(scarf, [[-4, -9.4 + down + hy * 0.6], [1, -8.2 + down + hy * 0.6], [6, -9 + down + hy * 0.6]], 1.9);
      s.limb(scarf, [[-5, -9 + down], [-8, -8 + down - lag], [-11.5, -8 + down - lag * 2.4]], 1.7, 1.9);
    } else {
      const back = view === 'up', [, l1] = step(o, 0, 1, 3), [, l2] = step(o, Math.PI, 1, 3), swing = o.phi === null ? 0 : Math.sin(o.phi);
      if (!o.sit || back) { foot(-4.2, -1.6 + l1); foot(4.2, -1.6 + l2); }
      s.blob(FUR, [[0, -6.4 + down / 2, 7.7, 6.3 - down / 4]]);
      s.blob(DARK, [[0, -10.4 + down, 7.6, 3.3]], { clip: true, edge: null });
      if (o.sit && !back) for (const side of [-1, 1]) { s.blob(DARK, [[side * 6.2, -2.6, 3.4, 3.2]]); s.blob(['#6b5c74', '#8d7d90', '#a898a8', '#a898a8'], [[side * 6.2, -2.2, 1.7, 1.5]], { edge: null }); }
      const hands = o.hands || [[-8.4, -5 + down + swing], [8.4, -5 + down - swing]];
      const reach = () => { arm([-6.2, -9.6 + down], hands[0]); arm([6.2, -9.6 + down], hands[1]); };
      if (o.cheer === undefined) reach();
      if (back) s.blob(FUR, [[lag, -3.6 + down / 2, 2.3, 2]]);
      for (const side of [-1, 1]) s.blob(DARK, [[side * 7 + hx, -22 + down + hy, 3.3, 3.1]]);
      s.blob(FUR, [[hx, hY, 9.4, 7.3], [hx, hY + 2, 8.8, 5.2]]);
      if (!back) {
        pandaEye(s, hx - 4.4, hY, o.eyes, 28);
        pandaEye(s, hx + 4.4, hY, o.eyes, -28);
        s.dot(hx - 8, hY + 3, '#ffb3ad', 2, 2).dot(hx + 7, hY + 3, '#ffb3ad', 2, 2);
        s.art(hx, hY + 4, PANDA_MOUTH[o.mouth], PANDA_COLORS);
      }
      const neck = -8.6 + down + hy * 0.7;
      s.limb(scarf, [[-6.4, neck - 0.6], [0, neck + 0.5], [6.4, neck - 0.6]], 1.8);
      const from = back ? 2 : -4, flow = lag * 1.4;
      s.limb(scarf, [[from, neck + 1], [from - 0.4 + flow * 0.4, neck + 3.4], [from + flow, neck + 6]], 1.8, 2);
      if (o.cheer !== undefined) reach();
    }
    if (o.sob !== undefined && view === 'down') { tears(s, [[-6, hY + 2, -1], [5, hY + 2, 1]], o.sob, 2); puddle(s, 14, o.sob); }
  }

  function pandaAsleep(s, look, o, scarf) {
    const b = o.breathe * 0.5;
    s.blob([C.wood[1], C.wood[2], C.wood[4], C.wood[5]], [[0, -1.2, 18, 2.8]]);
    s.blob(DARK, [[14.6, -4, 2.8, 3.4]]);
    s.dot(15, -5, '#8d7d90', 1, 2);
    s.blob(FUR, [[5, -6 - b * 0.4, 9.4, 5.6 + b]]);
    s.blob(scarf, [[5.6, -6.2 - b * 0.4, 9, 5.9 + b]]);
    s.late(p => { for (let y = -9; y < 0; y += 3) for (let x = 0; x < 14; x += 3) { const [px, py] = s.at(x + (y & 1) * 1.5, y).map(Math.round); if (SCARF_RGBA.has(p.d[py * W + px])) p.set(px, py, look.scarf[2]).set(px, py + 1, look.scarf[0]); } });
    for (const x of [-14.6, -1]) s.blob(DARK, [[x, -13.4, 3.1, 2.9]]);
    s.blob(FUR, [[-7.6, -7.6, 9.2, 6.9], [-7.6, -5.8, 8.8, 5.2]]);
    pandaEye(s, -12, -7.4, 'shut', 28);
    pandaEye(s, -3.4, -7.4, 'shut', -28);
    s.dot(-15.6, -4.4, '#ffb3ad', 2, 2).dot(-1, -4.4, '#ffb3ad', 2, 2);
    s.art(-7.6, -3.4, PANDA_MOUTH.small, PANDA_COLORS);
    s.blob(DARK, [[1.6, -1.8, 3.2, 2]]);
    nightcap(s, -7.8, -13.4, 11, scarf, o.breathe * 0.5);
  }
  const SCARF_RGBA = new Set(SCARVES.flat().map(F.rgba));

  function antenna(s, ramp, from, elbow, tip) {
    s.limb([ramp[0], ramp[0], ramp[1], ramp[1]], [from, elbow, tip], 0.85);
    s.blob([ramp[1], ramp[2], ramp[3], '#ffffff'], [[tip[0], tip[1], 1.9]]);
  }

  function antLeg(s, ramp, hip, knee, foot, far) {
    const r = far ? [ramp[0], ramp[0], ramp[1], ramp[1]] : [ramp[0], ramp[1], ramp[2], ramp[2]];
    s.limb(r, [hip, knee, foot], 1.5, 1.15);
    const boots = far ? ramp.boots.map(c => mix(c, INK, 0.28)) : ramp.boots;
    s.limb(boots, [[foot[0] + (knee[0] - foot[0]) * 0.18, foot[1] + (knee[1] - foot[1]) * 0.18], foot, [foot[0] + 1.4, foot[1]]], 1.7, 1.5);
  }

  function gloss(s, x, y, w, color = '#e6fff6') {
    s.dot(x, y, color, w, 1).dot(x - 1, y + 1, color, 1, 1);
  }

  function ant(s, look, o) {
    const { skin: r } = look, { view, lag, hx, hy } = o;
    if (o.pose === 'sleep') return antAsleep(s, look, o);
    if (o.pose === 'sad') return antUpended(s, look, o);
    const low = o.sit ? 4 : 0, hY = -26 + low * 1.3 + hy;
    const band = (list) => s.blob([r[0], r[0], r[1], r[2]], list, { clip: true, edge: null });
    const arm = (from, knee, to, far) => antLeg(s, r, from, knee, to, far);
    if (view === 'side') {
      const g = (offset, stride = 4) => step(o, offset, stride, 3.6);
      const legs = far => {
        const list = o.hands || o.busy ? [[-6, -13, 0], [0, 1, Math.PI]] : [[-6, -14, 0], [-1, -1, Math.PI], [4, 11, 0]];
        list.forEach(([hip, foot, phase]) => {
          const [fx, fy] = g(phase + (far ? Math.PI : 0)), x = foot + (far ? 4 : 0) + fx;
          const spread = o.sit ? 1.25 : 1;
          antLeg(s, r, [hip, -10 + low], [(hip + x * spread) / 2 + (foot < -4 ? -2 : foot > 4 ? 2 : 0.5), -13 + low + fy * 0.6], [x * spread, -1 + fy], far);
        });
      };
      legs(true);
      if (o.farHand) arm([5, -16 + low], [10, -14 + low], o.farHand, true);
      s.blob(r, [[-14, -14 + low * 1.4 - lag * 0.7, 10.6, 8.8, -14]]);
      band([[-19, -12.6 + low * 1.4 - lag * 0.7, 1.4, 7.4, 6], [-12.4, -14.4 + low * 1.4 - lag * 0.7, 1.4, 8.6, 6]]);
      gloss(s, -18, -20 + low * 1.4 - lag * 0.7, 5);
      s.blob(r, [[-3.4, -12 + low, 2.8, 2.7]]);
      s.blob(r, [[2, -13.4 + low, 5.4, 4.9], [5, -17.4 + low, 4.6, 4.6]]);
      legs(false);
      const X = 10 + hx, sway = lag * 2.2;
      antenna(s, r, [X + 3, hY - 6], [X + 7 - sway * 0.5, hY - 12.6], [X + 13 - sway, hY - 11 + Math.abs(lag)]);
      s.blob(r, [[X, hY, 10.6, 8.8], [X + 3, hY + 2, 8.4, 6.6]], { flat: 0.08 });
      antenna(s, r, [X - 3, hY - 7], [X - 4 - sway * 0.6, hY - 14], [X + 1 - sway, hY - 18 + Math.abs(lag)]);
      gloss(s, X - 6, hY - 5, 4);
      s.art(X + 3.4, hY + 0.4, BIG_EYE[o.eyes], eyeInk);
      s.dot(X - 2, hY + 4, BLUSH, 4, 2);
      jaws(s, X + 9.4, hY + 5.4, o, r);
      antHat(s, look, X - 2, hY - 9.8);
    } else {
      const back = view === 'up', side = [-1, 1];
      const legs = () => side.forEach(d => {
        const rows = o.hands || o.busy ? [[-9, 15, 0], [-10, 19, Math.PI]] : [[-9, 13, 0], [-10, 18, Math.PI], [-11, 19, 0]];
        rows.forEach(([hip, foot, phase], n) => {
          const [fx, fy] = step(o, phase + (d < 0 ? 0 : Math.PI), 2, 3.6);
          antLeg(s, r, [d * 4, hip + low], [d * (foot - 4), hip - 3 - n * 1.6 + low + fy * 0.5], [d * foot - 0.8 * (d < 0 ? 1 : 0), -1 - n * 3 + fy * 0.8 + fx * 0.2], n === 2);
        });
      });
      const gaster = () => {
        s.blob(r, [[lag * 0.8, -13 + low, 12, 9.8]]);
        band([[lag * 0.8, -17.5 + low, 11, 1.3], [lag * 0.8, -11.5 + low, 12, 1.3], [lag * 0.8, -6 + low, 11, 1.2]]);
        gloss(s, -6 + lag, -19.6 + low, 5);
      };
      const head = () => {
        const sway = lag * 2;
        for (const d of side) antenna(s, r, [hx + d * 4, hY - 7], [hx + d * 7 - sway * 0.5, hY - 13], [hx + d * 12 - sway, hY - 15 + d * lag]);
        s.blob(r, [[hx, hY, 11.4, 8.8], [hx, hY + 2.4, 10, 6.4]], { flat: 0.08 });
        gloss(s, hx - 6, hY - 6, 5);
        if (!back) {
          s.art(hx - 6, hY + 0.4, BIG_EYE[o.eyes], eyeInk).art(hx + 6, hY + 0.4, o.eyes === 'sad' ? BIG_EYE.sad : BIG_EYE[o.eyes], eyeInk);
          s.dot(hx - 10, hY + 3.8, BLUSH, 3, 2).dot(hx + 8, hY + 3.8, BLUSH, 3, 2);
          jaws(s, hx, hY + 6, o, r);
        }
        antHat(s, look, hx, hY - 9.8);
      };
      if (back) { head(); s.blob(r, [[0, -17 + low, 6, 5]]); legs(); gaster(); }
      else {
        gaster();
        legs();
        s.blob(r, [[0, -13 + low, 6.2, 6]]);
        const hands = o.hands;
        const reach = () => { arm([-5, -15 + low], [-9, -13 + low], hands[0]); arm([5, -15 + low], [9, -13 + low], hands[1]); };
        if (hands && o.cheer === undefined) reach();
        head();
        if (hands && o.cheer !== undefined) reach();
      }
    }
  }

  function jaws(s, x, y, o, r) {
    const front = o.view !== 'side', open = o.mouth === 'open' || o.mouth === 'grin';
    if (front) {
      s.art(x, y - 1.4, open ? ['k.....k', 'krrrrrk', '.kttrk.', '..kkk..'] : o.mouth === 'sad' ? ['.kkkkk.', 'k.....k'] : ['k.....k', '.kkkkk.'], { k: INK, r: '#8a2744', t: '#ff7d93' });
    } else {
      s.art(x - 1.6, y - 1, open ? ['k.....', '.krrrk', '..ktk.'] : ['k.....', '.kkkkk'], { k: INK, r: '#8a2744', t: '#ff7d93' });
      s.art(x + 1.6, y + 1.4, ['ii.', '.ii', '.ii', 'ii.'], { i: r[2] });
    }
  }

  function antHat(s, look, x, y) {
    if (look.hat === 'helmet') {
      const hat = ['#a8612f', '#e8a02e', '#ffd34d', '#fff2a8'];
      s.blob(hat, [[x, y + 1.6, 6.6, 4.4]]);
      s.limb(hat, [[x - 7.6, y + 4.4], [x + 7.6, y + 4.4]], 1.3);
      s.dot(x - 1, y - 2.4, '#fff2a8', 2, 5);
    } else if (look.hat === 'leaf') {
      const leaf = ['#2f5b45', '#4d8a4c', '#82b553', '#bcd96c'];
      s.blob(leaf, [[x + 3, y - 1.4, 5, 2.2, -24]]);
      s.blob(leaf, [[x - 3, y - 1, 4, 2, 28]]);
    }
  }

  function antAsleep(s, look, o) {
    const { skin: r } = look, b = o.breathe * 0.5, leaf = ['#2f5b45', '#4d8a4c', '#82b553', '#bcd96c'];
    s.blob(['#5d4a35', '#8f7a4c', '#b9a566', '#d8c98a'], [[0, -1, 25, 2.6]]);
    for (const x of [-4, 1, 6]) antLeg(s, r, [x, -6], [x + 3, -8], [x + 6, -1.4]);
    s.blob(r, [[-3, -7, 3, 3], [2, -7, 5.6, 5]]);
    s.blob(r, [[-14, -9 - b * 0.5, 11, 8.4 + b]]);
    s.blob([r[0], r[0], r[1], r[2]], [[-22.4, -9, 1.3, 7]], { clip: true, edge: null });
    s.blob(leaf, [[-11, -10 - b * 0.6, 11.4, 8 + b, -6]]);
    s.late(p => { const [x0, y0] = s.at(-21, -10 - b), [x1, y1] = s.at(-2, -11 - b); p.line(x0, y0, x1, y1, leaf[3]); for (const t of [0.25, 0.5, 0.75]) { const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; p.line(x, y, x - 3, y - 4, leaf[3]).line(x, y, x - 3, y + 4, leaf[0]); } });
    antenna(s, r, [16, -13], [22, -12], [25, -4 + o.lag]);
    s.blob(r, [[12, -9, 11, 8.4], [13, -7.4, 10.4, 6.8]]);
    antenna(s, r, [7, -14], [2, -16], [-1, -11 + o.lag * 0.6]);
    s.art(8, -7.6, BIG_EYE.shut, eyeInk).art(18, -7.6, BIG_EYE.shut, eyeInk);
    s.dot(4, -4, BLUSH, 3, 2).dot(20, -4, BLUSH, 3, 2);
    s.art(13, -3.4, ['k...k', '.kkk.'], { k: INK });
    nightcap(s, 12, -16, 14, ['#7a3c5c', '#b85a7c', '#ec8fa4', '#ffc6c8'], o.breathe * 0.5);
  }

  function antUpended(s, look, o) {
    const { skin: r } = look, kick = [0, 1.5, 0, -1.5][o.i];
    s.sx = s.sy = 1;
    s.tilt = [-2, 0, 2, 0][o.i];
    for (const [i, x] of [-6, 0, 6].entries()) {
      const k = i % 2 ? -kick : kick;
      antLeg(s, r, [x + 3, -11], [x + 5 + k, -19], [x + 9 + k * 2, -23 + Math.abs(k)], true);
    }
    s.blob(r, [[-14, -8.6, 11, 8.6, 10]]);
    s.blob([r[0], r[0], r[1], r[2]], [[-19, -9, 1.4, 7.6, 10], [-12, -8, 1.4, 8.6, 10]], { clip: true, edge: null });
    gloss(s, -18, -14, 5);
    s.blob(r, [[-2.6, -7, 3, 2.8], [3, -6.6, 5.6, 5]]);
    antenna(s, r, [20, -3], [25, -4], [28, -1]);
    s.blob(r, [[14, -8.4, 10.6, 8.4]]);
    antenna(s, r, [22, -9], [27, -10], [30, -6 - kick * 0.4]);
    for (const [i, x] of [-6, 0, 6].entries()) {
      const k = i % 2 ? kick : -kick;
      antLeg(s, r, [x, -9], [x - 3 + k, -18], [x - 4 + k * 2, -24 + Math.abs(k)]);
    }
    s.art(9.6, -7, BIG_EYE.dizzy, eyeInk).art(18.6, -7, BIG_EYE.dizzy, eyeInk);
    s.art(14.6, -12.6, ['.kkkkk.', 'k.....k'], { k: INK });
    s.dot(7, -12, BLUSH, 3, 2).dot(21, -12, BLUSH, 3, 2);
    s.late(p => {
      for (let i = 0; i < 3; i++) {
        const a = o.i / 4 * TAU / 3 + i * TAU / 3, x = AX + 14 + Math.round(Math.cos(a) * 11), y = FEET - 21 + Math.round(Math.sin(a) * 3);
        p.set(x, y, '#fff2a8').set(x - 1, y, '#f9cf5a').set(x + 1, y, '#f9cf5a').set(x, y - 1, '#f9cf5a').set(x, y + 1, '#f9cf5a');
      }
    });
  }

  function flukes(s, r, x, y, a) {
    const c = Math.cos(a * RAD), n = Math.sin(a * RAD), at = (u, v) => [x + u * c - v * n, y + u * n + v * c];
    s.blob(r, [[...at(-4, -1.4), 4.8, 2.4, a + 24], [...at(4, -1.4), 4.8, 2.4, a - 24], [...at(0, 1), 2.2, 2.4, a]]);
  }

  const SPOUT = [
    ['..www.www..', '.wmmdwdmmw.', '.md..m..dm.', '.d..wmd..d.', '....wmd....'],
    ['..www.www..', '.wmmdwdmmw.', 'wmd..m..dmw', 'md..wmd..dm', 'd...wmd...d', '....wmd....'],
    ['.www...www.', 'wmmmdwdmmmw', 'md...m...dm', 'm...wmd...m', 'd...wmd...d', '....wmd....', 'd...wmd...d'],
    ['..ww...ww..', '.wmmdwdmmw.', 'wmd..m..dmw', 'm...wmd...m', '....wmd....', 'd...wmd...d']
  ];
  const DRIBBLE = [['wm.', '.md'], ['.w.', 'wmd', '.md'], ['w..', 'wmd', '.md'], ['.wm', '.md']];

  function spout(s, x, y, i, weak) {
    const rows = (weak ? DRIBBLE : SPOUT)[i % 4];
    s.late(p => {
      const [cx, cy] = s.at(x, y).map(Math.round);
      p.art(cx - (rows[0].length >> 1), cy - rows.length + 1, rows, { w: '#f2fdff', m: '#9fe0f4', d: '#3d93d2' });
    });
  }

  function whale(s, look, o) {
    const { skin: r } = look, { view, lag } = o, back = view === 'up', beached = o.pose === 'sad', i = o.i;
    if (o.pose === 'sleep') return whaleAsleep(s, look, o);
    const roll = o.phi === null ? [0, 3, 0, -3][i % 4] : Math.sin(o.phi) * 9;
    s.pivot = [0, -12];
    s.tilt = beached ? 6 : o.pose === 'walk' || o.pose === 'stand' || o.pose === 'fish' || o.pose === 'sit' || o.pose === 'think' ? roll + (view === 'side' ? -4 : 0) : o.tilt * 1.2;
    const lift = beached ? 0 : [3, 4, 5, 5, 4, 3, 3, 3][o.phi === null ? i % 4 : i];
    s.dy = -lift;
    if (o.phi !== null) s.dx = Math.round(Math.sin(o.phi - 0.6) * 2);
    const lid = ['.ddd.', 'ddddd', 'kkkkk', '.kwk.', '.kkk.'], drunk = { open: lid, up: ['.ddd.', 'kkkkk', 'kwwkk', '.kkk.', '.....'], shut: ['.....', 'k...k', '.kkk.', '.....'], happy: ['.....', '.kkk.', 'k...k', '.....'], sad: ['kk...', '..kk.', '....k', '..kk.', 'kk...'] };
    const eyes = { k: INK, w: '#ffffff', d: r[3] }, hic = o.pose === 'fish' || o.pose === 'sit' ? i % 4 === 2 : o.pose === 'walk' && i === 6;
    const fin = (from, to) => s.limb(r, [from, to], 2.6, 1.8);
    if (view === 'side') {
      const wag = lag * 2, tail = beached ? [[-8, -9], [-14, -6], [-19, -4]] : [[-8, -11], [-14, -13 - wag * 0.4], [-17.5, -18 - wag]];
      if (o.arms !== 'none') s.limb([r[0], r[0], r[1], r[1]], [[4, -7], [8, -3.6 + lag]], 2.2, 1.5);
      flukes(s, r, tail[2][0] - 0.6, tail[2][1] - 3 + (beached ? 2 : 0), beached ? -80 : -24 - wag * 5);
      s.blob(r, [...tube(tail, 5.4, 1.9), [1.4, -13, 12.6, 9.4], [4, -11.8, 11, 8.4]]);
      s.blob(WHALE_BELLY, [[4.4, -4.6, 11, 4.2, -5]], { clip: true, edge: null });
      for (const x of [1, 4, 7]) s.dot(x, -5.4, WHALE_BELLY[0], 1, 2);
      gloss(s, -3, -19.6, 6, '#d8eeff');
      s.art(8, -13.6, drunk[o.eyes] || lid, eyes);
      s.dot(4, -10.4, BLUSH, 5, 2).dot(5, -10.4, '#ffb9b0', 2, 1);
      const m = { k: INK, r: '#8a2744', t: '#ff7d93' };
      if (!o.mouthful) s.art(12, -9, hic || o.mouth === 'open' ? ['.kk.', 'krrk', '.kk.'] : beached ? ['.kkk', 'k...'] : ['k....', '.kkkk', '..tt.', '..tt.'], m);
      fin([-1, -7.4], o.finHand || [-5, -2.6 - lag * 1.6]);
      whaleHat(s, look, 1, -22);
    } else {
      const wag = lag * 2.4;
      const tail = () => { flukes(s, r, -4 + wag, beached ? -22 : -25.4, lag * 10); s.limb(r, [[-2, -16], [-4 + wag * 0.6, -21]], 4, 2.2); };
      if (!back) tail();
      const hands = o.hands || [[-15, -6 - lag * 2 - (o.cheer !== undefined ? 8 : 0)], [15, -6 + lag * 2 - (o.cheer !== undefined ? 8 : 0)]];
      if (back) for (const [d, h] of [[-1, hands[0]], [1, hands[1]]]) fin([d * 10, -10], h);
      s.blob(r, [[0, -13.4, 13.2, 9.6], [0, -11.2, 13, 8.2]]);
      if (back) { gloss(s, -8, -19.6, 6, '#d8eeff'); s.limb(r, [[0, -6], [wag * 0.4, -12], [wag, -20]], 5, 2.2, { edge: r[0] }); flukes(s, r, wag, -23.4, lag * 10); }
      else {
        s.blob(WHALE_BELLY, [[0, -4.6, 10, 4.2]], { clip: true, edge: null });
        for (const x of [-6, -3, 0, 3, 6]) s.dot(x, -5, WHALE_BELLY[0], 1, 2);
        gloss(s, -8, -19.6, 6, '#d8eeff');
        s.art(-6.5, -14, drunk[o.eyes] || lid, eyes).art(6.5, -14, mirrored(drunk[o.eyes] || lid), eyes);
        s.dot(-11, -10.8, BLUSH, 5, 2).dot(7, -10.8, BLUSH, 5, 2).dot(-10, -10.8, '#ffb9b0', 2, 1).dot(8, -10.8, '#ffb9b0', 2, 1);
        const m = { k: INK, r: '#8a2744', t: '#ff7d93' };
        s.art(0, -10, hic || o.mouth === 'open' ? ['.kkkk.', 'krrrrk', 'krttrk', '.kkkk.'] : beached ? ['..kkk..', 'kk...kk'] : ['k......k', '.kkkkkk.', '....tt..', '....tt..'], m);
        for (const [d, h] of [[-1, hands[0]], [1, hands[1]]]) fin([d * 11.4, -9], h);
      }
      whaleHat(s, look, 4, -22);
    }
    if (o.spray) return;
    if (beached) {
      spout(s, 3, -21, i, true);
      tears(s, view === 'side' ? [[8, -11, 1]] : back ? [] : [[-8, -11, -1], [7, -11, 1]], o.sob, 2);
      puddle(s, 19, o.sob);
    } else if (!look.hat && !hic) spout(s, view === 'side' ? 3 : back ? 6 : 5, -22.6, i);
    if (hic) bubbles(s, view === 'side' ? [[17, -13, 1.6], [20, -18, 2.2], [17, -22, 0.5]] : [[6, -5, 1], [9, -20, 1.6], [12, -25, 2.2]]);
    else if (o.pose === 'fish' || o.pose === 'sit' || o.pose === 'walk') bubbles(s, view === 'side' ? [[18, -22 - i % 4, 1.6], [16, -27 - i % 4, 0.5]] : [[13, -24 - i % 4, 1.6], [11, -29 - i % 4, 0.5]]);
  }

  function whaleHat(s, look, x, y) {
    if (look.hat === 'tie') {
      const tie = ['#7c2338', '#c93a4c', '#f06a66', '#ffa892'];
      s.limb(tie, [[x - 8, y + 3.6], [x - 1, y + 1], [x + 7, y + 3]], 1.4);
      s.limb(tie, [[x - 8, y + 3.6], [x - 11, y + 6], [x - 12, y + 9]], 1.3, 2.2);
    } else if (look.hat === 'sailor') {
      s.blob(['#b4b8d0', '#dfe2ee', '#ffffff', '#ffffff'], [[x + 1, y - 1.4, 5, 2.8, 10]]);
      s.limb(['#25336e', '#3a5096', '#4c68b8', '#6f8cd8'], [[x - 3.4, y + 1], [x + 5, y + 2.2]], 1.3);
    }
  }

  function whaleAsleep(s, look, o) {
    const { skin: r } = look, b = o.breathe * 0.5, { p } = s;
    s.sx = s.sy = 1;
    flukes(s, r, 11, -21 + o.lag, 14);
    s.limb(r, [[7, -12], [10, -18 + o.lag * 0.6]], 4, 2);
    s.blob(r, [[-1, -14 - b, 12.6, 9.2]]);
    gloss(s, -8, -18.6 - b, 5, '#d8eeff');
    s.art(-7, -13.4 - b, ['k...k', '.kkk.'], { k: INK }).art(5, -13.4 - b, ['k...k', '.kkk.'], { k: INK });
    s.dot(-12, -11.4 - b, BLUSH, 4, 2).dot(7, -11.4 - b, BLUSH, 4, 2);
    s.art(-1, -11 - b, ['.kk.', 'k..k'], { k: INK });
    nightcap(s, -3, -21.8 - b, 12, ['#6b4a1f', '#d99a35', '#ffd257', '#fff2a8'], o.breathe * 0.4);
    const x0 = AX - 16, top = FEET - 8;
    for (let y = 0; y < 9; y++) {
      const inset = y >> 2;
      for (let x = inset; x < 33 - inset; x++) p.set(x0 + x, top + y, (x - inset) % 5 === 4 ? C.wood[1] : x < 7 ? C.wood[4] : x < 24 ? C.wood[3] : C.wood[2]);
    }
    p.rect(x0 - 1, top, 35, 2, C.metal[2]).rect(x0 - 1, top, 12, 1, C.metal[3]).rect(x0 - 1, top + 1, 35, 1, C.metal[1]).rect(x0 + 1, top + 6, 31, 1, C.metal[2]);
    for (const x of [-9, 7]) s.blob(r, [[x, -7, 3, 2.4]]);
    s.late(q => { for (let i = 0; i < 4; i++) q.rect(x0 + 2 + i * 9 + o.breathe, top - 1, 4, 1, '#a5e3f2'); });
    noseBubble(s, 1, -10.4 - b, o.breathe);
  }

  function chick(s, look, o) {
    const { skin: r } = look, { view, lag, hy } = o, low = o.sit ? 1.6 : 0;
    if (o.pose === 'sleep' || o.pose === 'sad') return chickInShell(s, look, o);
    const [f1, l1] = step(o, 0, 3, 3), [f2, l2] = step(o, Math.PI, 3, 3), kerchief = ['#5b4380', ...look.cloth.slice(1)];
    const peck = o.peck || 0;
    const claw = (x, lift) => { const [cx] = s.at(x, 0).map(Math.round), y = FEET + Math.round(lift); s.p.rect(cx, y - 3, 1, 3, BEAK[1]).rect(cx - 1, y, 3, 1, BEAK[2]); };
    if (!o.sit) { claw(view === 'side' ? -1 + f1 : -3, l1); claw(view === 'side' ? 1.5 + f2 : 3, l2); }
    if (view === 'side') {
      s.blob(r, [[-7.6, -9 + low - lag, 2.6, 1.7, 40]]);
      s.blob(r, [[-1, -7.4 + low, 7, 5.6], [1.6 + peck * 3, -11.6 + low + hy + peck * 4, 5.8, 5.4]]);
      const X = 1.6 + peck * 3, Y = -11.6 + low + hy + peck * 4;
      s.limb(kerchief, [[X - 5, Y + 4], [X, Y + 5], [X + 4, Y + 3.8]], 1.2);
      s.art(X + 2, Y - 0.6, DOT_EYE[o.eyes], eyeInk);
      s.dot(X, Y + 1.8, BLUSH, 2, 1);
      s.blob(BEAK, [[X + 6.6, Y + 1, 2.4, 1.5, peck * 40]]);
      if (o.mouth === 'open') s.blob(BEAK, [[X + 6, Y + 3, 1.8, 1.1, 24]]);
      s.blob(r, [[-2, -7 + low, 4, 3, 12]]);
      s.limb(r, [[X - 1, Y - 5], [X - 2 - lag, Y - 7.6]], 1.1, 0.8);
      s.limb(r, [[X + 1, Y - 5], [X + 1.6 - lag, Y - 7]], 1, 0.7);
    } else {
      const back = view === 'up', up = o.cheer === undefined ? 0 : 1;
      if (back) s.blob(r, [[lag, -4 + low, 2.4, 2]]);
      s.limb(r, [[0, -15 + low + hy], [-1 - lag, -18.4 + low + hy]], 1.1, 0.8);
      s.limb(r, [[1, -15 + low + hy], [2 - lag, -17.6 + low + hy]], 1, 0.7);
      const wings = () => { for (const d of [-1, 1]) s.blob(r, [[d * (7 + up * 1.6), -7 + low - up * 4 + lag * d * (0.5 + up), 2.4, 3.6, d * (up ? 50 : -16)]]); };
      if (!o.hands) wings();
      s.blob(r, [[0, -7 + low, 7.4, 6], [0, -11 + low + hy, 6.4, 5.6]]);
      s.limb(kerchief, [[-5.4, -7.4 + low + hy], [0, -6 + low + hy], [5.4, -7.4 + low + hy]], 1.2);
      if (o.hands) for (const [n, d] of [[0, -1], [1, 1]]) s.limb(r, [[d * 6, -7 + low], o.hands[n]], 2, 1.6);
      if (!back) {
        s.blob(kerchief, [[0, -4 + low + hy, 2, 1.8]]);
        s.art(-3.5, -11.6 + low + hy, DOT_EYE[o.eyes], eyeInk).art(3.5, -11.6 + low + hy, DOT_EYE[o.eyes], eyeInk);
        s.dot(-6, -9.4 + low + hy, BLUSH, 2, 1).dot(5, -9.4 + low + hy, BLUSH, 2, 1);
        s.blob(BEAK, [[0, -9.4 + low + hy, 2, 1.4]]);
        if (o.mouth === 'open') s.blob([BEAK[0], '#8a2744', '#8a2744', '#ff7d93'], [[0, -7.6 + low + hy, 1.6, 1.4]]);
      }
    }
  }

  function chickInShell(s, look, o) {
    const { skin: r } = look, sad = o.pose === 'sad', b = sad ? 0 : o.breathe * 0.4, y = -10.6 - b + (sad ? o.hy * 0.4 : 0);
    if (!sad) nest(s, 11);
    s.limb(r, [[0, y - 4], [-1 - o.lag, y - 7.6]], 1.1, 0.8);
    s.blob(r, [[0, y, 6.6, 6]]);
    s.art(-3.5, y - 0.6, DOT_EYE[o.eyes], eyeInk).art(3.5, y - 0.6, DOT_EYE[o.eyes], eyeInk);
    s.dot(-6, y + 1.6, BLUSH, 2, 1).dot(5, y + 1.6, BLUSH, 2, 1);
    s.blob(BEAK, [[0, y + 1.8, 2, 1.3]]);
    s.blob(SHELL, [[0, -4, 8, 4.8]]);
    const [cx, cy] = s.at(0, -7).map(Math.round), { p } = s;
    for (let i = -8; i <= 8; i++) p.rect(cx + i, cy, 1, [0, 1, 2, 1][(i + 16) % 4] + 1, Math.abs(i) < 7 ? r[1] : null);
    p.line(cx - 3, cy + 6, cx - 1, cy + 4, SHELL[0]).line(cx - 1, cy + 4, cx + 1, cy + 6, SHELL[0]);
    if (sad) { s.blob(SHELL, [[0, y - 5.4, 5.4, 2.6]]); tears(s, [[-5, y + 1, -1], [4, y + 1, 1]], o.sob); puddle(s, 12, o.sob); }
  }

  function drawLog(s, y, half, r) {
    const bark = [C.wood[0], C.wood[1], C.wood[2], C.wood[3]];
    s.limb(bark, [[-half, y], [half, y]], r);
    s.late(p => {
      const [x0, cy] = s.at(-half, y).map(Math.round), [x1, cy1] = s.at(half, y).map(Math.round);
      for (let i = 0; i < 7; i++) p.rect(x0 + 4 + i * 5, cy + (i * 3) % 5 - 2 + Math.round((cy1 - cy) * i / 7), 3, 1, i % 2 ? C.wood[1] : C.wood[3]);
      p.ellipse(x1 + 1, cy1, r * 0.6, r - 0.4, C.wood[4]).ellipse(x1 + 1, cy1, r * 0.34, r * 0.6, C.wood[5]).set(x1 + 1, cy1, C.wood[2]);
    });
    s.limb(['#2f5b45', '#4d8a4c', '#82b553', '#bcd96c'], [[-half * 0.3, y - r], [-half * 0.3 + 1, y - r - 3]], 1, 1.6);
  }

  function drawCarrot(s, x, y, size, lag) {
    const carrot = ['#a8432f', '#e26a2c', '#ff9440', '#ffc27a'], leaf = ['#2b5a44', '#418a52', '#7cc05a', '#c8ea8a'];
    for (const d of [-1, 0, 1]) s.limb(leaf, [[x - size * 1.6, y], [x - size * 2.3 + d, y + d * 3 - 1 - lag], [x - size * 2.9 + Math.abs(d), y + d * 5 - 2 - lag * 2]], 1.4, 1.9);
    s.limb(carrot, [[x - size * 1.4, y], [x, y + 0.4], [x + size * 2, y + 1.4]], size * 0.72, 1.1);
    for (const [dx, dy] of [[-0.9, -2], [-0.2, 1], [0.5, -1]]) s.dot(x + dx * size, y + dy, carrot[0], 3, 1);
  }

  const RIGS = { dino, hatchling: dino, panda, ant, whale, chick };
  const REACH = { dino: 1, hatchling: 1, panda: 0.96, ant: 1.55, whale: 1.1, chick: 0.8 };

  function sideWork(s, look, o) {
    const { kind } = look, rig = RIGS[kind], big = kind === 'ant', k = REACH[kind];
    const lifted = ([x, y]) => big ? [x + 9, y * 1.3 - 3] : kind === 'chick' ? [x - 1, y + 2] : [x, y];
    const arm = (from, to) => {
      if (kind === 'whale') return s.limb(look.skin, [[7, -8], to], 2.2, 1.6);
      if (kind === 'chick') return s.limb(look.skin, [[2, -7], to], 1.8, 1.5);
      if (big) return antLeg(s, look.skin, [6, -16], [12, -13], to);
      return s.limb(kind === 'panda' ? DARK : look.skin, [from, to], kind === 'panda' ? 2.2 : 1.9, 1.8);
    };
    const shoulder = [2, kind === 'panda' ? -9 : -11];
    if (o.tool) {
      const hand = lifted(o.tool.hand);
      o.farHand = [hand[0] + 1, hand[1] - 1];
      o.busy = true;
      if (kind === 'whale') { o.mouthful = true; o.arms = 'none'; }
      rig(s, look, o);
      if (kind === 'whale') {
        const angle = o.tool.angle + o.tilt;
        drawTool(s, { ...o.tool, angle, hand: [15, -8] }, 1.1);
        s.art(14, -8, ['kkkk', '....', 'kkk.'], { k: INK });
      } else {
        drawTool(s, { ...o.tool, hand }, k);
        arm(shoulder, hand);
      }
    } else if (o.can) {
      const hand = lifted(o.can.hand);
      if (kind === 'whale') {
        o.spray = true;
        rig(s, look, o);
        return whaleSpray(s, o);
      }
      Object.assign(o, { farHand: hand, busy: true });
      rig(s, look, o);
      drawCan(s, { ...o.can, hand: [hand[0], hand[1] + 1] }, big ? 1.6 : kind === 'chick' ? 0.75 : 1);
      arm(shoulder, hand);
    } else if (o.sow) {
      if (big) {
        const up = [0, -1, -2, -1][o.i];
        Object.assign(o, { busy: true, sit: false, tilt: 0, mouth: 'grin', farHand: [15, -39 + up] });
        rig(s, look, o);
        drawCarrot(s, 5, -45 + up, 9, o.lag);
        antLeg(s, look.skin, [6, -16], [21, -26], [18, -40 + up]);
        antLeg(s, look.skin, [4, -16], [-6, -28], [-4, -40 + up]);
        return;
      }
      if (kind === 'chick') { o.peck = o.sow.press ? 1 : 0.3; o.sit = false; rig(s, look, o); drawSeedling(s, 15, o.sow.press); return; }
      const hand = o.sow.hand;
      o.farHand = [hand[0] - 2, hand[1]];
      if (kind === 'whale') o.sit = false;
      rig(s, look, o);
      drawSeedling(s, (kind === 'whale' ? 22 : 20) * look.scale, o.sow.press);
      arm(shoulder, kind === 'whale' ? [14, -3] : [hand[0] + 1, hand[1]]);
    } else if (o.rod !== undefined) {
      const hand = lifted([11, -8 + (o.rod >> 1)]);
      Object.assign(o, { farHand: [hand[0] + 1, hand[1]], busy: true });
      if (kind === 'whale') o.arms = 'none';
      rig(s, look, o);
      drawRod(s, hand, RODS[kind], o.rod);
      arm(shoulder, hand);
    } else if (o.pull !== undefined) {
      const hand = big ? [20, -22 + o.pull] : kind === 'chick' ? [9, -11 + o.pull * 0.6] : [12, -14 + o.pull];
      Object.assign(o, { farHand: [hand[0], hand[1] - 3], busy: true });
      rig(s, look, o);
      s.late(p => { const [x, y] = s.at(...hand).map(Math.round); p.rect(x + 1, y - 10, 1, 15, C.wood[4]).rect(x + 1, y - 10, 1, 4, C.wood[5]).rect(x, y + 4, 3, 3, '#d6414a').set(x, y + 4, '#ff8a78'); });
      arm(shoulder, hand);
    } else if (o.pose === 'haul') {
      Object.assign(o, { busy: true, farHand: [16, -38] });
      rig(s, look, o);
      if (o.cargo === 'crop') drawCarrot(s, 4, -45, 9, o.lag);
      else drawLog(s, -44, 22, 5.4);
      antLeg(s, look.skin, [6, -16], [22, -26], [18, -39]);
    } else if (o.book !== undefined) {
      const hand = lifted([10, -8]);
      o.farHand = hand;
      rig(s, look, o);
      drawBook(s, hand[0] + 3, hand[1] - 4, o.book, look.cover, big ? 1.4 : 0.7);
      arm(shoulder, hand);
    } else if (o.quill !== undefined) {
      const hand = lifted([10, -8]);
      o.farHand = hand;
      rig(s, look, o);
      drawPaper(s, hand[0] + 1, hand[1] - 5, o.quill % 3, big ? 1.4 : 0.8);
      arm(shoulder, hand);
    } else if (o.offer !== undefined) {
      const hand = lifted([11, -8 + o.offer]);
      Object.assign(o, { farHand: [hand[0], hand[1] - 1], busy: true });
      rig(s, look, o);
      drawLetter(s, hand[0] + 3, hand[1] - 3, big ? 1.5 : 1);
      arm(shoulder, hand);
    } else if (o.bite !== undefined) treat(s, look, o, arm, shoulder);
    else if (o.pose === 'think' && kind !== 'whale' && kind !== 'chick') {
      const chin = big ? [18, -21] : [9, -12];
      o.busy = true;
      rig(s, look, o);
      arm(shoulder, chin);
    } else {
      rig(s, look, o);
      if (big || kind === 'whale' || kind === 'chick') return;
      const swing = o.phi === null ? 0 : -Math.cos(o.phi) * 2.4;
      if (o.cheer !== undefined) arm(shoulder, [9, -20 + o.i % 2 * 2]);
      else arm(shoulder, [6 + swing, -7.4 + (o.sit ? 2 : 0)]);
    }
  }

  function treat(s, look, o, arm, shoulder) {
    const { kind } = look, near = [0, 1, 2, 2, 2, 1][o.i];
    if (kind === 'panda') {
      const munch = o.i >= 2 && o.i <= 4;
      Object.assign(o, { mouth: munch ? 'chew' : 'smile', eyes: munch ? 'happy' : 'open', farHand: [9, -8] });
      panda(s, look, o);
      bamboo(s, 17 - near * 1.6, -4 - near, -122, 9 - (o.i > 3 ? 1.5 : 0));
      arm([2, -7], [14 - near * 1.6, -5 - near]);
    } else if (kind === 'dino' || kind === 'hatchling') {
      o.farHand = [9, -7];
      dino(s, look, o);
      const [x, y] = s.at(9, -6);
      s.p.line(x - 2, y + 1, x + 13, y - 4, C.wood[4]);
      s.p.rect(Math.round(x) + 12, Math.round(y) - 7, 4, 5, '#fff8ea').rect(Math.round(x) + 15, Math.round(y) - 7, 1, 5, '#e9c39a').rect(Math.round(x) + 12, Math.round(y) - 3, 4, 1, o.i > 2 ? '#c98a4c' : '#e9d3b4');
      arm([2, -9], [9, -6]);
    } else if (kind === 'ant') {
      o.mouth = near === 2 ? 'grin' : 'smile';
      ant(s, look, o);
    } else if (kind === 'whale') {
      o.arms = 'none';
      whale(s, look, o);
      mug(s, 15 - near, -9 - near * 0.8, o.i);
      s.limb(look.skin, [[7, -7], [14 - near, -7 - near * 0.8]], 2.3, 1.8);
    } else chick(s, look, o);
  }

  function bamboo(s, x, y, angle, len) {
    const { p } = s, [bx, by] = s.at(x, y), [d, m, l, h] = C.bamboo, ux = Math.cos(angle * RAD), uy = Math.sin(angle * RAD);
    for (let i = -7; i <= len; i += 0.5) for (let w = -1; w <= 1; w += 0.5) p.set(bx + ux * i - uy * w, by + uy * i + ux * w, Math.abs((i + 7) % 5) < 0.5 ? d : w < 0 ? h : w > 0.5 ? m : l);
    const [lx, ly] = [bx + ux * -4, by + uy * -4];
    p.line(lx - 1, ly, lx - 5, ly - 2, m).line(lx - 1, ly - 1, lx - 4, ly - 3, l);
    const [tx, ty] = [bx + ux * len, by + uy * len];
    p.line(tx + 1, ty + 2, tx + 5, ty, m).line(tx + 1, ty + 1, tx + 4, ty - 1, l);
  }

  function mug(s, x, y, i) {
    const { p } = s, at = s.at(x, y), px = Math.round(at[0]), py = Math.round(at[1]);
    p.rect(px, py - 4, 7, 8, C.wood[3]).rect(px, py - 4, 2, 8, C.wood[4]).rect(px + 5, py - 4, 2, 8, C.wood[2]).rect(px, py - 2, 7, 1, C.metal[2]).rect(px, py + 2, 7, 1, C.metal[2]);
    p.rect(px + 7, py - 2, 2, 1, C.wood[2]).rect(px + 8, py - 2, 1, 4, C.wood[2]).rect(px + 7, py + 1, 2, 1, C.wood[2]);
    p.rect(px - 1, py - 6, 9, 2, '#fffaf0').rect(px + 1, py - 7, 3, 1, '#ffffff').rect(px + 5, py - 7 + (i % 2), 2, 1, '#ffffff').rect(px - 1, py - 4, 2, 1 + (i % 3), '#fffaf0');
  }

  function whaleSpray(s, o) {
    s.late(p => {
      const [x0, y0] = s.at(3, -21).map(Math.round), on = o.can.pour;
      const colors = ['#e9fbff', '#a5e3f2', '#6fc2ea', '#4a9fdc'];
      if (!on) {
        const h = o.i === 2 ? 2 : 4;
        p.rect(x0, y0 - h, 2, h + 1, colors[1]).rect(x0 - 1, y0 - h - 1, 4, 1, colors[0]);
        return;
      }
      for (let lane = 0; lane < 3; lane++) for (let k = 0; k < 26; k++) {
        const t = k / 25, x = x0 + t * (24 + lane * 3), y = y0 - Math.sin(t * Math.PI * 0.86) * (15 - lane * 2) + t * t * (FEET - y0 - 4);
        if (y > FEET || (k + lane * 2 + o.i * 2) % 5 === 4) continue;
        p.rect(Math.round(x), Math.round(y), lane === 1 ? 2 : 1, 2, colors[(k + lane + o.i) % 4]);
      }
      for (let k = 0; k < 6; k++) p.set(x0 + 18 + k * 3 + o.i, FEET - (k + o.i) % 3, colors[k % 3]);
    });
  }

  function frontWork(s, look, o) {
    const { kind, scale } = look, rig = RIGS[kind], big = kind === 'ant', back = o.view === 'up';
    const spread = { dino: 9, hatchling: 9, panda: 8.4, ant: 13, whale: 11, chick: 7 }[kind], waist = { dino: -7, hatchling: -7, panda: -5, ant: -13, whale: -6, chick: -5 }[kind];
    if (o.cheer !== undefined) {
      const f = [0, 2, 3, 1][o.i], top = { dino: -20, hatchling: -20, panda: -17, ant: -27, whale: -14, chick: -12 }[kind];
      o.hands = [[-spread - 3 - (o.i % 2), top - f], [spread + 3 + (o.i % 2), top - (3 - f)]];
      if (kind === 'chick' || kind === 'whale') o.hands = kind === 'whale' ? [[-17, -17 - f], [17, -17 - (3 - f)]] : null;
      rig(s, look, o);
    } else if (o.book !== undefined && !back) {
      const y = waist + (big ? 1 : 2);
      o.hands = [[-spread + 1, y + 2], [spread - 1, y + 2]];
      rig(s, look, o);
      drawBook(s, 0, y - (big ? 3 : kind === 'chick' ? 0 : 1), o.book, look.cover, big ? 1.4 : kind === 'chick' || kind === 'hatchling' ? 0.72 : 1);
      if (kind !== 'chick') for (const d of [-1, 1]) hand(s, look, d * (big ? 11 : kind === 'hatchling' ? 8 : 8.4), y + 3);
    } else if (o.offer !== undefined && !back) {
      const y = waist + o.offer;
      o.hands = [[-5, y], [5, y]];
      rig(s, look, o);
      drawLetter(s, 0, y - 1, big ? 1.5 : 1);
      if (kind !== 'chick') for (const d of [-1, 1]) hand(s, look, d * (big ? 9 : 6), y + 1);
    } else if (o.quill !== undefined && !back) {
      const y = waist, k = o.quill % 3;
      o.hands = [[-spread + 3, y + 2], [spread - 2 - k * 0.6, y + 1]];
      if (big) o.busy = true;
      rig(s, look, o);
      drawPaper(s, big ? -7 : -5, y - (big ? 3 : 2), k, big ? 1.5 : kind === 'chick' || kind === 'hatchling' ? 0.75 : 1);
      hand(s, look, big ? -8 : -5.4, y + 3);
    } else if (o.rod !== undefined) {
      if (back) {
        const [tx, ty] = rodTip(look, 'up', o.i);
        s.p.line(AX + 2, FEET + Math.round(waist * scale), AX + tx, FEET + ty, C.wood[3]);
        rig(s, look, o);
        return;
      }
      o.hands = [[-3, waist + 1], [4, waist]];
      rig(s, look, o);
      const [x, y] = s.at(2, waist - 1), dip = o.rod >> 1;
      s.p.line(x + 3, y - 1, AX + 2, FEET + 1 + dip, C.wood[3], 2).line(x + 4, y - 1, AX + 3, FEET + 1 + dip, C.wood[1]);
      hand(s, look, 4, waist);
    } else if (o.bite !== undefined && !back) {
      const near = [0, 1, 2, 2, 2, 1][o.i], munch = o.i >= 2 && o.i <= 4;
      if (kind === 'panda') {
        Object.assign(o, { mouth: munch ? 'chew' : 'smile', eyes: munch ? 'happy' : 'open', hands: [[-8, -3], [9.4 - near, -3 - near * 0.8]] });
        rig(s, look, o);
        bamboo(s, 9 - near * 1.2, -4 - near, -146, 9 - (o.i > 3 ? 1.5 : 0));
        hand(s, look, 9 - near * 1.2, -4 - near);
      } else if (kind === 'whale') {
        o.hands = [[-15, -6 - o.lag * 2], [13, -7 - near]];
        rig(s, look, o);
        mug(s, 11 - near * 0.5, -8 - near, o.i);
        hand(s, look, 12, -6 - near);
      } else {
        if (kind !== 'chick') o.hands = kind === 'ant' ? null : [[-5 + near * 0.4, -5], [5 - near * 0.4, -5]];
        rig(s, look, o);
      }
    } else if (o.pose === 'think' && !back) {
      if (kind === 'dino' || kind === 'hatchling') o.hands = [[-9, -7.5], [5, -12.4]];
      if (kind === 'panda') o.hands = [[-8, -5], [4.6, -10.4]];
      if (big) o.hands = [[-10, -10], [6, -19]];
      const over = o.hands;
      rig(s, look, o);
      if (over && !big) s.limb(kind === 'panda' ? DARK : look.skin, [[7, kind === 'panda' ? -8 : -10], over[1]], 2, 1.8);
    } else if (o.pose === 'haul') {
      o.hands = [[-13, -38], [13, -38]];
      o.cheer = 0;
      o.busy = true;
      if (back) { drawCargo(s, o); antHands(s, look); rig(s, look, { ...o, hands: null }); }
      else { rig(s, look, { ...o, cheer: undefined, hands: null }); drawCargo(s, o); antHands(s, look); }
    } else if (o.sob !== undefined && !back && kind !== 'ant' && kind !== 'chick' && kind !== 'whale') {
      o.hands = kind === 'panda' ? [[-9, -14], [9, -14]] : [[-6, -5], [6, -5]];
      if (kind === 'panda') { o.cheer = 0; rig(s, look, o); } else rig(s, look, o);
    } else rig(s, look, o);
  }

  function drawCargo(s, o) {
    if (o.cargo === 'crop') drawCarrot(s, 3, -47, 9, o.lag);
    else drawLog(s, -46, 22, 5.4);
  }

  function antHands(s, look) {
    for (const d of [-1, 1]) antLeg(s, look.skin, [d * 5, -16], [d * 17, -28], [d * 13 - (d < 0 ? 0.8 : 0), -41]);
  }

  function hand(s, look, x, y) {
    if (look.kind === 'ant') s.blob([look.skin[0], look.skin[1], look.skin[2], look.skin[2]], [[x, y, 2, 1.7]]);
    else s.blob(look.kind === 'panda' ? DARK : look.skin, [[x, y, look.kind === 'chick' ? 1.6 : 2]]);
  }

  const HELPER = /\bhelper\b/i;

  const CREATURE_OF = { claude: 'dino', hermes: 'panda', opencode: 'whale', antigravity: 'ant', other: 'chick' };

  function lookOf(agent) {
    const harness = F.HARNESS[agent.harness] ? agent.harness : 'other', cloth = F.HARNESS[harness].ramp;
    const pick = (list, salt) => list[F.hash(agent.id + salt) % list.length];
    const cover = pick([['#7c2338', '#c93a4c', '#f06a66'], ['#25336e', '#3a5fbd', '#7ba4f0'], ['#2c6b4b', '#49a35c', '#8ed376'], ['#4a357f', '#7b5abb', '#b193ee']], 'book');
    const base = { cloth, cover, scale: 1 }, creature = CREATURE_OF[harness];
    if (creature === 'panda') return { ...base, kind: 'panda', scarf: SCARVES[F.hash(agent.name.toLowerCase() + 'scarf') % SCARVES.length] };
    if (creature === 'ant') return { ...base, kind: 'ant', scale: HELPER.test(agent.name) ? 0.72 : 1, skin: Object.assign([...pick(ANT, 'shade')], { boots: pick(BOOTS, 'boots') }), hat: pick(['helmet', 'leaf', 'none'], 'hat') };
    if (creature === 'whale') return { ...base, kind: 'whale', scale: HELPER.test(agent.name) ? 0.8 : pick([0.88, 0.94, 1], 'size'), skin: pick(WHALE, 'shade'), hat: pick(['tie', 'sailor', null, null], 'hat') };
    if (creature === 'chick') return { ...base, kind: 'chick', skin: pick(CHICK, 'shade') };
    const helper = HELPER.test(agent.name);
    return { ...base, kind: helper ? 'hatchling' : 'dino', scale: helper ? 0.74 : 1, skin: pick(DINO, 'shade'), plates: pick(PLATES, 'plates'),
      spots: F.hash(agent.id + 'spots') % 2 === 0, shell: helper && F.hash(agent.id + 'shell') % 3 < 2 ? 'cap' : 'none' };
  }

  const CREATURES = {
    dino: { w: 30, sideW: 40, h: 29, asleepH: 27, floats: 0, front: 15, strike: [23, -1], radius: [12, 7], shade: [22, 7], field: ['hoe', 'plant', 'hoe', 'water'] },
    hatchling: { w: 22, sideW: 30, h: 22, asleepH: 18, floats: 0, front: 12, strike: [18, -1], radius: [9.5, 6], shade: [16, 5], field: ['plant', 'hoe', 'water'] },
    panda: { w: 24, sideW: 30, h: 25, asleepH: 25, floats: 0, front: 12, strike: [22, -1], radius: [10, 6.5], shade: [18, 6], field: ['hoe', 'water', 'plant'] },
    ant: { w: 48, sideW: 60, h: 44, asleepH: 28, floats: 0, front: 22, strike: [38, -2], radius: [18, 9], shade: [42, 10], field: ['plant', 'hoe'] },
    whale: { w: 38, sideW: 56, h: 34, asleepH: 33, floats: 4, front: 16, strike: [30, -2], radius: [14, 7.5], shade: [24, 6], field: ['water'] },
    chick: { w: 20, sideW: 24, h: 19, asleepH: 21, floats: 0, front: 10, strike: [18, -1], radius: [8, 5.5], shade: [13, 5], field: ['plant', 'hoe'] }
  };
  const FARMER_REACH = 17;

  function castShadow(w, h) {
    const c = F.makeCanvas(w, h), g = c.getContext('2d');
    g.fillStyle = 'rgba(38,30,78,0.34)';
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5 - h / 2) / (h / 2), half = Math.round(w / 2 * Math.sqrt(1 - v * v * 0.86));
      g.fillRect((w >> 1) - half, y, half * 2, 1);
    }
    return c;
  }

  const bodies = new Map();
  function bodyFor({ kind, scale }) {
    const key = kind + scale;
    if (bodies.has(key)) return bodies.get(key);
    const k = kind === 'hatchling' ? 1 : scale, body = { foot: [AX, FEET] };
    for (const [name, value] of Object.entries(CREATURES[kind])) body[name] = typeof value === 'number' ? Math.round(value * k) : name === 'field' ? value : value.map(v => Math.round(v * k * 2) / 2);
    body.shadow = castShadow(...body.shade.map(Math.round));
    body.stepBack = Math.max(0, Math.round(body.strike[0]) - FARMER_REACH);
    bodies.set(key, body);
    return body;
  }

  function render(look, pose, view, index, blink, cargo) {
    const o = motion(pose, index, view), s = new Sculpt(look.scale);
    s.phase = index;
    if (blink && (o.eyes === 'open' || o.eyes === 'up')) o.eyes = 'shut';
    o.cargo = cargo;
    applyMotion(s, o);
    if (view === 'side') sideWork(s, look, o);
    else frontWork(s, look, o);
    return s.finish();
  }

  const POSE_FRAMES = {
    walk: [90, 90, 90, 90, 90, 90, 90, 90], stand: [620, 170, 620, 170], hoe: [200, 200, 80, 130, 400], axe: [190, 190, 80, 130, 370], pick: [180, 180, 80, 130, 330],
    water: [260, 260, 420, 260], plant: [420, 260, 420, 260], fish: [700, 260, 700, 260], sit: [700, 240, 260, 260, 260, 480], read: [1500, 1100, 1500, 260],
    write: [170, 170, 170, 320], wave: [130, 130, 130, 130], ring: [240, 120, 240, 160], offer: [420, 160, 420, 160], sad: [520, 260, 520, 260], sleep: [1000, 420, 1000, 420]
  };
  const POSE_LENGTH = {};
  for (const k in POSE_FRAMES) POSE_LENGTH[k] = POSE_FRAMES[k].reduce((a, b) => a + b, 0);

  function frameIndex(pose, ms) {
    const list = POSE_FRAMES[pose] || POSE_FRAMES.stand;
    let t = ms % (POSE_LENGTH[pose] || POSE_LENGTH.stand);
    for (let i = 0; i < list.length; i++) {
      if (t < list[i]) return i;
      t -= list[i];
    }
    return 0;
  }

  const frames = new Map();
  let deadline = Infinity;
  const renderUntil = time => { deadline = time; };

  class Wardrobe {
    constructor(agent) {
      this.look = lookOf(agent);
      this.body = bodyFor(this.look);
      this.key = JSON.stringify([this.look, this.look.skin?.boots]);
      this.offset = [0, 0];
      this.phase = F.hash(agent.id + 'sway') % 5000;
    }
    heightOf(pose) { return pose === 'sleep' || (pose === 'sad' && this.look.kind === 'ant') ? this.body.asleepH : this.body.h; }
    widthOf(dir) { return dir === 'left' || dir === 'right' ? this.body.sideW : this.body.w; }
    sway(pose, clock) {
      const tipsy = this.look.kind === 'whale' && pose === 'walk';
      this.offset[0] = tipsy ? Math.round(Math.sin((clock + this.phase) / 610) * 4) : 0;
      this.offset[1] = tipsy ? Math.round(Math.sin((clock + this.phase) / 430) * 2) : 0;
      return this.offset;
    }
    get(pose, dir, index, blink, activity) {
      const view = dir === 'left' || dir === 'right' ? 'side' : dir, { kind } = this.look;
      let drawn = pose, cargo = '';
      if (pose === 'stand' && activity === 'thinking') drawn = 'think';
      if (pose === 'walk' && kind === 'ant' && (activity === 'running' || activity === 'coding')) { drawn = 'haul'; cargo = activity === 'coding' ? 'crop' : 'log'; }
      const key = `${this.key}|${drawn}${cargo}|${dir}|${index}|${blink ? 1 : 0}`;
      let img = frames.get(key);
      if (img) return this.shown = img;
      if (this.shown && performance.now() > deadline) return this.shown;
      if (frames.size >= CACHE_LIMIT) frames.delete(frames.keys().next().value);
      img = render(this.look, drawn, view, index, blink, cargo).canvas(dir === 'left');
      frames.set(key, img);
      return this.shown = img;
    }
  }

  const TINY = [['......k.k', '.ll...ll.', 'kkkkkkkkk', '.kk.k.kk.', '..k..k..k'], ['......k.k', '.ll...ll.', 'kkkkkkkkk', '.kk.k.kk.', '.k..k..k.']];
  const quiet = { ants: null, whale: null, spot: { x: 0, y: 0, left: false } };

  function tinyAnt(step, cargo, flip) {
    const p = new Pix(13, 14);
    p.art(2, 8, TINY[step], { k: '#174a56', l: '#41c4a4' }, flip);
    if (cargo === 1) p.ellipse(6, 5, 4.4, 2.2, '#82b553').rect(3, 4, 5, 1, '#d3ec86').rect(5, 5, 4, 1, '#4d8a4c').outline(INK);
    if (cargo === 2) p.rect(4, 3, 5, 5, '#ffdc78').rect(4, 3, 5, 1, '#fff3bd').rect(8, 4, 1, 4, '#eaa93c').set(5, 5, '#eaa93c').outline(INK);
    if (cargo === 3) p.rect(1, 5, 11, 3, C.wood[2]).rect(1, 5, 11, 1, C.wood[3]).rect(11, 5, 1, 3, C.wood[5]).outline(INK);
    return p.canvas();
  }

  function pondWhale(index) {
    const s = new Sculpt(1), breathe = [0, 1, 2, 1][index], y = -9 - breathe * 0.5, r = WHALE[0];
    flukes(s, r, 17, -8 + (index >> 1), 16);
    s.blob(r, [[0, y, 13, 9]]);
    gloss(s, -7, y - 6, 5, '#d8eeff');
    s.art(-6, y, ['k...k', '.kkk.'], { k: INK }).art(5, y, ['k...k', '.kkk.'], { k: INK });
    s.dot(-11, y + 2, BLUSH, 4, 2).dot(7, y + 2, BLUSH, 4, 2);
    s.art(-0.5, y + 2, ['k..k', '.kk.'], { k: INK });
    nightcap(s, -2, y - 7, 12, ['#8c2436', '#d6414a', '#f27a6e', '#ffb9a2'], breathe * 0.5);
    for (let row = FEET - 4; row < H; row++) for (let x = 0; x < W; x++) s.p.clear(x, row);
    s.late(p => {
      for (let x = -15; x <= 15; x++) if (p.has(AX + x, FEET - 5)) p.set(AX + x, FEET - 5, '#a5e3de').set(AX + x, FEET - 4, (x + index) % 5 ? '#5cb2cf' : '#eefcf3');
      p.rect(AX - 18 - (index >> 1), FEET - 4, 4, 1, '#a5e3de').rect(AX + 15 + (index >> 1), FEET - 4, 4, 1, '#a5e3de');
    });
    noseBubble(s, 2, y + 1, breathe);
    return s.finish().canvas();
  }

  function pointOn(route, distance, out) {
    let left = distance;
    for (let i = 1; i < route.length; i++) {
      const [ax, ay] = route[i - 1], [bx, by] = route[i], d = Math.hypot(bx - ax, by - ay);
      if (left <= d) {
        out.x = ax + (bx - ax) * left / d;
        out.y = ay + (by - ay) * left / d;
        out.left = bx < ax;
        return true;
      }
      left -= d;
    }
    return false;
  }

  const routeLength = route => route.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - route[i - 1][0], p[1] - route[i - 1][1]) : 0, 0);

  function drawPondWhale(g, clock, x, y) {
    quiet.whale = quiet.whale || [0, 1, 2, 3].map(pondWhale);
    g.drawImage(quiet.whale[Math.floor(clock / 700) % 4], Math.round(x) - AX, Math.round(y) - FEET + 4);
  }

  const TRAIL = [[64, 114], [218, 114], [218, 190], [146, 197], [92, 197]];
  function drawTinyAnts(g, clock, route = TRAIL, count = 9) {
    quiet.ants = quiet.ants || [0, 1].map(step => [0, 1, 2, 3].map(cargo => [false, true].map(flip => tinyAnt(step, cargo, flip))));
    const lap = routeLength(route) + count * 14 + 60, head = (clock / 1000 * 7) % lap;
    for (let i = 0; i < count; i++) {
      if (head < i * 14 || !pointOn(route, head - i * 14, quiet.spot)) continue;
      const step = Math.floor(clock / 140 + i) % 2, cargo = [0, 1, 0, 2, 1, 0, 3, 1, 0][i % 9];
      g.drawImage(quiet.ants[step][cargo][quiet.spot.left ? 1 : 0], Math.round(quiet.spot.x) - 6, Math.round(quiet.spot.y) - 12);
    }
  }

  Object.assign(F, { drawPondWhale, drawTinyAnts, Wardrobe, renderUntil, frameIndex, POSE_LENGTH, POSE_FRAMES, CREATURES, bodyFor, rodTip, CHAR: { AX, FEET, SIZE: W, W, H } });
})(window.Farm);
