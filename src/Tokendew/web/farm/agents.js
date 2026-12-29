(function (F) {
  'use strict';

  const CELL = 6, SPEED = 25, STROLL_REACH = 70;
  const DOORS = { laptop: { x: 58, y: 85 }, vps: { x: 354, y: 91 } };

  const plotSlots = (plot, rows) => rows.map((dy, i) => ({ x: plot.x + plot.w / 2, y: plot.y + dy, dir: i % 2 ? 'left' : 'right' }));
  const spots = (pose, ...list) => list.map(([x, y, dir = 'down', own]) => ({ x, y, dir, pose: own || pose }));

  const STATIONS = {
    laptop: {
      coding: [1, 0, 2].flatMap(row => F.PLOTS.map(p => plotSlots(p, [16, 34, 52])[row])),
      running: spots('axe', [79, 141, 'left'], [23, 173, 'left', 'pick'], [79, 171, 'left'], [40, 173, 'right', 'pick']),
      reading: spots('read', [185, 229], [207, 229], [236, 230], [168, 248], [250, 214]),
      searching: spots('fish', [79, 218, 'left'], [32, 200], [58, 202], [6, 224, 'right'], [66, 249, 'up'], [38, 250, 'up']),
      writing: spots('write', [233, 123], [206, 251], [122, 113], [156, 113]),
      delegating: spots('ring', [88, 252, 'right'], [112, 252, 'left']),
      waiting: spots('wave', [160, 199], [218, 136], [82, 152], [192, 193], [82, 186], [128, 197]),
      error: spots('sad', [58, 124], [134, 252], [244, 150], [108, 196]),
      idle: spots('sit', [146, 207], [125, 220, 'right'], [168, 220, 'left'], [136, 234, 'up'], [157, 234, 'up']),
      sleeping: spots('sleep', [24, 100], [90, 103])
    },
    vps: {
      coding: plotSlots(F.ISLAND_PLOT, [15, 33]),
      running: spots('axe', [333, 224, 'left'], [321, 209, 'left', 'pick']),
      reading: spots('read', [367, 209], [389, 209], [380, 186]),
      searching: spots('fish', [349, 244], [380, 232], [302, 184, 'left'], [328, 236]),
      writing: spots('write', [316, 129], [340, 131], [374, 100]),
      delegating: spots('ring', [320, 109, 'left']),
      waiting: spots('wave', [354, 152], [334, 154], [357, 122], [346, 172], [318, 152]),
      error: spots('sad', [371, 183], [324, 172], [362, 202]),
      idle: spots('sit', [314, 191, 'right'], [355, 191, 'left'], [334, 177], [325, 204, 'up'], [343, 204, 'up']),
      sleeping: spots('sleep', [331, 110], [377, 113], [400, 119])
    }
  };
  const FALLBACK_POSE = { coding: 'hoe', running: 'axe', reading: 'read', searching: 'read', writing: 'write', delegating: 'offer', waiting: 'wave', error: 'sad', idle: 'sit' };
  const behindTree = (x, y) => (x > 196 && x < 250 && y > 176 && y < 208) || (x > 378 && y > 156 && y < 192);
  const TALLEST_BACK = { sit: 26, fish: 30 };
  const WORKS_AHEAD = new Set(['axe', 'pick', 'fish', 'ring', 'sit']);

  class Grid {
    constructor(solids) {
      this.cols = Math.ceil(F.CORE.w / CELL);
      this.rows = Math.ceil(F.CORE.h / CELL);
      this.open = new Uint8Array(this.cols * this.rows);
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL;
          const dry = F.shoreDistance(x, y) > 4 || F.onDock(x, y);
          const clear = solids.every(([sx, sy, w, h]) => x < sx - 2 || x > sx + w + 2 || y < sy - 1 || y > sy + h + 2);
          this.open[r * this.cols + c] = dry && clear ? 1 : 0;
        }
      }
    }
    isOpen(x, y) {
      const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
      return c >= 0 && r >= 0 && c < this.cols && r < this.rows && this.open[r * this.cols + c] === 1;
    }
    nearestOpen(x, y) {
      let best = -1, bestDistance = Infinity;
      for (let i = 0; i < this.open.length; i++) {
        if (!this.open[i]) continue;
        const d = Math.hypot((i % this.cols + 0.5) * CELL - x, (Math.floor(i / this.cols) + 0.5) * CELL - y);
        if (d < bestDistance) { bestDistance = d; best = i; }
      }
      return best;
    }
    clearLine(a, b) {
      const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3);
      for (let i = 0; i <= n; i++) if (!this.isOpen(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)) return false;
      return true;
    }
    route(from, to) {
      const start = this.nearestOpen(from.x, from.y), goal = this.nearestOpen(to.x, to.y), { cols, rows, open } = this;
      const previous = new Int32Array(open.length).fill(-1), cost = new Float32Array(open.length).fill(Infinity), queue = [start];
      cost[start] = 0;
      previous[start] = start;
      for (let head = 0; head < queue.length; head++) {
        const at = queue[head], c = at % cols, r = Math.floor(at / cols);
        for (const [dc, dr, step] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [1, -1, 1.42], [-1, 1, 1.42], [-1, -1, 1.42]]) {
          const nc = c + dc, nr = r + dr, next = nr * cols + nc;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || !open[next]) continue;
          if (dc && dr && !(open[r * cols + nc] && open[nr * cols + c])) continue;
          if (cost[at] + step >= cost[next] - 0.001) continue;
          cost[next] = cost[at] + step;
          previous[next] = at;
          queue.push(next);
        }
      }
      if (previous[goal] < 0) return [to];
      const points = [];
      for (let at = goal; at !== start; at = previous[at]) points.push({ x: (at % cols + 0.5) * CELL, y: (Math.floor(at / cols) + 0.5) * CELL });
      points.reverse();
      const smooth = [];
      let anchor = from;
      for (let i = 0; i < points.length; i++) {
        if (i + 1 < points.length && this.clearLine(anchor, points[i + 1])) continue;
        smooth.push(points[i]);
        anchor = points[i];
      }
      smooth.push({ x: to.x, y: to.y });
      return smooth;
    }
  }

  class Character {
    constructor(agent, clock) {
      this.id = agent.id;
      this.host = agent.host === 'vps' ? 'vps' : 'laptop';
      this.agent = agent;
      this.wardrobe = new F.Wardrobe(agent);
      this.seed = F.hash(agent.id);
      this.path = [];
      this.slot = null;
      this.goal = null;
      this.pose = 'stand';
      this.dir = 'down';
      this.inside = false;
      this.leaving = false;
      this.poseSince = clock;
      this.restUntil = 0;
      Object.assign(this, DOORS[this.host]);
    }
    setPose(pose, clock) {
      if (this.pose === pose) return;
      this.pose = pose;
      this.poseSince = clock;
    }
    get z() { return this.y; }
    get busy() { return this.path.length > 0; }
    phase(clock) { return clock - this.poseSince + (this.pose === 'walk' ? 0 : this.seed % 700); }
    image(clock) {
      const index = F.frameIndex(this.pose, this.phase(clock));
      const blink = (clock + this.seed) % 3700 < 130;
      return this.wardrobe.get(this.pose, this.pose === 'sleep' ? 'down' : this.dir, index, blink, this.agent.activity);
    }
    hop(clock) {
      if (this.pose !== 'wave' || this.agent.activity !== 'waiting') return 0;
      const t = ((clock + this.seed) % 1100) / 1100;
      return t < 0.62 ? Math.round(Math.abs(Math.sin(t / 0.31 * Math.PI)) * 6) : 0;
    }
  }

  class Crew {
    constructor(solids) {
      this.grid = new Grid(solids);
      this.members = new Map();
      this.random = F.rng(77);
      this.doorOpenUntil = { laptop: 0, vps: 0 };
      this.ready = false;
      this.instant = false;
    }

    sync(agents, clock) {
      const seen = new Set();
      for (const agent of agents) {
        seen.add(agent.id);
        let member = this.members.get(agent.id);
        const changedLook = member && (member.agent.harness !== agent.harness || member.agent.name !== agent.name);
        if (changedLook) member.wardrobe = new F.Wardrobe(agent);
        const isNew = !member;
        if (isNew) {
          member = new Character(agent, clock);
          this.members.set(agent.id, member);
          if (this.ready) this.openDoor(member.host, clock);
        }
        const moved = isNew || member.leaving || member.agent.activity !== agent.activity;
        member.agent = agent;
        member.leaving = false;
        if (moved) this.assign(member, clock, this.ready && !this.instant);
      }
      for (const member of this.members.values()) if (!seen.has(member.id) && !member.leaving) this.sendHome(member, clock);
      this.ready = true;
    }

    openDoor(host, clock) { this.doorOpenUntil[host] = clock + 900; }

    sendHome(member, clock) {
      member.leaving = true;
      member.slot = null;
      if (this.instant || member.inside) this.members.delete(member.id);
      else this.walk(member, DOORS[member.host], clock);
    }

    isFree(x, y, self, roomy = 1) {
      const [rx, ry] = self.wardrobe.body.radius;
      for (const m of this.members.values()) {
        const at = m.slot || m.goal;
        if (m === self || m.inside || m.leaving || !at) continue;
        const [ox, oy] = m.wardrobe.body.radius;
        const dy = at.y - y, screened = roomy > 1 ? (dy > 0 ? m : self).wardrobe.body.h * 0.7 : 0;
        if (Math.abs(at.x - x) < (rx + ox) * roomy && Math.abs(dy) < Math.max((ry + oy) * roomy, screened)) return false;
      }
      return true;
    }

    slotFor(member) {
      const { activity } = member.agent, list = STATIONS[member.host][activity] || STATIONS[member.host].idle;
      const { field } = member.wardrobe.body;
      for (const roomy of [1.01, 1]) for (const spot of list) {
        if (spot.dir === 'up' && member.wardrobe.body.h > TALLEST_BACK[spot.pose]) continue;
        const slot = this.standBack(member, { ...spot, pose: activity === 'coding' ? field[member.seed % field.length] : spot.pose });
        if (this.isFree(slot.x, slot.y, member, roomy)) return slot;
      }
      if (activity === 'sleeping') return { ...DOORS[member.host], pose: 'stand', dir: 'down', inside: true };
      return this.improviseSlot(member, activity);
    }

    standBack(member, slot) {
      if (!WORKS_AHEAD.has(slot.pose) || slot.dir === 'up' || slot.dir === 'down') return slot;
      const { front, stepBack } = member.wardrobe.body, away = slot.dir === 'left' ? 1 : -1;
      for (let d = slot.pose === 'ring' || slot.pose === 'sit' ? front - 12 : stepBack; d > 0; d--)
        if (this.grid.isOpen(slot.x + away * d, slot.y)) return { ...slot, x: slot.x + away * d };
      return slot;
    }

    improviseSlot(member, activity) {
      const { field } = member.wardrobe.body, list = STATIONS[member.host][activity] || STATIONS[member.host].idle;
      const pose = activity === 'coding' ? field[member.seed % field.length] : FALLBACK_POSE[activity] || 'stand';
      const facesUs = ['read', 'write', 'sad', 'wave', 'stand'].includes(pose);
      for (const roomy of [1.35, 1]) for (let ring = 1; ring < 7; ring++) {
        for (let i = 0; i < ring * 5; i++) for (const around of list) {
          const a = i / (ring * 5) * Math.PI * 2 + member.seed % 7;
          const x = Math.round(around.x + Math.cos(a) * ring * 19), y = Math.round(around.y + Math.sin(a) * ring * 15);
          if (y > 104 && this.grid.isOpen(x, y) && !behindTree(x, y) && this.isFree(x, y, member, roomy)) return { x, y, dir: facesUs ? 'down' : i % 2 ? 'left' : 'right', pose };
        }
      }
      return { ...list[0], pose };
    }

    assign(member, clock, walking) {
      if (member.inside) this.openDoor(member.host, clock);
      member.inside = false;
      if (member.agent.activity === 'thinking') {
        const settled = walking && member.slot && !member.slot.inside && !member.busy;
        member.slot = null;
        if (settled) this.pause(member, clock);
        else if (walking) this.stroll(member, clock);
        else this.place(member, { ...this.strollTarget(member), pose: 'stand', dir: 'down' }, clock);
        return;
      }
      member.slot = null;
      member.slot = this.slotFor(member);
      if (walking) this.walk(member, member.slot, clock);
      else this.place(member, member.slot, clock);
    }

    pause(member, clock) {
      member.goal = { x: member.x, y: member.y };
      member.setPose('stand', clock);
      if (member.dir === 'up') member.dir = 'down';
      member.restUntil = clock + 4000 + this.random() * 8000;
    }

    stroll(member, clock, reach) {
      member.goal = this.strollTarget(member, reach);
      this.walk(member, member.goal, clock);
    }

    place(member, slot, clock) {
      Object.assign(member, { x: slot.x, y: slot.y, dir: slot.dir, path: [], goal: slot, inside: !!slot.inside });
      member.setPose(slot.pose, clock);
    }

    strollTarget(member, reach = Infinity) {
      const paths = F.PATHS[member.host];
      for (let attempt = 0; attempt < 24; attempt++) {
        const [[ax, ay], [bx, by]] = paths[Math.floor(this.random() * paths.length)], t = this.random(), picky = attempt < 16;
        const at = { x: Math.round(ax + (bx - ax) * t), y: Math.round(ay + (by - ay) * t) }, d = Math.hypot(at.x - member.x, at.y - member.y);
        if (d < 20 || (picky && d > reach) || at.y <= 104) continue;
        if (this.grid.isOpen(at.x, at.y) && !behindTree(at.x, at.y) && this.isFree(at.x, at.y, member, picky ? 1.5 : 1)) return at;
      }
      return this.improviseSlot(member, 'waiting');
    }

    walk(member, target, clock) {
      member.path = this.grid.route(member, target);
      member.setPose('walk', clock);
    }

    step(dt, clock) {
      for (const member of this.members.values()) {
        if (member.busy) this.advance(member, dt, clock);
        else if (member.agent.activity === 'thinking' && !this.instant && clock > member.restUntil) this.stroll(member, clock, STROLL_REACH);
      }
    }

    advance(member, dt, clock) {
      const pace = SPEED * (member.agent.activity === 'thinking' ? 0.6 : member.agent.activity === 'waiting' ? 1.35 : 1);
      let left = pace * dt / 1000;
      while (left > 0 && member.path.length) {
        const next = member.path[0], dx = next.x - member.x, dy = next.y - member.y, d = Math.hypot(dx, dy);
        if (d > 0.5) member.dir = Math.abs(dx) > Math.abs(dy) * 0.9 ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
        if (d <= left) {
          member.x = next.x;
          member.y = next.y;
          member.path.shift();
          left -= d;
        } else {
          member.x += dx / d * left;
          member.y += dy / d * left;
          left = 0;
        }
      }
      if (!member.path.length) this.arrive(member, clock);
    }

    arrive(member, clock) {
      if (member.leaving) {
        this.openDoor(member.host, clock);
        this.members.delete(member.id);
      } else if (member.slot) {
        if (member.slot.inside) this.openDoor(member.host, clock);
        this.place(member, member.slot, clock);
      } else this.pause(member, clock);
    }

    visible() { return [...this.members.values()].filter(m => !m.inside); }
    indoors(host) { return [...this.members.values()].filter(m => m.inside && m.host === host); }
  }

  Object.assign(F, { Crew, DOORS, STATIONS });
})(window.Farm);
