// ARENA viewer — plays recorded replay JSONs with commentary, and keeps the
// tournament state (index.json) live-updated by polling, so spectators can
// watch the league progress without reloading.

const POLL_MS = 45000;
const COLORS = ['#ff9f43', '#4fc3f7'];

const $ = (id) => document.getElementById(id);
const canvas = $('arena-canvas');
const ctx = canvas.getContext('2d');

let index = null;          // replays/index.json
let indexRaw = '';
let seenFeed = new Set();  // feed keys already rendered once
let firstLoad = true;

// playback state
let replay = null, commentary = [], duration = 0, fps = 30;
let playing = false, speed = 1, time = 0, lastTs = 0;
let activeMatchId = null;

init();

async function init() {
  setupControls();
  await refreshIndex();
  setInterval(refreshIndex, POLL_MS);
  requestAnimationFrame(loop);
  tryHashLink();
  window.addEventListener('hashchange', tryHashLink);
}

function tryHashLink() {
  const m = location.hash.match(/#m=([\w-]+)/);
  if (m && index && (!replay || activeMatchId !== m[1]) && findMatch(m[1])) {
    selectMatchById(m[1]);
  }
}

async function refreshIndex() {
  try {
    const res = await fetch('replays/index.json?ts=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const raw = await res.text();
    if (raw === indexRaw) return;
    indexRaw = raw;
    index = JSON.parse(raw);
    renderSide();
    if (!replay) tryHashLink();
  } catch (e) { /* offline or mid-push; retry on next poll */ }
}

// ---------- side pane ----------

function renderSide() {
  if (!index) return;
  $('status-badge').textContent = index.statusText || '';

  // scoreboard
  const sb = $('scoreboard');
  const score = index.score || {};
  sb.innerHTML = '<h2>スコアボード</h2><table>' +
    (index.players || []).map((p, i) =>
      `<tr><td><span class="dot" style="background:${COLORS[i]}"></span>` +
      `<span class="pname">${esc(p.label)}</span><div class="sub">${esc(p.model || '')}${p.botName ? ' — ' + esc(p.botName) : ''}</div></td>` +
      `<td class="pts">${score[p.id] ?? 0}</td></tr>`
    ).join('') + '</table>' +
    (index.scoreNote ? `<div class="sub">${esc(index.scoreNote)}</div>` : '');

  // live feed
  const feed = $('feed');
  const items = (index.feed || []).slice().reverse();
  feed.innerHTML = '<h2>進行ログ(自動更新)</h2><ul id="feed-list">' +
    items.map((f) => {
      const key = (f.time || '') + f.text;
      const isNew = !firstLoad && !seenFeed.has(key);
      const link = f.match ? ` <a data-m="${esc(f.match)}">▶ 観る</a>` : '';
      return `<li class="${isNew ? 'new' : ''}"><span class="ft">${esc(fmtTime(f.time))}</span>${esc(f.text)}${link}</li>`;
    }).join('') + '</ul>';
  items.forEach(f => seenFeed.add((f.time || '') + f.text));
  feed.querySelectorAll('a[data-m]').forEach(a =>
    a.addEventListener('click', () => selectMatchById(a.dataset.m)));

  // rounds
  const rounds = $('rounds');
  rounds.innerHTML = '<h2>ラウンド</h2>' + (index.rounds || []).slice().reverse().map(r => {
    const stLabel = { upcoming: '予定', dev: '開発中', live: '進行中', done: '完了' }[r.status] || r.status;
    return `<div class="round" data-r="${r.n}">
      <div class="rhead" data-r="${r.n}"><h3>${esc(r.title)}</h3><span class="rstatus ${r.status}">${stLabel}</span></div>
      ${(r.matches || []).map(m =>
        `<button class="match-btn ${m.id === activeMatchId ? 'active' : ''}" data-m="${esc(m.id)}">
           <span>${esc(m.label)}</span><span class="res">${esc(m.result || '')}</span></button>`).join('')}
    </div>`;
  }).join('');
  rounds.querySelectorAll('.match-btn').forEach(b =>
    b.addEventListener('click', () => selectMatchById(b.dataset.m)));
  rounds.querySelectorAll('.rhead').forEach(h =>
    h.addEventListener('click', () => showRoundInfo(Number(h.dataset.r))));

  firstLoad = false;
  if (!replay) drawIdle();
}

function showRoundInfo(n) {
  const r = (index.rounds || []).find(x => x.n === n);
  if (!r) return;
  const ri = $('round-info');
  const players = index.players || [];
  let html = `<h2>ラウンド詳細</h2><h3>${esc(r.title)}</h3>`;
  if (r.intro) html += `<div class="block">${esc(r.intro)}</div>`;
  if (r.rules) html += `<div class="block"><b>ルール</b><pre>${esc(r.rules)}</pre></div>`;
  if (r.comments) {
    html += '<div class="block"><b>選手コメント</b>' + players.map((p, i) =>
      r.comments[p.id] ? `<div class="speech p${i}"><b>${esc(p.label)}</b>: ${esc(r.comments[p.id])}</div>` : ''
    ).join('') + '</div>';
  }
  if (r.recap) html += `<div class="block"><b>総評</b><pre>${esc(r.recap)}</pre></div>`;
  ri.innerHTML = html;
  ri.classList.remove('hidden');
}

function findMatch(id) {
  for (const r of index?.rounds || []) {
    const m = (r.matches || []).find(m => m.id === id);
    if (m) return { r, m };
  }
  return null;
}

// ---------- replay loading ----------

async function selectMatchById(id) {
  const hit = findMatch(id);
  if (!hit) return;
  const { r, m } = hit;
  try {
    const rep = await (await fetch(m.replay + '?ts=' + Date.now(), { cache: 'no-store' })).json();
    let com = [];
    if (m.commentary) {
      try {
        const c = await (await fetch(m.commentary + '?ts=' + Date.now(), { cache: 'no-store' })).json();
        com = c.lines || [];
      } catch (e) { /* commentary optional */ }
    }
    loadReplay(rep, com);
    activeMatchId = id;
    history.replaceState(null, '', '#m=' + id);
    $('match-title').textContent = `${r.title} — ${m.label}` + (m.result ? `|${m.result}` : '');
    renderSide();
    showRoundInfo(r.n);
  } catch (e) {
    $('match-title').textContent = 'リプレイの読み込みに失敗しました: ' + m.replay;
  }
}

function loadReplay(rep, com) {
  replay = rep;
  commentary = (com || []).slice().sort((a, b) => a.t - b.t);
  fps = rep.meta.fps || 30;
  duration = (rep.frames.length - 1) / fps;
  time = 0; playing = true; lastTs = 0;
  $('controls').classList.remove('hidden');
  $('overlay-msg').classList.add('hidden');
  $('btn-play').textContent = '⏸';
  renderMarkers();
  renderEventFeed();
  setCommentary(null);
}

// ---------- playback ----------

function setupControls() {
  $('btn-play').addEventListener('click', togglePlay);
  $('btn-restart').addEventListener('click', () => { time = 0; playing = true; $('btn-play').textContent = '⏸'; });
  document.querySelectorAll('.speed').forEach(b => b.addEventListener('click', () => {
    speed = Number(b.dataset.s);
    document.querySelectorAll('.speed').forEach(x => x.classList.toggle('active', x === b));
  }));
  $('seek').addEventListener('input', () => {
    if (!replay) return;
    time = (Number($('seek').value) / 1000) * duration;
    draw();
  });
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && replay) { e.preventDefault(); togglePlay(); }
  });
}

function togglePlay() {
  if (!replay) return;
  if (!playing && time >= duration) time = 0;
  playing = !playing;
  $('btn-play').textContent = playing ? '⏸' : '▶';
}

function loop(ts) {
  requestAnimationFrame(loop);
  if (!replay) return;
  if (playing) {
    if (lastTs) time += ((ts - lastTs) / 1000) * speed;
    if (time >= duration) { time = duration; playing = false; $('btn-play').textContent = '▶'; }
  }
  lastTs = ts;
  draw();
}

// ---------- rendering ----------

function setupCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const w = replay ? replay.meta.arena.w : 640, h = replay ? replay.meta.arena.h : 640;
  if (canvas.width !== w * dpr) {
    canvas.width = w * dpr; canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function stride() { return (replay.meta.format || 1) >= 2 ? 6 : 5; }

function botAt(fi, i) {
  const f = replay.frames[fi];
  const s = stride(), o = i * s;
  return {
    x: f[o], y: f[o + 1], angle: f[o + 2], hp: f[o + 3], energy: f[o + 4],
    flags: s >= 6 ? f[o + 5] : 0,
  };
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function drawIdle() {
  const { w, h } = setupCanvas();
  ctx.fillStyle = '#0b0d10'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#2c323c'; ctx.setLineDash([6, 8]);
  ctx.beginPath(); ctx.arc(w / 2, h / 2, 250, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#8b95a3'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('ARENA — 試合を選ぶとここで再生されます', w / 2, h / 2);
}

function draw() {
  if (!replay) return;
  const { w, h } = setupCanvas();
  const meta = replay.meta;
  const lastFi = replay.frames.length - 1;
  const ft = Math.min(time * fps, lastFi);
  const i0 = Math.floor(ft), i1 = Math.min(i0 + 1, lastFi), fr = ft - i0;

  ctx.fillStyle = '#0b0d10'; ctx.fillRect(0, 0, w, h);

  // arena
  if (meta.arena.ring > 0) {
    ctx.fillStyle = '#14171c';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, meta.arena.ring, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#49556a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, meta.arena.ring, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#242b36'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, 40, 0, Math.PI * 2); ctx.stroke();
  } else {
    ctx.strokeStyle = '#49556a'; ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, w - 4, h - 4);
  }

  // trails
  for (let i = 0; i < 2; i++) {
    const n = 40, start = Math.max(0, i0 - n);
    ctx.lineWidth = 2;
    for (let f = start; f < i0; f++) {
      const b0 = botAt(f, i), b1 = botAt(f + 1, i);
      ctx.strokeStyle = COLORS[i] + Math.floor(((f - start) / n) * 60 + 8).toString(16).padStart(2, '0');
      ctx.beginPath(); ctx.moveTo(b0.x, b0.y); ctx.lineTo(b1.x, b1.y); ctx.stroke();
    }
  }

  // event effects (events within 0.35s before `time`)
  const tNow = time;
  for (const e of replay.events) {
    const age = tNow - e.t;
    if (age < 0 || age > 0.35) continue;
    const k = age / 0.35;
    if (e.type === 'dash' && e.who >= 0) {
      const b = interpBot(i0, i1, fr, e.who);
      ctx.strokeStyle = COLORS[e.who]; ctx.globalAlpha = 1 - k; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y, 24 + k * 26, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (e.type === 'clash' || e.type === 'hit' || e.type === 'dashHit') {
      const a0 = interpBot(i0, i1, fr, 0), b0 = interpBot(i0, i1, fr, 1);
      const mx = (a0.x + b0.x) / 2, my = (a0.y + b0.y) / 2;
      ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = (1 - k) * 0.9; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(mx, my, 8 + k * 34, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // projectiles (from frame i0)
  const f0 = replay.frames[i0];
  const pOff = 2 * stride();
  const nProj = f0[pOff] || 0;
  ctx.fillStyle = '#ffe8c2';
  for (let p = 0; p < nProj; p++) {
    const px = f0[pOff + 1 + p * 2], py = f0[pOff + 2 + p * 2];
    ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
  }

  // robots
  for (let i = 0; i < 2; i++) {
    const b = interpBot(i0, i1, fr, i);
    const R = meta.bots[i].radius || 22;
    const dead = b.hp <= 0 && meta.mode !== 'sumo';
    ctx.globalAlpha = dead ? 0.35 : 1;
    ctx.fillStyle = COLORS[i];
    ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#0b0d10'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x + Math.cos(b.angle) * (R - 2), b.y + Math.sin(b.angle) * (R - 2)); ctx.stroke();
    // shield stance (guard flag)
    if (b.flags & 1) {
      ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(b.x, b.y, R + 7, b.angle - 2.1, b.angle + 2.1); ctx.stroke();
    }
    // name tag
    ctx.fillStyle = '#d8dde5'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(meta.bots[i].name, b.x, b.y - R - 8);
    ctx.globalAlpha = 1;
  }

  // arm swing flashes
  for (const e of replay.events) {
    const age = tNow - e.t;
    if (age < 0 || age > 0.25) continue;
    if ((e.type === 'swing' || e.type === 'armHit') && e.who >= 0) {
      const b = interpBot(i0, i1, fr, e.who);
      const R = (meta.bots[e.who].radius || 22) + 28;
      const k = age / 0.25;
      ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = (1 - k);
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(b.x, b.y, R, b.angle - 1.0 + k * 0.6, b.angle + 1.0 - k * 0.2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // HUD bars
  for (let i = 0; i < 2; i++) {
    const b = botAt(i0, i);
    const x = i === 0 ? 14 : w - 14 - 150;
    ctx.textAlign = i === 0 ? 'left' : 'right';
    ctx.fillStyle = COLORS[i]; ctx.font = 'bold 13px sans-serif';
    ctx.fillText(meta.bots[i].name, i === 0 ? x : w - 14, 24);
    let y = 32;
    if (meta.mode !== 'sumo') { bar(x, y, 150, 8, b.hp / (meta.bots[i].maxHp || 100), COLORS[i], 'HP'); y += 14; }
    bar(x, y, 150, 6, b.energy / 100, '#8f9bad', 'EN');
    const mods = meta.bots[i].modules || [];
    if (mods.length) {
      ctx.fillStyle = '#8b95a3'; ctx.font = '10px sans-serif';
      ctx.fillText(mods.join(' / '), i === 0 ? x : w - 14, y + 16);
    }
  }

  // end overlay
  const ov = $('overlay-msg');
  if (time >= duration - 0.01 && meta.result) {
    const r = meta.result;
    const reasonJp = { ringout: '場外', ko: 'KO', timeout: '判定' }[r.reason] || r.reason;
    ov.textContent = r.winner < 0 ? `引き分け(${reasonJp})`
      : `${meta.bots[r.winner].name} の勝ち!(${reasonJp} ${r.time}s)`;
    ov.style.color = r.winner < 0 ? '#d8dde5' : COLORS[r.winner];
    ov.classList.remove('hidden');
  } else ov.classList.add('hidden');

  // controls + commentary sync
  $('seek').value = Math.round((time / duration) * 1000);
  $('time-label').textContent = `${time.toFixed(1)}s / ${duration.toFixed(1)}s`;
  let cur = null;
  for (const c of commentary) { if (c.t <= time) cur = c; else break; }
  setCommentary(cur);
}

function interpBot(i0, i1, fr, i) {
  const b0 = botAt(i0, i), b1 = botAt(i1, i);
  return {
    x: b0.x + (b1.x - b0.x) * fr,
    y: b0.y + (b1.y - b0.y) * fr,
    angle: lerpAngle(b0.angle, b1.angle, fr),
    hp: b0.hp, energy: b0.energy,
  };
}

function bar(x, y, w, h, ratio, color, label) {
  ctx.fillStyle = '#242b36'; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, ratio)), h);
}

function setCommentary(c) {
  const el = $('commentary-text');
  if (!c) {
    if (el.dataset.cur !== '') { el.dataset.cur = ''; el.textContent = '…'; el.className = ''; }
    return;
  }
  const key = c.t + c.text;
  if (el.dataset.cur === key) return;
  el.dataset.cur = key;
  el.textContent = c.text;
  el.className = c.kind === 'big' ? 'big' : '';
}

// ---------- markers & event feed ----------

const EV_JP = {
  dash: 'ダッシュ!', fire: '発射', hit: '被弾!', dashHit: 'ダッシュヒット!',
  clash: '激突', edge: '場外ピンチ', out: '場外!!', ko: 'KO!!', end: '試合終了',
  swing: 'アーム振り!', armHit: 'アーム直撃!!', guardBlock: '攻撃、シールドに阻まれる!',
  strikes: 'ボット不調(エラー/タイムアウト)',
};

function renderMarkers() {
  const mk = $('markers');
  const important = replay.events.filter(e => ['out', 'ko', 'hit', 'dashHit', 'armHit', 'guardBlock', 'clash'].includes(e.type));
  mk.innerHTML = important.map(e =>
    `<i style="left:${(e.t / duration) * 100}%"></i>`).join('');
}

function renderEventFeed() {
  const feed = $('event-feed');
  const evs = replay.events.filter(e => e.type !== 'edge' || true);
  feed.innerHTML = evs.map((e, idx) => {
    const who = e.who >= 0 ? `<b class="p${e.who}">${esc(replay.meta.bots[e.who].name)}</b> ` : '';
    const extra = e.damage ? ` -${e.damage}` : e.impact ? `(強度${e.impact})` : '';
    return `<div class="ev" data-t="${e.t}"><span class="t">${e.t.toFixed(1)}s</span>${who}${EV_JP[e.type] || e.type}${extra}</div>`;
  }).join('');
  feed.querySelectorAll('.ev').forEach(d =>
    d.addEventListener('click', () => { time = Math.max(0, Number(d.dataset.t) - 1); draw(); }));
}

// ---------- utils ----------

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

drawIdle();
