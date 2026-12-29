(function (F) {
  'use strict';

  const { C, mix, noise, cell, bayer, rgba } = F;
  const CORE = { w: 424, h: 264 };
  const POND = { x: 50, y: 222, rx: 36, ry: 18 };
  const ISLAND = { x: 354, y: 140, rx: 63, ry: 101 };
  const BRIDGE = { x0: 250, x1: 300, y: 148 };

  const PATHS = {
    laptop: [[[58, 80], [58, 112]], [[58, 112], [218, 112]], [[218, 112], [218, 148]], [[218, 148], [262, 148]], [[218, 148], [218, 190]], [[218, 190], [146, 196]], [[146, 196], [92, 196]],
      [[82, 112], [82, 196]], [[92, 196], [82, 190]]],
    vps: [[[290, 148], [352, 150]], [[352, 150], [354, 92]], [[352, 150], [342, 178]], [[342, 178], [350, 222]], [[352, 120], [392, 98]], [[352, 118], [314, 112]]]
  };
  const PLOTS = [
    { id: 'claude', x: 94, y: 122, w: 34, h: 58 },
    { id: 'gemini', x: 134, y: 122, w: 34, h: 58 },
    { id: 'commandcode', x: 174, y: 122, w: 34, h: 58 }
  ];
  const ISLAND_PLOT = { x: 366, y: 122, w: 38, h: 38 };
  const TANKS = [{ id: 'claude', x: 118, y: 78 }, { id: 'gemini', x: 152, y: 78 }, { id: 'commandcode', x: 190, y: 78 }];

  const coast = y => 257 + (noise(y / 26, 1, 21) - 0.5) * 13 + (noise(y / 7, 2, 22) - 0.5) * 4;

  function shoreDistance(x, y) {
    const main = coast(y) - x;
    const nx = (x - ISLAND.x) / ISLAND.rx, ny = (y - ISLAND.y) / ISLAND.ry;
    const r = Math.pow(Math.pow(Math.abs(nx), 2.5) + Math.pow(Math.abs(ny), 2.5), 0.4);
    const isle = (1 - r) * 62 + (noise(x / 14, y / 14, 23) - 0.5) * 6;
    const px = (x - POND.x) / POND.rx, py = (y - POND.y) / POND.ry;
    const pond = (Math.sqrt(px * px + py * py) - 1) * 20 + (noise(x / 9, y / 9, 24) - 0.5) * 4;
    return Math.min(Math.max(main, isle), pond);
  }

  const inPond = (x, y) => Math.abs(x - POND.x) < POND.rx + 12 && Math.abs(y - POND.y) < POND.ry + 12;

  const DOCKS = [[68, 208, 32, 18], [342, 222, 18, 32]];
  const onDock = (x, y) => DOCKS.some(([dx, dy, w, h]) => x >= dx && x < dx + w && y >= dy && y < dy + h);

  function segmentDistance(px, py, [ax, ay], [bx, by]) {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, (py - ay - t * dy) * 1.15);
  }

  const allPaths = [...PATHS.laptop, ...PATHS.vps];
  function pathDistance(x, y) {
    let best = 99;
    for (const [a, b] of allPaths) best = Math.min(best, segmentDistance(x, y, a, b));
    const plaza = Math.hypot(x - 146, (y - 218) * 1.25) - 17, yard = Math.hypot(x - 334, (y - 188) * 1.25) - 13;
    return Math.min(best, plaza + 7, yard + 7);
  }

  function plotAt(x, y) {
    for (const p of [...PLOTS, ISLAND_PLOT]) if (x >= p.x - 2 && x < p.x + p.w + 2 && y >= p.y - 2 && y < p.y + p.h + 3) return p;
    return null;
  }

  function soilColor(plot, x, y, winter) {
    const lx = x - plot.x, ly = y - plot.y;
    const wobble = noise(x * 0.5, y * 0.5, 41);
    const edge = Math.min(lx, ly, plot.w - 1 - lx, plot.h - 1 - ly);
    if (edge < -1 || (edge < 0 && wobble < 0.45)) return null;
    if (edge < 0) return C.soil[0];
    const ridge = ly % 9, grain = cell(x, y, 42);
    if (winter && ridge > 1 && ridge < 6 && noise(x * 0.24, y * 0.4, 43) > 0.56) return C.snow[ridge > 4 ? 1 : 2];
    if (ridge === 0 || ridge === 8) return grain > 0.8 ? C.soil[1] : C.soil[0];
    if (ridge === 1 || ridge === 2) return grain > 0.75 ? C.soil[2] : C.soil[3];
    if (ridge >= 6) return grain > 0.7 ? C.soil[0] : C.soil[1];
    return grain > 0.9 ? C.soil[3] : grain < 0.1 ? C.soil[1] : C.soil[2];
  }

  function pathColor(x, y, d, winter) {
    const width = 6.6 + (noise(x / 6, y / 6, 31) - 0.5) * 4.6;
    const depth = width - d;
    if (depth < 0) return null;
    const grain = cell(x, y, 32), patch = noise(x / 5, y / 4, 33);
    if (depth < 1.1) return winter ? C.snow[0] : C.path[0];
    if (winter && patch > 0.68) return C.snow[patch > 0.75 ? 2 : 1];
    if (depth < 2.2) return C.path[1];
    if (grain > 0.985) return C.stone[3];
    return patch > 0.62 ? C.path[3] : patch < 0.3 ? C.path[1] : grain > 0.93 ? C.path[1] : C.path[2];
  }

  function grassColor(ramp, x, y) {
    const broad = noise(x / 34, y / 28, 11) * 0.62 + noise(x / 11, y / 9, 12) * 0.38;
    const fine = noise(x / 2.6, y / 2.2, 13);
    const v = broad + (fine - 0.5) * 0.24 + (bayer(x, y) - 0.5) * 0.05;
    return ramp[v > 0.64 ? 3 : v > 0.38 ? 2 : 1];
  }

  function waterColor(x, y, depth, pond, winter) {
    const w = noise(x / 13, y / 6, 51) * 3.4 + (bayer(x, y) - 0.5) * 1.4;
    const d = depth * (pond ? 1.5 : 1) + w;
    if (winter && pond && depth < 3.2 + noise(x / 5, y / 5, 52) * 3) return depth < 1.2 ? '#ffffff' : '#c9e6f2';
    if (depth < 1.1) return C.water[4];
    return C.water[d < 5.5 ? 3 : d < 13 ? 2 : d < 40 ? 1 : 0];
  }

  function paintGround(view, season) {
    const { x0, y0, w, h } = view, winter = season === 'winter', ramp = F.SEASONS[season].grass;
    const canvas = F.makeCanvas(w, h), g = canvas.getContext('2d'), img = g.createImageData(w, h);
    const out = new Uint32Array(img.data.buffer), foam = [0, 1, 2].map(() => g.createImageData(w, h));
    const foamOut = foam.map(f => new Uint32Array(f.data.buffer));
    const sand = winter ? [C.sand[0], C.snow[1], C.snow[2], C.snow[3]] : C.sand;

    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = i + x0, y = j + y0, d = shoreDistance(x, y), pond = inPond(x, y);
        let color;
        if (d <= 0) {
          color = waterColor(x, y, -d, pond, winter);
          if (!(winter && pond) && !onDock(x, y)) for (let k = 0; k < 3; k++) {
            const band = -d - 2.2 - k * 1.3 - noise(x / 6, y / 6, 60 + k) * 2.4;
            if (band > 0 && band < 1.15 && noise(x / 4, y / 4, 70 + k) > 0.36) foamOut[k][j * w + i] = rgba(k === 0 ? C.water[5] : C.water[4]);
          }
          if (shoreDistance(x, y - 3) > 0 && !pond) color = shoreDistance(x, y - 1) > 0 ? C.soil[0] : mix(C.water[1], C.soil[0], 0.35);
        } else {
          const beach = pond ? 2.2 : 4.5 + noise(x / 9, y / 9, 25) * 4;
          const bank = shoreDistance(x, y + 3) <= 0;
          const plot = plotAt(x, y);
          color = plot && soilColor(plot, x, y, winter);
          if (!color) color = pathColor(x, y, pathDistance(x, y), winter);
          if (d < beach && (!color || d < 2)) {
            color = d < 1.3 ? sand[0] : bank ? sand[1] : cell(x, y, 26) > 0.95 ? sand[1] : d > beach - 1.4 && bayer(x, y) > 0.5 ? ramp[2] : sand[d < 3 ? 2 : 3];
          }
          if (!color) color = grassColor(ramp, x, y);
        }
        out[j * w + i] = rgba(color);
      }
    }
    g.putImageData(img, 0, 0);
    scatterDetails(g, view, season);
    const foamCanvases = foam.map(f => {
      const c = F.makeCanvas(w, h);
      c.getContext('2d').putImageData(f, 0, 0);
      return c;
    });
    return { canvas, foam: foamCanvases };
  }

  function scatterDetails(g, view, season) {
    const s = F.SEASONS[season], winter = season === 'winter';
    const dot = (x, y, color, w = 1, h = 1) => { g.fillStyle = color; g.fillRect(x - view.x0, y - view.y0, w, h); };
    const step = 7;
    for (let gy = Math.floor(view.y0 / step); gy < (view.y0 + view.h) / step; gy++) {
      for (let gx = Math.floor(view.x0 / step); gx < (view.x0 + view.w) / step; gx++) {
        const r = cell(gx, gy, 81), x = Math.floor(gx * step + cell(gx, gy, 82) * step), y = Math.floor(gy * step + cell(gx, gy, 83) * step);
        const d = shoreDistance(x, y);
        if (d < 9 && d > 2 && r > 0.93) { dot(x, y, C.sand[3], 2, 1); dot(x, y + 1, C.sand[0], 2, 1); }
        if (d < 10 || pathDistance(x, y) < 10 || plotAt(x, y)) continue;
        if (r < 0.3) {
          dot(x, y, s.grass[0]); dot(x + 1, y - 1, s.grass[winter ? 0 : 4]); dot(x + 2, y, s.grass[0]);
          if (r < 0.14) { dot(x + 3, y - 2, s.grass[0]); dot(x + 3, y - 1, s.grass[0]); }
        } else if (r > 0.9 && noise(x / 30, y / 30, 84) > 0.44) {
          const petal = s.flowers[Math.floor(cell(gx, gy, 85) * 4)];
          if (winter) { if (r > 0.97) { dot(x, y, s.leaf[1], 3, 1); dot(x + 1, y - 1, petal); } continue; }
          dot(x, y + 1, s.leaf[0], 1, 2);
          dot(x - 1, y, petal, 3, 1); dot(x, y - 1, petal, 1, 3); dot(x, y, petal === '#ffffff' ? '#ffd84a' : '#fff6cf');
        } else if (season === 'autumn' && r > 0.55 && r < 0.72) dot(x, y, s.leaf[1 + (gx + gy) % 3 + 0], 2, 1);
        else if (r > 0.88 && r < 0.895) { dot(x, y, C.stone[3], 3, 1); dot(x, y + 1, C.stone[2], 4, 1); dot(x, y + 2, C.stone[1], 4, 1); }
      }
    }
  }

  function softShadow(g, x, y, rx, ry, alpha = 0.26) {
    g.fillStyle = `rgba(38,30,78,${alpha})`;
    for (let j = -Math.ceil(ry); j <= ry; j++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (j / ry) ** 2)));
      if (half) g.fillRect(Math.round(x) - half, Math.round(y) + j, half * 2, 1);
    }
  }

  function layout(season) {
    const P = F.props, snow = season === 'winter', items = [], solids = [], lights = [];
    const add = (sprite, x, y, options = {}) => {
      const item = { sprite, x, y, z: options.z ?? y, shadow: options.shadow, id: options.id };
      items.push(item);
      if (options.solid) solids.push([x - options.solid[0], y - options.solid[1], options.solid[0] * 2, options.solid[1] + (options.solid[2] || 1)]);
      return item;
    };

    add(P.farmhouse(season), 58, 80, { solid: [38, 26, 2], shadow: [44, 5, 8, -1], id: 'house' });
    TANKS.forEach(t => add(P.tank(t.id), t.x, t.y, { solid: [15, 8, 16], shadow: [16, 4, 4, -1], id: 'tank:' + t.id }));
    add(P.coop(season), 229, 74, { solid: [20, 16], shadow: [22, 4, 4, 0], id: 'coop' });
    add(P.mine(season), 26, 150, { solid: [34, 28, 3], shadow: [36, 4, 6, 0] });
    add(P.woodpile(season), 56, 195, { solid: [13, 5], shadow: [14, 3, 3, -1] });
    for (const [x, y] of [[66, 140], [66, 170]]) add(P.stump(), x, y, { solid: [6, 5], shadow: [8, 2, 2, 0] });
    add(P.boulder(season, 2), 8, 172, { solid: [9, 6], shadow: [10, 2, 2, 0] });
    add(P.boulder(season, 5), 54, 172, { solid: [6, 5], shadow: [10, 2, 2, 0] });
    add(P.mailbox(), 47, 92, { solid: [4, 3], shadow: [5, 1, 2, 0] });
    add(P.bellPost(false), 100, 250, { shadow: [12, 2, 2, 0], z: 245, id: 'bell' });
    add(P.desk(false), 233, 128, { solid: [12, 4], shadow: [13, 2, 2, 0] });
    add(P.desk(false), 206, 256, { solid: [12, 4], shadow: [13, 2, 2, 0] });
    add(P.firepit(), 146, 219, { solid: [9, 5, 2], id: 'fire' });
    add(P.logSeat(), 146, 206, { z: 200, shadow: [9, 2, 1, 0] });
    add(P.logSeat(true), 122, 221, { z: 212, shadow: [5, 2, 1, 0] });
    add(P.logSeat(true), 170, 221, { z: 212, shadow: [5, 2, 1, 0] });
    add(P.roundTree(season, 3), 224, 222, { solid: [5, 4], shadow: [20, 6, 4, 0] });
    add(P.bench(), 196, 228, { solid: [20, 4], shadow: [21, 3, 2, 0] });
    add(P.scarecrow(), 171, 146, { shadow: [6, 2, 2, 0] });
    add(P.signpost('laptop'), 238, 172, { id: 'laptopSign', shadow: [5, 1, 2, 0], solid: [3, 2] });
    for (const [x, y] of [[72, 124], [252, 106], [250, 139], [112, 206]]) lightPost(x, y);

    add(P.hut(season), 354, 86, { solid: [28, 18, 2], shadow: [31, 4, 5, 0], id: 'hut' });
    add(P.serverShrine(season), 399, 94, { solid: [11, 8], shadow: [12, 3, 3, 0], id: 'server' });
    add(P.bellPost(true), 306, 108, { shadow: [12, 2, 2, 0], z: 102, id: 'gong' });
    add(P.desk(true), 316, 134, { solid: [12, 4], shadow: [13, 2, 2, 0] });
    add(P.desk(true), 340, 136, { solid: [12, 4], shadow: [13, 2, 2, 0] });
    add(P.firepit(), 334, 190, { solid: [9, 5, 2], id: 'islandFire' });
    add(P.logSeat(true), 311, 192, { z: 184, shadow: [5, 2, 1, 0] });
    add(P.logSeat(true), 357, 192, { z: 184, shadow: [5, 2, 1, 0] });
    add(P.roundTree(season, 8, true), 401, 202, { solid: [5, 4], shadow: [20, 6, 4, 0] });
    add(P.bench(), 378, 208, { solid: [20, 4], shadow: [21, 3, 2, 0] });
    for (const [x, y, seed] of [[322, 62, 2], [390, 62, 4], [306, 80, 6]]) add(P.bamboo(season, seed), x, y, { solid: [14, 4], shadow: [15, 4, 3, 0] });
    add(P.boulder(season, 7), 308, 208, { solid: [9, 6], shadow: [10, 2, 2, 0] });
    add(P.stump(), 320, 223, { solid: [6, 5], shadow: [8, 2, 2, 0] });
    add(P.signpost('vps'), 314, 172, { id: 'vpsSign', shadow: [5, 1, 2, 0], solid: [3, 2] });
    for (const [x, y] of [[303, 139], [362, 166]]) lightPost(x, y);

    for (const [x, y, seed] of [[246, 204, 8], [172, 256, 9], [250, 240, 5], [390, 226, 7], [12, 246, 14], [250, 188, 15]])
      add(P.bush(season, seed, seed % 2 === 0), x, y, { shadow: [11, 2, 2, 0], solid: [9, 4] });

    add(P.fenceRun(28, false, snow), 214, 98, { solid: [0, 0] });
    solids.push([214, 93, 34, 6]);
    add(P.fenceRun(20, true, snow), 212, 96, { z: 96 });
    solids.push([209, 72, 6, 26]);

    function lightPost(x, y) {
      add(P.lamp(), x, y, { shadow: [4, 1, 2, 0], solid: [3, 2] });
      lights.push({ x, y: y - 22, r: 34, color: 'warm', head: true });
    }
    lights.push({ x: 26, y: 134, r: 22, color: 'warm' });
    return { items, solids, lights };
  }

  function wildTrees(view, season) {
    const P = F.props, list = [], step = 19;
    const oaks = [1, 2, 4, 5].map(s => P.roundTree(season, s)), blossoms = [6, 7].map(s => P.roundTree(season, s, true));
    const pines = [1, 2, 3].map(s => P.pine(season, s)), bushes = [21, 22, 23, 24].map(s => P.bush(season, s, s % 2 === 0));
    for (let gy = Math.floor((view.y0 - 10) / step); gy <= (view.y0 + view.h + 60) / step; gy++) {
      for (let gx = Math.floor((view.x0 - 20) / step); gx <= (view.x0 + view.w + 20) / step; gx++) {
        const x = Math.round(gx * step + (cell(gx, gy, 91) - 0.5) * 12), y = Math.round(gy * step + (cell(gx, gy, 92) - 0.5) * 10);
        const outside = x < -6 || y < 20 || y > CORE.h + 8;
        if (!outside || shoreDistance(x, y) < 14 || x > 268) continue;
        const r = cell(gx, gy, 93), kind = cell(gx, gy, 94);
        const roomForTree = y < 20 || y > CORE.h + 46 || (x < -22 && y < CORE.h - 20);
        if (roomForTree && r < 0.72) {
          const pool = kind < (season === 'winter' ? 0.72 : 0.42) ? pines : kind < 0.9 ? oaks : blossoms;
          list.push({ sprite: pool[Math.floor(kind * 97) % pool.length], x, y, shadow: [16, 5, 4, 0] });
        } else if (r < 0.3) list.push({ sprite: bushes[Math.floor(kind * 4)], x, y, shadow: [11, 2, 2, 0] });
      }
    }
    for (const [x, y] of [[468, 60], [492, 210], [-300, -300]]) list.push({ sprite: P.islet(season), x, y, flat: true });
    list.push({ sprite: P.pine(season, 1), x: 462, y: 56 }, { sprite: P.bush(season, 22), x: 478, y: 60 }, { sprite: P.roundTree(season, 4), x: 490, y: 206 });
    return list.sort((a, b) => a.y - b.y);
  }

  const drawSprite = (g, s, x, y) => g.drawImage(s.img, Math.round(x) - s.ax, Math.round(y) - s.ay);

  function buildScene(view, season) {
    const ground = paintGround(view, season), scenery = layout(season), g = ground.canvas.getContext('2d');
    g.translate(-view.x0, -view.y0);
    const wild = wildTrees(view, season);
    for (const item of [...wild, ...scenery.items]) if (item.shadow) {
      const [rx, ry, dx, dy] = item.shadow;
      softShadow(g, item.x + dx, item.y + dy, rx, ry);
    }
    drawDocks(g);
    for (const item of wild) drawSprite(g, item.sprite, item.x, item.y);
    g.setTransform(1, 0, 0, 1, 0, 0);
    scenery.items.sort((a, b) => a.z - b.z);
    return { ground: ground.canvas, foam: ground.foam, ...scenery };
  }

  function drawDocks(g) {
    const P = F.props;
    softShadow(g, 80, 226, 12, 3, 0.3);
    g.drawImage(P.dock(28, false).canvas(), 68, 208);
    g.drawImage(P.dock(26, true).canvas(), 342, 222);
  }

  function buildBridge(intact) {
    const { Pix } = F, width = BRIDGE.x1 - BRIDGE.x0, back = new Pix(width + 12, 46), front = new Pix(width + 12, 46);
    const arch = x => Math.round(7 * Math.sin(Math.max(0, Math.min(1, x / width)) * Math.PI));
    const gap = x => !intact && x > width * 0.33 && x < width * 0.68;
    for (let x = 0; x <= width; x++) {
      const y = 22 - arch(x), px = x + 5;
      if (gap(x)) continue;
      const jagged = !intact && (Math.abs(x - width * 0.33) < 5 || Math.abs(x - width * 0.68) < 5);
      const depth = jagged ? 14 - (x * 7 % 5) : 15;
      back.rect(px, y, 1, depth, x % 5 === 4 ? C.wood[1] : x % 5 === 0 ? C.wood[4] : C.wood[3]);
      if (x % 5 !== 4) back.set(px, y + 3 + (x * 3) % 9, C.wood[2]);
      back.rect(px, y + depth, 1, 3, C.wood[1]).set(px, y + depth + 2, C.wood[0]);
      back.rect(px, y - 8, 1, 2, C.wood[3]).set(px, y - 8, C.wood[5]).set(px, y - 4, C.wood[2]);
      front.rect(px, y + 6, 1, 2, C.wood[3]).set(px, y + 6, C.wood[5]).rect(px, y + 10, 1, 2, C.wood[2]);
    }
    for (let x = 0; x <= width; x += 10) {
      if (gap(x)) continue;
      const y = 22 - arch(x), px = x + 4;
      back.rect(px, y - 10, 3, 11, C.wood[2]).rect(px, y - 10, 1, 11, C.wood[4]);
      front.rect(px, y + 4, 3, 14, C.wood[2]).rect(px, y + 4, 1, 14, C.wood[4]).rect(px, y + 4, 3, 1, C.wood[5]);
    }
    if (!intact) back.line(26, 38, 34, 41, C.wood[3], 2).line(31, 34, 36, 33, C.wood[2], 2);
    back.outline(F.INK);
    front.outline(F.INK);
    return { back: back.canvas(), front: front.canvas(), arch, x: BRIDGE.x0 - 5, y: BRIDGE.y - 30 };
  }

  Object.assign(F, { CORE, POND, ISLAND, BRIDGE, PATHS, onDock, PLOTS, ISLAND_PLOT, TANKS, shoreDistance, buildScene, buildBridge, drawSprite, softShadow });
})(window.Farm);
