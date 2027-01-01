// Typing on the page: a text field laid exactly over the day, in the diary's own hand. Saved as you type.
import { $, stage, ui } from "./util.js";
import { geometry } from "./book.js";
import { pages, dayOn, elOf, refresh, placeTexts, HEAD, LINE, PH } from "./pages.js";
import { say } from "./ink.js";

const layer = $("edit"), field = $("eField"), done = $("eDone"), desk = $("desk");
let api = null, E = null, timer = 0, was = "";
// An unseen mark always stands first in the field. Touch keyboards say nothing about a backspace in an empty field,
// but they do take this mark away, and that is how the line knows to move up.
const Z = "\u200b", words = () => field.value.replaceAll(Z, "");
function fillField(t, at = t.length) { field.value = was = Z + t; field.setSelectionRange(at + 1, at + 1); }
export const editing = () => !!E;

export function openText(day, { i = null, line = null } = {}) {
  if (E || ui.modal) return;
  const side = [0, 1].find((s) => dayOn(s) === day), el = elOf(day);
  if (side == null || !el) return;
  ui.modal++;
  const texts = [...(pages.days.get(day)?.texts || [])];
  if (i == null) { texts.push({ line: line ?? 0, t: "" }); texts.sort((a, b) => a.line - b.line); i = texts.findIndex((t) => !t.t); }
  E = { day, side, texts, i, el, first: texts[i].t };
  el.querySelector(".invite")?.remove();
  const old = E.first ? el.querySelector(`.tx[data-i="${i}"]`) : null;
  E.top = old ? parseFloat(old.style.getPropertyValue("--top")) : HEAD + texts[i].line * LINE;
  E.ts = parseFloat(el.style.getPropertyValue("--ts")) || 1;
  if (old) old.style.visibility = "hidden";
  fillField(E.first); layer.hidden = false;
  put();
  field.focus({ preventScroll: true });
  fillField(E.first);
}
function put() {
  if (!E) return;
  const g = geometry(), b = E.side ? g.right : g.left, u = g.W / 100;
  layer.style.setProperty("--u", u + "px"); layer.style.setProperty("--ts", E.ts);
  field.style.left = b.x + (E.side ? 4.2 : 2.6) * u + "px"; field.style.width = b.w - (E.side ? 6.8 : 5.8) * u + "px";
  field.style.top = b.y + E.top * u + "px";
  const room = b.h - (E.top + 1.6) * u;
  for (;;) {
    field.style.height = "0px";
    const h = Math.max(field.scrollHeight, LINE * E.ts * u * 2);
    field.style.height = Math.min(h, room) + "px";
    if (h <= room) break;
    if (E.ts <= 0.5) { if (!E.full) { E.full = true; say("이 페이지가 꽉 찼어요. 다음 날 페이지에 이어 써 주세요"); } break; }
    E.ts = Math.max(0.47, E.ts - 0.1); layer.style.setProperty("--ts", E.ts);
  }
  done.style.left = Math.min(b.x + b.w - 78, stage.w - 90) + "px"; done.style.top = Math.max(8, b.y + 1.2 * u) + "px";
  lift();
}
// The keyboard covers the foot of the screen: the desk moves up until the line being written is clear of it.
function lift() {
  const foot = E ? parseFloat(field.style.top) + Math.min(field.offsetHeight, 0.4 * stage.h) + 20 : 0;
  const k = E && stage.kb ? Math.max(0, foot - innerHeight) : 0;
  desk.style.bottom = k ? -stage.kb + "px" : "";            // and keeps its full height, or the book would be cut off
  desk.style.transform = k ? `translateY(${-k}px)` : ""; layer.style.transform = desk.style.transform;
}
addEventListener("resize", () => { if (E) put(); });
function keep() {
  clearTimeout(timer);
  if (!E) return;
  E.texts[E.i] = { ...E.texts[E.i], t: words().replace(/\s+$/, "") };
  api.texts(E.day, E.texts.filter((t) => t.t));
}
// Backspace at the very start: up one line, and into the writing above once there is no free line left between.
function lineUp() {
  const u = E.el.clientHeight / PH, line = Math.round((E.top - HEAD) / LINE) - 1, top = HEAD + line * LINE;
  const j = E.i - 1, above = j >= 0 ? E.el.querySelector(`.tx[data-i="${j}"]`) : null;
  const end = above ? parseFloat(above.style.getPropertyValue("--top")) + above.offsetHeight / u : HEAD;
  if (top >= end - 0.3) { E.texts[E.i] = { ...E.texts[E.i], line }; E.top = top; return fillField(words(), 0); }
  if (!above) return fillField(words(), 0);                // already the first line
  const t = E.texts[j].t, rest = words();
  E.texts.splice(E.i, 1); E.i = j; E.top = parseFloat(above.style.getPropertyValue("--top")); above.style.visibility = "hidden";
  fillField(t + rest, t.length);
}
function mend() {                                          // the mark went missing or moved: put it back in front
  if (field.value.lastIndexOf(Z) !== 0) { const at = field.value.slice(0, field.selectionStart).replaceAll(Z, "").length; fillField(words(), at); }
}
field.addEventListener("compositionend", () => { if (E) { mend(); was = field.value; } });
field.addEventListener("input", (e) => {
  if (!E) return;
  if (was[0] === Z && field.value === was.slice(1) && !/^insert/.test(e.inputType || "")) lineUp();
  else if (!e.isComposing) mend();
  was = field.value;
  put(); clearTimeout(timer); timer = setTimeout(keep, 350); });
document.addEventListener("visibilitychange", () => { if (document.hidden) keep(); });
export function closeText() {
  if (!E) return false;
  keep();
  const { day } = E; E = null;
  field.blur(); layer.hidden = true; lift();
  scrollTo(0, 0); document.body.scrollTop = 0;
  ui.modal--;
  refresh(day);
  return true;
}
// A touch anywhere else ends the typing, and does nothing more. A pen goes straight on to write.
let ate = 0;
addEventListener("pointerdown", (e) => {
  if (!E || e.target === field) return;
  closeText();
  if (e.pointerType !== "pen") { e.stopPropagation(); e.preventDefault(); ate = performance.now(); }
}, true);
addEventListener("click", (e) => { if (performance.now() - ate < 700) { ate = 0; e.stopPropagation(); e.preventDefault(); } }, true);
addEventListener("keydown", (e) => { if (E && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeText(); } }, true);
export function initText(a) { api = a; }
