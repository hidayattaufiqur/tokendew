(function (F) {
  'use strict';

  const byId = id => document.getElementById(id);
  const DOING = {
    thinking: 'thinking', coding: 'coding', running: 'running a command', reading: 'reading', searching: 'searching', writing: 'writing',
    delegating: 'delegating', waiting: 'waiting for you', error: 'stopped with an error', idle: 'finished, resting', sleeping: 'asleep'
  };
  const ASLEEP = new Set(['idle', 'sleeping']);

  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  function span(ms) {
    const minutes = Math.max(0, Math.round(ms / 60000));
    if (minutes < 1) return 'under a minute';
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} h ${minutes % 60} min`;
    return `${Math.floor(hours / 24)} d ${hours % 24} h`;
  }

  const compact = n => n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : `${n}`;
  const crewTokens = n => n === null ? 'unknown' : n ? `about ${compact(n)} tokens` : 'no tokens yet';
  const hostName = (state, id) => id === 'vps' ? state.hosts?.vps?.name || 'VPS' : 'laptop';

  const timeAt = state => Date.parse(state.now) + (performance.now() - state.receivedAt);

  class Hud {
    constructor({ onFocusAgent, onBlurAgent }) {
      this.onFocusAgent = onFocusAgent;
      this.onBlurAgent = onBlurAgent;
      this.waitingIds = new Set();
      this.rows = new Map();
    }

    showClock(date, hour, season, weather) {
      const h = Math.floor(hour) % 24, m = Math.floor(hour * 60 % 60 + 1e-6);
      setText(byId('time'), `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
      setText(byId('day'), date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }));
      const part = F.sky.partOfDay(hour), look = part + weather;
      if (look === this.skyLook) return;
      this.skyLook = look;
      byId('clock').title = `${part}, ${season}`;
      const g = byId('skyIcon').getContext('2d');
      g.clearRect(0, 0, 15, 15);
      g.drawImage(skyIcon(part, weather), 0, 0);
    }

    showSilence(text, isCalm) {
      const sign = byId('silence');
      setText(sign, text);
      sign.hidden = !text;
      sign.classList.toggle('calm', isCalm);
    }

    nudge(up) { byId('hosts').classList.toggle('nudged', up); }

    showState(state) {
      const box = byId('hosts');
      const agents = state.agents || [];
      if (!box.children.length) for (const id of ['laptop', 'vps']) box.append(hostRow(id));
      for (const id of ['laptop', 'vps']) {
        const row = box.querySelector(`[data-host="${id}"]`), mine = agents.filter(a => (a.host === 'vps') === (id === 'vps'));
        setText(row.querySelector('b > span'), hostName(state, id));
        row.classList.toggle('lost', state.hosts?.[id]?.ok === false);
        const waiting = mine.filter(a => a.activity === 'waiting').length, asleep = mine.filter(a => ASLEEP.has(a.activity)).length;
        for (const [name, count, word] of [['working', mine.length - waiting - asleep, 'working'], ['waiting', waiting, 'waiting'], ['asleep', asleep, 'resting']]) {
          const cell = row.querySelector('.' + name);
          setText(cell.firstChild, String(count));
          setText(cell.lastChild, word);
          cell.classList.toggle('none', count === 0);
          cell.title = `${count} ${word}`;
          cell.setAttribute('aria-label', `${count} ${word}`);
        }
      }
      this.showRoster(state, agents);
    }

    showLoad(state) {
      for (const row of byId('hosts').children) {
        const load = window.Load.reading(state.hosts?.[row.dataset.host], timeAt(state)), cell = row.querySelector('.cpu');
        const cpu = load && window.Load.parts(load)[0];
        setText(cell, `cpu ${cpu ? window.Load.percentText(cpu.percent) : '–'}${cpu?.warning ? '!' : ''}`);
        cell.classList.toggle('high', !!cpu?.warning);
        const label = `CPU ${cpu ? window.Load.usedText(cpu) : 'no reading'}`;
        if (cell.title !== label) {
          cell.title = label;
          cell.setAttribute('aria-label', label);
        }
      }
    }

    showRoster(state, agents) {
      const list = byId('rosterList'), seen = new Set();
      for (const agent of agents) {
        seen.add(agent.id);
        let button = this.rows.get(agent.id);
        if (!button) {
          const item = document.createElement('li');
          button = document.createElement('button');
          button.type = 'button';
          button.addEventListener('focus', () => this.onFocusAgent(agent.id));
          button.addEventListener('blur', () => this.onBlurAgent());
          item.append(button);
          list.append(item);
          this.rows.set(agent.id, button);
        }
        const title = agent.title && !state.settings?.hideTitles ? `, ${agent.title}` : '';
        setText(button, `${agent.name} on ${hostName(state, agent.host)}: ${DOING[agent.activity] || agent.activity}${title}`);
      }
      for (const [id, button] of this.rows) if (!seen.has(id)) {
        button.parentElement.remove();
        this.rows.delete(id);
      }
      const waiting = agents.filter(a => a.activity === 'waiting'), fresh = waiting.filter(a => !this.waitingIds.has(a.id));
      if (fresh.length) setText(byId('announcer'), fresh.map(a => `${a.name} on ${hostName(state, a.host)} is waiting for you.`).join(' '));
      this.waitingIds = new Set(waiting.map(a => a.id));
    }

    showCard(target, anchor, state) {
      const card = byId('card'), content = target && describe(target, state);
      card.hidden = !content;
      if (!content) return;
      card.style.setProperty('--tint', content.tint);
      setText(byId('cardName'), content.name);
      setText(byId('cardTitle'), content.title || '');
      const facts = byId('cardFacts'), key = JSON.stringify(content.facts);
      if (facts.dataset.key !== key) {
        facts.dataset.key = key;
        facts.replaceChildren(...content.facts.flatMap(([term, value, urgent]) => {
          const dt = document.createElement('dt'), dd = document.createElement('dd');
          dt.textContent = term;
          dd.textContent = value;
          dd.classList.toggle('urgent', !!urgent);
          return [dt, dd];
        }));
      }
      const { offsetWidth: w, offsetHeight: h } = card, edge = 12, hudBottom = byId('hud').getBoundingClientRect().bottom + 12;
      let left = anchor.x - w / 2, top = anchor.y - h - 14;
      if (top < hudBottom) { top = Math.max(hudBottom, Math.min(anchor.y - h / 2, innerHeight - h - edge)); left = anchor.x + anchor.half + 14; }
      if (left + w > innerWidth - edge) left = top < anchor.y - h ? innerWidth - edge - w : anchor.x - anchor.half - 14 - w;
      card.style.transform = `translate(${Math.round(Math.max(edge, Math.min(left, innerWidth - edge - w)))}px, ${Math.round(top)}px)`;
    }
  }

  function hostRow(id) {
    const row = document.createElement('div'), name = document.createElement('b'), cpu = document.createElement('span'), counts = document.createElement('div');
    row.className = 'host';
    row.dataset.host = id;
    counts.className = 'counts';
    for (const kind of ['working', 'waiting', 'asleep']) {
      const cell = document.createElement('span');
      cell.className = kind;
      cell.setAttribute('role', 'img');
      cell.append(document.createElement('b'), document.createElement('i'));
      counts.append(cell);
    }
    name.append(document.createElement('span'));
    cpu.className = 'cpu';
    cpu.setAttribute('role', 'img');
    row.append(name, cpu, counts);
    return row;
  }

  function describe({ kind, id }, state) {
    const now = timeAt(state);
    if (kind === 'agent') {
      const agent = state.agents.find(a => a.id === id);
      if (!agent) return null;
      const facts = [['doing', DOING[agent.activity] || agent.activity, agent.activity === 'waiting' || agent.activity === 'error']];
      if (agent.since) facts.push(['for', span(now - Date.parse(agent.since))]);
      const member = agent.harness === 'hermes' && state.crew?.members.find(m => m.name === agent.name);
      if (member) facts.push(['today', crewTokens(member.tokens)]);
      if (agent.model) facts.push(['model', agent.model]);
      facts.push(['with', F.harnessOf(agent.harness).label], ['on', hostName(state, agent.host)]);
      return { name: agent.name, title: state.settings?.hideTitles ? '' : agent.title, facts, tint: F.harnessOf(agent.harness).ramp[2] };
    }
    if (kind === 'host') return describeHost(id, state, now);
    const limit = (state.limits || []).find(l => l.id === id);
    const tint = F.PROVIDER[id].ramp[2];
    if (!limit) return { name: F.PROVIDER[id].lines.join(' '), title: 'No limit data yet.', facts: [], tint };
    const facts = [], today = limit.today || {};
    if (kind === 'limit') for (const w of limit.windows || []) {
      const used = w.usedPercent, resets = w.resetsAt ? `, resets in ${span(Date.parse(w.resetsAt) - now)}` : '';
      facts.push([w.label, used === null || used === undefined ? 'unknown' : `${+(100 - used).toFixed(1)}% left${resets}`, used >= 90]);
    }
    facts.push(['today', today.tokens === null || today.tokens === undefined ? 'unknown' : `${limit.estimated ? 'about ' : ''}${compact(today.tokens)} tokens`]);
    if (kind === 'crop' && today.requests !== null && today.requests !== undefined) facts.push(['requests', String(today.requests)]);
    const note = limit.note || (limit.status === 'stale' ? 'These numbers are old.' : limit.status === 'unavailable' ? 'No numbers right now.' : '');
    return { name: kind === 'crop' ? `${limit.name} crops` : limit.name, title: note, facts, tint };
  }

  function describeHost(id, state, now) {
    const host = state.hosts?.[id] || {}, mine = state.agents.filter(a => (a.host === 'vps') === (id === 'vps'));
    const facts = [['link', host.ok === false ? 'offline' : 'connected', host.ok === false], ['agents', String(mine.length)]];
    if (host.seenAt) facts.push(['seen', `${span(now - Date.parse(host.seenAt))} ago`]);
    const load = window.Load.reading(host, now);
    if (load) for (const part of window.Load.parts(load)) facts.push([part.name.toLowerCase(), window.Load.usedText(part), !!part.warning]);
    else facts.push(['load', 'no reading']);
    if (id === 'vps' && state.crew) facts.push(['crew today', crewTokens(state.crew.tokens)]);
    const asleep = mine.filter(a => a.activity === 'sleeping').map(a => a.name);
    if (asleep.length) facts.push(['asleep', tally(asleep)]);
    return { name: hostName(state, id), title: host.note || '', facts, tint: id === 'vps' ? '#3f7577' : '#bd4a45' };
  }

  function tally(names) {
    const counts = new Map();
    for (const n of names) counts.set(n, (counts.get(n) || 0) + 1);
    return [...counts].map(([n, c]) => c > 1 ? `${n} x${c}` : n).join(', ');
  }

  function skyIcon(part, weather) {
    const p = new F.Pix(15, 15), { gold, fire, white } = F.C;
    if (part === 'night') {
      p.ellipse(7, 7, 5, 5, '#f7ecc0').ellipse(9.4, 5.6, 4.2, 4.2, null);
      for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) if (((x - 9.6) / 4.3) ** 2 + ((y - 5.4) / 4.3) ** 2 <= 1) p.clear(x, y);
      p.outline(F.INK);
      p.set(12, 3, gold[2]).set(11, 9, gold[2]);
    } else {
      const low = part !== 'day', core = low ? fire[1] : gold[2];
      p.ellipse(7, 7, 3.6, 3.6, core).set(6, 5, gold[3]).set(5, 6, gold[3]).outline(F.INK);
      for (const [x, y] of [[7, 0], [7, 14], [0, 7], [14, 7], [2, 2], [12, 2], [2, 12], [12, 12]]) p.set(x, y, low ? fire[2] : gold[1]);
      if (low) p.rect(0, 10, 15, 5, null).rect(1, 11, 13, 1, F.INK).rect(3, 13, 9, 1, F.INK);
    }
    if (weather === 'rain' || weather === 'snow') {
      const cloud = new F.Pix(15, 15).ellipse(5, 8, 3, 2.4, white).ellipse(9, 7, 3.6, 3, white).rect(3, 9, 9, 1, '#cfd6e2').outline(F.INK).canvas(), c = p.canvas(), g = c.getContext('2d');
      g.drawImage(cloud, 0, 0);
      g.fillStyle = weather === 'rain' ? '#3f97d0' : '#7fa8d8';
      for (const x of [3, 7, 11]) g.fillRect(x, 12, 1, weather === 'rain' ? 3 : 1);
      return c;
    }
    return p.canvas();
  }

  Object.assign(F, { Hud, span });
})(window.Farm);
