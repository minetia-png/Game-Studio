// ゲーム工房のサンプルのゲーム（Issue #90）。土台のゲームの「🤖 AI に作ってもらう」のジャンルごとに、はじめから入れておく 1 枚の HTML。
// AI には、このサンプルの「書き換える所だけ」を返してもらう（core.js の SYSTEM_SAMPLE・applyEdits）。HTML を全部書かせないので早い。
// 作り: 共通の部品（奥行きのある道・絵文字の立て札・Web Audio の音・タップ・手ごたえ〔揺れ・ヒットストップ・粒・浮かぶ文字。#104〕）
// ＋ 6 つの型（走る・よける・うつ・タイミング・たたかい・おぼえる）＋ ジャンルごとの設定（CFG）。
// 操作は画面の左・まん中・右をタップ（PC は ← → ・スペース・1 2 3、M で音を消す）。走る（run）だけは、左右が 1 列ずつ動く・まん中が跳ぶ（game.press）。
// この中身では ` と ${ と、= や < や > を 5 つ以上つなげた行を使わない（String.raw の囲みと、書き換えの組の区切りに当たるため）。
// ブラウザでは window.CL_GAME_SAMPLES に、Node（テスト）では module.exports に出す。
(function (root) {
  "use strict";

  const PAGE = String.raw`<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>@@TITLE@@</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #111; touch-action: manipulation; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
  canvas { display: block; position: fixed; left: 0; top: 0; width: 100%; height: 100%; cursor: pointer; touch-action: manipulation; }
  #err { position: fixed; left: 8px; right: 8px; bottom: 8px; padding: 8px 10px; border-radius: 8px; background: #fdecea; color: #8a1c12; font: 13px/1.5 system-ui, sans-serif; white-space: pre-wrap; display: none; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<div id="err"></div>
<script>
"use strict";
// ---- 設定（ここの値を変えると、題名・見た目・音・手ごたえが変わる） ----
@@CFG@@

// ---- 共通の部品（奥行きのある道・絵文字の立て札・音・タップ） ----
var cv = document.getElementById("c"), g = cv.getContext("2d");
var W = 0, H = 0, DPR = 1;
var HOR = 0.36, FAR = 12, HZ = 0.6, LX = [-1, 0, 1];   // 地平線の高さ・いちばん奥・自分のいる奥行き・3 つの列の横の位置
var state = "title", score = 0, timeLeft = 0, T = 0, dist = 0, lane = 1, won = false, endMsg = "", endAt = 0, last = 0;

function showErr(e) { var d = document.getElementById("err"); d.style.display = "block"; d.textContent = "エラー: " + String((e && e.message) || e); }
function safe(f) { try { f(); } catch (e) { showErr(e); } }
function rnd(n) { return Math.floor(Math.random() * n); }
function pick(a) { return a[rnd(a.length)]; }
function unit() { return Math.max(14, Math.min(W, H) / 22); }
function hearts(n) { var s = ""; for (var i = 0; i < n; i++) s += "❤"; return s; }
function fit() {   // 毎こま大きさを見る（iPhone では読み込み直後に 0 のことがある）
  var w = window.innerWidth || document.documentElement.clientWidth || 0;
  var h = window.innerHeight || document.documentElement.clientHeight || 0;
  if (w === W && h === H) return;
  W = w; H = h; DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
}
// 透視投影: x は横（-1.5〜1.5 が道）、y は高さ、z は奥行き（0 が手前）。奥ほど小さく、地平線へ寄る
function proj(x, y, z) {
  var k = 1 / (1 + Math.max(-0.5, z) * 0.9), road = Math.min(W * 0.3, H * 0.34);
  return { x: W / 2 + x * road * k, y: H * HOR + H * (0.92 - HOR) * k - y * road * k, k: k };
}
function sprite(ch, x, y, z, size) {   // 絵文字を立て札のように立てる。足もとに影
  if (!ch) return;
  var p = proj(x, y, z), q = proj(x, 0, z), s = size * p.k * unit() / 20;
  if (s < 3) return;
  g.fillStyle = "rgba(0,0,0,0.28)"; g.beginPath(); g.ellipse(q.x, q.y, s * 0.42, s * 0.13, 0, 0, 6.3); g.fill();
  g.fillStyle = "#000"; g.font = s + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.fillText(ch, p.x, p.y);
}
function drawAll(items) {   // 奥から手前の順に描く
  items.sort(function (a, b) { return b.z - a.z; });
  for (var i = 0; i < items.length; i++) sprite(items[i].ch, items[i].x, items[i].y, items[i].z, items[i].size);
}
function fitSize(s, size, maxW) {
  maxW = maxW || W * 0.92;
  g.font = "bold " + size + "px system-ui, sans-serif";
  var w = g.measureText(s).width;
  return w > maxW ? size * maxW / w : size;
}
function text(s, x, y, size, color, align) {
  g.font = "bold " + size + "px system-ui, sans-serif"; g.textAlign = align || "center"; g.textBaseline = "middle";
  g.lineJoin = "round"; g.lineWidth = Math.max(2, size / 6); g.strokeStyle = "rgba(0,0,0,0.55)"; g.strokeText(s, x, y);
  g.fillStyle = color || "#fff"; g.fillText(s, x, y);
}
function bar(x, y, w, h, frac, color) {
  g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(x - 2, y - 2, w + 4, h + 4);
  g.fillStyle = color; g.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
}
function quad(a, b, c, d) { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.closePath(); g.fill(); }
function drawWorld(scroll) {   // 空・遠くの山・地面・奥へのびる道（ふちの縞）・流れる横線・道ばたの立て札・地平線のもや
  var hy = H * HOR, i;
  var sky = g.createLinearGradient(0, 0, 0, hy);
  sky.addColorStop(0, CFG.sky[0]); sky.addColorStop(1, CFG.sky[1]);
  g.fillStyle = sky; g.fillRect(0, 0, W, hy + 1);
  g.fillStyle = CFG.ground; g.globalAlpha = 0.55; g.beginPath(); g.moveTo(0, hy);   // 遠くの山（道より遅く流れて奥行きが出る）
  for (i = 0; i <= 12; i++) { var x = i * W / 12, s = i + scroll * 0.02; g.lineTo(x, hy - H * (0.03 + 0.025 * (Math.sin(s * 1.7) + Math.sin(s * 0.6 + 1)))); }
  g.lineTo(W, hy); g.closePath(); g.fill(); g.globalAlpha = 1;
  g.fillStyle = CFG.ground; g.fillRect(0, hy, W, H);
  var whole = Math.floor(scroll), part = scroll - whole;
  for (i = 16; i >= 0; i--) {   // 奥から手前へ 1 区切りずつ。ふちは 2 色の縞にして、走っている速さを見せる
    var z0 = Math.max(-0.4, (i - part) * 0.8), z1 = (i + 1 - part) * 0.8;
    g.fillStyle = CFG.road; quad(proj(-1.5, 0, z0), proj(1.5, 0, z0), proj(1.5, 0, z1), proj(-1.5, 0, z1));
    g.fillStyle = (i + whole) % 2 ? CFG.line : "rgba(0,0,0,0.35)";
    quad(proj(-1.62, 0, z0), proj(-1.5, 0, z0), proj(-1.5, 0, z1), proj(-1.62, 0, z1));
    quad(proj(1.5, 0, z0), proj(1.62, 0, z0), proj(1.62, 0, z1), proj(1.5, 0, z1));
  }
  g.fillStyle = CFG.road; quad(proj(-1.5, 0, 12.7), proj(1.5, 0, 12.7), proj(1.5, 0, 60), proj(-1.5, 0, 60));   // 区切りより奥
  g.strokeStyle = CFG.line;
  for (i = 16; i >= 1; i--) {
    var z = (i - part) * 0.8, l = proj(-1.5, 0, z), r = proj(1.5, 0, z);
    g.globalAlpha = Math.min(1, 0.5 * l.k + 0.05); g.lineWidth = Math.max(1, 3 * l.k);
    g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(r.x, r.y); g.stroke();
    g.globalAlpha = 1;
    if ((i + whole) % 3 === 0) { sprite(CFG.side, -2.1, 0, z, 90); sprite(CFG.side, 2.1, 0, z, 90); }
  }
  var fog = g.createLinearGradient(0, hy - H * 0.02, 0, hy + H * 0.1);   // 地平線のもや（遠くがかすむ）
  fog.addColorStop(0, CFG.sky[1]); fog.addColorStop(1, "rgba(0,0,0,0)");
  g.globalAlpha = 0.6; g.fillStyle = fog; g.fillRect(0, hy - H * 0.02, W, H * 0.12); g.globalAlpha = 1;
}

// 手ごたえ（どの型も使う）: 当たったら画面が揺れて一瞬止まり、赤く光って粒が飛ぶ。取ったら粒と「+1」が浮かぶ
var fx = [], pops = [], shakeT = 0, shakeA = 0, stopT = 0, flashT = 0, flashC = "#fff";
function burst(x, y, z, color, n) {   // 3D の場所から、画面の上で粒を飛ばす
  var p = proj(x, y, z), u = unit() * p.k * 1.4;
  for (var i = 0; i < n; i++) {
    var a = Math.random() * 6.3, v = (0.5 + Math.random()) * u * 9;
    fx.push({ x: p.x, y: p.y - u, vx: Math.cos(a) * v, vy: Math.sin(a) * v - u * 6, t: 0.5 + Math.random() * 0.3, c: color, s: u * (0.25 + Math.random() * 0.3) });
  }
}
function pop(label, x, y, z, color) { var p = proj(x, y, z); pops.push({ s: label, x: p.x, y: p.y - unit() * 2.5 * p.k, t: 0.8, c: color || "#ffe27a" }); }
function quake(a, t) { shakeA = Math.max(shakeA, a); shakeT = Math.max(shakeT, t); }
function flashOn(c, t) { flashC = c; flashT = t; }
function gotIt(x, y, z, label) { burst(x, y, z, CFG.spark || "#ffe27a", 10); pop(label || "+1", x, y, z); sfx("good"); }
function ouch(x, y, z) { burst(x, y, z, "#ff6b5e", 14); quake(unit() * 0.9, 0.35); flashOn("rgba(255,40,40,0.35)", 0.25); stopT = 0.08; sfx("bad"); }
function stepFx(dt) {
  shakeT -= dt; flashT -= dt;
  for (var i = fx.length - 1; i >= 0; i--) { var f = fx[i]; f.t -= dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vy += unit() * 30 * dt; if (f.t <= 0) fx.splice(i, 1); }
  for (i = pops.length - 1; i >= 0; i--) { pops[i].t -= dt; pops[i].y -= unit() * 2.5 * dt; if (pops[i].t <= 0) pops.splice(i, 1); }
}
function drawFx() {
  for (var i = 0; i < fx.length; i++) { g.globalAlpha = Math.min(1, fx[i].t * 3); g.fillStyle = fx[i].c; g.fillRect(fx[i].x - fx[i].s / 2, fx[i].y - fx[i].s / 2, fx[i].s, fx[i].s); }
  g.globalAlpha = 1;
  for (i = 0; i < pops.length; i++) { g.globalAlpha = Math.min(1, pops[i].t * 2.5); text(pops[i].s, pops[i].x, pops[i].y, unit() * 1.1, pops[i].c); }
  g.globalAlpha = 1;
  if (flashT > 0) { g.fillStyle = flashC; g.fillRect(-50, -50, W + 100, H + 100); }
}

// 音: Web Audio でその場で作る（音のファイルは使わない）。指を離したときに鳴らし始める。右上の 🔊 か M で消す
var AC = null, out = null, muted = false, beat = 0, nextBeat = 0;
function unlock() {
  try {
    if (!AC) {
      var K = window.AudioContext || window.webkitAudioContext;
      if (!K) return;
      AC = new K(); out = AC.createGain(); out.gain.value = muted ? 0 : 0.5; out.connect(AC.destination);
    }
    if (AC.state === "suspended") { var p = AC.resume(); if (p && p.catch) p.catch(function () {}); }
  } catch (e) { /* 音なしで続ける */ }
}
function toggleMute() { muted = !muted; if (out) out.gain.value = muted ? 0 : 0.5; }
function tone(freq, dur, type, vol, slide, at) {
  if (!AC || muted || !(freq > 0)) return;
  try {
    var t = AC.currentTime + (at || 0), o = AC.createOscillator(), v = AC.createGain();
    o.type = type || "square"; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    v.gain.setValueAtTime(vol || 0.2, t); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(v); v.connect(out); o.start(t); o.stop(t + dur + 0.02);
  } catch (e) { /* 音なしで続ける */ }
}
function sfx(name) {
  if (name === "good") { tone(660, 0.08, "square", 0.18); tone(990, 0.12, "square", 0.18, 0, 0.08); }
  else if (name === "bad") tone(200, 0.3, "sawtooth", 0.3, 60);
  else if (name === "tap") tone(440, 0.05, "triangle", 0.2);
  else if (name === "shot") tone(900, 0.1, "square", 0.1, 200);
  else if (name === "jump") tone(280, 0.16, "square", 0.14, 760);
  else if (name === "land") tone(120, 0.06, "triangle", 0.18);
  else if (name === "win") [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.18, "square", 0.22, 0, i * 0.14); });
  else if (name === "lose") [392, 330, 262].forEach(function (f, i) { tone(f, 0.25, "triangle", 0.25, 0, i * 0.2); });
}
function bgm() {   // CFG.bgm の音（Hz。0 は休み）を CFG.bpm の速さでくり返す。4 つごとに低い音、裏で小さく刻む
  if (!AC || muted || AC.state !== "running") return;
  var step = 60 / CFG.bpm / 2;
  if (nextBeat < AC.currentTime) nextBeat = AC.currentTime + 0.05;
  while (nextBeat < AC.currentTime + 0.2) {
    var f = CFG.bgm[beat % CFG.bgm.length], at = nextBeat - AC.currentTime;
    tone(f, step * 0.9, "triangle", 0.1, 0, at);
    if (beat % 4 === 0) tone(f ? f / 4 : 55, step * 1.8, "sine", 0.18, 0, at);
    if (beat % 2 === 1) tone(6000, 0.03, "square", 0.03, 0, at);
    beat++; nextBeat += step;
  }
}

// 進み方: title（始めの画面）→ play → end。タップは「左・まん中・右」の 3 つの列で受ける
function begin() { state = "play"; score = 0; timeLeft = CFG.seconds; T = 0; dist = 0; lane = 1; beat = 0; fx = []; pops = []; stopT = 0; game.start(); sfx("tap"); }
function finish(win, msg) {
  if (state !== "play") return;
  state = "end"; won = win; endMsg = msg || ""; endAt = Date.now(); sfx(win ? "win" : "lose");
}
function press(i) {
  if (state === "title") { begin(); return; }
  if (state === "end") { if (Date.now() - endAt > 700) begin(); return; }
  if (game.press) { game.press(i); return; }
  lane = Math.max(0, Math.min(2, i)); game.tap(lane);
}
function onDown(px, py) {
  if (px > W - 56 && py < 56) { toggleMute(); return; }
  press(px < W / 3 ? 0 : px < W * 2 / 3 ? 1 : 2);
}
var lastDown = 0;
cv.addEventListener("pointerdown", function (e) { lastDown = Date.now(); safe(function () { onDown(e.clientX, e.clientY); }); });
cv.addEventListener("touchstart", function (e) {   // pointerdown が来ない端末のため
  if (Date.now() - lastDown < 500) return;
  lastDown = Date.now();
  var t = e.changedTouches[0];
  safe(function () { onDown(t.clientX, t.clientY); });
}, { passive: true });
window.addEventListener("pointerup", unlock);
window.addEventListener("touchend", unlock, { passive: true });
window.addEventListener("keydown", function (e) {
  var k = e.key;
  safe(function () {
    if (k === "m" || k === "M") toggleMute();
    else if (k === "ArrowLeft") press(game.press ? 0 : lane - 1);   // game.press がある型は、左・まん中・右の場所で受ける
    else if (k === "ArrowRight") press(game.press ? 2 : lane + 1);
    else if (k === " " || k === "Enter" || k === "ArrowUp") press(game.press ? 1 : lane);
    else if (k === "1" || k === "2" || k === "3") press(Number(k) - 1);
    else return;
    unlock(); e.preventDefault();
  });
});
function hud() {
  var u = unit(), i;
  if (state === "play") {
    text(CFG.scoreLabel + " " + score, 12, 24, u, "#fff", "left");
    text("⏱ " + Math.max(0, Math.ceil(timeLeft)), W / 2, 24, u, "#fff");
  } else {
    g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(0, 0, W, H);
    if (state === "title") {
      text(CFG.title, W / 2, H * 0.26, fitSize(CFG.title, u * 2.2), "#ffe27a");
      for (i = 0; i < CFG.how.length; i++) text(CFG.how[i], W / 2, H * 0.42 + i * u * 1.7, fitSize(CFG.how[i], u), "#fff");
      text("タップでスタート", W / 2, H * 0.8, u * 1.2, "#9be7ff");
    } else {
      var head = won ? CFG.winText : CFG.loseText, line = CFG.scoreLabel + " " + score + (endMsg ? " " + endMsg : "");
      text(head, W / 2, H * 0.3, fitSize(head, u * 2), won ? "#ffe27a" : "#ff9a8a");
      text(line, W / 2, H * 0.48, fitSize(line, u * 1.3), "#fff");
      text("タップでもう一度", W / 2, H * 0.8, u * 1.2, "#9be7ff");
    }
  }
  g.fillStyle = "#000"; g.font = (u * 1.3) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(muted ? "🔇" : "🔊", W - 28, 28);
}
function frame(ts) {
  requestAnimationFrame(frame);
  safe(function () {
    fit();
    if (!W || !H) return;
    var dt = Math.max(0, Math.min(0.05, (ts - last) / 1000 || 0)); last = ts;
    if (state === "play") {
      if (stopT > 0) stopT -= dt;   // 当たった瞬間は、ほんの少し止める（ヒットストップ）
      else { T += dt; timeLeft -= dt; game.update(dt); }
      bgm();
      if (state === "play" && timeLeft <= 0) game.timeUp();
    }
    stepFx(dt);
    var sx = 0, sy = 0;
    if (shakeT > 0) { sx = (Math.random() * 2 - 1) * shakeA * Math.min(1, shakeT * 4); sy = (Math.random() * 2 - 1) * shakeA * Math.min(1, shakeT * 4); } else shakeA = 0;
    g.setTransform(DPR, 0, 0, DPR, sx * DPR, sy * DPR);
    game.draw();
    drawFx();
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    hud();
  });
}

// ---- ゲームの決まり ----
@@GAME@@

// ---- 動かす ----
game.start();
requestAnimationFrame(frame);
</script>
</body>
</html>
`;

  // 5 つの型。どれも game = { start, tap(列), update(dt), timeUp, draw } を作る。
  const KINDS = {
    run: String.raw`// 走る・跳ぶ（Issue #104）: 左・右をタップで列を動き、まん中で跳ぶ。低い CFG.low は跳んでこえ、高い CFG.bad は列を変えてよける。
// CFG.good を続けて取るとコンボで点が増える（空中の列は跳んで取る）。当たると ❤ が減り、少しの間は無敵。時間まで走りきれば勝ち
var objs = [], lives = 0, spawnT = 0, heroX = 0, jy = 0, vy = 0, jumpBuf = 0, hurtT = 0, combo = 0, best = 0, row = 0;
function addRow() {   // 1 列ぶんの並び。どの並びにも、かならず通れる道を残す
  row++;
  var i, free = rnd(3);
  if (row % 7 === 0) { for (i = 0; i < 3; i++) objs.push({ lane: i, z: FAR, kind: "low", y: 0, ch: pick(CFG.low) }); return; }   // 3 列とも低い → 跳ぶしかない
  if (Math.random() < CFG.coinRate) {
    var l = rnd(3), air = Math.random() < 0.35;
    for (i = 0; i < 4; i++) objs.push({ lane: l, z: FAR + i * 0.9, kind: "coin", y: air ? 0.6 : 0.1, ch: pick(CFG.good) });
    return;
  }
  for (i = 0; i < 3; i++) if (i !== free && Math.random() < 0.6) {
    var low = Math.random() < CFG.lowRate;
    objs.push({ lane: i, z: FAR, kind: low ? "low" : "bad", y: 0, ch: pick(low ? CFG.low : CFG.bad) });
  }
}
function jump() { jumpBuf = 0; vy = CFG.jump; sfx("jump"); }
var game = {
  start: function () { objs = []; lives = CFG.lives; spawnT = 0.6; heroX = 0; jy = 0; vy = 0; jumpBuf = 0; hurtT = 0; combo = 0; best = 0; row = 0; },
  tap: function () {},
  press: function (i) {
    if (i === 0) lane = Math.max(0, lane - 1);
    else if (i === 2) lane = Math.min(2, lane + 1);
    else jumpBuf = 0.15;   // 着く少し前に押しても、着いたらすぐ跳ぶ（先行入力）
    if (i !== 1) sfx("tap");
  },
  update: function (dt) {
    var up = 1 + T / CFG.seconds * CFG.speedUp, sp = CFG.speed * up, i;   // だんだん速くなる
    dist += sp * dt;
    heroX += (LX[lane] - heroX) * Math.min(1, dt * 16);
    jumpBuf -= dt; hurtT -= dt; spawnT -= dt;
    if (jumpBuf > 0 && jy <= 0) jump();
    if (jy > 0 || vy > 0) {
      vy -= CFG.gravity * dt; jy += vy * dt;
      if (jy <= 0) { jy = 0; vy = 0; burst(heroX, 0, HZ, "rgba(255,255,255,0.7)", 5); sfx("land"); }
    }
    if (spawnT <= 0) { spawnT = CFG.spawnEvery / up; addRow(); }
    for (i = objs.length - 1; i >= 0; i--) {
      var o = objs[i];
      o.z -= sp * dt;
      if (o.lane === lane && Math.abs(o.z - HZ) < 0.35) {
        if (o.kind === "coin") {
          if (Math.abs(jy - o.y) > 0.45) continue;
          objs.splice(i, 1); combo++; best = Math.max(best, combo);
          var add = 1 + Math.floor(combo / 5); score += add;
          burst(LX[o.lane], o.y, o.z, CFG.spark, 8); pop("+" + add, LX[o.lane], o.y + 0.3, o.z);
          tone(520 * Math.pow(2, Math.min(combo, 12) / 12), 0.09, "square", 0.16);   // コンボが続くほど高い音
        } else if (o.kind === "low" && (o.ok || jy > 0.22)) {
          if (!o.ok) { o.ok = true; score++; pop("ジャンプ！", heroX, 0.9, HZ, "#9be7ff"); }
        } else {
          objs.splice(i, 1);
          if (hurtT > 0) continue;   // 当たったあとの少しの間は無敵
          lives--; combo = 0; hurtT = 1.2; ouch(heroX, 0.3, HZ);
          if (lives <= 0) { finish(false, "コンボ最高 " + best); return; }
        }
      } else if (o.z < -0.4) {
        if (o.kind === "coin") combo = 0;   // 取りのがすとコンボが切れる
        objs.splice(i, 1);
      }
    }
  },
  timeUp: function () { finish(true, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), sp = 1 + T / CFG.seconds * CFG.speedUp, i;
    if (state === "play") {   // 速さの線（速くなるほど濃い）
      g.strokeStyle = "#fff"; g.lineWidth = 2; g.globalAlpha = Math.min(0.35, (sp - 1) * 0.5);
      for (i = 0; i < 10; i++) {
        var a = i * 0.63 + 0.3, f = (T * 2.2 + i * 0.37) % 1, cx = W / 2, cy = H * HOR, r0 = Math.max(W, H) * (0.2 + f * 0.8);
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.6); g.lineTo(cx + Math.cos(a) * (r0 + u * 4), cy + Math.sin(a) * (r0 + u * 4) * 0.6); g.stroke();
      }
      g.globalAlpha = 1;
    }
    var items = objs.map(function (o) {
      return { ch: o.ch, x: LX[o.lane], y: o.kind === "coin" ? o.y + Math.sin(T * 6 + o.z) * 0.05 : 0, z: o.z, size: o.kind === "coin" ? 60 : o.kind === "low" ? 70 : 105 };
    });
    var bob = jy > 0 ? 0 : Math.abs(Math.sin(T * 12)) * 0.06;
    if (!(hurtT > 0 && Math.floor(hurtT * 14) % 2)) items.push({ ch: CFG.hero, x: heroX, y: jy + bob, z: HZ, size: jy > 0 ? 118 : 110 });
    drawAll(items);
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, 1 - timeLeft / CFG.seconds, CFG.line);   // ゴールまでの道のり
      if (combo >= 3) text(combo + " コンボ", W - 12, 24 + u * 2, u * (1 + Math.min(combo, 20) * 0.02), "#ffe27a", "right");
    }
  }
};`,

    dodge: String.raw`// よける・集める: タップした列へ動く。CFG.bad に当たると ❤ が減り、CFG.good を取ると点。時間まで残れば勝ち
var objs = [], lives = 0, spawnT = 0, heroX = 0, hurtT = 0;
var game = {
  start: function () { objs = []; lives = CFG.lives; spawnT = 0.5; heroX = 0; hurtT = 0; },
  tap: function (i) { sfx("tap"); },
  update: function (dt) {
    var up = 1 + T / CFG.seconds * CFG.speedUp, sp = CFG.speed * up;   // だんだん速くなる
    dist += sp * dt;
    heroX += (LX[lane] - heroX) * Math.min(1, dt * 14);
    hurtT -= dt; spawnT -= dt;
    if (spawnT <= 0) {
      spawnT = CFG.spawnEvery / up;
      var good = Math.random() < CFG.goodRate;
      objs.push({ lane: rnd(3), z: FAR, good: good, ch: pick(good ? CFG.good : CFG.bad) });
    }
    for (var i = objs.length - 1; i >= 0; i--) {
      var o = objs[i];
      o.z -= sp * dt;
      if (o.lane === lane && Math.abs(o.z - HZ) < 0.4) {
        objs.splice(i, 1);
        if (o.good) { score++; gotIt(LX[o.lane], 0.3, o.z); }
        else { lives--; hurtT = 0.6; ouch(heroX, 0.3, HZ); if (lives <= 0) { finish(false); return; } }
      } else if (o.z < -0.4) objs.splice(i, 1);
    }
  },
  timeUp: function () { finish(true); },
  draw: function () {
    drawWorld(dist / 0.8);
    var items = objs.map(function (o) { return { ch: o.ch, x: LX[o.lane], y: CFG.fall * o.z * o.z * 0.25, z: o.z, size: 80 }; });
    if (!(hurtT > 0 && Math.floor(hurtT * 16) % 2)) items.push({ ch: CFG.hero, x: heroX, y: Math.abs(Math.sin(T * 9)) * 0.08, z: HZ, size: 110 });
    drawAll(items);
    if (state === "play") text(hearts(lives), 12, 24 + unit() * 1.6, unit(), "#ff8a8a", "left");
  }
};`,

    shoot: String.raw`// うつ: タップした列へ動く。弾は自動で出る。CFG.foes を弾で消すと点。手前まで来られると ❤ が減る。時間まで守れば勝ち
var foes = [], shots = [], booms = [], lives = 0, spawnT = 0, fireT = 0, heroX = 0;
var game = {
  start: function () { foes = []; shots = []; booms = []; lives = CFG.lives; spawnT = 0.6; fireT = 0.2; heroX = 0; },
  tap: function (i) {},
  update: function (dt) {
    var up = 1 + T / CFG.seconds * CFG.speedUp, i, j;   // だんだん増えて速くなる
    dist += CFG.scroll * dt;
    heroX += (LX[lane] - heroX) * Math.min(1, dt * 14);
    fireT -= dt; spawnT -= dt;
    if (fireT <= 0) { fireT = CFG.fireEvery; shots.push({ lane: lane, z: HZ + 0.3 }); sfx("shot"); }
    if (spawnT <= 0) { spawnT = CFG.spawnEvery / up; foes.push({ lane: rnd(3), z: FAR, ch: pick(CFG.foes) }); }
    for (i = shots.length - 1; i >= 0; i--) {
      var s = shots[i], hit = -1;
      s.z += CFG.shotSpeed * dt;
      for (j = 0; j < foes.length; j++) {
        if (foes[j].lane === s.lane && foes[j].z <= s.z + 0.3 && (hit < 0 || foes[j].z < foes[hit].z)) hit = j;
      }
      if (hit >= 0) {
        booms.push({ lane: s.lane, z: foes[hit].z, t: 0.3 }); gotIt(LX[s.lane], 0.3, foes[hit].z);
        foes.splice(hit, 1); shots.splice(i, 1); score++;
      } else if (s.z > FAR) shots.splice(i, 1);
    }
    for (i = foes.length - 1; i >= 0; i--) {
      foes[i].z -= CFG.speed * up * dt;
      if (foes[i].z < HZ) {
        foes.splice(i, 1); lives--; ouch(heroX, 0.3, HZ);
        if (lives <= 0) { finish(false); return; }
      }
    }
    for (i = booms.length - 1; i >= 0; i--) { booms[i].t -= dt; if (booms[i].t <= 0) booms.splice(i, 1); }
  },
  timeUp: function () { finish(true); },
  draw: function () {
    drawWorld(dist / 0.8);
    var items = [{ ch: CFG.hero, x: heroX, y: 0, z: HZ, size: 110 }];
    foes.forEach(function (f) { items.push({ ch: f.ch, x: LX[f.lane], y: 0, z: f.z, size: 85 }); });
    shots.forEach(function (s) { items.push({ ch: CFG.shot, x: LX[s.lane], y: 0.25, z: s.z, size: 40 }); });
    booms.forEach(function (b) { items.push({ ch: "💥", x: LX[b.lane], y: 0.1, z: b.z, size: 95 }); });
    drawAll(items);
    if (state === "play") text(hearts(lives), 12, 24 + unit() * 1.6, unit(), "#ff8a8a", "left");
  }
};`,

    timing: String.raw`// タイミング: CFG.notes が 3 つの列を流れてくる。手前の輪に重なったときに、その列をタップすると点。時間までに CFG.need 点で勝ち
var notes = [], spawnT = 0, flash = [0, 0, 0], miss = 0;
var game = {
  start: function () { notes = []; spawnT = 0.8; flash = [0, 0, 0]; miss = 0; },
  tap: function (i) {
    var best = -1;
    for (var j = 0; j < notes.length; j++) {
      if (notes[j].lane === i && Math.abs(notes[j].z - HZ) < CFG.window && (best < 0 || notes[j].z < notes[best].z)) best = j;
    }
    if (best >= 0) { notes.splice(best, 1); score++; flash[i] = 0.25; gotIt(LX[i], 0.2, HZ); }
    else sfx("tap");
  },
  update: function (dt) {
    dist += CFG.scroll * dt; spawnT -= dt;
    if (spawnT <= 0) { spawnT = 60 / CFG.bpm * CFG.every; notes.push({ lane: rnd(3), z: FAR, ch: pick(CFG.notes) }); }
    for (var i = notes.length - 1; i >= 0; i--) {
      notes[i].z -= CFG.speed * dt;
      if (notes[i].z < HZ - CFG.window) { notes.splice(i, 1); miss++; tone(150, 0.12, "sawtooth", 0.12); }
    }
    for (var k = 0; k < 3; k++) flash[k] -= dt;
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）"); },
  draw: function () {
    drawWorld(dist / 0.8);
    for (var i = 0; i < 3; i++) {   // 手前の輪（ここに重なったらタップ）
      var p = proj(LX[i], 0, HZ), r = Math.min(W, H) * 0.09;
      g.beginPath(); g.ellipse(p.x, p.y, r, r * 0.36, 0, 0, 6.3);
      if (flash[i] > 0) { g.fillStyle = CFG.ring; g.globalAlpha = 0.7; g.fill(); g.globalAlpha = 1; }
      g.lineWidth = 4; g.strokeStyle = CFG.ring; g.stroke();
    }
    var items = notes.map(function (n) { return { ch: n.ch, x: LX[n.lane], y: 0, z: n.z, size: 85 }; });
    items.push({ ch: CFG.hero, x: 0, y: 0, z: -0.1, size: 80 });
    drawAll(items);
    if (state === "play") text("めあて " + CFG.need + "　ミス " + miss, 12, 24 + unit() * 1.6, unit() * 0.9, "#fff", "left");
  }
};`,

    duel: String.raw`// たたかい: 下の 3 つのボタン（CFG.moves）から 1 つ選ぶ。あいてを たおすたびに点、つぎは少し強い。時間までに CFG.need 体で勝ち
var foeHp = 0, foeMax = 1, myHp = 0, level = 0, wait = 0, foeTurn = false, shake = 0, hurt = 0, log = "";
function newFoe() { level++; foeMax = CFG.foeHp + (level - 1) * CFG.foeUp; foeHp = foeMax; }
var game = {
  start: function () { level = 0; newFoe(); myHp = CFG.myHp; wait = 0; foeTurn = false; shake = 0; hurt = 0; log = "どうする？"; },
  tap: function (i) {
    if (wait > 0) return;
    var m = CFG.moves[i];
    if (m.heal) { myHp = Math.min(CFG.myHp, myHp + m.heal); log = m.name + "！ +" + m.heal; sfx("good"); }
    else if (Math.random() < m.hit) {
      var d = m.min + rnd(m.max - m.min + 1);
      foeHp -= d; shake = 0.3; log = m.name + "！ " + d + " ダメージ"; sfx("shot");
      burst(0, 0.6, 1.6, "#fff", 12); pop("-" + d, 0, 1.2, 1.6, "#ffffff"); quake(unit() * 0.4, 0.15); stopT = 0.05;
    } else { log = m.name + "… はずれ！"; sfx("tap"); }
    wait = 0.6; foeTurn = true;
    if (foeHp <= 0) { score++; log = "たおした！ つぎの あいて"; sfx("good"); newFoe(); foeTurn = false; }
  },
  update: function (dt) {
    shake -= dt; hurt -= dt;
    if (wait <= 0) return;
    wait -= dt;
    if (wait <= 0 && foeTurn) {   // あいての番
      foeTurn = false; wait = 0.3;
      var d = CFG.foeMin + rnd(CFG.foeMax - CFG.foeMin + 1) + Math.floor((level - 1) / 2);
      myHp -= d; hurt = 0.3; log = "あいての こうげき！ " + d + " ダメージ"; quake(unit() * 0.8, 0.3); sfx("bad");
      if (myHp <= 0) finish(false);
    }
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）"); },
  draw: function () {
    drawWorld(T * 0.3);
    var u = unit(), ch = CFG.foes[(level - 1) % CFG.foes.length];
    sprite(ch, shake > 0 ? Math.sin(T * 60) * 0.12 : 0, 0.05 + Math.sin(T * 3) * 0.05, 1.6, 400);
    bar(W * 0.25, H * 0.12, W * 0.5, u * 0.6, foeHp / foeMax, "#ff6b5e");
    if (hurt > 0) { g.fillStyle = "rgba(255,0,0,0.25)"; g.fillRect(0, 0, W, H); }
    text(log, W / 2, H * 0.65, fitSize(log, u), "#fff");
    text(CFG.hero + " " + Math.max(0, myHp) + " / " + CFG.myHp, W / 2, H * 0.72, u, "#fff");
    bar(W * 0.25, H * 0.72 + u * 0.8, W * 0.5, u * 0.45, myHp / CFG.myHp, "#5ed17a");
    for (var i = 0; i < 3; i++) {
      var x = W * i / 3 + 6, y = H * 0.82, w = W / 3 - 12, h = H * 0.15, m = CFG.moves[i];
      g.globalAlpha = wait > 0 ? 0.5 : 1; g.fillStyle = CFG.button; g.fillRect(x, y, w, h); g.globalAlpha = 1;
      text(m.icon, x + w / 2, y + h * 0.36, Math.min(u * 1.5, h * 0.4), "#fff");
      text(m.name, x + w / 2, y + h * 0.76, fitSize(m.name, Math.min(u * 0.85, h * 0.3), w - 8), "#fff");
    }
  }
};`,

    memory: String.raw`// おぼえる: 3 つの CFG.pads が光る順をおぼえて、同じ順にタップ。そろうたびに点、順は 1 つずつ長くなる。まちがえると ❤ が減る
var seq = [], showI = 0, showT = 0, inI = -1, lives = 0, lit = -1, litT = 0;
var PAD_X = [-1.5, 0, 1.5], PAD_HZ = [262, 330, 392];
function grow() { seq.push(rnd(3)); showI = 0; showT = 0.9; inI = -1; }   // inI が -1 の間は、お手本を見せている
var game = {
  start: function () {
    seq = []; lives = CFG.lives; lit = -1; litT = 0;
    for (var i = 1; i < CFG.startLen; i++) seq.push(rnd(3));
    grow();
  },
  tap: function (i) {
    if (inI < 0) return;
    lit = i; litT = 0.2;
    if (i === seq[inI]) {
      tone(PAD_HZ[i], 0.2, "triangle", 0.25); inI++;
      if (inI >= seq.length) { score++; gotIt(PAD_X[i], 0.3, 1.2, "そろった！"); grow(); }
    } else {
      lives--; ouch(PAD_X[i], 0.3, 1.2);
      if (lives <= 0) { finish(false); return; }
      showI = 0; showT = 0.9; inI = -1;   // もう一度お手本から
    }
  },
  update: function (dt) {
    litT -= dt; if (litT <= 0) lit = -1;
    if (inI >= 0) return;
    showT -= dt;
    if (showT > 0) return;
    if (showI < seq.length) {
      lit = seq[showI]; litT = CFG.showSec * 0.7; tone(PAD_HZ[lit], 0.25, "triangle", 0.25);
      showI++; showT = CFG.showSec;
    } else inI = 0;
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）"); },
  draw: function () {
    drawWorld(T * 0.25);
    for (var i = 0; i < 3; i++) {
      var on = lit === i, p = proj(PAD_X[i], 0, 1.2);
      if (on) { g.fillStyle = CFG.glow; g.globalAlpha = 0.6; g.beginPath(); g.arc(p.x, p.y - unit() * 2, unit() * 3.2, 0, 6.3); g.fill(); g.globalAlpha = 1; }
      sprite(CFG.pads[i], PAD_X[i], on ? 0.18 : 0, 1.2, on ? 230 : 180);
    }
    if (state === "play") {
      text(inI < 0 ? "よく見て…" : "あなたの番！ " + inI + " / " + seq.length, W / 2, H * 0.2, unit() * 1.2, "#ffe27a");
      text(hearts(lives), 12, 24 + unit() * 1.6, unit(), "#ff8a8a", "left");
    }
  }
};`
  };

  // 型ごとの、手ごたえの初めの値。ジャンルの設定で上書きする。
  const DEFAULTS = {
    run: { speed: 6.5, speedUp: 0.7, spawnEvery: 0.75, lives: 3, coinRate: 0.35, lowRate: 0.45, jump: 4.2, gravity: 12, spark: "#ffe27a" },
    dodge: { goodRate: 0.35, speed: 6, speedUp: 0.6, spawnEvery: 0.7, lives: 3, fall: 0 },
    shoot: { speed: 2.6, speedUp: 0.6, spawnEvery: 0.9, fireEvery: 0.35, shotSpeed: 16, lives: 3, scroll: 2 },
    timing: { speed: 6, every: 1, window: 1.1, need: 25, scroll: 3 },
    duel: { myHp: 24, foeHp: 8, foeUp: 3, foeMin: 1, foeMax: 4, need: 3, button: "#3b4a8a" },
    memory: { lives: 3, startLen: 2, showSec: 0.6, need: 4, glow: "#fff3a0" }
  };
  const MOVES = (a, b, c) => [
    { icon: a[0], name: a[1], hit: 0.95, min: 2, max: 4 },
    { icon: b[0], name: b[1], hit: 0.55, min: 6, max: 8 },
    { icon: c[0], name: c[1], heal: 8 }
  ];
  const HOW = {
    run: "左・右をタップで 列を動く　まん中で ジャンプ",
    dodge: "左・まん中・右をタップして 列を動く",
    shoot: "左・まん中・右をタップして 列を動く（弾は自動）",
    timing: "輪に重なったら その列をタップ",
    duel: "下の 3 つのボタンから 1 つ選ぶ",
    memory: "光った順をおぼえて 同じ順にタップ"
  };

  // ジャンルごとの設定（core.js の GENRES と同じ 15 個。テストで確かめる）。
  const THEMES = {
    "アクション": { kind: "run", title: "ニンジャ ダッシュ", how: ["低い 🪵 は跳んで 🔥 は列を変えてよけよう", "⭐ を続けて取ると コンボ"], scoreLabel: "⭐", winText: "にげきった！", loseText: "やられた…", seconds: 30,
      sky: ["#1b2a6b", "#f29f6b"], ground: "#3d5a3a", road: "#57534e", line: "#e7e5e4", side: "🎋", bpm: 150, bgm: [330, 0, 392, 440, 0, 392, 330, 294, 330, 0, 494, 440, 392, 0, 330, 0],
      hero: "🥷", bad: ["🔥", "🗿", "💣"], low: ["🪵", "🪨"], good: ["⭐", "🍙"] },
    "スポーツ・レース": { kind: "dodge", title: "ハイウェイ レース", how: ["車をよけて ⛽ を集めよう"], scoreLabel: "⛽", winText: "ゴール！", loseText: "クラッシュ…", seconds: 30,
      sky: ["#4aa8ff", "#cfeaff"], ground: "#4f9a5b", road: "#3f3f46", line: "#fde047", side: "🌳", bpm: 160, bgm: [262, 262, 392, 0, 349, 0, 330, 294, 262, 262, 440, 0, 392, 0, 349, 330],
      hero: "🏎️", bad: ["🚙", "🚌", "🚧"], good: ["⛽", "🏁"], speed: 7, spawnEvery: 0.6 },
    "アドベンチャー": { kind: "dodge", title: "ジャングル探検", how: ["🐍 をよけて 💎 を集めよう"], scoreLabel: "💎", winText: "遺跡に着いた！", loseText: "ひきかえそう…", seconds: 35,
      sky: ["#0f766e", "#a7f3d0"], ground: "#166534", road: "#a16207", line: "#fef3c7", side: "🌴", bpm: 120, bgm: [294, 0, 349, 0, 440, 0, 392, 349, 294, 0, 330, 0, 262, 0, 294, 0],
      hero: "🤠", bad: ["🐍", "🕷️", "🪨"], good: ["💎", "🗝️", "🍌"], speed: 5, goodRate: 0.45 },
    "ホラー": { kind: "dodge", title: "まよなかの廊下", how: ["👻 をよけて 🕯️ を集めよう"], scoreLabel: "🕯️", winText: "朝が来た！", loseText: "つかまった…", seconds: 30,
      sky: ["#05010d", "#2a1245"], ground: "#120a1c", road: "#2b2233", line: "#7c3aed", side: "🪦", bpm: 90, bgm: [220, 0, 0, 233, 0, 0, 220, 0, 208, 0, 0, 220, 0, 0, 165, 0],
      hero: "🧒", bad: ["👻", "💀", "🦇"], good: ["🕯️", "🔦"], speed: 5.5, speedUp: 0.9 },
    "落ちもの": { kind: "dodge", title: "フルーツ キャッチ", how: ["落ちてくる 🍎 を取ろう", "💣 は取らない"], scoreLabel: "🍎", winText: "大収穫！", loseText: "ばくはつ…", seconds: 30,
      sky: ["#7dd3fc", "#fef9c3"], ground: "#86efac", road: "#fde68a", line: "#f59e0b", side: "🌻", bpm: 140, bgm: [392, 0, 440, 392, 330, 0, 262, 0, 349, 0, 392, 349, 294, 0, 247, 0],
      hero: "🧺", bad: ["💣"], good: ["🍎", "🍊", "🍇", "🍓"], goodRate: 0.7, fall: 1, speed: 5, spawnEvery: 0.55 },
    "シューティング": { kind: "shoot", title: "スター ディフェンダー", how: ["👾 を全部うちおとせ"], scoreLabel: "💥", winText: "地球を守った！", loseText: "突破された…", seconds: 30,
      sky: ["#020617", "#1e1b4b"], ground: "#0b1026", road: "#111a3a", line: "#38bdf8", side: "✨", bpm: 170, bgm: [440, 0, 440, 523, 0, 440, 392, 0, 349, 0, 349, 440, 0, 392, 330, 0],
      hero: "🚀", foes: ["👾", "🛸", "☄️"], shot: "🔹" },
    "タワーディフェンス": { kind: "shoot", title: "お城をまもれ", how: ["敵の列に 大砲を向けよう"], scoreLabel: "🏆", winText: "守りきった！", loseText: "お城が落ちた…", seconds: 40,
      sky: ["#fbbf24", "#fde68a"], ground: "#65a30d", road: "#a8a29e", line: "#57534e", side: "🚩", bpm: 110, bgm: [262, 0, 330, 0, 392, 0, 330, 0, 294, 0, 349, 0, 440, 0, 349, 0],
      hero: "🏰", foes: ["👹", "🧟", "🐗"], shot: "⚫", speed: 1.8, speedUp: 0.5, spawnEvery: 1, fireEvery: 0.5, lives: 5, scroll: 0.3 },
    "音楽・リズム": { kind: "timing", title: "ビート ロード", how: ["音に合わせて タップ！"], scoreLabel: "🎵", winText: "フルコンボ級！", loseText: "もう一曲…", seconds: 30,
      sky: ["#4c1d95", "#f472b6"], ground: "#1e1b4b", road: "#312e81", line: "#f0abfc", side: "🔊", bpm: 120, bgm: [392, 0, 494, 0, 587, 0, 494, 0, 440, 0, 523, 0, 659, 0, 523, 0],
      hero: "🎧", notes: ["🎵", "🎶", "🥁"], ring: "#f0abfc" },
    "釣り": { kind: "timing", title: "みなとの釣り名人", how: ["魚が輪に来たら その列をタップ"], scoreLabel: "🐟", winText: "大漁だ！", loseText: "ぼうず…", seconds: 30,
      sky: ["#38bdf8", "#e0f2fe"], ground: "#0369a1", road: "#0ea5e9", line: "#bae6fd", side: "⛵", bpm: 100, bgm: [330, 0, 0, 392, 0, 0, 440, 0, 392, 0, 0, 330, 0, 0, 294, 0],
      hero: "🎣", notes: ["🐟", "🐠", "🦑", "🐡"], ring: "#fef08a", speed: 4.5, every: 1.5, window: 1.2, need: 14, scroll: 1 },
    "シミュレーション": { kind: "timing", title: "らーめん屋 はんじょう記", how: ["客がカウンターに来たら", "その列をタップして 出そう"], scoreLabel: "🍜", winText: "大はんじょう！", loseText: "お客が帰った…", seconds: 40,
      sky: ["#7c2d12", "#fdba74"], ground: "#78350f", road: "#b45309", line: "#fde68a", side: "🏮", bpm: 105, bgm: [294, 0, 349, 392, 0, 349, 294, 0, 262, 0, 294, 349, 0, 294, 262, 0],
      hero: "🍜", notes: ["🧑", "👩", "👴", "🧒"], ring: "#fde68a", speed: 4, every: 2, window: 1.2, need: 14, scroll: 0.5 },
    "RPG": { kind: "duel", title: "まものの塔", how: ["まものを 3 体たおせ"], scoreLabel: "⚔️", winText: "塔を制覇！", loseText: "ぜんめつ…", seconds: 60,
      sky: ["#1e293b", "#64748b"], ground: "#334155", road: "#475569", line: "#94a3b8", side: "🕯️", bpm: 130, bgm: [220, 0, 262, 330, 0, 262, 220, 0, 196, 0, 247, 294, 0, 247, 196, 0],
      hero: "🧙", foes: ["🟢", "🦇", "🐺", "🐉"], moves: MOVES(["⚔️", "こうげき"], ["🔥", "まほう"], ["🧪", "かいふく"]) },
    "格闘": { kind: "duel", title: "ストリート どうじょう", how: ["あいてを 3 人たおせ"], scoreLabel: "🥊", winText: "チャンピオン！", loseText: "ノックアウト…", seconds: 60,
      sky: ["#b91c1c", "#fca5a5"], ground: "#7f1d1d", road: "#44403c", line: "#fecaca", side: "🏮", bpm: 150, bgm: [196, 196, 0, 233, 0, 196, 262, 0, 196, 196, 0, 294, 0, 262, 233, 0],
      hero: "🥋", foes: ["🤼", "🦍", "🤖", "👹"], moves: MOVES(["👊", "パンチ"], ["🦵", "大わざ"], ["🧘", "いきを整える"]), button: "#9f1239" },
    "テーブル・カード": { kind: "duel", title: "カード バトル", how: ["カードを 1 枚選んで 勝負"], scoreLabel: "🃏", winText: "カードマスター！", loseText: "負けた…", seconds: 60,
      sky: ["#064e3b", "#10b981"], ground: "#065f46", road: "#047857", line: "#a7f3d0", side: "🎴", bpm: 115, bgm: [330, 0, 392, 0, 494, 0, 392, 0, 349, 0, 440, 0, 523, 0, 440, 0],
      hero: "🧑", foes: ["🤡", "🎩", "👑"], moves: MOVES(["🗡️", "剣のカード"], ["🎲", "賭けのカード"], ["💚", "回復のカード"]), button: "#b45309" },
    "パズル": { kind: "memory", title: "ひかりの順番", how: ["4 回そろえたら クリア"], scoreLabel: "🧩", winText: "ひらめいた！", loseText: "こんがらがった…", seconds: 60,
      sky: ["#0c4a6e", "#7dd3fc"], ground: "#075985", road: "#0284c7", line: "#e0f2fe", side: "🔷", bpm: 100, bgm: [262, 0, 0, 330, 0, 0, 392, 0, 330, 0, 0, 262, 0, 0, 196, 0],
      pads: ["🔴", "🟡", "🔵"] },
    "脱出": { kind: "memory", title: "3 つのスイッチの部屋", how: ["合言葉の順にスイッチを押して", "とびらを 4 つ開けよう"], scoreLabel: "🚪", winText: "脱出成功！", loseText: "とじこめられた…", seconds: 60,
      sky: ["#1c1917", "#57534e"], ground: "#292524", road: "#44403c", line: "#fbbf24", side: "🔒", bpm: 95, bgm: [196, 0, 0, 0, 233, 0, 0, 0, 196, 0, 0, 0, 175, 0, 0, 0],
      pads: ["🗝️", "💡", "🔔"], glow: "#fbbf24" }
  };

  /** そのジャンルの設定（共通の初めの値と合わせたもの）。無いジャンルは null。 */
  function sampleConfig(genre) {
    const t = Object.prototype.hasOwnProperty.call(THEMES, genre) ? THEMES[genre] : null;
    if (!t) return null;
    // 題名などジャンルの値を先に、型の初めの値（ジャンルで決めていないもの）を後ろに並べる
    const cfg = { ...t, how: t.how.concat([HOW[t.kind]]) };
    delete cfg.kind;
    for (const k of Object.keys(DEFAULTS[t.kind])) if (!(k in cfg)) cfg[k] = DEFAULTS[t.kind][k];
    return cfg;
  }

  /** 設定を、1 行に 1 つの値で書いた JS にする（AI が 1 行ずつ書き換えられるように）。 */
  function cfgText(cfg) {
    return "var CFG = {\n" + Object.keys(cfg).map((k) => "  " + k + ": " + JSON.stringify(cfg[k])).join(",\n") + "\n};";
  }

  /** そのジャンルのサンプルのゲーム（1 枚の HTML）。無いジャンルは null。 */
  function sampleHtml(genre) {
    const cfg = sampleConfig(genre);
    if (!cfg) return null;
    return PAGE
      .replace("@@TITLE@@", () => cfg.title)
      .replace("@@CFG@@", () => cfgText(cfg))
      .replace("@@GAME@@", () => KINDS[THEMES[genre].kind]);
  }

  const api = { GENRES: Object.keys(THEMES), KINDS: Object.keys(KINDS), kindOf: (genre) => (sampleConfig(genre) ? THEMES[genre].kind : null), sampleConfig, sampleHtml };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL_GAME_SAMPLES = api;
})(typeof window !== "undefined" ? window : globalThis);
