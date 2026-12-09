// =====================================================================
//  콩알포 대작전 — 2D 턴제 포격 대전 (외부 그림 파일 없이 전부 코드로 그림)
// =====================================================================
'use strict';
(() => {
  // ------------------------------------------------------------------
  // 상수
  // ------------------------------------------------------------------
  const W = 1600, H = 900;              // 월드 크기
  const GRAV = 0.24, POW_K = 0.19, WIND_K = 0.003;
  const STEP = 1000 / 60;               // 고정 시뮬레이션 간격(결정적 계산)
  const TURN_SEC = 20;
  const FUEL_MAX = 110;
  const INK = '#2b2b3a';
  const FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif';
  const PLAYER_COLORS = [
    { main: '#ff6b6b', dark: '#b83a3a', label: '빨강' },
    { main: '#4dabf7', dark: '#1c6fb8', label: '파랑' },
    { main: '#ffd43b', dark: '#c99700', label: '노랑' },
    { main: '#8ce99a', dark: '#2f9e44', label: '초록' },
  ];
  const GREY = { main: '#a9adbb', dark: '#6b6f80' };
  const TANK_TYPES = {
    basic: { name: '뚝딱이', desc: '든든한 기본형', dmg: 34, r: 42 },
    rapid: { name: '따다닥', desc: '작은 포탄 2연발', dmg: 20, r: 30, shots: 2 },
    drill: { name: '송곳이', desc: '땅 뚫고 들어가 펑', dmg: 38, r: 36, drill: 46 },
    heal:  { name: '포근이', desc: '가끔 체력 +15', dmg: 29, r: 38, heal: 15, healChance: 40 },
  };
  const TYPE_KEYS = Object.keys(TANK_TYPES);
  const SPECIAL = { dmg: 58, r: 82 };
  const CPU_NAMES = ['깡통봇', '삐약봇', '덜컹봇'];

  // 기기마다 삼각함수 결과가 미세하게 다를 수 있어 표로 반올림해 둔다 (온라인 동기화용)
  const COS = [], SIN = [];
  for (let a = 0; a <= 90; a++) {
    const r = a * Math.PI / 180;
    COS[a] = Math.round(Math.cos(r) * 1e8) / 1e8;
    SIN[a] = Math.round(Math.sin(r) * 1e8) / 1e8;
  }

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const q4 = (v) => Math.round(v * 4) / 4;
  const now = () => performance.now();
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 무시 */ } },
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(a, b) {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) | 0, 0xc2b2ae35);
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
  }
  const windFor = (seed, turn) => (hash2(seed, turn * 7 + 1) % 25) - 12;

  // ------------------------------------------------------------------
  // 소리 (Web Audio 합성음)
  // ------------------------------------------------------------------
  const Sfx = (() => {
    let ac = null, master = null, noiseBuf = null;
    let muted = store.get('kongal-mute', '0') === '1';
    function unlock() {
      try {
        if (!ac) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          ac = new AC();
          master = ac.createGain();
          master.gain.value = muted ? 0 : 0.6;
          master.connect(ac.destination);
          const len = ac.sampleRate * 1.5;
          noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
          const d = noiseBuf.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        }
        if (ac.state === 'suspended') ac.resume();
      } catch (e) { /* 무시 */ }
    }
    const ok = () => ac && !muted && ac.state === 'running';
    function noise(dur, f0, f1, vol, type) {
      const t = ac.currentTime;
      const src = ac.createBufferSource(); src.buffer = noiseBuf;
      const f = ac.createBiquadFilter(); f.type = type || 'lowpass';
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t); src.stop(t + dur + 0.05);
    }
    function tone(type, f0, f1, dur, vol, delay) {
      const t = ac.currentTime + (delay || 0);
      const o = ac.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.05);
    }
    return {
      unlock,
      get muted() { return muted; },
      toggle() {
        muted = !muted; store.set('kongal-mute', muted ? '1' : '0');
        if (master) master.gain.value = muted ? 0 : 0.6;
        return muted;
      },
      fire(big) { if (!ok()) return; tone('square', big ? 260 : 420, 70, 0.2, 0.22); noise(0.18, 3500, 300, 0.4); },
      boom(big) {
        if (!ok()) return;
        noise(big ? 1.3 : 0.75, big ? 1500 : 2000, 50, big ? 1.0 : 0.85);
        tone('sine', big ? 95 : 130, 28, big ? 0.9 : 0.5, 0.9);
      },
      thud() { if (ok()) tone('sine', 150, 45, 0.18, 0.5); },
      tick() { if (ok()) tone('square', 900, 900, 0.05, 0.1); },
      click() { if (ok()) tone('triangle', 600, 950, 0.07, 0.18); },
      heal() { if (ok()) [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.15, 0.22, i * 0.08)); },
      win() { if (ok()) [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone('square', f, f, 0.15, 0.13, i * 0.11)); },
      drill() { if (ok()) noise(0.3, 1200, 250, 0.35, 'bandpass'); },
      splash() { if (ok()) noise(0.6, 2500, 200, 0.45, 'highpass'); },
      turn() { if (ok()) { tone('triangle', 660, 660, 0.09, 0.15); tone('triangle', 990, 990, 0.12, 0.15, 0.09); } },
    };
  })();

  // ------------------------------------------------------------------
  // 탱크 그리기 (원점 = 바닥 중앙, 단위 = 월드 픽셀)
  // ------------------------------------------------------------------
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function drawTank(c, type, col, facing, angle, slope, opt) {
    opt = opt || {};
    c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = INK; c.lineWidth = 2.2;
    // 포신·포탑 (경사와 무관하게 실제 발사 각도로)
    c.save(); c.translate(0, -15);
    c.save();
    const a = angle * Math.PI / 180;
    c.rotate(facing === 1 ? -a : Math.PI + a);
    if (type === 'rapid') {
      rr(c, 0, -4.6, 21, 3.8, 1.6); c.fillStyle = '#6c6f80'; c.fill(); c.stroke();
      rr(c, 0, 0.8, 21, 3.8, 1.6); c.fill(); c.stroke();
      rr(c, 7, -6, 4, 12, 1.5); c.fillStyle = col.dark; c.fill(); c.stroke();
    } else if (type === 'drill') {
      rr(c, 0, -3, 15, 6, 2); c.fillStyle = '#6c6f80'; c.fill(); c.stroke();
      c.beginPath(); c.moveTo(13, -5.5); c.lineTo(27, 0); c.lineTo(13, 5.5); c.closePath();
      c.fillStyle = '#e3e6ef'; c.fill(); c.stroke();
      c.beginPath(); c.moveTo(16.5, -4.2); c.lineTo(18.5, 3.6); c.moveTo(20.5, -2.7); c.lineTo(22, 2.3); c.stroke();
    } else if (type === 'heal') {
      rr(c, 0, -2.6, 18, 5.2, 2); c.fillStyle = '#6c6f80'; c.fill(); c.stroke();
      c.beginPath(); c.arc(21, 0, 3.8, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.stroke();
    } else {
      rr(c, 0, -3.2, 21, 6.4, 2); c.fillStyle = '#6c6f80'; c.fill(); c.stroke();
      rr(c, 18, -4.6, 6.5, 9.2, 2); c.fillStyle = '#4a4c5a'; c.fill(); c.stroke();
    }
    c.restore();
    // 포탑 지붕
    if (type === 'rapid') {
      rr(c, -9.5, -8, 19, 10, 3); c.fillStyle = col.main; c.fill(); c.stroke();
      c.beginPath(); c.moveTo(-5, -5); c.lineTo(-5, -1); c.moveTo(-1.5, -5); c.lineTo(-1.5, -1); c.moveTo(2, -5); c.lineTo(2, -1); c.stroke();
    } else if (type === 'drill') {
      c.beginPath(); c.moveTo(-9.5, 2); c.quadraticCurveTo(-9, -8, 0, -13); c.quadraticCurveTo(9, -8, 9.5, 2); c.closePath();
      c.fillStyle = col.main; c.fill(); c.stroke();
      c.beginPath(); c.arc(0, -13, 2, 0, Math.PI * 2); c.fillStyle = '#e3e6ef'; c.fill(); c.stroke();
    } else if (type === 'heal') {
      c.beginPath(); c.arc(0, 1, 9, Math.PI, 0); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.stroke();
      c.fillStyle = col.main === GREY.main ? '#888' : '#ff5c7a';
      c.fillRect(-1.7, -7, 3.4, 7); c.fillRect(-4.5, -4.8, 9, 3.2);
    } else {
      c.beginPath(); c.arc(0, 1, 9, Math.PI, 0); c.closePath(); c.fillStyle = col.main; c.fill(); c.stroke();
      rr(c, -3.5, -9.5, 7, 3, 1.2); c.fillStyle = col.dark; c.fill(); c.stroke();
    }
    c.restore();
    // 몸체 (경사 따라 기울임)
    c.save(); c.rotate(slope);
    rr(c, -18, -9, 36, 10, 5); c.fillStyle = '#55576a'; c.fill(); c.stroke();
    c.fillStyle = '#c9ccd8';
    for (const wx of [-11, -3.7, 3.7, 11]) { c.beginPath(); c.arc(wx, -4, 2.6, 0, Math.PI * 2); c.fill(); }
    c.beginPath(); c.moveTo(-16, -8); c.lineTo(-12.5, -18.5); c.lineTo(12.5, -18.5); c.lineTo(16, -8); c.closePath();
    c.fillStyle = col.main; c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.5)'; rr(c, -10.5, -17, 8, 2.4, 1.2); c.fill();
    // 눈
    const ex = facing * 6;
    for (const o of [-3.3, 3.3]) {
      const x = ex + o;
      if (opt.dead) {
        c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(x - 2, -14.2); c.lineTo(x + 2, -10.2); c.moveTo(x + 2, -14.2); c.lineTo(x - 2, -10.2); c.stroke();
        c.lineWidth = 2.2;
      } else if (opt.blink) {
        c.lineWidth = 1.6; c.beginPath(); c.moveTo(x - 2.2, -12.2); c.lineTo(x + 2.2, -12.2); c.stroke(); c.lineWidth = 2.2;
      } else {
        c.beginPath(); c.arc(x, -12.2, 2.8, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
        c.lineWidth = 1.3; c.stroke(); c.lineWidth = 2.2;
        c.beginPath(); c.arc(x + facing * 1, -12, 1.4, 0, Math.PI * 2); c.fillStyle = INK; c.fill();
      }
    }
    c.restore();
  }

  // ------------------------------------------------------------------
  // 지형 생성 (방마다 같은 시드 → 같은 지형)
  // ------------------------------------------------------------------
  function genTerrain(seed, n) {
    const rnd = mulberry32(seed ^ 0x5bd1e995);
    const t = new Float64Array(W);
    for (let i = 0; i < W; i++) t[i] = H * 0.6;
    const oct = [[430, 165], [210, 80], [95, 30], [44, 9]];
    for (const [cell, amp] of oct) {
      const cnt = Math.ceil(W / cell) + 2, v = [];
      for (let k = 0; k < cnt; k++) v.push(rnd() * 2 - 1);
      for (let i = 0; i < W; i++) {
        const f = i / cell, k = Math.floor(f);
        let u = f - k; u = u * u * (3 - 2 * u);
        t[i] += amp * (v[k] * (1 - u) + v[k + 1] * u);
      }
    }
    // 큰 언덕 또는 계곡 하나
    const fx = 300 + rnd() * (W - 600), fw = 130 + rnd() * 170, fd = (rnd() < 0.55 ? 1 : -1) * (90 + rnd() * 120);
    for (let i = 0; i < W; i++) {
      const d = (i - fx) / fw;
      if (d > -1 && d < 1) { const k = 1 - d * d; t[i] += fd * k * k; }
    }
    for (let i = 0; i < W; i++) t[i] = q4(clamp(t[i], H * 0.27, H * 0.87));
    // 시작 위치
    const xs = [];
    const perm = [];
    for (let i = 0; i < n; i++) perm.push(i);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp; }
    for (let i = 0; i < n; i++) {
      const slot = perm[i];
      let x = Math.round(120 + (W - 240) * (slot + 0.5) / n + (rnd() - 0.5) * 80);
      x = clamp(x, 60, W - 60);
      xs.push(x);
      const level = t[x];
      for (let k = -28; k <= 28; k++) {
        const ix = x + k; if (ix < 0 || ix >= W) continue;
        const a = Math.abs(k), w = a <= 16 ? 1 : 1 - (a - 16) / 12;
        t[ix] = q4(t[ix] * (1 - w) + level * w);
      }
    }
    const first = Math.floor(rnd() * n);
    return { terrain: t, xs, first };
  }

  // ------------------------------------------------------------------
  // 게임 상태
  // ------------------------------------------------------------------
  let G = null;
  let demoTerrain = genTerrain(12345, 2).terrain;
  let decor = makeDecor(777);

  function makeDecor(seed) {
    const r = mulberry32(seed);
    const pebbles = [];
    for (let i = 0; i < 260; i++) pebbles.push({ x: Math.floor(r() * W), y: H * 0.3 + r() * H * 0.75, r: 2 + r() * 5, c: r() < 0.5 ? '#9c5f30' : '#d99a5e' });
    const clouds = [];
    for (let i = 0; i < 9; i++) clouds.push({ x: r() * 2600 - 500, y: 40 + r() * 260, s: 0.6 + r() * 0.9, sp: 4 + r() * 8 });
    const hillA = [], hillB = [];
    const p1 = r() * 6, p2 = r() * 6;
    for (let i = 0; i <= 64; i++) {
      const x = i / 64;
      hillA.push(0.55 + 0.08 * Math.sin(x * 9 + p1) + 0.05 * Math.sin(x * 23 + p2));
      hillB.push(0.66 + 0.06 * Math.sin(x * 13 + p2) + 0.04 * Math.sin(x * 31 + p1));
    }
    return { pebbles, clouds, hillA, hillB };
  }

  function supportAt(x) {
    const t = G.terrain;
    let m = Infinity;
    for (let k = x - 6; k <= x + 6; k++) {
      const v = t[k < 0 ? 0 : k >= W ? W - 1 : k];
      if (v < m) m = v;
    }
    return m;
  }

  // players: [{name, type, ai, id}]
  function buildGame(seed, players, mode) {
    const n = players.length;
    const gen = genTerrain(seed, n);
    G = {
      seed, mode, terrain: gen.terrain, turnNo: 0, cur: (gen.first - 1 + n) % n,
      wind: 0, phase: 'intro', introUntil: now() + 1100,
      shells: [], spawnQ: [], settle: 0, charging: false, power: 0, powDir: 1, specialArmed: false,
      turnStart: now(), timeoutDone: false, lastTickSec: -1, winner: null, banner: null,
      remoteAim: null, lastBoom: null, resultShown: false, simTick: 0,
      tanks: [],
    };
    G.tanks = players.map((p, i) => ({
      idx: i, name: p.name, type: TANK_TYPES[p.type] ? p.type : 'basic', ai: !!p.ai, id: p.id || null,
      col: PLAYER_COLORS[i % 4], x: gen.xs[i], y: 0, vy: 0, falling: false, fallFrom: 0,
      hp: 100, alive: true, gone: false, facing: gen.xs[i] < W / 2 ? 1 : -1, angle: 45, angleF: 45,
      fuel: FUEL_MAX, specialUsed: false, lastPower: null, hurt: 0, deathCause: null,
      blinkAt: now() + 1000 + Math.random() * 3000,
    }));
    for (const t of G.tanks) t.y = supportAt(t.x);
    decor = makeDecor(seed);
    FX.parts.length = 0; FX.rings.length = 0; FX.texts.length = 0;
    const me = G.tanks.find((t) => isHumanTank(t)) || G.tanks[0];
    cam.x = me.x; cam.y = me.y - 100; cam.manualUntil = 0;
    AI.st = null;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    showScreen(null);
    layout();
  }

  function isHumanTank(t) {
    if (!G) return false;
    if (G.mode === 'online') return t.id === ON.myId;
    return !t.ai;
  }
  function curTank() { return G ? G.tanks[G.cur] : null; }
  function canControlNow() {
    const t = curTank();
    return !!(G && G.phase === 'aim' && t && t.alive && isHumanTank(t));
  }

  // ------------------------------------------------------------------
  // 시뮬레이션 (고정 간격, 결정적)
  // ------------------------------------------------------------------
  function simStep() {
    const g = G;
    g.simTick++;
    for (const t of g.tanks) tankPhysics(t);
    if (g.phase === 'aim') {
      aimStep();
    } else if (g.phase === 'flight') {
      for (let i = 0; i < g.spawnQ.length; i++) {
        const s = g.spawnQ[i];
        if (--s.delay <= 0) { g.spawnQ.splice(i, 1); i--; s.fn(); }
      }
      const list = g.shells.slice();
      for (const s of list) if (!s.dead) stepShell(s);
      g.shells = g.shells.filter((s) => !s.dead);
      if (!g.shells.length && !g.spawnQ.length) { g.phase = 'settle'; g.settle = 0; }
    } else if (g.phase === 'settle') {
      g.settle++;
      const moving = g.tanks.some((t) => t.alive && t.falling);
      if (!moving && g.settle > 45) endTurn();
    }
  }

  function tankPhysics(t) {
    if (!t.alive) return;
    const sup = supportAt(t.x);
    if (t.falling || t.y < sup - 0.001) {
      if (!t.falling) { t.falling = true; t.fallFrom = t.y; t.vy = 0; }
      t.vy = Math.min(t.vy + 0.35, 14);
      t.y += t.vy;
      if (t.y >= sup && sup < H + 20) {
        const drop = sup - t.fallFrom;
        t.y = sup; t.falling = false; t.vy = 0;
        if ((G.phase === 'flight' || G.phase === 'settle') && drop > 60) {
          const d = Math.floor((drop - 60) / 6);
          if (d > 0) { damageTank(t, d); Sfx.thud(); }
        }
      }
      if (t.y > H + 50) killTank(t, 'fall');
    } else if (t.y > sup) {
      t.y = sup;
    }
  }

  function walk(t, dir) {
    t.facing = dir;
    if (t.fuel <= 0) return;
    const nx = t.x + dir;
    if (nx < 12 || nx > W - 12) return;
    const sup = supportAt(nx);
    if (sup < t.y - 5) return;      // 너무 가파름
    t.x = nx; t.fuel -= 1;
    if (sup < t.y) t.y = sup;
  }

  function aimStep() {
    const g = G, t = curTank();
    if (!t || !t.alive) { g.phase = 'settle'; g.settle = 0; return; }
    let inp = null;
    if (g.mode === 'online') { if (t.id === ON.myId) inp = keys; }
    else inp = t.ai ? AI.input : keys;
    if (inp) {
      if (!g.charging && !t.falling) {
        if (inp.left && !inp.right) walk(t, -1);
        else if (inp.right && !inp.left) walk(t, 1);
      }
      if (inp.up && !inp.down) t.angleF = Math.min(90, t.angleF + 0.6);
      if (inp.down && !inp.up) t.angleF = Math.max(0, t.angleF - 0.6);
      t.angle = Math.round(t.angleF);
      if (g.charging) {
        g.power += 1.25 * g.powDir;
        if (g.power >= 100) { g.power = 100; g.powDir = -1; }
        if (g.power <= 0) { g.power = 0; g.powDir = 1; }
      }
    } else if (g.remoteAim && g.remoteAim.turn === g.turnNo) {
      // 관전: 상대가 보낸 조준 상태를 따라 그리기
      const r = g.remoteAim;
      if (t.x !== r.x && !t.falling) {
        t.x += r.x > t.x ? 1 : -1;
        const sup = supportAt(t.x);
        if (sup < t.y) t.y = sup;
      }
      t.facing = r.facing; t.angle = t.angleF = r.angle;
      g.charging = r.charging; g.power = r.power; g.specialArmed = r.special;
    }
  }

  function placeTank(t, x) {
    t.x = clamp(Math.round(x), 12, W - 12);
    t.y = supportAt(t.x); t.vy = 0; t.falling = false;
  }

  function spawnShell(t, angle, power, dmg, r, drill, big) {
    const a = clamp(angle | 0, 0, 90);
    const dx = t.facing * COS[a], dy = -SIN[a];
    const v = power * POW_K;
    G.shells.push({
      x: t.x + dx * 24, y: t.y - 15 + dy * 24, vx: dx * v, vy: dy * v,
      owner: t.idx, dmg, r, drill, big, age: 0, dead: false, drilling: false, trail: [],
    });
    Sfx.fire(big);
    // 포구 연기
    for (let i = 0; i < 8; i++) {
      FX.parts.push({ x: t.x + dx * 26, y: t.y - 15 + dy * 26, vx: dx * (40 + Math.random() * 60) + (Math.random() - 0.5) * 40, vy: dy * (40 + Math.random() * 60) + (Math.random() - 0.5) * 40, life: 0.5, max: 0.5, size: 5 + Math.random() * 5, color: 'rgba(255,255,255,0.9)', g: -20 });
    }
  }

  function doFire(p) {
    const g = G;
    if (!g || g.phase !== 'aim') return;
    const t = curTank();
    placeTank(t, p.x);
    t.facing = p.facing === -1 ? -1 : 1;
    t.angle = t.angleF = clamp(p.angle | 0, 0, 90);
    const power = clamp(p.power | 0, 0, 100);
    t.lastPower = power;
    g.charging = false; g.specialArmed = false; g.remoteAim = null;
    const spec = TANK_TYPES[t.type];
    if (p.special && !t.specialUsed) {
      t.specialUsed = true;
      spawnShell(t, t.angle, power, SPECIAL.dmg, SPECIAL.r, 0, true);
    } else {
      spawnShell(t, t.angle, power, spec.dmg, spec.r, spec.drill || 0, false);
      if (spec.shots === 2) {
        const a2 = Math.min(90, t.angle + 3);
        g.spawnQ.push({ delay: 14, fn: () => { if (t.alive) spawnShell(t, a2, power, spec.dmg, spec.r, 0, false); } });
      }
    }
    g.phase = 'flight';
    cam.manualUntil = 0;
  }

  function doPass(p) {
    const g = G;
    if (!g || g.phase !== 'aim') return;
    const t = curTank();
    if (t.alive) {
      placeTank(t, p.x);
      t.facing = p.facing === -1 ? -1 : 1;
      t.angle = t.angleF = clamp(p.angle | 0, 0, 90);
    }
    g.charging = false; g.specialArmed = false; g.remoteAim = null;
    g.phase = 'settle'; g.settle = 0;
    if (t.alive && !t.gone) showBanner('시간 초과! 턴 넘김', '#ffffff');
  }

  function stepShell(s) {
    const g = G;
    if (s.drilling) {
      for (let k = 0; k < 3; k++) {
        s.x += s.dx; s.y += s.dy; s.drillLeft -= 1;
        if (hitTankAt(s) >= 0 || s.drillLeft <= 0 || s.y > H + 70) { explodeShell(s); return; }
      }
      if (s.age % 3 === 0) FX.parts.push({ x: s.x, y: s.y, vx: (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 80, life: 0.5, max: 0.5, size: 3 + Math.random() * 3, color: '#a86a3a', g: 400 });
      s.age++;
      return;
    }
    s.vx += g.wind * WIND_K;
    s.vy += GRAV;
    const sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    const n = Math.max(1, Math.ceil(sp / 3));
    for (let k = 0; k < n; k++) {
      s.x += s.vx / n; s.y += s.vy / n;
      if (s.x < -60 || s.x > W + 60 || s.y > H + 120) { s.dead = true; return; }
      if (hitTankAt(s) >= 0) { explodeShell(s); return; }
      const ix = Math.floor(s.x);
      if (ix >= 0 && ix < W && s.y >= g.terrain[ix]) {
        if (s.drill > 0 && !s.big) {
          s.drilling = true; s.dx = s.vx / sp; s.dy = s.vy / sp;
          if (s.dy < 0.35) { s.dy = 0.35; } // 너무 수평이면 살짝 아래로
          const m = Math.sqrt(s.dx * s.dx + s.dy * s.dy); s.dx /= m; s.dy /= m;
          s.drillLeft = s.drill;
          Sfx.drill();
          return;
        }
        explodeShell(s); return;
      }
    }
    s.age++;
    if (s.age % 2 === 0) { s.trail.push(s.x, s.y); if (s.trail.length > 60) s.trail.splice(0, 2); }
  }

  function hitTankAt(s) {
    const g = G;
    for (const t of g.tanks) {
      if (!t.alive) continue;
      if (t.idx === s.owner && s.age < 10) continue;
      const dx = s.x - t.x, dy = s.y - (t.y - 10);
      if (dx * dx + dy * dy < 225) return t.idx;
    }
    return -1;
  }

  function explodeShell(s) {
    s.dead = true;
    explosion(s.x, s.y, s.r, s.dmg, s.big);
  }

  function explosion(x, y, r, dmg, big) {
    const g = G, t = g.terrain;
    const x0 = Math.max(0, Math.ceil(x - r)), x1 = Math.min(W - 1, Math.floor(x + r));
    for (let i = x0; i <= x1; i++) {
      const dx = i - x;
      const h = Math.sqrt(r * r - dx * dx);
      const bot = y + h;
      if (t[i] < bot) t[i] = q4(Math.min(bot, H + 80));
    }
    for (const tk of g.tanks) {
      if (!tk.alive) continue;
      const dx = tk.x - x, dy = (tk.y - 10) - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < r + 14) {
        const amt = Math.round(dmg * (1 - Math.max(0, d - 14) / r));
        if (amt > 0) damageTank(tk, amt);
      }
    }
    g.lastBoom = { x, y };
    fxExplosion(x, y, r, big);
    Sfx.boom(big);
  }

  function damageTank(t, amt) {
    t.hp = Math.max(0, t.hp - amt);
    t.hurt = 1;
    fxText(t.x, t.y - 48, '-' + amt, '#ff4757');
    if (t.hp <= 0) killTank(t, 'hp');
  }

  function killTank(t, cause) {
    if (!t.alive) return;
    t.alive = false; t.hp = 0; t.deathCause = cause;
    if (cause === 'fall') {
      fxSplash(t.x, H - 10); Sfx.splash();
      fxText(t.x, H - 60, '풍덩!', '#ffffff');
    } else if (cause === 'hp') {
      fxExplosion(t.x, t.y - 10, 30, false);
      fxText(t.x, t.y - 70, 'KO!', '#ffd43b');
    }
  }

  // ------------------------------------------------------------------
  // 턴 진행
  // ------------------------------------------------------------------
  function endTurn() {
    const g = G;
    g.turnNo++;
    for (const t of g.tanks) {
      if (t.gone && t.alive) { t.alive = false; t.deathCause = 'left'; fxText(t.x, t.y - 60, '나감', '#ffffff'); }
    }
    const alive = g.tanks.filter((t) => t.alive);
    if (alive.length <= 1) { gameOver(alive[0] || null); return; }
    startTurn();
  }

  function startTurn() {
    const g = G, n = g.tanks.length;
    for (const t of g.tanks) if (t.gone && t.alive) { t.alive = false; t.deathCause = 'left'; }
    const alive = g.tanks.filter((t) => t.alive);
    if (alive.length <= 1) { gameOver(alive[0] || null); return; }
    let i = g.cur;
    for (let k = 0; k < n; k++) { i = (i + 1) % n; if (g.tanks[i].alive) break; }
    g.cur = i;
    const t = g.tanks[i];
    g.wind = windFor(g.seed, g.turnNo);
    t.fuel = FUEL_MAX; t.angleF = t.angle;
    g.charging = false; g.power = 0; g.powDir = 1; g.specialArmed = false; g.remoteAim = null;
    const spec = TANK_TYPES[t.type];
    if (spec.heal && t.hp < 100 && hash2(g.seed, g.turnNo * 7 + 3) % 100 < spec.healChance) {
      const add = Math.min(spec.heal, 100 - t.hp);
      t.hp += add;
      fxText(t.x, t.y - 60, '+' + add, '#51cf66');
      fxHeal(t.x, t.y - 12);
      Sfx.heal();
    }
    g.phase = 'aim';
    g.turnStart = now(); g.timeoutDone = false; g.lastTickSec = -1;
    cam.manualUntil = 0;
    const mine = isHumanTank(t);
    showBanner(mine && g.mode !== 'local' ? '내 차례!' : t.name + ' 차례!', t.col.main);
    Sfx.turn();
    if (g.mode !== 'online' && t.ai) AI.begin(t);
    if (g.mode === 'online') Online.onTurnStart();
  }

  function gameOver(winner) {
    const g = G;
    g.phase = 'over'; g.winner = winner;
    setTimeout(() => { if (G === g) showResult(); }, 1800);
  }

  // 사람 조작: 힘 모으기·발사·턴 넘김
  function startCharge() {
    if (!canControlNow() || G.charging) return;
    Sfx.unlock();
    G.charging = true; G.power = 0; G.powDir = 1;
  }
  function releaseCharge() {
    if (!G || !G.charging || !canControlNow()) return;
    commitFire(Math.round(G.power));
  }
  function commitFire(power) {
    const t = curTank();
    const p = { turn: G.turnNo, x: t.x, facing: t.facing, angle: t.angle, power, special: !!(G.specialArmed && !t.specialUsed) };
    if (G.mode === 'online') Net.send(Object.assign({ t: 'fire', from: ON.myId }, p));
    doFire(p);
  }
  function commitPass() {
    const t = curTank();
    const p = { turn: G.turnNo, x: t.x, facing: t.facing, angle: t.angle };
    if (G.mode === 'online') Net.send(Object.assign({ t: 'pass', from: ON.myId }, p));
    doPass(p);
  }
  function toggleSpecial() {
    if (!canControlNow()) return;
    const t = curTank();
    if (t.specialUsed) { toast('특수탄은 한 판에 한 번만 쓸 수 있어요'); return; }
    G.specialArmed = !G.specialArmed;
    Sfx.click();
  }

  // ------------------------------------------------------------------
  // 컴퓨터 (바람까지 계산하되 일부러 조금씩 빗나감)
  // ------------------------------------------------------------------
  const AI = {
    input: { left: false, right: false, up: false, down: false },
    st: null,
    begin(t) {
      this.st = { stage: 'think', until: now() + 700 + Math.random() * 600, t };
      this.clear();
    },
    clear() { const i = this.input; i.left = i.right = i.up = i.down = false; },
    update() {
      const st = this.st, g = G;
      if (!st || !g || g.phase !== 'aim' || curTank() !== st.t) { this.clear(); return; }
      const t = st.t, inp = this.input, tn = now();
      if (st.stage === 'think') {
        if (tn < st.until) return;
        if (Math.random() < 0.45) {
          st.dir = Math.random() < 0.5 ? -1 : 1; st.dist = 15 + Math.random() * 45;
          st.startX = t.x; st.stage = 'move'; st.until = tn + 1500;
        } else { st.stage = 'plan'; st.until = tn + 200; }
      } else if (st.stage === 'move') {
        inp.left = st.dir < 0; inp.right = st.dir > 0;
        if (Math.abs(t.x - st.startX) >= st.dist || t.fuel <= 0 || tn > st.until) {
          this.clear(); st.stage = 'plan'; st.until = tn + 300;
        }
      } else if (st.stage === 'plan') {
        if (tn < st.until || t.falling) return;
        st.plan = aiPlan(t);
        t.facing = st.plan.facing;
        g.specialArmed = st.plan.special;
        st.stage = 'aim';
      } else if (st.stage === 'aim') {
        inp.up = t.angle < st.plan.angle; inp.down = t.angle > st.plan.angle;
        if (t.angle === st.plan.angle) { this.clear(); t.angleF = t.angle; st.stage = 'wait'; st.until = tn + 350; }
      } else if (st.stage === 'wait') {
        if (tn < st.until) return;
        g.charging = true; g.power = 0; g.powDir = 1; st.stage = 'charge';
      } else if (st.stage === 'charge') {
        if (g.power >= st.plan.power || g.powDir < 0) {
          st.stage = 'done';
          const p = { turn: g.turnNo, x: t.x, facing: t.facing, angle: t.angle, power: st.plan.power, special: g.specialArmed && !t.specialUsed };
          doFire(p);
        }
      }
    },
  };

  function predict(t, facing, a, p) {
    const g = G;
    const dx = facing * COS[a], dy = -SIN[a];
    let x = t.x + dx * 24, y = t.y - 15 + dy * 24;
    const v = p * POW_K;
    let vx = dx * v, vy = dy * v;
    for (let step = 0; step < 700; step++) {
      vx += g.wind * WIND_K; vy += GRAV;
      const sp = Math.sqrt(vx * vx + vy * vy), n = Math.max(1, Math.ceil(sp / 3));
      for (let k = 0; k < n; k++) {
        x += vx / n; y += vy / n;
        if (x < -60 || x > W + 60 || y > H + 120) return null;
        for (const e of g.tanks) {
          if (!e.alive || (e === t && step < 10)) continue;
          const ex = x - e.x, ey = y - (e.y - 10);
          if (ex * ex + ey * ey < 225) return { x, y, tank: e.idx };
        }
        const ix = Math.floor(x);
        if (ix >= 0 && ix < W && y >= g.terrain[ix]) return { x, y, tank: -1 };
      }
    }
    return null;
  }

  function aiPlan(t) {
    const g = G;
    const enemies = g.tanks.filter((e) => e.alive && e !== t).sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x));
    const target = Math.random() < 0.65 ? enemies[0] : enemies[Math.floor(Math.random() * enemies.length)];
    const facing = target.x >= t.x ? 1 : -1;
    const exact = Math.random() < 0.3;
    const off = exact ? 0 : (Math.random() < 0.5 ? -1 : 1) * (20 + Math.random() * 70);
    const aimX = target.x + off, aimY = target.y;
    const special = !t.specialUsed && (target.hp <= 58 || Math.random() < 0.15);
    let best = null;
    const evalShot = (a, p) => {
      const r = predict(t, facing, a, p);
      if (!r) return;
      let e = Math.abs(r.x - aimX) + Math.abs(r.y - aimY) * 0.3;
      if (exact && r.tank === target.idx) e = -1;
      if (Math.abs(r.x - t.x) < 90 && Math.abs(r.y - t.y) < 90) e += 2000;   // 자폭 방지
      if (!best || e < best.e) best = { a, p, e };
    };
    for (let a = 15; a <= 80; a += 3) for (let p = 25; p <= 100; p += 3) evalShot(a, p);
    if (best) {
      const ba = best.a, bp = best.p;
      for (let a = ba - 2; a <= ba + 2; a++) for (let p = bp - 2; p <= bp + 2; p++) if (a >= 0 && a <= 90 && p >= 10 && p <= 100) evalShot(a, p);
    }
    if (!best) best = { a: 45, p: 55 };
    return { facing, angle: clamp(best.a, 0, 90), power: clamp(best.p, 10, 100), special };
  }

  // ------------------------------------------------------------------
  // 이펙트 (보기 전용, 동기화와 무관)
  // ------------------------------------------------------------------
  const FX = { parts: [], rings: [], texts: [], shake: 0, flash: 0 };
  function fxExplosion(x, y, r, big) {
    FX.rings.push({ x, y, r: r * 1.15, t: 0, dur: big ? 0.6 : 0.45 });
    const n = big ? 70 : 30;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (big ? 220 : 150) * (0.3 + Math.random());
      const fire = Math.random() < 0.55;
      FX.parts.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80, life: 0.5 + Math.random() * 0.6, max: 1.1,
        size: (fire ? 6 : 4) + Math.random() * (big ? 9 : 5),
        color: fire ? ['#ffd43b', '#ff922b', '#ff6b6b', '#fff3bf'][i % 4] : ['#a86a3a', '#7a4524', '#5fd35f'][i % 3],
        g: fire ? -40 : 500,
      });
    }
    FX.shake = Math.max(FX.shake, big ? 20 : 10);
    FX.flash = big ? 0.5 : 0.25;
  }
  function fxSplash(x, y) {
    for (let i = 0; i < 30; i++) FX.parts.push({ x, y, vx: (Math.random() - 0.5) * 200, vy: -150 - Math.random() * 250, life: 0.9, max: 0.9, size: 4 + Math.random() * 4, color: i % 2 ? '#74c0fc' : '#e7f5ff', g: 600 });
  }
  function fxHeal(x, y) {
    for (let i = 0; i < 16; i++) FX.parts.push({ x: x + (Math.random() - 0.5) * 40, y: y + Math.random() * 10, vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 60, life: 1, max: 1, size: 4, color: '#51cf66', g: -10, plus: true });
  }
  function fxText(x, y, text, color) { FX.texts.push({ x, y, text, color, t: 0 }); }
  function showBanner(text, color) { if (G) G.banner = { text, color, t0: now() }; }
  function updateFx(dt) {
    for (const p of FX.parts) { p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    FX.parts = FX.parts.filter((p) => p.life > 0);
    for (const r of FX.rings) r.t += dt;
    FX.rings = FX.rings.filter((r) => r.t < r.dur);
    for (const t of FX.texts) t.t += dt;
    FX.texts = FX.texts.filter((t) => t.t < 1.3);
    FX.shake *= Math.pow(0.02, dt);
    if (FX.shake < 0.3) FX.shake = 0;
    FX.flash = Math.max(0, FX.flash - dt * 2);
    if (G) for (const t of G.tanks) t.hurt = Math.max(0, t.hurt - dt * 2.5);
  }

  // ------------------------------------------------------------------
  // 카메라와 그리기
  // ------------------------------------------------------------------
  const cv = $('cv'), ctx = cv.getContext('2d');
  let dpr = 1, cw = 300, ch = 300;
  const cam = { x: W / 2, y: H / 2, s: 1, manualUntil: 0 };

  function layout() {
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const showPad = !!G && (coarse || window.innerWidth < 760);
    $('pad').classList.toggle('hidden', !showPad);
    resize();
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    cw = Math.max(50, cv.clientWidth); ch = Math.max(50, cv.clientHeight);
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
  }
  window.addEventListener('resize', layout);

  function viewScale() {
    let s = Math.max(cw / W, ch / (H + 30)) * 1.3;
    if (cw < ch) s *= 1.1;
    return s;
  }

  function updateCamera(dt) {
    const s = cam.s = viewScale();
    const vw = cw / s, vh = ch / s;
    let tx = cam.x, ty = cam.y, speed = 3.5;
    if (G) {
      if (G.shells.length) { const sh = G.shells[0]; tx = sh.x; ty = sh.y; speed = 7; }
      else if (G.phase === 'aim' || G.phase === 'intro') { const t = G.tanks[G.phase === 'intro' ? (G.cur + 1) % G.tanks.length : G.cur]; if (t) { tx = t.x; ty = t.y - 80; } }
      else if (G.lastBoom) { tx = G.lastBoom.x; ty = G.lastBoom.y - 60; }
    } else { tx = W / 2 + Math.sin(now() / 6000) * 300; ty = H * 0.55; speed = 1; }
    if (now() < cam.manualUntil) { tx = cam.x; ty = cam.y; }
    const k = 1 - Math.exp(-dt * speed);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    if (vw >= W) cam.x = W / 2; else cam.x = clamp(cam.x, vw / 2, W - vw / 2);
    const bottom = H + 30;
    if (vh >= bottom + 400) cam.y = bottom - vh / 2;
    else cam.y = clamp(cam.y, -400 + vh / 2, bottom - vh / 2);
  }

  function outlined(text, x, y, size, fill, align, lw) {
    ctx.font = `900 ${size}px ${FONT}`;
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = lw || Math.max(2, size / 4); ctx.strokeStyle = INK;
    ctx.strokeText(text, x, y); ctx.fillStyle = fill; ctx.fillText(text, x, y);
  }

  function drawCloud(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = 'rgba(43,43,58,.25)'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 26, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(28, -18, 30, Math.PI, Math.PI * 1.9);
    ctx.arc(62, -8, 24, Math.PI * 1.3, Math.PI * 0.2);
    ctx.arc(70, 10, 16, Math.PI * 1.6, Math.PI * 0.5);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function render() {
    const s = cam.s;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 하늘
    const sky = ctx.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#4fc3ff'); sky.addColorStop(0.65, '#b8e9ff'); sky.addColorStop(1, '#e9f9ff');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, cw, ch);
    // 해
    const sunX = cw * 0.8 - (cam.x - W / 2) * s * 0.05, sunY = Math.min(110, ch * 0.18);
    ctx.save(); ctx.translate(sunX, sunY); ctx.rotate(now() / 4000);
    ctx.fillStyle = 'rgba(255,224,102,.55)';
    for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(-6, 44); ctx.lineTo(0, 66); ctx.lineTo(6, 44); ctx.fill(); }
    ctx.restore();
    ctx.beginPath(); ctx.arc(sunX, sunY, 36, 0, Math.PI * 2); ctx.fillStyle = '#ffe066'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#f0a500'; ctx.stroke();
    // 구름 (시차)
    const tsec = now() / 1000;
    for (const c of decor.clouds) {
      const wx = ((c.x + tsec * c.sp) % 2600 + 2600) % 2600 - 500;
      const sx = cw / 2 + (wx - cam.x) * s * 0.3, sy = c.y * Math.min(1, ch / 600) - (cam.y - H / 2) * s * 0.1;
      drawCloud(sx, sy, c.s * Math.max(0.6, s));
    }
    // 먼 언덕
    drawHills(decor.hillA, 0.25, '#9be3b4', '#7cc99a');
    drawHills(decor.hillB, 0.45, '#7fd49b', '#5fb57c');

    // 월드
    const shx = FX.shake ? (Math.random() - 0.5) * FX.shake : 0, shy = FX.shake ? (Math.random() - 0.5) * FX.shake : 0;
    ctx.save();
    ctx.translate(cw / 2 + shx, ch / 2 + shy); ctx.scale(s, s); ctx.translate(-cam.x, -cam.y);
    const terr = G ? G.terrain : demoTerrain;
    drawTerrain(terr, s);
    drawWater();
    if (G) {
      drawAimGuide();
      for (const t of G.tanks) drawTankInWorld(t);
      for (const sh of G.shells) drawShell(sh);
      for (const t of G.tanks) if (t.alive) drawTankLabel(t, s);
    }
    for (const p of FX.parts) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.globalAlpha = a; ctx.fillStyle = p.color;
      if (p.plus) { ctx.fillRect(p.x - 1.5, p.y - 5, 3, 10); ctx.fillRect(p.x - 5, p.y - 1.5, 10, 3); }
      else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    for (const r of FX.rings) {
      const k = r.t / r.dur;
      ctx.globalAlpha = 1 - k;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (0.3 + k * 0.9), 0, Math.PI * 2);
      ctx.fillStyle = k < 0.35 ? '#fff3bf' : 'rgba(255,146,43,.5)'; ctx.fill();
      ctx.lineWidth = 6; ctx.strokeStyle = '#ff922b'; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const t of FX.texts) {
      const k = t.t / 1.3;
      ctx.globalAlpha = k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
      outlined(t.text, t.x, t.y - k * 50, 26 / Math.max(0.6, s) * 0.8, t.color, 'center', 6 / Math.max(0.6, s));
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    if (FX.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${FX.flash * 0.5})`; ctx.fillRect(0, 0, cw, ch); }
    if (G) drawHud();
  }

  function drawHills(arr, par, fill, stroke) {
    const s = cam.s;
    ctx.beginPath(); ctx.moveTo(0, ch);
    const span = cw * 1.6;
    const off = -(cam.x - W / 2) * s * par - cw * 0.3;
    const baseY = (y) => ch * 0.15 + y * ch * 0.75 - (cam.y - H * 0.5) * s * par * 0.5;
    for (let i = 0; i <= 64; i++) ctx.lineTo(off + span * i / 64, baseY(arr[i]));
    ctx.lineTo(cw, ch); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = stroke; ctx.stroke();
  }

  function drawTerrain(terr, s) {
    const vx0 = Math.max(0, Math.floor(cam.x - cw / 2 / s) - 4);
    const vx1 = Math.min(W - 1, Math.ceil(cam.x + cw / 2 / s) + 4);
    const bottom = Math.max(H + 120, cam.y + ch / 2 / s + 40);
    const stepPx = s < 0.6 ? 2 : 1;
    const topPath = () => {
      ctx.moveTo(vx0, Math.min(terr[vx0], H + 80));
      for (let i = vx0 + stepPx; i < vx1; i += stepPx) ctx.lineTo(i, Math.min(terr[i], H + 80));
      ctx.lineTo(vx1, Math.min(terr[vx1], H + 80));
    };
    ctx.beginPath(); topPath(); ctx.lineTo(vx1, bottom); ctx.lineTo(vx0, bottom); ctx.closePath();
    const dirt = ctx.createLinearGradient(0, H * 0.3, 0, H);
    dirt.addColorStop(0, '#f2b26b'); dirt.addColorStop(0.5, '#d4884a'); dirt.addColorStop(1, '#9c5a2e');
    ctx.fillStyle = dirt; ctx.fill();
    ctx.save(); ctx.clip();
    // 지층 무늬
    ctx.fillStyle = 'rgba(122,69,36,.18)';
    for (const yy of [H * 0.62, H * 0.76, H * 0.9]) {
      ctx.beginPath(); ctx.moveTo(vx0, yy);
      for (let i = vx0; i <= vx1; i += 20) ctx.lineTo(i, yy + Math.sin(i * 0.013) * 10);
      ctx.lineTo(vx1, yy + 26); ctx.lineTo(vx0, yy + 26); ctx.closePath(); ctx.fill();
    }
    for (const p of decor.pebbles) {
      if (p.x < vx0 || p.x > vx1 || p.y < terr[p.x] + 12) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fillStyle = p.c; ctx.fill();
    }
    ctx.restore();
    // 잔디 테두리
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); topPath(); ctx.lineWidth = 12; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); topPath(); ctx.lineWidth = 7; ctx.strokeStyle = '#5ccf4f'; ctx.stroke();
    ctx.save(); ctx.translate(0, -2);
    ctx.beginPath(); topPath(); ctx.lineWidth = 2; ctx.strokeStyle = '#b5f59a'; ctx.stroke();
    ctx.restore();
  }

  function drawWater() {
    const vx0 = cam.x - cw / 2 / cam.s - 20, vx1 = cam.x + cw / 2 / cam.s + 20;
    const t = now() / 600;
    ctx.beginPath(); ctx.moveTo(vx0, H + 300);
    for (let x = vx0; x <= vx1; x += 20) ctx.lineTo(x, H - 14 + Math.sin(x * 0.03 + t) * 4);
    ctx.lineTo(vx1, H + 300); ctx.closePath();
    ctx.fillStyle = 'rgba(77,171,247,.92)'; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#e7f5ff'; ctx.stroke();
  }

  function slopeAt(x) {
    const t = G.terrain;
    const a = t[clamp(x - 10, 0, W - 1)], b = t[clamp(x + 10, 0, W - 1)];
    return clamp(Math.atan2(Math.min(b, H) - Math.min(a, H), 20), -0.5, 0.5);
  }

  function drawTankInWorld(t) {
    if (!t.alive && t.deathCause !== 'hp') return;
    ctx.save();
    let jx = 0;
    if (t.hurt > 0) jx = Math.sin(now() / 20) * 3 * t.hurt;
    ctx.translate(t.x + jx, t.y);
    const tn = now();
    if (tn > t.blinkAt + 140) t.blinkAt = tn + 1800 + Math.random() * 3000;
    const blink = tn > t.blinkAt;
    if (!t.alive) ctx.globalAlpha = 0.75;
    drawTank(ctx, t.type, t.alive ? t.col : GREY, t.facing, t.angle, t.falling ? 0 : slopeAt(t.x), { dead: !t.alive, blink });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawTankLabel(t, s) {
    const k = 1 / Math.max(0.55, s);
    const isCur = G.phase === 'aim' && G.cur === t.idx;
    const y0 = t.y - 40 - 6 * k;
    // 체력바
    const bw = 44 * Math.min(k, 1.6), bh = 7 * Math.min(k, 1.6);
    ctx.fillStyle = INK; rr(ctx, t.x - bw / 2 - 2, y0 - 2, bw + 4, bh + 4, 3); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(t.x - bw / 2, y0, bw, bh);
    ctx.fillStyle = t.hp > 50 ? '#51cf66' : t.hp > 25 ? '#fcc419' : '#ff6b6b';
    ctx.fillRect(t.x - bw / 2, y0, bw * t.hp / 100, bh);
    outlined(t.name, t.x, y0 - 10 * Math.min(k, 1.6), 13 * Math.min(k, 1.7), '#ffffff', 'center', 4 * Math.min(k, 1.7));
    if (isCur) {
      const by = y0 - 30 * Math.min(k, 1.6) + Math.sin(now() / 160) * 5;
      const z = Math.min(k, 1.6);
      ctx.beginPath(); ctx.moveTo(t.x - 9 * z, by - 10 * z); ctx.lineTo(t.x + 9 * z, by - 10 * z); ctx.lineTo(t.x, by + 2 * z); ctx.closePath();
      ctx.fillStyle = t.col.main; ctx.fill(); ctx.lineWidth = 3 * z; ctx.strokeStyle = INK; ctx.stroke();
    }
  }

  function drawAimGuide() {
    const t = curTank();
    if (!t || !t.alive || G.phase !== 'aim') return;
    const a = clamp(t.angle, 0, 90);
    const dx = t.facing * COS[a], dy = -SIN[a];
    const px = t.x, py = t.y - 15;
    ctx.save();
    ctx.setLineDash([6, 8]); ctx.lineDashOffset = -now() / 30;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath(); ctx.moveTo(px + dx * 30, py + dy * 30); ctx.lineTo(px + dx * 80, py + dy * 80); ctx.stroke();
    ctx.setLineDash([]);
    // 각도 호
    ctx.beginPath();
    if (t.facing === 1) ctx.arc(px, py, 38, -a * Math.PI / 180, 0);
    else ctx.arc(px, py, 38, Math.PI, Math.PI + a * Math.PI / 180);
    ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  function drawShell(sh) {
    // 꼬리
    for (let i = 0; i < sh.trail.length; i += 2) {
      const k = i / sh.trail.length;
      ctx.globalAlpha = k * 0.6;
      ctx.beginPath(); ctx.arc(sh.trail[i], sh.trail[i + 1], (sh.big ? 6 : 3.5) * (0.4 + k), 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
    }
    ctx.globalAlpha = 1;
    const r = sh.big ? 9 : 5;
    ctx.beginPath(); ctx.arc(sh.x, sh.y, r, 0, Math.PI * 2);
    ctx.fillStyle = sh.big ? '#9c36b5' : sh.drill ? '#868e96' : INK; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); ctx.arc(sh.x - r * 0.35, sh.y - r * 0.35, r * 0.35, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fill();
    if (sh.big) {
      ctx.beginPath(); ctx.arc(sh.x, sh.y, r + 4 + Math.sin(now() / 50) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,212,59,.8)'; ctx.lineWidth = 3; ctx.stroke();
    }
  }

  function drawHud() {
    const g = G, t = curTank();
    const narrow = cw < 600;
    // 차례 표시
    if (g.phase === 'aim' && t) {
      const left = Math.max(0, TURN_SEC - (now() - g.turnStart) / 1000);
      const px = narrow ? 104 : cw / 2 - 120, pw = narrow ? cw - 112 : 240, py = 8, ph = 40;
      ctx.fillStyle = '#fff8e1'; rr(ctx, px, py, pw, ph, 14); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
      ctx.beginPath(); ctx.arc(px + 20, py + ph / 2, 9, 0, Math.PI * 2); ctx.fillStyle = t.col.main; ctx.fill(); ctx.lineWidth = 2.5; ctx.stroke();
      const mine = isHumanTank(t);
      const label = (mine && g.mode !== 'local') ? '내 차례!' : t.name + (t.ai ? ' (생각 중)' : ' 차례');
      ctx.font = `900 16px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK;
      let txt = label;
      const maxW = pw - 80;
      while (ctx.measureText(txt).width > maxW && txt.length > 2) txt = txt.slice(0, -2) + '…';
      ctx.fillText(txt, px + 36, py + ph / 2 + 1);
      // 타이머 원
      const tx = px + pw - 22, ty = py + ph / 2;
      ctx.beginPath(); ctx.arc(tx, ty, 16, 0, Math.PI * 2); ctx.fillStyle = left <= 5 ? '#ff6b6b' : '#ffffff'; ctx.fill(); ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.arc(tx, ty, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left / TURN_SEC); ctx.closePath();
      ctx.fillStyle = left <= 5 ? 'rgba(255,255,255,.35)' : 'rgba(77,171,247,.35)'; ctx.fill();
      ctx.font = `900 15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = INK; ctx.fillText(String(Math.ceil(left)), tx, ty + 1);
    }
    // 바람
    const wx = narrow ? 8 : 8, wy = 56;
    ctx.fillStyle = 'rgba(255,248,225,.95)'; rr(ctx, wx, wy, 118, 40, 12); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
    ctx.font = `900 13px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK;
    ctx.fillText('바람', wx + 9, wy + 20);
    const w = g.wind, cx = wx + 72, cy = wy + 20, len = Math.abs(w) / 12 * 26;
    if (w === 0) { ctx.textAlign = 'center'; ctx.fillText('잔잔', cx + 6, cy); }
    else {
      const d = Math.sign(w);
      const wob = Math.sin(now() / 200) * 2;
      ctx.beginPath(); ctx.moveTo(cx - d * len, cy); ctx.lineTo(cx + d * len + wob * d, cy);
      ctx.lineWidth = 5; ctx.strokeStyle = '#4dabf7'; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + d * (len + 8) + wob * d, cy); ctx.lineTo(cx + d * (len - 2) + wob * d, cy - 7); ctx.lineTo(cx + d * (len - 2) + wob * d, cy + 7); ctx.closePath();
      ctx.fillStyle = '#4dabf7'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
      ctx.font = `900 12px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = INK; ctx.fillText(String(Math.abs(w)), cx, cy - 12 > wy + 4 ? cy + 13 : cy + 13);
    }
    // 미니맵
    drawMinimap(narrow ? cw - 140 : cw - 148, narrow ? 56 : 8, narrow ? 132 : 140, 44);
    // 아래쪽: 각도·힘·연료·특수탄
    if (t && (g.phase === 'aim' || g.phase === 'flight')) {
      const bx = 8, bw = Math.min(300, cw - 16), bh = 56, by = ch - bh - 8;
      ctx.fillStyle = 'rgba(255,248,225,.95)'; rr(ctx, bx, by, bw, bh, 14); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
      ctx.font = `900 15px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = INK;
      ctx.fillText(`각도 ${t.angle}°`, bx + 10, by + 17);
      // 힘 게이지
      const gx = bx + 92, gw = bw - 102, gy = by + 9, gh = 16;
      ctx.fillStyle = '#ffffff'; rr(ctx, gx, gy, gw, gh, 6); ctx.fill();
      const pw = g.charging ? g.power : (g.phase === 'flight' ? (t.lastPower || 0) : 0);
      const grd = ctx.createLinearGradient(gx, 0, gx + gw, 0);
      grd.addColorStop(0, '#ffd43b'); grd.addColorStop(0.6, '#ff922b'); grd.addColorStop(1, '#ff4757');
      ctx.save(); rr(ctx, gx, gy, gw, gh, 6); ctx.clip(); ctx.fillStyle = grd; ctx.fillRect(gx, gy, gw * pw / 100, gh); ctx.restore();
      rr(ctx, gx, gy, gw, gh, 6); ctx.lineWidth = 2.5; ctx.strokeStyle = INK; ctx.stroke();
      if (t.lastPower != null) {
        const mx = gx + gw * t.lastPower / 100;
        ctx.beginPath(); ctx.moveTo(mx, gy - 4); ctx.lineTo(mx, gy + gh + 4); ctx.lineWidth = 3; ctx.strokeStyle = '#4dabf7'; ctx.stroke();
      }
      ctx.font = `900 12px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = INK;
      ctx.fillText(`힘 ${Math.round(pw)}`, gx + gw / 2, gy + gh / 2 + 1);
      // 연료
      ctx.textAlign = 'left'; ctx.font = `900 12px ${FONT}`;
      ctx.fillText('연료', bx + 10, by + 41);
      const fx = bx + 46, fw = 70;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(fx, by + 35, fw, 11);
      ctx.fillStyle = '#69db7c'; ctx.fillRect(fx, by + 35, fw * t.fuel / FUEL_MAX, 11);
      ctx.lineWidth = 2; ctx.strokeRect(fx, by + 35, fw, 11);
      // 특수탄
      ctx.font = `900 12px ${FONT}`;
      const sp = t.specialUsed ? '특수탄 사용함' : g.specialArmed ? '💥 특수탄 장전!' : '특수탄 1회 (B)';
      ctx.fillStyle = g.specialArmed ? '#9c36b5' : t.specialUsed ? '#999' : INK;
      ctx.fillText(sp, bx + 128, by + 41);
    }
    // 배너
    if (g.banner) {
      const k = (now() - g.banner.t0) / 1500;
      if (k >= 1) g.banner = null;
      else {
        const sc = k < 0.15 ? 0.6 + k / 0.15 * 0.4 : 1;
        ctx.save(); ctx.globalAlpha = k > 0.8 ? (1 - k) / 0.2 : 1;
        ctx.translate(cw / 2, ch * 0.3); ctx.scale(sc, sc);
        outlined(g.banner.text, 0, 0, Math.min(44, cw / 10), g.banner.color, 'center', 9);
        ctx.restore();
      }
    }
    if (g.phase === 'intro') outlined('준비…', cw / 2, ch * 0.3, Math.min(44, cw / 10), '#ffffff', 'center', 9);
  }

  function drawMinimap(x, y, w, h) {
    const g = G;
    ctx.fillStyle = 'rgba(184,233,255,.9)'; rr(ctx, x, y, w, h, 10); ctx.fill();
    ctx.save(); rr(ctx, x, y, w, h, 10); ctx.clip();
    const sx = w / W, sy = h / (H + 30);
    ctx.beginPath(); ctx.moveTo(x, y + h);
    for (let i = 0; i < W; i += 16) ctx.lineTo(x + i * sx, y + Math.min(g.terrain[i], H + 30) * sy);
    ctx.lineTo(x + w, y + h); ctx.closePath(); ctx.fillStyle = '#d4884a'; ctx.fill();
    ctx.fillStyle = '#4dabf7'; ctx.fillRect(x, y + (H - 14) * sy, w, h);
    const vw = cw / cam.s;
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
    ctx.strokeRect(x + (cam.x - vw / 2) * sx, y + 1, vw * sx, h - 2);
    for (const t of g.tanks) {
      if (!t.alive) continue;
      ctx.beginPath(); ctx.arc(x + t.x * sx, y + (t.y - 6) * sy, 4, 0, Math.PI * 2); ctx.fillStyle = t.col.main; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke();
    }
    for (const sh of g.shells) { ctx.beginPath(); ctx.arc(x + sh.x * sx, y + clamp(sh.y, 0, H) * sy, 2.5, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill(); }
    ctx.restore();
    rr(ctx, x, y, w, h, 10); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
  }

  // ------------------------------------------------------------------
  // 입력: 키보드
  // ------------------------------------------------------------------
  const keys = { left: false, right: false, up: false, down: false };
  function gameFocused() { return !!G && !document.querySelector('.screen:not(.hidden)'); }
  window.addEventListener('keydown', (e) => {
    Sfx.unlock();
    if (!gameFocused()) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' && e.target.type !== 'range') return;
    switch (e.code) {
      case 'ArrowLeft': keys.left = true; break;
      case 'ArrowRight': keys.right = true; break;
      case 'ArrowUp': keys.up = true; break;
      case 'ArrowDown': keys.down = true; break;
      case 'Space': if (!e.repeat) startCharge(); break;
      case 'KeyB': if (!e.repeat) toggleSpecial(); break;
      default: return;
    }
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => {
    switch (e.code) {
      case 'ArrowLeft': keys.left = false; break;
      case 'ArrowRight': keys.right = false; break;
      case 'ArrowUp': keys.up = false; break;
      case 'ArrowDown': keys.down = false; break;
      case 'Space': releaseCharge(); break;
      default: return;
    }
    e.preventDefault();
  });
  window.addEventListener('blur', () => { keys.left = keys.right = keys.up = keys.down = false; });

  // 화면 끌어서 둘러보기
  let drag = null;
  cv.addEventListener('pointerdown', (e) => { Sfx.unlock(); drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) < 3) return;
    cam.x -= dx / cam.s; cam.y -= dy / cam.s; drag.x = e.clientX; drag.y = e.clientY;
    cam.manualUntil = now() + 2500;
  });
  const endDrag = () => { drag = null; };
  cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);

  // ------------------------------------------------------------------
  // 입력: 터치 조작판
  // ------------------------------------------------------------------
  function holdButton(el, onDown, onUp) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); Sfx.unlock();
      if (el.disabled) return;
      try { el.setPointerCapture(e.pointerId); } catch (er) { /* 무시 */ }
      el.classList.add('down'); onDown();
    });
    const up = () => { if (el.classList.contains('down')) { el.classList.remove('down'); onUp(); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  holdButton($('btnLeft'), () => { keys.left = true; }, () => { keys.left = false; });
  holdButton($('btnRight'), () => { keys.right = true; }, () => { keys.right = false; });
  holdButton($('btnFire'), () => startCharge(), () => releaseCharge());
  $('btnSpecial').addEventListener('click', () => toggleSpecial());
  const slider = $('angSlider');
  let sliderActive = false;
  slider.addEventListener('pointerdown', () => { sliderActive = true; Sfx.unlock(); });
  slider.addEventListener('pointerup', () => { sliderActive = false; });
  slider.addEventListener('input', () => {
    if (!canControlNow() || G.charging) return;
    const t = curTank(); t.angle = t.angleF = clamp(parseInt(slider.value, 10) || 0, 0, 90);
  });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('#pad, #stage')) e.preventDefault(); });

  let padState = '';
  function updatePad() {
    if ($('pad').classList.contains('hidden') || !G) return;
    const t = curTank();
    const can = canControlNow();
    let info;
    if (G.phase === 'over') info = '게임 끝!';
    else if (G.phase === 'intro') info = '곧 시작해요…';
    else if (!t) info = '';
    else if (can) {
      const left = Math.max(0, Math.ceil(TURN_SEC - (now() - G.turnStart) / 1000));
      info = (G.mode !== 'local' ? '내 차례! ' : t.name + ' 차례! ') + left + '초';
    } else if (G.mode === 'online' && !G.tanks.some((x) => x.id === ON.myId && x.alive)) info = '관전 중 · ' + t.name + ' 차례';
    else info = t.name + (t.ai ? ' 생각 중…' : ' 차례');
    const special = can && !t.specialUsed;
    const st = [info, can, special, G.specialArmed, G.charging].join('|');
    if (st !== padState) {
      padState = st;
      $('padInfo').textContent = info;
      for (const id of ['btnLeft', 'btnRight', 'btnFire']) $(id).disabled = !can;
      slider.disabled = !can;
      $('btnSpecial').disabled = !special;
      $('btnSpecial').classList.toggle('on', !!G.specialArmed);
      $('btnFire').textContent = G.charging ? '손 떼면 발사!' : '꾹 눌러서 발사!';
    }
    if (t && !sliderActive && String(t.angle) !== slider.value) slider.value = t.angle;
    if (t) $('angVal').textContent = t.angle;
  }

  // ------------------------------------------------------------------
  // 화면 전환 / 메뉴
  // ------------------------------------------------------------------
  const SCREENS = ['scrMenu', 'scrSetup', 'scrJoin', 'scrLobby', 'scrResult'];
  function showScreen(id) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  }
  let toastTimer = null;
  function toast(msg, ms) {
    const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), ms || 2200);
  }

  function drawTankCard(canvas, type, colIdx) {
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.save(); c.translate(canvas.width / 2, canvas.height - 10); c.scale(1.7, 1.7);
    c.fillStyle = '#7bd36b'; c.fillRect(-40, 0, 80, 6);
    drawTank(c, type, PLAYER_COLORS[colIdx % 4], 1, 35, 0, {});
    c.restore();
  }

  function makeTankPicker(container, selected, colIdx, onChange) {
    container.innerHTML = '';
    for (const k of TYPE_KEYS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tank-card' + (k === selected ? ' sel' : '');
      const cvs = document.createElement('canvas'); cvs.width = 110; cvs.height = 70;
      drawTankCard(cvs, k, colIdx);
      const nm = document.createElement('b'); nm.textContent = TANK_TYPES[k].name;
      const ds = document.createElement('span'); ds.textContent = TANK_TYPES[k].desc;
      b.append(cvs, nm, ds);
      b.addEventListener('click', () => {
        Sfx.unlock(); Sfx.click();
        container.querySelectorAll('.tank-card').forEach((x) => x.classList.remove('sel'));
        b.classList.add('sel'); onChange(k);
      });
      container.appendChild(b);
    }
  }

  function seg(container, values, selected, onChange) {
    const wrap = document.createElement('div'); wrap.className = 'seg';
    for (const v of values) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = v.label;
      if (v.value === selected) b.className = 'sel';
      b.addEventListener('click', () => { Sfx.click(); wrap.querySelectorAll('button').forEach((x) => x.classList.remove('sel')); b.className = 'sel'; onChange(v.value); });
      wrap.appendChild(b);
    }
    container.appendChild(wrap);
  }

  function label(container, text) { const d = document.createElement('div'); d.className = 'field-label'; d.textContent = text; container.appendChild(d); }

  let lastSetup = null;
  function openSetup(mode) {
    const body = $('setupBody'); body.innerHTML = '';
    if (mode === 'solo') {
      $('setupTitle').textContent = '🤖 혼자 하기';
      const st = { type: store.get('kongal-tank', 'basic'), cpu: 1 };
      if (!TANK_TYPES[st.type]) st.type = 'basic';
      label(body, '내 탱크');
      const pick = document.createElement('div'); pick.className = 'tank-pick'; body.appendChild(pick);
      makeTankPicker(pick, st.type, 0, (k) => { st.type = k; store.set('kongal-tank', k); });
      label(body, '컴퓨터 몇 대랑 붙을까요?');
      seg(body, [{ label: '1대', value: 1 }, { label: '2대', value: 2 }, { label: '3대', value: 3 }], 1, (v) => { st.cpu = v; });
      $('setupStart').onclick = () => {
        const players = [{ name: '나', type: st.type, ai: false }];
        for (let i = 0; i < st.cpu; i++) players.push({ name: CPU_NAMES[i], type: TYPE_KEYS[Math.floor(Math.random() * 4)], ai: true });
        lastSetup = { mode: 'solo', players };
        startLocal();
      };
    } else {
      $('setupTitle').textContent = '🎮 같이 하기';
      const st = { count: 2, players: [0, 1, 2, 3].map((i) => ({ name: '플레이어' + (i + 1), type: TYPE_KEYS[i] })) };
      label(body, '몇 명이서 할까요? (한 기기로 번갈아)');
      seg(body, [{ label: '2명', value: 2 }, { label: '3명', value: 3 }, { label: '4명', value: 4 }], 2, (v) => { st.count = v; rows(); });
      const rowsBox = document.createElement('div'); body.appendChild(rowsBox);
      const rows = () => {
        rowsBox.innerHTML = '';
        for (let i = 0; i < st.count; i++) {
          const p = st.players[i];
          const row = document.createElement('div'); row.className = 'pl-row';
          const head = document.createElement('div'); head.className = 'pl-head';
          const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = PLAYER_COLORS[i].main;
          const inp = document.createElement('input'); inp.maxLength = 8; inp.value = p.name;
          inp.addEventListener('input', () => { p.name = inp.value.trim() || '플레이어' + (i + 1); });
          head.append(dot, inp);
          const pick = document.createElement('div'); pick.className = 'tank-pick';
          row.append(head, pick); rowsBox.appendChild(row);
          makeTankPicker(pick, p.type, i, (k) => { p.type = k; });
        }
      };
      rows();
      $('setupStart').onclick = () => {
        lastSetup = { mode: 'local', players: st.players.slice(0, st.count).map((p) => ({ name: p.name, type: p.type, ai: false })) };
        startLocal();
      };
    }
    showScreen('scrSetup');
  }

  function startLocal() {
    Sfx.unlock();
    const seed = (Math.random() * 2147483647) | 0;
    buildGame(seed, lastSetup.players.map((p) => Object.assign({}, p)), lastSetup.mode);
  }

  function showResult() {
    const g = G; if (!g || g.resultShown) return;
    g.resultShown = true;
    const w = g.winner;
    let title = w ? `🎉 ${w.name} 승리!` : '무승부!';
    if (g.mode === 'online' && w && w.id === ON.myId) title = '🎉 내가 이겼다!';
    if (g.mode === 'solo' && w && !w.ai) title = '🎉 승리!';
    if (g.mode === 'solo' && w && w.ai) title = `😵 ${w.name}에게 졌어요`;
    $('resultTitle').textContent = title;
    $('resultSub').textContent = w ? `남은 체력 ${w.hp} · ${TANK_TYPES[w.type].name}` : '모두 쓰러졌어요';
    const c = $('resultArt').getContext('2d');
    c.clearRect(0, 0, 220, 120);
    c.save(); c.translate(110, 108); c.scale(2.6, 2.6);
    c.fillStyle = '#7bd36b'; c.fillRect(-40, 0, 80, 5);
    if (w) drawTank(c, w.type, w.col, 1, 60, 0, {});
    c.restore();
    if (g.mode === 'online') {
      const host = Online.isHost();
      $('resAgain').textContent = host ? '대기실로 (다시 하기)' : '대기실로';
      $('resMenu').textContent = '나가기';
    } else {
      $('resAgain').textContent = '다시 하기';
      $('resMenu').textContent = '메뉴로';
    }
    showScreen('scrResult');
    if (!w || isHumanTank(w) || g.mode === 'local') Sfx.win();
  }

  function goMenu() {
    if (ON.active) Online.leaveRoom();
    G = null; AI.st = null;
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* 무시 */ }
    showScreen('scrMenu'); layout();
  }

  $('mSolo').addEventListener('click', () => { Sfx.unlock(); Sfx.click(); openSetup('solo'); });
  $('mLocal').addEventListener('click', () => { Sfx.unlock(); Sfx.click(); openSetup('local'); });
  $('mOnline').addEventListener('click', () => { Sfx.unlock(); Sfx.click(); Online.createRoom(); });
  $('setupBack').addEventListener('click', () => showScreen('scrMenu'));
  $('resMenu').addEventListener('click', () => goMenu());
  $('resAgain').addEventListener('click', () => {
    if (G && G.mode === 'online') Online.backToLobby(true);
    else if (lastSetup) {
      if (lastSetup.mode === 'solo') for (const p of lastSetup.players) if (p.ai) p.type = TYPE_KEYS[Math.floor(Math.random() * 4)];
      startLocal();
    } else goMenu();
  });
  $('btnMenu').addEventListener('click', () => {
    if (!G) { goMenu(); return; }
    const msg = G.mode === 'online' ? '방에서 나갈까요? (게임 중이면 탈락 처리돼요)' : '메뉴로 나갈까요?';
    if (window.confirm(msg)) goMenu();
  });
  const muteBtn = $('btnMute');
  muteBtn.textContent = Sfx.muted ? '🔇' : '🔊';
  muteBtn.addEventListener('click', () => { Sfx.unlock(); muteBtn.textContent = Sfx.toggle() ? '🔇' : '🔊'; });

  function drawMenuArt() {
    const c = $('menuArt').getContext('2d');
    const w = 560, h = 150;
    c.clearRect(0, 0, w, h);
    c.beginPath(); c.moveTo(0, h);
    for (let x = 0; x <= w; x += 10) c.lineTo(x, 112 + Math.sin(x / 70) * 14 - Math.exp(-((x - 280) ** 2) / 4000) * 34);
    c.lineTo(w, h); c.closePath();
    c.fillStyle = '#e8a35c'; c.fill(); c.lineWidth = 4; c.strokeStyle = INK; c.stroke();
    c.beginPath();
    for (let x = 0; x <= w; x += 10) c.lineTo(x, 112 + Math.sin(x / 70) * 14 - Math.exp(-((x - 280) ** 2) / 4000) * 34);
    c.lineWidth = 6; c.strokeStyle = '#5ccf4f'; c.stroke();
    c.setLineDash([2, 10]); c.lineWidth = 4; c.strokeStyle = '#ffffff';
    c.beginPath(); c.moveTo(118, 86); c.quadraticCurveTo(280, -40, 440, 92); c.stroke(); c.setLineDash([]);
    c.save(); c.translate(100, 118 + Math.sin(100 / 70) * 14 - 2); c.scale(2, 2); drawTank(c, 'basic', PLAYER_COLORS[0], 1, 40, 0, {}); c.restore();
    c.save(); c.translate(462, 118 + Math.sin(462 / 70) * 14 - 2); c.scale(2, 2); drawTank(c, 'drill', PLAYER_COLORS[1], -1, 30, 0, {}); c.restore();
    c.beginPath(); c.arc(440, 88, 9, 0, Math.PI * 2); c.fillStyle = INK; c.fill();
  }

  // ------------------------------------------------------------------
  // 온라인 방 (Supabase Realtime)
  // ------------------------------------------------------------------
  function makeId() {
    const a = 'abcdefghijkmnpqrstuvwxyz23456789';
    let s = ''; for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)];
    return s;
  }
  function tabId() {
    try {
      let v = sessionStorage.getItem('kongal-id');
      if (!v) { v = makeId(); sessionStorage.setItem('kongal-id', v); }
      return v;
    } catch (e) { return makeId(); }
  }

  const ON = {
    active: false, room: null, myId: tabId(), myName: '', myTank: 'basic', joinedAt: 0,
    presence: [], hostId: null, inGame: false, pending: {}, snap: null, missing: {},
    lastAimSent: 0, lastAimKey: '', backupSent: -1, gotState: false, helloTries: 0,
  };

  function encodeTerrain(t) {
    const a = new Int16Array(W);
    for (let i = 0; i < W; i++) a[i] = Math.round(t[i] * 4);
    const b = new Uint8Array(a.buffer);
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function decodeTerrain(str) {
    const s = atob(str);
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    const a = new Int16Array(b.buffer);
    const t = new Float64Array(W);
    for (let i = 0; i < W; i++) t[i] = a[i] / 4;
    return t;
  }

  const Online = {
    isHost() { return ON.active && ON.hostId === ON.myId; },

    createRoom() {
      if (!Net.configured()) {
        toast('온라인 방을 쓰려면 config.js 에 Supabase 주소와 키를 넣어 주세요', 4000);
        return;
      }
      const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = ''; for (let i = 0; i < 5; i++) code += a[Math.floor(Math.random() * a.length)];
      try { history.replaceState(null, '', location.pathname + '?room=' + code + (/[?&]local=1/.test(location.search) ? '&local=1' : '')); } catch (e) { /* 무시 */ }
      this.openJoin(code);
    },

    openJoin(code) {
      ON.room = code;
      $('joinRoomCode').textContent = code;
      $('joinName').value = store.get('kongal-name', '');
      ON.myTank = store.get('kongal-tank', 'basic');
      if (!TANK_TYPES[ON.myTank]) ON.myTank = 'basic';
      makeTankPicker($('joinTanks'), ON.myTank, 0, (k) => { ON.myTank = k; store.set('kongal-tank', k); });
      $('joinMsg').textContent = Net.configured() ? '' : '⚠ config.js 에 Supabase 설정이 없어 입장할 수 없어요.';
      showScreen('scrJoin');
    },

    async join() {
      const name = $('joinName').value.trim();
      if (!name) { $('joinMsg').textContent = '닉네임을 입력해 주세요!'; $('joinName').focus(); return; }
      if (!Net.configured()) { $('joinMsg').textContent = 'config.js 에 Supabase 주소와 키가 필요해요.'; return; }
      store.set('kongal-name', name);
      ON.myName = name; ON.joinedAt = Date.now();
      $('joinGo').disabled = true; $('joinMsg').textContent = '연결 중…';
      try {
        await Net.join(ON.room, { id: ON.myId, name, tank: ON.myTank, joinedAt: ON.joinedAt }, {
          onMsg: (m) => this.onMsg(m),
          onPresence: (list) => this.onPresence(list),
          onStatus: (s) => { if (s !== 'ok' && ON.active) toast('연결이 불안정해요… 다시 연결 중', 2500); },
        });
        ON.active = true; ON.inGame = false; ON.gotState = false; ON.helloTries = 0;
        $('joinMsg').textContent = '';
        this.showLobby();
        this.sayHello();
      } catch (e) {
        $('joinMsg').textContent = e.message || String(e);
      } finally {
        $('joinGo').disabled = false;
      }
    },

    sayHello() {
      if (!ON.active || ON.gotState || ON.helloTries >= 5) return;
      ON.helloTries++;
      Net.send({ t: 'hello', from: ON.myId });
      setTimeout(() => this.sayHello(), 2500);
    },

    showLobby() {
      const url = location.origin + location.pathname + '?room=' + ON.room + (/[?&]local=1/.test(location.search) ? '&local=1' : '');
      $('lobbyCode').textContent = ON.room;
      $('lobbyLink').value = url;
      makeTankPicker($('lobbyTanks'), ON.myTank, 0, (k) => { ON.myTank = k; store.set('kongal-tank', k); Net.updateMe({ tank: k }); });
      this.renderLobby();
      showScreen('scrLobby');
    },

    renderLobby() {
      const ul = $('lobbyList'); ul.innerHTML = '';
      ON.presence.forEach((p, i) => {
        const li = document.createElement('li');
        if (i >= 4) li.className = 'spec';
        const dot = document.createElement('span'); dot.className = 'dot';
        dot.style.background = i < 4 ? PLAYER_COLORS[i].main : '#ccc';
        const nm = document.createElement('span');
        nm.textContent = `${p.name} · ${(TANK_TYPES[p.tank] || TANK_TYPES.basic).name}`;
        li.append(dot, nm);
        const tags = [];
        if (p.id === ON.hostId) tags.push('방장');
        if (p.id === ON.myId) tags.push('나');
        if (i >= 4) tags.push('관전');
        if (tags.length) { const tg = document.createElement('span'); tg.className = 'tag'; tg.textContent = tags.join(' · '); li.appendChild(tg); }
        ul.appendChild(li);
      });
      const host = this.isHost();
      const n = Math.min(4, ON.presence.length);
      $('lobbyStart').classList.toggle('hidden', !host);
      $('lobbyStart').disabled = n < 2;
      $('lobbyMsg').textContent = host
        ? (n < 2 ? '친구가 들어오면 시작할 수 있어요 (2~4명)' : `${n}명 준비 완료! 시작을 눌러요`)
        : '방장이 시작하면 게임이 열려요';
    },

    onPresence(list) {
      ON.presence = list;
      ON.hostId = list.length ? list[0].id : null;
      if (!ON.inGame && !$('scrLobby').classList.contains('hidden')) this.renderLobby();
    },

    hostStart() {
      if (!this.isHost()) return;
      const ps = ON.presence.slice(0, 4);
      if (ps.length < 2) return;
      const seed = (Math.random() * 2147483647) | 0;
      const msg = { t: 'start', seed, players: ps.map((p) => ({ id: p.id, name: p.name, type: p.tank || 'basic' })) };
      Net.send(msg);
      this.startGame(msg);
    },

    startGame(m) {
      ON.inGame = true; ON.pending = {}; ON.snap = null; ON.missing = {}; ON.backupSent = -1; ON.gotState = true;
      buildGame(m.seed, m.players.map((p) => ({ id: p.id, name: p.name, type: p.type, ai: false })), 'online');
      const me = G.tanks.find((t) => t.id === ON.myId);
      if (!me) toast('자리가 꽉 차서 이번 판은 관전해요 👀', 3000);
    },

    backToLobby(broadcast) {
      if (broadcast && this.isHost()) Net.send({ t: 'lobby' });
      ON.inGame = false; G = null; AI.st = null;
      layout();
      this.showLobby();
    },

    leaveRoom() {
      Net.leave();
      ON.active = false; ON.inGame = false; ON.presence = []; ON.hostId = null;
    },

    makeSnap() {
      const g = G;
      return {
        seed: g.seed,
        players: g.tanks.map((t) => ({ id: t.id, name: t.name, type: t.type })),
        turnNo: g.turnNo, cur: g.cur, over: g.phase === 'over',
        terrain: encodeTerrain(g.terrain),
        tanks: g.tanks.map((t) => [t.x, t.y, t.hp, t.alive ? 1 : 0, t.gone ? 1 : 0, t.specialUsed ? 1 : 0, t.facing, t.angle, t.lastPower == null ? -1 : t.lastPower]),
      };
    },

    applySnap(s) {
      let g = G;
      let fresh = false;
      if (!g || g.mode !== 'online' || g.seed !== s.seed) {
        ON.inGame = true;
        buildGame(s.seed, s.players.map((p) => ({ id: p.id, name: p.name, type: p.type })), 'online');
        g = G; fresh = true;
      }
      const sameTurn = !fresh && g.phase === 'aim' && g.turnNo === s.turnNo;
      g.terrain = decodeTerrain(s.terrain);
      s.tanks.forEach((a, i) => {
        const t = g.tanks[i]; if (!t) return;
        const keepAim = sameTurn && i === s.cur && t.id === ON.myId;   // 내가 조준 중이면 위치·각도 유지
        if (!keepAim) { t.x = a[0]; t.y = a[1]; t.facing = a[6]; t.angle = t.angleF = a[7]; }
        t.hp = a[2]; t.alive = !!a[3]; t.gone = !!a[4]; t.specialUsed = !!a[5];
        t.lastPower = a[8] < 0 ? null : a[8];
        t.falling = false; t.vy = 0;
        if (!t.alive && !t.deathCause) t.deathCause = 'hp';
      });
      g.turnNo = s.turnNo; g.cur = s.cur; g.wind = windFor(g.seed, g.turnNo);
      g.shells = []; g.spawnQ = [];
      if (s.over) {
        const alive = g.tanks.filter((t) => t.alive);
        g.phase = 'over'; g.winner = alive[0] || null;
        setTimeout(() => { if (G === g) showResult(); }, 600);
        return;
      }
      if (!sameTurn) {
        g.phase = 'aim'; g.turnStart = now(); g.timeoutDone = false;
        g.charging = false; g.power = 0; g.specialArmed = false; g.remoteAim = null;
        g.tanks[g.cur].fuel = FUEL_MAX;
        if (fresh) showBanner(g.tanks.some((t) => t.id === ON.myId) ? '다시 연결됐어요' : '관전 중 👀', '#ffffff');
      }
    },

    onTurnStart() {
      if (this.isHost()) Net.send({ t: 'snap', game: this.makeSnap() });
    },

    onMsg(m) {
      if (!m || !m.t) return;
      switch (m.t) {
        case 'hello':
          if (this.isHost() && m.from !== ON.myId) {
            const game = (ON.inGame && G && G.mode === 'online') ? this.makeSnap() : null;
            Net.send({ t: 'state', to: m.from, game });
          }
          break;
        case 'state':
          if (m.to !== ON.myId) break;
          ON.gotState = true;
          if (m.game && !ON.inGame) this.applySnap(m.game);
          break;
        case 'start':
          this.startGame(m);
          break;
        case 'snap':
          if (!ON.inGame || !G) { this.applySnap(m.game); }
          else ON.snap = m.game;
          break;
        case 'aim':
          if (G && G.mode === 'online' && m.turn === G.turnNo && G.phase === 'aim') {
            const t = curTank();
            if (t && t.id === m.from && t.id !== ON.myId) G.remoteAim = m;
          }
          break;
        case 'fire':
        case 'pass':
          if (G && G.mode === 'online' && m.turn >= G.turnNo && !ON.pending[m.turn]) ON.pending[m.turn] = m;
          break;
        case 'leave':
          this.markGone(m.id);
          break;
        case 'lobby':
          if (ON.active) this.backToLobby(false);
          break;
        default: break;
      }
    },

    markGone(id) {
      if (!G) return;
      for (const t of G.tanks) if (t.id === id && t.alive && !t.gone) { t.gone = true; toast(`${t.name} 님이 나갔어요`); }
    },

    // 매 프레임: 받은 행동 적용, 스냅샷 보정, 방장 대리 처리
    tick() {
      const g = G;
      if (!g || g.mode !== 'online' || !ON.active) return;
      if (ON.snap) {
        if (ON.snap.turnNo < g.turnNo) ON.snap = null;
        else if (g.phase === 'aim' || g.phase === 'intro') { const s = ON.snap; ON.snap = null; this.applySnap(s); }
      }
      if (g.phase === 'aim') {
        const t = curTank();
        const a = ON.pending[g.turnNo];
        if (a && t && a.from === t.id) {
          delete ON.pending[g.turnNo];
          if (a.t === 'fire') doFire(a); else doPass(a);
        } else if (t && t.gone) {
          doPass({ x: t.x, facing: t.facing, angle: t.angle });
        } else if (t && this.isHost() && t.id !== ON.myId && ON.backupSent !== g.turnNo &&
                   (now() - g.turnStart) / 1000 > TURN_SEC + 6) {
          // 차례인 사람이 응답 없음(앱 전환 등) → 방장이 대신 턴 넘김
          ON.backupSent = g.turnNo;
          const p = { t: 'pass', from: t.id, turn: g.turnNo, x: t.x, facing: t.facing, angle: t.angle };
          Net.send(p); doPass(p);
        }
      }
      for (const k of Object.keys(ON.pending)) if (+k < g.turnNo) delete ON.pending[k];
      // 방장: 나간 사람 탈락 처리 (6초 유예)
      if (this.isHost()) {
        const ids = new Set(ON.presence.map((p) => p.id));
        for (const t of g.tanks) {
          if (!t.id || !t.alive || t.gone) continue;
          if (ids.has(t.id)) { delete ON.missing[t.id]; continue; }
          if (!ON.missing[t.id]) ON.missing[t.id] = now();
          else if (now() - ON.missing[t.id] > 6000) { Net.send({ t: 'leave', id: t.id }); this.markGone(t.id); }
        }
      }
      // 내 차례면 조준 상태 보내기 (관전자 화면용)
      const t = curTank();
      if (g.phase === 'aim' && t && t.id === ON.myId) {
        const key = [t.x, t.facing, t.angle, g.charging ? 1 : 0, Math.round(g.power / 4), g.specialArmed ? 1 : 0].join('|');
        if (key !== ON.lastAimKey && now() - ON.lastAimSent > 110) {
          ON.lastAimKey = key; ON.lastAimSent = now();
          Net.send({ t: 'aim', from: ON.myId, turn: g.turnNo, x: t.x, facing: t.facing, angle: t.angle, charging: g.charging, power: Math.round(g.power), special: g.specialArmed });
        }
      }
    },
  };

  $('joinGo').addEventListener('click', () => { Sfx.unlock(); Online.join(); });
  $('joinName').addEventListener('keydown', (e) => { if (e.key === 'Enter') Online.join(); });
  $('joinBack').addEventListener('click', () => goMenu());
  $('lobbyLeave').addEventListener('click', () => goMenu());
  $('lobbyStart').addEventListener('click', () => { Sfx.unlock(); Online.hostStart(); });
  $('btnCopy').addEventListener('click', async () => {
    const text = $('lobbyLink').value;
    try { await navigator.clipboard.writeText(text); toast('링크 복사 완료! 카톡방에 붙여 넣으세요'); return; } catch (e) { /* 대체 방법 */ }
    const inp = $('lobbyLink'); inp.focus(); inp.select();
    try { inp.setSelectionRange(0, 9999); } catch (e) { /* 무시 */ }
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* 무시 */ }
    toast(ok ? '링크 복사 완료! 카톡방에 붙여 넣으세요' : '링크를 길게 눌러 복사해 주세요');
  });
  $('btnShare').addEventListener('click', async () => {
    const url = $('lobbyLink').value;
    if (navigator.share) {
      try { await navigator.share({ title: '콩알포 대작전', text: '포격 대전 한 판 붙자! 링크 눌러서 들어와 🎯', url }); return; } catch (e) { return; }
    }
    $('btnCopy').click();
  });

  // ------------------------------------------------------------------
  // 메인 루프
  // ------------------------------------------------------------------
  let acc = 0, last = now();
  function frame() {
    const tn = now();
    let dt = tn - last; last = tn;
    if (dt > 5000) dt = 5000;
    if (G) {
      if (G.phase === 'intro' && tn > G.introUntil) startTurn();
      if (G.mode === 'online') Online.tick(); else AI.update();
      acc += dt;
      let n = 0;
      while (acc >= STEP && n < 300) { simStep(); acc -= STEP; n++; if (!G) break; }
      if (n >= 300) acc = 0;
      if (G && G.phase === 'aim') {
        const t = curTank();
        const left = TURN_SEC - (tn - G.turnStart) / 1000;
        const sec = Math.ceil(left);
        if (sec <= 5 && sec > 0 && sec !== G.lastTickSec && t && isHumanTank(t)) { G.lastTickSec = sec; Sfx.tick(); }
        if (left <= 0 && !G.timeoutDone && t && (isHumanTank(t) || (G.mode !== 'online' && t.ai))) {
          G.timeoutDone = true;
          if (G.charging) commitFire(Math.round(G.power)); else commitPass();
        }
      }
    } else acc = 0;
    updateFx(Math.min(dt, 100) / 1000);
    updateCamera(Math.min(dt, 100) / 1000);
    render();
    updatePad();
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------
  // 시작
  // ------------------------------------------------------------------
  drawMenuArt();
  layout();
  const roomParam = new URLSearchParams(location.search).get('room');
  if (roomParam && /^[A-Za-z0-9]{3,12}$/.test(roomParam)) Online.openJoin(roomParam.toUpperCase());
  else showScreen('scrMenu');
  requestAnimationFrame(frame);

  // 디버그·테스트용 (콘솔에서 상태 확인)
  window.__kongal = {
    get G() { return G; }, ON, doFire, doPass, aiPlan, predict, startTurn, buildGame, encodeTerrain,
    step(n) { for (let i = 0; i < n && G; i++) simStep(); }, tick() { if (G && G.phase === 'intro') startTurn(); Online.tick(); }, Online,
    render() { updateCamera(0.016); render(); },
  };
})();
