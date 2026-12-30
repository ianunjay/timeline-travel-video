// Timeline.json -> trips. Plain script: used by the renderer today, by the website later.
(function (g) {
  const R = 6371, rad = d => d * Math.PI / 180;
  const km = (a, b) => {
    const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 +
      Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  // "geo:lat,lng" (iPhone) or "lat°, lng°" (Android) -> [lng, lat]
  const ll = s => { const [la, lo] = s.replace(/geo:|°/g, '').split(',').map(Number); return [lo, la]; };
  const modeOf = t => /fly/i.test(t) ? 'air' : /walk|run/i.test(t) ? 'walk' : 'ground';

  function read(json) {
    const track = [], moves = [];
    const segs = Array.isArray(json) ? json : json.semanticSegments;
    if (!segs) throw new Error('Not a Google Maps Timeline export');
    for (const s of segs) {
      const t0 = Date.parse(s.startTime), t1 = Date.parse(s.endTime);
      for (const p of s.timelinePath || []) {
        const t = p.time ? Date.parse(p.time) : t0 + Number(p.durationMinutesOffsetFromStartTime) * 6e4;
        track.push([t, ll(p.point)]);
      }
      const a = s.activity;
      if (!a) continue;
      const pt = v => ll(typeof v === 'string' ? v : v.latLng);
      const type = (a.topCandidate?.type || '').toLowerCase();
      moves.push({ t0, t1, day: s.startTime.slice(0, 10), type, from: pt(a.start), to: pt(a.end), noMonth: s.noMonth });
    }
    track.sort((x, y) => x[0] - y[0]);
    moves.sort((x, y) => x.t0 - y.t0);
    return { track, moves };
  }

  function trips({ track, moves }, from, to) {
    const out = [];
    let lo = 0;
    for (const m of moves) {
      if (m.day < from || m.day > to) continue;
      const hours = Math.max((m.t1 - m.t0) / 36e5, 1 / 60), direct = km(m.from, m.to);
      let mode = modeOf(m.type);
      if (mode !== 'air' && direct > 150 && direct / hours > 200) mode = 'air';
      if (mode === 'walk') continue;
      let path = [m.from];
      if (mode === 'ground') {
        while (lo < track.length && track[lo][0] < m.t0) lo++;
        let prevT = m.t0;
        for (let i = lo; i < track.length && track[i][0] <= m.t1; i++) {
          const [t, p] = track[i], d = km(path[path.length - 1], p);
          // drop GPS jumps no road vehicle could make
          if (d > 1 && d / Math.max((t - prevT) / 36e5, 1 / 60) > 220) continue;
          path.push(p); prevT = t;
        }
      }
      path.push(m.to);
      const last = out[out.length - 1];
      if (last && last.mode === mode && mode === 'ground' && m.t0 - last.t1 < 45 * 6e4) {
        last.path.push(...path); last.t1 = m.t1;
      } else out.push({ mode, path, t0: m.t0, t1: m.t1, day: m.day, noMonth: m.noMonth });
    }
    for (const t of out) t.km = t.path.reduce((s, p, i) => i ? s + km(t.path[i - 1], p) : 0, 0);
    return out.filter(t => t.km >= 5);
  }
  g.Timeline = { read, trips, km };
})(typeof window !== 'undefined' ? window : globalThis);
