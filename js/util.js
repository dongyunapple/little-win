export const VERSION = "v3.0.3";
export const $ = (id) => document.getElementById(id);
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutBack = (t) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
// The size everything is laid out for. While the on-screen keyboard is up the window shrinks, but the book stays put.
export const stage = { w: innerWidth, h: innerHeight, kb: 0 };
const typing = () => !!document.activeElement?.matches?.("textarea, input:not([type=date]):not([type=file])");
addEventListener("resize", () => {
  if (typing() && innerWidth === stage.w && innerHeight < stage.h * 0.88) { stage.kb = stage.h - innerHeight; return; }
  stage.w = innerWidth; stage.h = innerHeight; stage.kb = 0;
});
export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let modals = 0;
export const ui = { get modal() { return modals; }, set modal(v) { modals = v; document.body.classList.toggle("modal", v > 0); } };        // something is over the diary (zoom, add animation, a dialog): pages stay put
export const sineInOut = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
export const frame = () => new Promise((r) => requestAnimationFrame(r));
// Under 700px wide, or held upright, the diary is laid out for a phone: one page at a time.
export const phone = () => stage.w < 700 || stage.h > stage.w * 1.15;
export const deviceWord = () => ("기기");
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Small per-viewer conveniences only (position, look). Never the wins themselves.
export const prefs = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("lwa." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("lwa." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// Run fn(k) with k going 0 to 1 over ms, by elapsed time, so a throttled or hidden window catches up cleanly.
export function tween(ms, fn) {
  if (reduced()) ms = Math.min(ms, 160);
  return new Promise((done) => {
    const t0 = performance.now();
    const step = () => {
      const k = clamp((performance.now() - t0) / ms);
      fn(k);
      if (k < 1) requestAnimationFrame(step); else done();
    };
    step();
  });
}

// Days and months as the diary writes them.
// Every weekday has its own bookmark colour, so neighbouring pages never match.
const MARKS = ["#a32c24", "#a0480a", "#765800", "#27693a", "#17676f", "#28529c", "#6a3ca0"];
export const markOf = (d) => MARKS[d.getDay()];
export const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const two = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const dayName = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS[d.getDay()]}요일`;
// A chosen day, at the time of day it is now; never later than now.
export function onDay(day) {
  if (!day) return undefined;
  const [y, m, d] = day.split("-").map(Number), now = new Date(), t = new Date(now);
  t.setFullYear(y, m - 1, d);
  return isNaN(t) || t >= now ? undefined : t.toISOString();
}
// A spring that can be caught mid-way: call stop() and it returns where it is and how fast it is going.
export function spring(from, to, v0, fn, done, k = 260, z = 0.9) {
  let x = from, v = v0, last = performance.now(), live = true;
  if (reduced()) { fn(to); done?.(); return { stop: () => ({ x: to, v: 0 }) }; }
  const c = 2 * z * Math.sqrt(k);
  const step = (now) => {
    if (!live) return;
    const dt = Math.min(0.033, Math.max(0, (now - last) / 1000)); last = now;
    for (let i = 0; i < 6; i++) { v += (k * (to - x) - c * v) * dt / 6; x += v * dt / 6; }
    if (Math.abs(to - x) < 0.5 && Math.abs(v) < 8) { live = false; fn(to); done?.(); return; }
    fn(x); requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return { stop() { live = false; return { x, v }; } };
}
