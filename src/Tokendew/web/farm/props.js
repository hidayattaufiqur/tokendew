(function (F) {
  'use strict';

  const { Pix, C, INK, mix, noise, cell } = F;

  function foliage(p, blobs, ramp, seed, { snow = false, fruit = null } = {}) {
    for (const [cx, cy, r] of blobs) {
      for (let y = Math.floor(cy - r); y <= cy + r; y++) {
        for (let x = Math.floor(cx - r); x <= cx + r; x++) {
          const nx = (x - cx) / r, ny = (y - cy) / r, d = nx * nx + ny * ny;
          const ragged = noise(x * 0.55, y * 0.55, seed) * 0.34;
          if (d + ragged > 1.12) continue;
          const clump = noise(x * 0.42 + 9, y * 0.5, seed + 3) - 0.5;
          const light = -nx * 0.42 - ny * 0.72 + clump * 0.95;
          let tone = light > 0.74 ? 4 : light > 0.3 ? 3 : light > -0.18 ? 2 : light > -0.62 ? 1 : 0;
          if (d > 0.86 && ny > 0.2) tone = 0;
          p.set(x, y, snow && ny < -0.02 + clump * 0.8 && light > 0.12 ? C.snow[light > 0.5 ? 3 : light > 0.28 ? 2 : 1] : ramp[tone]);
        }
      }
    }
    if (fruit) blobs.forEach(([cx, cy, r], i) => {
      for (let k = 0; k < 3; k++) {
        const x = cx + (cell(i, k, seed) - 0.5) * r * 1.3, y = cy + (cell(k, i, seed + 1) - 0.4) * r * 1.2;
        p.set(x, y, fruit[1]).set(x + 1, y, fruit[0]).set(x, y + 1, fruit[0]);
      }
    });
  }

  function trunk(p, x, top, base, w) {
    for (let y = top; y <= base; y++) {
      const flare = y > base - 3 ? y - base + 3 : 0;
      for (let i = -flare; i < w + flare; i++) p.set(x + i, y, i < w * 0.3 ? C.wood[3] : i < w * 0.65 ? C.wood[2] : C.wood[1]);
      if (cell(x, y, 4) > 0.7) p.set(x + (y % w), y, C.wood[0]);
    }
  }

  function roundTree(season, seed, blossom) {
    const p = new Pix(62, 58), s = F.SEASONS[season], ramp = blossom ? s.accent : s.leaf;
    const j = k => (cell(seed, k, 7) - 0.5) * 3;
    trunk(p, 28, 36, 53, 6);
    p.line(30, 40, 22, 33, C.wood[1], 2).line(31, 40, 40, 32, C.wood[1], 2);
    if (season === 'winter') bareCrown(p, seed);
    else foliage(p, [[31, 31, 12], [20 + j(1), 28 + j(2), 10], [42 + j(3), 28 + j(4), 10], [23 + j(5), 18 + j(6), 10], [38 + j(7), 17 + j(8), 11], [31, 24 + j(9), 12], [30, 13, 9]],
      ramp, seed, { fruit: season === 'summer' && seed % 3 === 0 ? ['#d8413f', '#ff9a7a'] : null });
    return p.outline(INK).sprite(31, 53);
  }

  function bareCrown(p, seed) {
    const r = F.rng(seed + 5);
    const grow = (x, y, angle, len, w) => {
      const x1 = x + Math.cos(angle) * len, y1 = y + Math.sin(angle) * len;
      p.line(x, y, x1, y1, w > 2 ? C.wood[2] : C.wood[1], w);
      const n = Math.ceil(len);
      for (let i = 0; i <= n; i++) if (r() > 0.18) p.set(x + (x1 - x) * i / n, y + (y1 - y) * i / n - 1, C.snow[r() > 0.4 ? 3 : 2]);
      if (len < 5) return;
      grow(x1, y1, angle - 0.35 - r() * 0.35, len * 0.72, Math.max(1, w - 1));
      grow(x1, y1, angle + 0.35 + r() * 0.35, len * 0.72, Math.max(1, w - 1));
    };
    grow(30, 38, -1.57, 10, 4);
    grow(30, 40, -2.4, 9, 2);
    grow(32, 40, -0.75, 9, 2);
  }

  function pine(season, seed) {
    const p = new Pix(36, 60), ramp = season === 'autumn' ? F.SEASONS.summer.leaf : F.SEASONS[season].leaf;
    const snow = season === 'winter';
    trunk(p, 16, 44, 55, 5);
    const tiers = [[48, 15, 17], [37, 12.5, 15], [27, 10, 13], [18, 7, 13]];
    for (const [base, half, height] of tiers) {
      for (let y = base - height; y <= base + 1; y++) {
        const t = (y - base + height) / height, w = half * Math.pow(t, 0.85);
        for (let x = Math.floor(18 - w); x <= 18 + w; x++) {
          const edge = Math.abs(x - 18) / (w + 0.01), tooth = ((x + seed) % 4 < 2 ? 0 : 1.6);
          if (y > base - 1.6 + tooth - edge * 1.5) continue;
          const light = 0.55 - t * 0.7 - (x - 18) / half * 0.5 + (noise(x * 0.6, y * 0.6, seed) - 0.5) * 0.9;
          const tone = light > 0.62 ? 4 : light > 0.28 ? 3 : light > -0.08 ? 2 : light > -0.5 ? 1 : 0;
          const frosted = snow && (x - 18) / half < 0.55 && light > -0.02;
          p.set(x, y, frosted ? C.snow[light > 0.4 ? 3 : light > 0.12 ? 2 : 1] : ramp[tone]);
        }
      }
    }
    return p.outline(INK).sprite(18, 55);
  }

  function bush(season, seed, berries) {
    const p = new Pix(28, 20), s = F.SEASONS[season];
    foliage(p, [[14, 12, 6.5], [8, 12, 5.5], [20, 12, 5.5], [14, 8, 6]], season === 'winter' ? F.SEASONS.winter.leaf : s.leaf, seed,
      { snow: season === 'winter', fruit: berries ? [s.flowers[seed % 4], '#ffffff'] : null });
    return p.outline(INK).sprite(14, 17);
  }

  function bamboo(season, seed) {
    const p = new Pix(52, 62), snow = season === 'winter', r = F.rng(seed);
    const stalks = [[15, 14], [21, 5], [27, 10], [33, 3], [38, 15]].map(([x, top], i) => [x + r() * 2, top + r() * 5, (i - 2) * 0.7]);
    for (const [x, top, lean] of stalks) {
      for (let y = 57; y >= top; y--) {
        const bx = Math.round(x + lean * (57 - y) / 20), node = (y + Math.round(x)) % 8 === 0;
        p.set(bx, y, node ? C.bamboo[0] : C.bamboo[3]).set(bx + 1, y, node ? C.bamboo[0] : C.bamboo[2]).set(bx + 2, y, node ? C.bamboo[0] : C.bamboo[1]);
      }
    }
    for (const [x, top, lean] of stalks) for (let k = 0; k < 7; k++) {
      const y = top + k * 5 + r() * 3, bx = x + lean * (57 - y) / 20, dir = k % 2 ? 1 : -1, len = 6 + r() * 3;
      for (let i = 0; i < len; i++) {
        const ly = y + i * 0.45 - Math.sin(i / len * 3) * 1.5, tone = snow && i < len * 0.6 ? C.snow[3] : C.bamboo[i < 3 ? 1 : 3];
        p.set(bx + 1 + dir * i, ly, tone).set(bx + 1 + dir * i, ly + 1, C.bamboo[i > len - 3 ? 2 : 1]);
      }
    }
    return p.outline(INK).sprite(26, 57);
  }

  function shingles(p, y0, y1, leftAt, rightAt, ramp, snow, seed) {
    for (let y = y0; y <= y1; y++) {
      const row = Math.floor((y - y0) / 4), inRow = (y - y0) % 4, l = Math.round(leftAt(y)), r = Math.round(rightAt(y));
      for (let x = l; x <= r; x++) {
        const seam = (x + (row % 2) * 3 + 60) % 6 === 0, pick = cell(Math.floor((x + (row % 2) * 3 + 60) / 6), row, seed);
        let tone = inRow === 3 ? 0 : seam ? 1 : inRow === 0 ? 3 : 2;
        if (tone === 2 && pick > 0.78) tone = 3;
        else if (tone === 2 && pick < 0.16) tone = 1;
        if (x > r - 5 && tone > 0) tone -= 1;
        if (tone === 3 && x < l + (r - l) * 0.45 && pick > 0.45) tone = 4;
        p.set(x, y, ramp[tone]);
      }
    }
    if (!snow) return;
    for (let x = Math.round(leftAt(y0)) - 1; x <= rightAt(y1); x++) {
      const depth = 8 + noise(x * 0.16, 1, seed) * 14 + (noise(x * 0.5, 4, seed) - 0.5) * 5;
      for (let y = y0 - 2; y < y0 + depth; y++) {
        if (y >= y0 && (x < leftAt(y) || x > rightAt(y))) continue;
        if (y < y0 && (x < leftAt(y0) || x > rightAt(y0))) continue;
        const left = y0 + depth - y;
        p.set(x, y, left < 1.5 ? C.snow[0] : left < 3.2 ? C.snow[1] : left < 7 ? C.snow[2] : C.snow[3]);
      }
    }
  }

  function planks(p, x, y, w, h, ramp = C.wood) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const board = Math.floor(j / 4), grain = cell(Math.floor(i / 3) + board * 7, j, 5);
      p.set(x + i, y + j, j % 4 === 3 ? ramp[1] : j % 4 === 0 ? ramp[3] : grain > 0.86 ? ramp[1] : ramp[2]);
      if ((i + board * 9) % 17 === 0 && j % 4 !== 3) p.set(x + i, y + j, ramp[1]);
    }
  }

  function windowPane(p, x, y, w, h) {
    p.rect(x - 1, y - 1, w + 2, h + 2, C.wood[1]).rect(x - 1, y - 1, w + 2, 1, C.wood[4]).rect(x, y, w, h, '#4c7fa8');
    p.rect(x, y, w, 2, '#33537f').line(x + 1, y + h - 1, x + w - 1, y + 1, '#8fd0de');
    p.rect(x + (w >> 1), y, 1, h, C.wood[2]).rect(x, y + (h >> 1), w, 1, C.wood[2]);
    p.rect(x - 2, y + h + 1, w + 4, 1, C.wood[4]).rect(x - 2, y + h + 2, w + 4, 1, C.wood[1]);
  }

  function flowerBox(p, x, y, w, season) {
    const s = F.SEASONS[season];
    p.rect(x, y, w, 3, C.wood[2]).rect(x, y, w, 1, C.wood[3]).rect(x, y + 2, w, 1, C.wood[1]);
    for (let i = 0; i < w; i++) {
      p.set(x + i, y - 1, season === 'winter' ? C.snow[3] : s.leaf[1 + i % 3]);
      if (i % 3 === 1) p.set(x + i, y - 2, s.flowers[i % 4]).set(x + i, y - 1, s.flowers[i % 4]);
    }
  }

  function farmhouse(season) {
    const p = new Pix(92, 80), snow = season === 'winter';
    p.rect(64, 2, 9, 22, C.stone[2]);
    for (let y = 2; y < 24; y++) for (let x = 64; x < 73; x++)
      p.set(x, y, y % 4 === 0 || (x + (Math.floor(y / 4) % 2) * 3) % 5 === 0 ? C.stone[1] : x < 67 ? C.stone[3] : C.stone[2]);
    p.rect(62, 1, 13, 3, snow ? C.snow[3] : C.stone[3]).rect(62, 3, 13, 1, C.stone[1]);

    p.rect(12, 42, 68, 30, C.plaster[2]);
    for (let y = 42; y < 72; y++) for (let x = 12; x < 80; x++) {
      const n = noise(x * 0.3, y * 0.4, 8);
      p.set(x, y, y < 46 ? C.plaster[0] : y < 48 ? C.plaster[1] : n > 0.72 ? C.plaster[3] : n < 0.2 || x > 74 ? C.plaster[1] : C.plaster[2]);
    }
    for (const x of [12, 33, 55, 77]) p.rect(x, 42, 3, 30, C.wood[2]).rect(x, 42, 1, 30, C.wood[3]).rect(x + 2, 42, 1, 30, C.wood[1]);
    for (let x = 11; x < 81; x++) for (let y = 67; y < 73; y++) {
      const brick = (x + (Math.floor((y - 67) / 3) % 2) * 4) % 8;
      p.set(x, y, (y - 67) % 3 === 2 || brick === 0 ? C.stone[0] : brick < 3 ? C.stone[3] : C.stone[2]);
    }

    shingles(p, 12, 45, y => 15 - (y - 12) * 0.33, y => 76 + (y - 12) * 0.33, C.roof, snow, 3);
    p.rect(3, 46, 86, 1, C.wood[3]).rect(3, 47, 86, 1, C.wood[1]);
    p.rect(14, 10, 64, 2, snow ? C.snow[3] : C.roof[4]);
    if (snow) for (let x = 6; x < 86; x += 5) p.rect(x, 48, 1, 1 + Math.floor(cell(x, 1, 2) * 4), C.snow[2]);

    for (let y = 26; y < 50; y++) {
      const half = Math.min(15, (y - 24) * 0.72);
      for (let x = Math.ceil(44.5 - half); x <= 44.5 + half; x++) {
        const edge = 15 > half && (Math.abs(x - 44.5) > half - 2.6);
        p.set(x, y, edge ? (snow && y < 40 ? C.snow[3] : x < 44.5 ? C.roof[3] : C.roof[1]) : C.plaster[y < 34 ? 1 : 2]);
      }
    }
    p.rect(30, 45, 30, 3, C.wood[2]).rect(30, 45, 30, 1, C.wood[4]).rect(30, 47, 30, 1, C.wood[0]);
    p.ellipse(44.5, 39, 3.4, 3.4, C.wood[1]).ellipse(44.5, 39, 2.3, 2.3, '#5f9cc0').set(44, 38, '#bdf0ea');

    p.rect(36, 50, 18, 24, C.wood[1]).rect(37, 51, 16, 22, C.wood[3]);
    for (let x = 38; x < 52; x++) p.rect(x, 52, 1, 21, (x - 38) % 4 === 3 ? '#7a2e3a' : (x - 38) % 4 === 0 ? '#dc6a52' : '#b8473f');
    p.rect(42, 54, 6, 5, '#f7d774').rect(45, 54, 1, 5, C.wood[1]).rect(42, 56, 6, 1, C.wood[1]).set(49, 64, C.gold[2]).set(49, 65, C.gold[0]);
    p.rect(33, 73, 24, 3, C.stone[3]).rect(33, 73, 24, 1, C.stone[4]).rect(33, 75, 24, 1, C.stone[1]);
    p.rect(35, 76, 20, 2, C.stone[2]).rect(35, 77, 20, 1, C.stone[1]);
    windowPane(p, 19, 53, 10, 9);
    windowPane(p, 62, 53, 10, 9);
    flowerBox(p, 17, 65, 14, season);
    flowerBox(p, 60, 65, 14, season);
    return p.outline(INK).sprite(45, 75);
  }

  function hut(season) {
    const p = new Pix(74, 66), snow = season === 'winter';
    p.rect(10, 56, 54, 5, C.stone[2]).rect(10, 56, 54, 1, C.stone[4]).rect(10, 60, 54, 1, C.stone[0]);
    for (let x = 14; x < 64; x += 9) p.rect(x, 57, 1, 3, C.stone[1]);
    planks(p, 14, 32, 46, 24);
    for (const x of [14, 26, 45, 57]) p.rect(x, 32, 3, 24, C.wood[1]).rect(x, 32, 1, 24, C.wood[3]);
    p.rect(14, 32, 46, 3, C.wood[0]);
    p.rect(29, 37, 16, 20, C.wood[0]).rect(30, 38, 14, 19, C.white);
    for (let y = 38; y < 56; y += 5) p.rect(30, y, 14, 1, C.wood[2]);
    p.rect(37, 38, 1, 18, C.wood[1]).rect(33, 38, 1, 18, C.wood[2]).rect(41, 38, 1, 18, C.wood[2]);
    for (const x of [18, 49]) p.ellipse(x + 3, 44, 4.2, 4.2, C.wood[0]).ellipse(x + 3, 44, 3, 3, C.white).rect(x + 3, 41, 1, 7, C.wood[2]).rect(x, 44, 7, 1, C.wood[2]);
    const curve = t => 26 * Math.pow(t, 1.55);
    shingles(p, 12, 33, y => 24 - curve((y - 12) / 21) * 0.92, y => 49 + curve((y - 12) / 21) * 0.92, C.slate, snow, 9);
    p.rect(1, 32, 5, 2, C.slate[3]).rect(0, 30, 3, 2, C.slate[4]).rect(68, 32, 5, 2, C.slate[1]).rect(71, 30, 3, 2, C.slate[3]);
    p.rect(23, 10, 28, 3, snow ? C.snow[3] : C.slate[1]).rect(23, 9, 28, 1, snow ? C.snow[3] : C.slate[4]);
    p.rect(20, 8, 5, 3, C.slate[3]).rect(49, 8, 5, 3, C.slate[2]);
    p.ellipse(37, 6, 4.5, 4.5, C.white).ellipse(33.4, 2.6, 1.7, 1.7, '#2c2738').ellipse(40.6, 2.6, 1.7, 1.7, '#2c2738');
    p.set(35, 6, '#2c2738').set(35, 7, '#2c2738').set(39, 6, '#2c2738').set(39, 7, '#2c2738').set(37, 8, '#2c2738');
    for (const x of [8, 66]) p.rect(x, 35, 1, 3, INK).rect(x - 2, 38, 5, 6, '#e2504a').rect(x - 2, 38, 2, 6, '#ff8a68').rect(x - 2, 38, 5, 1, C.wood[1]).rect(x - 2, 44, 5, 1, C.gold[2]);
    return p.outline(INK).sprite(37, 60);
  }

  function serverShrine(season) {
    const p = new Pix(30, 44), snow = season === 'winter';
    p.rect(4, 36, 22, 4, C.stone[2]).rect(4, 36, 22, 1, C.stone[4]).rect(4, 39, 22, 1, C.stone[0]);
    p.rect(6, 12, 18, 24, '#2c3150').rect(6, 12, 2, 24, '#4e5880').rect(22, 12, 2, 24, '#1d2038');
    for (let y = 14; y < 34; y += 5) p.rect(9, y, 12, 4, '#3f4770').rect(9, y, 12, 1, '#6a759f').rect(9, y + 3, 12, 1, '#23274a');
    for (let y = 12; y >= 5; y--) {
      const half = 13 - (12 - y) * 1.1;
      p.rect(15 - Math.round(half), y, Math.round(half) * 2, 1, y > 10 ? C.slate[1] : snow ? C.snow[y > 8 ? 2 : 3] : C.slate[y > 8 ? 2 : 3]);
    }
    p.rect(13, 2, 4, 3, C.gold[2]).rect(13, 2, 1, 3, C.gold[3]);
    return p.outline(INK).sprite(15, 39);
  }

  const LED_ROWS = [16, 21, 26, 31];

  function tank(provider) {
    const p = new Pix(34, 48), [d, m, s, l] = F.PROVIDER[provider].ramp;
    p.rect(5, 40, 4, 5, C.wood[1]).rect(25, 40, 4, 5, C.wood[1]).rect(5, 40, 1, 5, C.wood[3]).rect(25, 40, 1, 5, C.wood[3]);
    p.rect(3, 36, 28, 5, C.wood[2]).rect(3, 36, 28, 1, C.wood[4]).rect(3, 40, 28, 1, C.wood[0]);
    for (let x = 7; x < 31; x += 5) p.rect(x, 37, 1, 3, C.wood[1]);
    p.rect(5, 10, 24, 26, '#31476a').rect(6, 10, 22, 26, '#4a678c').rect(6, 10, 22, 2, '#38527a');
    p.rect(3, 6, 28, 5, m).rect(3, 6, 28, 1, l).rect(3, 7, 9, 2, s).rect(3, 10, 28, 1, d);
    p.ellipse(16.5, 5, 12, 2.4, s).rect(9, 3, 12, 1, l);
    p.rect(14, 0, 6, 3, m).rect(14, 0, 3, 1, l);
    return p.outline(INK).sprite(17, 44);
  }

  function mine(season) {
    const p = new Pix(74, 58), snow = season === 'winter';
    const peak = x => 48 - 42 * Math.pow(Math.max(0, Math.sin((x + 1) / 74 * Math.PI)), 0.55) + (noise(x * 0.15, 3, 2) - 0.5) * 9;
    for (let x = 1; x < 73; x++) {
      const top = Math.max(2, peak(x));
      for (let y = Math.floor(top); y < 53; y++) {
        const facet = noise(x * 0.12 + y * 0.05, y * 0.13 - x * 0.04, 12), fine = noise(x * 0.4, y * 0.4, 13);
        const light = 0.75 - (y - top) / 42 - (x - 37) / 130 + (facet - 0.5) * 1.1 + (fine - 0.5) * 0.25;
        const tone = light > 0.86 ? 4 : light > 0.58 ? 3 : light > 0.32 ? 2 : light > 0.08 ? 1 : 0;
        const capped = snow && y - top < 5 + noise(x * 0.25, 9, 3) * 7;
        p.set(x, y, capped ? C.snow[y - top < 6 ? 3 : 1] : y - top < 3 && !snow ? F.SEASONS[season].grass[y - top < 1.5 ? 3 : 1] : C.stone[tone]);
      }
    }
    p.ellipse(37, 40, 13, 14, '#1d1730').rect(24, 40, 27, 13, '#1d1730').rect(27, 40, 21, 13, '#120e20');
    for (const x of [23, 48]) p.rect(x, 29, 4, 24, C.wood[2]).rect(x, 29, 1, 24, C.wood[4]).rect(x + 3, 29, 1, 24, C.wood[1]);
    p.rect(20, 26, 35, 5, C.wood[2]).rect(20, 26, 35, 1, C.wood[4]).rect(20, 30, 35, 1, C.wood[0]);
    p.rect(30, 53, 1, 3, C.metal[2]).rect(44, 53, 1, 3, C.metal[2]);
    for (let i = 0; i < 3; i++) p.rect(29, 46 + i * 4, 17, 1, C.wood[1]);
    p.line(33, 43, 30, 55, C.metal[2]).line(41, 43, 44, 55, C.metal[2]);
    for (const [x, y, c] of [[11, 38, '#7ee0d4'], [14, 36, '#7ee0d4'], [62, 34, '#f5a8d8'], [65, 38, '#f5a8d8'], [57, 18, C.gold[2]]])
      p.rect(x, y, 2, 3, c).set(x, y, '#ffffff').set(x + 1, y + 2, mix(c, INK, 0.4));
    return p.outline(INK).sprite(37, 53);
  }

  function boulder(season, seed) {
    const p = new Pix(22, 18);
    for (let y = 2; y < 16; y++) for (let x = 1; x < 21; x++) {
      const nx = (x - 11) / 9, ny = (y - 10) / 7;
      if (nx * nx + ny * ny + noise(x * 0.4, y * 0.4, seed) * 0.3 > 1.1) continue;
      const light = -nx * 0.5 - ny * 0.8 + (noise(x * 0.25, y * 0.3, seed + 1) - 0.5) * 1.2;
      p.set(x, y, season === 'winter' && ny < -0.35 ? C.snow[3] : C.stone[light > 0.65 ? 4 : light > 0.25 ? 3 : light > -0.2 ? 2 : light > -0.7 ? 1 : 0]);
    }
    p.set(9, 10, C.gold[2]).set(10, 10, C.gold[1]).set(14, 8, C.gold[2]).set(13, 12, '#7ee0d4').set(6, 12, C.gold[2]);
    return p.outline(INK).sprite(11, 15);
  }

  function stump() {
    const p = new Pix(24, 20);
    p.rect(5, 10, 12, 7, C.wood[2]).rect(5, 10, 3, 7, C.wood[3]).rect(14, 10, 3, 7, C.wood[1]).rect(4, 15, 14, 2, C.wood[1]);
    p.ellipse(10.5, 9.5, 6.4, 3, C.wood[4]).ellipse(10.5, 9.5, 4, 1.7, C.wood[3]).ellipse(10.5, 9.5, 2, 0.8, C.wood[4]);
    p.rect(8, 3, 6, 6, C.wood[3]).rect(8, 3, 2, 6, C.wood[4]).rect(13, 3, 1, 6, C.wood[1]).rect(8, 2, 6, 2, C.wood[5]);
    return p.outline(INK).sprite(11, 16);
  }

  function woodpile(season) {
    const p = new Pix(30, 24), log = (x, y) => p.ellipse(x, y, 3.4, 3.4, C.wood[1]).ellipse(x, y, 2.6, 2.6, C.wood[4]).ellipse(x, y, 1, 1, C.wood[2]);
    for (let x = 5; x < 27; x += 6) log(x, 18);
    for (let x = 8; x < 24; x += 6) log(x, 12.5);
    for (let x = 11; x < 20; x += 6) log(x, 7);
    if (season === 'winter') p.rect(9, 3, 12, 1, C.snow[3]).rect(6, 9, 3, 1, C.snow[3]).rect(22, 9, 4, 1, C.snow[3]);
    return p.outline(INK).sprite(15, 21);
  }

  function coop(season) {
    const p = new Pix(52, 52), snow = season === 'winter';
    p.rect(9, 42, 4, 6, C.wood[1]).rect(38, 42, 4, 6, C.wood[1]);
    planks(p, 7, 24, 37, 19, ['#5c2140', '#8c3145', '#c25548', '#e07c58', '#f4a968', '#f4a968']);
    p.rect(7, 24, 2, 19, C.white).rect(42, 24, 2, 19, C.white).rect(7, 41, 37, 2, C.white).rect(7, 42, 37, 1, '#cfc3cd');
    p.rect(20, 29, 11, 14, C.white).rect(21, 30, 9, 13, '#2c1c30').ellipse(25, 31, 4.5, 3, '#2c1c30');
    p.line(20, 47, 24, 42, C.wood[3], 7).line(20, 48, 24, 43, C.wood[2], 7).rect(20, 44, 9, 1, C.wood[1]).rect(19, 46, 8, 1, C.wood[1]);
    windowPane(p, 34, 29, 5, 5);
    p.ellipse(13.5, 32, 3, 3, C.white).ellipse(13.5, 32, 1.8, 1.8, C.gold[2]);
    shingles(p, 7, 25, y => 11 - (y - 7) * 0.46, y => 39 + (y - 7) * 0.46, C.wood.slice(1), snow, 6);
    p.rect(10, 5, 30, 2, snow ? C.snow[3] : C.wood[4]);
    return p.outline(INK).sprite(25, 46);
  }

  function bench() {
    const p = new Pix(44, 18);
    for (const x of [4, 37]) p.rect(x, 4, 3, 12, C.wood[1]).rect(x, 4, 1, 12, C.wood[3]);
    for (const y of [3, 6]) p.rect(3, y, 38, 2, C.wood[3]).rect(3, y, 38, 1, C.wood[4]);
    p.rect(2, 10, 40, 3, C.wood[3]).rect(2, 10, 40, 1, C.wood[4]).rect(2, 12, 40, 1, C.wood[1]);
    return p.outline(INK).sprite(22, 15);
  }

  function logSeat(vertical) {
    const p = new Pix(22, 16);
    if (vertical) {
      p.rect(7, 3, 7, 11, C.wood[2]).rect(7, 3, 2, 11, C.wood[3]).rect(12, 3, 2, 11, C.wood[1]).ellipse(10, 12, 3.4, 2, C.wood[4]).ellipse(10, 12, 1.6, 0.8, C.wood[3]);
      return p.outline(INK).sprite(11, 12);
    }
    p.rect(3, 6, 16, 6, C.wood[2]).rect(3, 6, 16, 2, C.wood[3]).rect(3, 11, 16, 1, C.wood[1]).ellipse(3.5, 9, 2, 3, C.wood[4]).ellipse(3.5, 9, 0.8, 1.4, C.wood[3]);
    return p.outline(INK).sprite(11, 12);
  }

  function firepit() {
    const p = new Pix(24, 14);
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, x = 12 + Math.cos(a) * 8.5, y = 8 + Math.sin(a) * 3.8;
      p.ellipse(x, y, 2, 1.6, C.stone[i > 5 ? 1 : 2]).set(x - 1, y - 1, C.stone[4]);
    }
    p.ellipse(12, 8, 6.5, 2.4, '#33222c').line(7, 9, 16, 6, C.wood[2], 2).line(8, 6, 17, 9, C.wood[1], 2);
    return p.outline(INK).sprite(12, 10);
  }

  const FLAMES = [
    ['....r....', '...rr....', '...ror..r', '.r.ooro..', '.roooorr.', 'rooyyoor.', 'roywyyoor', '.oywwyor.', '..ryyor..'],
    ['...r.....', '.r.rr....', '...rorr..', '..rooorr.', 'r.rooyor.', '.royyyoor', 'roywwyoor', '.oywwyor.', '..ryyor..'],
    ['.....r...', '..r.rr...', '...roor..', '..rroor.r', '.rooyor..', 'rooyyyor.', 'royywwyor', '.oywwyor.', '..royyr..'],
    ['..r......', '....r....', '..rror.r.', '.roooor..', '.rooyoor.', '.royyyor.', 'rooywwyor', '.oywwyor.', '..ryyor..']
  ].map(rows => new Pix(9, 9).art(0, 0, rows, { r: C.fire[0], o: C.fire[1], y: C.fire[2], w: C.fire[3] }).sprite(4, 8));

  function desk(low) {
    const p = new Pix(28, 24), top = low ? 11 : 8;
    p.rect(4, top + 3, 3, 19 - top, C.wood[1]).rect(21, top + 3, 3, 19 - top, C.wood[1]).rect(4, top + 3, 1, 19 - top, C.wood[3]);
    p.rect(2, top, 24, 5, C.wood[3]).rect(2, top, 24, 1, C.wood[5]).rect(2, top + 3, 24, 2, C.wood[2]).rect(2, top + 4, 24, 1, C.wood[0]);
    p.rect(10, top, 8, 3, C.white).rect(11, top + 1, 5, 1, '#a99aa8').rect(20, top - 2, 3, 3, '#3a3f7a').set(20, top - 2, '#7d86d8');
    p.rect(4, top - 1, 4, 2, '#c9574a').rect(4, top - 2, 4, 1, '#4d9a8f');
    return p.outline(INK).sprite(14, 21);
  }

  function mailbox() {
    const p = new Pix(16, 24);
    p.rect(7, 11, 3, 11, C.wood[2]).rect(7, 11, 1, 11, C.wood[4]).rect(9, 11, 1, 11, C.wood[1]);
    p.rect(2, 4, 12, 8, '#4f86c9').ellipse(7.5, 5, 6, 3, '#4f86c9').rect(3, 3, 8, 1, '#a2cffa').rect(2, 10, 12, 2, '#365bb5').rect(4, 6, 6, 1, C.white);
    p.rect(13, 1, 1, 6, '#c9453d').rect(11, 1, 3, 2, '#e86a55');
    return p.outline(INK).sprite(8, 21);
  }

  function bellPost(gong) {
    const p = new Pix(30, 36);
    for (const x of [4, 23]) p.rect(x, 5, 3, 27, gong ? '#b8473f' : C.wood[2]).rect(x, 5, 1, 27, gong ? '#f08a68' : C.wood[4]).rect(x + 2, 5, 1, 27, gong ? '#7a2e3a' : C.wood[1]);
    p.rect(1, 3, 28, 4, gong ? '#b8473f' : C.wood[3]).rect(1, 3, 28, 1, gong ? '#f08a68' : C.wood[5]).rect(1, 6, 28, 1, C.wood[0]);
    return p.outline(INK).sprite(15, 31);
  }

  function bell(gong) {
    const p = new Pix(18, 18), g = C.gold;
    if (gong) {
      p.rect(8, 0, 2, 3, INK).ellipse(9, 9, 7, 7, g[0]).ellipse(9, 9, 6, 6, g[1]).ellipse(8, 8, 4, 4, g[2]).ellipse(9, 9, 2, 2, g[1]).set(6, 5, g[3]).set(7, 4, g[3]);
    } else {
      p.rect(8, 0, 2, 3, g[0]).rect(6, 3, 6, 3, g[2]).rect(5, 6, 8, 4, g[2]).rect(4, 10, 10, 2, g[1]).rect(3, 12, 12, 2, g[0]).rect(6, 4, 2, 7, g[3]).rect(11, 5, 2, 7, g[1]).rect(8, 14, 2, 2, C.metal[1]);
    }
    return p.outline(INK).sprite(9, 0);
  }

  function lamp() {
    const p = new Pix(14, 32);
    p.rect(6, 11, 2, 18, C.metal[1]).rect(6, 11, 1, 18, C.metal[2]).rect(4, 28, 6, 2, C.metal[0]);
    p.rect(3, 3, 8, 8, '#f3d58a').rect(3, 3, 1, 8, C.metal[0]).rect(10, 3, 1, 8, C.metal[0]).rect(6, 3, 1, 8, C.metal[0]).rect(2, 10, 10, 1, C.metal[0]).rect(2, 2, 10, 1, C.metal[1]).rect(4, 1, 6, 1, C.metal[1]);
    return p.outline(INK).sprite(7, 29);
  }

  function signpost(text, color = C.wood) {
    const w = F.textWidth(text) + 9, p = new Pix(w + 4, 28);
    p.rect((w >> 1) + 1, 13, 3, 13, color[1]).rect((w >> 1) + 1, 13, 1, 13, color[3]);
    p.rect(2, 2, w, 13, color[3]).rect(2, 2, w, 1, color[5]).rect(2, 13, w, 2, color[1]).rect(2, 8, w, 1, color[2]);
    F.stamp(p, 7, 5, text, color[0]);
    p.set(4, 4, color[1]).set(w, 4, color[1]);
    return p.outline(INK).sprite((w >> 1) + 2, 25);
  }

  function scarecrow() {
    const p = new Pix(28, 34);
    p.rect(13, 14, 2, 18, C.wood[2]).rect(4, 15, 20, 2, C.wood[2]).rect(9, 14, 10, 10, '#6d5291').rect(9, 14, 3, 10, '#9a7cba').rect(5, 14, 5, 4, '#9a7cba').rect(18, 14, 5, 4, '#6d5291');
    p.set(12, 19, C.gold[2]).rect(15, 20, 3, 3, C.roof[2]).rect(3, 15, 2, 3, C.gold[2]).rect(23, 15, 2, 3, C.gold[2]).rect(10, 24, 2, 2, C.gold[2]).rect(15, 24, 2, 2, C.gold[2]);
    p.ellipse(14, 9, 5, 5, '#ecc88a').set(12, 9, INK).set(16, 9, INK).rect(12, 11, 5, 1, '#8b4a2f').rect(7, 5, 14, 2, '#7a4a3a').rect(10, 1, 8, 4, '#96603c').rect(10, 4, 8, 1, '#c9453d');
    return p.outline(INK).sprite(14, 31);
  }

  const CROP_LEAF = { l: '#2f7a44', L: '#5fb350', h: '#a5dc6a' };
  const CROPS = {
    carrot: { colors: { f: '#e2762b', F: '#b9541a', w: '#ffc27a' }, ripe: ['.h..L..h.', '.LL.L.LL.', '..lLlLl..', '...lLl...', '...wff...', '..wfffF..', '...ffF...'] },
    grape: { colors: { f: '#8a62d6', F: '#5638a0', w: '#cdb6fa' }, ripe: ['...hL....', '.hLLlLLh.', '.LlfwLfl.', '.wfflwfF.', '.fFfwfFf.', '..fwfFf..', '...fFl...'] },
    melon: { colors: { f: '#4f9d3d', F: '#2b6a35', w: '#c5ec86' }, ripe: ['.....h...', '..hL.L...', '..LlwfF..', '..wfFfwF.', '.wfFffFfF', '.ffFfwFfF', '..fFffFF.'] }
  };
  const GROWTH = [
    ['.........', '.........', '.........', '.........', '.........', '....h....', '....L....'],
    ['.........', '.........', '.........', '..h...h..', '..LL.LL..', '...lLl...', '....l....'],
    ['.........', '....h....', '..h.L.h..', '..LLlLL..', '.hLlLlLh.', '..lLlLl..', '....l....']
  ];

  function crop(kind, stage, wilted) {
    const def = CROPS[kind];
    const tint = hex => wilted ? mix(hex, '#a08048', 0.62) : hex;
    const colors = {};
    for (const [k, v] of Object.entries({ ...CROP_LEAF, ...def.colors })) colors[k] = tint(v);
    const p = new Pix(13, 12);
    p.art(2, wilted ? 4 : 3, stage >= 3 ? def.ripe : GROWTH[stage], colors);
    return p.outline(INK, 0.6).sprite(6, 9);
  }

  function fenceRun(length, vertical, snow) {
    const p = vertical ? new Pix(9, length + 16) : new Pix(length + 6, 18);
    const post = (x, y) => p.rect(x, y, 4, 12, C.wood[3]).rect(x, y, 1, 12, C.wood[5]).rect(x + 3, y, 1, 12, C.wood[1]).rect(x, y, 4, 1, snow ? C.snow[3] : C.wood[5]);
    if (vertical) {
      p.rect(4, 4, 2, length, C.wood[3]).rect(5, 4, 1, length, C.wood[1]);
      for (let y = 1; y <= length; y += 14) post(2, y);
      return p.outline(INK).sprite(4, length + 12);
    }
    for (const y of [5, 9]) p.rect(1, y, length + 4, 2, C.wood[3]).rect(1, y, length + 4, 1, C.wood[4]).rect(1, y + 2, length + 4, 1, C.wood[1]);
    for (let x = 1; x <= length + 1; x += 14) post(x, 3);
    return p.outline(INK).sprite(1, 15);
  }

  function dock(length, vertical) {
    const p = vertical ? new Pix(20, length + 8) : new Pix(length + 4, 22);
    const w = vertical ? 14 : length, h = vertical ? length : 12;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const along = vertical ? j : i, across = vertical ? i : j;
      p.set(2 + i, 2 + j, along % 5 === 4 ? C.wood[1] : along % 5 === 0 ? C.wood[4] : cell(along, across >> 1, 3) > 0.85 ? C.wood[2] : C.wood[3]);
    }
    if (!vertical) p.rect(2, 13, w, 2, C.wood[1]);
    else p.rect(2, 2 + h, w, 2, C.wood[1]);
    return p.outline(INK);
  }

  function chicken(variant, pose, flip) {
    const [b, s, w] = [['#fffaf0', '#d9cfd9', '#efe8ea'], ['#c97a42', '#8f4a35', '#a85f3a'], ['#4a4358', '#2c2738', '#7a7090']][variant];
    const p = new Pix(16, 15), hy = pose === 'peck' ? 4 : 0;
    p.ellipse(6.5, 8.5, 4.5, 3.4, b).rect(1, 4, 3, 4, b).set(1, 3, b).rect(3, 11, 7, 1, s).rect(4, 8, 4, 2, w).set(8, 8, s);
    p.rect(8, 2 + hy, 4, 5, b).set(10, 3 + hy, INK).rect(12, 4 + hy, 2, 1, C.gold[1]).rect(9, 1 + hy, 3, 1, '#d8413f').set(12, 5 + hy, '#d8413f');
    const step = pose === 'walk';
    p.rect(5, 12, 1, step ? 1 : 2, C.gold[1]).rect(8, 12, 1, 2, C.gold[1]).set(6, step ? 12 : 13, C.gold[1]).set(9, 13, C.gold[1]);
    p.outline(INK);
    return { img: p.canvas(flip), ax: flip ? 9 : 6, ay: 13, w: 16, h: 15 };
  }

  function cat(pose, flip) {
    const p = new Pix(22, 17), c = { o: '#e9964a', O: '#b9602f', w: '#fff3df', e: INK, p: '#f08a8a', l: '#f8bd74' };
    if (pose === 'sleep') p.art(2, 6, ['....oooo..', '..ollloooo', '.olOoOooooo', 'oolooOoooOo', 'oowwooooooO', '.owwOOOOOO.'], c).art(1, 5, ['o..o'], c);
    else p.art(2, pose === 'walk' ? 2 : 3, ['..........o..o', 'o.........oooo', 'o.........oeoe', '.o.oooooooowpw', '.oollOoOooooo.', '..oooooooooww.', '..oOooooooo...',
      pose === 'walk' ? '.o.o....o..o..' : '..o.o...o.o...'], c);
    p.outline(INK);
    return { img: p.canvas(flip), ax: 9, ay: 12, w: 22, h: 17 };
  }

  function duck(flip) {
    const p = new Pix(16, 12);
    p.ellipse(6, 7, 5, 2.6, '#fff6e2').rect(3, 6, 5, 2, '#e3d3cf').rect(9, 2, 4, 5, '#fff6e2').set(11, 3, INK).rect(13, 4, 2, 1, C.gold[1]).set(1, 4, '#fff6e2').rect(3, 9, 7, 1, '#cbb9c6');
    p.outline(INK);
    return { img: p.canvas(flip), ax: 7, ay: 9, w: 16, h: 12 };
  }

  function sailboat() {
    const p = new Pix(34, 40);
    p.rect(16, 3, 2, 26, C.wood[2]);
    for (let y = 4; y < 26; y++) p.rect(18, y, Math.round((y - 3) * 0.6), 1, y % 8 < 4 ? C.white : '#f08a5a').rect(16 - Math.round((y - 4) * 0.38), y, Math.round((y - 4) * 0.38), 1, '#efe3d4');
    p.rect(5, 29, 25, 2, C.wood[4]).rect(6, 31, 23, 2, C.wood[3]).rect(8, 33, 19, 2, C.wood[1]);
    return p.outline(INK).sprite(17, 35);
  }

  function islet(season) {
    const p = new Pix(60, 28);
    for (let y = 6; y < 26; y++) for (let x = 1; x < 59; x++) {
      const nx = (x - 30) / 28, ny = (y - 14) / 9, d = nx * nx + ny * ny + (noise(x * 0.2, y * 0.3, 5) - 0.5) * 0.4;
      if (d > 1) continue;
      p.set(x, y, d > 0.72 ? C.sand[ny > 0.5 ? 0 : 2] : F.SEASONS[season].grass[noise(x * 0.3, y * 0.4, 6) > 0.5 ? 2 : 1]);
    }
    return p.sprite(30, 18);
  }

  function bubble(kind, index) {
    const p = new Pix(kind === 'alert' ? 21 : 23, 24);
    if (kind === 'alert') {
      p.rect(3, 2, 15, 15, C.alarm).rect(2, 3, 17, 13, C.alarm).rect(4, 3, 12, 1, '#fff6bd').rect(3, 4, 1, 9, '#fff6bd').rect(3, 15, 15, 2, '#e8962e');
      p.rect(8, 17, 5, 1, '#e8962e').rect(9, 18, 3, 1, '#e8962e').rect(10, 19, 1, 1, '#e8962e');
      p.rect(9, 4, 3, 7, '#b0263a').rect(9, 13, 3, 2, '#b0263a');
      return p.outline(INK).sprite(10, 21);
    }
    p.ellipse(11, 7.5, 9.5, 6, C.white).ellipse(5, 9, 4, 3.6, C.white).ellipse(17, 9, 4, 3.6, C.white).rect(5, 12, 13, 1, '#cfc7dc');
    p.ellipse(8, 17, 1.8, 1.4, C.white).set(6, 21, C.white);
    for (let i = 0; i < 3; i++) p.rect(6 + i * 4, i === index % 4 ? 6 : 7, 2, 2, i <= index % 4 ? '#5b5070' : '#b9b0c8');
    return p.outline(INK).sprite(8, 22);
  }

  function raincloud() {
    const p = new Pix(28, 14);
    p.ellipse(8, 8, 6, 4, '#7d87a6').ellipse(18, 8, 7, 4.4, '#7d87a6').ellipse(13, 5.5, 6, 4.4, '#a9b2c9').ellipse(12, 4.5, 3.6, 2.4, '#cfd6e2').rect(4, 10, 20, 2, '#565f82');
    return p.outline(INK).sprite(14, 12);
  }

  Object.assign(F, {
    props: { roundTree, pine, bush, bamboo, farmhouse, hut, serverShrine, tank, mine, boulder, stump, woodpile, coop, bench, logSeat, firepit, desk, mailbox,
      bellPost, bell, lamp, signpost, scarecrow, crop, fenceRun, dock, chicken, cat, duck, sailboat, islet, bubble, raincloud },
    FLAMES, LED_ROWS
  });
})(window.Farm);
