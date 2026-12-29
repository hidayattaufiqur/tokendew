(function (F) {
  'use strict';

  const { noise, bayer, makeCanvas } = F;

  const LIGHT_KEYS = [
    [0, [74, 88, 158], 1], [4.6, [74, 88, 158], 1], [5.6, [150, 122, 178], 0.7], [6.5, [246, 190, 162], 0.25], [7.8, [255, 246, 226], 0], [9, [255, 255, 255], 0],
    [15.6, [255, 255, 255], 0], [16.8, [255, 238, 206], 0], [17.8, [255, 200, 164], 0.25], [18.7, [198, 136, 170], 0.6], [19.7, [112, 104, 172], 0.9], [20.8, [74, 88, 158], 1], [24, [74, 88, 158], 1]
  ];

  function lightAt(hour) {
    const h = ((hour % 24) + 24) % 24;
    const i = LIGHT_KEYS.findIndex(k => k[0] > h);
    const [h0, c0, n0] = LIGHT_KEYS[i - 1], [h1, c1, n1] = LIGHT_KEYS[i], t = (h - h0) / (h1 - h0);
    return { color: c0.map((v, k) => Math.round(v + (c1[k] - v) * t)), night: n0 + (n1 - n0) * t };
  }

  function partOfDay(hour) {
    if (hour >= 5 && hour < 7.5) return 'dawn';
    if (hour >= 7.5 && hour < 16.8) return 'day';
    if (hour >= 16.8 && hour < 19.7) return 'dusk';
    return 'night';
  }

  function weatherAt(date, hour, season) {
    const block = Math.floor(hour / 2), roll = F.cell(date.getFullYear() * 400 + date.getMonth() * 31 + date.getDate(), block, 5);
    if (season === 'winter') return roll < 0.45 ? 'snow' : 'clear';
    if (roll < 0.2) return 'rain';
    if (season === 'spring') return roll < 0.75 ? 'petals' : 'clear';
    if (season === 'autumn') return roll < 0.85 ? 'leaves' : 'clear';
    return 'clear';
  }

  const GLOW = { warm: [255, 186, 104], fire: [255, 150, 74], cool: [120, 220, 235], alarm: [255, 224, 110], person: [214, 178, 140] };

  function glowSprite(radius, kind) {
    const size = radius * 2 + 1, c = makeCanvas(size, Math.round(size * 0.86)), g = c.getContext('2d'), img = g.createImageData(c.width, c.height);
    const [r, gr, b] = GLOW[kind], ry = c.height / 2;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < size; x++) {
      const d = Math.hypot((x - radius) / radius, (y - ry) / ry);
      if (d > 1) continue;
      const level = Math.floor((1 - d) * 6 + bayer(x, y) * 0.9) / 6, i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = gr;
      img.data[i + 2] = b;
      img.data[i + 3] = Math.min(235, level * 250);
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  const glows = new Map();
  function glow(radius, kind) {
    const key = radius + kind;
    if (!glows.has(key)) glows.set(key, glowSprite(radius, kind));
    return glows.get(key);
  }

  function puff(w, h, seed, color, dense) {
    const c = makeCanvas(w, h), g = c.getContext('2d');
    g.fillStyle = color;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const nx = (x / w - 0.5) * 2, ny = (y / h - 0.5) * 2;
      const inside = 1 - nx * nx - ny * ny, v = inside + (noise(x / 9, y / 6, seed) - 0.5) * 1.1 * Math.min(1, Math.max(0, inside) * 3);
      if (v > (dense ? 0.3 : 0.2 + bayer(x, y) * 0.55)) g.fillRect(x, y, 1, 1);
    }
    return c;
  }

  const cloudShadows = [puff(150, 70, 3, '#1c2550', true), puff(110, 54, 8, '#1c2550', true), puff(180, 80, 12, '#1c2550', true)];
  const fogs = [puff(90, 34, 21, '#dfe8f5', false), puff(70, 28, 25, '#c6d3ea', false), puff(110, 40, 29, '#dfe8f5', false)];

  function drawCloudShadows(g, view, clock, strength) {
    g.globalAlpha = 0.11 * strength;
    const span = view.w + 420;
    cloudShadows.forEach((img, i) => {
      const x = view.x0 - 200 + ((clock / 1000 * (5 + i) + i * 260) % span), y = view.y0 + 20 + i * 105 % view.h;
      g.drawImage(img, Math.round(x), Math.round(y));
    });
    g.globalAlpha = 1;
  }

  function drawFog(g, clock) {
    const { ISLAND: I, BRIDGE: B } = F;
    const places = [[B.x0 + 46, B.y - 22], [B.x0 + 40, B.y + 30], [I.x - 60, I.y - 70], [I.x - 40, I.y + 20], [I.x, I.y - 20], [I.x - 30, I.y + 70], [I.x + 20, I.y + 50]];
    places.forEach(([x, y], i) => {
      const drift = Math.sin(clock / (5200 + i * 700) + i * 2) * 16, img = fogs[i % 3];
      g.globalAlpha = 0.5 + 0.18 * Math.sin(clock / 3100 + i);
      g.drawImage(img, Math.round(x + drift - img.width / 2), Math.round(y - img.height / 2));
    });
    g.globalAlpha = 1;
  }

  function drawWeather(g, view, kind, clock, season) {
    if (kind === 'clear') return;
    const { x0, y0, w, h } = view, area = Math.round(w * h / 179200 * 100);
    if (kind === 'rain') {
      g.fillStyle = '#d3ecfa';
      for (let i = 0; i < area * 1.7; i++) {
        const speed = 190 + (i % 5) * 18, t = clock / 1000 * speed + i * 97.3, y = t % (h + 20), x = (i * 53.7 + Math.floor(t / (h + 20)) * 31 - y * 0.18 + w * 4) % w;
        g.globalAlpha = 0.42 + (i % 3) * 0.16;
        g.fillRect(Math.round(x0 + x), Math.round(y0 + y - 10), 1, 5);
        g.fillRect(Math.round(x0 + x - 1), Math.round(y0 + y - 5), 1, 4);
      }
      g.globalAlpha = 0.6;
      for (let i = 0; i < area / 3; i++) {
        const t = (clock / 420 + i * 0.37) % 1, n = Math.floor(clock / 420 + i * 0.37), x = F.cell(n, i, 3) * w, y = F.cell(i, n, 4) * h;
        g.fillRect(Math.round(x0 + x - t * 3), Math.round(y0 + y), 1, 1);
        g.fillRect(Math.round(x0 + x + t * 3), Math.round(y0 + y), 1, 1);
      }
      g.globalAlpha = 1;
      return;
    }
    const palette = kind === 'snow' ? ['#ffffff', '#e6effa', '#ffffff'] : kind === 'petals' ? F.SEASONS.spring.accent.slice(2) : F.SEASONS.autumn.leaf.slice(1);
    const count = kind === 'snow' ? area : Math.round(area * 0.16);
    for (let i = 0; i < count; i++) {
      const speed = kind === 'snow' ? 14 + (i % 4) * 5 : 11 + (i % 3) * 4, t = clock / 1000 * speed + i * 61.7;
      const y = t % (h + 12), x = (i * 47.9 + t * 0.35 + Math.sin(clock / 1300 + i) * 7 + w * 2) % w;
      g.fillStyle = palette[i % palette.length];
      const big = i % 4 === 0, flutter = Math.sin(clock / 260 + i) > 0;
      if (kind === 'snow') g.fillRect(Math.round(x0 + x), Math.round(y0 + y - 6), big ? 2 : 1, big ? 2 : 1);
      else g.fillRect(Math.round(x0 + x), Math.round(y0 + y - 6), flutter ? 3 : 2, flutter ? 1 : 2);
    }
  }

  function drawFireflies(g, view, clock, night) {
    if (night < 0.55) return;
    for (let i = 0; i < 16; i++) {
      const bx = F.cell(i, 1, 9) * 240, by = 100 + F.cell(i, 2, 9) * 150;
      const x = bx + Math.sin(clock / (2100 + i * 90) + i) * 14, y = by + Math.cos(clock / (1700 + i * 70) + i * 2) * 9;
      const shine = Math.sin(clock / 700 + i * 1.7);
      if (shine < -0.1) continue;
      g.globalAlpha = Math.min(1, shine + 0.4) * night;
      g.fillStyle = '#eaff9a';
      g.fillRect(Math.round(x), Math.round(y), 1, 1);
      g.globalAlpha *= 0.3;
      g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
    }
    g.globalAlpha = 1;
  }

  function drawMoonPath(g, clock, night) {
    if (night < 0.6) return;
    const cx = 277, cy = 34;
    g.fillStyle = '#f8f0c8';
    for (let j = -6; j <= 6; j++) {
      const half = Math.round(Math.sqrt(42 - j * j)), sway = Math.round(Math.sin(clock / 700 + j * 0.9) * (j > 1 ? 1.4 : 0.5));
      g.globalAlpha = (j > 3 && j % 2 ? 0.35 : 0.82) * night;
      g.fillRect(cx - half + sway, cy + j, half * 2, 1);
    }
    for (let i = 0; i < 9; i++) {
      const wobble = Math.sin(clock / 620 + i * 1.3), half = Math.max(1, 5.5 - i * 0.45 + wobble * 1.6);
      g.globalAlpha = (0.55 - i * 0.045) * night;
      g.fillRect(Math.round(cx - half + wobble * 2), cy + 10 + i * 4, Math.round(half * 2), 1);
    }
    g.fillStyle = '#d9cfae';
    g.globalAlpha = 0.6 * night;
    g.fillRect(cx - 3, cy - 3, 2, 2);
    g.fillRect(cx + 1, cy, 3, 2);
    g.globalAlpha = 1;
  }

  Object.assign(F, { sky: { lightAt, partOfDay, weatherAt, glow, drawCloudShadows, drawFog, drawWeather, drawFireflies, drawMoonPath } });
})(window.Farm);
