// The two things offered beside the shut book: put the diary on the home screen, and keep it in an account.
import { $ } from "./util.js";
import { onAccount, signIn } from "./sync.js";
import { say } from "./ink.js";

let ask = null;
const go = $("aInstall"), acc = $("aAccount");
export const standalone = () => matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true;
const show = () => { go.hidden = standalone(); };
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e; show(); });
addEventListener("appinstalled", () => { ask = null; go.hidden = true; say("설치했어요. 홈 화면에서 열어 주세요", 5000); });
go.addEventListener("click", async () => {
  if (!ask) return say("브라우저 메뉴(⋮)에서 ‘앱 설치’나 ‘홈 화면에 추가’를 눌러 주세요", 6000);
  const e = ask; ask = null; e.prompt(); await e.userChoice.catch(() => {});
});
export const words = (a) => (a.state === "off" ? a.why || "이 기기에만 저장되고 있어요" : a.state === "saved" ? "계정에 모두 저장됐어요" : a.state === "busy" ? "계정에 저장하는 중이에요" : a.state === "offline" ? "인터넷이 연결되면 계정에 저장해요" : a.why);
acc.addEventListener("click", () => { if (acc.dataset.state === "off") signIn(); else say(acc.title, 4000); });
let old = "";
export function initInstall() {
  show();
  onAccount((a) => {
    acc.dataset.state = a.state; acc.title = words(a);
    acc.querySelector("span").textContent = a.state === "off" ? "Google로 로그인" : { saved: "저장됨", busy: "저장 중", offline: "오프라인", error: "저장 대기" }[a.state];
    if (a.why && a.why !== old) say(a.why, 6000); old = a.why;
  });
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    const sw = navigator.serviceWorker, had = !!sw.controller;
    sw.register("sw.js", { updateViaCache: "none" }).then((r) => document.addEventListener("visibilitychange", () => { if (!document.hidden) r.update().catch(() => {}); })).catch(() => {});
    // A new version is taken up at once while the book is shut; an open book is left alone until next time.
    sw.addEventListener("controllerchange", () => { if (had && document.body.classList.contains("is-shut")) location.reload(); });
  }
}
