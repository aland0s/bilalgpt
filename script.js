import { CONFIG } from './config.js';

/* ============================================================
   Утилиты
   ============================================================ */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Обрезка до max «видимых» символов (корректно с эмодзи и суррогатами) */
function truncate(text, max) {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  return chars.slice(0, max - 1).join('').trimEnd() + '…';
}

/** Приводим ответ LLM к одной аккуратной строке */
function normalizeAnswer(raw) {
  return String(raw).replace(/\s+/g, ' ').trim();
}

/* ============================================================
   DOM
   ============================================================ */

const faceEl     = document.getElementById('face');
const formEl     = document.getElementById('composer');
const inputEl    = document.getElementById('prompt');
const sendEl     = document.getElementById('send');
const statusRow  = document.getElementById('status');
const statusText = document.getElementById('statusText');
const dotsEl     = document.getElementById('dots');
const canvas     = document.getElementById('physics');
const ctx        = canvas.getContext('2d');

/* ============================================================
   Проверка CDN-библиотек
   ============================================================ */

const hasMatter = typeof window.Matter !== 'undefined';
const hasQrLib  = typeof window.qrcode === 'function';

if (hasQrLib) {
  // qrcode-generator по умолчанию кодирует по одному байту на символ — кириллица
  // превратилась бы в кашу. Принудительно включаем UTF-8.
  const encoder = new TextEncoder();
  window.qrcode.stringToBytes = (str) => Array.from(encoder.encode(str));
}

/* ============================================================
   Звук (Web Audio — чтобы разблокировать автоплей по жесту)
   ============================================================ */

const Sound = {
  ctx: null,
  buffer: null,
  src: '',

  init(src) {
    this.src = src;
  },

  /** Вызывается на первом пользовательском жесте (сабмит) */
  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this._load(); // грузим фоном, не блокируя UI
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch (_) { /* игнорируем */ }
    }
  },

  async _load() {
    if (!this.src || !this.ctx) return;
    try {
      const res = await fetch(this.src);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = await res.arrayBuffer();
      this.buffer = await this.ctx.decodeAudioData(buf);
    } catch (err) {
      console.warn('[sound] не удалось загрузить', this.src, err);
    }
  },

  play() {
    if (!this.ctx || !this.buffer) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});

    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;

    const gain = this.ctx.createGain();
    gain.gain.value = CONFIG.audio.volume ?? 0.8;

    source.connect(gain).connect(this.ctx.destination);
    source.start();
  },
};

/* ============================================================
   Лицо: video или lottie
   ============================================================ */

let faceKind = 'none';
let videoEl = null;
let lottieEl = null;

function buildFace() {
  faceEl.innerHTML = '';
  const { mode, src } = CONFIG.face;

  if (mode === 'lottie') {
    const player = document.createElement('lottie-player');
    player.setAttribute('src', src);
    player.setAttribute('background', 'transparent');
    player.setAttribute('speed', '1');
    player.setAttribute('renderer', 'svg');
    // без атрибута loop — проигрываем один раз по триггеру
    faceEl.appendChild(player);
    lottieEl = player;
    faceKind = 'lottie';
    return;
  }

  const video = document.createElement('video');
  video.src = src;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.addEventListener('ended', () => {
    // Возвращаемся на первый кадр — «лицо в покое»
    try {
      video.pause();
      video.currentTime = 0;
    } catch (_) { /* игнорируем */ }
  });

  faceEl.appendChild(video);
  videoEl = video;
  faceKind = 'video';
}

function playFaceAnimation() {
  if (faceKind === 'video' && videoEl) {
    try { videoEl.currentTime = 0; } catch (_) { /* игнорируем */ }
    const p = videoEl.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
    return;
  }
  if (faceKind === 'lottie' && lottieEl) {
    try {
      lottieEl.stop();
      lottieEl.play();
    } catch (_) { /* плеер мог ещё не загрузиться */ }
  }
}

/* ============================================================
   Физика (Matter.js) + собственный рендер в canvas
   ============================================================ */

const state = {
  busy: false,
  qrBodies: [],           // тела в порядке появления (для удаления старых)
  textures: new Map(),    // body.id -> canvas с QR
  walls: [],
  dpr: 1,
};

let engine = null;
let world = null;

function initPhysics() {
  if (!hasMatter) return;

  engine = Matter.Engine.create({ gravity: { x: 0, y: CONFIG.physics.gravity } });
  world = engine.world;
  rebuildWalls();
}

/** Стены и пол по границам окна. При ресайзе пересоздаём, QR не трогаем. */
function rebuildWalls() {
  if (!world) return;

  const w = window.innerWidth;
  const h = window.innerHeight;
  const t = 400; // толщина стен с большим запасом

  if (state.walls.length) {
    Matter.Composite.remove(world, state.walls);
  }

  state.walls = [
    // пол: верхняя грань ровно по нижней границе окна
    Matter.Bodies.rectangle(w / 2, h + t / 2, w * 4, t, { isStatic: true, label: 'floor' }),
    // стены
    Matter.Bodies.rectangle(-t / 2, h / 2, t, h * 4, { isStatic: true, label: 'wall-left' }),
    Matter.Bodies.rectangle(w + t / 2, h / 2, t, h * 4, { isStatic: true, label: 'wall-right' }),
  ];

  Matter.Composite.add(world, state.walls);
}

/** Размер canvas под устройства с DPR > 1 */
function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;

  state.dpr = dpr;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Точка «рот» в координатах окна */
function mouthPoint() {
  const rect = faceEl.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    return { x: window.innerWidth / 2, y: window.innerHeight * 0.25 };
  }
  return {
    x: rect.left + (rect.width * CONFIG.mouth.xPercent) / 100,
    y: rect.top + (rect.height * CONFIG.mouth.yPercent) / 100,
  };
}

/**
 * Рисует QR в offscreen-canvas.
 * @returns {HTMLCanvasElement|null}
 */
function makeQrTexture(text, sizeCss) {
  if (!hasQrLib) return null;

  try {
    const qr = window.qrcode(0, 'L'); // 0 = автоподбор версии, L = максимальная ёмкость
    qr.addData(text);
    qr.make();

    const count = qr.getModuleCount();
    const quiet = 4;                       // «тихая зона» — обязательна для сканера
    const total = count + quiet * 2;

    const px = Math.max(64, Math.round(sizeCss * state.dpr));
    const cv = document.createElement('canvas');
    cv.width = px;
    cv.height = px;

    const c = cv.getContext('2d');
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, px, px);

    c.fillStyle = '#000000';
    const cell = px / total;
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (!qr.isDark(row, col)) continue;
        const x1 = Math.round((col + quiet) * cell);
        const y1 = Math.round((row + quiet) * cell);
        const x2 = Math.round((col + quiet + 1) * cell);
        const y2 = Math.round((row + quiet + 1) * cell);
        c.fillRect(x1, y1, x2 - x1, y2 - y1);
      }
    }
    return cv;
  } catch (err) {
    console.error('[qr] не удалось собрать QR:', err);
    return null;
  }
}

/** Удаляет QR из мира, из текстур и из очереди */
function removeQr(body) {
  if (!world) return;
  Matter.Composite.remove(world, body);
  state.textures.delete(body.id);
  const i = state.qrBodies.indexOf(body);
  if (i !== -1) state.qrBodies.splice(i, 1);
}

/** «Выплёвывает» новый QR из точки рта */
function spawnQr(text) {
  if (!world) return;

  const size = CONFIG.physics.qrSize;
  const texture = makeQrTexture(text, size);
  if (!texture) return;

  const p = CONFIG.physics;
  const { x, y } = mouthPoint();

  const body = Matter.Bodies.rectangle(x, y, size, size, {
    friction: p.friction,
    frictionAir: 0.015,
    restitution: p.restitution,
    density: 0.002,
    angle: (Math.random() - 0.5) * 0.5,
  });

  // Небольшой разброс, чтобы кучка выглядела живее
  Matter.Body.setVelocity(body, {
    x: p.spitVelocity.x * (0.5 + Math.random()),
    y: p.spitVelocity.y * (0.75 + Math.random() * 0.5),
  });
  Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.35);

  Matter.Composite.add(world, body);
  state.textures.set(body.id, texture);
  state.qrBodies.push(body);

  // Лимит: удаляем самые старые
  while (state.qrBodies.length > CONFIG.limits.maxQrOnScreen) {
    removeQr(state.qrBodies[0]);
  }
}

/** Отрисовка всех QR поверх пустого canvas */
function renderQr() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  ctx.clearRect(0, 0, w, h);

  const size = CONFIG.physics.qrSize;

  for (const body of state.qrBodies) {
    const tex = state.textures.get(body.id);
    if (!tex) continue;

    ctx.save();
    ctx.translate(body.position.x, body.position.y);
    ctx.rotate(body.angle);

    // лёгкая тень — чтобы кучка читалась как объём
    ctx.shadowColor = 'rgba(0, 0, 0, 0.12)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;

    ctx.drawImage(tex, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}

/* ---------- Цикл: фиксированный шаг физики + рендер ---------- */

const STEP = 1000 / 60;
let lastTime = 0;
let accumulator = 0;

function loop(now) {
  if (!lastTime) lastTime = now;
  let dt = now - lastTime;
  lastTime = now;

  // после сворачивания вкладки не даём физике «прыгнуть»
  if (dt > 100) dt = 100;
  accumulator += dt;

  let guard = 0;
  while (accumulator >= STEP && guard++ < 5) {
    if (engine) Matter.Engine.update(engine, STEP);
    accumulator -= STEP;
  }

  renderQr();
  requestAnimationFrame(loop);
}

/* ============================================================
   Сеть
   ============================================================ */

async function askWorker(prompt) {
  const { url, timeoutMs } = CONFIG.worker;

  if (!url || /YOUR-WORKER/i.test(url)) {
    throw new Error('Воркер не настроен: укажи его URL в config.js');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error('bad status');

    const data = await res.json();
    const text = data && typeof data.text === 'string' ? normalizeAnswer(data.text) : '';
    if (!text) throw new Error('empty answer');

    return truncate(text, CONFIG.limits.maxQrChars);
  } catch (_) {
    throw new Error('Не удалось получить ответ, попробуй ещё раз');
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================
   UI: статус, блокировка, авторазмер textarea
   ============================================================ */

function setBusy(busy) {
  state.busy = busy;
  inputEl.disabled = busy;
  sendEl.disabled = busy;
}

function setStatus(mode, text = '') {
  statusRow.classList.toggle('is-error', mode === 'error');
  dotsEl.hidden = mode !== 'thinking';
  statusText.textContent = mode === 'thinking' ? 'думает…' : text;
}

function autoGrow() {
  inputEl.style.height = 'auto';
  inputEl.style.height = Math.min(inputEl.scrollHeight, 140) + 'px';
}

/* ============================================================
   Основной сценарий
   ============================================================ */

async function onSubmit(event) {
  event.preventDefault();
  if (state.busy) return;

  const prompt = inputEl.value.trim();
  if (!prompt) {
    inputEl.focus();
    return;
  }

  // Разблокировка звука должна произойти в обработчике жеста
  Sound.unlock();

  setBusy(true);
  setStatus('thinking');

  try {
    const answer = await askWorker(prompt);

    inputEl.value = '';
    autoGrow();
    setStatus(null);

    // 1) запускаем анимацию рта
    playFaceAnimation();

    // 2) ждём момент, когда рот открыт
    await wait(CONFIG.mouth.qrSpawnTimeMs);

    // 3) плюём: звук + рождение QR
    Sound.play();
    spawnQr(answer);
  } catch (err) {
    setStatus('error', err.message || 'Не удалось получить ответ, попробуй ещё раз');
  } finally {
    setBusy(false);
  }
}

/* ============================================================
   Инициализация
   ============================================================ */

function onResize() {
  resizeCanvas();
  rebuildWalls(); // QR-тела остаются на месте — двигаются только стены
}

function init() {
  buildFace();
  Sound.init(CONFIG.audio.spit);

  resizeCanvas();
  initPhysics();
  requestAnimationFrame(loop);

  formEl.addEventListener('submit', onSubmit);

  inputEl.addEventListener('input', () => {
    autoGrow();
    // убираем старую ошибку, как только пользователь начал печатать
    if (statusRow.classList.contains('is-error')) setStatus(null);
  });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      formEl.requestSubmit();
    }
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(onResize, 120);
  });
  window.addEventListener('orientationchange', () => setTimeout(onResize, 200));

  // Диагностика: если CDN не поднялся — говорим об этом в интерфейсе
  if (!hasMatter || !hasQrLib) {
    setStatus('error', 'Не загрузились библиотеки с CDN. Проверь сеть и обнови страницу.');
  }
}

init();