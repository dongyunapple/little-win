// Look closer: a print flies from its place on the page to the centre, with a note field under it.
// Enter saves, Shift+Enter is a new line, Esc cancels, clicking outside saves. "tear it out" removes the win.
import { $, stage, tween, lerp, clamp, easeInOutCubic, easeOutBack, prefs, ui } from "./util.js";
import { slotFor, patchCaption } from "./pages.js";
import { whenIdle } from "./turn.js";
import { inkCanvas } from "./strokes.js";

const root = $("zoom"), dim = $("zDim"), card = $("zCard"), img = $("zImg"), note = $("zNote"), field = $("zField"),
      count = $("zCount"), del = $("zDel"), sure = $("zSure"), day = $("zDate");
let Z = null, api = null;

export function initZoom(a) { api = a; }
export const closeZoom = () => (Z ? (shut(true), true) : false);
export const zoomed = () => !!Z;

function pose(q) {                      // q 1 = lying in its slot, 0 = held up in the middle
  const z = Z;
  card.style.transform = `translate(${(z.from.x - z.to.x) * q}px, ${(z.from.y - z.to.y) * q}px) scale(${lerp(1, z.k, q)}) rotate(${z.tilt * q}deg)`;
  const shown = clamp(1 - q);
  dim.style.opacity = 0.62 * shown;
  note.style.opacity = shown;
  if (!z.shot) card.style.opacity = clamp((1 - q) / 0.25);
}

export function openZoom(id, text) {
  if (Z || ui.modal) return;
  whenIdle(() => start(id, text));
}

function start(id, draft) {
  const win = api.find(id), slot = slotFor(id);
  if (!win || !slot || Z || ui.modal) return;
  const shot = win.kind === "screenshot" && !!win.image;
  const src = slot.querySelector(shot ? ".print" : ".written");
  if (!src) return;
  const r = src.getBoundingClientRect(), sw = src.offsetWidth, sh = src.offsetHeight;
  let W, H, s;
  if (shot) {
    const pic = src.querySelector("img"), nw = win.width || pic.naturalWidth || sw, nh = win.height || pic.naturalHeight || sh;
    const k = Math.min((stage.w * 0.86) / nw, (stage.h * 0.72) / nh, 1.6);
    s = (nw * k) / pic.offsetWidth;
    W = sw * s; H = sh * s;
    img.src = pic.src; img.hidden = false;
    $("zInk").replaceChildren(...(win.strokes?.length ? [inkCanvas(win.strokes, 1000, (1000 * nh) / nw, 1400)] : []));
    card.style.padding = parseFloat(getComputedStyle(src).paddingLeft) * s + "px";
    note.prepend(field);
  } else {
    W = Math.min(stage.w * 0.62, 560); H = Math.min(stage.h * 0.46, 300); s = W / sw;
    img.hidden = true; card.style.padding = ""; $("zInk").replaceChildren();
    card.append(field);
  }
  card.classList.toggle("text", !shot);
  const to = { x: stage.w / 2, y: stage.h / 2 - (shot ? 44 : 0) };
  Z = { win, src, shot, from: { x: r.left + r.width / 2, y: r.top + r.height / 2 }, to, k: 1 / s,
        tilt: shot ? parseFloat(src.style.getPropertyValue("--tilt")) || 0 : 0, closing: false };
  Object.assign(card.style, { width: W + "px", height: H + "px", left: to.x - W / 2 + "px", top: to.y - H / 2 + "px", opacity: 1 });
  Object.assign(note.style, { top: to.y + H / 2 + 14 + "px", width: Math.max(260, Math.min(W, 560)) + "px" });
  field.maxLength = shot ? 280 : Math.max(280, win.text.length);
  field.placeholder = shot ? "메모 남기기" : "";
  field.value = draft ?? win.text;
  day.value = win.day;
  sure.hidden = true; del.hidden = false; 
  tally();
  ui.modal++;
  root.hidden = false;
  src.style.visibility = "hidden";
  pose(1);
  tween(420, (k) => { if (Z && !Z.closing) pose(1 - easeOutBack(k)); });
}

function tally() { count.textContent = field.value.length > 200 ? `${field.value.length} / ${field.maxLength}` : ""; }

async function shut(save) {
  if (!Z || Z.closing) return;
  const z = Z;
  z.closing = true;
  prefs.set("draft", null);
  let text = field.value.trim().slice(0, field.maxLength);
  if (!z.shot && !text) text = z.win.text;              // a text-only win cannot be emptied
  let saving = null;
  if (save && text !== z.win.text) saving = api.save(z.win, text).then(() => patchCaption(z.win), (e) => api.say("메모를 저장하지 못했어요: " + (e.message || e)));
  const when = save && day.value && day.value !== z.win.day ? day.value : null;
  field.blur(); day.blur();
  await tween(320, (k) => pose(easeInOutCubic(k)));
  z.src.style.visibility = "";
  root.hidden = true; root.style.transform = "";
  img.removeAttribute("src");
  Z = null; ui.modal--;
  await saving;
  if (when) await api.redate(z.win, when);
}

async function tear() {
  if (!Z || Z.closing) return;
  const z = Z;
  z.closing = true;
  prefs.set("draft", null);
  await tween(360, (k) => {                             // it comes away and drops out of sight
    const e = k * k;
    card.style.transform = `translate(${-30 * e}px, ${stage.h * 0.5 * e}px) rotate(${-14 * e}deg)`;
    card.style.opacity = 1 - e; dim.style.opacity = 0.62 * (1 - k); note.style.opacity = 1 - k;
  });
  root.hidden = true; root.style.transform = "";
  img.removeAttribute("src");
  Z = null; ui.modal--;
  await api.remove(z.win);
}

field.addEventListener("input", () => { tally(); if (Z) prefs.set("draft", { id: Z.win.id, text: field.value }); });
field.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && Z?.shot) { e.preventDefault(); shut(true); }
});
day.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); shut(true); } });
addEventListener("keydown", (e) => { if (Z && e.key === "Escape") { e.preventDefault(); shut(false); } }, true);
dim.addEventListener("click", () => shut(true));
$("zDone").addEventListener("click", () => shut(true));
$("zDone").addEventListener("pointerup", () => shut(true));
// The keyboard covers the foot of the screen: lift the note clear of it.
const lift = () => { if (!Z) return; const b = parseFloat(note.style.top) + note.offsetHeight + 14, k = stage.kb ? Math.max(0, b - innerHeight) : 0; root.style.transform = k ? `translateY(${-k}px)` : ""; };
addEventListener("resize", lift);
del.addEventListener("click", () => { del.hidden = true; sure.hidden = false; });
$("zNo").addEventListener("click", () => { del.hidden = false; sure.hidden = true; });
$("zYes").addEventListener("click", tear);

