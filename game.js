/* Sky Catcher — G0123
 * Catch falling ore and cores, avoid rocks and bombs.
 * Plain canvas 2D, no dependencies.
 */
'use strict';

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const el = {
  score: document.getElementById('score'),
  wave: document.getElementById('wave'),
  lives: document.getElementById('lives'),
  best: document.getElementById('best'),
  overlay: document.getElementById('overlay'),
  oTitle: document.getElementById('overlay-title'),
  oBody: document.getElementById('overlay-body'),
  oBtn: document.getElementById('overlay-btn'),
};

let W = 960;
let H = 620;

const WAVES = [
  { length: 22, spawn: 0.66, speed: 130, table: [['gem', 0.62], ['core', 0.10], ['shield', 0.06], ['rock', 0.22]] },
  { length: 24, spawn: 0.56, speed: 175, table: [['gem', 0.52], ['core', 0.10], ['shield', 0.05], ['rock', 0.21], ['bomb', 0.12]] },
  { length: 26, spawn: 0.46, speed: 220, table: [['gem', 0.46], ['core', 0.10], ['shield', 0.05], ['rock', 0.23], ['bomb', 0.16]] },
  { length: 26, spawn: 0.40, speed: 252, table: [['gem', 0.42], ['core', 0.10], ['shield', 0.05], ['rock', 0.24], ['bomb', 0.19]] },
  { length: 28, spawn: 0.34, speed: 288, table: [['gem', 0.38], ['core', 0.11], ['shield', 0.05], ['rock', 0.24], ['bomb', 0.22]] },
];

const game = {
  mode: 'ready', // ready | playing | break | won | lost
  score: 0,
  lives: 3,
  shield: 0,
  waveIndex: 0,
  combo: 0,
  waveElapsed: 0,
  spawnClock: 0,
  items: [],
  parts: [],
  floats: [],
  stars: [],
  shake: 0,
  flash: 0,
  freeze: 0,
  basket: { x: W / 2, target: W / 2, w: 116, h: 30 },
  keys: new Set(),
  pointer: null,
  time: 0,
};

/* ------------------------------------------------ persisted progression */

const STORE_KEY = 'gamehub:g0123:v2';
const prefs = (() => {
  try {
    return Object.assign({ best: 0, muted: false, plays: 0 }, JSON.parse(localStorage.getItem(STORE_KEY)) || {});
  } catch (e) {
    return { best: 0, muted: false, plays: 0 };
  }
})();

function savePrefs() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(prefs)); } catch (e) { /* storage blocked */ }
}

function commitScore(score) {
  prefs.plays += 1;
  const record = score > prefs.best;
  if (record) prefs.best = score;
  savePrefs();
  return record;
}

function ratingHtml(score) {
  const stars = score >= 1400 ? 3 : score >= 800 ? 2 : 1;
  const label = stars === 3 ? 'Master catcher' : stars === 2 ? 'Steady hand' : 'Getting there';
  return '<span class="rating">' + '★'.repeat(stars) + '☆'.repeat(3 - stars) + ' · ' + label + '</span><br />';
}

let audio = null;
function tone(freq, dur, type, gain) {
  if (prefs.muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime;
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(50, freq * 0.7), t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(gain || 0.06, t + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(audio.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  } catch (e) { /* audio unavailable */ }
}

const sfx = {
  gem: () => tone(720, 0.09, 'triangle', 0.05),
  core: () => { tone(920, 0.12, 'sine', 0.07); setTimeout(() => tone(1240, 0.1, 'sine', 0.05), 60); },
  shield: () => tone(520, 0.18, 'sine', 0.06),
  hit: () => tone(150, 0.3, 'sawtooth', 0.07),
  wave: () => [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'triangle', 0.05), i * 90)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.22, 'sine', 0.06), i * 110)),
  lose: () => [330, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'sawtooth', 0.06), i * 140)),
};

let paused = false;

function basketTop() {
  return H - 72;
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = rect.width;
  H = rect.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  game.stars = Array.from({ length: 90 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H * 0.78,
    r: Math.random() * 1.4 + 0.3,
    a: Math.random() * 0.6 + 0.2,
  }));
  game.basket.x = Math.min(Math.max(game.basket.x, 60), W - 60);
  game.basket.target = game.basket.x;
}

/* ---------------------------------------------------------------- state */

function syncHud() {
  el.score.textContent = String(game.score);
  el.wave.textContent = Math.min(game.waveIndex + 1, WAVES.length) + ' / ' + WAVES.length;
  el.lives.textContent = game.lives > 0 ? '♥'.repeat(game.lives) : '—';
  if (el.best) el.best.textContent = String(prefs.best);
}

function showOverlay(title, body, button) {
  el.oTitle.textContent = title;
  el.oBody.innerHTML = body;
  el.oBtn.textContent = button;
  el.overlay.classList.remove('hidden');
}

function hideOverlay() {
  el.overlay.classList.add('hidden');
}

function resetGame() {
  game.mode = 'playing';
  game.score = 0;
  game.lives = 3;
  game.waveIndex = 0;
  game.combo = 0;
  game.shield = 0;
  game.caught = 0;
  game.waveElapsed = 0;
  game.spawnClock = 0;
  game.items.length = 0;
  game.parts.length = 0;
  game.floats.length = 0;
  game.shake = 0;
  game.freeze = 0;
  game.flash = 0;
  game.basket.x = W / 2;
  game.basket.target = W / 2;
  syncHud();
  hideOverlay();
}

function startWave(index) {
  game.waveIndex = index;
  game.waveElapsed = 0;
  game.spawnClock = 0.2;
  game.mode = 'playing';
  syncHud();
  hideOverlay();
}

/* --------------------------------------------------------------- spawns */

function pickType(table) {
  const roll = Math.random();
  let acc = 0;
  for (const [type, weight] of table) {
    acc += weight;
    if (roll <= acc) return type;
  }
  return table[0][0];
}

function spawnItem() {
  const wave = WAVES[game.waveIndex];
  const type = pickType(wave.table);
  const radius = type === 'core' ? 14 : type === 'gem' ? 12 : type === 'shield' ? 13 : 15;
  const margin = radius + 18;
  game.items.push({
    type,
    x: margin + Math.random() * Math.max(20, W - margin * 2),
    y: -radius - 10,
    vy: wave.speed + Math.random() * 90,
    drift: (Math.random() - 0.5) * 46,
    phase: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 3,
    r: radius,
    angle: 0,
  });
}

function burst(x, y, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.9);
    game.parts.push({
      x, y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - 30,
      life: 0.5 + Math.random() * 0.5,
      max: 1,
      color,
      size: 1.5 + Math.random() * 2.5,
    });
  }
}

/* --------------------------------------------------------------- damage */

function loseLife() {
  game.lives -= 1;
  game.combo = 0;
  game.shake = 14;
  game.flash = 0.5;
  syncHud();
  if (game.lives > 0) {
    sfx.hit();
    return;
  }
  const record = commitScore(game.score);
  sfx.lose();
  game.mode = 'lost';
  showOverlay(
    'The sky wins',
    ratingHtml(game.score) +
      'Final score <b>' + game.score + '</b> · wave <b>' + Math.min(game.waveIndex + 1, WAVES.length) +
      '</b> of ' + WAVES.length + '.<br />' +
      (record ? 'New personal best!' : 'Personal best <b>' + prefs.best + '</b>.') +
      '<br />You caught ' + (game.caught || 0) + ' pieces of ore before the field took you down.',
    'Try again'
  );
}

/* --------------------------------------------------------------- update */

function update(dt) {
  if (game.freeze > 0) { game.freeze = Math.max(0, game.freeze - dt); return; }
  game.time += dt;

  for (const p of game.parts) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 380 * dt;
    p.life -= dt;
  }
  game.parts = game.parts.filter((p) => p.life > 0);
  for (const f of game.floats) { f.y += f.vy * dt; f.vy += 40 * dt; f.life -= dt; }
  game.floats = game.floats.filter((f) => f.life > 0);
  game.shake = Math.max(0, game.shake - dt * 40);
  game.flash = Math.max(0, game.flash - dt * 1.6);

  // Basket control
  const b = game.basket;
  const dir = (game.keys.has('ArrowRight') || game.keys.has('KeyD') ? 1 : 0) -
              (game.keys.has('ArrowLeft') || game.keys.has('KeyA') ? 1 : 0);
  if (dir !== 0) b.target = b.x + dir * 460 * dt * 8;
  if (game.pointer !== null) b.target = game.pointer;
  b.target = Math.min(Math.max(b.target, b.w / 2 + 6), W - b.w / 2 - 6);
  b.x += (b.target - b.x) * Math.min(1, dt * 16);

  if (game.mode !== 'playing') return;

  const wave = WAVES[game.waveIndex];
  game.waveElapsed += dt;

  // Spawn
  game.spawnClock -= dt;
  if (game.spawnClock <= 0) {
    spawnItem();
    game.spawnClock = wave.spawn * (0.62 + Math.random() * 0.8);
    if (game.waveIndex === 2 && Math.random() < 0.22) spawnItem();
  }

  // Fall + collisions
  const top = basketTop();
  for (let i = game.items.length - 1; i >= 0; i--) {
    const it = game.items[i];
    it.phase += dt * 2.2;
    it.angle += it.spin * dt;
    it.y += it.vy * dt;
    it.x += Math.sin(it.phase) * it.drift * dt;

    const overlapping = it.y + it.r * 0.55 >= top &&
      it.y - it.r * 0.55 <= top + b.h + 12 &&
      Math.abs(it.x - b.x) <= b.w / 2 + it.r * 0.35;

    if (overlapping) {
      if (it.type === 'gem' || it.type === 'core') {
        const base = it.type === 'core' ? 25 : 10;
        game.combo += 1;
        game.caught = (game.caught || 0) + 1;
        const mult = 1 + Math.min(4, Math.floor(game.combo / 5));
        game.score += base * mult;
        burst(it.x, top + 6, it.type === 'core' ? '#ffd166' : '#7fd2ff', 12, 190);
        game.floats.push({ x: it.x, y: top - 6, text: '+' + (base * mult) + (mult > 1 ? '  ×' + mult : ''), life: 0.9, max: 0.9, color: it.type === 'core' ? '#ffd166' : '#7fd2ff', vy: -70 });
        game.freeze = 0.05;
        sfx[it.type === 'core' ? 'core' : 'gem']();
        syncHud();
      } else if (it.type === 'shield') {
        game.score += 15;
        game.shield = 1;
        burst(it.x, top + 6, '#9ef7d2', 16, 210);
        game.floats.push({ x: it.x, y: top - 6, text: '+15', life: 0.9, max: 0.9, color: '#9ef7d2', vy: -70 });
        sfx.shield();
        syncHud();
      } else if (game.shield > 0) {
        game.shield = 0;
        game.combo = Math.max(0, game.combo - 2);
        burst(it.x, top + 6, '#9ef7d2', 22, 280);
        game.shake = 8;
        sfx.shield();
        syncHud();
      } else {
        burst(it.x, top + 6, '#ff6b6b', 18, 250);
        game.freeze = 0.12;
        loseLife();
      }
      game.items.splice(i, 1);
      continue;
    }

    if (it.y - it.r > H + 30) {
      if (it.type === 'gem' || it.type === 'core') game.combo = 0;
      game.items.splice(i, 1);
    }
  }

  // Wave completion
  if (game.waveElapsed >= wave.length) {
    if (game.waveIndex >= WAVES.length - 1) {
      game.score += 120;
      const record = commitScore(game.score);
      game.mode = 'won';
      sfx.win();
      showOverlay(
        'All waves cleared',
        ratingHtml(game.score) + 'Final score <b>' + game.score + '</b> · lives left <b>' + game.lives + '</b>.<br />' +
          (record ? 'New personal best!' : 'Personal best <b>' + prefs.best + '</b>.') +
          '<br />The ore field is secure.',
        'Play again'
      );
    } else {
      const bonus = 60 * (game.waveIndex + 1);
      game.score += bonus;
      game.mode = 'break';
      sfx.wave();
      showOverlay(
        'Wave ' + (game.waveIndex + 1) + ' cleared',
        'Wave bonus <b>+' + bonus + '</b> · score <b>' + game.score + '</b> · lives <b>' + game.lives + '</b>.<br />' +
          (game.waveIndex === 0
            ? 'Bombs start dropping next wave — shields also enter the field.'
            : game.waveIndex === 1
              ? 'Catch a shield hex to absorb one hit. Combo multipliers stack to ×5.'
              : 'The field gets faster and denser from here. Keep the combo alive.'),
        'Start wave ' + (game.waveIndex + 2)
      );
    }
  }
}

/* ----------------------------------------------------------------- draw */

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#080d1a');
  g.addColorStop(0.55, '#12203a');
  g.addColorStop(1, '#22354f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Stars
  for (const s of game.stars) {
    ctx.globalAlpha = s.a * (0.7 + 0.3 * Math.sin(game.time * 1.4 + s.x));
    ctx.fillStyle = '#dfe9ff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Moon
  ctx.save();
  ctx.globalAlpha = 0.9;
  const mg = ctx.createRadialGradient(W * 0.82, H * 0.2, 6, W * 0.82, H * 0.2, 90);
  mg.addColorStop(0, 'rgba(255, 236, 194, 0.55)');
  mg.addColorStop(1, 'rgba(255, 236, 194, 0)');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(W * 0.82, H * 0.2, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4e8c8';
  ctx.beginPath();
  ctx.arc(W * 0.82, H * 0.2, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Distant ridges
  ctx.fillStyle = '#152640';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.76);
  for (let x = 0; x <= W; x += 40) {
    ctx.lineTo(x, H * 0.76 - Math.sin((x + 30) * 0.007) * 26 - Math.cos(x * 0.017) * 12);
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0d1b30';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.88);
  for (let x = 0; x <= W; x += 30) {
    ctx.lineTo(x, H * 0.88 - Math.sin(x * 0.011 + 1.2) * 18);
  }
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
}

function drawItem(it) {
  ctx.save();
  ctx.translate(it.x, it.y);

  if (it.type === 'gem') {
    ctx.rotate(it.angle);
    const g = ctx.createLinearGradient(-it.r, -it.r, it.r, it.r);
    g.addColorStop(0, '#cbeeff');
    g.addColorStop(1, '#4fb4e8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -it.r);
    ctx.lineTo(it.r * 0.82, 0);
    ctx.lineTo(0, it.r);
    ctx.lineTo(-it.r * 0.82, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (it.type === 'core') {
    const pulse = 1 + Math.sin(game.time * 6 + it.phase) * 0.08;
    ctx.shadowColor = 'rgba(255, 209, 102, 0.85)';
    ctx.shadowBlur = 18;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, it.r * pulse);
    g.addColorStop(0, '#fff6d8');
    g.addColorStop(1, '#e0a83a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, it.r * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.7)';
    ctx.beginPath();
    ctx.arc(0, 0, it.r * 1.45, 0, Math.PI * 2);
    ctx.stroke();
  } else if (it.type === 'rock') {
    ctx.rotate(it.angle);
    ctx.fillStyle = '#6f5a45';
    ctx.beginPath();
    const spikes = 7;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2;
      const rad = it.r * (0.78 + ((i * 37) % 10) / 28);
      ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.stroke();
  } else {
    const g = ctx.createRadialGradient(-3, -3, 2, 0, 0, it.r);
    g.addColorStop(0, '#ff9a9a');
    g.addColorStop(1, '#c22f2f');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, it.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffd3d3';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -it.r);
    ctx.quadraticCurveTo(7, -it.r - 9, 2, -it.r - 14);
    ctx.stroke();
    ctx.fillStyle = '#ffe28a';
    ctx.beginPath();
    ctx.arc(2, -it.r - 15, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBasket() {
  const b = game.basket;
  const top = basketTop();
  const half = b.w / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(224, 180, 95, 0.5)';
  ctx.shadowBlur = 18;

  // Rim
  ctx.fillStyle = '#e0b45f';
  ctx.beginPath();
  ctx.roundRect(b.x - half, top, b.w, 8, 4);
  ctx.fill();

  // Basket body
  const g = ctx.createLinearGradient(0, top, 0, top + b.h);
  g.addColorStop(0, '#7a5c2c');
  g.addColorStop(1, '#3d2d14');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(b.x - half + 4, top + 8);
  ctx.lineTo(b.x + half - 4, top + 8);
  ctx.lineTo(b.x + half - 20, top + b.h);
  ctx.lineTo(b.x - half + 20, top + b.h);
  ctx.closePath();
  ctx.fill();

  // Weave lines
  ctx.strokeStyle = 'rgba(224, 180, 95, 0.35)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = top + 8 + ((b.h - 8) * i) / 4;
    ctx.beginPath();
    ctx.moveTo(b.x - half + 4 + i * 2, y);
    ctx.lineTo(b.x + half - 4 - i * 2, y);
    ctx.stroke();
  }
  ctx.restore();

  // Catch light
  ctx.globalAlpha = 0.25 + 0.1 * Math.sin(game.time * 3);
  ctx.fillStyle = '#ffe6a8';
  ctx.fillRect(b.x - half, top + 8, b.w, 3);
  ctx.globalAlpha = 1;
}

function draw() {
  ctx.save();
  if (game.shake > 0.2) {
    ctx.translate((Math.random() - 0.5) * game.shake, (Math.random() - 0.5) * game.shake);
  }

  drawBackground();
  for (const it of game.items) drawItem(it);
  drawBasket();

  // Particles
  for (const p of game.parts) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Floating score popups
  for (const f of game.floats) {
    const a = Math.max(0, f.life / f.max);
    ctx.globalAlpha = a;
    ctx.fillStyle = f.color;
    ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // Damage flash
  if (game.flash > 0) {
    ctx.fillStyle = 'rgba(255, 70, 70, ' + (game.flash * 0.4) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  // Wave timer bar
  if (game.mode === 'playing') {
    const wave = WAVES[game.waveIndex];
    const p = Math.min(1, game.waveElapsed / wave.length);
    ctx.fillStyle = 'rgba(224, 180, 95, 0.16)';
    ctx.fillRect(0, 0, W, 3);
    ctx.fillStyle = 'rgba(224, 180, 95, 0.85)';
    ctx.fillRect(0, 0, W * p, 3);
  }

  // Shield badge
  if (game.shield > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(158, 247, 210, 0.9)';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SHIELD READY', 16, H - 108);
    ctx.strokeStyle = 'rgba(158, 247, 210, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const px = 118 + Math.cos(a) * 10;
      const py = H - 112 + Math.sin(a) * 10;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Combo
  if (game.combo >= 5) {
    const mult = 1 + Math.min(4, Math.floor(game.combo / 5));
    ctx.fillStyle = 'rgba(255, 238, 200, 0.9)';
    ctx.font = '600 15px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('COMBO ×' + mult, W / 2, 34);
  }
}

/* ----------------------------------------------------------------- loop */

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!paused) update(dt);
  draw();
  if (paused) drawPausedFrame();
  requestAnimationFrame(frame);
}

/* ---------------------------------------------------------------- input */

function setPointer(clientX) {
  const rect = canvas.getBoundingClientRect();
  game.pointer = ((clientX - rect.left) / rect.width) * W;
}

canvas.addEventListener('pointermove', (e) => setPointer(e.clientX));
canvas.addEventListener('pointerdown', (e) => {
  setPointer(e.clientX);
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointerleave', () => { game.pointer = null; });

window.addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'Space'].includes(e.code)) {
    e.preventDefault();
    game.keys.add(e.code);
    if (e.code === 'Space' && game.mode !== 'playing') el.oBtn.click();
  }
});
window.addEventListener('keyup', (e) => game.keys.delete(e.code));
window.addEventListener('blur', () => game.keys.clear());

el.oBtn.addEventListener('click', () => {
  if (game.mode === 'break') startWave(game.waveIndex + 1);
  else resetGame();
});

window.addEventListener('resize', resize);
resize();
game.caught = 0;
syncHud();
requestAnimationFrame(frame);
/* ------------------------------------------------------- system controls */

const btnPause = document.getElementById('btn-pause');
const btnMute = document.getElementById('btn-mute');

function paintControls() {
  if (btnPause) {
    btnPause.textContent = paused ? 'Resume' : 'Pause';
    btnPause.classList.toggle('is-on', paused);
    btnPause.setAttribute('aria-pressed', String(paused));
  }
  if (btnMute) {
    btnMute.textContent = prefs.muted ? 'Sound off' : 'Sound on';
    btnMute.classList.toggle('is-on', !prefs.muted);
    btnMute.setAttribute('aria-pressed', String(!prefs.muted));
  }
}

function togglePause() {
  if (!paused && game.mode !== 'playing') return;
  paused = !paused;
  paintControls();
}

function toggleMute() {
  prefs.muted = !prefs.muted;
  savePrefs();
  paintControls();
}

function drawPausedFrame() {
  ctx.fillStyle = 'rgba(4, 8, 16, 0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4e8c8';
  ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, H / 2 - 8);
  ctx.font = '500 14px "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(244, 232, 200, 0.72)';
  ctx.fillText('P or Esc resumes · R restarts · M mutes', W / 2, H / 2 + 22);
}

btnPause.addEventListener('click', togglePause);
btnMute.addEventListener('click', toggleMute);

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyP' || e.code === 'Escape') {
    e.preventDefault();
    togglePause();
  } else if (e.code === 'KeyM') {
    toggleMute();
  } else if (e.code === 'KeyR') {
    e.preventDefault();
    paused = false;
    resetGame();
    paintControls();
  }
});

paintControls();

/* ---------------------------------------------------- Tier 1: pause on blur */
document.addEventListener('visibilitychange', () => { if (document.hidden && typeof paused !== 'undefined' && !paused && typeof togglePause === 'function') togglePause(); });
window.addEventListener('blur', () => { if (typeof paused !== 'undefined' && !paused && typeof togglePause === 'function') togglePause(); });

/* ---------------------------------------------------- Tier 1: touch controls wiring */
(function wireTouchControls() {
  const buttons = document.querySelectorAll('.touch-controls button[data-code]');
  if (!buttons.length) return;
  buttons.forEach((btn) => {
    const code = btn.getAttribute('data-code');
    const key = code === 'Space' ? ' ' : code.replace('Digit', '');
    const fire = (type) => {
      const ev = new KeyboardEvent(type, { code, key, bubbles: true });
      window.dispatchEvent(ev);
      if (type === 'keydown' && ['Space'].includes(code)) {
        // also click primary overlay button if present
        const ob = document.getElementById('overlay-btn');
        if (ob && !ob.disabled) ob.click();
      }
    };
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); fire('keydown'); btn.classList.add('is-on'); }, { passive: false });
    btn.addEventListener('touchend', (e) => { e.preventDefault(); fire('keyup'); btn.classList.remove('is-on'); }, { passive: false });
    btn.addEventListener('touchcancel', () => { fire('keyup'); btn.classList.remove('is-on'); });
    // mouse fallback for testing
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); fire('keydown'); });
    btn.addEventListener('mouseup', () => fire('keyup'));
    btn.addEventListener('mouseleave', () => fire('keyup'));
  });
})();
