const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0";
const MODELS = "https://storage.googleapis.com/mediapipe-models";
const POSE = `${MODELS}/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task`;
const HAND = `${MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`;
const FACE = `${MODELS}/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite`;

const $ = (id) => document.getElementById(id);
const video = $("video"), canvas = $("view"), ctx = canvas.getContext("2d");
const MINT = "#41ffb9", VIOLET = "#d2a0ff", GOLD = "#ffc83c", WHITE = "#faf7f5", GREY = "#a5a5a5";
const COLOR = { Left: MINT, Right: VIOLET };
const HUSS = ["#ff2d2d", "#ffcd00", "#1e90ff", "#ffffff"];
const SHOULDER = { Left: 11, Right: 12 }, ELBOW = { Left: 13, Right: 14 }, WRIST = { Left: 15, Right: 16 };
const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
const TIPS = [4, 8, 12, 16, 20];
const MIN_SPEED = 2.7, POP_LIFE = 1, MARGIN = 0.7;
const MONO = '"JetBrains Mono", ui-monospace, monospace';

const len = (a, b = [0, 0]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const between = (low, high) => low + Math.random() * (high - low);

class SwipeDetector {
  window = 0.22; travel = 0.5; cooldown = 0.28; maxGap = 0.3;
  paths = { Left: [], Right: [] };
  spent = { Left: null, Right: null };
  widths = [];
  speed = 0;
  last = { Left: -1e9, Right: -1e9 };

  update(hands, width, now) {
    if (width) {
      this.widths.push(width);
      if (this.widths.length > 30) this.widths.shift();
    }
    if (!this.widths.length) return [];
    const unit = [...this.widths].sort((a, b) => a - b)[this.widths.length >> 1];
    const state = {}, ready = [];
    for (const side of ["Left", "Right"]) {
      const spot = hands[side];
      let path = this.paths[side];
      if (spot) {
        if (path.length && now - path.at(-1).t > this.maxGap) {
          path = [];
          this.spent[side] = null;
        }
        path.push({ t: now, p: [spot[0] / unit, spot[1] / unit] });
      }
      path = this.paths[side] = path.filter((s) => now - s.t <= this.window + this.maxGap);
      let recent = spot ? path.filter((s) => now - s.t <= this.window) : [];
      if (recent.length === 1 && path.length > 1) recent = path.slice(-2);
      if (recent.length < 2) {
        state[side] = { fast: 0, v: [0, 0] };
        continue;
      }
      const end = recent.at(-1), back = recent.findLast((s) => end.t - s.t >= 0.09) ?? recent[0];
      const dt = Math.max(end.t - back.t, 1e-3);
      const v = [(end.p[0] - back.p[0]) / dt, (end.p[1] - back.p[1]) / dt];
      let move = [0, 0];
      for (const s of recent.slice(0, -1)) {
        const m = [end.p[0] - s.p[0], end.p[1] - s.p[1]];
        if (len(m) > len(move)) move = m;
      }
      const fast = len(v), done = this.spent[side];
      state[side] = { fast, v };
      if (done && (fast < 0.45 * MIN_SPEED || v[0] * done[0] + v[1] * done[1] < 0)) this.spent[side] = null;
      if (!this.spent[side] && now - this.last[side] >= this.cooldown && fast >= MIN_SPEED && len(move) >= this.travel && v[0] * move[0] + v[1] * move[1] > 0) ready.push(side);
    }
    this.speed = Math.max(state.Left.fast, state.Right.fast);
    return ready.map((side) => {
      const { fast, v } = state[side];
      this.spent[side] = [v[0] / fast, v[1] / fast];
      this.last[side] = now;
      return { side, speed: fast };
    });
  }
}

let audio, loud = true, takes = [];

async function loadHuss() {
  takes = await Promise.all([1, 2, 3, 4, 5, 6].map(async (i) => {
    const file = await fetch(`huss${i}.mp3`);
    return audio.decodeAudioData(await file.arrayBuffer());
  }));
}

function playHuss(i, wait) {
  if (!loud || !takes.length) return;
  const source = audio.createBufferSource();
  source.buffer = takes[i % takes.length];
  source.connect(audio.destination);
  source.start(audio.currentTime + wait);
}

let W = 0, H = 0, U = 1, scale = 1, left = 0, top = 0;

function resize() {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth;
  H = innerHeight;
  U = clamp(Math.min(W, H) / 720, 0.62, 1.25);
  canvas.width = W * ratio;
  canvas.height = H * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const vw = video.videoWidth || 1280, vh = video.videoHeight || 720;
  scale = Math.max(W / vw, H / vh);
  left = (W - vw * scale) / 2;
  top = (H - vh * scale) / 2;
}

const place = (p) => [W - (left + p.x * video.videoWidth * scale), top + p.y * video.videoHeight * scale];

function line(points, color, width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.stroke();
}

function dot(p, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(p[0], p[1], r, 0, 7);
  ctx.fill();
}

function label(words, x, y, color, size = 17, right = false) {
  size *= U;
  ctx.font = `500 ${size}px ${MONO}`;
  const w = ctx.measureText(words).width + size * 1.3, h = size * 1.9;
  x = clamp(right ? x - w : x, 0, W - w);
  y = clamp(y, 0, H - h);
  ctx.fillStyle = "rgba(18, 20, 25, .82)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 3, h);
  ctx.fillStyle = WHITE;
  ctx.textBaseline = "middle";
  ctx.fillText(words, x + size * 0.7, y + h / 2 + 1);
  return h;
}

function drawHand(side, hand) {
  const color = COLOR[side], { center: [cx, cy], half } = hand;
  if (hand.points) {
    FINGERS.forEach((f) => line(f.map((i) => hand.points[i]), color, 1.5));
    hand.points.forEach((p, i) => dot(p, TIPS.includes(i) ? 4 : 2, TIPS.includes(i) ? WHITE : color));
  }
  const x0 = cx - half, y0 = cy - half, x1 = cx + half, y1 = cy + half, c = 16 * U;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(x0, y0, half * 2, half * 2);
  for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
    line([[x + c * dx, y], [x, y], [x, y + c * dy]], color, 3);
  }
  const name = `${side.toUpperCase()} ${hand.points ? "HAND" : "WRIST"} ${hand.score.toFixed(2)}`;
  label(name, x0, y0 - 36 * U > 60 * U ? y0 - 36 * U : y1 + 6, color, 17);
}

const pops = [];

function drawPop(pop, now) {
  const age = now - pop.born;
  if (age >= POP_LIFE) return false;
  const size = pop.size * (1 + 0.6 * Math.max(0, 1 - age / 0.12));
  ctx.save();
  ctx.globalAlpha = Math.min(1, (POP_LIFE - age) / 0.4);
  ctx.translate(pop.x, pop.y - 50 * U * age);
  ctx.rotate(pop.angle);
  ctx.font = `900 ${size}px "Noto Sans", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.17;
  ctx.strokeStyle = "#0c0c0e";
  ctx.strokeText("HUSS", 0, 0);
  ctx.fillStyle = pop.color;
  ctx.fillText("HUSS", 0, 0);
  ctx.restore();
  return true;
}

function drawGraph(values, x, y, w, h) {
  ctx.fillStyle = "rgba(18, 20, 25, .75)";
  ctx.fillRect(x, y, w, h);
  ctx.setLineDash([6, 6]);
  line([[x, y + h * 2 / 3], [x + w, y + h * 2 / 3]], GREY);
  ctx.setLineDash([]);
  if (values.length > 1) {
    const hot = values.at(-1) >= MIN_SPEED;
    line(values.map((v, i) => [x + (w * i) / (values.length - 1), y + h - 2 - Math.min(v / 9, 1) * (h - 4)]), hot ? GOLD : MINT, 2);
  }
}

const detector = new SwipeDetector(), speeds = [], trails = { Left: [], Right: [] }, gaps = {}, sizes = {};
let pose, hand, face, people = 0, peopleAt = -1, count = 0, fps = 0, infer = 0, before = 0, lastFrame = -1, stamp = 0;
let restarting = false;
let handResult = { landmarks: [], handedness: [] }, tick = 0;

function look(now) {
  const start = performance.now();
  stamp = Math.max(stamp + 1, Math.round(start));
  const body = pose.detectForVideo(video, stamp).landmarks[0];
  if (infer < 60 || tick++ % 2 === 0) handResult = hand.detectForVideo(video, stamp);
  if (now - peopleAt > 0.7) {
    people = face.detectForVideo(video, stamp).detections.length;
    peopleAt = now;
  }
  const took = performance.now() - start;
  infer = infer ? 0.9 * infer + 0.1 * took : took;
  return body;
}

function findHands(body) {
  const xy = body.map(place), seen = body.map((p) => p.visibility ?? 1);
  const width = len(xy[11], xy[12]), pairs = [], hands = {};
  handResult.landmarks.forEach((marks, i) => {
    const points = marks.map(place);
    for (const side of ["Left", "Right"]) {
      if (seen[WRIST[side]] >= 0.3) pairs.push({ d: len(points[0], xy[WRIST[side]]), i, side, points });
    }
  });
  const used = new Set();
  for (const { d, i, side, points } of pairs.sort((a, b) => a.d - b.d)) {
    if (d > 0.6 * width || used.has(i) || hands[side]) continue;
    used.add(i);
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const low = [Math.min(...xs), Math.min(...ys)], high = [Math.max(...xs), Math.max(...ys)];
    const wrist = xy[WRIST[side]], gap = gaps[side] || [0, 0];
    gaps[side] = [0, 1].map((k) => 0.7 * gap[k] + 0.3 * (points[0][k] - wrist[k]));
    hands[side] = {
      points, spot: points[0], score: handResult.handedness[i]?.[0]?.score ?? 0,
      center: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2],
      half: Math.max(high[0] - low[0], high[1] - low[1]) / 2 + 14 * U,
    };
  }
  for (const side of ["Left", "Right"]) {
    const w = WRIST[side];
    if (!hands[side] && seen[w] >= 0.35 && Math.abs(body[w].x - 0.5) < MARGIN && Math.abs(body[w].y - 0.5) < MARGIN) {
      const wrist = xy[w], tip = [(xy[w + 2][0] + xy[w + 4][0]) / 2, (xy[w + 2][1] + xy[w + 4][1]) / 2], gap = gaps[side] || [0, 0];
      hands[side] = {
        points: null, spot: [wrist[0] + gap[0], wrist[1] + gap[1]], score: seen[w],
        center: [wrist[0] + 0.9 * (tip[0] - wrist[0]), wrist[1] + 0.9 * (tip[1] - wrist[1])], half: 0.3 * width,
      };
    }
    if (hands[side]) hands[side].half = sizes[side] = sizes[side] ? 0.6 * sizes[side] + 0.4 * hands[side].half : hands[side].half;
    else delete sizes[side];
  }
  return { xy, seen, width, hands };
}

function addPop(spot, now) {
  const size = between(0.1, 0.135) * clamp(Math.min(W, H * 1.2), 420, 1100);
  const x = clamp(spot[0] + between(-0.12, 0.12) * W, size * 1.4, W - size * 1.4);
  let y = clamp(spot[1] + between(-0.14, 0.08) * H, H * 0.25, H * 0.78);
  for (const other of pops) {
    if (Math.hypot((other.x - x) / 2.5, other.y - y) < size * 0.8) y = clamp(y + (y < H / 2 ? size : -size), H * 0.25, H * 0.78);
  }
  pops.push({ x, y, size, angle: between(-0.3, 0.3), color: HUSS[count % HUSS.length], born: now });
}

function frame() {
  requestAnimationFrame(frame);
  if (restarting || video.readyState < 2 || !video.videoWidth || video.currentTime === lastFrame) return;
  lastFrame = video.currentTime;
  const now = performance.now() / 1000;
  let body;
  try {
    body = look(now);
  } catch (error) {
    console.error(error);
    restarting = true;
    load().catch(console.error).finally(() => setTimeout(() => (restarting = false), 500));
    return;
  }

  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, left, top, video.videoWidth * scale, video.videoHeight * scale);
  ctx.restore();

  let events = [], found = null;
  if (body) {
    found = findHands(body);
    const { xy, seen, hands, width } = found;
    line([xy[11], xy[12]], GREY);
    for (const side of ["Left", "Right"]) {
      const s = SHOULDER[side], e = ELBOW[side], w = WRIST[side];
      if (Math.min(seen[s], seen[e]) < 0.5) continue;
      line(seen[w] >= 0.5 ? [xy[s], xy[e], xy[w]] : [xy[s], xy[e]], COLOR[side]);
      dot(xy[s], 4, COLOR[side]);
      dot(xy[e], 4, COLOR[side]);
    }
    events = detector.update({ Left: hands.Left?.spot, Right: hands.Right?.spot }, width, now);
    for (const side of ["Left", "Right"]) {
      if (!hands[side]) {
        trails[side] = [];
        continue;
      }
      trails[side] = [...trails[side], { p: hands[side].center, t: now }].filter((q) => now - q.t < 0.25);
      trails[side].slice(1).forEach((q, i) => line([trails[side][i].p, q.p], COLOR[side], Math.max(1, 5 * (1 - (now - q.t) / 0.25))));
      drawHand(side, hands[side]);
    }
  } else {
    detector.update({}, 0, now);
  }
  speeds.push(detector.speed);
  if (speeds.length > 90) speeds.shift();

  events.forEach((event, i) => {
    addPop(found.hands[event.side].spot, now);
    playHuss(count++, i * 0.07);
  });
  for (let i = pops.length - 1; i >= 0; i--) if (!drawPop(pops[i], now)) pops.splice(i, 1);

  const passed = now - before;
  before = now;
  if (passed < 1) fps = fps ? 0.9 * fps + 0.1 / passed : 1 / passed;
  const edge = 18 * U, graph = Math.min(300 * U, W * 0.42);
  const next = label(`${fps.toFixed(1)} FPS / INFER ${infer.toFixed(1)} MS`, W - edge, edge, MINT, 16, true);
  label(`${(body ? 33 : 0) + 21 * handResult.landmarks.length} LANDMARKS`, W - edge, edge + next + 6, VIOLET, 16, true);
  drawGraph(speeds, edge, H - edge - 70 * U, graph, 70 * U);
  label(`WRIST SPEED ${detector.speed.toFixed(2)}`, edge, H - edge - 106 * U, MINT, 16);
  label(`PEOPLE DETECTED: ${people}`, W - edge, H - edge - 42 * U, GOLD, 22, true);
  if (!body) label("SIT BACK SO YOUR SHOULDERS AND HANDS ARE IN VIEW", edge, H / 2, GOLD, 18);
}

async function load() {
  const { FilesetResolver, PoseLandmarker, HandLandmarker, FaceDetector } = await import(`${CDN}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
  const make = async (Task, path, options) => {
    for (const delegate of ["GPU", "CPU"]) {
      try {
        return await Task.createFromOptions(files, { baseOptions: { modelAssetPath: path, delegate }, runningMode: "VIDEO", ...options });
      } catch (error) {
        if (delegate === "CPU") throw error;
      }
    }
  };
  [pose, hand, face] = await Promise.all([
    make(PoseLandmarker, POSE, { numPoses: 1 }),
    make(HandLandmarker, HAND, { numHands: 2, minHandDetectionConfidence: 0.4, minTrackingConfidence: 0.4 }),
    make(FaceDetector, FACE, { minDetectionConfidence: 0.6 }),
  ]);
}

const inApp = /Instagram|FBAN|FBAV|TikTok|musical_ly|BytedanceWebview|Threads|LinkedInApp/i.test(navigator.userAgent);
const openOutside = "This app's browser is blocking the camera. Open the page in Safari or Chrome instead: tap the menu, then Open in browser.";

async function begin() {
  const button = $("start"), note = $("note");
  const fail = (words) => {
    note.textContent = words;
    button.disabled = false;
    button.textContent = "Try again";
    video.srcObject?.getTracks().forEach((track) => track.stop());
  };
  button.disabled = true;
  note.textContent = "";
  button.textContent = "Waiting for your camera";
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  if (!takes.length) loadHuss().catch(console.error);
  if (!navigator.mediaDevices?.getUserMedia) return fail(inApp ? openOutside : "This browser can't use the camera. Try the latest Safari or Chrome.");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    if (inApp) return fail(openOutside);
    if (error.name === "NotAllowedError") return fail("The camera is blocked. Allow it for this site in your browser settings, then try again.");
    if (error.name === "NotFoundError") return fail("No camera found on this device.");
    return fail("The camera didn't start. Close other apps that are using it, then try again.");
  }
  button.textContent = "Loading hand tracking";
  try {
    if (!pose) await load();
    await document.fonts.load('900 80px "Noto Sans"', "HUSS").catch(() => {});
  } catch (error) {
    console.error(error);
    return fail("Hand tracking didn't load. Check your connection, then try again.");
  }
  $("intro").style.display = "none";
  canvas.style.display = "block";
  $("sound").style.display = "block";
  resize();
  requestAnimationFrame(frame);
}

$("start").addEventListener("click", begin);
$("sound").addEventListener("click", () => {
  loud = !loud;
  $("sound").textContent = loud ? "Sound on" : "Sound off";
  $("sound").setAttribute("aria-pressed", loud);
});
addEventListener("resize", resize);
video.addEventListener("resize", resize);
