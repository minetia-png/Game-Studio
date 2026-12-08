// ゲーム工房のサンプルのゲーム（Issue #90）。土台のゲームの「🤖 AI に作ってもらう」のジャンルごとに、はじめから入れておく 1 枚の HTML。
// AI には、このサンプルの「書き換える所だけ」を返してもらう（core.js の SYSTEM_SAMPLE・applyEdits）。HTML を全部書かせないので早い。
// 作り: 共通の部品（奥行きのある場面〔ジャンルごとに 15 の場面。#121〕・絵文字の立て札・Web Audio の音・タップ・手ごたえ〔揺れ・ヒットストップ・粒・浮かぶ文字。#104〕）
// ＋ 6 つの型（走る・よける・うつ・タイミング・たたかい・おぼえる）＋ ジャンルごとの設定（CFG）。
// どの型も、遊びの芯 1 つ・続けると増えるコンボ（か、それに当たるもの）・先に見せる知らせ・進むほど上がるむずかしさ・ときどき来る変化（パワーアップ・ボス・ぎゃく順）を持つ（走るは #104、ほかの 5 つは #113）。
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

// ---- 共通の部品（奥行きのある場面・絵文字の立て札・音・タップ） ----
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
`;

  // ---- 場面（Issue #121）: ジャンルごとに背景の作りを変える（前はどのジャンルも同じ「奥へのびる道」で、どれも同じに見えた）。
  // ここの関数はこのファイルでは呼ばない。sampleHtml が、そのジャンルの場面（SCENE_FNS の 1 つ）と、それが使う部品だけを
  // 文字にして（toString）サンプルの HTML へ入れる（全部の場面を入れると、AI へ送る量が増えるため）。
  // どの場面も同じ奥行き（proj）で描き、3 つの列の場所は変わらない。1 を返した場面には地平線のもやを描かない。
  /* eslint-disable no-unused-vars, no-undef */
function scR(i) { var v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); }   // 毎回同じになる乱れ（0〜1）
function scSeg(s, f) {   // 奥から手前へ 1 区切りずつ f(番号, 手前の z, 奥の z, 縞の番号)。s が増えると手前へ流れる
  var whole = Math.floor(s), part = s - whole;
  for (var i = 16; i >= 0; i--) f(i, Math.max(-0.4, (i - part) * 0.8), (i + 1 - part) * 0.8, i + whole);
}
function scStrip(x0, x1, z0, z1, y) { y = y || 0; quad(proj(x0, y, z0), proj(x1, y, z0), proj(x1, y, z1), proj(x0, y, z1)); }   // 床の上の四角
function scSide(x, y0, y1, z0, z1) { quad(proj(x, y0, z0), proj(x, y0, z1), proj(x, y1, z1), proj(x, y1, z0)); }   // 横を向いた板（壁・柵）
function scLine(a, b, w) { g.lineWidth = w; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
function scGround(c) { g.fillStyle = c; g.fillRect(0, H * HOR, W, H); }
function scHills(s, c, a, h) {   // 遠くの山（道より遅く流れて奥行きが出る）。h は高さ
  var hy = H * HOR;
  g.fillStyle = c; g.globalAlpha = a; g.beginPath(); g.moveTo(0, hy);
  for (var i = 0; i <= 12; i++) { var t = i + s * 0.02; g.lineTo(i * W / 12, hy - H * h * (1.2 + Math.sin(t * 1.7) + Math.sin(t * 0.6 + 1))); }
  g.lineTo(W, hy); g.closePath(); g.fill(); g.globalAlpha = 1;
}
function scMarks(s, xs, c, sx, every) {   // 流れる横線（c が無ければ描かない）と、両わき sx に立つ CFG.side（every 区切りごと）
  g.strokeStyle = c || "#000";
  scSeg(s, function (i, z0, z1, k) {
    if (i < 1) return;
    var l = proj(-xs, 0, z0);
    if (c) { g.globalAlpha = Math.min(1, 0.5 * l.k + 0.05); scLine(l, proj(xs, 0, z0), Math.max(1, 3 * l.k)); g.globalAlpha = 1; }
    if (sx && k % every === 0) { sprite(CFG.side, -sx, 0, z0, 90); sprite(CFG.side, sx, 0, z0, 90); }
  });
}
function scTiles(s, xs, n, c1, c2) {   // 升目の床（横に n ます、2 色）
  var w = 2 * xs / n;
  scSeg(s, function (i, z0, z1, k) { for (var j = 0; j < n; j++) { g.fillStyle = (k + j) % 2 ? c1 : c2; scStrip(-xs + j * w, -xs + j * w + w, z0, z1); } });
}
function scGrid(s, xs, n, c, a) {   // 光る線の床（縦の線 n+1 本と、流れる横線）
  g.strokeStyle = c; g.globalAlpha = a;
  for (var j = 0; j <= n; j++) { var x = -xs + j * 2 * xs / n; scLine(proj(x, 0, -0.4), proj(x, 0, 14), 2); }
  scSeg(s, function (i, z0) { var l = proj(-xs, 0, z0); scLine(l, proj(xs, 0, z0), Math.max(1, 2 * l.k)); });
  g.globalAlpha = 1;
}
function scWalls(s, xs, ht, d, c, trim) {   // 奥の壁・左右の壁・天井（廊下・部屋）。区切りごとに柱、3 つごとに壁の CFG.side
  g.fillStyle = c;
  quad(proj(-xs, 0, d), proj(xs, 0, d), proj(xs, ht, d), proj(-xs, ht, d));
  scSide(-xs, 0, ht, -0.4, d); scSide(xs, 0, ht, -0.4, d);
  scStrip(-xs, xs, -0.4, d, ht);
  g.fillStyle = "rgba(0,0,0,0.35)"; scStrip(-xs, xs, -0.4, d, ht);   // 天井は少し暗く
  g.strokeStyle = trim;
  scSeg(s, function (i, z0, z1, k) {
    if (z0 > d) return;
    var a = proj(-xs, 0, z0), b = proj(-xs, ht, z0), e = proj(xs, ht, z0), f = proj(xs, 0, z0);
    g.lineWidth = Math.max(1, 5 * a.k); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(e.x, e.y); g.lineTo(f.x, f.y); g.stroke();
    if (k % 3 === 0) { sprite(CFG.side, -xs + 0.25, ht * 0.4, z0 + 0.3, 70); sprite(CFG.side, xs - 0.25, ht * 0.4, z0 + 0.3, 70); }
  });
}
function scStars(s, n, c) {   // 手前へ流れてくる星（宇宙）
  g.fillStyle = c;
  for (var i = 0; i < n; i++) {
    var z = 14 - ((i * 3.7 + s * 2) % 14), p = proj((scR(i) - 0.5) * 12, 1.65 + (scR(i + 50) - 0.5) * 8, z), r = Math.max(1, 3 * p.k);
    g.globalAlpha = Math.max(0, Math.min(1, 1.1 - z / 14)); g.fillRect(p.x - r / 2, p.y - r / 2, r, r);
  }
  g.globalAlpha = 1;
}
function scBeams(c, n, sway) {   // 上から照らすライト（舞台・カードの台）
  g.fillStyle = c; g.globalAlpha = 0.16;
  for (var i = 0; i < n; i++) {
    var x = W * (i + 0.5) / n, d = Math.sin(T * 1.3 + i * 2) * W * sway;
    g.beginPath(); g.moveTo(x - 8, 0); g.lineTo(x + 8, 0); g.lineTo(x + d + W * 0.14, H * 0.9); g.lineTo(x + d - W * 0.14, H * 0.9); g.closePath(); g.fill();
  }
  g.globalAlpha = 1;
}
function scEq(c) {   // 地平線で拍に合わせて動く棒（舞台）
  var hy = H * HOR, n = 18, w = W / n;
  g.fillStyle = c; g.globalAlpha = 0.7;
  for (var i = 0; i < n; i++) { var h = H * 0.07 * (0.3 + 0.7 * Math.abs(Math.sin(T * 5 + i * 1.3) * Math.sin(T * 2.1 + i))); g.fillRect(i * w + 2, hy - h, w - 4, h); }
  g.globalAlpha = 1;
}
function scWaves(s, c) {   // 水面の波
  g.strokeStyle = c;
  scSeg(s, function (i, z0) {
    if (i < 1) return;
    var k = proj(0, 0, z0).k;
    g.globalAlpha = Math.min(0.8, 0.15 + k * 0.5); g.lineWidth = Math.max(1, 2.5 * k); g.beginPath();
    for (var j = 0; j <= 16; j++) { var x = -4 + j * 0.5, p = proj(x, 0.04 * Math.sin(x * 3 + T * 2 + i), z0); if (j) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }
    g.stroke();
  });
  g.globalAlpha = 1;
}
function scCrowd(c, y) {   // 並んでゆれる人の影（客席）
  g.fillStyle = c;
  for (var i = 0; i < 24; i++) {
    var x = (i + 0.5) * W / 24, b = y - Math.abs(Math.sin(T * 4 + i * 1.7)) * H * 0.012;
    g.beginPath(); g.arc(x, b - H * 0.035, W / 70 + 3, 0, 6.3); g.fill(); g.fillRect(x - W / 50 - 3, b - H * 0.02, W / 25 + 6, H * 0.04);
  }
}
function scClouds(ch, n) {   // 空を流れる絵文字（雲など）
  var u = unit();
  g.font = u * 2 + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.globalAlpha = 0.85;
  for (var i = 0; i < n; i++) g.fillText(ch, (scR(i + 9) * W + T * u * (0.6 + scR(i) * 0.6)) % (W + u * 4) - u * 2, H * HOR * (0.25 + 0.5 * scR(i + 3)));
  g.globalAlpha = 1;
}
const SCENE_PARTS = [scR, scSeg, scStrip, scSide, scLine, scGround, scHills, scMarks, scTiles, scGrid, scWalls, scStars, scBeams, scEq, scWaves, scCrowd, scClouds];
const SCENE_FNS = {   // 場面の名前 → 描き方（THEMES の scene で選ぶ）
  road: function (s) {   // 奥へのびる道（ふちの 2 色の縞・流れる横線・道ばたの立て札）
    scHills(s, CFG.ground, 0.55, 0.025); scGround(CFG.ground);
    scSeg(s, function (i, z0, z1, k) {
      g.fillStyle = CFG.road; scStrip(-1.5, 1.5, z0, z1);
      g.fillStyle = k % 2 ? CFG.line : "rgba(0,0,0,0.35)"; scStrip(-1.62, -1.5, z0, z1); scStrip(1.5, 1.62, z0, z1);
    });
    g.fillStyle = CFG.road; scStrip(-1.5, 1.5, 12.7, 60);
    scMarks(s, 1.5, CFG.line, 2.1, 3);
  },
  highway: function (s) {   // 高速道路（列の間の破線・白い端の線・ガードレール・雲）
    scClouds("☁️", 4); scHills(s, CFG.ground, 0.4, 0.015); scGround(CFG.ground);
    g.fillStyle = CFG.road; scStrip(-1.75, 1.75, -0.4, 60);
    scSeg(s, function (i, z0, z1, k) {
      g.fillStyle = CFG.line; if (k % 2) { scStrip(-0.53, -0.47, z0, z1); scStrip(0.47, 0.53, z0, z1); }
      g.fillStyle = "#e5e7eb"; scStrip(-1.72, -1.62, z0, z1); scStrip(1.62, 1.72, z0, z1);
      g.fillStyle = "#cbd5e1"; scSide(-1.95, 0.22, 0.38, z0, z1); scSide(1.95, 0.22, 0.38, z0, z1);
    });
    scMarks(s, 1.75, null, 2.6, 4);
  },
  path: function (s) {   // 森の小道（くねる土の道・しげる木・たれるつる）
    scHills(s, CFG.ground, 0.9, 0.06); scGround(CFG.ground);
    scSeg(s, function (i, z0, z1, k) {
      var a = 0.18 * Math.sin(k * 0.7), b = 0.18 * Math.sin((k + 1) * 0.7);
      g.fillStyle = CFG.road; quad(proj(-1.6 + a, 0, z0), proj(1.6 + a, 0, z0), proj(1.6 + b, 0, z1), proj(-1.6 + b, 0, z1));
      var p = proj(a + (scR(k) - 0.5) * 2.4, 0, z0), r = unit() * 0.4 * p.k;
      g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(p.x - r, p.y - r / 2, r * 2, r);   // 小石
    });
    scMarks(s, 1.6, null, 2.0, 1);
    g.strokeStyle = CFG.ground; g.fillStyle = CFG.ground;
    for (var i = 0; i < 9; i++) {
      var x = (i + 0.5) * W / 9, h = H * (0.06 + 0.1 * scR(i + 20)), sw = Math.sin(T + i) * 4;
      scLine({ x: x, y: 0 }, { x: x + sw, y: h }, 3); g.beginPath(); g.arc(x + sw, h, 6, 0, 6.3); g.fill();
    }
  },
  hall: function (s) {   // 長い廊下（板の床・じゅうたん・壁・柱・ときどき暗くなる明かり）
    scGround(CFG.ground); scTiles(s, 1.8, 1, CFG.road, CFG.ground);
    g.fillStyle = "rgba(120,0,20,0.35)"; scStrip(-0.9, 0.9, -0.4, 14);
    scWalls(s, 1.8, 2.6, 14, CFG.ground, CFG.line);
    if (Math.sin(T * 11) + Math.sin(T * 6.7) > 1.75) { g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, 0, W, H); }
  },
  room: function () {   // せまい部屋（升目の床・壁・奥のとびら）
    scGround(CFG.ground); scTiles(0, 1.9, 4, CFG.road, CFG.ground);
    scWalls(0, 1.9, 2.4, 4.6, CFG.road, CFG.line);
    sprite("🚪", 0.75, 0, 4.5, 200);
    return 1;
  },
  field: function (s) {   // 畑（うねの縞・まわりの木・流れる雲）
    scClouds("☁️", 3); scHills(s, CFG.line, 0.35, 0.02); scGround(CFG.ground);
    for (var j = 0; j < 8; j++) { g.fillStyle = j % 2 ? CFG.ground : CFG.road; scStrip(-2.4 + j * 0.6, -1.8 + j * 0.6, -0.4, 40); }
    scMarks(s, 2.4, "rgba(0,0,0,0.12)", 2.7, 2);
  },
  space: function (s) {   // 宇宙（流れてくる星・光る線の床・遠くの星）
    g.fillStyle = CFG.sky[0]; g.fillRect(0, H * HOR, W, H);
    g.fillStyle = CFG.line; g.globalAlpha = 0.25; g.beginPath(); g.arc(W * 0.8, H * HOR * 0.45, Math.min(W, H) * 0.12, 0, 6.3); g.fill(); g.globalAlpha = 1;
    scStars(s, 70, "#fff"); scGrid(s, 1.8, 6, CFG.line, 0.45);
    return 1;
  },
  castle: function (s) {   // 城の前の野原（3 本の土の道・道ばたの旗・手前の城壁）
    scHills(s, CFG.ground, 0.6, 0.03); scGround(CFG.ground);
    g.fillStyle = CFG.road; for (var j = 0; j < 3; j++) scStrip(LX[j] - 0.3, LX[j] + 0.3, -0.4, 40);
    scMarks(s, 1.5, null, 1.95, 2);
    var u = unit(), y = H * 0.94;
    g.fillStyle = CFG.line; g.fillRect(0, y, W, H - y);
    for (var x = 0; x < W; x += u * 2) g.fillRect(x, y - u * 0.7, u, u * 0.7);
  },
  stage: function (s) {   // 舞台（光る 3 本の道・拍で動く棒・ゆれるライト）
    scGround(CFG.ground); scEq(CFG.line);
    g.fillStyle = CFG.road; scStrip(-1.6, 1.6, -0.4, 40);
    scGrid(s, 1.5, 3, CFG.line, 0.8);
    scBeams(CFG.ring || CFG.line, 4, 0.25);
    return 1;
  },
  sea: function (s) {   // 海（遠くの島・波・手前の桟橋・舟）
    scClouds("☁️", 3); scHills(s * 0.3, "#166534", 0.8, 0.012); scGround(CFG.ground); scWaves(s, CFG.line);
    for (var j = 0; j < 6; j++) { g.fillStyle = j % 2 ? "#92400e" : "#a16207"; scStrip(-1.8, 1.8, -0.4 + j * 0.2, -0.2 + j * 0.2); }
    scMarks(s, 1.8, null, 2.8, 4);
  },
  shop: function () {   // お店の中（升目の床・壁・奥ののれん・手前のカウンター）
    scGround(CFG.ground); scTiles(0, 2.2, 6, CFG.road, CFG.ground);
    scWalls(0, 2.2, 2.2, 5, CFG.sky[1], CFG.ground);
    g.fillStyle = CFG.sky[0];
    for (var j = 0; j < 5; j++) { var x = -1.6 + j * 0.66; quad(proj(x, 2.2, 4.95), proj(x + 0.58, 2.2, 4.95), proj(x + 0.58, 1.4, 4.95), proj(x, 1.4, 4.95)); }
    g.fillRect(0, H * 0.95, W, H * 0.05);
    return 1;
  },
  dungeon: function (s) {   // 塔の中（石の床・石の壁の目地・柱・たいまつ）
    scGround(CFG.ground); scTiles(s, 2, 4, CFG.road, CFG.ground);
    scWalls(s, 2, 3, 14, CFG.road, CFG.line);
    g.strokeStyle = CFG.ground;
    for (var y = 0.6; y < 3; y += 0.6) { scLine(proj(-2, y, -0.4), proj(-2, y, 14), 2); scLine(proj(2, y, -0.4), proj(2, y, 14), 2); }
  },
  ring: function () {   // 試合のリング（客席・マット・2 本の柱・3 本のロープ）
    scGround(CFG.ground); scCrowd("rgba(0,0,0,0.45)", H * HOR + H * 0.02);
    g.fillStyle = CFG.road; scStrip(-2.2, 2.2, -0.4, 6.5);
    var k = proj(0, 0, 6.5).k;
    g.strokeStyle = CFG.line;
    for (var j = 1; j <= 3; j++) { var y = j * 0.33; scLine(proj(-2.2, y, 6.5), proj(2.2, y, 6.5), 1 + 3 * k); scLine(proj(-2.2, y, -0.4), proj(-2.2, y, 6.5), 3); scLine(proj(2.2, y, -0.4), proj(2.2, y, 6.5), 3); }
    g.strokeStyle = "#d4d4d8"; scLine(proj(-2.2, 0, 6.5), proj(-2.2, 1.15, 6.5), 2 + 8 * k); scLine(proj(2.2, 0, 6.5), proj(2.2, 1.15, 6.5), 2 + 8 * k);
    return 1;
  },
  table: function () {   // カードの台（暗い部屋・緑の台・木のふち・上のあかり）
    g.fillStyle = CFG.ground; g.fillRect(0, 0, W, H);
    var p = proj(0, 0, 2.5), rx = W * 0.62, ry = H * 0.3, u = unit();
    g.fillStyle = "#78350f"; g.beginPath(); g.ellipse(p.x, p.y, rx + u, ry + u, 0, 0, 6.3); g.fill();
    g.fillStyle = CFG.road; g.beginPath(); g.ellipse(p.x, p.y, rx, ry, 0, 0, 6.3); g.fill();
    g.strokeStyle = CFG.line; g.globalAlpha = 0.5; g.lineWidth = 2; g.beginPath(); g.ellipse(p.x, p.y, rx * 0.8, ry * 0.8, 0, 0, 6.3); g.stroke(); g.globalAlpha = 1;
    scBeams("#fff7c2", 1, 0.03);
    return 1;
  },
  puzzle: function (s) {   // ふしぎな部屋（升目の床・光る線・浮かんで回る形）
    scGround(CFG.ground); scTiles(s, 2.4, 6, CFG.road, CFG.ground); scGrid(s, 2.4, 6, CFG.line, 0.35);
    g.strokeStyle = CFG.line; g.lineWidth = 3; g.globalAlpha = 0.6;
    for (var i = 0; i < 6; i++) {
      var x = W * scR(i + 30), y = H * HOR * (0.2 + 0.6 * scR(i + 40)) + Math.sin(T + i) * 8, r = unit() * (0.6 + scR(i)), a = T * (0.5 + scR(i + 60));
      g.beginPath();
      for (var j = 0; j < 4; j++) { var q = a + j * 1.5708; if (j) g.lineTo(x + Math.cos(q) * r, y + Math.sin(q) * r); else g.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); }
      g.closePath(); g.stroke();
    }
    g.globalAlpha = 1;
  }
};
  /* eslint-enable no-unused-vars, no-undef */

  // PAGE の続き（場面の部品のあと）
  const PAGE_TAIL = String.raw`function drawWorld(scroll) {   // 空と、このジャンルの場面（scene。#121）。地平線のもや
  var hy = H * HOR, sky = g.createLinearGradient(0, 0, 0, hy);
  sky.addColorStop(0, CFG.sky[0]); sky.addColorStop(1, CFG.sky[1]);
  g.fillStyle = sky; g.fillRect(0, 0, W, hy + 1);
  if (scene(scroll || 0)) return;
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
function chime(n) { tone(520 * Math.pow(2, Math.min(n, 12) / 12), 0.09, "square", 0.16); }   // コンボが続くほど高い音（#113）
function ring(x, z, color, r) {   // 地面の輪（危ない物が来る知らせ・守りの印。#113）。r は列の幅を 1 とした半径
  var p = proj(x, 0, z), s = (r || 0.5) * Math.min(W * 0.3, H * 0.34) * p.k;
  g.fillStyle = color; g.beginPath(); g.ellipse(p.x, p.y, s, s * 0.3, 0, 0, 6.3); g.fill();
}
function showCombo(n) { if (state === "play" && n >= 3) text(n + " コンボ", W - 12, 24 + unit() * 2, unit() * (1 + Math.min(n, 20) * 0.02), "#ffe27a", "right"); }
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
// #122: 受け口は canvas にも付け、running でなければタップのたびに起こす。iPhone の消音スイッチでも鳴らす（playback）
var AC = null, out = null, muted = false, beat = 0, nextBeat = 0, noAudio = false;
function unlock() {
  if (noAudio) return;
  try { if (typeof navigator !== "undefined" && navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* そのまま */ }
  try {
    if (!AC) {
      var K = window.AudioContext || window.webkitAudioContext;
      if (!K) { noAudio = true; return; }
      AC = new K(); out = AC.createGain(); out.gain.value = muted ? 0 : 0.5; out.connect(AC.destination);
      if (state === "play") sfx("start");   // 最初のタップの音のかわり
    }
    if (AC.state !== "running" && AC.resume) { var p = AC.resume(); if (p && p.catch) p.catch(function () {}); }
  } catch (e) { /* 音なしで続ける */ }
}
function soundWaits() { return !noAudio && !muted && (!AC || AC.state !== "running"); }function toggleMute() { muted = !muted; if (out) out.gain.value = muted ? 0 : 0.5; }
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
  else if (name === "start") { tone(523, 0.08, "square", 0.2); tone(784, 0.14, "square", 0.2, 0, 0.08); }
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
cv.addEventListener("pointerup", unlock);
cv.addEventListener("touchend", unlock, { passive: true });
cv.addEventListener("click", unlock);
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
    g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, 0, W, H);
    if (state === "title") {
      var icon = CFG.hero || (CFG.pads && CFG.pads[1]) || "";   // 主役を大きく見せる（#121。ジャンルごとに始めの画面が違って見える）
      g.fillStyle = "#000"; g.font = (u * 3.2) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(icon, W / 2, H * 0.13);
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
  if (state === "play" && T > 1.5 && soundWaits()) text("タップで音が出ます", W - 52, 28, u * 0.65, "#ffe27a", "right");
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

  // 6 つの型。どれも game = { start, tap(列), update(dt), timeUp, draw } を作る（走るは press(場所) も）。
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

    dodge: String.raw`// よける・集める（Issue #113 で作り直した）: タップした列へ動く。CFG.bad をよけ、CFG.good を続けて取るとコンボで点が増える（取りのがすと切れる）。
// どの並びにも通れる列を 1 つ残す。自分の列に来る CFG.bad は足もとが赤く光る。CFG.power を取ると CFG.shieldSec 秒は ぶつかった物をはじく。
// 列を変えた直後に すぐ横を CFG.bad が通ると「ぎりぎり！」で 1 点。当たったあとの少しの間は無敵。時間まで残れば勝ち
var objs = [], lives = 0, spawnT = 0, heroX = 0, hurtT = 0, shieldT = 0, combo = 0, best = 0, row = 0, movedT = 0, was = 1;
function addRow() {   // 1 列ぶんの並び。どの並びにも、かならず通れる列を残す
  row++;
  var i, l, free = rnd(3);
  if (CFG.power && row % 9 === 0) { objs.push({ lane: rnd(3), z: FAR, kind: "power", ch: CFG.power }); return; }
  if (Math.random() < CFG.goodRate) {   // 取る物は 3〜5 個の列。ときどき 1 つずつ列をずらして、動きながら取らせる
    var n = 3 + rnd(3), zig = Math.random() < 0.4;
    l = rnd(3);
    for (i = 0; i < n; i++) {
      objs.push({ lane: l, z: FAR + i * 0.6, kind: "good", ch: pick(CFG.good) });
      if (zig) l = Math.max(0, Math.min(2, l + (rnd(2) ? 1 : -1)));
    }
    return;
  }
  var a = (free + 1 + rnd(2)) % 3, b = 3 - free - a;   // free でない 2 つの列
  objs.push({ lane: a, z: FAR, kind: "bad", ch: pick(CFG.bad) });
  if (row > 4 && Math.random() < 0.5) objs.push({ lane: b, z: FAR, kind: "bad", ch: pick(CFG.bad) });   // 始めはやさしく、あとで 2 つ並ぶ
}
var game = {
  start: function () { objs = []; lives = CFG.lives; spawnT = 0.5; heroX = 0; hurtT = 0; shieldT = 0; combo = 0; best = 0; row = 0; movedT = 0; was = 1; },
  tap: function (i) { if (i !== was) movedT = 0.5; was = i; sfx("tap"); },
  update: function (dt) {
    var up = 1 + T / CFG.seconds * CFG.speedUp, sp = CFG.speed * up, i;   // だんだん速くなる
    dist += sp * dt;
    heroX += (LX[lane] - heroX) * Math.min(1, dt * 14);
    hurtT -= dt; shieldT -= dt; movedT -= dt; spawnT -= dt;
    if (spawnT <= 0) { spawnT = CFG.spawnEvery / up; addRow(); }
    for (i = objs.length - 1; i >= 0; i--) {
      var o = objs[i], before = o.z;
      o.z -= sp * dt;
      if (o.kind === "bad" && !o.near && before >= HZ && o.z < HZ && Math.abs(o.lane - lane) === 1 && movedT > 0) {
        o.near = true; score++; pop("ぎりぎり！", LX[o.lane], 0.8, HZ, "#9be7ff"); tone(1200, 0.06, "square", 0.12);
      }
      if (o.lane === lane && Math.abs(o.z - HZ) < 0.4) {
        objs.splice(i, 1);
        if (o.kind === "good") {
          combo++; best = Math.max(best, combo);
          var add = 1 + Math.floor(combo / 5); score += add;   // 5 つ続くごとに 1 回の点が増える
          burst(LX[o.lane], 0.3, o.z, CFG.spark, 8); pop("+" + add, LX[o.lane], 0.6, o.z); chime(combo);
        } else if (o.kind === "power") {
          shieldT = CFG.shieldSec; gotIt(LX[o.lane], 0.3, o.z, "むてき！");
        } else if (shieldT > 0) {
          score++; burst(LX[o.lane], 0.3, o.z, "#9be7ff", 12); pop("はじいた！", LX[o.lane], 0.8, o.z, "#9be7ff"); quake(unit() * 0.3, 0.1); sfx("shot");
        } else if (hurtT <= 0) {   // 当たったあとの少しの間は無敵
          lives--; combo = 0; hurtT = 1; ouch(heroX, 0.3, HZ);
          if (lives <= 0) { finish(false, "コンボ最高 " + best); return; }
        }
      } else if (o.z < -0.4) {
        if (o.kind === "good") combo = 0;   // 取りのがすとコンボが切れる
        objs.splice(i, 1);
      }
    }
  },
  timeUp: function () { finish(true, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), items = [], i;
    for (i = 0; i < objs.length; i++) {
      var o = objs[i], y = CFG.fall * o.z * o.z * 0.25;
      if (o.kind === "bad" && o.lane === lane && o.z > HZ && o.z < 4.5) ring(LX[o.lane], o.z, "rgba(255,70,70,0.5)", 0.5);   // 自分の列に来る危ない物は、足もとを赤く
      items.push({ ch: o.ch, x: LX[o.lane], y: o.kind === "bad" ? y : y + 0.1 + Math.sin(T * 6 + o.z) * 0.05, z: o.z, size: o.kind === "bad" ? 95 : o.kind === "power" ? 85 : 65 });
    }
    if (shieldT > 0) ring(heroX, HZ, "rgba(155,231,255," + (0.25 + 0.25 * Math.abs(Math.sin(T * 10))) + ")", 0.75);
    if (!(hurtT > 0 && Math.floor(hurtT * 16) % 2)) items.push({ ch: CFG.hero, x: heroX, y: Math.abs(Math.sin(T * 9)) * 0.08, z: HZ, size: 110 });
    drawAll(items);
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, 1 - timeLeft / CFG.seconds, CFG.line);   // ゴールまでの道のり
      if (shieldT > 0) text(CFG.power + " " + Math.ceil(shieldT), W / 2, 24 + u * 2.6, u, "#9be7ff");
      showCombo(combo);
    }
  }
};`,

    shoot: String.raw`// うつ（Issue #113 で作り直した）: タップした列へ動く。弾は自動で出て、今いる列をもう一度タップすると すぐ 1 発。CFG.foes を弾で消すと点。
// 続けて倒すとコンボで点が増え、手前まで来られると ❤ が減ってコンボが切れる。かたい CFG.tough は 3 発で、当たるたびに少し下がる。
// CFG.power をうつと CFG.tripleSec 秒は 3 つの列に弾が出る。のこり 3 割で CFG.boss が来る（列を動く。たおすと大きな点）。時間まで守れば勝ち
var foes = [], shots = [], booms = [], lives = 0, spawnT = 0, fireT = 0, heroX = 0, combo = 0, best = 0, wave = 0, tripleT = 0, bossOn = false, warnT = 0, was = 1;
function foe(l, z, tough) { return { lane: l, x: LX[l], z: z, hp: tough ? 3 : 1, max: tough ? 3 : 1, hitT: 0, ch: pick(tough && CFG.tough ? CFG.tough : CFG.foes) }; }
function addWave() {   // 1 回ぶんの敵の出かた。進むほど、続けて来る・2 列いっしょ が混ざる
  wave++;
  var l = rnd(3), i, r = Math.random();
  if (CFG.power && wave % 8 === 0) { var p = foe(l, FAR, false); p.ch = CFG.power; p.power = true; foes.push(p); return; }
  if (wave > 3 && r < 0.25) { for (i = 0; i < 3; i++) foes.push(foe(l, FAR + i * 1.2, false)); return; }   // 同じ列に 3 体続く
  if (wave > 5 && r < 0.4) { for (i = 0; i < 3; i++) if (i !== l) foes.push(foe(i, FAR, false)); return; }   // 2 列いっしょ（1 列は空く）
  foes.push(foe(l, FAR, wave > 2 && Math.random() < CFG.toughRate));
}
function shootNow() {
  if (tripleT > 0) { for (var k = 0; k < 3; k++) shots.push({ lane: k, z: HZ + 0.3 }); }
  else shots.push({ lane: lane, z: HZ + 0.3 });
  sfx("shot");
}
function kill(j) {
  var f = foes[j];
  foes.splice(j, 1);
  booms.push({ x: f.x, z: f.z, t: 0.3, big: !!f.boss });
  if (f.power) { tripleT = CFG.tripleSec; gotIt(f.x, 0.3, f.z, "3 れんぱつ！"); return; }
  combo++; best = Math.max(best, combo);
  var add = (f.boss ? 10 : f.max) + Math.floor(combo / 5); score += add;   // 5 つ続くごとに 1 体の点が増える
  burst(f.x, 0.3, f.z, CFG.spark, f.boss ? 30 : 10); pop("+" + add, f.x, 0.6, f.z); chime(combo);
  if (f.boss || f.max > 1) { quake(unit() * (f.boss ? 1.2 : 0.4), f.boss ? 0.5 : 0.15); stopT = f.boss ? 0.15 : 0.05; }
  if (f.boss) pop("ボスを たおした！", 0, 1.4, f.z, "#ffe27a");
}
var game = {
  start: function () { foes = []; shots = []; booms = []; lives = CFG.lives; spawnT = 0.6; fireT = 0.2; heroX = 0; combo = 0; best = 0; wave = 0; tripleT = 0; bossOn = false; warnT = 0; was = 1; },
  tap: function (i) {
    if (i === was && fireT < CFG.fireEvery - 0.12) { fireT = CFG.fireEvery; shootNow(); }   // 同じ列をもう一度で、すぐうつ（続けて押しても 0.12 秒あける）
    was = i;
  },
  update: function (dt) {
    var up = 1 + T / CFG.seconds * CFG.speedUp, i, j;   // だんだん増えて速くなる
    dist += CFG.scroll * dt;
    heroX += (LX[lane] - heroX) * Math.min(1, dt * 14);
    fireT -= dt; spawnT -= dt; tripleT -= dt; warnT -= dt;
    if (fireT <= 0) { fireT = CFG.fireEvery; shootNow(); }
    if (CFG.boss && !bossOn && timeLeft < CFG.seconds * 0.3) {   // ボスは先に知らせてから来る
      bossOn = true; warnT = 1.5; tone(110, 0.6, "sawtooth", 0.2, 80);
      foes.push({ lane: 1, x: 0, z: FAR, hp: CFG.bossHp, max: CFG.bossHp, hitT: 0, ch: CFG.boss, boss: true, moveT: 2 });
    }
    if (spawnT <= 0) { spawnT = CFG.spawnEvery / up; addWave(); }
    for (i = shots.length - 1; i >= 0; i--) {
      var s = shots[i], hit = -1;
      s.z += CFG.shotSpeed * dt;
      for (j = 0; j < foes.length; j++) {
        if (foes[j].lane === s.lane && foes[j].z <= s.z + 0.3 && (hit < 0 || foes[j].z < foes[hit].z)) hit = j;
      }
      if (hit >= 0) {
        var f = foes[hit];
        shots.splice(i, 1); f.hp--; f.hitT = 0.12;
        if (f.hp <= 0) kill(hit);
        else { f.z += f.boss ? 0.08 : 0.3; burst(f.x, 0.4, f.z, "#fff", 4); tone(700, 0.04, "square", 0.1); }   // 当たるたびに少し下がる
      } else if (s.z > FAR) shots.splice(i, 1);
    }
    for (i = foes.length - 1; i >= 0; i--) {
      var e = foes[i];
      e.hitT -= dt;
      e.z -= CFG.speed * up * (e.boss ? 0.45 : 1) * dt;
      if (e.boss) { e.moveT -= dt; if (e.moveT <= 0) { e.moveT = 1.8; e.lane = (e.lane + 1 + rnd(2)) % 3; } }   // ボスは列を動く
      e.x += (LX[e.lane] - e.x) * Math.min(1, dt * 5);
      if (e.z < HZ) {
        foes.splice(i, 1);
        if (e.power) continue;
        lives -= e.boss ? 2 : 1; combo = 0; ouch(heroX, 0.3, HZ);
        if (lives <= 0) { finish(false, "コンボ最高 " + best); return; }
      }
    }
    for (i = booms.length - 1; i >= 0; i--) { booms[i].t -= dt; if (booms[i].t <= 0) booms.splice(i, 1); }
  },
  timeUp: function () { finish(true, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), items = [{ ch: CFG.hero, x: heroX, y: 0, z: HZ, size: 110 }];
    foes.forEach(function (f) {
      if (!f.power && f.z < 3.2) ring(f.x, f.z, "rgba(255,70,70,0.45)", f.boss ? 0.7 : 0.45);   // 近くまで来た敵は、足もとを赤く
      items.push({ ch: f.ch, x: f.x, y: f.hitT > 0 ? 0.08 : 0, z: f.z, size: f.boss ? 220 : f.max > 1 ? 110 : 85 });
    });
    shots.forEach(function (s) { items.push({ ch: CFG.shot, x: LX[s.lane], y: 0.25, z: s.z, size: 40 }); });
    booms.forEach(function (b) { items.push({ ch: "💥", x: b.x, y: 0.1, z: b.z, size: b.big ? 220 : 95 }); });
    drawAll(items);
    foes.forEach(function (f) {   // かたい敵とボスは のこりの力を棒で
      if (f.max < 2) return;
      var p = proj(f.x, 0, f.z), s = (f.boss ? 220 : 110) * p.k * u / 20;
      if (s > 8) bar(p.x - s / 2, p.y - s * 1.15, s, Math.max(3, s * 0.07), f.hp / f.max, "#ff6b5e");
    });
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      if (tripleT > 0) text(CFG.power + " " + Math.ceil(tripleT), W / 2, 24 + u * 1.6, u, "#9be7ff");
      if (warnT > 0 && Math.floor(warnT * 6) % 2) text("⚠ ボスが来る！", W / 2, H * 0.3, fitSize("⚠ ボスが来る！", u * 1.8), "#ff9a8a");
      showCombo(combo);
    }
  }
};`,

    timing: String.raw`// タイミング（Issue #113 で作り直した）: CFG.notes が拍の間かくで 3 つの列を流れてくる。手前の輪に重なったときに、その列をタップ。
// 輪のまん中に近いほど「ぴったり」で 2 点、少しずれると「いいね」で 1 点。続けて当てるとコンボ、CFG.fever コンボからは フィーバーで点が 2 倍。
// のがすとコンボが切れる（何も無い所を押しても減らない）。進むと 2 列いっしょも来る。輪は拍に合わせて脈打つ。時間までに CFG.need 点で勝ち
var notes = [], spawnT = 0, flash = [0, 0, 0], miss = 0, combo = 0, best = 0, judge = "", judgeT = 0, judgeC = "#fff", nRow = 0;
function addNotes() {
  nRow++;
  var l = rnd(3);
  notes.push({ lane: l, z: FAR, ch: pick(CFG.notes) });
  if (nRow > 6 && Math.random() < CFG.double) notes.push({ lane: (l + 1 + rnd(2)) % 3, z: FAR, ch: pick(CFG.notes) });   // 2 列いっしょ
}
function say(s, c) { judge = s; judgeC = c; judgeT = 0.5; }
function fever() { return combo >= CFG.fever; }
var game = {
  start: function () { notes = []; spawnT = 0.8; flash = [0, 0, 0]; miss = 0; combo = 0; best = 0; judge = ""; judgeT = 0; nRow = 0; },
  tap: function (i) {
    var hit = -1;
    for (var j = 0; j < notes.length; j++) {
      if (notes[j].lane === i && Math.abs(notes[j].z - HZ) < CFG.window && (hit < 0 || notes[j].z < notes[hit].z)) hit = j;
    }
    if (hit < 0) { sfx("tap"); return; }
    var perfect = Math.abs(notes[hit].z - HZ) < CFG.window * 0.35;
    notes.splice(hit, 1); combo++; best = Math.max(best, combo); flash[i] = 0.25;
    var add = (perfect ? 2 : 1) * (fever() ? 2 : 1); score += add;
    say(perfect ? "ぴったり！" : "いいね", perfect ? "#ffe27a" : "#9be7ff");
    burst(LX[i], 0.2, HZ, perfect ? CFG.ring : "#ffffff", perfect ? 12 : 6); pop("+" + add, LX[i], 0.5, HZ); chime(combo);
    if (combo === CFG.fever) { quake(unit() * 0.5, 0.2); pop("フィーバー！", 0, 1.4, HZ + 1, "#ff9ad5"); sfx("good"); }
  },
  update: function (dt) {
    dist += CFG.scroll * (fever() ? 2 : 1) * dt; spawnT -= dt; judgeT -= dt;
    if (spawnT <= 0) { spawnT = Math.max(0.05, spawnT + 60 / CFG.bpm * CFG.every); addNotes(); }   // 足していくので、間かくがずれていかない
    for (var i = notes.length - 1; i >= 0; i--) {
      notes[i].z -= CFG.speed * dt;
      if (notes[i].z < HZ - CFG.window) {
        notes.splice(i, 1); miss++;
        if (combo >= 3) pop("コンボ ぎれ", 0, 1.2, HZ + 1, "#ff9a8a");
        combo = 0; say("ミス", "#ff9a8a"); tone(150, 0.12, "sawtooth", 0.12);
      }
    }
    for (var k = 0; k < 3; k++) flash[k] -= dt;
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）コンボ最高 " + best); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), beatK = 1 - (T * CFG.bpm / 60) % 1, i, j;   // 拍の頭で 1、次の拍へ向けて 0
    if (fever()) { g.fillStyle = "rgba(255,120,210," + (0.08 + 0.08 * beatK) + ")"; g.fillRect(0, 0, W, H); }
    for (i = 0; i < 3; i++) {   // 手前の輪（ここに重なったらタップ）。重なりそうな物があれば太く
      var p = proj(LX[i], 0, HZ), r = Math.min(W, H) * 0.09 * (1 + 0.08 * beatK), near = false;
      for (j = 0; j < notes.length; j++) if (notes[j].lane === i && Math.abs(notes[j].z - HZ) < CFG.window) near = true;
      g.beginPath(); g.ellipse(p.x, p.y, r, r * 0.36, 0, 0, 6.3);
      if (flash[i] > 0) { g.fillStyle = CFG.ring; g.globalAlpha = 0.7; g.fill(); g.globalAlpha = 1; }
      g.lineWidth = near ? 7 : 4; g.strokeStyle = CFG.ring; g.stroke();
    }
    var items = notes.map(function (n) { return { ch: n.ch, x: LX[n.lane], y: 0, z: n.z, size: 85 }; });
    items.push({ ch: CFG.hero, x: 0, y: fever() ? Math.abs(Math.sin(T * 10)) * 0.15 : 0, z: -0.1, size: 80 });
    drawAll(items);
    if (state === "play") {
      text("めあて " + CFG.need + "　ミス " + miss, 12, 24 + u * 1.6, u * 0.9, "#fff", "left");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, score / CFG.need, score >= CFG.need ? "#5ed17a" : CFG.ring);   // めあてまで
      if (judgeT > 0) { g.globalAlpha = Math.min(1, judgeT * 3); text(judge, W / 2, H * 0.55, u * (1.4 + judgeT), judgeC); g.globalAlpha = 1; }
      if (fever()) text("フィーバー ×2", W / 2, H * 0.22, u * 1.2, "#ff9ad5");
      showCombo(combo);
    }
  }
};`,

    duel: String.raw`// たたかい（Issue #113 で作り直した）: 下の 3 つのボタン（CFG.moves）から 1 つ選ぶ。上の「ちから」の針が まん中の黄色の帯にあるときに こうげきすると 会心（2 倍）。
// あいては 次の手を先に見せる（💢 は 2 倍の 強い こうげき）。3 つ目の手は かいふくして、その番の ダメージを半分にする。当て続けると れんぞくで 1 ずつ ダメージが増える（はずすと切れる）。
// あいてを たおすたびに点、つぎは少し強く、CFG.need 体目は ボス（CFG.boss）。CFG.need 体たおせば勝ち
var foeHp = 0, foeMax = 1, myHp = 0, level = 0, wait = 0, foeTurn = false, shake = 0, log = "", intent = 1, guard = false, chain = 0, needle = 0, lunge = 0, dieT = 0, critT = 0;
function isBoss() { return level >= CFG.need; }
function newFoe() { level++; foeMax = CFG.foeHp + (level - 1) * CFG.foeUp + (isBoss() ? CFG.bossHp : 0); foeHp = foeMax; intent = 1; }
function nextIntent() { intent = Math.random() < CFG.strongRate ? 2 : 1; }   // あいての次の手（先に見せる）
var game = {
  start: function () { level = 0; newFoe(); myHp = CFG.myHp; wait = 0; foeTurn = false; shake = 0; guard = false; chain = 0; lunge = 0; dieT = 0; critT = 0; log = "どうする？"; },
  tap: function (i) {
    if (wait > 0 || dieT > 0) return;
    var m = CFG.moves[i];
    guard = false;
    if (m.heal) {
      myHp = Math.min(CFG.myHp, myHp + m.heal); guard = true; log = m.name + "！ +" + m.heal + "（まもり）";
      sfx("good"); flashOn("rgba(94,209,122,0.25)", 0.2);
    } else if (Math.random() < m.hit) {
      var crit = Math.abs(needle - 0.5) < CFG.critZone / 2, d = (m.min + rnd(m.max - m.min + 1) + chain) * (crit ? 2 : 1);
      chain++; foeHp -= d; shake = 0.3;
      log = (crit ? "会心！ " : "") + m.name + "！ " + d + " ダメージ" + (chain > 1 ? "（れんぞく " + chain + "）" : "");
      sfx("shot"); burst(0, 0.6, 1.6, crit ? "#ffe27a" : "#ffffff", crit ? 24 : 12); pop("-" + d, 0, 1.2, 1.6, crit ? "#ffe27a" : "#ffffff");
      quake(unit() * (crit ? 1 : 0.4), crit ? 0.3 : 0.15); stopT = crit ? 0.12 : 0.05;
      if (crit) { critT = 0.5; tone(1320, 0.12, "square", 0.18); }
    } else { log = m.name + "… はずれ！"; chain = 0; sfx("tap"); }
    wait = 0.6; foeTurn = true;
    if (foeHp <= 0) {
      score++; foeTurn = false; wait = 0; dieT = 0.7;
      log = (isBoss() ? "ボスを " : "") + "たおした！"; sfx("good"); burst(0, 0.6, 1.6, CFG.spark, 30); quake(unit() * 0.8, 0.3);
      if (score >= CFG.need) finish(true, "（のこり ❤ " + myHp + "）");
    }
  },
  update: function (dt) {
    shake -= dt; lunge -= dt; critT -= dt;
    needle = (Math.sin(T * CFG.needleSpeed) + 1) / 2;   // ちからの針（行ったり来たり）
    if (dieT > 0) { dieT -= dt; if (dieT <= 0) { newFoe(); log = isBoss() ? "ボスが あらわれた！" : "つぎの あいて！"; } return; }
    if (wait <= 0) return;
    wait -= dt;
    if (wait <= 0 && foeTurn) {   // あいての番
      foeTurn = false; wait = 0.3; lunge = 0.3;
      var d = (CFG.foeMin + rnd(CFG.foeMax - CFG.foeMin + 1) + Math.floor((level - 1) / 2)) * intent;
      if (guard) d = Math.ceil(d / 2);
      myHp -= d; log = (intent > 1 ? "💢 強い こうげき！ " : "あいての こうげき！ ") + d + " ダメージ" + (guard ? "（半分）" : "");
      quake(unit() * (intent > 1 ? 1.2 : 0.7), 0.3); stopT = 0.06; flashOn("rgba(255,40,40,0.3)", 0.2); sfx("bad");
      guard = false; nextIntent();
      if (myHp <= 0) finish(false, "（たおした " + score + " / " + CFG.need + "）");
    }
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）"); },
  draw: function () {
    drawWorld(T * 0.3);
    var u = unit(), ch = isBoss() && CFG.boss ? CFG.boss : CFG.foes[(level - 1) % CFG.foes.length], big = isBoss() ? 520 : 400;
    var fz = 1.6 - (lunge > 0 ? Math.sin(lunge / 0.3 * 3.14) * 0.7 : 0), fs = dieT > 0 ? big * dieT / 0.7 : big;   // こうげきのときは前へ出る。たおすと小さくなって消える
    if (fs > 5) sprite(ch, shake > 0 ? Math.sin(T * 60) * 0.12 : 0, 0.05 + Math.sin(T * 3) * 0.05, fz, fs);
    bar(W * 0.25, H * 0.12, W * 0.5, u * 0.6, foeHp / foeMax, "#ff6b5e");
    text((isBoss() ? "ボス　" : "") + "あいて " + level + " / " + CFG.need, W / 2, H * 0.12 - u * 0.9, u * 0.8, "#fff");
    if (dieT <= 0) text(intent > 1 ? "つぎ: 💢 強い こうげき" : "つぎ: ふつうの こうげき", W / 2, H * 0.12 + u * 1.5, u * 0.8, intent > 1 ? "#ff9a8a" : "#dddddd");
    var gx = W * 0.2, gy = H * 0.56, gw = W * 0.6, gh = u * 0.6;   // ちからの針。黄色の帯で うつと 会心
    g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(gx - 2, gy - 2, gw + 4, gh + 4);
    g.fillStyle = "#ffe27a"; g.fillRect(gx + gw * (0.5 - CFG.critZone / 2), gy, gw * CFG.critZone, gh);
    g.fillStyle = "#ffffff"; g.fillRect(gx + gw * needle - 2, gy - u * 0.3, 4, gh + u * 0.6);
    if (critT > 0) text("会心！", W / 2, H * 0.46, u * (2 + critT), "#ffe27a");
    text(log, W / 2, H * 0.65, fitSize(log, u), "#fff");
    text(CFG.hero + " " + Math.max(0, myHp) + " / " + CFG.myHp + (guard ? " 🛡" : ""), W / 2, H * 0.72, u, "#fff");
    bar(W * 0.25, H * 0.72 + u * 0.8, W * 0.5, u * 0.45, myHp / CFG.myHp, "#5ed17a");
    for (var i = 0; i < 3; i++) {
      var x = W * i / 3 + 6, y = H * 0.82, w = W / 3 - 12, h = H * 0.15, m = CFG.moves[i];
      g.globalAlpha = wait > 0 || dieT > 0 ? 0.5 : 1; g.fillStyle = CFG.button; g.fillRect(x, y, w, h); g.globalAlpha = 1;
      text(m.icon, x + w / 2, y + h * 0.36, Math.min(u * 1.5, h * 0.4), "#fff");
      text(m.name, x + w / 2, y + h * 0.76, fitSize(m.name, Math.min(u * 0.85, h * 0.3), w - 8), "#fff");
    }
  }
};`,

    memory: String.raw`// おぼえる（Issue #113 で作り直した）: 3 つの CFG.pads が光る順をおぼえて、同じ順にタップ。そろうたびに点、順は 1 つずつ長くなり、見せる速さも少しずつ上がる。
// 押す番は 1 つごとに CFG.stepSec 秒まで（棒で見せる）。まちがえる・時間切れで ❤ が減り、正しいパッドを光らせて教えてから お手本をもう一度。
// CFG.twist 回目ごとに「ぎゃく順」（光った順の逆に押す）の回が来て、先に知らせる。そろえたら少し息をつく。CFG.need 回そろえたら勝ち
var seq = [], showI = 0, showT = 0, inI = -1, lives = 0, lit = -1, litT = 0, litC = "", rev = false, stepT = 0, round = 0, restT = 0, note = "", noteT = 0;
var PAD_X = [-1.5, 0, 1.5], PAD_HZ = [262, 330, 392];
function want() { return rev ? seq[seq.length - 1 - inI] : seq[inI]; }   // 今 押すパッド
function showSpeed() { return CFG.showSec * Math.pow(0.93, round - 1); }   // 回が進むほど速く見せる
function grow() {   // inI が -1 の間は お手本を見せている。-2 の間は ひと休み
  seq.push(rnd(3)); round++;
  rev = CFG.twist > 0 && round % CFG.twist === 0;
  showI = 0; showT = rev ? 1.6 : 0.9; inI = -1;
  if (rev) { note = "ぎゃく順で 押そう！"; noteT = 1.6; tone(880, 0.12, "square", 0.15); tone(660, 0.12, "square", 0.15, 0, 0.12); }
}
function wrong(i, msg) {
  var ok = want();
  lives--; ouch(PAD_X[i], 0.3, 1.2);
  if (lives <= 0) { finish(false, "（" + seq.length + " こ まで）"); return; }
  lit = ok; litT = 0.8; litC = "#9be7ff"; note = msg + "　正しくは " + CFG.pads[ok]; noteT = 1.4;   // 正しいパッドを光らせて教える
  inI = -1; showI = 0; showT = 1.4;   // もう一度お手本から
}
var game = {
  start: function () {
    seq = []; lives = CFG.lives; lit = -1; litT = 0; round = 0; restT = 0; noteT = 0;
    for (var i = 1; i < CFG.startLen; i++) seq.push(rnd(3));
    grow();
  },
  tap: function (i) {
    if (inI < 0) return;
    if (i !== want()) { wrong(i, "ちがう！"); return; }
    lit = i; litT = 0.2; litC = CFG.glow;
    tone(PAD_HZ[i], 0.2, "triangle", 0.25); burst(PAD_X[i], 0.4, 1.2, CFG.glow, 5);
    inI++; stepT = CFG.stepSec;
    if (inI >= seq.length) {
      score++; gotIt(PAD_X[i], 0.3, 1.2, rev ? "ぎゃく順 クリア！" : "そろった！"); quake(unit() * 0.3, 0.15);
      if (score >= CFG.need) { finish(true, "（" + seq.length + " こ おぼえた）"); return; }
      inI = -2; restT = 0.8;   // 少し息をつく
    }
  },
  update: function (dt) {
    litT -= dt; noteT -= dt; if (litT <= 0) lit = -1;
    if (inI === -2) { restT -= dt; if (restT <= 0) grow(); return; }
    if (inI >= 0) { stepT -= dt; if (stepT <= 0) wrong(want(), "時間切れ！"); return; }
    showT -= dt;
    if (showT > 0) return;
    if (showI < seq.length) {
      lit = seq[showI]; litC = CFG.glow; litT = showSpeed() * 0.7; tone(PAD_HZ[lit], 0.25, "triangle", 0.25);
      showI++; showT = showSpeed();
    } else { inI = 0; stepT = CFG.stepSec; }
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）"); },
  draw: function () {
    drawWorld(T * 0.25);
    var u = unit();
    for (var i = 0; i < 3; i++) {
      var on = lit === i, p = proj(PAD_X[i], 0, 1.2);
      if (on) { g.fillStyle = litC || CFG.glow; g.globalAlpha = 0.6; g.beginPath(); g.arc(p.x, p.y - u * 2, u * 3.2, 0, 6.3); g.fill(); g.globalAlpha = 1; }
      sprite(CFG.pads[i], PAD_X[i], on ? 0.18 : 0, 1.2, on ? 230 : 180);
    }
    if (state === "play") {
      var head = inI === -2 ? "いいね！" : inI < 0 ? (rev ? "よく見て…（ぎゃく順）" : "よく見て…") : (rev ? "ぎゃく順！ " : "あなたの番！ ") + inI + " / " + seq.length;
      text(head, W / 2, H * 0.2, fitSize(head, u * 1.2), rev ? "#ff9ad5" : "#ffe27a");
      if (inI >= 0) bar(W * 0.3, H * 0.2 + u * 1.1, W * 0.4, u * 0.35, stepT / CFG.stepSec, stepT < 1 ? "#ff6b5e" : "#9be7ff");   // 1 つ押すまでの時間
      if (noteT > 0) text(note, W / 2, H * 0.3, fitSize(note, u), "#fff");
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text("そろえた " + score + " / " + CFG.need, W - 12, 24 + u * 1.6, u * 0.8, "#fff", "right");
    }
  }
};`
  };

  // 型ごとの、手ごたえの初めの値。ジャンルの設定で上書きする。
  const DEFAULTS = {
    run: { speed: 6.5, speedUp: 0.7, spawnEvery: 0.75, lives: 3, coinRate: 0.35, lowRate: 0.45, jump: 4.2, gravity: 12, spark: "#ffe27a" },
    dodge: { goodRate: 0.35, speed: 6, speedUp: 0.6, spawnEvery: 0.7, lives: 3, fall: 0, shieldSec: 3, spark: "#ffe27a" },
    shoot: { speed: 2.6, speedUp: 0.6, spawnEvery: 0.9, fireEvery: 0.35, shotSpeed: 16, lives: 3, scroll: 2, toughRate: 0.25, bossHp: 12, tripleSec: 5, spark: "#ffe27a" },
    timing: { speed: 6, every: 1, window: 1.1, need: 50, scroll: 3, fever: 10, double: 0.2 },
    duel: { myHp: 24, foeHp: 8, foeUp: 3, foeMin: 1, foeMax: 4, need: 3, button: "#3b4a8a", strongRate: 0.3, critZone: 0.22, needleSpeed: 2.6, bossHp: 8, spark: "#ffe27a" },
    memory: { lives: 3, startLen: 2, showSec: 0.6, need: 5, glow: "#fff3a0", stepSec: 3, twist: 3 }
  };
  const MOVES = (a, b, c) => [
    { icon: a[0], name: a[1], hit: 0.95, min: 2, max: 4 },
    { icon: b[0], name: b[1], hit: 0.55, min: 6, max: 8 },
    { icon: c[0], name: c[1], heal: 8 }
  ];
  const HOW = {
    run: "左・右をタップで 列を動く　まん中で ジャンプ",
    dodge: "左・まん中・右をタップして 列を動く　続けて取ると コンボ",
    shoot: "タップした列へ動く　同じ列をもう一度で すぐうつ",
    timing: "輪に重なったら その列をタップ　まん中ほど 高い点",
    duel: "下の 3 つから選ぶ　針が 黄色の帯で うつと 会心",
    memory: "光った順をおぼえて 同じ順にタップ　ときどき ぎゃく順"
  };

  // ジャンルごとの設定（core.js の GENRES と同じ 15 個。テストで確かめる）。
  const THEMES = {
    "アクション": { kind: "run", title: "ニンジャ ダッシュ", how: ["低い 🪵 は跳んで 🔥 は列を変えてよけよう", "⭐ を続けて取ると コンボ"], scoreLabel: "⭐", winText: "にげきった！", loseText: "やられた…", seconds: 30,
      sky: ["#1b2a6b", "#f29f6b"], ground: "#3d5a3a", road: "#57534e", line: "#e7e5e4", side: "🎋", scene: "road",bpm: 150, bgm: [330, 0, 392, 440, 0, 392, 330, 294, 330, 0, 494, 440, 392, 0, 330, 0],
      hero: "🥷", bad: ["🔥", "🗿", "💣"], low: ["🪵", "🪨"], good: ["⭐", "🍙"] },
    "スポーツ・レース": { kind: "dodge", title: "ハイウェイ レース", how: ["車をよけて ⛽ を集めよう"], scoreLabel: "⛽", winText: "ゴール！", loseText: "クラッシュ…", seconds: 30,
      sky: ["#4aa8ff", "#cfeaff"], ground: "#4f9a5b", road: "#3f3f46", line: "#fde047", side: "🌳", scene: "highway",bpm: 160, bgm: [262, 262, 392, 0, 349, 0, 330, 294, 262, 262, 440, 0, 392, 0, 349, 330],
      hero: "🏎️", bad: ["🚙", "🚌", "🚧"], good: ["⛽", "🏁"], power: "⭐", speed: 7, spawnEvery: 0.6 },
    "アドベンチャー": { kind: "dodge", title: "ジャングル探検", how: ["🐍 をよけて 💎 を集めよう"], scoreLabel: "💎", winText: "遺跡に着いた！", loseText: "ひきかえそう…", seconds: 35,
      sky: ["#0f766e", "#a7f3d0"], ground: "#166534", road: "#a16207", line: "#fef3c7", side: "🌴", scene: "path",bpm: 120, bgm: [294, 0, 349, 0, 440, 0, 392, 349, 294, 0, 330, 0, 262, 0, 294, 0],
      hero: "🤠", bad: ["🐍", "🕷️", "🪨"], good: ["💎", "🗝️", "🍌"], power: "🛡️", speed: 5, goodRate: 0.45 },
    "ホラー": { kind: "dodge", title: "まよなかの廊下", how: ["👻 をよけて 🕯️ を集めよう"], scoreLabel: "🕯️", winText: "朝が来た！", loseText: "つかまった…", seconds: 30,
      sky: ["#05010d", "#2a1245"], ground: "#120a1c", road: "#2b2233", line: "#7c3aed", side: "🕯️", scene: "hall",bpm: 90, bgm: [220, 0, 0, 233, 0, 0, 220, 0, 208, 0, 0, 220, 0, 0, 165, 0],
      hero: "🧒", bad: ["👻", "💀", "🦇"], good: ["🕯️", "🔦"], power: "📿", spark: "#c4b5fd", speed: 5.5, speedUp: 0.9 },
    "落ちもの": { kind: "dodge", title: "フルーツ キャッチ", how: ["落ちてくる 🍎 を取ろう", "💣 は取らない"], scoreLabel: "🍎", winText: "大収穫！", loseText: "ばくはつ…", seconds: 30,
      sky: ["#7dd3fc", "#fef9c3"], ground: "#86efac", road: "#fde68a", line: "#f59e0b", side: "🌻", scene: "field",bpm: 140, bgm: [392, 0, 440, 392, 330, 0, 262, 0, 349, 0, 392, 349, 294, 0, 247, 0],
      hero: "🧺", bad: ["💣"], good: ["🍎", "🍊", "🍇", "🍓"], power: "🌈", spark: "#fb7185", goodRate: 0.7, fall: 1, speed: 5, spawnEvery: 0.55 },
    "シューティング": { kind: "shoot", title: "スター ディフェンダー", how: ["👾 を全部うちおとせ"], scoreLabel: "💥", winText: "地球を守った！", loseText: "突破された…", seconds: 30,
      sky: ["#020617", "#1e1b4b"], ground: "#0b1026", road: "#111a3a", line: "#38bdf8", side: "✨", scene: "space",bpm: 170, bgm: [440, 0, 440, 523, 0, 440, 392, 0, 349, 0, 349, 440, 0, 392, 330, 0],
      hero: "🚀", foes: ["👾", "☄️"], tough: ["🛸"], boss: "🐙", power: "🔋", shot: "🔹" },
    "タワーディフェンス": { kind: "shoot", title: "お城をまもれ", how: ["敵の列に 大砲を向けよう"], scoreLabel: "🏆", winText: "守りきった！", loseText: "お城が落ちた…", seconds: 40,
      sky: ["#fbbf24", "#fde68a"], ground: "#65a30d", road: "#a8a29e", line: "#57534e", side: "🚩", scene: "castle",bpm: 110, bgm: [262, 0, 330, 0, 392, 0, 330, 0, 294, 0, 349, 0, 440, 0, 349, 0],
      hero: "🏰", foes: ["🧟", "🐗"], tough: ["👹"], boss: "🐉", power: "🎁", shot: "⚫", speed: 1.8, speedUp: 0.5, spawnEvery: 1, fireEvery: 0.5, lives: 5, scroll: 0.3 },
    "音楽・リズム": { kind: "timing", title: "ビート ロード", how: ["音に合わせて タップ！"], scoreLabel: "🎵", winText: "フルコンボ級！", loseText: "もう一曲…", seconds: 30,
      sky: ["#4c1d95", "#f472b6"], ground: "#1e1b4b", road: "#312e81", line: "#f0abfc", side: "🔊", scene: "stage",bpm: 120, bgm: [392, 0, 494, 0, 587, 0, 494, 0, 440, 0, 523, 0, 659, 0, 523, 0],
      hero: "🎧", notes: ["🎵", "🎶", "🥁"], ring: "#f0abfc", need: 60 },
    "釣り": { kind: "timing", title: "みなとの釣り名人", how: ["魚が輪に来たら その列をタップ"], scoreLabel: "🐟", winText: "大漁だ！", loseText: "ぼうず…", seconds: 30,
      sky: ["#38bdf8", "#e0f2fe"], ground: "#0369a1", road: "#0ea5e9", line: "#bae6fd", side: "⛵", scene: "sea",bpm: 100, bgm: [330, 0, 0, 392, 0, 0, 440, 0, 392, 0, 0, 330, 0, 0, 294, 0],
      hero: "🎣", notes: ["🐟", "🐠", "🦑", "🐡"], ring: "#fef08a", speed: 4.5, every: 1.5, window: 1.2, need: 30, double: 0.1, scroll: 1 },
    "シミュレーション": { kind: "timing", title: "らーめん屋 はんじょう記", how: ["客がカウンターに来たら", "その列をタップして 出そう"], scoreLabel: "🍜", winText: "大はんじょう！", loseText: "お客が帰った…", seconds: 40,
      sky: ["#7c2d12", "#fdba74"], ground: "#78350f", road: "#b45309", line: "#fde68a", side: "🏮", scene: "shop", bpm: 105,bgm: [294, 0, 349, 392, 0, 349, 294, 0, 262, 0, 294, 349, 0, 294, 262, 0],
      hero: "🍜", notes: ["🧑", "👩", "👴", "🧒"], ring: "#fde68a", speed: 4, every: 2, window: 1.2, need: 30, double: 0.1, scroll: 0.5 },
    "RPG": { kind: "duel", title: "まものの塔", how: ["まものを 3 体たおせ（3 体目は ボス）"], scoreLabel: "⚔️", winText: "塔を制覇！", loseText: "ぜんめつ…", seconds: 60,
      sky: ["#1e293b", "#64748b"], ground: "#334155", road: "#475569", line: "#94a3b8", side: "🔥", scene: "dungeon", bpm: 130,bgm: [220, 0, 262, 330, 0, 262, 220, 0, 196, 0, 247, 294, 0, 247, 196, 0],
      hero: "🧙", foes: ["🟢", "🦇", "🐺"], boss: "🐉", moves: MOVES(["⚔️", "こうげき"], ["🔥", "まほう"], ["🧪", "かいふく"]) },
    "格闘": { kind: "duel", title: "ストリート どうじょう", how: ["あいてを 3 人たおせ（3 人目は ボス）"], scoreLabel: "🥊", winText: "チャンピオン！", loseText: "ノックアウト…", seconds: 60,
      sky: ["#b91c1c", "#fca5a5"], ground: "#7f1d1d", road: "#44403c", line: "#fecaca", side: "🏮", scene: "ring", bpm: 150,bgm: [196, 196, 0, 233, 0, 196, 262, 0, 196, 196, 0, 294, 0, 262, 233, 0],
      hero: "🥋", foes: ["🤼", "🦍", "🤖"], boss: "👹", moves: MOVES(["👊", "パンチ"], ["🦵", "大わざ"], ["🧘", "いきを整える"]), button: "#9f1239" },
    "テーブル・カード": { kind: "duel", title: "カード バトル", how: ["カードを 1 枚選んで 勝負", "3 人目は 王さま"], scoreLabel: "🃏", winText: "カードマスター！", loseText: "負けた…", seconds: 60,
      sky: ["#064e3b", "#10b981"], ground: "#065f46", road: "#047857", line: "#a7f3d0", side: "🎴", scene: "table",bpm: 115, bgm: [330, 0, 392, 0, 494, 0, 392, 0, 349, 0, 440, 0, 523, 0, 440, 0],
      hero: "🧑", foes: ["🤡", "🎩"], boss: "👑", moves: MOVES(["🗡️", "剣のカード"], ["🎲", "賭けのカード"], ["💚", "回復のカード"]), button: "#b45309" },
    "パズル": { kind: "memory", title: "ひかりの順番", how: ["5 回そろえたら クリア"], scoreLabel: "🧩", winText: "ひらめいた！", loseText: "こんがらがった…", seconds: 60,
      sky: ["#0c4a6e", "#7dd3fc"], ground: "#075985", road: "#0284c7", line: "#e0f2fe", side: "🔷", scene: "puzzle",bpm: 100, bgm: [262, 0, 0, 330, 0, 0, 392, 0, 330, 0, 0, 262, 0, 0, 196, 0],
      pads: ["🔴", "🟡", "🔵"] },
    "脱出": { kind: "memory", title: "3 つのスイッチの部屋", how: ["合言葉の順にスイッチを押して", "とびらを 5 つ開けよう"], scoreLabel: "🚪", winText: "脱出成功！", loseText: "とじこめられた…", seconds: 60,
      sky: ["#1c1917", "#57534e"], ground: "#292524", road: "#44403c", line: "#fbbf24", side: "🔒", scene: "room",bpm: 95, bgm: [196, 0, 0, 0, 233, 0, 0, 0, 196, 0, 0, 0, 175, 0, 0, 0],
      pads: ["🗝️", "💡", "🔔"], glow: "#fbbf24" }
  };

  /** そのジャンルの設定（共通の初めの値と合わせたもの）。無いジャンルは null。 */
  function sampleConfig(genre) {
    const t = Object.prototype.hasOwnProperty.call(THEMES, genre) ? THEMES[genre] : null;
    if (!t) return null;
    // 題名などジャンルの値を先に、型の初めの値（ジャンルで決めていないもの）を後ろに並べる
    const cfg = { ...t, how: t.how.concat([HOW[t.kind]]) };
    delete cfg.kind;
    delete cfg.scene;   // 場面は CFG ではなく、描き方のコードとして入れる（#121）
    for (const k of Object.keys(DEFAULTS[t.kind])) if (!(k in cfg)) cfg[k] = DEFAULTS[t.kind][k];
    return cfg;
  }

  /** 場面の描き方（var scene）と、それが使う部品の関数だけを並べた JS（#121）。部品が部品を使う分もたどる。知らない名前は road。 */
  function sceneCode(name) {
    const fn = Object.prototype.hasOwnProperty.call(SCENE_FNS, name) ? SCENE_FNS[name] : SCENE_FNS.road;
    const main = "var scene = " + String(fn) + ";";
    const used = new Set();
    for (let grew = true; grew;) {
      grew = false;
      const text = main + "\n" + SCENE_PARTS.filter((f) => used.has(f)).map(String).join("\n");
      for (const f of SCENE_PARTS) if (!used.has(f) && new RegExp("\\b" + f.name + "\\(").test(text)) { used.add(f); grew = true; }
    }
    return "// ---- 場面（このジャンルの背景。#121） ----\n" + SCENE_PARTS.filter((f) => used.has(f)).map(String).join("\n") + "\n" + main + "\n";
  }

  /** 設定を、1 行に 1 つの値で書いた JS にする（AI が 1 行ずつ書き換えられるように）。 */
  function cfgText(cfg) {
    return "var CFG = {\n" + Object.keys(cfg).map((k) => "  " + k + ": " + JSON.stringify(cfg[k])).join(",\n") + "\n};";
  }

  /** そのジャンルのサンプルのゲーム（1 枚の HTML）。無いジャンルは null。 */
  function sampleHtml(genre) {
    const cfg = sampleConfig(genre);
    if (!cfg) return null;
    return (PAGE + sceneCode(THEMES[genre].scene) + PAGE_TAIL)
      .replace("@@TITLE@@", () => cfg.title)
      .replace("@@CFG@@", () => cfgText(cfg))
      .replace("@@GAME@@", () => KINDS[THEMES[genre].kind]);
  }

  const api = { GENRES: Object.keys(THEMES), KINDS: Object.keys(KINDS), SCENES: Object.keys(SCENE_FNS), sceneOf: (genre) => (sampleConfig(genre) ? THEMES[genre].scene : null), kindOf: (genre) => (sampleConfig(genre) ? THEMES[genre].kind : null), sampleConfig, sampleHtml };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL_GAME_SAMPLES = api;
})(typeof window !== "undefined" ? window : globalThis);
