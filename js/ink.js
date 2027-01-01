// Hands on the open page. A pen always writes, straight onto the day it touches. Fingers turn pages, move photos,
// pinch to come closer, and write only when asked to.
import { $, stage, clamp, lerp, tween, easeInOutCubic, prefs, ui } from "./util.js";
import { book, geometry, draw } from "./book.js";
import { pages, dayOn, elOf, refresh, TALL } from "./pages.js";
import { paint, paintAll, paintPen, tipPen } from "./strokes.js";
import { turning, abort, cornerZone } from "./turn.js";

const desk = $("desk"), flat = $("flat"), live = $("inkLive"), ahead = $("inkTip"), tools = $("tools"), tip = $("tip");
const PENS = ["#1d2440", "#17181b", "#b3261e", "#1f5fae", "#1f7a4c", "#7a4bb0"];
const HIS = ["#ffd400", "#ff8fb1", "#7ddc6f", "#6cc7ff", "#ffa94d", "#c7a4ff"];
const PEN_W = [2.6, 4.4, 8], HI_W = [22, 36, 56], RUB_W = [16, 32, 56];
const set = Object.assign({ tool: "pen", pen: 0, hi: 0, penW: 1, hiW: 1, rubW: 1, sawPen: false }, prefs.get("ink2", {}));
if (set.tool === "rub") set.tool = "pen";
let api = null, finger = false, S = null, penAt = -1e9, undo = [], redo = [], tipTimer = 0, before = set.tool;
const remember = () => prefs.set("ink2", set);
export function say(t, ms = 2600) { tip.textContent = t; tip.classList.add("on"); clearTimeout(tipTimer); tipTimer = setTimeout(() => tip.classList.remove("on"), ms); }

// ---------------------------------------------------------------- tools
let held = false;                                         // the pen's side button is down: a rubber for exactly that long
const tool = () => (held ? "rub" : set.tool);
const wKey = () => (tool() === "hi" ? "hiW" : tool() === "rub" ? "rubW" : "penW");
function mark() {
  for (const b of tools.querySelectorAll("[data-tool]")) { const on = b.dataset.tool === tool(); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
  const list = set.tool === "hi" ? HIS : PENS, at = set.tool === "hi" ? set.hi : set.pen;
  [...$("iColors").children].forEach((b, i) => { b.style.setProperty("--c", list[i]); b.classList.toggle("on", i === at && tool() !== "rub"); });
  [...$("iWidths").children].forEach((b, i) => b.classList.toggle("on", i === set[wKey()]));
  $("iFinger").classList.toggle("on", finger); $("iFinger").setAttribute("aria-pressed", finger);
  $("iUndo").disabled = !undo.length; $("iRedo").disabled = !redo.length;
  document.body.classList.toggle("fingers", finger);
}
export const toolsOpen = () => document.body.classList.contains("inking");
export function showTools(on, byHand) {
  document.body.classList.toggle("inking", on);
  finger = on && !!byHand && !set.sawPen;               // no pen here: the finger writes
  if (byHand && on) say(finger ? "손가락으로 페이지에 바로 쓰세요" : "펜으로 페이지에 바로 쓰세요");
  mark();
}
function pick(tool) { if (tool === "rub" && set.tool !== "rub") before = set.tool; set.tool = tool; remember(); mark(); }
tools.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.way) return $("dock").querySelector(`[data-way="${b.dataset.way}"]`).click();
  if (b.dataset.tool) return pick(b.dataset.tool);
  if (b.dataset.color) { if (set.tool === "rub") set.tool = "pen"; set[set.tool === "hi" ? "hi" : "pen"] = +b.dataset.color; }
  else if (b.dataset.width) set[wKey()] = +b.dataset.width;
  else if (b.id === "iUndo") swap(undo, redo);
  else if (b.id === "iRedo") swap(redo, undo);
  else if (b.id === "iFinger") { finger = !finger; say(finger ? "손가락으로도 써져요" : "펜으로만 써져요"); }
  else if (b.id === "iClose") return showTools(false);
  remember(); mark();
});
const strokesOf = (day) => pages.days.get(day)?.strokes || [];
function swap(from, to) {
  const u = from.pop();
  if (!u) return;
  to.push({ day: u.day, strokes: strokesOf(u.day) });
  api.strokes(u.day, u.strokes); refresh(u.day); api.see(u.day);
}
function commit(day, old, next) {
  undo.push({ day, strokes: old }); if (undo.length > 100) undo.shift();
  redo = []; api.strokes(day, next); mark();
}
export function forget() { undo = []; redo = []; mark(); }

// ---------------------------------------------------------------- writing on the page
function sideAt(x, y) {
  const g = geometry();
  for (const [side, b] of [[0, g.left], [1, g.right]]) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return { side, b, day: dayOn(side) };
  return null;
}
const spot = (e) => [Math.round(((e.clientX - S.b.x) / S.b.w) * 10000), Math.round(((e.clientY - S.b.y) / S.b.w) * 10000),
                     Math.round(100 * (e.pointerType === "pen" ? clamp(e.pressure || 0.05) : 0.5))];
// Two sheets over the page, settled ink, and the moving tip.
const LG = live.getContext("2d"), AG = ahead.getContext("2d");
let wiping = 0, dirty = null, rest = 0, wasHi = false;
function untip() { if (dirty) { AG.clearRect(...dirty); dirty = null; } }
const wipe = () => { cancelAnimationFrame(wiping); LG.clearRect(0, 0, live.width, live.height); untip(); };
// The page needs a frame to show the finished stroke; until then the quick copy stays, so nothing blinks.
function wipeSoon() { cancelAnimationFrame(wiping); wiping = requestAnimationFrame(() => { wiping = requestAnimationFrame(() => { if (!S) wipe(); }); }); }
export const writing = () => !!S;
const canvas = () => {                                     // the page's own ink, made when it first needs some
  const el = elOf(S.day); let c = el?.querySelector(".pageink");
  if (el && !c) { c = document.createElement("canvas"); c.className = "inkart pageink"; c.width = 1200; c.height = Math.round(1.2 * TALL); el.append(c); }
  return c;
};
function repaint() { const c = canvas(), g = c?.getContext("2d"); if (g) { g.clearRect(0, 0, c.width, c.height); paintAll(g, S.now, c.width / 1000); } }

function begin(e, at, rub) {
  const b = at.b, d = Math.min(2, devicePixelRatio || 1);
  S = { id: e.pointerId, type: e.pointerType, day: at.day, b, old: strokesOf(at.day), now: strokesOf(at.day), rub };
  elOf(at.day)?.querySelector(".invite")?.remove();
  api.touch(at.day);
  const hi = !rub && set.tool === "hi", W = Math.round(b.w * d), H = Math.round(b.h * d), at4 = [b.x, b.y, b.w, b.h].join();
  cancelAnimationFrame(wiping);
  if (live.dataset.at !== at4 || live.width !== W) {      // a new sheet only when the page has moved, not for every stroke
    live.dataset.at = at4; dirty = null;
    for (const c of [live, ahead]) { Object.assign(c.style, { left: b.x + "px", top: b.y + "px", width: b.w + "px", height: b.h + "px" }); c.width = W; c.height = H; }
  } else if (rub || hi || wasHi) wipe();
  wasHi = hi && !rub; live.style.opacity = wasHi ? 0.38 : "";
  if (e.pointerType === "pen") desk.addEventListener("pointerrawupdate", raw, true);
  S.k = live.width / 1000;
  if (rub) { S.last = spot(e); rubAt(S.last); return; }
  S.done = 1; S.pr = null; S.v = [];
  S.s = { t: hi ? "hi" : "pen", c: hi ? HIS[set.hi] : PENS[set.pen], w: hi ? HI_W[set.hiW] : PEN_W[set.penW], p: [] };
  push(e); ink();
}
function push(e) {
  const p = spot(e), q = S.s.p, n = q.length;
  S.v.push([p[0], p[1], e.timeStamp]); while (S.v.length > 2 && e.timeStamp - S.v[0][2] > 28) S.v.shift();
  if (n && Math.hypot(p[0] - q[n - 3], p[1] - q[n - 2]) < 10) return;
  S.pr = S.pr == null ? p[2] : lerp(S.pr, p[2], 0.4);
  q.push(p[0], p[1], Math.round(S.pr));
}
function ink() {
  const p = S.s.p, n = p.length / 3, k = S.k / 10;
  if (S.s.t === "hi") {                                    // solid here; the sheet itself is see-through
    LG.strokeStyle = S.s.c; LG.lineCap = LG.lineJoin = "round"; LG.lineWidth = S.s.w * S.k;
    const from = Math.max(0, S.done - 1) * 3;
    LG.beginPath(); LG.moveTo(p[from] * k, p[from + 1] * k); LG.lineTo(p[from] * k + 0.1, p[from + 1] * k);
    for (let i = from + 3; i < p.length; i += 3) LG.lineTo(p[i] * k, p[i + 1] * k);
    LG.stroke(); S.done = n; return;
  }
  paintPen(LG, S.s, S.k, S.done); S.done = n;
  reachTip(true);
  clearTimeout(rest); rest = setTimeout(() => { if (S?.s?.t === "pen") reachTip(false); }, 36);    // the pen stopped: no guessing
}
// From the settled ink to the pen itself, and a hair beyond: where it will be by the time the screen shows this.
function reachTip(guess) {
  const a = S.v[0], b = S.v[S.v.length - 1], m = S.v[S.v.length - 2], dt = b[2] - a[2];
  let x = b[0], y = b[1];
  if (guess && m && dt >= 4) {
    const vx = (b[0] - a[0]) / dt, vy = (b[1] - a[1]) / dt, sx = b[0] - m[0], sy = b[1] - m[1], L = Math.hypot(vx, vy) * Math.hypot(sx, sy);
    const straight = L ? clamp((vx * sx + vy * sy) / L) ** 2 : 0, most = (12 / S.b.w) * 10000;      // guess less in a bend
    const far = Math.min(Math.hypot(vx, vy) * 12 * straight, most), v = Math.hypot(vx, vy) || 1;
    x += (vx / v) * far; y += (vy / v) * far;
  }
  untip(); dirty = tipPen(AG, S.s, S.k, b, [x, y]);
}
function toRubber() { wipe(); S.s = null; S.rub = true; S.last = null; }   // the side button went down part-way through a stroke
function move(e) {
  // Different tablets say "side button" in different ways: the barrel bit, the eraser bit, or a button change in mid-stroke.
  const turned = S.type === "pen" && !S.rub && ((e.buttons & 34) || (e.type === "pointermove" && e.button >= 0));
  if (turned) { toRubber(); S.byButton = true; squeeze(true); }
  if (e.type === "pointermove" && S.raw && !turned) return;  // already drawn, straight from the pen
  const all = e.getCoalescedEvents?.() || [];
  for (const c of all.length ? all : [e]) { if (S.rub) { const p = spot(c); S.last ||= p; rubAt(p); } else push(c); }
  if (!S.rub) ink();
}
function raw(e) {                                          // every report the pen makes, without waiting for the next frame
  if (!S || air || e.pointerId !== S.id) return;
  penAt = performance.now();
  if (letGoOfButton(e)) return;
  S.raw = true; move(e);
}
function finish(cancelled) {
  if (!S) return;
  desk.removeEventListener("pointerrawupdate", raw, true); clearTimeout(rest);
  const kept = !S.rub && !cancelled;
  if (!S.rub && !cancelled) {
    const c = canvas(), g = c?.getContext("2d"); S.now = [...S.old, S.s];
    if (S.s.t === "hi") repaint(); else if (g) paint(g, S.s, c.width / 1000);
  }
  if (S.now !== S.old) commit(S.day, S.old, S.now);
  S = null; if (kept) wipeSoon(); else wipe();
}
function rubAt(p) {                                        // whole strokes come off, along the line the rubber takes
  const a = S.last, R = RUB_W[set.rubW] * 5 + (S.sel ? (5 / S.b.w) * 10000 : 0); S.last = p;
  const near = (x, y) => {
    const dx = p[0] - a[0], dy = p[1] - a[1], L = dx * dx + dy * dy, t = L ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / L) : 0;
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
  };
  const left = S.now.filter((s) => {
    const r = R + s.w * 5, q = s.p;
    for (let i = 0; i < q.length; i += 3) {
      if (near(q[i], q[i + 1]) < r) return false;
      if (i) for (let m = 1, k = Math.floor(Math.hypot(q[i] - q[i - 3], q[i + 1] - q[i - 2]) / 80); m < k; m++)
        if (near(lerp(q[i - 3], q[i], m / k), lerp(q[i - 2], q[i + 1], m / k)) < r) return false;
    }
    return true;
  });
  if (left.length !== S.now.length) { S.now = left; repaint(); }
}

// ---------------------------------------------------------------- coming closer: pinch, and slide the book about
export const near = () => book.z > 1.01;
let G = null;                                             // the pinch or slide in progress
const touches = new Map();
function bound() {                                        // the paper always covers the middle of the screen
  const g = geometry(), b = g.book, m = 24;
  const fix = (at, len, room) => (len <= room - 2 * m ? (room - len) / 2 - at : at > m ? m - at : at + len < room - m ? room - m - at - len : 0);
  return { x: fix(b.x, b.w, stage.w), y: fix(b.y, b.h, stage.h) };
}
function hold() { const g = geometry(); return { x: g.oL, y: g.oT }; }
function aim(z, x, y) { book.z = z; book.ox = book.oy = 0; const g = geometry(); book.ox = x - g.oL; book.oy = y - g.oT; }
function gesture(kind) {
  const t = [...touches.values()];
  const mid = kind === "pinch" ? { x: (t[0].x + t[1].x) / 2, y: (t[0].y + t[1].y) / 2 } : { ...t[0] };
  G = { kind, mid, d: kind === "pinch" ? Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) : 1, z: book.z, tl: hold(), k: 1, now: null, moved: kind === "pinch" };
  flat.style.transformOrigin = "0 0";
}
function follow() {
  if (G.kind === "rest") return;
  const t = [...touches.values()], p = G.kind === "pinch";
  if (p && t.length < 2) return;
  const mid = p ? { x: (t[0].x + t[1].x) / 2, y: (t[0].y + t[1].y) / 2 } : t[0];
  if (!G.moved) { if (Math.hypot(mid.x - G.mid.x, mid.y - G.mid.y) < 7) return; G.moved = true; }
  G.k = p ? clamp((Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y) / G.d) * G.z, 0.9, 3) / G.z : 1;
  G.now = { x: mid.x - (G.mid.x - G.tl.x) * G.k, y: mid.y - (G.mid.y - G.tl.y) * G.k };
  flat.style.translate = `${G.now.x - G.tl.x}px ${G.now.y - G.tl.y}px`; flat.style.scale = G.k;
}
function letGo() {
  const g = G; G = null;
  flat.style.translate = flat.style.scale = flat.style.transformOrigin = "";
  if (!g?.now) return;
  aim(g.z * g.k, g.now.x, g.now.y);
  if (book.z < 1.08) return flatten();
  const b = bound(), x0 = book.ox, y0 = book.oy;
  draw(); document.body.classList.add("near");
  if (Math.hypot(b.x, b.y) > 1) tween(240, (k) => { if ((G && G.kind !== "rest") || !near()) return; const e = easeInOutCubic(k); book.ox = x0 + b.x * e; book.oy = y0 + b.y * e; draw(); });
}
export function flatten() {                               // back to the whole book
  const z = book.z, x = book.ox, y = book.oy;
  document.body.classList.remove("near");
  if (z === 1 && !x && !y) return Promise.resolve();
  return tween(260, (k) => { const e = easeInOutCubic(k); book.z = lerp(z, 1, e); book.ox = lerp(x, 0, e); book.oy = lerp(y, 0, e); draw(); });
}

// ---------------------------------------------------------------- photos: drag to move, corner to resize, tap to look closer
let D = null;
function dragPhoto(e) {
  const w = D.win, dx = ((e.clientX - D.x) / D.b.w) * 1000, dy = ((e.clientY - D.y) / D.b.w) * 1000;
  if (!D.moved && Math.hypot(e.clientX - D.x, e.clientY - D.y) < 8) return;
  D.moved = true; D.el.classList.add("held");
  if (D.grip) w.w = Math.round(clamp(D.w + dx, 160, 960 - w.x));
  else { w.x = Math.round(clamp(D.px + dx, 10, 990 - w.w)); w.y = Math.round(clamp(D.py + dy, 30, TALL - 120)); }
  D.el.style.left = w.x / 10 + "%"; D.el.style.top = (100 * w.y) / TALL + "%"; D.el.style.width = w.w / 10 + "%";
}

// ---------------------------------------------------------------- who gets the pointer
const swallow = (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
const plain = (t) => t.closest?.("#look, .aa, #tailHit, .dhead");
let air = null;                                            // a pen's side button, pressed while the pen hovers
// Chrome on Android keeps a touch made with the side button down for itself: it selects text from there to the pen and
// tells the page nothing else, and on some tablets it never mentions a pen in the air either. So a sheet of invisible
// letters always lies ready over the open pages, and where a selection in it reaches is where the pen is rubbing.
// Any touch the page does hear of (a finger, or the pen writing) gets the sheet out of its way first.
const grid = $("grid"), CELL = 6, android = /Android/i.test(navigator.userAgent);
let armTimer = 0, gone = 0, idle = 0, hover = null, base = null, off = null, trail = null, hinted = 0;
const inGrid = (n) => n && grid.contains(n);
function disarm() { clearTimeout(armTimer); grid.classList.remove("armed"); }
function arm(ms = 0) {
  clearTimeout(armTimer);
  armTimer = setTimeout(() => {
    if (book.state !== "open" || ui.modal || turning() || S || !$("look").hidden) return disarm();
    const g = geometry(), x = Math.max(0, g.left.x), R = Math.min(stage.w, g.right.x + g.right.w), y = Math.max(0, g.left.y + 0.063 * g.W), B = Math.min(stage.h, g.left.y + g.left.h);
    if (R - x < 20 || B - y < 20) return disarm();
    Object.assign(grid.style, { left: x - g.oL + "px", top: y - g.oT + "px", width: R - x + "px", height: B - y + "px" });
    const cols = Math.ceil((R - x) / CELL) + 8, lines = Math.ceil((B - y) / CELL) + 1;
    if (!(+grid.dataset.cols >= cols && grid.children.length >= lines)) {
      grid.dataset.cols = cols;
      grid.replaceChildren(...Array.from({ length: lines }, () => { const d = document.createElement("div"); d.textContent = "+".repeat(cols);   // a sign and not a letter, or Chrome offers to search the web for it
        return d; }));
    }
    grid.classList.add("armed");
  }, ms);
}
new MutationObserver(() => arm(80)).observe(document.body, { attributes: true, attributeFilter: ["class"] });
addEventListener("resize", () => arm(200));
// What lies under the sheet is what was touched.
addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch" || e.pressure) endSelection();
  if (inGrid(e.target)) { const real = document.elementsFromPoint(e.clientX, e.clientY).find((n) => !inGrid(n)) || $("desk"); Object.defineProperty(e, "target", { value: real }); }
  disarm();
  if (e.pointerType === "touch") arm(900);                // a resting palm must not keep the sheet away; by then a long press has passed
}, true);
for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => arm(60), true);
function lapse() { if (S) gone = setTimeout(lapse, 4000); else squeeze(false, true); }
function endSelection() {
  clearTimeout(idle); clearTimeout(gone);
  const s = getSelection(), ours = s.rangeCount && inGrid(s.anchorNode), was = base;
  if (S?.sel) finish();
  base = trail = null;
  if (ours) s.removeAllRanges();
  if (was) { squeeze(false, true); arm(30); }
}
function caret(node, i) {                                  // where a letter of the sheet stands on the screen
  if (node.nodeType !== 3) return null;
  const r = document.createRange(), last = i >= node.length, n = Math.min(i, node.length - 1); r.setStart(node, n); r.setEnd(node, n + 1);
  const b = r.getBoundingClientRect(), p = { x: last ? b.right : b.left, y: b.top + b.height / 2 }, near = trail || base;
  return near && (i === 0 || last) && Math.abs(p.x - near.x) > 80 ? null : p;      // it slipped round the end of a line
}
document.addEventListener("selectionchange", () => {
  const s = getSelection();
  if (!s.rangeCount || !inGrid(s.anchorNode) || !inGrid(s.focusNode) || (S && !S.sel) || ui.modal) return;
  const a = caret(s.anchorNode, s.anchorOffset), f = caret(s.focusNode, s.focusOffset), gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  if (!a && !f) return;
  const now = performance.now();
  if (!base) {                                             // it starts where the pen was last seen in the air, if it was; a framed page may be told it shifted
    const h = hover && now - hover.t < 1500 ? hover : null;
    base = !a || (f && h && gap(f, h) < gap(a, h)) ? f : a;
    off = h && window !== top && gap(base, h) > 40 ? { x: h.x - base.x, y: h.y - base.y } : { x: 0, y: 0 };
  }
  penAt = now; clearTimeout(gone); clearTimeout(idle); idle = setTimeout(endSelection, 600);
  const end = !a ? f : !f ? a : gap(a, base) > gap(f, base) ? a : f, far = gap(end, trail || base);
  if (far > (trail ? 300 : 120) || (!trail && far < 3)) return;    // a whole word got picked, or the pen has only landed
  const ev = (p) => ({ type: "select", pointerId: -5, pointerType: "pen", button: 0, buttons: 2, pressure: 0.5, timeStamp: now, clientX: p.x + off.x, clientY: p.y + off.y });
  if (!S) {
    const e = ev(trail || base), at = sideAt(e.clientX, e.clientY);
    if (!at?.day) return;
    squeeze(true); begin(e, at, true); S.sel = S.byButton = true;
  }
  trail = end; rubAt(spot(ev(end)));
});
let heldAt = 0, freed = -1e9, grace = 80;
function squeeze(on, used) {
  if (held === on) return;
  const now = performance.now(); held = on;
  if (on) { if (now - heldAt > 1500) say("지우개", 900); heldAt = now; if (!toolsOpen()) showTools(true); }
  else {
    if (!used) { freed = now; grace = 80; }
    if (!used && now - heldAt < 30) { pick(set.tool === "rub" ? before : "rub"); say(set.tool === "rub" ? "지우개" : "펜"); }   // a pen that reports only clicks, never a hold
  }
  mark();
}
// Letting the button go while the tip is down ends the rubbing there; writing starts with the next touch.
function letGoOfButton(e) {
  if (!S?.byButton) return false;
  if (e.pointerId !== S.id) return false;
  if (e.buttons & 34) { S.seen = (S.seen || 0) + 1; S.off = 0; return false; }
  if (!(S.seen > 2)) return false;                         // some pens name the button only as they land
  S.off ||= e.timeStamp; if (e.timeStamp - S.off < 50) return false;
  air = null; finish(); squeeze(false, true); return true;
}

desk.addEventListener("pointerdown", (e) => {
  const pen = e.pointerType === "pen", touch = e.pointerType === "touch", now = performance.now();
  if (pen) {
    penAt = now;
    if (!set.sawPen) { set.sawPen = true; finger = false; remember(); }
  } else if (touch && (S?.type === "pen" || now - penAt < 500)) return swallow(e);     // a palm
  if (book.state !== "open" || ui.modal || turning()) return;
  if (pen && !e.pressure && !(e.buttons & 34) && e.button !== 5) { air = { id: e.pointerId, used: false }; squeeze(true); return swallow(e); }
  if (touch) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) { if (S?.type === "touch") { S.now = S.old; finish(true); } if (D) { D = null; } abort(); gesture("pinch"); return swallow(e); }
    if (touches.size > 2) return swallow(e);
  }
  if (plain(e.target)) return;
  const at = sideAt(e.clientX, e.clientY);
  if (!at?.day) { if (touch && near()) { gesture("slide"); swallow(e); } return; }
  if (pen || (finger && (touch || e.button === 0))) {
    if (!near() && cornerZone(e)) return;                  // the bottom corners still turn the page
    if (S) finish(true);
    if (pen && !toolsOpen()) showTools(true);
    abort(); swallow(e);
    const button = pen && ((e.buttons & 34) !== 0 || e.button === 5 || e.button === 2 || held || now - freed < grace);
    air = null; if (button) squeeze(true); else if (pen) squeeze(false, true);
    begin(e, at, button || set.tool === "rub");
    if (button) { S.byButton = true; freed = -1e9; }
    try { flat.setPointerCapture(e.pointerId); } catch { /* fine */ }
    return;
  }
  const slot = e.target.closest?.(".slot.photo"), win = slot && api.photo(slot.dataset.id);
  if (win && e.target.closest(".print") && e.button === 0) {
    swallow(e); api.touch(win.day);
    D = { id: e.pointerId, win, el: slot, b: at.b, x: e.clientX, y: e.clientY, px: win.x, py: win.y, w: win.w, grip: !!e.target.closest(".grip"), moved: false };
    try { flat.setPointerCapture(e.pointerId); } catch { /* fine */ }
    return;
  }
  if (touch && near()) { gesture("slide"); G.target = e.target; swallow(e); }
}, true);
desk.addEventListener("pointermove", (e) => {
  if (e.pointerType === "pen" && !e.pressure) { hover = { x: e.clientX, y: e.clientY, t: performance.now() }; if (base) endSelection(); }
  if (e.pointerType === "pen") {
    penAt = performance.now();
    if (held && !air && !S && !e.pressure && !e.buttons) squeeze(false, true);
    if (!S && !air && !e.pressure && (e.buttons & 35) && book.state === "open" && !ui.modal) { air = { id: e.pointerId, used: false }; squeeze(true); }
    if (air) {                                             // held in the air and then put down: rub while it is held
      if (e.pressure > 0) { const at = sideAt(e.clientX, e.clientY); if (at?.day && !S) { air.used = true; begin(e, at, true); S.byButton = true; } }
      else if (!e.buttons) { const a = air; air = null; if (S) finish(); squeeze(false, a.used); return swallow(e); }
    }
  }
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (letGoOfButton(e)) return swallow(e);
  if (S && e.pointerId === S.id) { swallow(e); return move(air ? { ...evt(e), buttons: 0 } : e); }
  if (G) { swallow(e); return follow(); }
  if (D && e.pointerId === D.id) { swallow(e); dragPhoto(e); }
}, true);
const evt = (e) => ({ type: e.type, button: -1, clientX: e.clientX, clientY: e.clientY, pressure: e.pressure, pointerType: e.pointerType, getCoalescedEvents: () => [] });
function up(e) {
  const had = touches.delete(e.pointerId);
  if (e.pointerType === "pen") penAt = performance.now();
  if (air && air.id === e.pointerId) { const a = air; air = null; swallow(e); if (S) finish(); squeeze(false, a.used); return; }
  if (S && e.pointerId === S.id) { swallow(e); squeeze(false, true); return finish(e.type === "pointercancel" && S.type === "touch"); }
  if (G && had) {
    swallow(e);
    if (G.kind === "slide" && !G.moved) { const t = G.target; G = null; flat.style.transformOrigin = ""; if (t && e.type === "pointerup") flat.dispatchEvent(new CustomEvent("lwa-press", { detail: { target: t, x: e.clientX, y: e.clientY } })); return; }
    if (touches.size) { if (G.kind === "pinch") { follow(); letGo(); G = { kind: "rest" }; } return; }
    if (G.kind === "rest") { G = null; return; }
    return letGo();
  }
  if (D && e.pointerId === D.id) {
    const d = D; D = null; swallow(e); d.el.classList.remove("held");
    if (d.moved) api.place(d.win); else if (e.type === "pointerup") api.look(d.win);
  }
}
addEventListener("pointerout", (e) => { if (e.pointerType === "pen" && !e.relatedTarget && !S && held) { air = null; clearTimeout(gone); gone = setTimeout(lapse, 4000); } }, true);   // out of reach, or just about to touch, which the browser may never tell us: wait and see
desk.addEventListener("pointerup", up, true); desk.addEventListener("pointercancel", up, true);
addEventListener("contextmenu", (e) => {
  if (e.target.closest?.("textarea, input")) return;
  const now = performance.now();
  if (android || now - penAt < 1500) e.preventDefault();
  if (!android) return;
  e.stopPropagation();                                     // here it is never a right-click, but the pen's button, or the end of a selection
  if (e.pointerType === "touch") return;
  if (base) return endSelection();
  if (book.state === "open" && !ui.modal && !held && now - hinted > 4000) { hinted = now; say("버튼을 누른 채 문지르면 지워져요", 1600); }
}, true);
// A pressed side button also means "select text" to the browser, which would take the pen away from us.
desk.addEventListener("touchstart", (e) => { if ((S?.type === "pen" || held) && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
addEventListener("selectstart", (e) => { if ((S || held) && !inGrid(e.target) && !e.target.closest?.("textarea, input")) e.preventDefault(); }, true);
if (location.hash === "#pen") {                            // open the page with #pen to see what this pen reports
  const box = document.createElement("pre"), log = [{ line: navigator.userAgent.match(/Android [\d.]+|Chrome\/\d+|SamsungBrowser\/\d+/g)?.join(" ") || "?", n: 1 }];
  box.style.cssText = "position:fixed;right:8px;top:8px;z-index:99;margin:0;padding:8px;background:#000c;color:#fff;font:12px/1.35 monospace;pointer-events:none"; document.body.append(box);
  document.addEventListener("selectionchange", () => { const s = getSelection(); if (s.rangeCount) { log.push({ line: `select ${!!inGrid(s.anchorNode)} ${s.anchorOffset}-${s.focusOffset}${S?.sel ? " RUB" : ""}`, n: 1 }); if (log.length > 24) log.shift(); } });
  for (const t of ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerout", "touchstart", "contextmenu"]) addEventListener(t, (e) => {
    if (e.pointerType === "touch") return;
    const line = `${grid.classList.contains("armed") ? "+" : "-"} ${t} ${e.pointerType || ""} b${e.button} bs${e.buttons} p${e.pressure > 0 ? 1 : 0}${held ? " held" : ""}${S ? (S.rub ? " RUB" : " INK") : ""}`, last = log[log.length - 1];
    if (last?.line === line) last.n++; else log.push({ line, n: 1 }); if (log.length > 24) log.shift();
    box.textContent = log.map((l) => l.line + (l.n > 1 ? " x" + l.n : "")).join("\n");
  }, true);
}
export const penNear = () => performance.now() - penAt < 500;

export function initInk(a) {
  api = a;
  $("iColors").replaceChildren(...PENS.map((_, i) => { const b = document.createElement("button"); b.type = "button"; b.dataset.color = i; b.ariaLabel = `색 ${i + 1}`; return b; }));
  $("iWidths").replaceChildren(...PEN_W.map((_, i) => { const b = document.createElement("button"); b.type = "button"; b.dataset.width = i; b.ariaLabel = ["가늘게", "보통", "굵게"][i]; return b; }));
  mark();
}
