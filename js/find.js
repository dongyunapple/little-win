// Looking back: every photo, every page of handwriting and everything typed, newest first, narrowed by words, by date or by kind.
import { $, ui, markOf, DAYS } from "./util.js";
import { inkPeek } from "./strokes.js";

const root = $("find"), list = $("fList"), q = $("fQ"), tabs = $("fTabs"), total = $("fCount");
let api = null, open = false, kind = "all", timer = 0;
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const when = (day) => new Date(day + "T12:00");
const names = (d) => `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS[d.getDay()]}요일 ${d.getMonth() + 1}/${d.getDate()}`;

// Pictures are only drawn as they come near the screen: a year of pages stays light.
const lazy = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { lazy.unobserve(e.target); e.target.draw?.(); } }, { root: list, rootMargin: "400px" });
function words(text, find) {                                // the line around the first match, with the match marked
  const p = make("p", "fwords"), flat = text.replace(/\s+/g, " "), low = flat.toLowerCase(), hit = find.map((w) => [low.indexOf(w), w.length]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0];
  if (!hit) { p.textContent = flat; return p; }
  const from = hit[0] > 24 ? hit[0] - 16 : 0;
  p.append((from ? "…" : "") + flat.slice(from, hit[0]), make("mark", null, flat.slice(hit[0], hit[0] + hit[1])), flat.slice(hit[0] + hit[1], hit[0] + 160));
  return p;
}
function card(day, { photo, ink, text }, find) {
  const d = when(day), b = make("button", "fcard"), t = make("div", "fthumb");
  b.type = "button"; b.style.setProperty("--c", markOf(d));
  if (photo) { const i = make("img"); i.alt = photo.text || "사진"; i.draggable = false; t.draw = () => api.url(photo).then((u) => { if (u) i.src = u; }); t.append(i); b.append(t); }
  else if (ink) { t.classList.add("inky"); t.draw = () => t.append(inkPeek(ink, 420, 4 / 3)); b.append(t); }
  if (t.parentNode) lazy.observe(t);
  b.append(make("span", "fday", `${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS[d.getDay()]}`));
  if (text) b.append(words(text, find));
  b.onclick = () => { closeFind(); api.go(day); };
  return b;
}
function draw() {
  const find = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean), days = [...api.byDay()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  lazy.disconnect();
  const out = []; let month = "", grid = null, n = 0;
  for (const [day, kept] of days) {
    const photos = kept.filter((w) => w.kind === "screenshot"), ink = kept.find((w) => w.kind === "ink")?.strokes, text = kept.find((w) => w.kind === "note")?.text || "";
    const date = names(when(day)).toLowerCase(), has = (s) => find.every((w) => (date + " " + s).toLowerCase().includes(w));
    const cards = [], say = (p) => [p.text, text].filter(Boolean).join(" · ");
    if (kind === "pic") for (const p of photos) { if (has(say(p))) cards.push([{ photo: p, text: p.text }]); }
    else if (kind === "ink") { if (ink && has(text)) cards.push([{ ink }]); }
    else if (kind === "text") { const all = [text, ...photos.map((p) => p.text)].filter(Boolean).join(" · "); if (all && has(all)) cards.push([{ text: all }]); }
    else { const all = [text, ...photos.map((p) => p.text)].filter(Boolean).join(" · "); if (has(all)) cards.push([{ photo: photos[0], ink, text: all }]); }
    if (!cards.length) continue;
    const m = day.slice(0, 7);
    if (m !== month) { month = m; const d = when(day); out.push(make("h3", null, `${d.getFullYear()}년 ${d.getMonth() + 1}월`), (grid = make("div", "fgrid"))); }
    for (const [c] of cards) { grid.append(card(day, c, find)); n++; }
  }
  total.textContent = n ? `${n}개` : "";
  if (!n) out.push(make("p", "fnone", find.length ? "찾는 일기가 없어요. 손글씨 내용은 검색되지 않으니, 날짜로 찾거나 ‘손글씨’를 눌러 훑어보세요." : "아직 모인 일기가 없어요."));
  list.replaceChildren(...out); list.scrollTop = 0;
  for (const b of tabs.children) { const on = b.dataset.kind === kind; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
}
export const findOpen = () => open;
export function openFind() {
  if (open || ui.modal) return;
  open = true; ui.modal++; root.hidden = false; draw(); void root.offsetWidth; root.classList.add("up");
}
export function closeFind() {
  if (!open) return;
  open = false; ui.modal--; q.blur(); root.classList.remove("up");
  setTimeout(() => { if (!open) { root.hidden = true; lazy.disconnect(); list.replaceChildren(); } }, 260);
}
export function refind() { if (open) draw(); }
q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(draw, 160); });
q.addEventListener("keydown", (e) => { if (e.key === "Enter") q.blur(); });
tabs.addEventListener("click", (e) => { const k = e.target.closest("[data-kind]")?.dataset.kind; if (k) { kind = k; draw(); } });
$("fClose").addEventListener("click", closeFind);
addEventListener("keydown", (e) => { if (open && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeFind(); } }, true);
export function initFind(a) { api = a; }
