import './style.css';

const LOGICAL_WIDTH = 440;
const LOGICAL_HEIGHT = 172;
const GROUND_Y = 140;
const HIGH_SCORE_STORAGE_KEY = 'mewnich-cat-runner-hi';

type GamePhase = 'ready' | 'running' | 'gameover';
type LandmarkKind =
  'frauenkirche' | 'olympiaturm' | 'siegestor' | 'monopteros' | 'friedensengel';

interface LandmarkSpec {
  kind: LandmarkKind;
  label: string;
  width: number;
  height: number;
}

interface Obstacle extends LandmarkSpec {
  x: number;
  passed: boolean;
}

interface Cloud {
  x: number;
  y: number;
  scale: number;
  speed: number;
}

interface Star {
  x: number;
  y: number;
  size: number;
}

const LANDMARKS: readonly LandmarkSpec[] = [
  { kind: 'frauenkirche', label: 'Frauenkirche', width: 34, height: 48 },
  { kind: 'olympiaturm', label: 'Olympiaturm', width: 22, height: 56 },
  { kind: 'siegestor', label: 'Siegestor', width: 42, height: 34 },
  { kind: 'monopteros', label: 'Monopteros', width: 32, height: 36 },
  { kind: 'friedensengel', label: 'Friedensengel', width: 24, height: 46 },
];

const canvas = document.querySelector<HTMLCanvasElement>('#runner-canvas')!;
const soundToggle = document.querySelector<HTMLButtonElement>('#sound-toggle')!;
const ctx = canvas.getContext('2d')!;

let soundEnabled = false;
let audioCtx: AudioContext | null = null;

function playTone(
  frequency: number,
  durationSec: number,
  type: OscillatorType = 'square',
  gainPeak = 0.04,
) {
  if (!soundEnabled) return;
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, audioCtx.currentTime);
    gain.gain.setValueAtTime(gainPeak, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      audioCtx.currentTime + durationSec,
    );
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + durationSec);
  } catch {
    // Ignore audio errors in restricted frames.
  }
}

soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundToggle.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
  soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  if (soundEnabled) {
    playTone(580, 0.06);
  }
  canvas.focus();
});

function loadHighScore(): number {
  try {
    const raw = window.localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(value: number) {
  try {
    window.localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(value));
  } catch {
    // Ignore storage errors in sandboxed contexts.
  }
}

const cat = {
  x: 48,
  y: GROUND_Y,
  vy: 0,
  standWidth: 34,
  standHeight: 30,
  duckWidth: 40,
  duckHeight: 19,
  isJumping: false,
  isDucking: false,
  legPhase: 0,
  blinkTimer: 0,
};

let phase: GamePhase = 'ready';
let score = 0;
let highScore = loadHighScore();
let lastMilestone = 0;
let speed = 225;
let mountainOffset = 0;
let groundOffset = 0;
let spawnTimer = 0.9;
let gameOverAt = 0;
let obstacles: Obstacle[] = [];

const clouds: Cloud[] = [
  { x: 90, y: 34, scale: 0.9, speed: 18 },
  { x: 245, y: 24, scale: 1.1, speed: 14 },
  { x: 385, y: 46, scale: 0.75, speed: 22 },
];

const stars: Star[] = [
  { x: 48, y: 22, size: 2 },
  { x: 132, y: 40, size: 1.5 },
  { x: 210, y: 18, size: 2 },
  { x: 300, y: 34, size: 1.5 },
  { x: 382, y: 20, size: 2 },
];

const groundBumps = Array.from({ length: 24 }, (_, idx) => ({
  offset: idx * 24 + (idx % 3) * 5,
  width: idx % 2 === 0 ? 5 : 2,
  yOffset: idx % 3 === 0 ? 6 : 11,
}));

function syncCanvasResolution() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetWidth = Math.round(LOGICAL_WIDTH * dpr);
  const targetHeight = Math.round(LOGICAL_HEIGHT * dpr);
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function resetRun() {
  obstacles = [];
  score = 0;
  lastMilestone = 0;
  speed = 225;
  spawnTimer = 0.75;
  cat.y = GROUND_Y;
  cat.vy = 0;
  cat.isJumping = false;
  cat.isDucking = false;
  phase = 'running';
}

function triggerJump() {
  if (phase === 'ready') {
    resetRun();
    cat.vy = -445;
    cat.isJumping = true;
    playTone(520, 0.08);
    return;
  }

  if (phase === 'gameover') {
    if (performance.now() - gameOverAt > 260) {
      resetRun();
      cat.vy = -445;
      cat.isJumping = true;
      playTone(520, 0.08);
    }
    return;
  }

  if (!cat.isJumping) {
    cat.vy = -445;
    cat.isJumping = true;
    cat.isDucking = false;
    playTone(520, 0.08);
  }
}

function setDuck(active: boolean) {
  if (phase !== 'running') {
    cat.isDucking = false;
    return;
  }
  cat.isDucking = active;
  if (active && cat.isJumping && cat.vy < 240) {
    // Fast drop like Chrome Dino when pressing down mid-air.
    cat.vy = 240;
  }
}

window.addEventListener('keydown', (event) => {
  if (
    event.code === 'Space' ||
    event.code === 'ArrowUp' ||
    event.code === 'KeyW'
  ) {
    event.preventDefault();
    triggerJump();
  } else if (event.code === 'ArrowDown' || event.code === 'KeyS') {
    event.preventDefault();
    setDuck(true);
  } else if (event.code === 'Enter' && phase === 'gameover') {
    event.preventDefault();
    triggerJump();
  }
});

window.addEventListener('keyup', (event) => {
  if (event.code === 'ArrowDown' || event.code === 'KeyS') {
    setDuck(false);
  }
});

canvas.addEventListener('pointerdown', () => {
  canvas.focus();
  triggerJump();
});

function spawnObstacle() {
  const index = Math.floor(Math.random() * LANDMARKS.length);
  const spec = LANDMARKS[index] ?? LANDMARKS[0]!;
  obstacles.push({
    ...spec,
    x: LOGICAL_WIDTH + 20,
    passed: false,
  });
}

function getCatHitbox() {
  const width =
    cat.isDucking && !cat.isJumping ? cat.duckWidth : cat.standWidth;
  const height =
    cat.isDucking && !cat.isJumping ? cat.duckHeight : cat.standHeight;
  return {
    left: cat.x + 6,
    right: cat.x + width - 6,
    top: cat.y - height + 5,
    bottom: cat.y - 3,
  };
}

function getObstacleHitbox(obstacle: Obstacle) {
  return {
    left: obstacle.x + 5,
    right: obstacle.x + obstacle.width - 5,
    top: GROUND_Y - obstacle.height + 5,
    bottom: GROUND_Y - 2,
  };
}

function rectsOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
) {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function update(dt: number) {
  cat.blinkTimer += dt;

  if (phase !== 'running') return;

  score += dt * 13;
  const intScore = Math.floor(score);
  if (intScore > highScore) {
    highScore = intScore;
  }

  const milestone = Math.floor(intScore / 100);
  if (milestone > lastMilestone && intScore > 0) {
    lastMilestone = milestone;
    playTone(740, 0.09, 'triangle', 0.05);
  }

  speed = Math.min(440, 225 + intScore * 0.22);
  groundOffset = (groundOffset + speed * dt) % 24;
  mountainOffset = (mountainOffset + speed * 0.14 * dt) % LOGICAL_WIDTH;
  cat.legPhase += dt * (speed * 0.065);

  for (const cloud of clouds) {
    cloud.x -= cloud.speed * dt;
    if (cloud.x < -60) {
      cloud.x = LOGICAL_WIDTH + 40;
      cloud.y = 18 + Math.random() * 38;
    }
  }

  if (cat.isJumping) {
    const gravity = cat.isDucking ? 2200 : 1380;
    cat.vy += gravity * dt;
    cat.y += cat.vy * dt;
    if (cat.y >= GROUND_Y) {
      cat.y = GROUND_Y;
      cat.vy = 0;
      cat.isJumping = false;
    }
  }

  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnObstacle();
    const minGap = Math.max(0.72, 1.32 - (speed - 225) * 0.0022);
    spawnTimer = minGap + Math.random() * 0.72;
  }

  const catBox = getCatHitbox();
  for (const obstacle of obstacles) {
    obstacle.x -= speed * dt;
    if (!obstacle.passed && obstacle.x + obstacle.width < cat.x) {
      obstacle.passed = true;
    }
    if (rectsOverlap(catBox, getObstacleHitbox(obstacle))) {
      phase = 'gameover';
      gameOverAt = performance.now();
      saveHighScore(highScore);
      playTone(190, 0.18, 'sawtooth', 0.04);
      break;
    }
  }

  obstacles = obstacles.filter((obstacle) => obstacle.x + obstacle.width > -30);
}

function isNightCycle(): boolean {
  return Math.floor(score / 400) % 2 === 1;
}

function drawBackground(night: boolean) {
  ctx.fillStyle = night ? '#1f322d' : '#faf8f2';
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  if (night) {
    ctx.fillStyle = '#e7ece4';
    for (const star of stars) {
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
      ctx.fill();
    }
    // Crescent moon
    ctx.fillStyle = '#f3c79d';
    ctx.beginPath();
    ctx.arc(395, 34, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1f322d';
    ctx.beginPath();
    ctx.arc(399, 31, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clouds
  ctx.fillStyle = night ? '#2c443d' : '#e6ece4';
  for (const cloud of clouds) {
    const s = cloud.scale;
    ctx.beginPath();
    ctx.roundRect(cloud.x, cloud.y, 34 * s, 10 * s, 5 * s);
    ctx.arc(cloud.x + 11 * s, cloud.y, 7 * s, 0, Math.PI * 2);
    ctx.arc(cloud.x + 22 * s, cloud.y - 2 * s, 8 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Distant Bavarian Alps silhouette
  ctx.fillStyle = night ? '#263e38' : '#dfece0';
  for (let pass = 0; pass < 2; pass++) {
    const startX = -mountainOffset + pass * LOGICAL_WIDTH;
    ctx.beginPath();
    ctx.moveTo(startX, GROUND_Y);
    ctx.lineTo(startX + 45, GROUND_Y - 26);
    ctx.lineTo(startX + 90, GROUND_Y - 10);
    ctx.lineTo(startX + 145, GROUND_Y - 34);
    ctx.lineTo(startX + 205, GROUND_Y - 12);
    ctx.lineTo(startX + 265, GROUND_Y - 30);
    ctx.lineTo(startX + 330, GROUND_Y - 14);
    ctx.lineTo(startX + 385, GROUND_Y - 28);
    ctx.lineTo(startX + LOGICAL_WIDTH, GROUND_Y - 8);
    ctx.lineTo(startX + LOGICAL_WIDTH, GROUND_Y);
    ctx.closePath();
    ctx.fill();
  }

  // Ground line & pebbles
  ctx.strokeStyle = night ? '#8ea89c' : '#52685b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  ctx.lineTo(LOGICAL_WIDTH, GROUND_Y);
  ctx.stroke();

  ctx.fillStyle = night ? '#5f7a6e' : '#96a89c';
  for (const bump of groundBumps) {
    const bx =
      ((((bump.offset - groundOffset) % (LOGICAL_WIDTH + 40)) +
        (LOGICAL_WIDTH + 40)) %
        (LOGICAL_WIDTH + 40)) -
      20;
    ctx.fillRect(bx, GROUND_Y + bump.yOffset, bump.width, 2);
  }
}

function drawFrauenkirche(x: number, bottomY: number, night: boolean) {
  const brick = night ? '#c67358' : '#b85d43';
  const dome = night ? '#67aa92' : '#3d7d68';
  const outline = night ? '#e8dfd5' : '#453c38';

  // Main nave
  ctx.fillStyle = brick;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;
  ctx.fillRect(x + 2, bottomY - 20, 30, 20);
  ctx.strokeRect(x + 2, bottomY - 20, 30, 20);

  // Twin towers
  for (const tx of [x + 4, x + 20]) {
    ctx.fillStyle = brick;
    ctx.fillRect(tx, bottomY - 38, 10, 38);
    ctx.strokeRect(tx, bottomY - 38, 10, 38);

    // Onion dome
    ctx.fillStyle = dome;
    ctx.beginPath();
    ctx.moveTo(tx - 1, bottomY - 38);
    ctx.quadraticCurveTo(tx + 5, bottomY - 51, tx + 11, bottomY - 38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Spire tip
    ctx.beginPath();
    ctx.moveTo(tx + 5, bottomY - 45);
    ctx.lineTo(tx + 5, bottomY - 49);
    ctx.stroke();
  }
}

function drawOlympiaturm(x: number, bottomY: number, night: boolean) {
  const concrete = night ? '#d5ddd8' : '#cfd7d2';
  const accent = '#27665c';
  const outline = night ? '#e8dfd5' : '#453c38';

  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;

  // Base
  ctx.fillStyle = concrete;
  ctx.beginPath();
  ctx.moveTo(x + 6, bottomY);
  ctx.lineTo(x + 9, bottomY - 42);
  ctx.lineTo(x + 13, bottomY - 42);
  ctx.lineTo(x + 16, bottomY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Observation pods
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x + 3, bottomY - 40, 16, 7, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = concrete;
  ctx.beginPath();
  ctx.roundRect(x + 5, bottomY - 32, 12, 4, 2);
  ctx.fill();
  ctx.stroke();

  // Antenna spire
  ctx.beginPath();
  ctx.moveTo(x + 11, bottomY - 42);
  ctx.lineTo(x + 11, bottomY - 56);
  ctx.stroke();
}

function drawSiegestor(x: number, bottomY: number, night: boolean) {
  const stone = night ? '#e3d5be' : '#e6d8be';
  const bronze = '#67aa92';
  const outline = night ? '#e8dfd5' : '#453c38';

  ctx.fillStyle = stone;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;

  ctx.fillRect(x + 2, bottomY - 24, 38, 24);
  ctx.strokeRect(x + 2, bottomY - 24, 38, 24);

  // Three arches cutout
  ctx.fillStyle = night ? '#1f322d' : '#faf8f2';
  for (const [ax, aw, ah] of [
    [x + 5, 7, 13],
    [x + 16, 10, 17],
    [x + 30, 7, 13],
  ] as const) {
    ctx.beginPath();
    ctx.roundRect(ax, bottomY - ah, aw, ah, [aw / 2, aw / 2, 0, 0]);
    ctx.fill();
    ctx.stroke();
  }

  // Bavaria Quadriga silhouette on top
  ctx.fillStyle = bronze;
  ctx.fillRect(x + 13, bottomY - 31, 16, 7);
  ctx.strokeRect(x + 13, bottomY - 31, 16, 7);
}

function drawMonopteros(x: number, bottomY: number, night: boolean) {
  const stone = night ? '#e3d5be' : '#ebe0ca';
  const roof = '#4f8672';
  const outline = night ? '#e8dfd5' : '#453c38';

  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;

  // Steps base
  ctx.fillStyle = stone;
  ctx.fillRect(x + 2, bottomY - 8, 28, 8);
  ctx.strokeRect(x + 2, bottomY - 8, 28, 8);

  // Columns
  for (const cx of [x + 6, x + 13, x + 20, x + 25]) {
    ctx.fillRect(cx, bottomY - 23, 2.5, 15);
  }

  // Classical dome roof
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(x + 2, bottomY - 23);
  ctx.quadraticCurveTo(x + 16, bottomY - 37, x + 30, bottomY - 23);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawFriedensengel(x: number, bottomY: number, night: boolean) {
  const stone = night ? '#d9d3c4' : '#ded6c3';
  const gold = '#e9b949';
  const outline = night ? '#e8dfd5' : '#453c38';

  ctx.strokeStyle = outline;
  ctx.lineWidth = 1.5;

  // Pedestal + column
  ctx.fillStyle = stone;
  ctx.fillRect(x + 5, bottomY - 10, 14, 10);
  ctx.strokeRect(x + 5, bottomY - 10, 14, 10);
  ctx.fillRect(x + 9, bottomY - 35, 6, 25);
  ctx.strokeRect(x + 9, bottomY - 35, 6, 25);

  // Golden angel on top
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.arc(x + 12, bottomY - 40, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Wings
  ctx.beginPath();
  ctx.moveTo(x + 7, bottomY - 41);
  ctx.lineTo(x + 3, bottomY - 45);
  ctx.moveTo(x + 17, bottomY - 41);
  ctx.lineTo(x + 21, bottomY - 45);
  ctx.stroke();
}

function drawObstacle(obstacle: Obstacle, night: boolean) {
  switch (obstacle.kind) {
    case 'frauenkirche':
      drawFrauenkirche(obstacle.x, GROUND_Y, night);
      break;
    case 'olympiaturm':
      drawOlympiaturm(obstacle.x, GROUND_Y, night);
      break;
    case 'siegestor':
      drawSiegestor(obstacle.x, GROUND_Y, night);
      break;
    case 'monopteros':
      drawMonopteros(obstacle.x, GROUND_Y, night);
      break;
    case 'friedensengel':
      drawFriedensengel(obstacle.x, GROUND_Y, night);
      break;
  }

  // Subtle Munich landmark name label below ground track
  ctx.fillStyle = night ? '#b8cbc2' : '#52685b';
  ctx.font = '600 8px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(obstacle.label, obstacle.x + obstacle.width / 2, GROUND_Y + 18);
}

function drawCat(night: boolean) {
  const fur = '#f3c79d';
  const earInner = '#e9a978';
  const stroke = night ? '#f7efe6' : '#754f42';
  const eyeColor = night ? '#1f322d' : '#453c38';
  const nose = '#d88778';

  const ducking = cat.isDucking && !cat.isJumping;
  const x = cat.x;
  const y = cat.y;
  const stride = Math.sin(cat.legPhase) * 3.5;
  const tailBob = Math.sin(cat.legPhase * 0.6) * 2.5;

  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (ducking) {
    // Low stretched sprinting cat
    ctx.beginPath();
    ctx.moveTo(x + 4, y - 10);
    ctx.quadraticCurveTo(x - 6, y - 16 + tailBob, x - 3, y - 22);
    ctx.stroke();

    ctx.fillStyle = fur;
    ctx.beginPath();
    ctx.roundRect(x + 4, y - 16, 28, 12, 6);
    ctx.fill();
    ctx.stroke();

    // Head forward
    ctx.beginPath();
    ctx.arc(x + 32, y - 12, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ears
    ctx.fillStyle = earInner;
    ctx.beginPath();
    ctx.moveTo(x + 26, y - 18);
    ctx.lineTo(x + 28, y - 24);
    ctx.lineTo(x + 32, y - 19);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Eye
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(x + 35, y - 13, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Legs
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    ctx.moveTo(x + 10, y - 4);
    ctx.lineTo(x + 8 - stride, y);
    ctx.moveTo(x + 24, y - 4);
    ctx.lineTo(x + 26 + stride, y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Tail
  ctx.beginPath();
  ctx.moveTo(x + 5, y - 11);
  ctx.quadraticCurveTo(x - 5, y - 18 + tailBob, x - 2, y - 26 + tailBob);
  ctx.stroke();

  // Body
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.roundRect(x + 4, y - 18, 20, 14, 6);
  ctx.fill();
  ctx.stroke();

  // Running legs
  const frontLeg = cat.isJumping ? -2 : stride;
  const backLeg = cat.isJumping ? 2 : -stride;
  ctx.beginPath();
  ctx.moveTo(x + 9, y - 4);
  ctx.lineTo(x + 9 + backLeg, y);
  ctx.moveTo(x + 19, y - 4);
  ctx.lineTo(x + 19 + frontLeg, y);
  ctx.stroke();

  // Head
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.arc(x + 24, y - 21, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Ears
  ctx.fillStyle = earInner;
  ctx.beginPath();
  ctx.moveTo(x + 17, y - 27);
  ctx.lineTo(x + 18, y - 34);
  ctx.lineTo(x + 23, y - 29);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x + 25, y - 29);
  ctx.lineTo(x + 30, y - 34);
  ctx.lineTo(x + 31, y - 27);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Eyes (dizzy X on game over, blink occasionally when ready)
  if (phase === 'gameover') {
    ctx.strokeStyle = eyeColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + 22, y - 23);
    ctx.lineTo(x + 25, y - 20);
    ctx.moveTo(x + 25, y - 23);
    ctx.lineTo(x + 22, y - 20);
    ctx.moveTo(x + 27, y - 23);
    ctx.lineTo(x + 30, y - 20);
    ctx.moveTo(x + 30, y - 23);
    ctx.lineTo(x + 27, y - 20);
    ctx.stroke();
  } else if (phase === 'ready' && Math.floor(cat.blinkTimer * 2) % 7 === 0) {
    ctx.strokeStyle = eyeColor;
    ctx.beginPath();
    ctx.moveTo(x + 21, y - 21);
    ctx.lineTo(x + 24, y - 21);
    ctx.moveTo(x + 27, y - 21);
    ctx.lineTo(x + 30, y - 21);
    ctx.stroke();
  } else {
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(x + 23, y - 21.5, 1.5, 0, Math.PI * 2);
    ctx.arc(x + 28.5, y - 21.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose & whiskers
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.arc(x + 26.5, y - 18.5, 1.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + 31, y - 19);
  ctx.lineTo(x + 36, y - 20);
  ctx.moveTo(x + 31, y - 17);
  ctx.lineTo(x + 36, y - 16);
  ctx.stroke();

  ctx.restore();
}

function drawHud(night: boolean) {
  const paddedScore = String(Math.floor(score)).padStart(5, '0');
  const paddedHi = String(highScore).padStart(5, '0');

  ctx.textAlign = 'left';
  ctx.fillStyle = night ? '#a7bfb3' : '#66746b';
  ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('MUNICH CAT RUNNER', 14, 20);

  ctx.textAlign = 'right';
  ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = night ? '#93ada0' : '#66746b';
  ctx.fillText(`HI ${paddedHi}`, LOGICAL_WIDTH - 68, 21);
  ctx.fillStyle = night ? '#f4f1e8' : '#263e38';
  ctx.fillText(paddedScore, LOGICAL_WIDTH - 14, 21);

  if (phase === 'ready') {
    ctx.textAlign = 'center';
    ctx.fillStyle = night ? '#e7ece4' : '#263e38';
    ctx.font = '700 13px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(
      'Press Space or Tap to Jump Over Munich!',
      LOGICAL_WIDTH / 2,
      78,
    );
  } else if (phase === 'gameover') {
    ctx.fillStyle = night
      ? 'rgba(20, 34, 30, 0.72)'
      : 'rgba(250, 248, 242, 0.78)';
    ctx.beginPath();
    ctx.roundRect(LOGICAL_WIDTH / 2 - 115, 42, 230, 56, 12);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = night ? '#f3c79d' : '#8f3023';
    ctx.font = '800 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('GAME OVER', LOGICAL_WIDTH / 2, 66);

    ctx.fillStyle = night ? '#e7ece4' : '#263e38';
    ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Press Space or Tap to Play Again', LOGICAL_WIDTH / 2, 85);
  }
}

let lastTime = performance.now();

function frame(now: number) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  syncCanvasResolution();
  update(dt);

  const night = isNightCycle();
  drawBackground(night);
  for (const obstacle of obstacles) {
    drawObstacle(obstacle, night);
  }
  drawCat(night);
  drawHud(night);

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
