// One page is one day. The book holds whole years: January 1 of the first year it needs to December 31 of next year.
// Each page of each spread is its own element; the spreads either side of the open one are built ahead of time.
import { $, DAYS, ymd, markOf } from "./util.js";
import { book } from "./book.js";
import { inkCanvas } from "./strokes.js";

export const LINE = 2.925, HEAD = 7.6;                // in --u: one written line, and where writing starts
export const PW = 34.495, PH = 53.31;                 // a page, in --u
export const TALL = Math.round((1000 * PH) / PW);     // a page 1000 units wide is this tall
const TAPE = ["#d9bd85", "#8fbcae"];

export const pages = { days: new Map(), photos: [], store: null, spread: 0, pending: null, start: 0, count: 0 };
export const slots = [$("slotL"), $("slotR")];
const holder = $("pre"), built = new Map();           // page number -> element
const num = (day) => { const [y, m, d] = day.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const today = () => ymd(new Date());

function range(from, to) { pages.start = num(`${from}-01-01`); pages.count = num(`${to}-12-31`) - pages.start + 1; }
// Make sure the book has this day in it. Answers true when pages had to be added.
export function reach(day) {
  const y = +day.slice(0, 4), a = pages.count ? +dayAt(0).slice(0, 4) : y, b = pages.count ? +dayAt(pages.count - 1).slice(0, 4) : y;
  if (pages.count && y >= a && y <= b) return false;
  range(Math.min(a, y), Math.max(b, y));
  return true;
}
export function dayAt(n) { const d = new Date((pages.start + n) * 864e5); return d.toISOString().slice(0, 10); }
export const pageOfDay = (day) => num(day) - pages.start;
export const spreadCount = () => Math.ceil(pages.count / 2);
export const latest = () => Math.floor(pageOfDay(today()) / 2);
export const dayOn = (side) => { const n = pages.spread * 2 + side; return n < pages.count ? dayAt(n) : null; };

const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function photo(win, i) {
  const s = make("div", "slot photo"), print = make("div", "print"), tape = make("div", "tape"), img = make("img");
  s.dataset.id = win.id;
  if (pages.pending === win.id) s.classList.add("pending");
  s.style.left = win.x / 10 + "%"; s.style.top = (100 * win.y) / TALL + "%"; s.style.width = win.w / 10 + "%";
  print.style.setProperty("--tilt", [-1.2, 1, 1.4, -0.9][i % 4] + "deg");
  tape.style.setProperty("--tape", TAPE[i % 2]);
  img.alt = win.text || "붙인 사진"; img.draggable = false; img.style.aspectRatio = `${win.width || 4} / ${win.height || 3}`;
  const store = pages.store;
  img.onerror = () => { if (!img.dataset.tried && store.plain) { img.dataset.tried = 1; store.plain(win).then((u) => { if (u) img.src = u; }).catch(() => {}); } };
  store.url(win).then((u) => { if (u) img.src = u; }).catch(() => {});
  print.append(tape, img);
  if (win.strokes?.length) print.append(inkCanvas(win.strokes, 1000, (1000 * (win.height || 3)) / (win.width || 4), 700));
  print.append(make("div", "grip"));
  s.append(print);
  if (win.text) { const cap = make("div", "cap"); cap.append(make("span", "note", win.text)); s.append(cap); }
  return s;
}

function fill(el, n) {
  const side = n % 2, day = dayAt(n), rec = pages.days.get(day), d = new Date(day + "T12:00"), pics = pages.photos.filter((w) => w.day === day);
  const head = make("div", "dhead");
  const mark = make("div", "mark"), when = make("div", "when");
  when.append(make("small", null, d.getFullYear() + (day === today() ? " 오늘" : "")), make("span", null, `${DAYS[d.getDay()]}요일`));
  mark.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/></svg>';
  head.setAttribute("role", "button"); head.setAttribute("aria-label", "캘린더 열기"); el.style.setProperty("--mark-c", markOf(d));
  head.append(mark, make("b", null, `${d.getMonth() + 1}월 ${d.getDate()}일`), when);
  el.classList.toggle("today", day === today());
  el.dataset.day = day;
  el.replaceChildren(head);
  const texts = rec?.texts || [];
  texts.forEach((t, i) => { const b = make("div", "tx", t.t); b.dataset.i = i; el.append(b); });
  pics.forEach((w, i) => el.append(photo(w, i)));
  if (rec?.strokes?.length) { const c = inkCanvas(rec.strokes, 1000, TALL, 1200); c.classList.add("pageink"); el.append(c); }
  if (!texts.length && !pics.length && !rec?.strokes?.length && day === today())
    el.append(make("div", "invite", "페이지를 톡 누르면 글을 쓸 수 있어요. 펜은 대기만 하면 바로 써져요."));
  if (side) el.append(make("div", "aa", "Aa"));
}
// Lay the written blocks down: each at its own line, pushed on by a longer one above, and all a little smaller if the page is full.
export function placeTexts(el) {
  const rec = pages.days.get(el.dataset.day), blocks = [...el.querySelectorAll(".tx")];
  if (!blocks.length || !el.clientHeight) return;
  const u = el.clientHeight / PH, end = (PH - 2) * u;
  for (const size of [1, 0.86, 0.74, 0.64, 0.55, 0.47]) {
    el.style.setProperty("--ts", size);
    let y = 0;
    for (const b of blocks) {
      const at = Math.max(y, (HEAD + (rec?.texts[b.dataset.i]?.line || 0) * LINE) * u);
      b.style.top = `calc(var(--u) * ${(at / u).toFixed(3)})`; b.style.setProperty("--top", at / u);
      y = at + b.offsetHeight;
    }
    if (y <= end) break;
  }
}
export function pageEl(spread, side) {
  const n = spread * 2 + side;
  if (!built.has(n)) {
    const el = make("div", "page " + (side ? "right" : "left"));
    if (n < pages.count) fill(el, n);
    built.set(n, el); holder.append(el); placeTexts(el);
  }
  return built.get(n);
}
export const stash = (el) => { if (el) holder.append(el); };
export function refresh(day) {                        // redraw one day where it lies, wherever that is
  const n = pageOfDay(day), el = built.get(n);
  if (el) { fill(el, n); placeTexts(el); }
}
export const elOf = (day) => built.get(pageOfDay(day));
export function relay() { for (const el of built.values()) placeTexts(el); }
document.fonts?.addEventListener?.("loadingdone", relay);

export function tidy() {                              // keep the open spread and its neighbours built; drop the rest
  const keep = new Set();
  for (let s = pages.spread - 1; s <= pages.spread + 1; s++) {
    if (s < 0 || s >= spreadCount()) continue;
    for (const side of [0, 1]) { keep.add(s * 2 + side); pageEl(s, side); }
  }
  for (const [n, el] of built) if (!keep.has(n)) { el.remove(); built.delete(n); }
  $("flat").classList.toggle("marked", pages.spread === latest());   // the ribbon lies on today
}
export function show(spread = pages.spread) {
  pages.spread = Math.max(0, Math.min(spread, spreadCount() - 1));
  for (const side of [0, 1]) {
    const old = slots[side].firstElementChild, el = pageEl(pages.spread, side);
    if (old !== el) { slots[side].replaceChildren(el); stash(old); }
  }
  tidy();
}
export function placePages() {                        // where the render says the paper is
  const O = book.meta.open, pc = (v) => (v * 100).toFixed(3) + "%";
  for (const [el, b] of [[slots[0], O.leftPage], [slots[1], O.rightPage], [holder, O.rightPage]]) {
    el.style.left = pc(b.x); el.style.top = pc(b.y); el.style.width = pc(b.w); el.style.height = pc(b.h);
  }
}
// Only call when no page is in the air (turn.js whenIdle).
export function rebuild(day) {
  for (const el of built.values()) el.remove();
  built.clear();
  slots.forEach((s) => s.replaceChildren());
  show(Math.floor(pageOfDay(day) / 2));
}
export const slotFor = (id) => slots.map((s) => [...s.querySelectorAll(".slot[data-id]")].find((e) => e.dataset.id === id)).find(Boolean);
export const patchCaption = (win) => refresh(win.day);
