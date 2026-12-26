// ゲーム工房（Issue #38）の Service Worker。外側のファイルを取っておき、配ったサイトにつながらなくても起動できるようにする。
// 取っておくのは同じ住所の下の FILES だけ。Anthropic の API への送信（ほかの住所）には手を出さない。
// 出すのは取り置きを先に（つながらない所でもすぐ開く）。裏で新しいものを取り、次に開いたときから使う。
// FILES や中身を変えたら VERSION を上げる（古い取り置きを消して、新しいものを取り直す）。
"use strict";
const VERSION = "crypto_lab_game-v67";   // core.js の APP_VERSION と同じにする
const FILES = ["./", "index.html", "claude_models.js", "core.js", "quiz.js", "base_game.js", "samples.js", "meta.js", "qr.js", "app.js", "style.css", "manifest.webmanifest", "icon.svg", "icon-maskable.svg"];

self.addEventListener("install", (e) => {
  // 取り置きに入れるファイルは、HTTP の取り置きを通さずにネットから取る（#88。古い中身のまま新しい版の取り置きができるのを防ぐ）
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("crypto_lab_game-") && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 同じ住所の GET だけ: 取り置きがあればそれを出し、裏で取り直す。無ければネット、つながらなければ index.html。
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // 「最新か確かめる」（#44 の返事）の読み出しは取り置きを通さず、そのままネットへ（取り置きにも入れない）
  if (url.searchParams.has("fresh")) return;
  e.respondWith(
    caches.open(VERSION).then((c) =>
      c.match(req, { ignoreSearch: true }).then((hit) => {
        const fresh = fetch(req)
          .then((res) => { if (res.ok) c.put(req, res.clone()); return res; })
          .catch(() => hit || c.match("index.html"));
        if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
        return fresh;
      })
    )
  );
});
