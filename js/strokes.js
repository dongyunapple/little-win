// Handwriting as strokes: { t: "pen" | "hi", c: colour, w: width, p: [x, y, pressure, ...] }.
// x and y are tenths of a unit on paper 1000 units wide; pressure is 0 to 100.
export function paintPen(g, s, k, from = 1) {             // from: draw only the segments that are new
  const p = s.p, n = p.length / 3;
  const X = (i) => p[i * 3] * k / 10, Y = (i) => p[i * 3 + 1] * k / 10;
  const wide = (i) => Math.max(0.6, s.w * (0.4 + 1.2 * p[i * 3 + 2] / 100) * k);
  g.strokeStyle = g.fillStyle = s.c; g.lineCap = g.lineJoin = "round";
  if (n === 1) { g.beginPath(); g.arc(X(0), Y(0), wide(0) / 1.6, 0, 7); g.fill(); return; }
  for (let i = Math.max(1, from); i < n; i++) {
    const a = Math.max(0, i - 2), b = i - 1;
    g.lineWidth = (wide(b) + wide(i)) / 2;
    g.beginPath(); g.moveTo((X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2);
    g.quadraticCurveTo(X(b), Y(b), (X(b) + X(i)) / 2, (Y(b) + Y(i)) / 2);
    g.stroke();
  }
}
// The loose end of a stroke still being drawn. Answers the box it covered, to be cleared before the next one.
export function tipPen(g, s, k, at, to) {
  const p = s.p, n = p.length / 3, u = k / 10, i = n * 3 - 3, j = Math.max(0, i - 3);
  const w = Math.max(0.6, s.w * (0.4 + 1.2 * p[i + 2] / 100) * k);
  const pts = [[(p[i] + p[j]) / 2, (p[i + 1] + p[j + 1]) / 2], [p[i], p[i + 1]], at, to].map(([x, y]) => [x * u, y * u]);
  g.strokeStyle = s.c; g.lineCap = g.lineJoin = "round"; g.lineWidth = w;
  g.beginPath(); pts.forEach(([x, y], q) => (q ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  const X = pts.map((q) => q[0]), Y = pts.map((q) => q[1]), m = w + 3, x = Math.floor(Math.min(...X) - m), y = Math.floor(Math.min(...Y) - m);
  return [x, y, Math.ceil(Math.max(...X) + m) - x, Math.ceil(Math.max(...Y) + m) - y];
}
export function finishPen(g, s, k) {
  const p = s.p, n = p.length / 3;
  if (n < 2) return;
  const x = p[n * 3 - 3], y = p[n * 3 - 2];
  g.beginPath(); g.moveTo((p[n * 3 - 6] + x) / 2 * k / 10, (p[n * 3 - 5] + y) / 2 * k / 10); g.lineTo(x * k / 10, y * k / 10); g.stroke();
}
export function paintHi(g, s, k) {                        // one path, so it does not darken where it crosses itself
  const p = s.p, n = p.length / 3;
  g.save();
  g.globalAlpha = 0.38; g.globalCompositeOperation = "multiply";
  g.strokeStyle = s.c; g.lineCap = g.lineJoin = "round"; g.lineWidth = s.w * k;
  g.beginPath(); g.moveTo(p[0] * k / 10, p[1] * k / 10);
  for (let i = 1; i < n; i++) g.lineTo(p[i * 3] * k / 10, p[i * 3 + 1] * k / 10);
  if (n === 1) g.lineTo(p[0] * k / 10 + 0.1, p[1] * k / 10);
  g.stroke(); g.restore();
}
export const paint = (g, s, k) => { if (s.t === "hi") paintHi(g, s, k); else { paintPen(g, s, k); finishPen(g, s, k); } };
export const paintAll = (g, strokes, k) => {              // highlighter lies under the ink
  for (const s of strokes) if (s.t === "hi") paint(g, s, k);
  for (const s of strokes) if (s.t !== "hi") paint(g, s, k);
};
export function inkPeek(strokes, px, ratio) {             // the start of what was written, filling a small wide box
  let x0 = 1e9, y0 = 1e9, x1 = 0;
  for (const s of strokes) for (let i = 0; i < s.p.length; i += 3) { x0 = Math.min(x0, s.p[i]); x1 = Math.max(x1, s.p[i]); y0 = Math.min(y0, s.p[i + 1]); }
  const c = document.createElement("canvas"), g = c.getContext("2d"), wide = Math.max(450, (x1 - x0) / 10 + 50), k = px / wide;
  c.className = "inkart"; c.width = px; c.height = Math.round(px / ratio);
  g.translate((25 - x0 / 10) * k, (25 - y0 / 10) * k); paintAll(g, strokes.map((s) => ({ ...s, w: s.w * 1.3 })), k);
  return c;
}
export function inkCanvas(strokes, w, h, px) {
  const c = document.createElement("canvas");
  c.className = "inkart"; c.width = px; c.height = Math.round((px * h) / w);
  paintAll(c.getContext("2d"), strokes, px / w);
  return c;
}
