// The calendar page: a month of days, each showing its photo, or its first words, or its ink. A tap goes to that day.
import { $, clamp, spring, ui, ymd, markOf, DAYS } from "./util.js";
import { inkPeek } from "./strokes.js";

const root = $("cal"), card = $("cCard"), track = $("cTrack"), title = $("cTitle");
let api = null, open = false, month = null, x = 0, move = null;
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const calOpen = () => open;
const shift = (m, n) => new Date(m.getFullYear(), m.getMonth() + n, 1);

const byDay = () => api.byDay();
function thumb(w, px) {
  if (w.kind === "ink") { const t = make("div", "cthumb inky"); t.append(inkPeek(w.strokes, px, 1.5)); return t; }
  if (w.kind === "screenshot" && w.image) {
    const t = make("div", "cthumb"), i = make("img"); i.alt = ""; i.draggable = false;
    api.url(w).then((u) => { if (u) i.src = u; }).catch(() => {});
    t.append(i); return t;
  }
  return make("div", "cthumb words", w.text);
}
function pane(m, days) {
  const p = make("div", "cpane"), today = ymd(new Date()), lead = m.getDay(), last = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  for (let i = 0; i < 42; i++) {
    const n = i - lead + 1;
    if (n < 1 || n > last) { p.append(make("div", "ccell out")); continue; }
    const k = ymd(new Date(m.getFullYear(), m.getMonth(), n)), wins = days.get(k) || [];
    const c = make("button", "ccell"); c.dataset.day = k;
    if (i % 7 === 0) c.classList.add("sun"); if (i % 7 === 6) c.classList.add("sat");
    if (k === today) c.classList.add("today");
    if (k > today) c.classList.add("later");
    const pics = wins.filter((w) => w.kind === "screenshot"), best = pics[0] || wins.find((w) => w.kind === "note") || wins[0];
    c.style.setProperty("--c", markOf(new Date(m.getFullYear(), m.getMonth(), n)));
    c.setAttribute("aria-label", `${m.getMonth() + 1}월 ${n}일${best ? ", 일기 있음" : ""}`);
    c.append(make("span", "cnum", n));
    if (best) { c.classList.add("has", best.kind); c.append(thumb(best, 320)); }
    if (pics.length > 1) c.append(make("span", "cmore", `+${pics.length - 1}`));
    p.append(c);
  }
  return p;
}
function draw() {
  const days = byDay();
  title.replaceChildren(make("b", null, `${month.getMonth() + 1}월`), make("small", null, month.getFullYear()));
  track.replaceChildren(...[-1, 0, 1].map((n) => pane(shift(month, n), days)));
  x = 0; track.style.transform = "";
}
// Months follow the finger, and can be caught while they are still sliding.
const place = (v) => { x = v; track.style.transform = `translateX(${v}px)`; };
const width = () => track.parentElement.clientWidth;
function settle(to, v = 0) {
  move = spring(x, -to * width(), v, place, () => { move = null; if (to) { month = shift(month, to); draw(); } });
}
function step(n) { if (move) { move.stop(); move = null; } settle(n, -n * 600); }
let P = null;
const view = track.parentElement;
view.addEventListener("pointerdown", (e) => {
  const at = move ? move.stop() : { x }; const caught = !!move; move = null;
  P = { id: e.pointerId, x0: e.clientX, y0: e.clientY, at: at.x, drag: caught, s: [], cell: e.target.closest?.(".ccell[data-day]") };
  if (caught) view.setPointerCapture(e.pointerId);
});
view.addEventListener("pointermove", (e) => {
  if (!P || e.pointerId !== P.id) return;
  const dx = e.clientX - P.x0;
  if (!P.drag) { if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - P.y0)) return; P.drag = true; view.setPointerCapture(P.id); }
  place(clamp(P.at + dx, -width(), width()));
  P.s.push({ t: performance.now(), x: e.clientX }); while (P.s.length > 2 && performance.now() - P.s[0].t > 80) P.s.shift();
});
function up(e) {
  if (!P || e.pointerId !== P.id) return;
  const p = P; P = null;
  if (!p.drag) { if (e.type === "pointerup" && p.cell && !p.cell.disabled) choose(p.cell.dataset.day); return; }
  const a = p.s[0], b = p.s[p.s.length - 1], v = a && b && b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0;
  const end = x + v * 0.18, w = width();
  settle(end < -w * 0.4 ? 1 : end > w * 0.4 ? -1 : 0, v);
}
view.addEventListener("pointerup", up); view.addEventListener("pointercancel", up);
view.addEventListener("click", (e) => { if (e.detail === 0) { const c = e.target.closest(".ccell[data-day]"); if (c) choose(c.dataset.day); } });   // keyboard
function choose(k) { closeCal(); api.go(k); }

export function openCal(date) {
  if (open || ui.modal) return;
  open = true; ui.modal++;
  const d = date || new Date();
  month = new Date(d.getFullYear(), d.getMonth(), 1);
  root.hidden = false; draw();
  void card.offsetWidth; root.classList.add("up");
}
export function closeCal() {
  if (!open) return;
  open = false; ui.modal--;
  root.classList.remove("up");
  setTimeout(() => { if (!open) root.hidden = true; }, 260);
}
$("cPrev").addEventListener("click", () => step(-1));
$("cNext").addEventListener("click", () => step(1));
$("cToday").addEventListener("click", () => { move?.stop(); move = null; const d = new Date(); month = new Date(d.getFullYear(), d.getMonth(), 1); draw(); });
$("cClose").addEventListener("click", closeCal);
let downOn = null;                                        // only a tap that also began on the backdrop closes it
root.addEventListener("pointerdown", (e) => { downOn = e.target; });
$("cDim").addEventListener("click", () => { if (downOn === $("cDim")) closeCal(); downOn = null; });
addEventListener("keydown", (e) => { if (open && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeCal(); } }, true);
export function initCal(a) { api = a; $("cWeek").replaceChildren(...DAYS.map((t) => make("span", null, t))); }
