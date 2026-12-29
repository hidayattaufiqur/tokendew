(() => {
  const SVG = "http://www.w3.org/2000/svg";

  const GLYPHS = {
    A: ".##.|#..#|####|#..#|#..#", B: "###.|#..#|###.|#..#|###.", C: ".###|#...|#...|#...|.###",
    D: "###.|#..#|#..#|#..#|###.", E: "####|#...|###.|#...|####", F: "####|#...|###.|#...|#...",
    G: ".###|#...|#.##|#..#|.###", H: "#..#|#..#|####|#..#|#..#", I: "#|#|#|#|#",
    J: "..#|..#|..#|#.#|.#.", K: "#..#|#.#.|##..|#.#.|#..#", L: "#..|#..|#..|#..|###",
    M: "#...#|##.##|#.#.#|#...#|#...#", N: "#...#|##..#|#.#.#|#..##|#...#", O: ".##.|#..#|#..#|#..#|.##.",
    P: "###.|#..#|###.|#...|#...", Q: ".##.|#..#|#..#|#.##|.###", R: "###.|#..#|###.|#.#.|#..#",
    S: ".###|#...|.##.|...#|###.", T: "###|.#.|.#.|.#.|.#.", U: "#..#|#..#|#..#|#..#|.##.",
    V: "#...#|#...#|.#.#.|.#.#.|..#..", W: "#...#|#...#|#.#.#|##.##|#...#", X: "#.#|#.#|.#.|#.#|#.#",
    Y: "#.#|#.#|.#.|.#.|.#.", Z: "####|...#|.##.|#...|####",
    0: ".##.|#..#|#..#|#..#|.##.", 1: ".#.|##.|.#.|.#.|###", 2: "###.|...#|.##.|#...|####",
    3: "###.|...#|.##.|...#|###.", 4: "#..#|#..#|####|...#|...#", 5: "####|#...|###.|...#|###.",
    6: ".##.|#...|###.|#..#|.##.", 7: "####|...#|..#.|.#..|.#..", 8: ".##.|#..#|.##.|#..#|.##.",
    9: ".##.|#..#|.###|...#|.##.", "-": "..|..|##|..|..", ".": ".|.|.|.|#", " ": "..|..|..|..|..",
  };

  const ICONS = {
    refresh: "..####..#|.#....#.#|#......##|#.....###|.........|###.....#|##......#|#.#....#.|#..####..",
    pin: "...###...|...###...|...###...|..#####..|.#######.|....#....|....#....|....#....|....#....",
    gear: "...###...|.#.###.#.|.#######.|####.####|###...###|####.####|.#######.|.#.###.#.|...###...",
    close: "##.....##|###...###|.###.###.|..#####..|...###...|..#####..|.###.###.|###...###|##.....##",
    back: "....#....|...##....|..###....|.########|#########|.########|..###....|...##....|....#....",
    laptop: ".########.|.#......#.|.#......#.|.#......#.|.#......#.|.########.|##########",
    server: "########|#.##...#|########|........|########|#.##...#|########",
    warn: "....#....|...###...|...#.#...|..##.##..|..##.##..|.###.###.|.#######.|####.####|#########",
    clock: "..####..|.#....#.|#...#..#|#...#..#|#...##.#|#......#|.#....#.|..####..",
    table: "#########|#..#..#.#|#########|#..#..#.#|#########|#..#..#.#|#########",
    bars: "......##.|......##.|...##.##.|...##.##.|##.##.##.|##.##.##.|#########",
    barn: "....###....|..##...##..|##..###..##|#...#.#...#|#...###...#|#.........#|#..#####..#|#..##.##..#|#..#.#.#..#|#..##.##..#",
  };

  const CROPS = {
    claude: [
      "....g....g....",
      ".g..gg..gg..g.",
      ".gg..gGGg..gg.",
      "..ggg.GG.ggg..",
      "...gGgGGgGg...",
      "....kkkkkk....",
      "...kfhffFFk...",
      "...kfhffFFk...",
      "...kfffFFFk...",
      "....kfffFk....",
      "....kFffFk....",
      ".....kfFk.....",
      ".....kfFk.....",
      "......kk......",
    ],
    gemini: [
      "......bb......",
      ".....bb.......",
      "..gggbbgggg...",
      ".gGggggggGgg..",
      ".ggkkkkkkkgg..",
      "..kfhFkfhFfk..",
      "..kffFkffFFk..",
      "...kkkfhFkk...",
      "...kfhffFfhk..",
      "...kffFkffFk..",
      "....kkfhFkk...",
      ".....kffFk....",
      "......kkk.....",
      "..............",
    ],
    commandcode: [
      ".......bb.....",
      "..gg..bb......",
      ".gGgg.b.......",
      "..gggkkkkk....",
      "...kkfFhfFkk..",
      "..kfFhfFfhfFk.",
      "..kfFhfFfhfFk.",
      ".kfFhffFffhfFk",
      ".kfFhffFffhfFk",
      ".kfFhffFffhfFk",
      "..kfFhfFfhfFk.",
      "..kfFhfFfhfFk.",
      "...kkfFhfFkk..",
      ".....kkkkk....",
    ],
  };

  const SPROUT = [
    ".gg.......gg..",
    "gGgg.....ggGg.",
    ".gGgg...ggGg..",
    "..gGGg.gGGg...",
    "....gGgGg.....",
    "......G.......",
    "......G.......",
    "...ssssssss...",
    "..sSssssSsss..",
    ".ssssSssssSss.",
  ];

  const FRUIT = {
    claude: { f: "#e2762b", F: "#b9541a", h: "#f7b26b" },
    gemini: { f: "#8a62d6", F: "#5f3ea6", h: "#c9b0f5" },
    commandcode: { f: "#5fa83a", F: "#2f6d27", h: "#a5d765" },
  };
  const BASE = { k: "#3b2416", b: "#8a5a2f", s: "#8a5a2f", S: "#5f3a1c" };
  const FOLIAGE = {
    fresh: { g: "#5fae3c", G: "#357a2a" },
    thirsty: { g: "#c9a53a", G: "#94701f" },
    dry: { g: "#a1805a", G: "#755838" },
  };
  const WITHERED = { f: "#a88a6a", F: "#7d6146", h: "#c4aa8a" };

  const BARREL = [
    "....kkkkkkkk....",
    "..kkcbbBbbBBkk..",
    ".kHhhhhhhhhhhhk.",
    ".kcbeeeeeeeebBk.",
    "kcbeeeeeeeeeebBk",
    "kcbeeeeeeeeeebBk",
    "kcbeeeeeeeeeebBk",
    "kHheeeeeeeeeehhk",
    "kcbeeeeeeeeeebBk",
    "kcbeeeeeeeeeebBk",
    "kcbeeeeeeeeeebBk",
    ".kcbeeeeeeeebBk.",
    ".kHhhhhhhhhhhhk.",
    "..kkcbbBbbBBkk..",
    "....kkkkkkkk....",
  ];
  const WOOD = { k: "#3b2416", b: "#a86c37", B: "#7f4d25", c: "#cf9152", h: "#7b7873", H: "#aaa69e", e: "#4a2f1d" };
  const LIQUID = {
    ok: { w: "#3a8fc0", l: "#8fd0ee" },
    low: { w: "#e09a2b", l: "#ffdc8f" },
    critical: { w: "#cf4a33", l: "#f7ab96" },
  };

  function svg(rows, colorOf, scale) {
    const width = Math.max(...rows.map((row) => row.length));
    const paths = new Map();
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; ) {
        const key = row[x];
        let end = x + 1;
        while (row[end] === key) end++;
        if (key !== ".") paths.set(key, `${paths.get(key) ?? ""}M${x} ${y}h${end - x}v1h${x - end}z`);
        x = end;
      }
    });
    const root = document.createElementNS(SVG, "svg");
    root.setAttribute("viewBox", `0 0 ${width} ${rows.length}`);
    root.setAttribute("width", width * scale);
    root.setAttribute("height", rows.length * scale);
    root.setAttribute("shape-rendering", "crispEdges");
    root.setAttribute("aria-hidden", "true");
    for (const [key, d] of paths) {
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", colorOf(key));
      root.append(path);
    }
    return root;
  }

  function lettering(text, scale = 2) {
    const glyphs = [...text.toUpperCase()].map((char) => GLYPHS[char]?.split("|"));
    if (glyphs.length === 0 || glyphs.includes(undefined)) return null;
    const rows = [0, 1, 2, 3, 4].map((y) => glyphs.map((glyph) => glyph[y]).join("."));
    return svg(rows, () => "currentColor", scale);
  }

  function icon(name, scale = 2) {
    return svg(ICONS[name].split("|"), () => "currentColor", scale);
  }

  function crop(id, mood, scale = 2) {
    const foliage = FOLIAGE[mood] ?? FOLIAGE.dry;
    if (mood === "unknown" || !CROPS[id]) {
      const colors = { ...BASE, ...foliage };
      return svg(SPROUT, (key) => colors[key], scale);
    }
    const colors = { ...BASE, ...foliage, ...(mood === "dry" ? WITHERED : FRUIT[id]) };
    return svg(CROPS[id], (key) => colors[key], scale);
  }

  function barrel(leftPercent, tone, scale = 3) {
    const depth = 9;
    const surface = depth - (leftPercent === null ? 0 : Math.ceil((leftPercent / 100) * depth));
    const rows = BARREL.map((row, y) => {
      const level = y - 3;
      const isInside = level >= 0 && level < depth;
      if (!isInside || level < surface) return row;
      return level === surface ? row.replaceAll("e", "l") : row.replace(/e/g, (_, x) => ((x + level * 5) % 11 === 4 ? "l" : "w"));
    });
    const colors = { ...WOOD, ...(LIQUID[tone] ?? LIQUID.ok) };
    return svg(rows, (key) => colors[key], scale);
  }

  function chart(percents) {
    const levels = 12;
    const heights = percents.map((percent) => (percent === null ? 0 : Math.max(1, Math.round((percent / 100) * levels))));
    const rows = Array.from({ length: levels }, (_, y) => heights.map((height) => (height >= levels - y ? "#" : ".")).join(""));
    const root = svg(rows, () => "currentColor", 1);
    root.setAttribute("preserveAspectRatio", "none");
    root.setAttribute("class", "chart");
    return root;
  }

  window.Pixel = { lettering, icon, crop, barrel, chart };
})();
