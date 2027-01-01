// Look settings, written on the page: a small "Aa" in the top corner of the right page (or right-click)
// opens a slip of paper with the cover colour, the page ruling, the writing, and backing up.
import { $, prefs, ui, VERSION } from "./util.js";
import { book, loadArt } from "./book.js";
import { placePages } from "./pages.js";
import { whenIdle } from "./turn.js";

const flat = $("flat"), panel = $("look");
const COVERS = { black: "#17181b", navy: "#16264f", red: "#8c1f1a", green: "#1b4a34", tan: "#a9713c" };
const RULES = ["dots", "lines", "grid", "plain"];
const FONTS = [["Mansalva", "기본"], ["Nanum Pen Script", "나눔 손글씨"], ["Gaegu", "개구"]];   // all packed into the app
const OWN = "LWA Own";                 // a font file the person added themselves; it stays on their computer
let api = null, have = null, status = null, own = false;

export const coverHex = () => COVERS[book.color] || COVERS.black;

async function loadOwn() {
  const u = prefs.get("font", null);
  if (!u) return false;
  try {
    const bin = atob(u.split(",")[1]), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const f = new FontFace(OWN, bytes.buffer);
    await f.load();
    document.fonts.add(f);
    return (own = true);
  } catch { return false; }
}
function pickFont(after) {
  const input = document.createElement("input");
  input.type = "file"; input.accept = ".ttf,.otf,.woff,.woff2"; input.hidden = true;
  document.body.append(input);
  input.onchange = async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    if (file.size > 1500000) return note("글꼴 파일이 너무 커요 (최대 1.5MB)");
    const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(file); });
    const before = prefs.get("font", null);
    prefs.set("font", url);
    if (!url || prefs.get("font", null) !== url || !(await loadOwn())) { prefs.set("font", before); return note("그 글꼴은 쓸 수 없어요"); }
    prefs.set("hand", OWN);
    applyLook(); after?.();
  };
  input.click();
}

export function applyLook() {
  flat.dataset.rule = prefs.get("rule", "dots");
  const hand = prefs.get("hand", "Mansalva");
  document.documentElement.style.setProperty("--hand", `"${hand}", "Mansalva", "Nanum Pen Script", cursive`);
}

async function covers() {               // only colours whose art is published with the page
  if (!have) {
    const ok = await Promise.all(Object.keys(COVERS).map((c) => fetch(`art/out/${c}-open-plain.webp`, { method: "HEAD" }).then((r) => r.ok, () => false)));
    have = Object.keys(COVERS).filter((_, i) => ok[i]);
  }
  return have;
}

function setCover(c) {
  if (c === book.color) return;
  whenIdle(async () => {
    try { await loadArt(c); } catch { return note("그 표지는 아직 없어요"); }
    prefs.set("cover", c);
    placePages();
    api.recovered();
    mark();
  });
}

const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const note = (t) => { if (status) status.textContent = t; };
// One row of the menu: the label in its own column, everything else lined up in the column beside it.
function row(label, kids, cls = "") {
  const r = make("div", "lrow " + cls), v = make("div", "lvals");
  v.append(...kids); r.append(make("span", "llabel", label), v);
  return r;
}
function mark() { markLook(); }
export function markLook() {
  const panel = document;
  for (const b of panel.querySelectorAll("[data-cover]")) b.classList.toggle("on", b.dataset.cover === book.color);
  for (const b of panel.querySelectorAll("[data-rule]")) b.classList.toggle("on", b.dataset.rule === prefs.get("rule", "dots"));
  for (const b of panel.querySelectorAll("[data-hand]")) b.classList.toggle("on", b.dataset.hand === prefs.get("hand", "Mansalva"));
}

export async function coverButtons() {
  return (await covers()).map((c) => { const b = make("button", "swatch"); b.dataset.cover = c; b.title = c; b.style.background = COVERS[c]; b.onclick = () => setCover(c); return b; });
}
export function fontButtons(rebuild) {
  const list = FONTS.map((f) => [...f]);
  if (own) list.unshift([OWN, "내 글꼴"]);
  const out = list.map(([f, label]) => { const b = make("button", "lopt", label); b.dataset.hand = f; b.style.fontFamily = `"${f}", "Nanum Pen Script"`;
    b.onclick = () => { prefs.set("hand", f); applyLook(); mark(); }; return b; });
  const add = make("button", "lopt ladd", own ? "내 글꼴 바꾸기" : "내 글꼴 추가");
  add.onclick = () => pickFont(rebuild);
  return [...out, add];
}

async function build() {
  const cs = await coverButtons();
  const rs = RULES.map((r) => { const b = make("button", "lopt", { dots: "점", lines: "줄", grid: "모눈", plain: "무지" }[r]); b.dataset.rule = r; b.onclick = () => { prefs.set("rule", r); applyLook(); mark(); }; return b; });
  const fs = fontButtons(build);
  const nm = make("input", "lname"); nm.maxLength = 28; nm.placeholder = "little wins"; nm.value = prefs.get("name", "");
  nm.onchange = () => { prefs.set("name", nm.value.trim()); api.renamed(); };
  const a = api.account(), acct = [];
  if (a.user) { const out = make("button", "lopt", "로그아웃"); out.onclick = async () => { await api.signOut(); build(); }; acct.push(make("span", null, a.user.email || "로그인됨"), out); }
  else { const inn = make("button", "lopt lyes", "Google로 로그인"); inn.onclick = async () => { await api.signIn(); if (!panel.hidden) build(); }; acct.push(inn); }
  const keep = [make("button", "lopt", "백업"), make("button", "lopt", "복원")];
  keep[0].onclick = () => api.backup(note);
  keep[1].onclick = () => api.restore(note);
  const clear = make("button", "lopt", "모두 지우기"); keep.push(clear);
  clear.onclick = () => {                               // asked on the page itself, and only done on a plain yes
    const n = api.count();
    if (!n) return note("지울 기록이 없어요");
    const yes = make("button", "lopt lyes", "네, 지울게요"), no = make("button", "lopt lyes", "아니요");
    status.replaceChildren(make("span", "lask", `일기와 사진을 모두 지울까요? ${api.kept()}`), yes, no);
    no.onclick = () => note(api.where());
    yes.onclick = async () => { note("지우는 중"); note(await api.clearAll()); };
  };
  status = make("div", "lstatus", api.where());
  panel.replaceChildren(row("이름", [nm]), row("표지", cs, "mid"), row("속지", rs), row("글씨", fs, "fonts"),
                        row("계정", acct, "sect"), row("기록", keep, "first"), status, make("div", "lver", VERSION));
  mark();
}

export async function openLook() {
  if (ui.modal || book.state !== "open" || !panel.hidden) return;
  await build();
  const R = book.meta.open.rightPage;                   // sits on the right page, under the Aa
  panel.style.right = ((1 - R.x - R.w) * 100 + 1.6).toFixed(2) + "%";
  panel.style.top = (R.y * 100 + 7).toFixed(2) + "%";
  panel.hidden = false;
}
export function closeLook() { panel.hidden = true; }
export const lookOpen = () => !panel.hidden;

export function initLook(a) {
  api = a;
  applyLook();
  loadOwn();
  flat.addEventListener("lwa-press", (e) => {
    const t = e.detail.target;
    if (t instanceof Element && t.closest(".aa")) openLook(); else closeLook();
  });
  flat.addEventListener("contextmenu", (e) => {
    if (e.target.closest?.("textarea, input")) return;
    e.preventDefault();
    if (e.pointerType && e.pointerType !== "mouse") return;
    if (panel.hidden) openLook(); else closeLook();
  });
  addEventListener("pointerdown", (e) => { if (!panel.hidden && !e.target.closest?.("#flat")) closeLook(); }, true);
}
