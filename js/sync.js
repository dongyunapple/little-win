// The diary's second home: the person's own account, so nothing is lost with a browser, and every device shows the same pages.
// Everything is kept on this device first. A small book of notes says what has changed here and not gone up yet.
//   users/{uid}/diary/{id}        a day (its words and ink, zipped) or a photo's place and note; or that it is gone
//   users/{uid}/diaryPhotos/{id}  the picture itself
import { prefs, wait } from "./util.js";

const CONFIG = { apiKey: "AIzaSyDK9C0bWFtad9qjLKG2yuotyGVGlHymWcw", authDomain: "habits-bba5a.firebaseapp.com", projectId: "habits-bba5a",
                 messagingSenderId: "854342319857", appId: "1:854342319857:web:948be3f11eecccd19c3350" };
const SDK = "https://www.gstatic.com/firebasejs/10.14.1/firebase-";
const DEV = prefs.get("device", null) || Math.random().toString(36).slice(2, 10); prefs.set("device", DEV);

let api = null, sdk = null, loading = null, user = null, stop = null, timer = 0, pushing = false, again = false, state = "off", why = "", lost = null;
const notes = new Map();                                  // id -> { id, u: when it last changed, dirty, gone, up: its picture is up there }
const watchers = new Set();
export const account = () => ({ state, user, why, waiting: [...notes.values()].filter((n) => n.dirty).length });
export const onAccount = (f) => { watchers.add(f); f(account()); };
function tell(s, w = "") { state = s; why = w; for (const f of watchers) f(account()); }

// ---------------------------------------------------------------- the book of notes
const book = new Promise((ok, bad) => { const r = indexedDB.open("little-wins-sync", 1); r.onupgradeneeded = () => r.result.createObjectStore("notes", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
const keep = async (n) => { notes.set(n.id, n); try { (await book).transaction("notes", "readwrite").objectStore("notes").put(n); } catch { /* looked over again at the next start */ } };
async function readNotes() {
  try { const db = await book; for (const n of await new Promise((ok, bad) => { const q = db.transaction("notes").objectStore("notes").getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); })) if (!notes.has(n.id)) notes.set(n.id, n); } catch { /* none */ }
}
let last = 0;
const now = () => (last = Math.max(Date.now(), last + 1));
export function touched(id, gone = false) { keep({ ...notes.get(id), id, u: now(), dirty: true, gone }); if (user) { soon(); tell(state === "error" ? "error" : "busy", why); } }
export async function forgetNotes() {                     // signed out and emptied: this device starts afresh
  notes.clear(); prefs.set("syncUid", null); prefs.set("syncAt", 0);
  try { (await book).transaction("notes", "readwrite").objectStore("notes").clear(); } catch { /* fine */ }
}

// ---------------------------------------------------------------- signing in
function load() {
  return (loading ||= Promise.all(["app", "auth", "firestore"].map((n) => import(SDK + n + ".js"))).then(([A, U, F]) => {
    const app = A.initializeApp(CONFIG, "diary");          // its own name: signing out here leaves the habit tracker signed in
    return (sdk = { U, F, auth: U.getAuth(app), db: F.getFirestore(app) });
  }).catch((e) => { loading = null; throw e; }));
}
export async function signIn() {
  if (!sdk) { tell("busy"); try { await load(); } catch { tell("off", "인터넷 연결을 확인해 주세요"); return; } watch(); }
  try { const p = new sdk.U.GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" }); await sdk.U.signInWithPopup(sdk.auth, p); }
  catch (e) {
    const c = e?.code || "";
    tell("off", /popup-closed|cancelled/.test(c) ? "" : /popup-blocked/.test(c) ? "팝업이 막혔어요. 한 번 더 눌러 주세요" : /unauthorized-domain/.test(c) ? "이 주소는 아직 로그인이 허용되지 않았어요" : /network/.test(c) ? "인터넷 연결을 확인해 주세요" : "로그인하지 못했어요 (" + (c || e.message) + ")");
  }
}
export async function signOut() { await sdk?.U.signOut(sdk.auth); }

let watching = false;
function watch() {
  if (watching) return; watching = true;
  sdk.U.onAuthStateChanged(sdk.auth, async (u) => {
    stop?.(); stop = null; user = null;
    if (!u) return tell("off", why);
    const was = prefs.get("syncUid", null);
    if (was && was !== u.uid) { await signOut(); return tell("off", "이 기기에는 다른 계정의 일기가 있어요. Aa → 모두 지우기를 한 뒤 로그인해 주세요"); }
    if (!was) { prefs.set("syncUid", u.uid); prefs.set("syncAt", 0); }
    user = u; tell("busy");
    for (const id of api.ids()) if (!notes.has(id)) await keep({ id, u: now(), dirty: true, gone: false });   // written before there was an account
    listen(); soon(0);
  });
}

// ---------------------------------------------------------------- coming down
const zip = async (t) => new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
const unzip = (b) => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
const ref = (where, id) => sdk.F.doc(sdk.db, "users", user.uid, where, id);
let line = Promise.resolve();
function listen() {
  const { F, db } = sdk, mine = user, from = Math.max(0, prefs.get("syncAt", 0) - 60000);
  let first = true;
  stop = F.onSnapshot(F.query(F.collection(db, "users", user.uid, "diary"), F.where("at", ">", F.Timestamp.fromMillis(from))), (snap) => {
    const docs = snap.docChanges().filter((c) => c.type !== "removed" && !c.doc.metadata.hasPendingWrites).map((c) => [c.doc.id, c.doc.data()]);
    docs.sort((a, b) => (a[1].at?.toMillis() || 0) - (b[1].at?.toMillis() || 0));
    const opening = first; first = false;
    line = line.then(async () => {
      for (const [id, d] of docs) { if (user !== mine) return; await arrive(id, d); prefs.set("syncAt", Math.max(prefs.get("syncAt", 0), d.at?.toMillis() || 0)); }
      if (docs.length) api.changed(opening);
      if (user === mine) settle();
    }).catch((e) => { if (user === mine) trouble(e); });
  }, (e) => { if (user === mine) trouble(e); });
}
async function arrive(id, d) {
  const n = notes.get(id);
  if (d.dev === DEV && n) return;                          // our own, coming back
  if (n && n.u === d.u) return;
  if (d.kind === "day") {
    const body = d.gone ? null : JSON.parse(await unzip(d.gz.toUint8Array()));
    if (n?.dirty) {                                        // written on both: keep everything from both
      if (body) { await api.day(d.day, body, true); await keep({ id, u: now(), dirty: true, gone: false }); soon(); }
      return;
    }
    await api.day(d.day, body, false);
  } else {
    if (n?.dirty && n.u > d.u) return;
    let blob = null;
    if (!d.gone && !api.has(id)) { const s = await sdk.F.getDoc(ref("diaryPhotos", id)); if (!s.exists()) return; const p = s.data(); blob = new Blob([p.b.toUint8Array()], { type: p.type }); }
    await api.photo(id, d.gone ? null : JSON.parse(d.m), blob);
  }
  await keep({ id, u: d.u, dirty: false, gone: !!d.gone, up: d.kind === "photo" && !d.gone });
}

// ---------------------------------------------------------------- going up
let due = Infinity;
function soon(ms = 3000) {                                // the earliest wish counts, so steady writing or news from elsewhere never puts it off
  const at = performance.now() + ms;
  if (at >= due) return;
  clearTimeout(timer); due = at; timer = setTimeout(() => { due = Infinity; push(); }, ms);
}
async function shrink(blob) {                              // a document holds less than 1 MB
  if (blob.size < 500e3) return blob;
  const bmp = await createImageBitmap(blob);
  for (let side = 1800, q = 0.84; ; side *= 0.85, q -= 0.05) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise((r) => c.toBlob(r, "image/webp", Math.max(0.5, q)));
    if (b && b.size < 700e3) { bmp.close?.(); return b; }
    if (side < 300) throw new Error("사진이 너무 커요");
  }
}
async function push() {
  if (!user) return;
  if (pushing) { again = true; return; }
  if (!navigator.onLine) return tell("offline");
  pushing = true; const mine = user, { F } = sdk;
  try {
    for (const n of [...notes.values()].filter((x) => x.dirty)) {
      if (user !== mine) return;
      const base = { u: n.u, dev: DEV, at: F.serverTimestamp(), gone: !!n.gone };
      if (n.id.startsWith("day-")) {
        const r = api.row(n.id), body = n.gone || !r ? null : { texts: r.texts, strokes: r.strokes };
        await F.setDoc(ref("diary", n.id), { ...base, kind: "day", day: n.id.slice(4), gone: !body, ...(body ? { gz: F.Bytes.fromUint8Array(await zip(JSON.stringify(body))) } : {}) });
      } else {
        const r = api.row(n.id);
        if (n.gone || !r) { await F.setDoc(ref("diary", n.id), { ...base, kind: "photo", gone: true }); await F.deleteDoc(ref("diaryPhotos", n.id)); }
        else {
          if (!n.up) {
            const b = await api.blob(r); if (!b) continue;
            const s = await shrink(b);
            await F.setDoc(ref("diaryPhotos", n.id), { type: s.type || "image/png", b: F.Bytes.fromUint8Array(new Uint8Array(await s.arrayBuffer())) });
            await keep({ ...notes.get(n.id), up: true });
          }
          const { blob, ...m } = r; await F.setDoc(ref("diary", n.id), { ...base, kind: "photo", m: JSON.stringify(m) });
        }
      }
      const cur = notes.get(n.id); if (cur && cur.u === n.u) await keep({ ...cur, dirty: false });
    }
    settle();
  } catch (e) { if (user === mine) trouble(e); }
  finally { pushing = false; if (again) { again = false; soon(300); } }
}
function settle() { const left = [...notes.values()].some((n) => n.dirty); tell(left ? "busy" : "saved"); if (left && !pushing) soon(); }
function trouble(e) {
  const c = e?.code || "";
  tell(navigator.onLine ? "error" : "offline", /permission/.test(c) ? "계정 저장소를 열 수 없어요" : /resource-exhausted/.test(c) ? "오늘 저장 한도를 다 썼어요. 내일 다시 올릴게요" : "잠시 뒤 다시 올릴게요");
  clearTimeout(lost); lost = setTimeout(() => { if (user) { stop?.(); listen(); soon(0); } }, /exhausted|permission/.test(c) ? 600000 : 20000);
}
addEventListener("online", () => { if (user) soon(0); else if (prefs.get("syncUid", null)) begin(); });
addEventListener("offline", () => { if (user) tell("offline"); });
document.addEventListener("visibilitychange", () => { if (user && document.hidden) soon(0); });
async function begin() { try { await load(); watch(); } catch { if (prefs.get("syncUid", null)) tell("offline"); await wait(0); } }
export async function initSync(a) { api = a; await readNotes(); begin(); }
