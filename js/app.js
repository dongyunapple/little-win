// Little Wins: a diary with one page for every day. Shut book, open diary and everything between are states of one page.
import { $, stage, clamp, lerp, easeInOutCubic, tween, prefs, wait, ui, phone, ymd } from "./util.js";
import { book, loadArt, draw, geometry, open, close, onBook, flash, stamp } from "./book.js";
import { browserStorage } from "./storage.js";
import { pages, placePages, show, latest, spreadCount, reach, pageOfDay, dayOn, rebuild, refresh, relay, today, HEAD, LINE, PH, TALL } from "./pages.js";
import { whenIdle, settled, flip, flipTo, turning, onStep, debug as turnDebug } from "./turn.js";
import { initZoom, openZoom, closeZoom } from "./zoom.js";
import { land } from "./add.js";
import { initLook, closeLook, lookOpen } from "./look.js";
import { hello, greeting } from "./hello.js";
import { initInk, showTools, toolsOpen, flatten, near, forget, say, penNear, writing } from "./ink.js";
import { initText, openText, closeText, editing } from "./text.js";
import { initCal, openCal, closeCal, calOpen } from "./cal.js";
import { initFind, openFind, closeFind, findOpen, refind } from "./find.js";
import { initSync, touched, account, signIn, signOut, forgetNotes } from "./sync.js";
import { initInstall, words } from "./install.js";

const bookEl = $("book"), hint = $("hint"), disk = browserStorage();
// Everything the diary keeps is also noted for the account; what the account sends goes straight to the disk.
const store = { ...disk, get temporary() { return disk.temporary; },
  async add(x) { const w = await disk.add(x); touched(w.id); return w; },
  async put(r) { await disk.put(r); touched(r.id); },
  async update(w, p) { const r = await disk.update(w, p); touched(w.id); return r; },
  async remove(w) { await disk.remove(w); touched(w.id, true); },
};
pages.store = store;
let active = today();                                     // the day last touched: where the dock adds things

// ---------------------------------------------------------------- the diary's data
const rows = new Map();                                   // day -> its row, as stored
function setDay(day, patch, soon) {
  const row = { id: "day-" + day, kind: "day", day, texts: [], strokes: [], ...rows.get(day), ...patch };
  clearTimeout(late.get(day)); late.delete(day);
  if (!row.texts.length && !row.strokes.length) { rows.delete(day); if (!soon) return void store.remove(row).catch(oops); }
  else { rows.set(day, row); if (!soon) return void store.put(row).catch(oops); }
  late.set(day, setTimeout(save, 500, day));
}
// Ink is written down when the hand rests, so that saving never holds up the pen; or at once when the page is left.
const late = new Map();
function save(day) {
  clearTimeout(late.get(day));
  if (writing() && !document.hidden) return late.set(day, setTimeout(save, 300, day));
  late.delete(day);
  const row = rows.get(day);
  (row ? store.put(row) : store.remove({ id: "day-" + day })).catch(oops);
}
const saveAll = () => { for (const day of [...late.keys()]) save(day); };
document.addEventListener("visibilitychange", () => { if (document.hidden) saveAll(); });
addEventListener("pagehide", saveAll);
const oops = (e) => say("저장하지 못했어요: " + (e?.message || e), 6000);
pages.days = rows;
const SPOTS = [[500, 1000], [50, 1000], [500, 590], [50, 590]];
function spotFor(day, w, h) {                             // a free place for a new photo, low on the page
  const n = pages.photos.filter((p) => p.day === day).length, [x, y] = SPOTS[n % 4], off = Math.floor(n / 4) * 40;
  const wide = Math.round(Math.min(450, 330 * ((w || 4) / (h || 3))));
  return { x: x + off, y: Math.min(y + off, TALL - 200), w: Math.max(200, wide) };
}
// Rows from the earlier diary, which had several wins to a page, find their day here.
async function take(row, blob) {
  if (row.kind === "day") {
    const at = rows.get(row.day), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const texts = [...(at?.texts || []), ...(row.texts || []).filter((t) => !at?.texts.some((o) => o.t === t.t))].sort((a, b) => a.line - b.line);
    const strokes = [...(at?.strokes || []), ...(row.strokes || []).filter((s) => !at?.strokes.some((o) => same(o, s)))];
    return setDay(row.day, { texts, strokes });
  }
  const day = row.day || ymd(new Date(row.createdAt));
  if (row.kind === "note") return take({ kind: "day", day, texts: [{ line: rows.get(day)?.texts.length || 0, t: row.text }] });
  if (row.kind === "ink") return take({ kind: "day", day, strokes: (row.strokes || []).map((s) => ({ ...s, w: s.w * 0.84, p: s.p.map((v, i) => (i % 3 === 0 ? Math.round(v * 0.84 + 800) : i % 3 === 1 ? Math.round(v * 0.84 + 2000) : v)) })) });
  if (!blob && !row.image) return;
  const more = row.w ? { x: row.x, y: row.y, w: row.w } : spotFor(day, row.width, row.height);
  if (blob) pages.photos.push(await store.add({ kind: "screenshot", text: row.text || "", blob, createdAt: row.createdAt, strokes: row.strokes, day, ...more }));
  else { await store.update(row, { day, ...more }); pages.photos.push(row); }
}
async function load() {
  const all = await store.list();
  for (const r of all) if (r.kind === "day") rows.set(r.day, r);
  for (const r of all) {
    if (r.kind === "day") continue;
    if (r.kind === "screenshot" && r.day) { pages.photos.push(r); continue; }
    if (r.id === prefs.get("example", null)) { await store.remove(r); continue; }
    await take(r); if (r.kind !== "screenshot") await store.remove(r);
  }
}
function widen() { let grew = reach(today()); grew = reach(`${+today().slice(0, 4) + 1}-01-01`) || grew; for (const d of [...rows.keys(), ...pages.photos.map((p) => p.day)]) grew = reach(d) || grew; return grew; }

// ---------------------------------------------------------------- where the shut book rests
const cardHeight = () => $("hello").scrollHeight || stage.h * 0.5;
function restSize() {
  if (phone() && greeting()) return Math.round(clamp(Math.min(stage.w * 0.86, (stage.h - cardHeight() - 20) / 0.9), 130, 480));
  return Math.round(clamp(Math.min(greeting() ? stage.w / 2 - 50 : stage.w * 0.9, stage.h * 0.9), 180, 640));
}
function restingPlace() {
  const S = book.size;
  if (greeting() && phone()) return { x: (stage.w - S) / 2, y: Math.max(0, (stage.h - 0.9 * S - cardHeight()) / 2) - 0.08 * S };
  if (greeting()) return { x: Math.max(10, stage.w / 2 - S - 30), y: (stage.h - S) / 2 - 10 };
  return { x: (stage.w - S) / 2, y: (stage.h - S) / 2 - 10 };
}
function settle() {
  if (book.state === "shut") { book.size = restSize(); book.rest = restingPlace(); }
  document.documentElement.style.setProperty("--hello-top", Math.round(book.rest.y + book.size * 0.98) + "px");
  draw();
  hint.style.left = book.rest.x + "px"; hint.style.top = book.rest.y + book.size * 0.93 + "px"; hint.style.width = book.size + "px";
}
addEventListener("resize", () => {
  if (stage.kb || book.state === "moving") return;
  if (near()) { book.z = 1; book.ox = book.oy = 0; document.body.classList.remove("near"); }
  if (book.state === "open") book.pan = panAim = pageOfDay(active) % 2;
  settle(); relay();
});

// ---------------------------------------------------------------- open and close
// Held upright (or on a phone) one page fills the width, and the book slides under it to the other page.
let panRun = 0, panAim = null;
function panTo(v, ms = 420) {
  const from = book.pan, id = ++panRun;
  panAim = v;
  if (!phone() || from === v) { book.pan = v; return Promise.resolve(); }
  return tween(ms, (k) => { if (id === panRun) { book.pan = lerp(from, v, easeInOutCubic(k)); draw(); } });
}
onStep((dir) => {
  if (book.state !== "open" || ui.modal || near()) return;
  closeLook();
  const at = (panAim ?? book.pan) >= 0.5 ? 1 : 0;
  if (dir > 0) {
    if (!at) panTo(1);
    else if (pages.spread + 1 < spreadCount()) { flip(1); panTo(0, 620); }
  } else if (at) panTo(0);
  else if (pages.spread > 0) { flip(-1); panTo(1, 620); }
});
const spreadOf = (day) => Math.floor(pageOfDay(day) / 2), sideOf = (day) => pageOfDay(day) % 2;
async function openDiary(day = today()) {
  if (book.state !== "shut" || ui.modal) return;
  active = day;
  if (widen()) forget();
  rebuild(day);
  book.pan = panAim = sideOf(day);
  const hovered = bookEl.classList.contains("hover");
  bookEl.classList.remove("hover");
  await open({ hovered });
  relay();
}
async function closeDiary() {
  if (book.state !== "open" || ui.modal) return;
  closeLook(); showTools(false);
  await settled(); await flatten();
  if (await close()) settle();
}
async function go(day) {                                  // turn (or open) to a day
  if (reach(day)) { await settled(); rebuild(dayOn(0) && active ? active : day); }
  active = day;
  if (book.state === "shut") return openDiary(day);
  if (book.state !== "open") return;
  await flatten();
  await Promise.all([flipTo(spreadOf(day)), panTo(sideOf(day), 620)]);
}
// The day the dock means: the one last touched if it is in view, or today, or whichever page is showing.
function target() {
  const seen = phone() ? [dayOn(book.pan >= 0.5 ? 1 : 0)] : [dayOn(0), dayOn(1)];
  return seen.includes(active) ? active : seen.includes(today()) ? today() : seen.find(Boolean);
}

addEventListener("keydown", (e) => { if (e.key === "Escape" && !ui.modal) closeDiary(); });
bookEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && book.state === "shut") { e.preventDefault(); openDiary(); } });
const clearOfBook = (x, y) => { const b = geometry().book, pad = phone() ? 2 : b.w * 0.05; return x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad; };
let deskDown = null;
addEventListener("pointerdown", (e) => {
  deskDown = book.state === "open" && !ui.modal && e.button === 0 && e.pointerType !== "pen" && !penNear() && clearOfBook(e.clientX, e.clientY) ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
}, true);
$("desk").addEventListener("click", (e) => {
  const d = deskDown; deskDown = null;
  if (book.state !== "open" || ui.modal || !d || turning() || near() || toolsOpen() || phone()) return;
  if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 700) return;
  if (clearOfBook(e.clientX, e.clientY)) closeDiary();
});
$("tailHit").addEventListener("click", (e) => { e.stopPropagation(); if (book.state === "open" && !ui.modal) go(today()); });

let down = null;
bookEl.addEventListener("pointerdown", (e) => {
  if (book.state === "shut" && e.button === 0 && onBook(e.clientX, e.clientY)) down = { x: e.clientX, y: e.clientY };
});
addEventListener("pointerup", (e) => { const d = down; down = null; if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10) openDiary(); });
addEventListener("mousemove", (e) => { const on = book.state === "shut" && onBook(e.clientX, e.clientY); bookEl.classList.toggle("hover", on); });

// ---------------------------------------------------------------- touching the page
let hadLook = false;
$("desk").addEventListener("lwa-press", () => { hadLook = lookOpen(); }, true);
$("flat").addEventListener("lwa-press", (e) => {
  const { target: t, x, y } = e.detail;
  if (!(t instanceof Element) || ui.modal || hadLook || t.closest(".aa, #look, #tailHit")) return;
  const el = t.closest(".page"), day = el?.dataset.day;
  if (!day) return;
  active = day;
  if (t.closest(".dhead")) return openCal(new Date(day + "T12:00"));
  const block = t.closest(".tx");
  if (block) return openText(day, { i: +block.dataset.i });
  const b = el.parentElement.id === "slotR" ? geometry().right : geometry().left;
  openText(day, { line: clamp(Math.floor((((y - b.y) / b.h) * PH - HEAD) / LINE), 0, 13) });
});
function write(day) {                                     // from the dock: carry on where the writing stops
  const rec = rows.get(day);
  if (rec?.texts.length) return openText(day, { i: rec.texts.length - 1 });
  let low = 0;
  for (const s of rec?.strokes || []) for (let i = 1; i < s.p.length; i += 3) low = Math.max(low, s.p[i]);
  openText(day, { line: low ? clamp(Math.ceil((low / 10 / TALL * PH - HEAD) / LINE) + 1, 0, 13) : 0 });
}
$("dock").addEventListener("click", async (e) => {
  const way = e.target.closest("[data-way]")?.dataset.way;
  if (!way || ui.modal || book.state === "moving") return;
  closeLook();
  if (way === "find") return openFind();
  if (way === "cal") return openCal(book.state === "open" ? new Date(target() + "T12:00") : undefined);
  if (way === "pic") { const day = book.state === "open" ? target() : today(); return pickPictures(day); }
  if (way === "whole") return flatten();
  if (way === "today") return go(today());
  if (book.state === "shut") await openDiary();
  if (way === "ink") return showTools(!toolsOpen(), true);
  await settled(); write(target());
});

// ---------------------------------------------------------------- photos
let chain = Promise.resolve();
async function addPictures(files, day) {
  for (const f of files) {
    try {
      const w = await store.add({ kind: "screenshot", text: "", blob: f, day, createdAt: new Date().toISOString() });
      await store.update(w, spotFor(day, w.width, w.height));
      pages.photos.push(w);
      await (chain = chain.then(() => showAdd(w)).catch((e) => console.error(e)));
    } catch (err) { flash("shake"); oops(err); }
  }
}
function pickPictures(day) {
  const input = $("pics");
  input.value = "";
  input.onchange = () => { const files = [...(input.files || [])].filter((f) => f.type.startsWith("image/")); if (files.length) addPictures(files, day); };
  input.click();
}
async function showAdd(w) {
  while (book.state === "moving" || ui.modal) await wait(60);
  if (book.state === "shut") await openDiary(w.day); else await go(w.day);
  ui.modal++;
  try { pages.pending = w.id; refresh(w.day); await land(w, 120); }
  finally { pages.pending = null; ui.modal--; refresh(w.day); }
}
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => { e.preventDefault(); if (!ui.modal) paste(e.dataTransfer); });
addEventListener("paste", (e) => { if (!e.target.closest?.("input, textarea") && !ui.modal) paste(e.clipboardData); });
function paste(data) {
  const files = [...(data.files || [])].filter((f) => f.type.startsWith("image/"));
  if (files.length) addPictures(files, book.state === "open" ? target() : today());
}

// ---------------------------------------------------------------- back up and restore
const downloads = Promise.resolve(window.claude?.use?.("downloads")).catch(() => null);
// ---------------------------------------------------------------- what other devices wrote
const busy = () => writing() || editing();
async function fromAccount(day, body, both) {
  while (busy() || turning() || book.state === "moving") await wait(120);
  clearTimeout(late.get(day)); late.delete(day);
  const at = rows.get(day), key = (x) => JSON.stringify(x);
  let texts = body?.texts || [], strokes = body?.strokes || [];
  if (both && at) {
    texts = [...at.texts, ...texts.filter((t) => !at.texts.some((o) => o.t === t.t))].sort((a, b) => a.line - b.line);
    const have = new Set(at.strokes.map(key)); strokes = [...at.strokes, ...strokes.filter((s) => !have.has(key(s)))];
  }
  const row = { id: "day-" + day, kind: "day", day, texts, strokes };
  if (texts.length || strokes.length) { rows.set(day, row); await disk.put(row); } else { rows.delete(day); await disk.remove(row); }
  forget(); refresh(day);
}
async function photoFromAccount(id, meta, blob) {
  while (ui.modal || turning()) await wait(120);
  const i = pages.photos.findIndex((p) => p.id === id), at = pages.photos[i];
  if (!meta) { if (at) { pages.photos.splice(i, 1); await disk.remove(at); refresh(at.day); } return; }
  const { image, width, height, kind, ...rest } = meta;
  if (at) { const was = at.day; await disk.update(at, rest); refresh(was); }
  else if (blob) pages.photos.push(await disk.add({ ...rest, kind: "screenshot", blob }));
  refresh(meta.day);
}
const dataUrl = (blob) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(blob); });
function fromDataUrl(u) {
  const [head, body] = String(u).split(",", 2), bin = atob(body), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: /^data:([^;]+)/.exec(head)?.[1] || "image/png" });
}
async function backup(note) {
  if (!rows.size && !pages.photos.length) return note("아직 백업할 일기가 없어요");
  note("일기를 모으는 중이에요");
  try {
    const out = { app: "little-wins-artifact", version: 2, exported: new Date().toISOString(), wins: [...rows.values()] };
    for (const w of pages.photos) { const b = await store.blob(w).catch(() => null); if (b) out.wins.push({ ...w, image: await dataUrl(b) }); }
    const filename = `little-wins-${today()}.json`, data = new Blob([JSON.stringify(out)], { type: "application/json" });
    const dl = await Promise.race([downloads, wait(1500).then(() => null)]);
    if (dl) {
      try { await dl.save({ filename, data }); return note("백업했어요"); }
      catch (e) { if (e?.code === "declined") return note("저장하지 않았어요"); }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(data); a.download = filename; a.click();
    note("다운로드 폴더를 확인해 주세요");
  } catch (e) { note("백업하지 못했어요: " + (e.message || e)); }
}
function restore(note) {
  const input = $("pick");
  input.value = "";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.app !== "little-wins-artifact" || !Array.isArray(data.wins)) throw new Error("Little Wins 백업 파일이 아니에요");
      let n = 0;
      for (const w of data.wins) {
        const photo = w.kind === "screenshot";
        if (photo && pages.photos.some((p) => p.createdAt === w.createdAt)) continue;
        const { id, image, ...rest } = w;
        await take(rest, photo && image ? fromDataUrl(image) : null); n++;
      }
      forget(); widen();
      whenIdle(() => rebuild(active));
      note(n ? "일기를 되살렸어요" : "이미 모두 들어 있어요");
    } catch (e) { note("복원하지 못했어요: " + (e.message || e)); }
  };
  input.click();
}

// ---------------------------------------------------------------- the parts, joined up
initInk({
  strokes: (day, strokes) => setDay(day, { strokes }, true),
  touch: (day) => { active = day; closeLook(); },
  see: (day) => { if (day !== dayOn(0) && day !== dayOn(1)) go(day); },
  photo: (id) => pages.photos.find((w) => w.id === id),
  place: (w) => store.update(w, { x: w.x, y: w.y, w: w.w }).catch(oops),
  look: (w) => openZoom(w.id),
});
initText({ texts: (day, texts) => setDay(day, { texts }) });
initZoom({
  find: (id) => pages.photos.find((w) => w.id === id),
  save: (w, text) => store.update(w, { text }),
  async redate(w, day) { const old = w.day; try { await store.update(w, { day }); } catch (e) { return oops(e); } refresh(old); await go(day); refresh(day); },
  say,
  async remove(w) { try { await store.remove(w); } catch (e) { return oops(e); } pages.photos.splice(pages.photos.indexOf(w), 1); refresh(w.day); },
});
const shelf = {
  url: (w) => store.url(w), go,
  byDay() {
    const map = new Map(), put = (d, x) => (map.has(d) ? map.get(d).push(x) : map.set(d, [x]));
    for (const w of pages.photos) put(w.day, w);
    for (const r of rows.values()) {
      if (r.strokes.length) put(r.day, { kind: "ink", strokes: r.strokes, tall: TALL });
      if (r.texts.length) put(r.day, { kind: "note", text: r.texts.map((t) => t.t).join("\n") });
    }
    return map;
  },
};
initCal(shelf); initFind(shelf); initInstall();
initLook({
  backup, restore,
  count: () => rows.size + pages.photos.length,
  kept: () => (account().user ? "로그인한 계정과 다른 기기에서도 모두 지워져요. " : "") + "되돌릴 수 없으니 필요하면 먼저 백업하세요.",
  account, signIn, signOut,
  async clearAll() {
    for (const t of late.values()) clearTimeout(t); late.clear();
    for (const r of [...rows.values()]) await store.remove(r);
    for (const w of [...pages.photos]) await store.remove(w);
    rows.clear(); pages.photos.length = 0; forget();
    if (!account().user) await forgetNotes();
    whenIdle(() => rebuild(active));
    return "일기장을 비웠어요";
  },
  where: () => (account().user ? words(account()) + "." : "지금은 이 기기에만 저장돼요. Google로 로그인하면 기기를 바꿔도 일기가 남아요."),
  renamed: stamp,
  recovered: settle,
});
// A back button (in the Android app) puts away whatever is on top; false when nothing is left.
window.__lwaBack = () => {
  if (closeText()) return true;
  if (calOpen()) closeCal(); else if (findOpen()) closeFind(); else if (closeZoom()) { /* put back */ } else if (lookOpen()) closeLook();
  else if (toolsOpen()) showTools(false); else if (near()) flatten();
  else if (book.state === "open") closeDiary(); else return book.state === "moving";
  return true;
};

// ---------------------------------------------------------------- start
addEventListener("lwa-storage-lost", () => say("지금은 일기가 저장되지 않아요. 비공개 창이 아닌지 확인해 주세요", 9000));
await loadArt(prefs.get("cover", "black")).catch(() => loadArt("black"));
placePages();
try { await load(); } catch (e) { oops(e); }
widen(); show(latest());
document.fonts?.ready.then(() => { if (book.state === "shut") settle(); });
await hello({ open: () => openDiary(), done: settle });
settle();
navigator.storage?.persist?.().catch(() => {});
initSync({
  ids: () => [...[...rows.keys()].map((d) => "day-" + d), ...pages.photos.map((p) => p.id)],
  row: (id) => (id.startsWith("day-") ? rows.get(id.slice(4)) : pages.photos.find((p) => p.id === id)),
  has: (id) => pages.photos.some((p) => p.id === id), blob: (w) => disk.blob(w),
  day: fromAccount, photo: photoFromAccount,
  changed() { if (widen()) whenIdle(() => rebuild(active)); refind(); },
});
// The tablet's back button closes what is on top, and leaves the app only when nothing is.
if (matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches) {
  history.pushState(1, "");
  addEventListener("popstate", () => { if (window.__lwaBack()) history.pushState(1, ""); else history.back(); });
}
window.__lwa = { book, pages, rows, ui, turn: turnDebug, go };
