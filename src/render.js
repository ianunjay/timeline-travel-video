// Deterministic canvas renderer: setup(trips, places, opts), preload(frames), draw(frame).
import zoom from './zoom.js';

const W = 1080, H = 1920, TS = 256;
export const FPS = 60;
const COLORS = ['#b77bff', '#ffd84a', '#4dff9a', '#ff9b45', '#3fe4ff', '#ff5ec8', '#ff5a5a', '#5b9dff'];
const FONT = '-apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';
let ctx;

// Web Mercator in world units 0..1
const project = ([lon, lat]) => {
  const s = Math.sin(lat * Math.PI / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function extend(a, b) { for (const v of b) a.push(v); }
// drop points closer together than ~40 m before smoothing
const thin = p => p.filter((v, i) => !i || i === p.length - 1 || Math.hypot(v[0] - p[i - 1][0], v[1] - p[i - 1][1]) > 1e-6);

// A view is [cx, cy, width of the screen in world units]
function fit(points, minZoom = 12.3, pad = 1.35) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const minW = W / (TS * 2 ** minZoom);
  // keep the route inside the middle band, below the header
  const w = Math.max((x1 - x0) * pad, (y1 - y0) * pad * W / (H * 0.55), minW);
  return [(x0 + x1) / 2, (y0 + y1) / 2 - w * 0.06, w];
}

// Smooth the sparse GPS track (Catmull-Rom), then index it by distance
function smooth(p, n = 8) {
  const q = p.filter((v, i) => !i || Math.hypot(v[0] - p[i - 1][0], v[1] - p[i - 1][1]) > 2e-6);
  if (q.length < 3) return q;
  const out = [];
  for (let i = 0; i < q.length - 1; i++) {
    const a = q[Math.max(i - 1, 0)], b = q[i], c = q[i + 1], d = q[Math.min(i + 2, q.length - 1)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t +
        (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
    }
  }
  out.push(q[q.length - 1]);
  return out;
}
function arc(a, b) { // flight: bowed curve
  const dx = b[0] - a[0], dy = b[1] - a[1], s = dx > 0 ? 1 : -1;
  const c = [(a[0] + b[0]) / 2 + dy * .18 * s, (a[1] + b[1]) / 2 - dx * .18 * s];
  return Array.from({ length: 161 }, (_, i) => {
    const t = i / 160, u = 1 - t;
    return [0, 1].map(j => u * u * a[j] + 2 * u * t * c[j] + t * t * b[j]);
  });
}
function index(line) {
  const len = [0];
  for (let i = 1; i < line.length; i++) len.push(len[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return len;
}
function upTo(t, f) { // visible part of a trip's line, f in 0..1
  if (f >= 1) return t.line;
  const target = f * t.len[t.len.length - 1];
  let i = 1;
  while (i < t.len.length - 1 && t.len[i] < target) i++;
  const k = clamp((target - t.len[i - 1]) / ((t.len[i] - t.len[i - 1]) || 1), 0, 1);
  const a = t.line[i - 1], b = t.line[i];
  return [...t.line.slice(0, i), [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]];
}

let trips, places, shots, total, opts;
const tiles = new Map();

// A long video can't visit every trip up close. Pick the standout places ("dive") and
// journeys ("follow"); everything in between is drawn in quick wide shots.
function plan() {
  const near = (a, b, d) => Timeline.km(a, b) < d;
  const groups = [];
  for (const t of trips) {
    const travel = t.mode === 'air' || Timeline.km(t.path[0], t.path.at(-1)) > 120;
    const last = groups.at(-1);
    if (!travel && last && !last.travel && near(last.trips[0].path[0], t.path[0], 80)) last.trips.push(t);
    else groups.push({ travel, trips: [t] });
  }
  for (const g of groups) g.km = g.trips.reduce((a, t) => a + t.km, 0);

  const pick = (list, max, same) => { // biggest first, new places before repeats
    const chosen = [], sorted = [...list].sort((a, b) => b.air - a.air || b.km - a.km);
    for (const g of sorted) if (chosen.length < max && !chosen.some(c => same(c, g))) chosen.push(g);
    for (const g of sorted) if (chosen.length < max && !chosen.includes(g)) chosen.push(g);
    return new Set(chosen);
  };
  for (const g of groups) g.air = g.trips[0].mode === 'air';
  const start = g => g.trips[0].path[0], end = g => g.trips[0].path.at(-1);
  const dives = pick(groups.filter(g => !g.travel), Math.round(opts.seconds / 4.5), (a, b) => near(start(a), start(b), 60));
  const follows = pick(groups.filter(g => g.travel), Math.round(opts.seconds / 4),
    (a, b) => (near(start(a), start(b), 100) && near(end(a), end(b), 100)) || (near(start(a), end(b), 100) && near(end(a), start(b), 100)));

  const out = [];
  for (const g of groups) {
    if (dives.has(g)) out.push({ type: 'dive', trips: g.trips, units: 1 });
    else if (follows.has(g)) out.push({ type: 'follow', trips: g.trips, units: clamp(g.km / 600, .6, 1.3) });
    else if (out.at(-1)?.type === 'wide') out.at(-1).trips.push(...g.trips);
    else out.push({ type: 'wide', trips: [...g.trips] });
  }
  for (const sh of out) {
    if (sh.type === 'wide') sh.units = clamp(.25 + sh.trips.length * .02, .25, 1);
    sh.pts = [];
    for (const t of sh.trips) extend(sh.pts, t.line);
  }
  return out;
}

export function setup(canvas, raw, placeList, options) {
  ctx = canvas.getContext('2d');
  opts = options;
  // keep x continuous so routes across the date line don't wrap the whole world
  let refX = null;
  const unwrap = ll => {
    const [x, y] = project(ll);
    refX = refX === null ? x : x - Math.round(x - refX);
    return [refX, y];
  };
  trips = raw.map((t, i) => {
    const pts = t.path.map(unwrap);
    const line = t.mode === 'air' ? arc(pts[0], pts.at(-1)) : smooth(thin(pts));
    return { ...t, line, len: index(line), color: COLORS[i % COLORS.length] };
  });

  shots = plan();

  const intro = .8, outro = 2.5, body = opts.seconds - intro - outro;
  const units = shots.reduce((a, sh) => a + sh.units, 0);
  for (const sh of shots) if (sh.type !== 'follow') sh.view = fit(sh.pts, sh.type === 'dive' ? 12.3 : 9, sh.type === 'dive' ? 1.3 : 1.6);
  let at = intro, prev = null;
  shots.forEach((sh, i) => {
    const first = sh.trips[0].line[0], next = shots[i + 1], length = body * sh.units / units;
    if (sh.type === 'follow') {
      sh.from = prev || fit([first], 10);
      sh.to = next && next.type !== 'follow' ? next.view : fit([sh.trips[0].line.at(-1)], 9);
    } else sh.from = prev || [first[0], first[1], sh.view[2] * 2.5];
    sh.start = at;
    sh.move = sh.type === 'follow' ? 0 : Math.min(.8, length * .35);
    const weights = sh.trips.map(t => t.km ** .6), sum = weights.reduce((a, b) => a + b, 0);
    at += sh.move;
    sh.trips.forEach((t, j) => {
      t.start = at;
      t.dur = (length - sh.move) * weights[j] / sum;
      at += t.dur;
    });
    sh.end = at;
    prev = sh.type === 'follow' ? sh.to : sh.view;
  });
  total = { bodyEnd: at, last: prev, all: fit(trips.flatMap(t => t.line), 9, 1.5), km: trips.reduce((s, t) => s + t.km, 0) };

  // city labels near the routes, shown once a trip has passed within 25 km
  places = placeList.map(([name, country, pop, lon, lat]) => ({ name, country, pop, ll: [lon, lat], xy: project([lon, lat]), at: Infinity }));
  for (const t of trips) {
    for (const p of places) {
      const ends = t.mode === 'air' ? [t.path[0], t.path.at(-1)] : t.path;
      const i = ends.findIndex(q => Math.abs(q[1] - p.ll[1]) < .3 && Timeline.km(q, p.ll) < (t.mode === 'air' ? 40 : 25));
      if (i >= 0) p.at = Math.min(p.at, t.start + t.dur * (t.mode === 'air' ? i : i / ends.length));
    }
  }
  places = places.filter(p => p.at < Infinity).sort((a, b) => b.pop - a.pop);
  // countries: only where each journey starts and ends, taken from the biggest city
  // within 50 km (the nearest town may sit across a border), else the nearest city
  total.countries = new Set(trips.flatMap(t => [t.path[0], t.path.at(-1)]).map(q => {
    const close = places.map(p => [Timeline.km(q, p.ll), p]).filter(([d]) => d < 150);
    const big = close.filter(([d]) => d < 50).sort((x, y) => y[1].pop - x[1].pop)[0];
    return (big || close.sort((x, y) => x[0] - y[0])[0])?.[1].country;
  }).filter(Boolean)).size;
  // header city: the biggest labelled place near where each trip ends
  for (const t of trips) t.city = places.find(p => Timeline.km(p.ll, t.path.at(-1)) < 30)?.name;
  return Math.round(opts.seconds / (opts.speed || 1) * FPS);
}

function camera(time) {
  if (time >= total.bodyEnd) return zoom(total.last, total.all, ease(clamp((time - total.bodyEnd) / 1.2, 0, 1)));
  const sh = shots.find(s => time < s.end) || shots.at(-1);
  if (sh.type === 'follow') { // follow the vehicle: pull out to show the whole leg, then dive into the destination
    const t = sh.trips.find(x => time < x.start + x.dur) || sh.trips.at(-1);
    const f = ease(clamp((time - sh.start) / (sh.end - sh.start), 0, 1));
    const p = upTo(t, f).at(-1), a = t.line[0], b = t.line.at(-1);
    const mid = Math.max(fit(t.line, 9, 1.25)[2], sh.from[2], sh.to[2]);
    const near = sh.from[2] ** (1 - f) * sh.to[2] ** f, k = Math.sin(Math.PI * f) ** .6;
    return [
      p[0] + (1 - f) * (sh.from[0] - a[0]) + f * (sh.to[0] - b[0]),
      p[1] + (1 - f) * (sh.from[1] - a[1]) + f * (sh.to[1] - b[1]),
      near * (mid / near) ** k,
    ];
  }
  if (time < sh.start + sh.move) return zoom(sh.from, sh.view, ease((time - sh.start) / sh.move));
  if (time < sh.start) return sh.from;
  const k = (time - sh.start - sh.move) / (sh.end - sh.start - sh.move);
  return [sh.view[0], sh.view[1], sh.view[2] * (1 - .04 * k)];
}

// ---------- map tiles ----------
const tileURL = (z, x, y) => z <= 6
  ? `https://tiles.maps.eox.at/wmts/1.0.0/bluemarble_3857/default/g/${z}/${y}/${x}.jpg`
  : `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`;

// Which zoom level to draw at a moment: coarser while the camera moves fast, since
// nobody can see the detail and every level means hundreds more downloads.
function levelAt(time, view) {
  const next = camera(time + .1);
  const motion = Math.hypot(next[0] - view[0], next[1] - view[1]) / view[2] + Math.abs(Math.log(next[2] / view[2]));
  const drop = motion > .35 ? 2 : motion > .08 ? 1 : 0;
  return clamp(Math.floor(Math.log2(W / (view[2] * TS)) + .25) - drop, 2, 13);
}

function tilesFor([cx, cy, w], z) {
  const n = 2 ** z, h = w * H / W, out = [];
  for (let x = Math.floor((cx - w / 2) * n); x <= Math.floor((cx + w / 2) * n); x++)
    for (let y = Math.max(0, Math.floor((cy - h / 2) * n)); y <= Math.min(n - 1, Math.floor((cy + h / 2) * n)); y++)
      out.push([z, x, y]);
  return out;
}
const key = (z, x, y) => `${z}/${(x % 2 ** z + 2 ** z) % 2 ** z}/${y}`;

export function tileList(frames) {
  const need = new Set(), speed = opts.speed || 1;
  for (let f = 0; f < frames; f += 3) {
    const time = f / FPS * speed, view = camera(time);
    for (const t of tilesFor(view, levelAt(time, view))) need.add(key(...t));
  }
  return [...need].sort((a, b) => parseInt(a) - parseInt(b)); // coarse first
}

// Loads coarse tiles first so a preview can start early. `rough` resolves when the
// whole video can be drawn (blurry), `sharp` when every tile is in.
export function preload(frames, onProgress = () => {}) {
  const list = tileList(frames);
  const base = new Set(list.map(k => {
    const [z, x, y] = k.split('/').map(Number), up = Math.max(0, z - 6);
    return `${z - up}/${x >> up}/${y >> up}`;
  }));
  const queue = [...base, ...list.filter(k => !base.has(k))];
  let i = 0, done = 0, baseDone = 0, failed = 0, roughReady;
  const rough = new Promise(r => { roughReady = r; });
  const sharp = Promise.all(Array.from({ length: 16 }, async () => {
    while (i < queue.length) {
      const k = queue[i++];
      if (!tiles.has(k)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = tileURL(...k.split('/').map(Number));
        try { await img.decode(); tiles.set(k, img); } catch { failed++; }
      }
      if (base.has(k) && ++baseDone === base.size) roughReady({ failed, tiles: base.size });
      onProgress(++done / queue.length, Math.min(1, baseDone / base.size));
    }
  })).then(() => ({ failed, tiles: queue.length }));
  return { rough, sharp };
}

// ---------- drawing ----------
function drawMap(view, z) {
  const [cx, cy, w] = view, s = W / w;
  ctx.fillStyle = '#071018';
  ctx.fillRect(0, 0, W, H);
  for (const [tz, x, y] of tilesFor(view, z)) {
    const n = 2 ** tz, px = (x / n - cx) * s + W / 2, py = (y / n - cy) * s + H / 2, size = s / n;
    // use the sharpest loaded tile that covers this square
    for (let up = 0; up <= tz - 2; up++) {
      const img = tiles.get(key(tz - up, x >> up, y >> up));
      if (!img) continue;
      const part = img.width / 2 ** up, m = 2 ** up;
      ctx.drawImage(img, (((x % m) + m) % m) * part, (y % m) * part, part, part, px, py, size + .7, size + .7);
      break;
    }
  }
  ctx.fillStyle = z <= 8 ? 'rgba(12,6,0,.18)' : 'rgba(2,8,6,.28)';
  ctx.fillRect(0, 0, W, H);
}

function stroke(points, color, width, glow, alpha) {
  ctx.globalAlpha = alpha;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#fff';
  ctx.globalAlpha = alpha * .55;
  ctx.lineWidth = width * .35;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

const PLANE = new Path2D('M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.500-1 3.500 1v-1.500L13 19v-5.500z');
const CAR = new Path2D('M18.9 6c-.2-.6-.8-1-1.4-1h-11c-.7 0-1.200.4-1.400 1L3 12v8c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-1h12v1c0 .6.4 1 1 1h1c.6 0 1-.4 1-1v-8zM6.5 16A1.500 1.500 0 1 1 6.500 13a1.500 1.500 0 0 1 0 3zm11 0a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zM5 11l1.500-4.500h11L19 11z');

function vehicle(x, y, air, angle, lift, color) {
  const r = 34 * (1 + .7 * lift);
  if (air) { // ground shadow shows altitude
    ctx.fillStyle = `rgba(0,0,0,${.35 - .15 * lift})`;
    ctx.beginPath(); ctx.ellipse(x, y + 8 + 60 * lift, r * .7, r * .28, 0, 0, 7); ctx.fill();
  }
  ctx.save();
  ctx.translate(x, y - 30 * lift);
  ctx.shadowColor = color; ctx.shadowBlur = 30;
  ctx.fillStyle = '#fff'; ctx.strokeStyle = color; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  if (air) ctx.rotate(angle + Math.PI / 2);
  ctx.scale(r / 17, r / 17);
  ctx.translate(-12, air ? -12.5 : -13);
  ctx.fillStyle = '#10151c';
  ctx.fill(air ? PLANE : CAR);
  ctx.restore();
}

function text(str, x, y, size, weight = 700, color = '#fff', align = 'center') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.shadowColor = 'rgba(0,0,0,.85)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}
const fmt = n => Math.round(n).toLocaleString('en-US');

export function draw(frame) {
  const time = frame / FPS * (opts.speed || 1), view = camera(time), [cx, cy, w] = view, s = W / w;
  const screen = p => [(p[0] - cx) * s + W / 2, (p[1] - cy) * s + H / 2];
  drawMap(view, levelAt(time, view));

  let done = 0, current = null, lastStarted = null;
  for (const t of trips) {
    const f = clamp((time - t.start) / t.dur, 0, 1);
    if (!f) continue;
    const part = t.mode === 'air' ? ease(f) : f;
    done += t.km * part;
    lastStarted = t;
    const pts = upTo(t, part).map(screen);
    const active = f < 1 && time < total.bodyEnd;
    stroke(pts, t.color, active ? 9 : 5, active ? 28 : 12, active ? 1 : .7);
    if (active) current = { t, f, part, pts };
  }

  const boxes = [[0, 0, W, 430]];
  for (const p of places) {
    if (time < p.at || boxes.length > 14) continue;
    const [x, y] = screen([p.xy[0] - Math.round(p.xy[0] - cx), p.xy[1]]);
    if (x < 20 || x > W - 20 || y < 440 || y > H - 60) continue;
    ctx.font = `700 32px ${FONT}`;
    const half = ctx.measureText(p.name).width / 2 + 10, box = [x - half, y - 58, x + half, y + 10];
    if (boxes.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    ctx.globalAlpha = clamp((time - p.at) * 3, 0, 1);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
    text(p.name, x, y - 22, 32);
    ctx.globalAlpha = 1;
  }

  if (current) {
    const { t, f, part, pts } = current, a = pts.at(-1), b = pts.at(-2) || a;
    const air = t.mode === 'air';
    if (opts.icons) vehicle(a[0], a[1], air, Math.atan2(a[1] - b[1], a[0] - b[0]), air ? Math.sin(Math.PI * f) : 0, t.color);
    else {
      ctx.fillStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 40;
      ctx.beginPath(); ctx.arc(a[0], a[1], 13, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    }
    const label = `+${fmt(t.km * part)} km`;
    ctx.font = `700 34px ${FONT}`;
    const lw = ctx.measureText(label).width + 44, ly = a[1] + 62;
    ctx.fillStyle = 'rgba(10,14,20,.88)'; ctx.strokeStyle = t.color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(a[0] - lw / 2, ly, lw, 56, 28); ctx.fill(); ctx.stroke();
    text(label, a[0], ly + 40, 34);
  }

  for (const [y0, y1] of [[0, 620], [H, H - 320]]) {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(2,6,12,.85)'); g.addColorStop(1, 'rgba(2,6,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
  }

  const ended = time >= total.bodyEnd;
  const t = lastStarted || trips[0];
  text(`${fmt(ended ? total.km : done)} km`, W / 2, 300, 118, 800);
  // trips typed into an AI may not have a real month, so show only the year
  const month = t.noMonth ? t.day.slice(0, 4) : new Date(t.t0).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  text(!ended && t.city && t.mode !== 'air' ? `${t.city} · ${month}` : month, W / 2, 372, 44, 700);
  if (ended) {
    const flights = trips.filter(x => x.mode === 'air').length, n = (v, one, many = one + 's') => `${v} ${v === 1 ? one : many}`;
    text(opts.title, W / 2, 428, 34, 500);
    text(`${n(total.countries, 'country', 'countries')} · ${n(flights, 'flight')}`, W / 2, H - 290, 46, 700);
    text('Made with Timeline Travel Video', W / 2, H - 210, 38, 700);
    text('ianunjay.github.io/timeline-travel-video', W / 2, H - 165, 30, 500);
    text('In collaboration with @anunjay.web on Instagram', W / 2, H - 100, 36, 700);
  } else {
    text('Made in collaboration with @anunjay.web on Instagram', W / 2, H - 70, 30, 600, 'rgba(255,255,255,.9)');
  }
  text('EOxCloudless (modified Copernicus Sentinel data 2020) · NASA Blue Marble · Natural Earth', W / 2, H - 28, 20, 500, 'rgba(255,255,255,.75)');
}
