import { setup, preload, draw, FPS } from './render.js';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, QUALITY_HIGH, canEncodeVideo } from '../vendor/mediabunny.min.mjs';

const $ = id => document.getElementById(id);
const canvas = $('canvas');
const places = fetch('assets/places.json').then(r => r.json());
const status = m => { $('status').textContent = m; };
const picked = name => document.querySelector(`input[name=${name}]:checked`)?.value;
let data, frames = 0, frame = 0, raf = 0, stale = true, busy = false, map, build = 0;

// ---------- loading a file ----------
async function load(text, name) {
  stop();
  status('Reading your file…');
  try {
    data = Timeline.read(JSON.parse(await text()));
    if (!data.moves.length) throw new Error('no journeys found in it');
  } catch (err) { return status(`Could not read that file: ${err.message}`); }
  const days = data.moves.map(m => m.day), first = days.reduce((a, b) => a < b ? a : b), last = days.reduce((a, b) => a > b ? a : b);
  for (const id of ['from', 'to']) { $(id).min = first; $(id).max = last; }
  $('from').value = first;
  $('to').value = last;
  const years = [...new Set(days.map(d => d.slice(0, 4)))].sort().reverse();
  const chosen = years.includes('2026') ? '2026' : years[0];
  $('years').innerHTML = [...years, 'Custom'].map(y =>
    `<label><input type="radio" name="year" value="${/^\d{4}$/.test(y) ? y : 'custom'}"${y === chosen ? ' checked' : ''}><span>${/^\d{4}$/.test(y) || y === 'Custom' ? y : ''}</span></label>`).join('');
  $('custom').hidden = true;
  $('droptitle').textContent = name;
  $('dropnote').textContent = 'Tap to choose a different file.';
  $('options').hidden = false;
  stale = true;
  status('');
  run(prepareAndPlay);
}
$('file').onchange = e => { const f = e.target.files[0]; if (f) load(() => f.text(), f.name); };
$('sample').onclick = () => load(async () => (await fetch('assets/sample.json')).text(), 'Sample trip (made up)');

// ---------- trips described to an AI ----------
$('ai-copy').onclick = () => navigator.clipboard.writeText($('ai-prompt').textContent)
  .then(() => { $('ai-copy').textContent = 'Copied'; })
  .catch(() => { $('ai-copy').textContent = 'Press and hold the text to copy'; });
$('ai-link').onclick = () => { $('ai').open = true; };
$('paste-go').onclick = () => {
  const answer = $('paste').value;
  if (!answer.trim()) return status("Paste the AI's answer first.");
  // people paste the whole reply, so keep only the code block, or from the first bracket to the last
  const code = answer.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? answer;
  $('ai').open = false;
  load(() => code.match(/[[{][\s\S]*[\]}]/)?.[0] ?? code, 'Trips you described');
};

for (const type of ['dragover', 'dragleave', 'drop']) $('drop').addEventListener(type, e => {
  e.preventDefault();
  $('drop').classList.toggle('over', type === 'dragover');
  const f = e.dataTransfer?.files[0];
  if (type === 'drop' && f && !busy) load(() => f.text(), f.name);
});

// ---------- preview ----------
const range = () => {
  const y = picked('year');
  return y === 'custom' ? [$('from').value, $('to').value] : [`${y}-01-01`, `${y}-12-31`];
};
const clock = f => `0:${String(Math.floor(f / FPS)).padStart(2, '0')}`;
function show(f) {
  frame = f;
  draw(f);
  $('scrub').value = f;
  $('clock').textContent = clock(f);
}
function stop() {
  cancelAnimationFrame(raf);
  raf = 0;
  $('play').textContent = '▶';
  $('play').setAttribute('aria-label', 'Play');
}
function play() {
  stop();
  const from = frame >= frames - 1 ? 0 : frame, t0 = performance.now();
  const tick = now => {
    const f = Math.max(0, Math.min(frames - 1, from + Math.floor((now - t0) / 1000 * FPS)));
    show(f);
    if (f < frames - 1) raf = requestAnimationFrame(tick); else stop();
  };
  raf = requestAnimationFrame(tick);
  $('play').textContent = '❚❚';
  $('play').setAttribute('aria-label', 'Pause');
}
$('play').onclick = () => { if (!busy && !stale) raf ? stop() : play(); };
$('scrub').oninput = e => { if (!busy && !stale) { stop(); show(Number(e.target.value)); } };

function veil(text, progress = 0) {
  $('veil').hidden = !text;
  $('veiltext').textContent = text || '';
  $('meter').style.width = `${Math.round(progress * 100)}%`;
}

async function prepare() {
  if (!stale) return;
  const trips = Timeline.trips(data, ...range());
  if (!trips.length) throw new Error('No journeys over 5 km in those dates. Pick another year.');
  frames = setup(canvas, trips, await places, {
    seconds: Number(picked('seconds')), speed: Number(picked('speed')), title: $('title').value, icons: $('icons').checked,
  });
  $('demo').pause();
  $('demo').hidden = $('badge').hidden = true;
  canvas.hidden = false;
  $('scrub').max = frames - 1;
  veil('Loading the map…');
  const flights = trips.filter(t => t.mode === 'air').length, summary = `${trips.length} journeys and ${flights} flights.`;
  const mine = ++build;
  let previewing = false;
  map = preload(frames, (all, rough) => {
    if (mine !== build) return;
    if (!previewing) return veil(`Loading the map… ${Math.round(rough * 100)}%`, rough);
    if (!busy && !stale) status(all < 1 ? `${summary} Sharpening the map… ${Math.round(all * 100)}%` : summary);
    else if (busy && !$('veil').hidden) veil(`Sharpening the map for your video… ${Math.round(all * 100)}%`, all);
  });
  const { failed, tiles } = await map.rough;
  if (failed > tiles / 4) throw new Error('The map could not be loaded. Check your connection.');
  previewing = true;
  stale = false;
  $('transport').hidden = false;
  status(summary);
}
async function prepareAndPlay() {
  await prepare();
  veil();
  frame = 0;
  play();
}

async function run(job) {
  if (busy) return;
  busy = true;
  stop();
  const inputs = document.querySelectorAll('.controls button, .controls input');
  inputs.forEach(i => { i.disabled = true; });
  try { await job(); } catch (err) { status(err.message); stale = true; }
  veil();
  inputs.forEach(i => { i.disabled = false; });
  busy = false;
}

$('options').addEventListener('change', () => {
  $('custom').hidden = picked('year') !== 'custom';
  stale = true;
  stop();
  $('done').hidden = true;
  status('Settings changed. Update the preview, or create the video.');
});
$('preview').onclick = () => run(prepareAndPlay);

// ---------- export ----------
$('export').onclick = () => run(async () => {
  if (!('VideoEncoder' in window)) throw new Error('This browser cannot create video. Use a recent Chrome or Safari.');
  $('done').hidden = true;
  await prepare();
  veil('Sharpening the map for your video…');
  const { failed, tiles } = await map.sharp;
  if (failed > tiles / 4) throw new Error('The map could not be loaded. Check your connection.');
  veil();
  // weaker devices can't encode 1080p at 60 fps: step down until this one accepts it
  const phone = /Android|iPhone|iPad/.test(navigator.userAgent);
  let size;
  for (const s of [{ w: 1080, h: 1920, fps: phone ? 30 : 60 }, { w: 1080, h: 1920, fps: 30 }, { w: 720, h: 1280, fps: 30 }]) {
    if (await canEncodeVideo('avc', { width: s.w, height: s.h, bitrate: QUALITY_HIGH })) { size = s; break; }
  }
  if (!size) throw new Error('This device cannot create MP4 video. Try a computer.');
  let target = canvas, small;
  if (size.w !== canvas.width) {
    target = new OffscreenCanvas(size.w, size.h);
    small = target.getContext('2d');
  }
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const video = new CanvasSource(target, { codec: 'avc', bitrate: QUALITY_HIGH });
    output.addVideoTrack(video, { frameRate: size.fps });
    await output.start();
    for (let f = 0, step = FPS / size.fps; f < frames; f += step) {
      draw(f);
      small?.drawImage(canvas, 0, 0, size.w, size.h);
      await video.add(f / FPS, 1 / size.fps);
      if (f % 30 === 0) status(`Creating your video… ${Math.round(f / frames * 100)}%. Keep this page open.`);
    }
    await output.finalize();
    const file = new File([output.target.buffer], 'timeline-travel-video.mp4', { type: 'video/mp4' });
    URL.revokeObjectURL($('save').href);
    $('save').href = URL.createObjectURL(file);
    $('save').download = file.name;
    $('share').hidden = !navigator.canShare?.({ files: [file] });
    $('share').onclick = () => navigator.share({ files: [file] }).catch(() => {});
    $('done').hidden = false;
    show(frames - 1);
    status('Your video is ready.');
    track('video-created');
  } finally { lock?.release(); }
});

// Download waits 7 seconds behind a "made by" popup. The download itself starts
// from a tap, because browsers can block one that a timer starts.
{
  const save = $('save'), box = $('thanks'), go = $('thanks-go');
  let timer, pass = false;
  save.onclick = e => {
    if (pass) return;
    e.preventDefault();
    let left = 7;
    const tick = () => {
      go.disabled = left > 0;
      go.textContent = left > 0 ? `Your download unlocks in ${left} s` : 'Download video';
      if (left-- <= 0) clearInterval(timer);
    };
    clearInterval(timer);
    tick();
    timer = setInterval(tick, 1000);
    box.showModal();
  };
  box.onclose = () => clearInterval(timer);
  const copy = $('caption-copy'), label = $('caption-label');
  copy.onclick = () => navigator.clipboard.writeText($('caption').textContent)
    .then(() => { label.textContent = 'Copied'; })
    .catch(() => { label.textContent = 'Hold text to copy'; });
  go.onclick = () => {
    pass = true;
    save.click();
    pass = false;
    box.close();
  };
}

// Star count beside "Star on GitHub". Stays hidden if GitHub can't be reached or rate-limits the visitor.
fetch('https://api.github.com/repos/ianunjay/timeline-travel-video')
  .then(r => r.ok ? r.json() : Promise.reject())
  .then(({ stargazers_count: n }) => {
    const el = document.getElementById('stars');
    el.textContent = n.toLocaleString('en');
    el.hidden = false;
  })
  .catch(() => {});
