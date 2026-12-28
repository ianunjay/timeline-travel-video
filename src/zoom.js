// Smooth zoom-and-pan between two views [x, y, width] (van Wijk & Nuij, 2003)
export default function zoom(a, b, t, rho = 1.3) {
  const [x0, y0, w0] = a, [x1, y1, w1] = b;
  const dx = x1 - x0, dy = y1 - y0, d2 = dx * dx + dy * dy, r2 = rho * rho, r4 = r2 * r2;
  if (d2 < 1e-12) return [x0 + t * dx, y0 + t * dy, w0 * (w1 / w0) ** t];
  const d1 = Math.sqrt(d2);
  const b0 = (w1 * w1 - w0 * w0 + r4 * d2) / (2 * w0 * r2 * d1);
  const b1 = (w1 * w1 - w0 * w0 - r4 * d2) / (2 * w1 * r2 * d1);
  const q0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), q1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const s = t * (q1 - q0) / rho, c = Math.cosh(q0);
  const u = w0 / (r2 * d1) * (c * Math.tanh(rho * s + q0) - Math.sinh(q0));
  return [x0 + u * dx, y0 + u * dy, w0 * c / Math.cosh(rho * s + q0)];
}
