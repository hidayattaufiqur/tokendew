(function (F) {
  'use strict';

  const CAPS = {
    A: '.xx./x..x/x..x/xxxx/x..x/x..x', B: 'xxx./x..x/xxx./x..x/x..x/xxx.', C: '.xxx/x.../x.../x.../x.../.xxx',
    D: 'xxx./x..x/x..x/x..x/x..x/xxx.', E: 'xxxx/x.../xxx./x.../x.../xxxx', F: 'xxxx/x.../xxx./x.../x.../x...',
    G: '.xxx/x.../x.xx/x..x/x..x/.xxx', H: 'x..x/x..x/xxxx/x..x/x..x/x..x', I: 'xxx/.x./.x./.x./.x./xxx',
    J: '..xx/...x/...x/...x/x..x/.xx.', K: 'x..x/x.x./xx../x.x./x..x/x..x', L: 'x.../x.../x.../x.../x.../xxxx',
    M: 'x...x/xx.xx/x.x.x/x.x.x/x...x/x...x', N: 'x..x/xx.x/xx.x/x.xx/x.xx/x..x', O: '.xx./x..x/x..x/x..x/x..x/.xx.',
    P: 'xxx./x..x/x..x/xxx./x.../x...', Q: '.xx./x..x/x..x/x..x/x.x./.x.x', R: 'xxx./x..x/x..x/xxx./x.x./x..x',
    S: '.xxx/x.../.xx./...x/...x/xxx.', T: 'xxxxx/..x../..x../..x../..x../..x..', U: 'x..x/x..x/x..x/x..x/x..x/.xx.',
    V: 'x...x/x...x/x...x/.x.x./.x.x./..x..', W: 'x...x/x...x/x.x.x/x.x.x/xx.xx/x...x', X: 'x..x/x..x/.xx./.xx./x..x/x..x',
    Y: 'x...x/x...x/.x.x./..x../..x../..x..', Z: 'xxxx/...x/..x./.x../x.../xxxx',
    0: '.xx./x..x/x.xx/xx.x/x..x/.xx.', 1: '.x/xx/.x/.x/.x/.x', 2: 'xxx./...x/..x./.x../x.../xxxx',
    3: 'xxx./...x/.xx./...x/...x/xxx.', 4: '..xx/.x.x/x..x/xxxx/...x/...x', 5: 'xxxx/x.../xxx./...x/...x/xxx.',
    6: '.xx./x.../xxx./x..x/x..x/.xx.', 7: 'xxxx/...x/..x./..x./.x../.x..', 8: '.xx./x..x/.xx./x..x/x..x/.xx.',
    9: '.xx./x..x/x..x/.xxx/...x/.xx.', '%': 'x..x/...x/..x./.x../x.../x..x', '+': '.../.x./xxx/.x./.../...',
    '-': '.../.../xxx/.../.../...', '.': './././././x', ',': '../../../../.x/x.', ':': './x/././x/.', '!': 'x/x/x/x/./x',
    '?': 'xxx./...x/.xx./.x../..../.x..', '/': '..x/..x/.x./.x./x../x..', '(': '.x/x./x./x./x./.x', ')': 'x./.x/.x/.x/.x/x.',
    '#': '.x.x./xxxxx/.x.x./.x.x./xxxxx/.x.x.', "'": 'x/x/./././.', '&': '.x../x.x./.x../x.x./x.x./.x.x', _: '..../..../..../..../..../xxxx',
    ' ': '../../../../../..'
  };
  const LOWER = {
    a: '....|....|.xxx|x..x|x..x|.xxx', b: 'x...|x...|xxx.|x..x|x..x|xxx.', c: '...|...|.xx|x..|x..|.xx',
    d: '...x|...x|.xxx|x..x|x..x|.xxx', e: '....|....|.xx.|xxxx|x...|.xxx', f: '.xx|x..|xxx|x..|x..|x..',
    g: '....|....|.xxx|x..x|x..x|.xxx|...x|.xx.', h: 'x...|x...|xxx.|x..x|x..x|x..x', i: 'x|.|x|x|x|x',
    j: '.x|..|.x|.x|.x|.x|.x|x.', k: 'x..|x..|x.x|xx.|x.x|x.x', l: 'x|x|x|x|x|x',
    m: '.....|.....|xxxx.|x.x.x|x.x.x|x.x.x', n: '....|....|xxx.|x..x|x..x|x..x', o: '....|....|.xx.|x..x|x..x|.xx.',
    p: '....|....|xxx.|x..x|x..x|xxx.|x...|x...', q: '....|....|.xxx|x..x|x..x|.xxx|...x|...x', r: '...|...|x.x|xx.|x..|x..',
    s: '....|....|.xxx|xx..|..xx|xxx.', t: '...|x..|xxx|x..|x..|.xx', u: '....|....|x..x|x..x|x..x|.xxx',
    v: '...|...|x.x|x.x|x.x|.x.', w: '.....|.....|x...x|x.x.x|x.x.x|.x.x.', x: '...|...|x.x|.x.|.x.|x.x',
    y: '....|....|x..x|x..x|x..x|.xxx|...x|.xx.', z: '....|....|xxxx|..x.|.x..|xxxx'
  };
  const GLYPHS = {};
  for (const k in CAPS) GLYPHS[k] = CAPS[k].split('/');
  for (const k in LOWER) GLYPHS[k] = LOWER[k].split('|');

  const plain = text => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const glyph = ch => GLYPHS[ch] || GLYPHS['?'];

  function textWidth(text) {
    let w = -1;
    for (const ch of plain(text)) w += glyph(ch)[0].length + 1;
    return Math.max(0, w);
  }

  function stamp(pix, x, y, text, hex) {
    for (const ch of plain(text)) {
      const g = glyph(ch);
      pix.art(x, y, g, { x: hex });
      x += g[0].length + 1;
    }
  }

  function fit(text, maxWidth) {
    if (textWidth(text) <= maxWidth) return text;
    let cut = text;
    while (cut.length > 1 && textWidth(cut + '..') > maxWidth) cut = cut.slice(0, -1);
    return cut.trimEnd() + '..';
  }

  Object.assign(F, { textWidth, stamp, fit });
})(window.Farm);
