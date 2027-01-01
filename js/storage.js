// Where the diary lives: IndexedDB in this browser. Two kinds of row:
//   day        { id: "day-YYYY-MM-DD", kind: "day", day, texts: [{ line, t }], strokes }
//   screenshot { id, kind, day, createdAt, text, image, width, height, x, y, w, blob }   a photo, taped to its day
const newId = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

// A picture is kept as it came when it is small enough, or redrawn at most 2600 px on its long side.
export async function toPng(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 2600 / Math.max(bmp.width, bmp.height));
  if (k === 1 && /^image\/(png|jpeg|webp)$/.test(blob.type) && blob.size < 2e6) {
    const same = { png: blob.slice(0, blob.size, blob.type), width: bmp.width, height: bmp.height };
    bmp.close?.();
    return same;
  }
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const png = await new Promise((r) => c.toBlob(r, "image/webp", 0.9));
  if (!png) throw new Error("그 사진을 읽을 수 없어요");
  return { png, width: c.width, height: c.height };
}

function fresh(kind, text, size, strokes) {
  return { id: newId(), createdAt: new Date().toISOString(), kind, text: text || "", image: null,
           ...(size ? { width: size.width, height: size.height } : {}), ...(strokes ? { strokes } : {}) };
}
const byDate = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

// ---------------------------------------------------------------- this browser
export function browserStorage() {
  const urls = new Map(), blobs = new Map();          // id -> blob: URL, id -> the picture itself
  let memory = null;                                  // used only if IndexedDB is refused
  const open = () => new Promise((ok, bad) => {
    const r = indexedDB.open("little-wins-artifact", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("wins", { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
  let dbp = null;
  const tx = async (mode, fn) => {
    if (memory) return fn(null)?.result;
    try { dbp ||= open(); const db = await dbp;
      return await new Promise((ok, bad) => {
        const t = db.transaction("wins", mode), req = fn(t.objectStore("wins"));
        t.oncomplete = () => ok(req?.result); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error);
      });
    } catch (e) { memory = new Map(); self.dispatchEvent(new CustomEvent("lwa-storage-lost")); return fn(null)?.result; }
  };
  const strip = ({ blob, ...w }) => w;
  return {
    kind: "browser",
    get temporary() { return !!memory; },
    async list() {
      const rows = (await tx("readonly", (s) => (s ? s.getAll() : { result: [...memory.values()] }))) || [];
      rows.forEach((r) => { if (r.blob) blobs.set(r.id, r.blob); if (r.blob && !urls.has(r.id)) urls.set(r.id, URL.createObjectURL(r.blob)); });
      return rows.map(strip).sort(byDate);
    },
    async add({ kind, text, blob, createdAt, strokes, ...more }) {
      const size = blob ? await toPng(blob) : null;
      const w = Object.assign(fresh(kind, text, size, strokes), more);
      if (createdAt) w.createdAt = createdAt;
      if (size) { w.image = w.id + ".png"; blobs.set(w.id, size.png); urls.set(w.id, URL.createObjectURL(size.png)); }
      const row = { ...w, blob: size ? size.png : null };
      await tx("readwrite", (s) => (s ? s.put(row) : memory.set(w.id, row)));
      return w;
    },
    async put(row) { await tx("readwrite", (s) => (s ? s.put(row) : memory.set(row.id, row))); },   // a day: its writing and its ink
    async update(w, patch) {
      Object.assign(w, patch);
      const b = await this.blob(w);
      const row = { ...w, blob: b };
      await tx("readwrite", (s) => (s ? s.put(row) : memory.set(w.id, row)));
      return w;
    },
    async remove(w) { await tx("readwrite", (s) => (s ? s.delete(w.id) : memory.delete(w.id))); blobs.delete(w.id); },
    async url(w) { return urls.get(w.id) || null; },
    async blob(w) { return blobs.get(w.id) || (urls.has(w.id) ? (await fetch(urls.get(w.id))).blob() : null); },
    // Some browsers will not show a blob: link inside an embedded page; the same picture as a data: link still shows.
    async plain(w) {
      const b = blobs.get(w.id);
      if (!b) return null;
      return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => bad(r.error); r.readAsDataURL(b); });
    },
  };
}

