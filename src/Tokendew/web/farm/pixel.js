window.Farm = {};
(function (F) {
  'use strict';

  const rgbaCache = new Map();
  function rgba(hex) {
    let v = rgbaCache.get(hex);
    if (v === undefined) {
      const n = parseInt(hex.slice(1), 16);
      v = ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
      rgbaCache.set(hex, v);
    }
    return v;
  }

  const channels = hex => {
    const n = parseInt(hex.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  };
  const toHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  function mix(a, b, t) {
    const p = channels(a), q = channels(b);
    return toHex(p.map((v, i) => v + (q[i] - v) * t));
  }

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function cell(x, y, seed) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function noise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let u = x - xi, v = y - yi;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const a = cell(xi, yi, seed), b = cell(xi + 1, yi, seed);
    const c = cell(xi, yi + 1, seed), d = cell(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

  // At this size drawing on the CPU costs less than the GPU command traffic; every canvas must agree or each blit becomes a readback.
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d', { willReadFrequently: true });
    return c;
  }

  class Pix {
    constructor(w, h) {
      this.w = w;
      this.h = h;
      this.d = new Uint32Array(w * h);
    }
    set(x, y, hex) {
      x = Math.round(x);
      y = Math.round(y);
      if (hex && x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = rgba(hex);
      return this;
    }
    clear(x, y) {
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = 0;
    }
    has(x, y) {
      return x >= 0 && y >= 0 && x < this.w && y < this.h && this.d[y * this.w + x] !== 0;
    }
    rect(x, y, w, h, hex) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, hex);
      return this;
    }
    line(x0, y0, x1, y1, hex, thick = 1) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n);
        for (let k = 0; k < thick; k++) this.set(x + k, y, hex);
      }
      return this;
    }
    ellipse(cx, cy, rx, ry, hex) {
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
        for (let x = Math.floor(cx - rx); x <= cx + rx; x++)
          if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.set(x, y, hex);
      return this;
    }
    art(x, y, rows, colors, flip = false) {
      rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          const hex = colors[row[i]];
          if (hex) this.set(x + (flip ? row.length - 1 - i : i), y + j, hex);
        }
      });
      return this;
    }
    outline(ink, strength = 0.72) {
      const src = this.d.slice(), { w, h } = this;
      const inkRgb = channels(ink);
      const soft = v => {
        const c = [v & 255, (v >> 8) & 255, (v >> 16) & 255];
        return rgba(toHex(c.map((p, i) => p * 0.55 * (1 - strength) + inkRgb[i] * strength)));
      };
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (src[y * w + x]) continue;
          const n = (y + 1 < h && src[(y + 1) * w + x]) || (y > 0 && src[(y - 1) * w + x]) ||
            (x > 0 && src[y * w + x - 1]) || (x + 1 < w && src[y * w + x + 1]);
          if (n) this.d[y * w + x] = soft(n);
        }
      }
      return this;
    }
    canvas(flip = false) {
      const c = makeCanvas(this.w, this.h), g = c.getContext('2d');
      const img = g.createImageData(this.w, this.h), out = new Uint32Array(img.data.buffer);
      if (flip) {
        for (let y = 0; y < this.h; y++)
          for (let x = 0; x < this.w; x++) out[y * this.w + x] = this.d[y * this.w + this.w - 1 - x];
      } else out.set(this.d);
      g.putImageData(img, 0, 0);
      return c;
    }
    sprite(ax, ay) {
      return { img: this.canvas(), ax, ay, w: this.w, h: this.h };
    }
  }

  Object.assign(F, { rgba, mix, hash, cell, noise, rng, bayer, makeCanvas, Pix });
})(window.Farm);
