import { setup, preload, draw, FPS } from './render.js';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, QUALITY_HIGH, canEncodeVideo } from '../vendor/mediabunny.min.mjs';

const $ = id => document.getElementById(id);
const canvas = document.querySelector('canvas'), link = document.querySelector('a.save');
const status = m => { $('status').textContent = m; };
const places = fetch('assets/places.json').then(r => r.json());
let data, frames, playing = 0, busy = false;

$('file').onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  stop();
  $('options').hidden = true;
  status('Reading your file…');
  try {
    data = Timeline.read(JSON.parse(await f.text()));
    if (!data.moves.length) throw new Error('No journeys found in this file');
  } catch (err) { return status(`Could not read that file: ${err.message}`); }
  const first = data.moves[0].day, last = data.moves.at(-1).day;
  for (const id of ['from', 'to']) { $(id).min = first; $(id).max = last; }
  const yearStart = `${last.slice(0, 4)}-01-01`;
  $('from').value = yearStart > first ? yearStart : first;
  $('to').value = last;
  $('options').hidden = false;
  status(`Found journeys from ${first} to ${last}.`);
};

const stop = () => cancelAnimationFrame(playing);
for (const id of ['from', 'to', 'seconds', 'speed', 'title', 'icons']) $(id).onchange = () => { stop(); frames = 0; $('export').disabled = true; };

async function prepare() {
  const trips = Timeline.trips(data, $('from').value, $('to').value);
  if (!trips.length) throw new Error('No journeys over 5 km between those dates');
  frames = setup(canvas, trips, await places, { seconds: Number($('seconds').value), speed: Number($('speed').value), title: $('title').value, icons: $('icons').checked });
  canvas.hidden = false;
  const { failed, tiles } = await preload(frames, p => status(`Loading map… ${Math.round(p * 100)}%`));
  if (failed > tiles / 4) throw new Error('The map could not be loaded. Check your connection.');
  const flights = trips.filter(t => t.mode === 'air').length;
  status(`${trips.length} trips, ${flights} flights.`);
}

async function run(job) {
  if (busy) return;
  busy = true;
  stop();
  for (const b of document.querySelectorAll('button, input, select')) b.disabled = true;
  try { await job(); } catch (err) { status(err.message); frames = 0; }
  for (const b of document.querySelectorAll('button, input, select')) b.disabled = false;
  $('export').disabled = !frames;
  busy = false;
}

$('preview').onclick = () => run(async () => {
  await prepare();
  const t0 = performance.now();
  const tick = now => {
    const f = Math.min(frames - 1, Math.floor((now - t0) / 1000 * FPS));
    draw(Math.max(0, f));
    if (f < frames - 1) playing = requestAnimationFrame(tick);
  };
  playing = requestAnimationFrame(tick);
});

$('export').onclick = () => run(async () => {
  if (!('VideoEncoder' in window)) throw new Error('This browser cannot create video. Use a recent Chrome or Safari, on an https address.');
  link.hidden = $('share').hidden = true;
  // weaker phones can't encode 1080p at 60 fps: step down until the device accepts it
  let size;
  for (const s of [{ w: 1080, h: 1920, fps: 60 }, { w: 1080, h: 1920, fps: 30 }, { w: 720, h: 1280, fps: 30 }]) {
    if (await canEncodeVideo('avc', { width: s.w, height: s.h, bitrate: QUALITY_HIGH })) { size = s; break; }
  }
  if (!size) throw new Error('This device cannot create MP4 video. Try a computer.');
  if (/Android|iPhone|iPad/.test(navigator.userAgent) && size.fps === 60) size.fps = 30; // half the work on phones
  const step = FPS / size.fps;
  let target = canvas, small;
  if (size.w !== canvas.width) {
    target = new OffscreenCanvas(size.w, size.h);
    small = target.getContext('2d');
  }
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const video = new CanvasSource(target, { codec: 'avc', bitrate: QUALITY_HIGH });
  output.addVideoTrack(video, { frameRate: size.fps });
  await output.start();
  for (let f = 0; f < frames; f += step) {
    draw(f);
    small?.drawImage(canvas, 0, 0, size.w, size.h);
    await video.add(f / FPS, 1 / size.fps);
    if (f % 30 === 0) status(`Creating video… ${Math.round(f / frames * 100)}%. Keep this tab open.`);
  }
  await output.finalize();
  URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(new Blob([output.target.buffer], { type: 'video/mp4' }));
  link.download = 'travel-reel.mp4';
  link.hidden = false;
  const file = new File([output.target.buffer], 'travel-reel.mp4', { type: 'video/mp4' });
  if (navigator.canShare?.({ files: [file] })) {
    $('share').hidden = false;
    $('share').onclick = () => navigator.share({ files: [file] }).catch(() => {});
  }
  lock?.release();
  status('Your video is ready.');
});
