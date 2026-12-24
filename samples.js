// ゲーム工房のサンプルのゲーム（Issue #90）。土台のゲームの「🤖 AI に作ってもらう」のジャンルごとに、はじめから入れておく 1 枚の HTML。
// AI には、このサンプルの「書き換える所だけ」を返してもらう（core.js の SYSTEM_SAMPLE・applyEdits）。HTML を全部書かせないので早い。
// 作り: 共通の部品（平らな場面〔ジャンルごとに 1 つ。#121。#199 で 奥行きのある描き方をやめた〕・絵文字・Web Audio の音・タップ・手ごたえ〔揺れ・ヒットストップ・粒・浮かぶ文字。#104〕）
// ＋ 型（はじめの 6 つ: 走る・よける・うつ・タイミング・たたかい・おぼえる。#121 で 9 つ、#138 でカメラ、#152 でレトロの 5 つ〔ブロックくずし・ピンボール・レトロシューティング・ヘビゲーム・パドルテニス〕を足した）＋ ジャンルごとの設定（CFG）。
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

// ---- 共通の部品（平らな場面・絵文字・音・タップ） ----
var cv = document.getElementById("c"), g = cv.getContext("2d");
var W = 0, H = 0, DPR = 1;
var HOR = 0.36, FAR = 12, HZ = 0.6, LX = [-1, 0, 1];   // 空の色が変わり終わる高さ・いちばん遠く・自分のいる所（z）・3 つの列の横の位置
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
// 平らな画面の場所（#199）: x は横（-1・0・1 が 3 つの列）、y は高さ、z は自分からの遠さ（遠いほど上）。遠くても大きさは変わらない。
// 場面ごとの置き方は VIEW（y 0 の所の高さ・step z 1 つで上がる分・x 列の間の広さ・k 絵の大きさ）
function proj(x, y, z) {
  var road = Math.min(W * 0.3, H * 0.34);
  return { x: W / 2 + x * road * VIEW.x, y: H * (VIEW.y - z * VIEW.step) - y * road * VIEW.k, k: VIEW.k };
}
function sprite(ch, x, y, z, size) {   // 絵文字を平らに置く（影は付けない）
  if (!ch) return;
  var p = proj(x, y, z), s = size * p.k * unit() / 20;
  if (s < 3) return;
  g.fillStyle = "#000"; g.font = s + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.fillText(ch, p.x, p.y);
}
function drawAll(items) {   // 遠い物から順に描く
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
`;

  // ---- 場面（Issue #121）: ジャンルごとに背景の作りを変える（前はどのジャンルも同じ「奥へのびる道」で、どれも同じに見えた）。
  // ここの関数はこのファイルでは呼ばない。sampleHtml が、そのジャンルの場面（SCENE_FNS の 1 つ）と、それが使う部品だけを
  // 文字にして（toString）サンプルの HTML へ入れる（全部の場面を入れると、AI へ送る量が増えるため）。
  // #199: どの場面も平らに描く（遠くを小さくしない・影や壁の奥行きを付けない）。画面の割り付け（上から見た道・正面のお店・水の中の断面 など）を場面ごとに変える。
  /* eslint-disable no-unused-vars, no-undef */
function scR(i) { var v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v); }   // 毎回同じになる乱れ（0〜1）
function scX(x) { return proj(x, 0, 0).x; }   // 列の場所（-1・0・1）の 画面の横の場所
function scFill(c, y0, y1) { g.fillStyle = c; g.fillRect(0, H * y0, W, H * (y1 - y0) + 1); }   // 横いっぱいの 色の帯（高さは 0〜1）
function scCol(c, x0, x1) { g.fillStyle = c; g.fillRect(scX(x0), 0, scX(x1) - scX(x0), H); }   // 縦いっぱいの 色の帯
function scBand(s, f) {   // 上から見た画面の 横の区切りごとに f(上の端, 高さ, 縞の番号)。s が増えると 下へ流れる（物の動きと同じ速さ）
  var h = 0.8 * VIEW.step * H, whole = Math.floor(s), part = s - whole;
  for (var i = Math.ceil(H / h) + 1; i >= -2; i--) f(H * VIEW.y - (i + 1 - part) * h, h, i + whole);
}
function scLine(a, b, w) { g.lineWidth = w; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
function scEmoji(ch, x, y, size) { g.fillStyle = "#000"; g.font = size + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, x, y); }
function scSides(s, x, every) {   // 両わきを流れる CFG.side（every 区切りごと）
  scBand(s, function (y, h, k) { if (k % every === 0) { scEmoji(CFG.side, scX(-x), y, unit() * 1.7); scEmoji(CFG.side, scX(x), y, unit() * 1.7); } });
}
function scStars(s, n, c) {   // 上から下へ流れる星（宇宙）
  g.fillStyle = c;
  for (var i = 0; i < n; i++) { var r = 1 + scR(i + 90) * 2; g.globalAlpha = 0.3 + 0.6 * scR(i + 20); g.fillRect(scR(i) * W, (scR(i + 50) * H + s * unit() * (0.4 + r * 0.3)) % H, r, r); }
  g.globalAlpha = 1;
}
function scBeams(c, n, sway) {   // 上から照らすライト（カメラの部屋）
  g.fillStyle = c; g.globalAlpha = 0.16;
  for (var i = 0; i < n; i++) {
    var x = W * (i + 0.5) / n, d = Math.sin(T * 1.3 + i * 2) * W * sway;
    g.beginPath(); g.moveTo(x - 8, 0); g.lineTo(x + 8, 0); g.lineTo(x + d + W * 0.14, H * 0.9); g.lineTo(x + d - W * 0.14, H * 0.9); g.closePath(); g.fill();
  }
  g.globalAlpha = 1;
}
function scEq(c, y) {   // 拍に合わせて動く棒（舞台）。y は 棒の下の端
  var n = 18, w = W / n;
  g.fillStyle = c; g.globalAlpha = 0.45;
  for (var i = 0; i < n; i++) { var h = H * 0.12 * (0.3 + 0.7 * Math.abs(Math.sin(T * 5 + i * 1.3) * Math.sin(T * 2.1 + i))); g.fillRect(i * w + 2, y - h, w - 4, h); }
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
const SCENE_PARTS = [scR, scX, scFill, scCol, scBand, scLine, scEmoji, scSides, scStars, scBeams, scEq, scCrowd, scClouds];
// 場面ごとの 物の置き方（#199。proj が使う VIEW）: y は z が 0 の所の高さ・step は z 1 つで上がる分（画面の高さに対する割合）・x は列の間の広さ・k は絵の大きさ。
// 無い場面は FLAT（手ごたえの部品を 画面の場所で使うだけの場面。各型の at() と同じ場所になる）
const FLAT = { y: 0.92, step: 0.07, x: 1, k: 1 };
const SCENE_VIEW = {
  road: { y: 0.92, step: 0.07, x: 0.8, k: 0.6 },
  highway: { y: 0.92, step: 0.07, x: 0.8, k: 0.6 },   // 上から見た道（12 先が 画面の上の端）
  path: { y: 0.92, step: 0.13, x: 1, k: 0.6 },        // 上から見た地図（分かれ道の先が 画面のまん中）
  hall: { y: 0.92, step: 0.06, x: 0.9, k: 0.6 },
  room: { y: 0.92, step: 0.13, x: 1, k: 0.6 },        // 正面から見た部屋（調べる物が 床のきわに並ぶ）
  space: { y: 0.92, step: 0.07, x: 1, k: 0.6 },
  stage: { y: 0.92, step: 0.07, x: 1, k: 0.6 },
  sea: { y: 0.5, step: -0.07, x: 1, k: 0.6 },         // 水の中の断面（z が増えるほど 深い）
  shop: { y: 0.92, step: 0.13, x: 0.8, k: 0.55 },     // 正面から見たお店（客は カウンターの向こう・台は 手前）
  dungeon: { y: 0.92, step: 0.2375, x: 1, k: 0.42 },
  ring: { y: 0.62, step: 0, x: 1, k: 0.4 },           // 横から見たリング（2 人は 同じ床の線に立つ）
  table: { y: 0.92, step: 0.149, x: 1, k: 0.28 },
  puzzle: { y: 0.92, step: 0.24, x: 0.68, k: 0.5 }
};
const SCENE_FNS = {   // 場面の名前 → 描き方（THEMES の scene で選ぶ）
  road: function (s) {   // 上から見た道（両わきの 2 色の縞・流れる絵文字）。知らない名前のときの代わり
    scFill(CFG.ground, 0, 1); scCol(CFG.road, -1.5, 1.5);
    scBand(s, function (y, h, k) { g.fillStyle = k % 2 ? CFG.line : "rgba(0,0,0,0.35)"; g.fillRect(scX(-1.6), y, scX(-1.5) - scX(-1.6), h); g.fillRect(scX(1.5), y, scX(1.6) - scX(1.5), h); });
    scSides(s, 1.87, 3);
  },
  street: function (s) {   // 横から見た 街の試合場（遠くのビルと窓・ゆれる客・石の地面。#121 の返事）。地面の高さは H * 0.72
    var gy = H * 0.72, i, w = W / 9;
    g.fillStyle = CFG.sky[1]; g.fillRect(0, H * HOR, W, gy - H * HOR + 1);
    for (i = 0; i < 10; i++) {   // 遠くのビル
      var x = (i - 0.5) * w + Math.sin(s * 0.3) * 4, h = H * (0.18 + 0.22 * scR(i + 70));
      g.fillStyle = CFG.ground; g.globalAlpha = 0.75; g.fillRect(x, gy - h, w * 0.92, h); g.globalAlpha = 1;
      g.fillStyle = CFG.line;
      for (var r = 0; r < 4; r++) for (var c = 0; c < 2; c++) if (scR(i * 9 + r * 2 + c) > 0.45) { g.globalAlpha = 0.5; g.fillRect(x + w * (0.18 + c * 0.4), gy - h + h * (0.1 + r * 0.2), w * 0.18, h * 0.08); }
      g.globalAlpha = 1;
    }
    scCrowd("rgba(0,0,0,0.45)", gy - H * 0.005);
    g.fillStyle = CFG.road; g.fillRect(0, gy, W, H - gy);
    g.fillStyle = CFG.line; g.fillRect(0, gy, W, Math.max(2, H * 0.006));
    g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 2;
    for (i = 0; i <= 8; i++) scLine({ x: i * W / 8, y: gy }, { x: i * W / 8, y: H }, 2);   // 石だたみの目地（まっすぐ。#199）
    for (i = 1; i < 4; i++) scLine({ x: 0, y: gy + i * H * 0.07 }, { x: W, y: gy + i * H * 0.07 }, 2);
  },
  highway: function (s) {   // 真上から見た高速道路（草の縞・列の間の破線・白い端の線・流れる木）
    scFill(CFG.ground, 0, 1);
    scBand(s, function (y, h, k) { if (k % 2) { g.fillStyle = "rgba(255,255,255,0.1)"; g.fillRect(0, y, W, h); } });
    scCol(CFG.road, -1.6, 1.6); scCol("#e5e7eb", -1.55, -1.48); scCol("#e5e7eb", 1.48, 1.55);
    scBand(s, function (y, h, k) { if (k % 2) { g.fillStyle = CFG.line; g.fillRect(scX(-0.5) - 2, y, 4, h); g.fillRect(scX(0.5) - 2, y, 4, h); } });
    scSides(s, 1.87, 4);
  },
  path: function () {   // 上から見た 森の地図（まん中から 3 本に分かれて また集まる土の道・まわりの木）
    scFill(CFG.ground, 0, 1);
    var i, j, u = unit(), a = proj(0, 0, 0.4), b = proj(0, 0, 4.2);
    g.fillStyle = CFG.sky[1]; g.globalAlpha = 0.25;
    for (i = 0; i < 60; i++) g.fillRect(scR(i) * W, scR(i + 200) * H, u * 0.3, u * 0.3);
    g.globalAlpha = 1; g.lineCap = "round"; g.lineJoin = "round";
    for (j = 0; j < 2; j++) for (i = -1; i < 2; i++) {   // 道（ふちの色 → 土の色）
      var c = proj(i, 0, 1.6), d = proj(i, 0, 3.2);
      g.strokeStyle = j ? CFG.road : CFG.line; g.lineWidth = u * (j ? 2.2 : 2.7);
      g.beginPath(); g.moveTo(a.x, H * 1.1); g.lineTo(a.x, a.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.lineTo(b.x, b.y); g.stroke();
    }
    for (i = 0; i < 14; i++) scEmoji(CFG.side, W * (i % 2 ? 0.93 + 0.07 * scR(i) : 0.07 * scR(i)), H * (i + 0.5) / 14, u * 2);
    for (i = 0; i < 7; i++) scEmoji(CFG.side, W * (i + 0.5) / 7, H * (0.1 + 0.05 * scR(i + 40)), u * 2);
  },
  hall: function (s) {   // 上から見た 夜の廊下（板の床・赤いじゅうたん・両わきの壁と明かり・ときどき暗くなる）
    scFill(CFG.ground, 0, 1); scCol(CFG.road, -1.3, 1.3);
    scBand(s, function (y, h) { g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(scX(-1.3), y, scX(1.3) - scX(-1.3), 2); });
    scCol("rgba(120,0,20,0.5)", -0.45, 0.45); scCol(CFG.line, -1.34, -1.3); scCol(CFG.line, 1.3, 1.34);
    scSides(s, 1.52, 4);
    if (Math.sin(T * 11) + Math.sin(T * 6.7) > 1.75) scFill("rgba(0,0,0,0.45)", 0, 1);
  },
  room: function () {   // 正面から見た部屋（縞の壁紙・まど・とびら・板の床）
    scFill(CFG.road, 0, 0.56);
    var i, n = 12, u = unit(), dx = scX(0.5);
    g.fillStyle = "rgba(255,255,255,0.06)";
    for (i = 0; i < n; i += 2) g.fillRect(i * W / n, 0, W / n, H * 0.56);
    g.fillStyle = CFG.sky[1]; g.fillRect(scX(-0.5) - u * 1.6, H * 0.36, u * 3.2, u * 3);   // まど
    g.strokeStyle = CFG.line; g.lineWidth = 3; g.strokeRect(scX(-0.5) - u * 1.6, H * 0.36, u * 3.2, u * 3);
    g.fillStyle = "#78350f"; g.fillRect(dx - u * 1.6, H * 0.56 - u * 5, u * 3.2, u * 5); g.strokeRect(dx - u * 1.6, H * 0.56 - u * 5, u * 3.2, u * 5);   // とびら
    g.fillStyle = CFG.line; g.fillRect(dx + u * 0.8, H * 0.56 - u * 2.5, u * 0.4, u * 0.4);
    scFill(CFG.ground, 0.56, 1); scFill(CFG.line, 0.56, 0.565);
    g.strokeStyle = "rgba(255,255,255,0.1)";
    for (i = 1; i < 6; i++) scLine({ x: 0, y: H * (0.56 + i * 0.075) }, { x: W, y: H * (0.56 + i * 0.075) }, 2);
  },
  field: function () {   // 横から見た畑（空と雲・まるい木の並び・よこの うねの縞・下の花）
    scClouds("☁️", 3);
    var i;
    g.fillStyle = CFG.line; g.globalAlpha = 0.45;
    for (i = 0; i < 9; i++) { g.beginPath(); g.arc((i + 0.5) * W / 9, H * 0.44, W / 14, 0, 6.3); g.fill(); }
    g.globalAlpha = 1;
    for (i = 0; i < 8; i++) scFill(i % 2 ? CFG.road : CFG.ground, 0.44 + i * 0.07, 0.51 + i * 0.07);
    for (i = 0; i < 8; i++) scEmoji(CFG.side, (i + 0.5) * W / 8, H * 0.965, unit() * 1.6);
  },
  space: function (s) {   // 上から見た宇宙（下へ流れる星・まるい惑星・列の点線）
    scFill(CFG.sky[0], 0, 1);
    g.fillStyle = CFG.line; g.globalAlpha = 0.25; g.beginPath(); g.arc(W * 0.8, H * 0.2, Math.min(W, H) * 0.12, 0, 6.3); g.fill(); g.globalAlpha = 1;
    scStars(s, 70, "#fff");
    scBand(s, function (y, h) { g.fillStyle = CFG.line; g.globalAlpha = 0.3; for (var i = -1; i < 2; i++) g.fillRect(scX(i) - 1, y, 2, h * 0.25); });
    g.globalAlpha = 1;
  },
  map: function () {   // 上から見た 野原（草の地・草の点・ちらばる木の絵文字。曲がった道・空き地・城は 型 build が描く。#186 で 前の castle〔3 本の道を奥から見る〕から替えた）
    g.fillStyle = CFG.ground; g.fillRect(0, 0, W, H);
    var u = unit(), i;
    g.fillStyle = CFG.sky[1]; g.globalAlpha = 0.3;
    for (i = 0; i < 70; i++) g.fillRect(scR(i) * W, scR(i + 200) * H, u * 0.25, u * 0.25);
    g.globalAlpha = 0.6; g.fillStyle = "#000"; g.font = (u * 1.4) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (i = 0; i < 10; i++) g.fillText(CFG.side, scR(i + 7) * W, scR(i + 31) * H);
    g.globalAlpha = 1;
  },
  stage: function (s) {   // 音ゲームの画面（正面から見た 3 本の列・下へ流れる拍の線・合わせる線・うしろで動く棒）
    scFill(CFG.ground, 0, 1); scEq(CFG.line, H * 0.5); scEq(CFG.line, H);
    var i, hit = proj(0, 0, HZ).y;
    for (i = -1; i < 2; i++) { scCol(i ? CFG.road : CFG.sky[0], i - 0.48, i + 0.48); scCol(CFG.line, i - 0.48, i - 0.46); scCol(CFG.line, i + 0.46, i + 0.48); }
    scBand(s, function (y, h, k) { if (k % 2) { g.fillStyle = "rgba(255,255,255,0.15)"; g.fillRect(scX(-1.48), y, scX(1.48) - scX(-1.48), 2); } });
    g.fillStyle = CFG.line; g.fillRect(scX(-1.48), hit + 4, scX(1.48) - scX(-1.48), 4);
    for (i = -1; i < 2; i += 2) scEmoji(CFG.side, W / 2 + i * W * 0.44, H * 0.96, unit() * (1.6 + 0.3 * Math.abs(Math.sin(T * 6))));
  },
  sea: function () {   // 海を 横から切った断面（空と雲・波の線・深いほど濃い水・右へ深くなる砂の底・まん中の舟）
    scClouds("☁️", 3);
    scFill(CFG.ground, 0.5, 1); scFill("rgba(0,0,0,0.15)", 0.66, 1); scFill("rgba(0,0,0,0.2)", 0.8, 1);
    var i, u = unit();
    g.fillStyle = "#d6b98c"; g.beginPath(); g.moveTo(0, H * 0.7); g.lineTo(W * 0.35, H * 0.78); g.lineTo(W, H * 0.93); g.lineTo(W, H); g.lineTo(0, H); g.closePath(); g.fill();   // 砂の底
    for (i = 0; i < 5; i++) scEmoji("🌿", W * (0.08 + i * 0.21), H * (0.75 + i * 0.048), u * 1.2);
    g.strokeStyle = CFG.line; g.lineWidth = 3; g.beginPath(); g.moveTo(0, H * 0.5);
    for (i = 0; i <= 40; i++) g.lineTo(i * W / 40, H * 0.5 + Math.sin(i * 0.9 + T * 2) * u * 0.2);
    g.stroke();
    scEmoji(CFG.side, W * (0.12 + 0.03 * Math.sin(T * 0.4)), H * 0.5 - u * 0.7, u * 1.6);
    g.fillStyle = "#92400e"; g.beginPath(); g.moveTo(W / 2 - u * 3, H * 0.5); g.lineTo(W / 2 + u * 3, H * 0.5); g.lineTo(W / 2 + u * 2, H * 0.5 + u * 1.3); g.lineTo(W / 2 - u * 2, H * 0.5 + u * 1.3); g.closePath(); g.fill();   // 舟
  },
  shop: function () {   // 正面から見たお店（壁・のれん・ちょうちん・木のカウンター・手前の台所のタイル）
    scFill(CFG.sky[1], 0, 0.505);
    var i, j, n = 6, u = unit(), w = W * 0.76 / n;
    g.fillStyle = "rgba(0,0,0,0.06)";
    for (i = 0; i < 10; i += 2) g.fillRect(i * W / 10, 0, W / 10, H * 0.505);
    g.fillStyle = CFG.ground; g.fillRect(W * 0.1, H * 0.235, W * 0.8, 4);   // のれんの さお
    g.fillStyle = CFG.sky[0];
    for (i = 0; i < n; i++) g.fillRect(W * 0.12 + i * w + 1, H * 0.24, w - 2, H * 0.06);
    scEmoji(CFG.side, W * 0.05, H * 0.26, u * 1.8); scEmoji(CFG.side, W * 0.95, H * 0.26, u * 1.8);
    scFill(CFG.road, 0.505, 0.62); scFill(CFG.ground, 0.505, 0.525);   // カウンター
    scFill("#e7e5e4", 0.62, 1);
    g.strokeStyle = "rgba(0,0,0,0.12)";
    for (j = 0; j < 7; j++) scLine({ x: 0, y: H * (0.62 + j * 0.06) }, { x: W, y: H * (0.62 + j * 0.06) }, 2);
    for (i = 0; i <= 10; i++) scLine({ x: i * W / 10, y: H * 0.62 }, { x: i * W / 10, y: H }, 2);
    scFill(CFG.ground, 0.79, 0.86);   // 台を のせる 調理台
  },
  dungeon: function () {   // 正面から見た 塔の中（れんがの壁・左右のたいまつ・石の床）
    scFill(CFG.road, 0, 0.53);
    var i, j, u = unit(), bh = H * 0.053, bw = W / 6;
    g.strokeStyle = CFG.ground;
    for (j = 0; j < 10; j++) {
      scLine({ x: 0, y: j * bh }, { x: W, y: j * bh }, 2);
      for (i = 0; i < 7; i++) scLine({ x: (i + (j % 2) / 2) * bw, y: j * bh }, { x: (i + (j % 2) / 2) * bw, y: (j + 1) * bh }, 2);
    }
    for (i = 0; i < 2; i++) {
      var x = W * (i ? 0.9 : 0.1), r = u * (2 + 0.3 * Math.sin(T * 9 + i));
      g.fillStyle = "rgba(255,190,90,0.25)"; g.beginPath(); g.arc(x, H * 0.36, r, 0, 6.3); g.fill(); scEmoji(CFG.side, x, H * 0.36, u * 1.8);
    }
    scFill(CFG.ground, 0.53, 1); scFill(CFG.line, 0.53, 0.536);
  },
  ring: function () {   // 横から見た 試合のリング（客席・3 本のロープ・左右の柱・マット）
    scFill(CFG.ground, 0, 1); scCrowd("rgba(0,0,0,0.3)", H * 0.42); scCrowd("rgba(0,0,0,0.5)", H * 0.47);
    g.strokeStyle = CFG.line;
    for (var j = 1; j <= 3; j++) scLine({ x: 0, y: H * (0.6 - j * 0.045) }, { x: W, y: H * (0.6 - j * 0.045) }, 4);
    g.fillStyle = "#d4d4d8"; g.fillRect(W * 0.02, H * 0.44, W * 0.025, H * 0.16); g.fillRect(W * 0.955, H * 0.44, W * 0.025, H * 0.16);
    scFill(CFG.road, 0.6, 0.65); scFill(CFG.sky[0], 0.65, 1); scFill(CFG.line, 0.65, 0.655);
  },
  table: function () {   // 真上から見た カードの台（緑の布・木のふち・内がわの線・四すみの絵文字）
    scFill(CFG.road, 0, 1);
    var u = unit(), i;
    g.strokeStyle = CFG.line; g.globalAlpha = 0.4; g.lineWidth = 2; g.strokeRect(u * 1.6, u * 1.6, W - u * 3.2, H - u * 3.2); g.globalAlpha = 1;
    g.strokeStyle = "#78350f"; g.lineWidth = u * 1.4; g.strokeRect(0, 0, W, H);
    g.globalAlpha = 0.5;
    for (i = 0; i < 4; i++) scEmoji(CFG.side, i % 2 ? W - u * 3 : u * 3, H * (i < 2 ? 0.2 : 0.78), u * 1.8);
    g.globalAlpha = 1;
  },
  puzzle: function () {   // 平らな もようの壁（2 色の升目・浮かんで回る四角）
    scFill(CFG.ground, 0, 1);
    var n = 6, w = W / n, m = Math.ceil(H / w), c, r;
    g.fillStyle = CFG.road; g.globalAlpha = 0.5;
    for (r = 0; r < m; r++) for (c = 0; c < n; c++) if ((r + c) % 2) g.fillRect(c * w, r * w, w, w);
    g.strokeStyle = CFG.line; g.lineWidth = 3; g.globalAlpha = 0.6;
    for (var i = 0; i < 6; i++) {
      var x = W * scR(i + 30), y = H * HOR * (0.2 + 0.6 * scR(i + 40)) + Math.sin(T + i) * 8, r = unit() * (0.6 + scR(i)), a = T * (0.5 + scR(i + 60));
      g.beginPath();
      for (var j = 0; j < 4; j++) { var q = a + j * 1.5708; if (j) g.lineTo(x + Math.cos(q) * r, y + Math.sin(q) * r); else g.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); }
      g.closePath(); g.stroke();
    }
    g.globalAlpha = 1;
  },
  mirror: function () {   // カメラの部屋（たての縞の壁・上からのライト）。カメラが映ると その上に 自分の姿が重なる（#138）
    scFill(CFG.ground, 0, 1);
    g.fillStyle = CFG.road; g.globalAlpha = 0.6;
    for (var i = 0; i < 10; i += 2) g.fillRect(i * W / 10, 0, W / 10, H);
    g.globalAlpha = 1;
    scBeams(CFG.line, 3, 0.2);
  },
  arcade: function (s) {   // むかしの ゲーム機の画面（暗い地・ゆっくり流れる うすい升目・走査線・ふちの光・下のすみの絵文字。#152）
    g.fillStyle = CFG.ground; g.fillRect(0, 0, W, H);
    var u = unit() * 2, x, y;
    g.strokeStyle = CFG.road; g.globalAlpha = 0.5; g.lineWidth = 1; g.beginPath();
    for (x = (W / 2) % u; x < W; x += u) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (y = (s * 12) % u; y < H; y += u) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
    g.globalAlpha = 0.12; g.fillStyle = "#000";
    for (y = 0; y < H; y += 4) g.fillRect(0, y, W, 2);
    g.globalAlpha = 0.5; g.font = u + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(CFG.side, u, H - u); g.fillText(CFG.side, W - u, H - u);
    g.globalAlpha = 1;
    g.strokeStyle = CFG.line; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, H - 3);
  },
  pintable: function (s) {   // ピンボールの台（暗い部屋・たてに長い台の面・ゆれる輪の もよう・ふちの光。#152）。台の幅は 型 pinball の tbl() と同じ
    g.fillStyle = CFG.ground; g.fillRect(0, 0, W, H);
    var tw = Math.min(W, H * 0.62), x0 = (W - tw) / 2, i, gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, CFG.sky[0]); gr.addColorStop(1, CFG.sky[1]);
    g.fillStyle = gr; g.fillRect(x0, 0, tw, H);
    g.strokeStyle = CFG.road; g.lineWidth = 2; g.globalAlpha = 0.3;
    for (i = 0; i < 4; i++) { g.beginPath(); g.arc(x0 + tw / 2, H * 0.4, tw * (0.14 + i * 0.1) + Math.sin(s * 2 + i) * 3, 0, 6.3); g.stroke(); }
    g.globalAlpha = 0.6; g.fillStyle = "#000"; g.font = (tw * 0.07) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(CFG.side, x0 + tw * 0.08, H * 0.6); g.fillText(CFG.side, x0 + tw * 0.92, H * 0.6);
    g.globalAlpha = 1;
    g.strokeStyle = CFG.line; g.lineWidth = 4; g.strokeRect(x0 + 2, 2, tw - 4, H + 8);
  },
  nightsky: function (s) {   // 夜空（上から下への ぼかし・またたく星・下の地面と その線。#152 の返事）
    var gr = g.createLinearGradient(0, 0, 0, H), i;
    gr.addColorStop(0, CFG.sky[0]); gr.addColorStop(1, CFG.sky[1]);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = "#ffffff";
    for (i = 0; i < 50; i++) { g.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(s * 1.5 + i)); g.fillRect(scR(i) * W, scR(i + 100) * H * 0.9, 2, 2); }
    g.globalAlpha = 1;
    g.fillStyle = CFG.ground; g.fillRect(0, H * 0.94, W, H * 0.06);
    g.fillStyle = CFG.line; g.fillRect(0, H * 0.94, W, 2);
  },
  garden: function () {   // 庭（草の地に ちらばる 絵文字の花。盤の升目は 型 snake が描く。#152 の返事）
    g.fillStyle = CFG.ground; g.fillRect(0, 0, W, H);
    g.fillStyle = "#000"; g.globalAlpha = 0.55; g.font = (unit() * 1.3) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (var i = 0; i < 12; i++) g.fillText(CFG.side, scR(i + 5) * W, scR(i + 25) * H);
    g.globalAlpha = 1;
  },
  court: function () {   // コート（暗い地・まん中の点線・ふちの線。#152 の返事）
    g.fillStyle = CFG.ground; g.fillRect(0, 0, W, H);
    var n = 12, w = W / n, i;
    g.fillStyle = CFG.road;
    for (i = 0; i < n; i++) g.fillRect(i * w + w * 0.25, H * 0.5, w * 0.5, 4);
    g.strokeStyle = CFG.road; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, H - 3);
  }
};
  /* eslint-enable no-unused-vars, no-undef */

  // PAGE の続き（場面の部品のあと）
  const PAGE_TAIL = String.raw`function drawWorld(scroll) {   // 空と、このジャンルの場面（scene。#121。#199 から 平ら）
  var sky = g.createLinearGradient(0, 0, 0, H * HOR);
  sky.addColorStop(0, CFG.sky[0]); sky.addColorStop(1, CFG.sky[1]);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  scene(scroll || 0);
}

// 手ごたえ（どの型も使う）: 当たったら画面が揺れて一瞬止まり、赤く光って粒が飛ぶ。取ったら粒と「+1」が浮かぶ
var fx = [], pops = [], shakeT = 0, shakeA = 0, stopT = 0, flashT = 0, flashC = "#fff";
function burst(x, y, z, color, n) {   // proj の場所から、画面の上で粒を飛ばす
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
function ring(x, z, color, r) {   // 絵のうしろの まるい印（危ない物が来る知らせ・守りの印。#113）。r は列の幅を 1 とした半径
  var p = proj(x, 0, z), s = (r || 0.5) * Math.min(W * 0.3, H * 0.34) * p.k;
  g.fillStyle = color; g.beginPath(); g.arc(p.x, p.y - unit() * p.k * 1.6, s, 0, 6.3); g.fill();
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
function begin() { state = "play"; score = 0; timeLeft = CFG.seconds; T = 0; dist = 0; lane = 1; beat = 0; fx = []; pops = []; stopT = 0; metaGot = []; game.start(); sfx("tap"); }
function finish(win, msg) {
  if (state !== "play") return;
  state = "end"; won = win; endMsg = msg || ""; endAt = Date.now(); sfx(win ? "win" : "lose");
  metaPost({ clMetaPlay: { game: CFG.title, score: score, win: !!win } });
}
// あそびの記録（#185）: 親が Lv・🔥・お題・🎁 を数えて返す文を、始めと終わりの画面に出す
var metaSum = [], metaGot = [];
function metaPost(m) { try { if (window.parent && window.parent !== window) window.parent.postMessage(m, "*"); } catch (e) {} }
window.addEventListener("message", function (e) {
  var d = e.data, p;
  if (e.source !== window.parent || !d || !Array.isArray(d.clMetaLines)) return;
  metaSum = d.clMetaLines.slice(0, 3).map(String);
  if (!Array.isArray(d.clMetaGotLines)) return;
  metaGot = d.clMetaGotLines.slice(0, 5).map(String);
  p = d.clMetaGot && d.clMetaGot.prize;
  tone(988, 0.15, "square", 0.15, 0, 0.8); if (p && p.rarity) tone(1568, 0.3, "square", 0.15, 0, 0.95);
});
metaPost({ clMetaWanted: CFG.title });
function press(i) {
  if (state === "title") { begin(); return; }
  if (state === "end") { if (Date.now() - endAt > 700) begin(); return; }
  if (game.press) { game.press(i); return; }
  lane = Math.max(0, Math.min(2, i)); game.tap(lane);
}
function onDown(px, py, id) {
  if (px > W - 56 && py < 56) { toggleMute(); return; }
  if (game.touch && state === "play") { game.touch(px, py, true, id); return; }   // 画面のボタンで動かす型（#121。押している間を受ける）
  press(px < W / 3 ? 0 : px < W * 2 / 3 ? 1 : 2);
}
function onUp(px, py, id) { if (game.touch && state === "play") game.touch(px, py, false, id); }
var lastDown = 0;
cv.addEventListener("pointerdown", function (e) { lastDown = Date.now(); safe(function () { onDown(e.clientX, e.clientY, e.pointerId); }); });
cv.addEventListener("touchstart", function (e) {   // pointerdown が来ない端末のため
  if (Date.now() - lastDown < 500) return;
  lastDown = Date.now();
  var t = e.changedTouches[0];
  safe(function () { onDown(t.clientX, t.clientY, t.identifier); });
}, { passive: true });
cv.addEventListener("pointerup", function (e) { safe(function () { onUp(e.clientX, e.clientY, e.pointerId); }); });
cv.addEventListener("pointercancel", function (e) { safe(function () { onUp(e.clientX, e.clientY, e.pointerId); }); });
cv.addEventListener("pointerup", unlock);
cv.addEventListener("touchend", unlock, { passive: true });
cv.addEventListener("click", unlock);
window.addEventListener("pointerup", unlock);
window.addEventListener("touchend", unlock, { passive: true });
window.addEventListener("keydown", function (e) {
  var k = e.key;
  safe(function () {
    if (k === "m" || k === "M") toggleMute();
    else if (state === "play" && game.key && game.key(k, true)) { /* その型が受けた */ }
    else if (k === "ArrowLeft") press(game.press ? 0 : lane - 1);   // game.press がある型は、左・まん中・右の場所で受ける
    else if (k === "ArrowRight") press(game.press ? 2 : lane + 1);
    else if (k === " " || k === "Enter" || k === "ArrowUp") press(game.press ? 1 : lane);
    else if (k === "1" || k === "2" || k === "3") press(Number(k) - 1);
    else return;
    unlock(); e.preventDefault();
  });
});
window.addEventListener("keyup", function (e) { safe(function () { if (game.key) game.key(e.key, false); }); });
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
      for (i = 0; i < metaSum.length; i++) text(metaSum[i], W / 2, H * 0.64 + i * u * 1.1, fitSize(metaSum[i], u * 0.8), i > 1 ? "#ffb35c" : "#d8f3ff");
      text("タップでスタート", W / 2, H * 0.8, u * 1.2, "#9be7ff");
    } else {
      var head = won ? CFG.winText : CFG.loseText, line = CFG.scoreLabel + " " + score + (endMsg ? " " + endMsg : "");
      text(head, W / 2, H * 0.3, fitSize(head, u * 2), won ? "#ffe27a" : "#ff9a8a");
      text(line, W / 2, H * 0.48, fitSize(line, u * 1.3), "#fff");
      for (i = 0; i < Math.min(metaGot.length, H < 450 ? 4 : 5); i++) text(metaGot[i], W / 2, H * 0.56 + i * u * 1.15, fitSize(metaGot[i], u * 0.85), i ? "#fff" : "#ffe27a");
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
        var lx = W * (i + 0.5) / 10, ly = H * ((T * 2.2 + i * 0.37) % 1);
        g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, ly + u * 4); g.stroke();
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
      g.beginPath(); g.arc(p.x, p.y - u * 0.9, r, 0, 6.3);
      if (flash[i] > 0) { g.fillStyle = CFG.ring; g.globalAlpha = 0.7; g.fill(); g.globalAlpha = 1; }
      g.lineWidth = near ? 7 : 4; g.strokeStyle = CFG.ring; g.stroke();
    }
    var items = notes.map(function (n) { return { ch: n.ch, x: LX[n.lane], y: 0, z: n.z, size: 85 }; });
    items.push({ ch: CFG.hero, x: 0, y: fever() ? Math.abs(Math.sin(T * 10)) * 0.15 : 0, z: -0.9, size: 70 });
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
};`,

    brawl: String.raw`// 横から見た 1 対 1 のアクション（Issue #121 の 2 つめの返事。対戦格闘の定番の形: 上に 2 人の体力の棒、下に 画面のボタン）。
// 左下の ◀ ▶ を押している間 歩く。右下の ⤴ ジャンプ・👊 パンチ（はやい・近い）・🦵 キック（おそい・とどく）・💥 必殺（ゲージ満タンで 気の玉 CFG.ball）。
// あいてと反対の向きを 押している間は ガード。あいては わざの前に ❗ を出す。続けて当てると コンボで 力が増える。当てる・防ぐと ゲージがたまる。
// あいて（CFG.foes）を たおすと 次へ、CFG.need 人目は ボス（CFG.boss。気の玉 CFG.foeBall も うつ。ジャンプで よける）。PC は ← → 歩く・↑ か スペース ジャンプ・Z パンチ・X キック・C 必殺
var P = null, F = null, balls = [], level = 0, meter = 0, hits = 0, hitsT = 0, best = 0, msg = "", msgT = 0, dieT = 0, held = { L: false, R: false }, touches = {};
var MOVE = { P: { pre: 0.06, act: 0.12, rest: 0.14, reach: 0.8, dmg: 3 }, K: { pre: 0.14, act: 0.14, rest: 0.22, reach: 1.05, dmg: 5 } };
var BTN = { L: "◀", R: "▶", J: "⤴", P: "👊", K: "🦵", S: "💥" };
function GY() { return H * 0.72; }   // 地面の高さ（場面 street と同じ）
function CS() { return Math.min(H * 0.17, W * 0.24); }   // 人の大きさ（px）
function btn(id) {   // ボタンの場所。左下に ◀ ▶、右下に ⤴ 💥（上の段）と 👊 🦵（下の段）
  var s = Math.min(W * 0.16, H * 0.11), y0 = H - s * 1.15;
  if (id === "L") return { x: s * 0.2, y: y0, s: s };
  if (id === "R") return { x: s * 1.3, y: y0, s: s };
  var col = id === "J" || id === "P" ? 0 : 1, row = id === "J" || id === "S" ? 1 : 0;
  return { x: W - s * 0.2 - (2 - col) * s * 1.1, y: y0 - row * s * 1.1, s: s };
}
function hitBtn(px, py) { for (var id in BTN) { var b = btn(id); if (px >= b.x && px <= b.x + b.s && py >= b.y && py <= b.y + b.s) return id; } return ""; }
function fighter(ch, x) { return { ch: ch, x: x, y: 0, vy: 0, vx: 0, face: 1, hp: 1, max: 1, busy: 0, atk: null, guard: 0, flash: 0, wind: 0, think: 0.8, next: "P", wantBall: false, boss: false }; }
function say(s) { msg = s; msgT = 1.2; }
function newFoe() {
  level++;
  var boss = level >= CFG.need, hp = CFG.foeHp + (level - 1) * CFG.foeUp + (boss ? CFG.bossHp : 0);
  F = fighter(boss && CFG.boss ? CFG.boss : CFG.foes[(level - 1) % CFG.foes.length], W * 0.75);
  F.hp = F.max = hp; F.boss = boss; balls = [];
  if (P) { P.x = W * 0.25; P.hp = Math.min(P.max, P.hp + P.max * 0.3); }
  say(boss ? "ボスが あらわれた！" : "ラウンド " + level + "　ファイト！");
}
function spark(x, y, color, n) {   // 画面の上で 粒を飛ばす（y は 地面からの高さ）
  var yy = GY() - y - CS() * 0.55, s = CS();
  for (var i = 0; i < n; i++) { var a = Math.random() * 6.3, v = (0.5 + Math.random()) * s * 3; fx.push({ x: x, y: yy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - s * 2, t: 0.4 + Math.random() * 0.3, c: color, s: s * 0.07 }); }
}
function pop2(label, x, y) { pops.push({ s: label, x: x, y: GY() - y - CS() * 1.1, t: 0.8, c: "#ffe27a" }); }
function guarding(f, from) { return f.y <= 0 && f.busy <= 0 && (f === P ? (from.x > P.x ? held.L : held.R) : f.guard > 0); }
function hurt(f, from, d, big) {
  if (guarding(f, from)) { if (f === P) { meter = Math.min(1, meter + CFG.gain); say("ガード！"); } spark(f.x, f.y, "#9be7ff", 6); tone(900, 0.05, "square", 0.12); return; }
  f.hp -= d; f.flash = 0.15; f.x += (f.x > from.x ? 1 : -1) * CS() * (big ? 0.8 : 0.3);
  spark(f.x, f.y, big ? "#ffe27a" : "#ffffff", big ? 18 : 8); quake(unit() * (big ? 1 : 0.35), big ? 0.3 : 0.12); stopT = big ? 0.12 : 0.05;
  if (f === F) { hits = hitsT > 0 ? hits + 1 : 1; hitsT = 0.8; best = Math.max(best, hits); meter = Math.min(1, meter + CFG.gain); score += d; pop2("-" + d, f.x, f.y); chime(hits); }
  else { hits = 0; sfx("bad"); flashOn("rgba(255,40,40,0.3)", 0.15); }
  if (F.hp <= 0 && dieT <= 0) { dieT = 1; score += 20; say((F.boss ? "ボスを " : "") + "K.O.！"); sfx("good"); if (level >= CFG.need) finish(true, "（コンボ最高 " + best + "）"); }
  if (P.hp <= 0) finish(false, "（たおした " + (level - 1) + " / " + CFG.need + "）");
}
function attack(f, kind) {   // わざを出す（出だし → 当たる間 → もどり）
  if (f.busy > 0 || f.hp <= 0) return false;
  var m = MOVE[kind];
  f.atk = { m: m, t: 0, hit: false }; f.busy = m.pre + m.act + m.rest;
  return true;
}
function shoot(f) { balls.push({ x: f.x + f.face * CS() * 0.5, y: f.y + CS() * 0.35, dir: f.face, from: f, ch: f === P ? CFG.ball : CFG.foeBall }); tone(220, 0.3, "sawtooth", 0.2, 880); }
function jump(f) { if (f.y <= 0 && f.busy <= 0) { f.vy = H * 1.25; sfx("jump"); } }
function act(b) {
  if (dieT > 0 || P.hp <= 0) return;
  if (b === "J") jump(P);
  else if (b === "P" || b === "K") { if (attack(P, b)) tone(b === "P" ? 500 : 350, 0.05, "square", 0.12); }
  else if (b === "S") {
    if (meter < 1) { say("ゲージが たりない"); sfx("tap"); }
    else if (P.busy <= 0) { meter = 0; P.busy = 0.35; shoot(P); flashOn("rgba(255,230,120,0.35)", 0.2); }
  }
}
function stepFighter(f, dt) {   // 重力と、わざの進み
  f.flash -= dt; f.guard -= dt;
  if (f.y > 0 || f.vy > 0) { f.vy -= H * 3.2 * dt; f.y += f.vy * dt; if (f.y <= 0) { f.y = 0; f.vy = 0; sfx("land"); } }
  if (f.busy > 0) {
    f.busy -= dt;
    var a = f.atk, o = f === P ? F : P;
    if (a) {
      a.t += dt;
      if (!a.hit && a.t >= a.m.pre && a.t <= a.m.pre + a.m.act && Math.abs(o.x - f.x) < CS() * a.m.reach && Math.abs(o.y - f.y) < CS() * 0.6 && o.hp > 0 && dieT <= 0) {
        a.hit = true;
        hurt(o, f, a.m.dmg + (f === P ? Math.floor(hits / 3) : Math.floor((level - 1) / 2) + (F.boss ? 1 : 0)), a.m === MOVE.K);
      }
    }
    if (f.busy <= 0) f.atk = null;
  }
  f.x = Math.max(CS() * 0.4, Math.min(W - CS() * 0.4, f.x));
}
function think(dt) {   // あいての考え: 近づく・守る・❗ を出してから わざ。ボスは 離れると 気の玉
  if (F.hp <= 0) return;
  F.vx = 0;
  if (F.wind > 0) { F.wind -= dt; if (F.wind <= 0) { if (F.wantBall) shoot(F); else attack(F, F.next); } return; }
  if (F.busy > 0) return;
  var d = Math.abs(P.x - F.x), sp = 1 + (level - 1) * 0.15;
  if (d > CS() * 0.95) F.vx = (P.x > F.x ? 1 : -1) * W * 0.22 * sp;
  F.think -= dt;
  if (F.think > 0) return;
  F.think = (0.35 + Math.random() * 0.5) / sp;
  var r = Math.random();
  if (F.boss && d > CS() * 1.6 && r < 0.35) { F.wantBall = true; F.wind = 0.5; say("❗ 気の玉 → ジャンプで よける"); return; }
  if (d < CS() * 1.1) {
    if (r < CFG.blockRate) F.guard = 0.7;
    else { F.wantBall = false; F.next = r < 0.65 ? "P" : "K"; F.wind = CFG.tell / sp; }
  }
}
function drawFighter(f, a) {
  var cs = CS(), y = GY() - f.y, on = f.atk && f.atk.t >= f.atk.m.pre && f.atk.t <= f.atk.m.pre + f.atk.m.act, lean = on ? f.face * cs * 0.18 : 0;
  g.globalAlpha = a * (f.flash > 0 && Math.floor(f.flash * 40) % 2 ? 0.4 : 1);
  g.save(); g.translate(f.x + lean, y); g.scale(-f.face, 1);   // 絵文字を あいての向きに かえす
  g.font = cs + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = "#000"; g.fillText(f.ch, 0, 0);
  g.restore(); g.globalAlpha = 1;
  if (on) { g.font = (cs * 0.45) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(f.atk.m === MOVE.K ? "🦵" : "👊", f.x + f.face * cs * 0.6, y - cs * (f.atk.m === MOVE.K ? 0.25 : 0.5)); }
}
function drawButtons() {
  for (var id in BTN) {
    var b = btn(id), on = (id === "L" && held.L) || (id === "R" && held.R), dim = id === "S" && meter < 1;
    g.globalAlpha = dim ? 0.35 : on ? 0.95 : 0.7;
    g.fillStyle = on ? CFG.line : "rgba(0,0,0,0.55)"; g.beginPath(); g.arc(b.x + b.s / 2, b.y + b.s / 2, b.s / 2, 0, 6.3); g.fill();
    g.strokeStyle = "#ffffff"; g.lineWidth = 2; g.stroke();
    g.globalAlpha = 1;
    text(BTN[id], b.x + b.s / 2, b.y + b.s / 2, b.s * 0.45, "#fff");
  }
}
var game = {
  start: function () { level = 0; balls = []; meter = 0; hits = 0; hitsT = 0; best = 0; dieT = 0; msgT = 0; held = { L: false, R: false }; touches = {}; P = fighter(CFG.hero, W * 0.25); P.hp = P.max = CFG.myHp; newFoe(); },
  touch: function (px, py, down, id) {   // 画面のボタン。◀ ▶ は 押している間だけ
    if (!down) { for (var k in touches) if (touches[k] === id || id === undefined) { held[k] = false; delete touches[k]; } return; }
    var b = hitBtn(px, py);
    if (!b) return;
    if (b === "L" || b === "R") { held[b] = true; touches[b] = id; return; }
    act(b);
  },
  key: function (k, down) {
    var map = { ArrowLeft: "L", ArrowRight: "R", ArrowUp: "J", " ": "J", z: "P", Z: "P", x: "K", X: "K", c: "S", C: "S" };
    if (!Object.prototype.hasOwnProperty.call(map, k)) return false;
    var b = map[k];
    if (b === "L" || b === "R") held[b] = down;
    else if (down) act(b);
    return true;
  },
  update: function (dt) {
    msgT -= dt; hitsT -= dt;
    if (hitsT <= 0) hits = 0;
    if (dieT > 0) { dieT -= dt; stepFighter(P, dt); if (dieT <= 0 && state === "play") newFoe(); return; }
    if (P.busy <= 0) P.x += ((held.R ? 1 : 0) - (held.L ? 1 : 0)) * W * 0.42 * dt;
    P.face = F.x >= P.x ? 1 : -1; F.face = -P.face;
    think(dt);
    F.x += F.vx * dt;
    stepFighter(P, dt); stepFighter(F, dt);
    if (state !== "play") return;
    var gap = CS() * 0.5;   // 2 人は 重ならない
    if (Math.abs(F.x - P.x) < gap) { var m = (F.x + P.x) / 2, sd = F.x >= P.x ? 1 : -1; F.x = m + sd * gap / 2; P.x = m - sd * gap / 2; }
    for (var i = balls.length - 1; i >= 0; i--) {
      var b = balls[i], o = b.from === P ? F : P;
      b.x += b.dir * W * 0.6 * dt;
      if (Math.abs(b.x - o.x) < CS() * 0.35 && Math.abs(b.y - (o.y + CS() * 0.35)) < CS() * 0.45 && o.hp > 0) { balls.splice(i, 1); hurt(o, b.from, b.from === P ? CFG.special : CFG.foeDmg + 3, true); if (state !== "play") return; }
      else if (b.x < -50 || b.x > W + 50) balls.splice(i, 1);
    }
  },
  timeUp: function () { finish(false, "時間切れ（たおした " + (level - 1) + " / " + CFG.need + "）"); },
  draw: function () {
    drawWorld(T * 0.2);
    if (!P || !F) return;
    var u = unit(), cs = CS(), gy = GY(), bw = W * 0.38, by = 24 + u * 1.2;
    drawFighter(F, F.hp <= 0 ? Math.max(0, dieT) : 1);
    drawFighter(P, 1);
    balls.forEach(function (b) { g.font = (cs * 0.5) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(b.ch, b.x, gy - b.y); });
    if (F.wind > 0) text("❗", F.x, gy - F.y - cs * 1.25, u * (1.6 + Math.abs(Math.sin(T * 20)) * 0.4), "#ff6b5e");
    if (F.guard > 0) text("🛡", F.x - F.face * cs * 0.4, gy - cs * 0.6, u * 1.2, "#9be7ff");
    if (guarding(P, F)) text("🛡", P.x + P.face * cs * 0.45, gy - P.y - cs * 0.5, u * 1.2, "#9be7ff");
    bar(12, by, bw, u * 0.55, P.hp / P.max, "#5ed17a");   // 上に 2 人の体力の棒
    bar(W - 12 - bw, by, bw, u * 0.55, F.hp / F.max, "#ff6b5e");
    text(CFG.hero, 12, by + u * 1.2, u * 0.9, "#fff", "left");
    text((F.boss ? "ボス " : "") + F.ch + " " + level + " / " + CFG.need, W - 12, by + u * 1.2, u * 0.8, "#fff", "right");
    bar(12, by + u * 2, bw * 0.7, u * 0.3, meter, meter >= 1 ? "#ffe27a" : "#9b8cff");   // 必殺の ゲージ
    if (msgT > 0) text(msg, W / 2, H * 0.3, fitSize(msg, u * (1.2 + msgT * 0.4)), "#ffe27a");
    if (hits >= 2) text(hits + " HIT", W / 2, H * 0.38, u * (1 + Math.min(hits, 10) * 0.06), "#ffe27a");
    if (state === "play") drawButtons();
  }
};`,

    // ---- ここから下の 9 つは Issue #121 の返事（2026-12-08）で足した。ジャンルごとに違う遊び方にする（前は 6 つの型を ジャンルで使い回していて、同じに見えた）。
    // それぞれのジャンルで人気のゲームに共通する仕組みを 1 つ選んで芯にした（実在のゲームの名前・キャラクター・絵・ステージは まねしない）。
    build: String.raw`// 建てて守る（Issue #121。#186 で 上から見た地図に作り直した。前は 3 本の まっすぐな道を 奥から来るだけで、シューティングやレースと同じに見えた）:
// タワーディフェンスの定番「曲がった道の わきに置く・強くする・波を守る」。敵は 曲がった道（PATHS）を 城（CFG.hero）へ歩いてくる。
// 道のわきの 空き地（PADS の ○）を タップすると 塔（CFG.tower）を建てる（💰 がいる）。もう一度で 強くなる（Lv3 まで。届く輪が広がり、うつ速さと力が上がる。Lv3 は まわりの敵にも 効く）。
// 塔は 輪の中で いちばん先へ進んだ敵を 自動でうつ。敵は 3 種類（ふつう CFG.foes・速い CFG.fast・かたい CFG.tough）。波ごとに 少し休みがあり、次の波の中身と 入口の ⚠ を 先に見せる。
// 波 3 から 右の入口からも来る。のこり 4 割で ボス（CFG.boss）。💰 は 時間と、たおした敵で増える（続けて たおすと コンボで多め）。城の ❤ が 0 になる前に、時間まで守れば勝ち
var PATHS = [   // 道の 曲がり角（地図の 横・たてを 0〜1 で）。2 本目は 波 3 から使う
  [[0.12, -0.06], [0.12, 0.25], [0.85, 0.25], [0.85, 0.55], [0.15, 0.55], [0.15, 0.82], [0.5, 0.82], [0.5, 0.95]],
  [[1.06, 0.4], [0.85, 0.4], [0.85, 0.55], [0.15, 0.55], [0.15, 0.82], [0.5, 0.82], [0.5, 0.95]]
];
var PADS = [[0.4, 0.12], [0.62, 0.4], [0.35, 0.4], [0.62, 0.69], [0.33, 0.69], [0.68, 0.9]];   // 塔を建てられる 空き地
var KIND = { foe: { hp: 1, sp: 1, pay: 1, size: 0.1 }, fast: { hp: 0.6, sp: 1.7, pay: 1, size: 0.09 }, tough: { hp: 2.6, sp: 0.7, pay: 3, size: 0.13 }, boss: { hp: 1, sp: 0.75, pay: 20, size: 0.2 } };
var foes = [], bolts = [], towers = [0, 0, 0, 0, 0, 0], cool = [0, 0, 0, 0, 0, 0], queue = [], gold = 0, lives = 0, wave = 0, spawnT = 0, restT = 0, combo = 0, best = 0, comboT = 0, bossOn = false, fired = 0, msg = "", msgT = 0;
function say(s, t) { msg = s; msgT = t || 1.6; }
function lay() {   // 地図の場所と大きさ（画面の大きさから 毎こま決める。よこ:たて は 3:4）
  var top = 24 + unit() * 2.8, room = H * 0.97 - top, w = Math.min(W * 0.96, room * 0.75), h = Math.min(room, w / 0.75);
  return { x0: (W - w) / 2, y0: top + (room - h) / 2, w: w, h: h, s: w };
}
function pt(L, a) { return { x: L.x0 + a[0] * L.w, y: L.y0 + a[1] * L.h }; }
function along(L, path, d) {   // 道の始めから d（画面の点）進んだ所。end は 城に着いたか
  for (var i = 1; i < path.length; i++) {
    var a = pt(L, path[i - 1]), b = pt(L, path[i]), n = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= n) return { x: a.x + (b.x - a.x) * d / n, y: a.y + (b.y - a.y) * d / n, end: false };
    d -= n;
  }
  var e = pt(L, path[path.length - 1]);
  return { x: e.x, y: e.y, end: true };
}
function at(x, y) { var road = Math.min(W * 0.3, H * 0.34); return { x: (x - W / 2) / road, y: (H * 0.92 - y) / road }; }   // 画面の場所を、手ごたえの部品の場所（奥行き 0）にする
function padXY(i) { return pt(lay(), PADS[i]); }
function reach(i) { return lay().s * CFG.range * (1 + 0.18 * (towers[i] - 1)); }
function costOf(i) { return CFG.cost * (towers[i] + 1); }
function planWave() {   // 次の波の中身を決めて 先に見せる。波 2 から 速い敵、波 3 から かたい敵と 右の入口
  wave++; restT = CFG.restSec; spawnT = 0; queue = [];
  var n = 3 + wave * 2, c = { foe: 0, fast: 0, tough: 0 }, i, k;
  for (i = 0; i < n; i++) {
    k = wave > 2 && i % 4 === 3 ? "tough" : wave > 1 && i % 3 === 1 ? "fast" : "foe";
    c[k]++; queue.push({ kind: k, path: wave > 2 && i % 2 ? 1 : 0 });
  }
  say("波 " + wave + "　" + CFG.foes[0] + "×" + c.foe + (c.fast ? "　" + CFG.fast + "×" + c.fast : "") + (c.tough ? "　" + CFG.tough + "×" + c.tough : "") + (wave === 3 ? "　右からも 来る！" : ""), CFG.restSec + 1);
}
function addFoe(kind, path) {
  var K = KIND[kind], hp = kind === "boss" ? CFG.bossHp : Math.max(1, Math.round((CFG.foeHp + Math.floor(wave / 2) * CFG.hpUp) * K.hp));
  var ch = kind === "boss" ? CFG.boss : kind === "fast" ? CFG.fast : kind === "tough" ? CFG.tough : pick(CFG.foes);
  foes.push({ kind: kind, path: path, d: 0, x: -99, y: -99, hp: hp, max: hp, hitT: 0, ch: ch });
}
function kill(j) {
  var f = foes[j], add = KIND[f.kind].pay, p = at(f.x, f.y);
  foes.splice(j, 1);
  combo = comboT > 0 ? combo + 1 : 1; comboT = 1.5; best = Math.max(best, combo);
  var coin = add + Math.floor(combo / 4);
  gold += coin; score += add;
  burst(p.x, p.y, 0, CFG.spark, f.kind === "boss" ? 30 : 10); pop("+" + coin + "💰", p.x, p.y, 0); chime(combo);
  if (f.kind === "boss") { quake(unit() * 1.2, 0.5); stopT = 0.15; pop("ボスを たおした！", 0, 1.4, 0, "#ffe27a"); }
}
function hit(f, dmg, splash) {   // 当てる。Lv3 の塔は まわりの敵にも 1 つ
  var j;
  f.hp -= dmg; f.hitT = 0.12;
  if (splash) for (j = 0; j < foes.length; j++) if (foes[j] !== f && Math.hypot(foes[j].x - f.x, foes[j].y - f.y) < lay().s * 0.12) { foes[j].hp -= 1; foes[j].hitT = 0.12; }
  for (j = foes.length - 1; j >= 0; j--) if (foes[j].hp <= 0) kill(j);
}
function build(i) {   // 空き地に建てる・建っていれば 強くする
  if (towers[i] >= 3) { say("この塔は もう いちばん強い"); sfx("tap"); return; }
  var c = costOf(i), q = padXY(i), p = at(q.x, q.y);
  if (gold < c) { say("💰 が たりない（" + c + " いる）"); tone(160, 0.1, "square", 0.12); return; }
  gold -= c; towers[i]++; cool[i] = 0.2;
  gotIt(p.x, p.y, 0, towers[i] === 1 ? "建てた！" : "Lv" + towers[i] + "！"); quake(unit() * 0.2, 0.1);
}
var game = {
  start: function () { foes = []; bolts = []; towers = [0, 0, 0, 0, 0, 0]; cool = [0, 0, 0, 0, 0, 0]; gold = CFG.startGold; lives = CFG.lives; wave = 0; combo = 0; best = 0; comboT = 0; bossOn = false; fired = 0; msgT = 0; planWave(); },
  touch: function (px, py, down) {   // さわった所に いちばん近い 空き地（塔）
    if (!down) return;
    var L = lay(), k = -1, near = L.s * 0.13, i, p, d;
    for (i = 0; i < PADS.length; i++) { p = pt(L, PADS[i]); d = Math.hypot(px - p.x, py - p.y); if (d < near) { near = d; k = i; } }
    if (k >= 0) build(k); else sfx("tap");
  },
  tap: function (i) { var a = i * 2; build(towers[a + 1] < towers[a] ? a + 1 : a); },   // キーの 1 2 3（← スペース →）: その組の 2 つの空き地の 弱いほう
  update: function (dt) {
    var L = lay(), i, j, f, b, p, c, r, t;
    gold += CFG.income * dt; msgT -= dt; comboT -= dt;
    if (comboT <= 0) combo = 0;
    if (CFG.boss && !bossOn && timeLeft < CFG.seconds * 0.4) { bossOn = true; addFoe("boss", 0); say("⚠ ボスが来る！", 2); tone(110, 0.6, "sawtooth", 0.2, 80); }
    if (restT > 0) restT -= dt;
    else if (queue.length) { spawnT -= dt; if (spawnT <= 0) { spawnT = CFG.spawnEvery; c = queue.shift(); addFoe(c.kind, c.path); } }
    else if (!foes.some(function (e) { return e.kind !== "boss"; })) planWave();
    for (i = foes.length - 1; i >= 0; i--) {   // 道を進む。城に着いたら ❤ が減る
      f = foes[i]; f.hitT -= dt;
      f.d += CFG.speed * L.s * (1 + wave * 0.05) * KIND[f.kind].sp * dt;
      p = along(L, PATHS[f.path], f.d); f.x = p.x; f.y = p.y;
      if (p.end) {
        foes.splice(i, 1); lives -= f.kind === "boss" ? 3 : 1; combo = 0; p = at(f.x, f.y); ouch(p.x, p.y, 0);
        if (lives <= 0) { finish(false, "（波 " + wave + " まで）"); return; }
      }
    }
    for (i = 0; i < PADS.length; i++) {   // 塔は 輪の中で いちばん先へ進んだ敵をうつ
      if (!towers[i]) continue;
      cool[i] -= dt;
      if (cool[i] > 0) continue;
      c = pt(L, PADS[i]); r = reach(i); t = null;
      for (j = 0; j < foes.length; j++) { f = foes[j]; if (Math.hypot(f.x - c.x, f.y - c.y) <= r && (!t || f.d > t.d)) t = f; }
      if (!t) continue;
      cool[i] = CFG.fireEvery / (1 + 0.5 * (towers[i] - 1));
      bolts.push({ x: c.x, y: c.y, to: t, dmg: towers[i], splash: towers[i] >= 3 }); fired++; tone(600 + towers[i] * 120, 0.05, "square", 0.08);
    }
    for (i = bolts.length - 1; i >= 0; i--) {   // 弾は ねらった敵を 追う（先に たおれたら 消える）
      b = bolts[i];
      if (foes.indexOf(b.to) < 0) { bolts.splice(i, 1); continue; }
      var dx = b.to.x - b.x, dy = b.to.y - b.y, n = Math.hypot(dx, dy), v = CFG.shotSpeed * L.s * dt;
      if (n <= v) { bolts.splice(i, 1); hit(b.to, b.dmg, b.splash); }
      else { b.x += dx / n * v; b.y += dy / n * v; }
    }
  },
  timeUp: function () { finish(true, "（波 " + wave + "・のこり ❤ " + lives + "）"); },
  draw: function () {
    drawWorld(T);
    var L = lay(), u = unit(), i, j, k, p, f, s, path;
    g.lineCap = "round"; g.lineJoin = "round";
    for (j = 0; j < 2; j++) for (i = PATHS.length - 1; i >= 0; i--) {   // 道（ふちの色 → 土の色）。右の入口は 波 3 から
      if (i && wave < 3) continue;
      path = PATHS[i]; g.strokeStyle = j ? CFG.road : CFG.line; g.lineWidth = L.s * (j ? 0.09 : 0.12);
      g.beginPath(); for (k = 0; k < path.length; k++) { p = pt(L, path[k]); if (k) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); } g.stroke();
    }
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000";
    g.font = (L.s * 0.1) + "px system-ui, sans-serif";
    if (restT > 0 && Math.floor(T * 4) % 2) for (i = 0; i < PATHS.length; i++) if (queue.some(function (q) { return q.path === i; })) { p = pt(L, PATHS[i][1]); g.fillText("⚠️", p.x, p.y); }   // 次の波の 入口
    p = pt(L, PATHS[0][PATHS[0].length - 1]); g.font = (L.s * 0.16) + "px system-ui, sans-serif"; g.fillText(CFG.hero, p.x, p.y);
    for (i = 0; i < PADS.length; i++) {   // 空き地と塔。塔は 届く輪も
      p = pt(L, PADS[i]);
      if (towers[i]) {
        g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, reach(i), 0, 6.3); g.stroke();
        g.fillStyle = "#000"; g.font = (L.s * (0.08 + towers[i] * 0.025)) + "px system-ui, sans-serif"; g.fillText(CFG.tower, p.x, p.y);
      } else {
        g.fillStyle = gold >= costOf(i) ? "rgba(94,209,122,0.6)" : "rgba(255,255,255,0.25)"; g.beginPath(); g.arc(p.x, p.y, L.s * 0.06, 0, 6.3); g.fill();
      }
      text(towers[i] >= 3 ? "MAX" : (towers[i] ? "Lv" + towers[i] + "→" : "＋") + costOf(i) + "💰", p.x, p.y + L.s * 0.09, u * 0.6, towers[i] >= 3 || gold >= costOf(i) ? "#ffffff" : "#bbbbbb");
    }
    for (i = 0; i < foes.length; i++) {   // 敵（けずれたら のこりの力を棒で）
      f = foes[i]; s = L.s * KIND[f.kind].size;
      g.fillStyle = "#000"; g.font = s + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(f.ch, f.x, f.y - (f.hitT > 0 ? s * 0.1 : 0));
      if (f.hp < f.max) bar(f.x - s / 2, f.y - s * 0.75, s, Math.max(3, s * 0.08), f.hp / f.max, "#ff6b5e");
    }
    g.fillStyle = "#000"; g.font = (L.s * 0.05) + "px system-ui, sans-serif";
    for (i = 0; i < bolts.length; i++) g.fillText(CFG.shot, bolts[i].x, bolts[i].y);
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text("波 " + wave + "　💰 " + Math.floor(gold), W / 2, 24 + u * 1.6, u * 0.85, "#ffe27a");
      if (msgT > 0) text(msg, W / 2, L.y0 + L.h * 0.47, fitSize(msg, u), "#ffe27a");
      showCombo(combo);
    }
  }
};`,

    explore: String.raw`// 分かれ道の探検（Issue #121。アドベンチャーの定番「探す・選ぶ・集めて先へ進む」）: 道が 3 つに分かれ、入口に 手がかり（👣 足あと・🦴 ほね・✨ きらきら・❓）が見える。
// 進む道をタップ。行った先で 宝（CFG.good）・かぎ（CFG.key）・食べ物（CFG.food。❤ がもどる）・わな（CFG.bad。❤ が減る）・何もない の どれかに会う。
// 手がかりは 当たりやすいが 外れることもある（行ったあとに ほかの道の中身も見せる）。ときどき 地図（CFG.map）があり、次の分かれ道の中身が 全部見える。
// 宝を続けて見つけると コンボ。奥へ進むほど わなが増える。かぎを CFG.need こ集めると 遺跡（CFG.gate）の とびらが開いて 勝ち
var paths = [], forks = 0, keys = 0, lives = 0, phase = "choose", walkT = 0, pickI = 1, reveal = false, combo = 0, best = 0, sinceKey = 0, msg = "", msgT = 0, heroX = 0, heroZ = 0, gateT = 0;
var HINT = { trap: ["🦴", "🦴", "🦴", "❓"], gem: ["✨", "✨", "👣", "❓"], key: ["👣", "👣", "✨", "❓"], food: ["👣", "👣", "❓"], none: ["👣", "❓"] };
function say(s) { msg = s; msgT = 1.6; }
function makeFork() {
  forks++; paths = [];
  var i, trap = Math.min(0.5, 0.18 + forks * CFG.trapUp);
  for (i = 0; i < 3; i++) {
    var r = Math.random();
    paths.push({ kind: r < trap ? "trap" : r < trap + 0.28 ? "gem" : r < trap + 0.4 ? "key" : r < trap + 0.5 ? "food" : "none", map: false });
  }
  if (paths.every(function (p) { return p.kind === "trap"; })) paths[rnd(3)].kind = "gem";   // かならず通れる道を残す
  if (sinceKey >= 2 && !paths.some(function (p) { return p.kind === "key"; })) paths[rnd(3)].kind = "key";   // かぎは 3 回に 1 回は出る
  if (Math.random() < 0.12) paths[rnd(3)].map = true;
  for (i = 0; i < 3; i++) {
    var p = paths[i];
    p.hint = pick(HINT[p.kind]);
    p.ch = p.kind === "trap" ? pick(CFG.bad) : p.kind === "gem" ? pick(CFG.good) : p.kind === "key" ? CFG.key : p.kind === "food" ? CFG.food : "🍃";
  }
}
function arrive() {
  var p = paths[pickI], x = LX[pickI];
  sinceKey++; reveal = false;
  if (p.kind === "gem") { combo++; best = Math.max(best, combo); var add = 1 + Math.floor(combo / 3); score += add; gotIt(x, 0.4, 2.6, "+" + add); chime(combo); say(p.ch + " 宝を 見つけた！"); }
  else if (p.kind === "key") { keys++; sinceKey = 0; score += 3; gotIt(x, 0.4, 2.6, "かぎ " + keys + " / " + CFG.need); quake(unit() * 0.3, 0.15); say(CFG.key + " かぎを 手に入れた！"); }
  else if (p.kind === "food") { lives = Math.min(CFG.lives, lives + 1); gotIt(x, 0.4, 2.6, "❤ +1"); say(p.ch + " ひと休み"); }
  else if (p.kind === "trap") { lives--; combo = 0; ouch(x, 0.4, 2.6); say(p.ch + " わなだ！"); }
  else { combo = 0; say("何もない…"); sfx("tap"); }
  if (p.map) { reveal = true; pop(CFG.map + " 地図！", x, 1, 2.6, "#9be7ff"); }
  if (lives <= 0) { finish(false, "（かぎ " + keys + " / " + CFG.need + "）"); return; }
  if (keys >= CFG.need) { gateT = 1.5; say(CFG.gate + " 遺跡の とびらが 開いた！"); }
}
var game = {
  start: function () { forks = 0; keys = 0; lives = CFG.lives; combo = 0; best = 0; sinceKey = 0; msgT = 0; heroX = 0; heroZ = 0; gateT = 0; reveal = false; phase = "choose"; makeFork(); },
  press: function (i) {
    if (phase !== "choose") return;
    pickI = i; phase = "walk"; walkT = CFG.walkSec; sfx("tap");
  },
  update: function (dt) {
    msgT -= dt;
    if (phase === "walk") {
      walkT -= dt; dist += dt * 3;
      var k = Math.min(1, 1 - walkT / CFG.walkSec);
      heroX = LX[pickI] * k; heroZ = 1.8 * k;
      if (walkT <= 0) { phase = "result"; walkT = 1; arrive(); }
    } else if (phase === "result") {
      walkT -= dt;
      if (walkT <= 0) {
        if (gateT > 0) phase = "gate";
        else { phase = "choose"; heroX = 0; heroZ = 0; makeFork(); }
      }
    } else if (phase === "gate") {
      gateT -= dt; dist += dt * 2; heroZ += dt * 1.2; heroX -= heroX * Math.min(1, dt * 3);   // 道が また集まる所の 遺跡へ
      if (gateT <= 0) finish(true, "（分かれ道 " + forks + "・コンボ最高 " + best + "）");
    }
  },
  timeUp: function () { finish(false, "（かぎ " + keys + " / " + CFG.need + "）"); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), items = [], i;
    if (keys >= CFG.need) items.push({ ch: CFG.gate, x: 0, y: 0, z: 4.2, size: 220 });
    for (i = 0; i < 3; i++) {
      var p = paths[i];
      if (!p) continue;
      if (phase === "choose") {
        items.push({ ch: p.hint, x: LX[i], y: 0, z: 2.6, size: 110 });
        if (reveal) items.push({ ch: p.ch, x: LX[i], y: 0.75, z: 2.6, size: 70 });
      } else if (phase === "result") items.push({ ch: p.ch, x: LX[i], y: 0, z: 2.6, size: i === pickI ? 130 : 70 });
    }
    items.push({ ch: CFG.hero, x: heroX, y: phase === "walk" ? Math.abs(Math.sin(T * 12)) * 0.08 : 0, z: HZ + heroZ, size: 100 });
    drawAll(items);
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text(CFG.key + " " + keys + " / " + CFG.need, W - 12, 24 + u * 3.4, u, "#ffe27a", "right");
      text("分かれ道 " + forks, W / 2, 24 + u * 1.6, u * 0.8, "#fff");
      if (phase === "choose") { var h = reveal ? CFG.map + " 地図で 中身が見える！" : "どの道へ 進む？"; text(h, W / 2, H * 0.24, fitSize(h, u), "#fff"); }
      if (msgT > 0) text(msg, W / 2, H * 0.31, fitSize(msg, u * 1.1), "#ffe27a");
      showCombo(combo);
    }
  }
};`,

    stealth: String.raw`// 見つからずに進む（Issue #121。ホラーの定番「気配を読む・動かない・明かりで追いはらう」）: まん中のタップで 1 歩進む。出口まで CFG.goal 歩。
// ときどき CFG.boss が ふり向く。先に 心臓の音と「…気配」で知らせ、ふり向いている間（👁）に 歩くと 見つかって ❤ が減り、3 歩もどされる。
// 左右から CFG.bad が しのび寄る。その側をタップすると 明かり（CFG.light。電池を 1 つ使う）で 追いはらう。まん中に落ちている CFG.good を拾うと 電池がもどる。
// ふり向く直前の「ぎりぎり」の 1 歩は 2 歩ぶん。夜明け（時間）までに 出口に着けば 勝ち
var steps = 0, lives = 0, look = "calm", lookT = 0, ghosts = [], pickups = [], battery = 0, beamT = [0, 0, 0], msg = "", msgT = 0, bobT = 0, beatT = 0, caughtT = 0, spawnT = 0;
function say(s) { msg = s; msgT = 1.3; }
function setLook(s) {
  look = s;
  if (s === "calm") lookT = Math.max(1.2, CFG.calm - steps / CFG.goal * 1.5) + Math.random() * 1.5;
  else if (s === "warn") { lookT = CFG.warnSec; beatT = 0; say("…気配が する"); }
  else { lookT = CFG.watchSec; tone(90, 0.5, "sawtooth", 0.2, 60); }
}
function caught(s) {
  lives--; ouch(0, 0.5, HZ + 0.5); say(s);
  if (lives <= 0) finish(false, "（出口まで あと " + Math.max(0, CFG.goal - steps) + " 歩）");
}
var game = {
  start: function () { steps = 0; lives = CFG.lives; ghosts = []; pickups = []; battery = CFG.battery; beamT = [0, 0, 0]; msgT = 0; caughtT = 0; spawnT = 2; setLook("calm"); },
  press: function (i) {
    if (caughtT > 0) return;
    if (i === 1) {
      if (look === "watch") { caughtT = 0.8; steps = Math.max(0, steps - 3); caught("見つかった！"); setLook("calm"); return; }
      var add = look === "warn" && lookT < 0.35 ? 2 : 1, j;
      steps += add; dist += 0.6 * add; bobT = 0.2; tone(look === "warn" ? 300 : 200, 0.05, "triangle", 0.12);
      if (add > 1) { score += 2; pop("ぎりぎり！ +2 歩", 0, 0.9, HZ + 1, "#9be7ff"); }
      for (j = pickups.length - 1; j >= 0; j--) {
        pickups[j].z -= 0.6 * add;
        if (pickups[j].z < HZ + 0.3) { battery = Math.min(CFG.battery + 3, battery + 2); score += 1; gotIt(0, 0.3, HZ + 0.4, "電池 +2"); pickups.splice(j, 1); }
      }
      if (Math.random() < 0.12) pickups.push({ z: 6, ch: pick(CFG.good) });
      if (steps >= CFG.goal) { score += Math.ceil(timeLeft); finish(true, "（のこり ⏱ " + Math.ceil(timeLeft) + " が ボーナス）"); }
      return;
    }
    var side = i === 0 ? 0 : 2;
    if (battery <= 0) { say("電池が ない！"); tone(140, 0.1, "square", 0.1); return; }
    battery--; beamT[side] = 0.35; tone(1200, 0.06, "square", 0.08);
    for (var k = ghosts.length - 1; k >= 0; k--) {
      if (ghosts[k].lane === side && ghosts[k].z < 6) { score += 1; burst(LX[side], 0.5, ghosts[k].z, "#ffffff", 10); pop("+1", LX[side], 0.8, ghosts[k].z); ghosts.splice(k, 1); chime(score); }
    }
  },
  update: function (dt) {
    msgT -= dt; caughtT -= dt; bobT -= dt; beamT[0] -= dt; beamT[2] -= dt; spawnT -= dt; lookT -= dt;
    if (lookT <= 0) setLook(look === "calm" ? "warn" : look === "warn" ? "watch" : "calm");
    if (look === "warn") { beatT -= dt; if (beatT <= 0) { beatT = 0.35; tone(70, 0.12, "sine", 0.35); } }   // 心臓の音
    if (spawnT <= 0) { spawnT = Math.max(1.2, CFG.spawnEvery - steps / CFG.goal * 1.5); ghosts.push({ lane: rnd(2) * 2, z: 7, ch: pick(CFG.bad) }); }
    for (var i = ghosts.length - 1; i >= 0; i--) {
      ghosts[i].z -= CFG.speed * (1 + steps / CFG.goal) * dt;
      if (ghosts[i].z < HZ + 0.3) { var gh = ghosts[i]; ghosts.splice(i, 1); caught(gh.ch + " に つかまれた！"); if (state !== "play") return; }
    }
  },
  timeUp: function () { finish(false, "夜が明けた…（あと " + Math.max(0, CFG.goal - steps) + " 歩）"); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), items = [], i, bz = look === "watch" ? 5 : 6.5;
    if (look === "warn") { g.fillStyle = "rgba(255,0,0," + (0.06 + 0.08 * Math.abs(Math.sin(T * 9))) + ")"; g.fillRect(0, 0, W, H); }
    items.push({ ch: CFG.boss, x: 0, y: 0.2 + Math.sin(T * 2) * 0.05, z: bz, size: look === "watch" ? 260 : 190 });
    if (look === "watch") items.push({ ch: "👁️", x: 0, y: 1.6, z: bz, size: 120 });
    ghosts.forEach(function (gh) { items.push({ ch: gh.ch, x: LX[gh.lane], y: 0.2 + Math.sin(T * 4 + gh.z) * 0.1, z: gh.z, size: 100 }); });
    pickups.forEach(function (p) { items.push({ ch: p.ch, x: 0, y: 0, z: p.z, size: 60 }); });
    items.push({ ch: CFG.hero, x: 0, y: bobT > 0 ? 0.1 : 0, z: HZ, size: 90 });
    drawAll(items);
    for (i = 0; i < 3; i += 2) {   // 明かり
      if (beamT[i] <= 0) continue;
      var a = proj(LX[i] * 0.3, 0.5, HZ), b = proj(LX[i] * 1.2, 0.6, 5);
      g.fillStyle = "rgba(255,250,200," + Math.min(0.6, beamT[i] * 2) + ")"; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x - u * 3, b.y); g.lineTo(b.x + u * 3, b.y); g.closePath(); g.fill();
    }
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text(CFG.light + " " + battery, W - 12, 24 + u * 3.4, u, "#fff3a0", "right");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, steps / CFG.goal, CFG.line);   // 出口まで
      var h = look === "watch" ? "👁 うごくな！" : look === "warn" ? "…気配" : "いまだ！ まん中で 進む";
      text(h, W / 2, H * 0.22, fitSize(h, u * (look === "watch" ? 1.8 : 1.1)), look === "watch" ? "#ff6b5e" : look === "warn" ? "#ffb38a" : "#ffffff");
      if (msgT > 0) text(msg, W / 2, H * 0.3, fitSize(msg, u), "#ffe27a");
    }
  }
};`,

    stack: String.raw`// つんで消す（Issue #121。落ちものパズルの定番「並べて消す・連鎖」）: 上の CFG.good の 1 こを、タップした列（3 列・CFG.rows 段）に落とす。
// 同じ物が たて・よこ・ななめに 3 つ並ぶと消え、上の物が落ちて また並ぶと 連鎖で点が増える。CFG.wild は どの物の代わりにもなる。
// CFG.bad（じゃま）は そろわないが、となりが消えると いっしょに消える。しばらく押さないと まん中に勝手に落ちる（だんだん早く）。次の 1 こを先に見せる。
// 列が CFG.rows 段より高くなったら負け。時間までに CFG.need 点で 勝ち
var cols = [[], [], []], cur = "", nxt = "", dropT = 0, fall = null, clearing = [], clearT = 0, chain = 0, bestChain = 0, msg = "", msgT = 0, placed = 0;
function cellXY(c, r) { var cw = Math.min(W * 0.24, H * 0.12), ch = cw * 0.85; return { x: W / 2 + (c - 1) * cw, y: H * 0.9 - (r + 0.5) * ch, s: ch }; }
function cell(ch, c, r) { var p = cellXY(c, r); g.font = (p.s * 0.8) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(ch, p.x, p.y); }
function spark2(c, r, color, n) {   // 盤の上で 粒を飛ばす
  var p = cellXY(c, r);
  for (var i = 0; i < n; i++) { var a = Math.random() * 6.3, v = (0.5 + Math.random()) * p.s * 4; fx.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - p.s * 3, t: 0.5 + Math.random() * 0.3, c: color, s: p.s * 0.12 }); }
}
function pop2(label, c, r) { var p = cellXY(c, r); pops.push({ s: label, x: p.x, y: p.y, t: 0.8, c: "#ffe27a" }); }
function newPiece() {
  var r = Math.random(), n = Math.min(CFG.good.length, placed > 20 ? 4 : 3);
  if (placed > 6 && r < CFG.badRate) return pick(CFG.bad);
  if (placed > 4 && r < CFG.badRate + CFG.wildRate) return CFG.wild;
  return CFG.good[rnd(n)];
}
function isBad(x) { return CFG.bad.indexOf(x) >= 0; }
function same(a, b, c) {   // 3 つが そろっているか（CFG.wild は 何にでもなる。じゃまは そろわない）
  var cs = [a, b, c], k = "";
  for (var i = 0; i < 3; i++) {
    if (!cs[i] || isBad(cs[i])) return false;
    if (cs[i] !== CFG.wild) { if (k && k !== cs[i]) return false; k = cs[i]; }
  }
  return true;
}
function at(c, r) { return c >= 0 && c < 3 && r >= 0 ? cols[c][r] : undefined; }
function findClear() {
  var hit = {}, c, r;
  function mark(a) { for (var i = 0; i < a.length; i++) hit[a[i][0] + "_" + a[i][1]] = a[i]; }
  for (r = 0; r <= CFG.rows + 1; r++) {
    if (same(at(0, r), at(1, r), at(2, r))) mark([[0, r], [1, r], [2, r]]);
    if (same(at(0, r), at(1, r + 1), at(2, r + 2))) mark([[0, r], [1, r + 1], [2, r + 2]]);
    if (same(at(0, r + 2), at(1, r + 1), at(2, r))) mark([[0, r + 2], [1, r + 1], [2, r]]);
    for (c = 0; c < 3; c++) if (same(at(c, r), at(c, r + 1), at(c, r + 2))) mark([[c, r], [c, r + 1], [c, r + 2]]);
  }
  Object.keys(hit).map(function (key) { return hit[key]; }).forEach(function (p) {   // となりの じゃまも いっしょに消える
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var x = p[0] + d[0], y = p[1] + d[1], q = at(x, y); if (q && isBad(q)) hit[x + "_" + y] = [x, y]; });
  });
  return Object.keys(hit).map(function (key) { return hit[key]; });
}
function settle() {   // 置いたあと: そろった所があれば消す。なければ 次の 1 こ
  clearing = findClear();
  if (clearing.length) { chain++; bestChain = Math.max(bestChain, chain); clearT = 0.35; return; }
  for (var c = 0; c < 3; c++) if (cols[c].length > CFG.rows) { finish(false, "（連鎖 最高 " + bestChain + "）"); return; }
  cur = nxt; nxt = newPiece(); dropT = Math.max(1.2, CFG.dropSec - placed * 0.04);
}
function removeCleared() {
  var add = clearing.length * chain, top = clearing[0];
  score += add;
  clearing.forEach(function (p) { cols[p[0]][p[1]] = null; spark2(p[0], p[1], CFG.spark, 6); });
  for (var c = 0; c < 3; c++) cols[c] = cols[c].filter(function (x) { return !!x; });
  pop2("+" + add, top[0], top[1]); chime(chain * 2);
  if (chain >= 2) { msg = chain + " 連鎖！"; msgT = 1.2; quake(unit() * 0.25 * chain, 0.25); stopT = 0.06; tone(660 + chain * 110, 0.15, "square", 0.18); }
  else sfx("good");
  clearing = [];
  settle();   // 落ちたあとに また そろうか
}
function drop(i) {
  if (fall || clearing.length || !cur || state !== "play") return;
  fall = { c: i, ch: cur, y: CFG.rows + 0.8, to: cols[i].length }; cur = ""; sfx("tap");
}
var game = {
  start: function () { cols = [[], [], []]; placed = 0; chain = 0; bestChain = 0; fall = null; clearing = []; msgT = 0; cur = newPiece(); nxt = newPiece(); dropT = CFG.dropSec; },
  press: function (i) { drop(i); },
  update: function (dt) {
    msgT -= dt;
    if (fall) {
      fall.y -= dt * 16;
      if (fall.y <= fall.to) { cols[fall.c].push(fall.ch); placed++; fall = null; sfx("land"); chain = 0; settle(); }
      return;
    }
    if (clearing.length) { clearT -= dt; if (clearT <= 0) removeCleared(); return; }
    dropT -= dt;
    if (dropT <= 0) drop(1);   // しばらく押さないと まん中に落ちる
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "・連鎖 最高 " + bestChain + "）"); },
  draw: function () {
    drawWorld(T * 0.2);
    var u = unit(), c, r, k, cw = Math.min(W * 0.24, H * 0.12), chh = cw * 0.85, L = W / 2 - cw * 1.5, B = H * 0.9, Tp = B - CFG.rows * chh;
    g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(L, Tp, cw * 3, B - Tp);
    g.strokeStyle = "rgba(255,255,255,0.5)"; g.lineWidth = 2;
    for (c = 0; c <= 3; c++) { g.beginPath(); g.moveTo(L + c * cw, Tp); g.lineTo(L + c * cw, B); g.stroke(); }
    g.strokeStyle = "rgba(255,90,90,0.9)"; g.beginPath(); g.moveTo(L, Tp); g.lineTo(L + cw * 3, Tp); g.stroke();   // ここより上に積むと負け
    for (c = 0; c < 3; c++) for (r = 0; r < cols[c].length; r++) {
      var on = false;
      for (k = 0; k < clearing.length; k++) if (clearing[k][0] === c && clearing[k][1] === r) on = true;
      if (on && Math.floor(clearT * 20) % 2) continue;   // 消える物は 点滅
      cell(cols[c][r], c, r);
    }
    if (fall) cell(fall.ch, fall.c, fall.y);
    if (cur) cell(cur, 1, CFG.rows + 0.8 + Math.sin(T * 5) * 0.08);
    if (state === "play") {
      if (cur) bar(L, B + 6, cw * 3, u * 0.3, dropT / CFG.dropSec, dropT < 1 ? "#ff6b5e" : "#9be7ff");   // まん中に勝手に落ちるまで
      text("つぎ " + nxt, W - 12, 24 + u * 3.4, u, "#fff", "right");
      text("めあて " + CFG.need, 12, 24 + u * 1.6, u * 0.8, "#fff", "left");
      if (msgT > 0) text(msg, W / 2, H * 0.3, u * (1.4 + msgT * 0.5), "#ffe27a");
    }
  }
};`,

    fish: String.raw`// 釣り（Issue #121。釣りゲームの定番「投げる・合わせる・糸の張りを見て巻く」）: 列をタップして そこへ投げる（左は浅い・右は深い。深いほど 大物と めずらしい CFG.rare）。
// 魚が かかると「！」。CFG.biteSec 秒のうちに タップで合わせる（早すぎると 逃げる）。合わせたら タップで巻く。巻くと 糸が張る（張りの棒が 赤の先まで行くと 切れる）。
// 魚が あばれる（⚡）間は 張りが 上がりやすく、魚も 遠ざかるので、手を止めて待つ。よせる棒が 0 になると 逃げられる。続けて釣ると コンボ。
// 糸（❤）が 切れるたびに 1 つ減る。時間までに CFG.need 点で 勝ち
var mode = "cast", lineAt = 1, waitT = 0, biteT = 0, prog = 0, tense = 0, runT = 0, runIn = 0, fish = null, lives = 0, combo = 0, best = 0, msg = "", msgT = 0, caught = 0;
function say(s) { msg = s; msgT = 1.4; }
function deep(i) { return 2.5 + i * 1.2; }   // 列ごとの深さ（右ほど深い。場面 sea の 砂の底に合わせる）
function reset(s) { mode = "cast"; fish = null; prog = 0; tense = 0; runT = 0; if (s) say(s); }
function hook() {   // どの魚が来るか（深いほど 重く 点が高い）
  var lo = lineAt === 2 ? 1 : 0, hi = lineAt === 0 ? 1 : lineAt === 1 ? 2 : 3, rare = Math.random() < (lineAt === 2 ? 0.12 : lineAt === 1 ? 0.04 : 0);
  var f = rare ? CFG.rare : CFG.fish[Math.min(CFG.fish.length - 1, lo + rnd(hi - lo + 1))];
  fish = { ch: f[0], pts: f[1], w: f[2], rare: rare };
}
function landFish() {
  combo++; best = Math.max(best, combo); caught++;
  var add = fish.pts + Math.floor(combo / 3), was = fish;
  score += add; gotIt(LX[lineAt], 0.6, 1.5, was.ch + " +" + add); chime(combo);
  if (was.rare) { quake(unit() * 0.8, 0.4); stopT = 0.12; pop("めずらしい！", 0, 1.4, 2, "#ffe27a"); }
  reset(was.ch + " を 釣った！");
}
var game = {
  start: function () { lives = CFG.lives; combo = 0; best = 0; caught = 0; msgT = 0; reset(""); },
  press: function (i) {
    if (mode === "cast") { lineAt = i; mode = "wait"; waitT = 0.8 + Math.random() * CFG.waitSec; hook(); tone(500, 0.15, "triangle", 0.15, 250); burst(LX[i], 0, 0, "#ffffff", 8); return; }
    if (mode === "wait") { combo = 0; reset("早すぎて 逃げられた…"); sfx("tap"); return; }
    if (mode === "bite") { mode = "reel"; prog = 0.3; tense = 0.3; runIn = 1 + Math.random() * 1.5; runT = 0; say("かかった！ タップで 巻く"); quake(unit() * 0.3, 0.15); sfx("good"); return; }
    prog += CFG.reel / fish.w; tense += CFG.pull * (runT > 0 ? 2 : 1); tone(300 + prog * 400, 0.04, "square", 0.08);
    if (prog >= 1) landFish();
  },
  update: function (dt) {
    msgT -= dt; dist += dt * 0.3;
    if (mode === "wait") { waitT -= dt; if (waitT <= 0) { mode = "bite"; biteT = CFG.biteSec; tone(1000, 0.08, "square", 0.2); tone(1300, 0.08, "square", 0.2, 0, 0.1); } }
    else if (mode === "bite") { biteT -= dt; if (biteT <= 0) { combo = 0; reset("合わせが おそかった…"); } }
    else if (mode === "reel") {
      runIn -= dt; runT -= dt;
      if (runIn <= 0) { runT = 0.8 + Math.random() * 0.5 * fish.w; runIn = runT + 1 + Math.random() * 2; tone(150, 0.2, "sawtooth", 0.12); }   // あばれる
      tense = Math.max(0, tense + (runT > 0 ? 0.3 * fish.w : -0.45) * dt);
      prog -= (runT > 0 ? 0.15 : 0.04) * fish.w * dt;
      if (tense >= 1) {
        lives--; combo = 0; ouch(LX[lineAt], 0.4, 2);
        if (lives <= 0) { finish(false, "（釣った " + caught + " ひき）"); return; }
        reset("糸が 切れた！"); return;
      }
      if (prog <= 0) { combo = 0; reset("逃げられた…"); }
    }
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "・" + caught + " ひき）"); },
  draw: function () {
    drawWorld(dist / 0.8);
    var u = unit(), lz = deep(lineAt), items = [{ ch: CFG.hero, x: 0, y: 0, z: HZ - 0.3, size: 110 }];
    if (mode !== "cast" && fish) {
      var bob = mode === "bite" ? Math.abs(Math.sin(T * 20)) * 0.15 : Math.sin(T * 3) * 0.03, fz = lz * (mode === "reel" ? 1 - prog * 0.75 : 1), tt = Math.min(1, tense);
      var p0 = proj(0.3, 1.2, HZ - 0.3), p1 = proj(LX[lineAt], bob, fz);
      g.strokeStyle = mode === "reel" ? "rgb(255," + Math.floor(255 * (1 - tt)) + "," + Math.floor(255 * (1 - tt)) + ")" : "rgba(255,255,255,0.8)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p1.x, p1.y); g.stroke();
      items.push({ ch: mode === "reel" ? fish.ch : CFG.float, x: LX[lineAt] + (mode === "reel" && runT > 0 ? Math.sin(T * 30) * 0.08 : 0), y: bob, z: fz, size: mode === "reel" ? 80 + fish.w * 20 : 45 });
      if (mode === "wait") { g.globalAlpha = 0.35; sprite(fish.ch, LX[lineAt] + Math.sin(T * 2) * 0.4, 0, lz + 0.6 + Math.cos(T * 2) * 0.3, 60); g.globalAlpha = 1; }   // 寄ってくる 魚の影
    } else for (var i = 0; i < 3; i++) ring(LX[i], deep(i), "rgba(255,255,255," + (0.15 + 0.1 * Math.sin(T * 3 + i)) + ")", 0.45);   // 投げられる所
    drawAll(items);
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text("めあて " + CFG.need, W - 12, 24 + u * 3.4, u * 0.8, "#fff", "right");
      var h = mode === "cast" ? "どこに 投げる？（右ほど 深い）" : mode === "wait" ? "まって…" : mode === "bite" ? "！ いま タップ！" : runT > 0 ? "⚡ あばれてる！ 手を止めて" : "タップで 巻く";
      text(h, W / 2, H * 0.22, fitSize(h, u * (mode === "bite" ? 2 : 1.1)), mode === "bite" ? "#ffe27a" : mode === "reel" && runT > 0 ? "#ff9a8a" : "#ffffff");
      if (mode === "reel") {
        bar(W * 0.25, H * 0.27, W * 0.6, u * 0.5, prog, "#5ed17a");
        bar(W * 0.25, H * 0.27 + u, W * 0.6, u * 0.5, tense, tense > 0.75 ? "#ff6b5e" : "#ffe27a");
        text("よせる", W * 0.25 - 8, H * 0.27 + u * 0.25, u * 0.6, "#fff", "right");
        text("張り", W * 0.25 - 8, H * 0.27 + u * 1.25, u * 0.6, "#fff", "right");
      }
      if (msgT > 0) text(msg, W / 2, H * 0.37, fitSize(msg, u), "#ffe27a");
      showCombo(combo);
    }
  }
};`,

    cook: String.raw`// お店をまわす（Issue #121。料理の経営ゲームの定番「注文・同時に作る・待てる時間の棒・チップ」）: 3 つの台で それぞれ CFG.dishes の 1 品を作る。
// 台をタップすると 作りはじめ、できあがり（✨）を もう一度タップすると、その品を待つ客のうち いちばん待った人に出す。出さずに置くと こげる（🔥。タップで 片づける）。
// 客（CFG.guests）は 注文と 待てる時間の棒を持って 並ぶ。早く出すほど チップが多い。待ちきれずに 帰ると ❤ が減る。続けて出すと コンボ。
// ときどき 急ぎの客（CFG.vip。チップ 3 倍）。半分すぎたら「混んできた！」と知らせて 客が増える。時間までに 💰 CFG.need で 勝ち
var stoves = [], guests = [], lives = 0, combo = 0, best = 0, comeT = 0, rush = false, msg = "", msgT = 0, served = 0;
function say(s) { msg = s; msgT = 1.4; }
function seatX(k) { return -1.5 + k; }
function addGuest() {
  var vip = Math.random() < CFG.vipRate, pat = (vip ? 0.6 : 1) * CFG.patience * (rush ? 0.85 : 1);
  guests.push({ ch: vip ? CFG.vip : pick(CFG.guests), want: rnd(3), pat: pat, max: pat, vip: vip, x: 2.6 });
}
var game = {
  start: function () { stoves = [{ st: "idle", t: 0 }, { st: "idle", t: 0 }, { st: "idle", t: 0 }]; guests = []; lives = CFG.lives; combo = 0; best = 0; comeT = 0.8; rush = false; msgT = 0; served = 0; },
  press: function (i) {
    var s = stoves[i];
    if (s.st === "idle") { s.st = "cook"; s.t = CFG.cookSec[i]; tone(400, 0.06, "triangle", 0.15); return; }
    if (s.st === "cook") { say(CFG.dishes[i] + " まだ できていない"); sfx("tap"); return; }
    if (s.st === "burnt") { s.st = "idle"; say("こげたのを 片づけた"); sfx("tap"); return; }
    var k = -1;   // できあがり: その品を待つ客のうち、のこりの時間が いちばん少ない人へ
    for (var j = 0; j < guests.length; j++) if (guests[j].want === i && (k < 0 || guests[j].pat < guests[k].pat)) k = j;
    if (k < 0) { say(CFG.dishes[i] + " を待つ客が いない"); sfx("tap"); return; }
    var gu = guests[k], tip = Math.round(CFG.tip * gu.pat / gu.max * (gu.vip ? 3 : 1));
    combo++; best = Math.max(best, combo); served++;
    var add = CFG.prices[i] + tip + Math.floor(combo / 4);
    score += add; gotIt(gu.x, 0.5, 3.2, "+" + add + " 💰"); chime(combo);
    if (gu.vip) { quake(unit() * 0.4, 0.2); pop("また 来るよ！", 0, 1.4, 3, "#ffe27a"); }
    guests.splice(k, 1); s.st = "idle";
  },
  update: function (dt) {
    var i;
    msgT -= dt;
    if (!rush && timeLeft < CFG.seconds * 0.5) { rush = true; say("⚠ 混んできた！"); tone(220, 0.3, "square", 0.15); }
    comeT -= dt;
    if (comeT <= 0) { comeT = (rush ? 0.6 : 1) * CFG.comeEvery * (0.7 + Math.random() * 0.6); if (guests.length < 4) addGuest(); }
    for (i = 0; i < 3; i++) {
      var s = stoves[i];
      if (s.st === "cook") { s.t -= dt; if (s.t <= 0) { s.st = "ready"; s.t = CFG.burnSec; tone(880, 0.08, "square", 0.12); } }
      else if (s.st === "ready") { s.t -= dt; if (s.t <= 0) { s.st = "burnt"; combo = 0; flashOn("rgba(255,120,0,0.25)", 0.2); sfx("bad"); say(CFG.dishes[i] + " が こげた！"); } }
    }
    for (i = guests.length - 1; i >= 0; i--) {
      var gu = guests[i];
      gu.x += (seatX(i) - gu.x) * Math.min(1, dt * 6);
      gu.pat -= dt;
      if (gu.pat <= 0) {
        guests.splice(i, 1); lives--; combo = 0; ouch(gu.x, 0.5, 3.2); say(gu.ch + " が 帰ってしまった");
        if (lives <= 0) { finish(false, "（💰 " + score + " / " + CFG.need + "）"); return; }
      }
    }
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて 💰 " + CFG.need + "・" + served + " 人）"); },
  draw: function () {
    drawWorld(0);
    var u = unit(), items = [], i;
    for (i = 0; i < guests.length; i++) items.push({ ch: guests[i].ch, x: guests[i].x, y: 0, z: 3.2, size: 120 });
    for (i = 0; i < 3; i++) {
      var s = stoves[i];
      items.push({ ch: s.st === "burnt" ? "🔥" : CFG.stove, x: LX[i], y: 0, z: 1, size: 100 });
      if (s.st === "ready") items.push({ ch: CFG.dishes[i], x: LX[i], y: 0.45 + Math.sin(T * 6) * 0.05, z: 1, size: 75 });
    }
    drawAll(items);
    for (i = 0; i < guests.length; i++) {   // 注文の ふきだしと 待てる時間の棒
      var gu = guests[i], p = proj(gu.x, 0, 3.2), sz = 120 * p.k * u / 20, by = p.y - sz * 1.5;
      g.fillStyle = gu.vip ? "rgba(255,236,150,0.95)" : "rgba(255,255,255,0.9)"; g.fillRect(p.x - sz * 0.45, by - sz * 0.45, sz * 0.9, sz * 0.5);
      g.font = (sz * 0.38) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(CFG.dishes[gu.want], p.x, by - sz * 0.2);
      bar(p.x - sz * 0.45, by + sz * 0.1, sz * 0.9, Math.max(3, sz * 0.08), gu.pat / gu.max, gu.pat / gu.max < 0.3 ? "#ff6b5e" : "#5ed17a");
    }
    for (i = 0; i < 3; i++) {   // 台の名前と 作っている間の棒・こげるまでの棒
      var st = stoves[i], q = proj(LX[i], 0, 1), sq = 100 * q.k * u / 20;
      text(CFG.dishes[i], q.x, q.y + u * 0.9, u * 0.9, "#fff");
      if (st.st === "cook") bar(q.x - sq / 2, q.y - sq * 1.3, sq, Math.max(4, sq * 0.08), 1 - st.t / CFG.cookSec[i], "#ffe27a");
      else if (st.st === "ready") { bar(q.x - sq / 2, q.y - sq * 1.3, sq, Math.max(4, sq * 0.08), st.t / CFG.burnSec, "#ff9a5e"); text("✨ できた", q.x, q.y - sq * 1.6, u * 0.8, "#ffe27a"); }
    }
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, score / CFG.need, score >= CFG.need ? "#5ed17a" : "#ffe27a");   // めあてまで
      if (msgT > 0) text(msg, W / 2, H * 0.2, fitSize(msg, u), "#ffe27a");
      showCombo(combo);
    }
  }
};`,

    fight: String.raw`// 格闘（Issue #121。対戦格闘の定番「読み合い・ガード・コンボ・必殺ゲージ」）: 左＝ガード、まん中＝パンチ、右＝必殺（ゲージが満タンのとき）。
// あいては わざの前に かまえる（👊 うつ・✋ つかむ）。うつ は ガードで防ぐ。つかむ は ガードできないので、かまえの間に パンチで止める（カウンターで 2 倍）。
// あいてが 🛡 で守っている間の パンチは 効かない（必殺は 守りをこわす）。パンチを 続けて当てると コンボで 力が増える。当てる・防ぐと ゲージがたまる。
// CFG.need 人 たおせば 勝ち（最後は ボス CFG.boss）
var foeHp = 0, foeMax = 1, myHp = 0, level = 0, fst = "idle", fT = 0, kind = "hit", guardT = 0, punchT = 0, meter = 0, hits = 0, hitsT = 0, best = 0, msg = "", msgT = 0, dieT = 0, lunge = 0, wob = 0;
function isBoss() { return level >= CFG.need; }
function speed() { return 1 + (level - 1) * 0.15 + (isBoss() ? 0.15 : 0); }
function newFoe() { level++; foeMax = CFG.foeHp + (level - 1) * CFG.foeUp + (isBoss() ? CFG.bossHp : 0); foeHp = foeMax; fst = "idle"; fT = 1.2; }
function say(s) { msg = s; msgT = 1; }
function hurtFoe(d, label, big) {
  foeHp -= d; wob = 0.25;
  pop("-" + d, 0.75, 3, 0, big ? "#ffe27a" : "#ffffff"); burst(0.6, 1.2, 0, big ? "#ffe27a" : "#ffffff", big ? 24 : 8);
  quake(unit() * (big ? 1 : 0.3), big ? 0.3 : 0.1); stopT = big ? 0.12 : 0.04;
  if (label) say(label);
  if (foeHp <= 0) {
    score++; dieT = 0.8; fst = "down"; say((isBoss() ? "ボスを " : "") + "たおした！"); sfx("good");
    if (score >= CFG.need) finish(true, "（コンボ最高 " + best + "）");
  }
}
var game = {
  start: function () { level = 0; newFoe(); myHp = CFG.myHp; meter = 0; hits = 0; hitsT = 0; best = 0; guardT = 0; punchT = 0; dieT = 0; msgT = 0; lunge = 0; wob = 0; },
  press: function (i) {
    if (dieT > 0) return;
    if (i === 0) { guardT = CFG.guardSec; tone(300, 0.05, "triangle", 0.12); return; }
    if (i === 2) {
      if (meter < 1) { say("ゲージが たりない"); sfx("tap"); return; }
      meter = 0; guardT = 0; flashOn("rgba(255,230,120,0.4)", 0.25); tone(220, 0.3, "sawtooth", 0.25, 880);
      if (fst === "wind" || fst === "block") { fst = "idle"; fT = 1.2 / speed(); }
      hurtFoe(CFG.special, "必殺！", true); return;
    }
    if (punchT > 0) return;
    punchT = 0.22; guardT = 0;
    if (fst === "block") { hits = 0; say("🛡 はじかれた！"); tone(200, 0.06, "square", 0.1); return; }
    hits = hitsT > 0 ? hits + 1 : 1; hitsT = 0.9; best = Math.max(best, hits);
    var counter = fst === "wind", d = (CFG.punch + Math.floor(hits / 2)) * (counter ? 2 : 1);
    meter = Math.min(1, meter + CFG.gain);
    if (counter) { fst = "idle"; fT = 1 / speed(); }
    sfx("shot"); hurtFoe(d, counter ? "カウンター！" : hits >= 3 ? hits + " HIT！" : "", counter);
  },
  update: function (dt) {
    msgT -= dt; guardT -= dt; punchT -= dt; hitsT -= dt; lunge -= dt; wob -= dt;
    if (hitsT <= 0) hits = 0;
    if (dieT > 0) { dieT -= dt; if (dieT <= 0) { newFoe(); say(isBoss() ? "ボスが あらわれた！" : "つぎの あいて！"); } return; }
    fT -= dt;
    if (fT > 0) return;
    if (fst === "idle") {   // つぎの手を えらぶ（守る か、かまえて うつ・つかむ）
      if (Math.random() < CFG.blockRate) { fst = "block"; fT = 0.9; }
      else { fst = "wind"; kind = Math.random() < CFG.grabRate ? "grab" : "hit"; fT = CFG.tell / speed(); tone(kind === "grab" ? 520 : 180, 0.12, "square", 0.12); }
    } else if (fst === "wind") {
      lunge = 0.3;
      var d = CFG.foeDmg + Math.floor((level - 1) / 2) + (isBoss() ? 2 : 0);
      if (kind === "hit" && guardT > 0) { meter = Math.min(1, meter + CFG.gain); say("ガード！"); burst(-0.3, 1.2, 0, "#9be7ff", 8); tone(900, 0.05, "square", 0.12); }
      else {
        if (kind === "grab" && guardT > 0) d += 1;   // つかみは ガードを こえる
        myHp -= d; hits = 0; ouch(-0.75, 1.2, 0); say((kind === "grab" ? "つかまれた！ -" : "くらった！ -") + d);
        if (myHp <= 0) { finish(false, "（たおした " + score + " / " + CFG.need + "）"); return; }
      }
      fst = "idle"; fT = (0.6 + Math.random() * 0.8) / speed();
    } else { fst = "idle"; fT = 0.5 / speed(); }
  },
  timeUp: function () { finish(score >= CFG.need, "（めあて " + CFG.need + "）"); },
  draw: function () {
    drawWorld(0);
    var u = unit(), ch = isBoss() && CFG.boss ? CFG.boss : CFG.foes[(level - 1) % CFG.foes.length], big = isBoss() ? 480 : 380, i;
    // 横から見た 2 人（#199）: 自分は左・あいては右。こうげきのときは 横へ ふみこむ
    var fx0 = 0.75 - (lunge > 0 ? Math.sin(lunge / 0.3 * 3.14) * 0.7 : 0) + (fst === "wind" ? 0.1 : 0), fs = dieT > 0 ? big * dieT / 0.8 : big;
    if (fs > 5) sprite(ch, fx0 + (wob > 0 ? Math.sin(T * 60) * 0.08 : 0), 0.05 + Math.sin(T * 4) * 0.04, 0, fs);
    if (dieT <= 0 && (fst === "wind" || fst === "block")) {   // あいての かまえ（先に見せる）
      var icon = fst === "block" ? "🛡️" : kind === "grab" ? "✋" : "👊", pp = proj(0.75, isBoss() ? 4.2 : 3.4, 0);
      g.font = (u * (2 + Math.abs(Math.sin(T * 12)) * 0.6)) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000"; g.fillText(icon, pp.x, pp.y);
    }
    sprite(CFG.hero, -0.75 + (punchT > 0 ? 0.35 : 0), 0, 0, 340);
    if (guardT > 0) sprite("🛡️", -0.3, 0.5, 0, 170);
    bar(W * 0.25, H * 0.12, W * 0.5, u * 0.6, foeHp / foeMax, "#ff6b5e");
    text((isBoss() ? "ボス　" : "") + "あいて " + level + " / " + CFG.need, W / 2, H * 0.12 - u * 0.9, u * 0.8, "#fff");
    var tell = dieT > 0 ? "" : fst === "wind" ? (kind === "grab" ? "✋ つかみ → パンチで 止める" : "👊 こうげき → ガード") : fst === "block" ? "🛡 守り → 必殺で こわす" : "";
    if (tell) text(tell, W / 2, H * 0.12 + u * 1.5, fitSize(tell, u * 0.9), fst === "wind" ? "#ff9a8a" : "#9be7ff");
    if (msgT > 0) text(msg, W / 2, H * 0.5, fitSize(msg, u * (1.2 + msgT * 0.6)), "#ffe27a");
    text(CFG.hero + " " + Math.max(0, myHp) + " / " + CFG.myHp, W / 2, H * 0.7, u, "#fff");
    bar(W * 0.25, H * 0.7 + u * 0.8, W * 0.5, u * 0.45, myHp / CFG.myHp, "#5ed17a");
    bar(W * 0.25, H * 0.7 + u * 1.6, W * 0.5, u * 0.35, meter, meter >= 1 ? "#ffe27a" : "#9b8cff");   // 必殺の ゲージ
    var labels = ["🛡 ガード", "👊 パンチ", meter >= 1 ? "💥 必殺！" : "💥 必殺"];
    for (i = 0; i < 3; i++) {
      var x = W * i / 3 + 6, y = H * 0.84, w = W / 3 - 12, h = H * 0.13;
      g.globalAlpha = i === 2 && meter < 1 ? 0.45 : 0.9; g.fillStyle = CFG.button; g.fillRect(x, y, w, h); g.globalAlpha = 1;
      text(labels[i], x + w / 2, y + h / 2, fitSize(labels[i], u, w - 8), "#fff");
    }
    if (state === "play") showCombo(hits);
  }
};`,

    cards: String.raw`// 21（Issue #121。トランプの定番「ひく・とめる・倍にする」）: 手札の合計を 21 に近づける。21 を こえたら 負け。親（CFG.dealer）は 17 以上になるまで ひく。
// 左＝もう 1 枚ひく、まん中＝とめる、右＝かけを 倍にして 1 枚だけひく（最初の 2 枚のときだけ）。A は 1 か 11、J・Q・K は 10。
// 勝つと かけた分（CFG.bet）だけ チップ（CFG.chip）が増え、最初の 2 枚で 21 なら 1.5 倍。続けて勝つと コンボで おまけ。
// チップが CFG.need になれば 勝ち、0 になれば 負け
var deck = [], me = [], dl = [], chips = 0, bet = 0, ph = "deal", phT = 0, streak = 0, best = 0, msg = "", msgT = 0, msgC = "#fff", rounds = 0, hidden = true;
var SUITS = ["♠", "♥", "♦", "♣"], RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
function draw1() {   // 山から 1 枚（なくなったら 新しい山）
  if (!deck.length) for (var s = 0; s < 4; s++) for (var r = 0; r < 13; r++) deck.push({ s: s, r: r });
  return deck.splice(rnd(deck.length), 1)[0];
}
function total(h) { var t = 0, a = 0; for (var i = 0; i < h.length; i++) { var r = h[i].r; t += r === 0 ? 11 : r >= 9 ? 10 : r + 1; if (r === 0) a++; } while (t > 21 && a > 0) { t -= 10; a--; } return t; }
function say(s, c) { msg = s; msgC = c || "#ffffff"; msgT = 1.6; }
function newRound() { rounds++; me = []; dl = []; hidden = true; bet = Math.min(CFG.bet, chips); ph = "deal"; phT = 0.3; }
function settle(win, mult) {   // 1 勝ち・0 引き分け・-1 負け
  hidden = false; ph = "result"; phT = 1.5;
  if (win > 0) {
    streak++; best = Math.max(best, streak);
    var add = Math.round(bet * (mult || 1)) + (streak >= 2 ? streak - 1 : 0);
    chips += add; gotIt(0, 0.6, 2, "+" + add + " " + CFG.chip); chime(streak);
    if (mult > 1) { quake(unit() * 0.5, 0.25); stopT = 0.1; }
  } else if (win < 0) { streak = 0; chips -= bet; ouch(0, 0.6, 2); }
  else { say("引き分け", "#dddddd"); sfx("tap"); }
}
function stand() { ph = "dealer"; hidden = false; phT = 0.6; }
function dealerPlay() {
  if (total(dl) < 17) { dl.push(draw1()); tone(600, 0.04, "triangle", 0.12); phT = 0.55; return; }
  var a = total(me), b = total(dl);
  if (b > 21) { say("親が 21 を こえた！ 勝ち", "#ffe27a"); settle(1); }
  else if (a > b) { say(a + " 対 " + b + "　勝ち！", "#ffe27a"); settle(1); }
  else if (a < b) { say(a + " 対 " + b + "　負け…", "#ff9a8a"); settle(-1); }
  else settle(0);
}
function bust() { say(total(me) + "　21 を こえた…", "#ff9a8a"); settle(-1); }
function card(c, x, y, w, back) {
  var h = w * 1.4;
  g.fillStyle = back ? CFG.back : "#ffffff"; g.fillRect(x - w / 2, y - h / 2, w, h);
  g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 2; g.strokeRect(x - w / 2, y - h / 2, w, h);
  if (back) return;
  g.fillStyle = c.s === 1 || c.s === 2 ? "#d11" : "#111"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "bold " + (w * 0.34) + "px system-ui, sans-serif"; g.fillText(RANKS[c.r], x, y - h * 0.18);
  g.font = (w * 0.42) + "px system-ui, sans-serif"; g.fillText(SUITS[c.s], x, y + h * 0.2);
}
var game = {
  start: function () { deck = []; chips = CFG.chips; streak = 0; best = 0; rounds = 0; msgT = 0; score = chips; newRound(); },
  press: function (i) {
    if (ph !== "me") return;
    if (i === 0) { me.push(draw1()); sfx("tap"); if (total(me) > 21) bust(); else if (total(me) === 21) stand(); return; }
    if (i === 1) { stand(); sfx("tap"); return; }
    if (me.length !== 2 || chips < bet * 2) { say(me.length !== 2 ? "倍は 最初の 2 枚の ときだけ" : "チップが たりない"); sfx("tap"); return; }
    bet *= 2; me.push(draw1()); say("かけを 倍にした！", "#9be7ff"); tone(880, 0.1, "square", 0.15);
    if (total(me) > 21) bust(); else stand();
  },
  update: function (dt) {
    msgT -= dt; phT -= dt; score = chips;
    if (phT > 0) return;
    if (ph === "deal") {   // 1 枚ずつ 配る（あなた → 親 → あなた → 親。親の 2 枚目は ふせる）
      if (me.length < 2 || dl.length < 2) { if (me.length <= dl.length) me.push(draw1()); else dl.push(draw1()); tone(600, 0.04, "triangle", 0.12); phT = 0.25; return; }
      ph = "me";
      if (total(me) === 21) { hidden = false; if (total(dl) === 21) settle(0); else { say("21 そろい！ 1.5 倍", "#ffe27a"); settle(1, 1.5); } }
      return;
    }
    if (ph === "dealer") { dealerPlay(); return; }
    if (ph === "result") {
      if (chips >= CFG.need) { finish(true, "（" + rounds + " 回で）"); return; }
      if (chips <= 0) { finish(false, "（" + rounds + " 回）"); return; }
      newRound();
    }
  },
  timeUp: function () { finish(chips >= CFG.need, "（" + CFG.chip + " " + chips + " / " + CFG.need + "）"); },
  draw: function () {
    drawWorld(0);
    var u = unit(), w = Math.min(W * 0.16, H * 0.1), i, n;
    sprite(CFG.dealer, 0, 0.2, 4.5, 200);
    n = dl.length; for (i = 0; i < n; i++) card(dl[i], W / 2 + (i - (n - 1) / 2) * w * 0.75, H * 0.36, w, i === 1 && hidden);
    n = me.length; for (i = 0; i < n; i++) card(me[i], W / 2 + (i - (n - 1) / 2) * w * 0.75, H * 0.62, w, false);
    if (dl.length) text("親 " + (hidden ? "?" : total(dl)), W / 2, H * 0.36 - w * 0.95, u * 0.9, "#ffffff");
    if (me.length) text("あなた " + total(me), W / 2, H * 0.62 + w * 0.95, u, total(me) > 21 ? "#ff9a8a" : "#ffe27a");
    if (msgT > 0) text(msg, W / 2, H * 0.49, fitSize(msg, u * 1.2), msgC);
    var labels = ["🃏 ひく", "✋ とめる", "✖2 倍にする"];
    for (i = 0; i < 3; i++) {
      var x = W * i / 3 + 6, y = H * 0.85, bw = W / 3 - 12, bh = H * 0.12;
      g.globalAlpha = ph === "me" && (i < 2 || me.length === 2) ? 0.92 : 0.4; g.fillStyle = CFG.button; g.fillRect(x, y, bw, bh); g.globalAlpha = 1;
      text(labels[i], x + bw / 2, y + bh / 2, fitSize(labels[i], u, bw - 8), "#fff");
    }
    if (state === "play") { text("めあて " + CFG.need + "　かけ " + bet, 12, 24 + u * 1.6, u * 0.8, "#fff", "left"); showCombo(streak); }
  }
};`,

    escape: String.raw`// 部屋から出る（Issue #121。脱出ゲームの定番「調べる・道具を使う・暗号を入れる」）: 部屋の 3 か所（左・まん中・右）を タップして調べる。
// どこかに 道具（CFG.tool）、どこかに 鍵のかかった箱（🔒）。道具を持って 箱を調べると あき、中の メモに 暗号（◀ ● ▶ の並び）が 書いてある。
// メモを見つけたら、暗号の順に 左・まん中・右を タップして とびらに入れる（まちがえると ⏱ が CFG.penalty 秒へる）。のこりの 1 か所は ⏳（時間が ふえる）か 何もない。
// 部屋ごとに 暗号が 1 つ長くなり、3 つめからは メモが 右から書いてある。CFG.rooms 部屋 出れば 勝ち
var room = 0, spots = [], tool = false, code = [], input = [], ph = "look", msg = "", msgT = 0, openT = 0, lit = -1, litT = 0;
var ARW = ["◀", "●", "▶"];
function say(s) { msg = s; msgT = 1.6; }
function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function newRoom() {
  room++; tool = false; code = []; input = []; ph = "look";
  var order = shuffle([0, 1, 2]), names = shuffle(CFG.spots.slice()), i;
  spots = [];
  for (i = 0; i < 3; i++) spots.push({ ch: names[i], what: "none", done: false });
  spots[order[0]].what = "tool"; spots[order[1]].what = "box"; spots[order[2]].what = Math.random() < 0.6 ? "time" : "none";
  for (i = 0; i < CFG.codeLen + room - 1; i++) code.push(rnd(3));
  say("部屋 " + room + " / " + CFG.rooms + "　しらべよう");
}
var game = {
  start: function () { room = 0; msgT = 0; openT = 0; newRoom(); },
  press: function (i) {
    if (openT > 0) return;
    lit = i; litT = 0.2;
    if (ph === "code") {
      input.push(i); tone(400 + i * 150, 0.08, "triangle", 0.15);
      if (input[input.length - 1] !== code[input.length - 1]) { input = []; timeLeft -= CFG.penalty; ouch(LX[i], 0.5, 3); say("ちがう！ ⏱ -" + CFG.penalty); return; }
      if (input.length === code.length) { score += 10; openT = 1.2; gotIt(0, 0.8, 4, "ひらいた！"); quake(unit() * 0.4, 0.2); }
      return;
    }
    var s = spots[i];
    if (s.what === "tool" && !s.done) { s.done = true; tool = true; gotIt(LX[i], 0.5, 2.4, CFG.tool + " 見つけた！"); say(CFG.tool + " を 手に入れた"); return; }
    if (s.what === "box" && !s.done) {
      if (!tool) { say("🔒 かぎが かかっている"); tone(200, 0.1, "square", 0.12); quake(unit() * 0.15, 0.1); return; }
      s.done = true; gotIt(LX[i], 0.5, 2.4, "📜 メモ！"); say("メモの 暗号で とびらを あけよう"); ph = "code"; return;
    }
    if (s.what === "time" && !s.done) { s.done = true; timeLeft += 4; score += 2; gotIt(LX[i], 0.5, 2.4, "⏳ +4"); return; }
    say(s.done ? "もう しらべた" : "何もない…"); s.done = true; sfx("tap");
  },
  update: function (dt) {
    msgT -= dt; litT -= dt;
    if (openT > 0) {
      openT -= dt; dist += dt * 2;
      if (openT <= 0) {
        if (room >= CFG.rooms) { score += Math.ceil(timeLeft); finish(true, "（のこり ⏱ " + Math.ceil(timeLeft) + " が ボーナス）"); }
        else newRoom();
      }
    }
  },
  timeUp: function () { finish(false, "（部屋 " + room + " / " + CFG.rooms + "）"); },
  draw: function () {
    drawWorld(0);
    var u = unit(), i;
    for (i = 0; i < 3; i++) {
      var s = spots[i];
      if (lit === i && litT > 0) ring(LX[i], 2.4, "rgba(255,255,200,0.5)", 0.5);
      g.globalAlpha = s.done ? 0.45 : 1; sprite(s.ch, LX[i], 0, 2.4, 130); g.globalAlpha = 1;
      if (s.what === "box" && !s.done) sprite("🔒", LX[i] + 0.35, 0.5, 2.3, 60);
    }
    if (openT > 0) { g.fillStyle = "rgba(255,255,230," + Math.min(0.9, 1.2 - openT) + ")"; g.fillRect(0, 0, W, H); }
    if (state === "play") {
      text("部屋 " + room + " / " + CFG.rooms, 12, 24 + u * 1.6, u * 0.85, "#fff", "left");
      text("持ち物 " + (tool ? CFG.tool : "－"), W - 12, 24 + u * 3.4, u * 0.85, "#fff", "right");
      if (ph === "code") {
        var rev = room >= 3, shown = rev ? code.slice().reverse() : code, seq = "📜 " + shown.map(function (k) { return ARW[k]; }).join(" ");
        var inp = input.map(function (k) { return ARW[k]; }).join(" ") + (input.length < code.length ? " _" : "");
        g.fillStyle = "rgba(0,0,0,0.6)"; g.fillRect(W * 0.1, H * 0.16, W * 0.8, u * 5.2);
        text(seq, W / 2, H * 0.16 + u * 1.1, fitSize(seq, u * 1.3, W * 0.74), "#fff3c4");
        text(rev ? "（メモは 右から 書いてある）" : "この順に とびらへ 入れる", W / 2, H * 0.16 + u * 2.4, fitSize("（メモは 右から 書いてある）", u * 0.7, W * 0.74), "#fff3c4");
        text(inp, W / 2, H * 0.16 + u * 3.9, u * 1.2, "#9be7ff");
        for (i = 0; i < 3; i++) text(ARW[i], W * (i + 0.5) / 3, H * 0.9, u * 2, lit === i && litT > 0 ? "#ffe27a" : "#ffffff");
      }
      if (msgT > 0) text(msg, W / 2, ph === "code" ? H * 0.16 + u * 6.4 : H * 0.2, fitSize(msg, u), "#ffe27a");
    }
  }
};`,

    camera: String.raw`// カメラで体を動かす（Issue #138）: 前のカメラの映像を 左右反転して うすく出し、前のこまとの差で「動いた所」を見つける。
// 画面に出る CFG.good の上で 手を動かすと さわったことになり、続けてさわると コンボ。CFG.bad（💣）に さわると ❤ が減る。ときどき CFG.gold（5 点）。
// カメラは 始めのタップのあとに頼む（使えない・断られたときは 指のタッチで遊ぶ）。映像は この画面の中だけで使い、どこへも送らない・残さない。
// 的は 出てから CFG.life 秒で消え（まわりの輪が 残りの時間）、取りのがすと コンボが切れる。時間まで に CFG.need 点で 勝ち
var objs = [], lives = 0, spawnT = 0, combo = 0, best = 0, hurtT = 0;
var vid = null, camTried = false, camMsg = "", small = null, sg = null, MW = 24, MH = 0, prev = null, moved = null, movedN = 0;
function camOff(why) { camMsg = why || "カメラが 使えないので 指で タッチ"; vid = null; }
function startCam() {   // 始めのタップのあとに 1 度だけ。前のカメラ・小さめの映像で頼む
  camTried = true;
  var md = typeof navigator !== "undefined" && navigator.mediaDevices;
  if (!md || !md.getUserMedia) { camOff(); return; }
  camMsg = "カメラを 待っています…";
  try {
    md.getUserMedia({ video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } }, audio: false }).then(function (s) {
      var v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.srcObject = s;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      vid = v; camMsg = "";
    }, function () { camOff(); });
  } catch (e) { camOff(); }
}
function camReady() { return !!(vid && vid.readyState >= 2 && vid.videoWidth); }
function cover(ctx, w, h) {   // 映像を 画面を覆う大きさで 左右反転して描く（鏡のように）
  var vw = vid.videoWidth, vh = vid.videoHeight, s = Math.max(w / vw, h / vh), dw = vw * s, dh = vh * s;
  ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); ctx.drawImage(vid, (w - dw) / 2, (h - dh) / 2, dw, dh); ctx.restore();
}
function sense() {   // 小さく縮めた映像の 明るさを前のこまと比べ、CFG.sense より変わった升を moved に 1 とする
  if (!camReady()) { movedN = 0; return; }
  var mh = Math.max(8, Math.round(MW * H / W)), i;
  if (!small || mh !== MH) {
    MH = mh; small = document.createElement("canvas"); small.width = MW; small.height = MH;
    sg = small.getContext("2d"); prev = null; moved = new Array(MW * MH);
  }
  cover(sg, MW, MH);
  var d = sg.getImageData(0, 0, MW, MH).data, cur = new Array(MW * MH);
  movedN = 0;
  for (i = 0; i < MW * MH; i++) {
    cur[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    moved[i] = prev && Math.abs(cur[i] - prev[i]) > CFG.sense ? 1 : 0;
    movedN += moved[i];
  }
  if (movedN > MW * MH * 0.5) { for (i = 0; i < moved.length; i++) moved[i] = 0; movedN = 0; }   // 明るさが まるごと変わったこまは 数えない
  prev = cur;
}
function rad() { return Math.min(W, H) * 0.09 * CFG.size; }
function movedAt(o) {   // 的のまわりで 動いた升の数
  if (!movedN || !moved) return 0;
  var r = rad(), n = 0, cx, cy;
  for (cy = 0; cy < MH; cy++) for (cx = 0; cx < MW; cx++) {
    if (!moved[cy * MW + cx]) continue;
    var dx = (cx + 0.5) / MW * W - o.x * W, dy = (cy + 0.5) / MH * H - o.y * H;
    if (dx * dx + dy * dy < r * r) n++;
  }
  return n;
}
function at(o) {   // 画面の場所を、手ごたえの部品の場所（奥行き 0）にする
  var road = Math.min(W * 0.3, H * 0.34);
  return { x: (o.x * W - W / 2) / road, y: (H * 0.92 - o.y * H) / road };
}
function addObj() {   // ほかの的と重ならない場所に 1 つ出す。進むほど 💣 が増える
  var x = 0, y = 0, k, j, ok;
  for (k = 0; k < 6; k++) {
    x = 0.14 + Math.random() * 0.72; y = 0.22 + Math.random() * 0.62; ok = true;
    for (j = 0; j < objs.length; j++) if (Math.abs(objs[j].x - x) < 0.2 && Math.abs(objs[j].y - y) < 0.14) ok = false;
    if (ok) break;
  }
  var r = Math.random(), bad = CFG.badRate + T / CFG.seconds * 0.15;
  var kind = r < CFG.goldRate ? "gold" : r < CFG.goldRate + bad ? "bad" : "good";
  objs.push({ x: x, y: y, kind: kind, ch: kind === "gold" ? CFG.gold : kind === "bad" ? pick(CFG.bad) : pick(CFG.good), t: 0, life: kind === "bad" ? CFG.life * 1.3 : CFG.life });
}
function touchObj(i) {
  var o = objs[i], a = at(o);
  objs.splice(i, 1);
  if (o.kind === "bad") {
    if (hurtT > 0) return;
    lives--; combo = 0; hurtT = 1; ouch(a.x, a.y, 0);
    if (lives <= 0) finish(false, "コンボ最高 " + best);
    return;
  }
  combo++; best = Math.max(best, combo);
  var add = o.kind === "gold" ? 5 : 1 + Math.floor(combo / 5);   // 5 つ続くごとに 1 回の点が増える
  score += add;
  if (o.kind === "gold") { gotIt(a.x, a.y, 0, "+5"); quake(unit() * 0.3, 0.15); }
  else { burst(a.x, a.y, 0, CFG.spark, 10); pop("+" + add, a.x, a.y, 0); chime(combo); }
}
var game = {
  start: function () {
    objs = []; lives = CFG.lives; spawnT = 0.8; combo = 0; best = 0; hurtT = 0;
    if (state === "play" && !camTried) startCam();   // 読み込んだだけ（試しの枠）では カメラを頼まない
  },
  tap: function (i) {   // キーの 1 2 3・← →: その列で いちばん古い的に さわる
    for (var j = 0; j < objs.length; j++) if (Math.floor(objs[j].x * 3) === i) { touchObj(j); return; }
    sfx("tap");
  },
  touch: function (px, py, down) {   // 指で さわる（カメラが無くても遊べる）
    if (!down) return;
    var r = rad();
    for (var j = objs.length - 1; j >= 0; j--) {
      var dx = px - objs[j].x * W, dy = py - objs[j].y * H;
      if (dx * dx + dy * dy < r * r * 1.3) { touchObj(j); return; }
    }
  },
  update: function (dt) {
    var up = 1 + T / CFG.seconds * CFG.speedUp, i;   // だんだん 早く出る
    hurtT -= dt; spawnT -= dt;
    sense();
    if (spawnT <= 0) { spawnT = CFG.spawnEvery / up; if (objs.length < 6) addObj(); }
    for (i = objs.length - 1; i >= 0; i--) {
      var o = objs[i];
      o.t += dt;
      if (o.t > 0.25 && movedAt(o) >= CFG.hits) { touchObj(i); if (state !== "play") return; continue; }
      if (o.t >= o.life) { if (o.kind !== "bad") combo = 0; objs.splice(i, 1); }   // 取りのがすと コンボが切れる
    }
  },
  timeUp: function () { finish(score >= CFG.need, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(T);
    var u = unit(), r = rad(), i, cx, cy;
    if (camReady()) {
      g.globalAlpha = CFG.camAlpha; cover(g, W, H); g.globalAlpha = 1;
      if (moved && movedN) {   // 動いた所を 光らせる（どこが動いたと見たかが 分かるように）
        g.fillStyle = CFG.spark; g.globalAlpha = 0.25;
        for (cy = 0; cy < MH; cy++) for (cx = 0; cx < MW; cx++) if (moved[cy * MW + cx]) g.fillRect(cx * W / MW, cy * H / MH, W / MW + 1, H / MH + 1);
        g.globalAlpha = 1;
      }
    }
    for (i = 0; i < objs.length; i++) {
      var o = objs[i], x = o.x * W, y = o.y * H, left = 1 - o.t / o.life, bob = Math.sin(T * 5 + i) * u * 0.15;
      g.strokeStyle = o.kind === "bad" ? "rgba(255,80,80,0.9)" : o.kind === "gold" ? "#ffe27a" : "rgba(255,255,255,0.85)";
      g.lineWidth = Math.max(3, u * 0.3);
      g.beginPath(); g.arc(x, y, r, -1.5708, -1.5708 + 6.2832 * Math.max(0, left)); g.stroke();   // まわりの輪が 残りの時間
      if (o.kind === "bad" && Math.floor(T * 6) % 2) { g.fillStyle = "rgba(255,60,60,0.25)"; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); }
      g.fillStyle = "#000"; g.font = (r * 1.2) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(o.ch, x, y + bob);
    }
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, score / CFG.need, CFG.line);   // 勝ちまでの点
      if (camMsg) text(camMsg, W / 2, H - u * 1.5, fitSize(camMsg, u * 0.9), "#9be7ff");
      showCombo(combo);
    }
  }
};`,

    // ---- ここから下の 2 つは Issue #152（2026-12-09）で足した レトロなゲーム。どちらも 平らな画面で、玉の動きを この場で計算する。
    // 昔からある遊びの形（玉を はね返して ブロックをこわす・フリッパーで 玉を打つ）だけを使い、実在のゲームの名前・絵・面は まねしない。
    breakout: String.raw`// ブロックくずし（Issue #152）: 下のパドルで 玉を はね返し、上に並んだ ブロックを こわす。パドルは 指でなぞった所（マウス・← →）へ動く。
// パドルに 当たる場所で はね返る向きが変わる。パドルに戻るまでに 続けて こわすと コンボで 点が増える。上の CFG.hardRows 段は 2 回で こわれる。
// ときどき CFG.power が落ちてきて、取ると CFG.wideSec 秒 パドルが のびる。全部こわすと 次の面（少し速い）。玉を落とすと ❤ が減る。時間までに CFG.need 点で 勝ち
var bricks = [], remain = 0, bx = 0, by = 0, vx = 0, vy = 0, stuck = 0, padX = 0.5, aimX = 0.5, keyL = false, keyR = false;
var lives = 0, combo = 0, best = 0, wave = 0, wideT = 0, drops = [], trail = [];
if (cv.style) cv.style.touchAction = "none";   // なぞっている間に 画面が動かないように
cv.addEventListener("pointermove", function (e) { if (state === "play" && W) aimX = e.clientX / W; });
cv.addEventListener("touchmove", function (e) { var t = e.changedTouches && e.changedTouches[0]; if (t && state === "play" && W) aimX = t.clientX / W; }, { passive: true });
function lay() {   // ブロック・パドル・玉の 場所と大きさ（画面の大きさから 毎こま決める）
  var u = unit(), top = 24 + u * 3, bh = Math.min(u * 1.25, H * 0.045);
  return { top: top, bw: W / CFG.cols, bh: bh, y0: top + bh, py: H * 0.87, pw: W * CFG.paddle * (wideT > 0 ? 1.6 : 1), ph: u * 0.6, r: u * 0.38 };
}
function at(px, py) { var road = Math.min(W * 0.3, H * 0.34); return { x: (px - W / 2) / road, y: (H * 0.92 - py) / road }; }   // 画面の場所を、手ごたえの部品の場所（奥行き 0）にする
function newWave() {   // 次の面。2 面目・4 面目…は すきまのある並び
  wave++; bricks = []; remain = 0;
  for (var r = 0; r < CFG.rows; r++) {
    bricks.push([]);
    for (var c = 0; c < CFG.cols; c++) {
      var hp = (wave % 2 === 0 && (r + c) % 4 === 0) ? 0 : (r < CFG.hardRows ? 2 : 1);
      bricks[r].push(hp); if (hp) remain++;
    }
  }
}
function serve() { stuck = 0.8; combo = 0; trail = []; }   // 玉を パドルの上に のせ、少し待って 打ち出す
function ballSpeed() { return H * CFG.speed * (1 + T / CFG.seconds * CFG.speedUp) * (1 + (wave - 1) * 0.06); }   // 時間と面で 少しずつ速く
function alive(r, c) { return r >= 0 && r < bricks.length && c >= 0 && c < CFG.cols && bricks[r][c] > 0; }
function hit(r, c, L) {   // ブロックに 1 回当たった
  var x = (c + 0.5) * L.bw, y = L.y0 + (r + 0.5) * L.bh, a = at(x, y);
  bricks[r][c]--;
  if (bricks[r][c] > 0) { tone(300, 0.05, "square", 0.15); burst(a.x, a.y, 0, "#ffffff", 4); return; }   // かたいブロックは 1 回目では こわれない
  remain--; combo++; best = Math.max(best, combo);
  var add = 1 + Math.floor(combo / 4) + (r < CFG.hardRows ? 1 : 0);   // 4 つ続くごとに 1 回の点が増える
  score += add; burst(a.x, a.y, 0, CFG.colors[r % CFG.colors.length], 8); pop("+" + add, a.x, a.y, 0); chime(combo);
  if (combo % 5 === 0) quake(unit() * 0.25, 0.12);
  if (drops.length < 2 && Math.random() < CFG.dropRate) drops.push({ x: x, y: y });
  if (remain <= 0) { score += CFG.clearBonus; pop("クリア +" + CFG.clearBonus, 0, 2, 0); flashOn("rgba(255,255,255,0.3)", 0.2); sfx("win"); newWave(); serve(); }
}
function fly(dt, L) {   // 玉を 4 きざみで動かし、壁・ブロック・パドルを見る（速くても すり抜けないように）
  var i, r, c, px = padX * W;
  for (i = 0; i < 4; i++) {
    bx += vx * dt / 4; by += vy * dt / 4;
    if (bx < L.r) { bx = L.r; vx = Math.abs(vx); tone(240, 0.03, "square", 0.08); }
    if (bx > W - L.r) { bx = W - L.r; vx = -Math.abs(vx); tone(240, 0.03, "square", 0.08); }
    if (by < L.top + L.r) { by = L.top + L.r; vy = Math.abs(vy); tone(240, 0.03, "square", 0.08); }
    r = Math.floor((by + (vy > 0 ? L.r : -L.r) - L.y0) / L.bh); c = Math.floor(bx / L.bw);   // 進む先（上下）のブロック
    if (alive(r, c)) { vy = -vy; hit(r, c, L); if (stuck > 0) return; continue; }
    r = Math.floor((by - L.y0) / L.bh); c = Math.floor((bx + (vx > 0 ? L.r : -L.r)) / L.bw);   // 横のブロック
    if (alive(r, c)) { vx = -vx; hit(r, c, L); if (stuck > 0) return; continue; }
    if (vy > 0 && by + L.r >= L.py && by - L.r <= L.py + L.ph && Math.abs(bx - px) <= L.pw / 2 + L.r) {   // パドル: 当たった場所で 向きが変わる（端ほど ななめ）
      var s = ballSpeed(), a = Math.max(-1, Math.min(1, (bx - px) / (L.pw / 2))) * 1.05 + (Math.random() - 0.5) * 0.1;
      vx = s * Math.sin(a); vy = -s * Math.cos(a); by = L.py - L.r; combo = 0; sfx("tap");
    }
    if (by > H + L.r * 2) {   // 落とした
      lives--; var o = at(bx, H * 0.9); ouch(o.x, o.y, 0);
      if (lives <= 0) finish(false, "コンボ最高 " + best); else serve();
      return;
    }
  }
}
var game = {
  start: function () { wave = 0; newWave(); lives = CFG.lives; best = 0; wideT = 0; drops = []; padX = 0.5; aimX = 0.5; keyL = false; keyR = false; serve(); },
  tap: function (i) { aimX = (i + 0.5) / 3; },   // キーの 1 2 3
  touch: function (px, py, down) { if (down && W) aimX = px / W; },
  key: function (k, down) { if (k === "ArrowLeft") keyL = down; else if (k === "ArrowRight") keyR = down; else return false; return true; },
  update: function (dt) {
    var L = lay(), half = L.pw / 2 / W, i;
    wideT -= dt;
    if (keyL) aimX -= dt * 1.3;
    if (keyR) aimX += dt * 1.3;
    aimX = Math.max(half, Math.min(1 - half, aimX));
    padX += (aimX - padX) * Math.min(1, dt * 18);
    if (stuck > 0) {
      stuck -= dt; bx = padX * W; by = L.py - L.r;
      if (stuck <= 0) { var s = ballSpeed(), a = (padX - 0.5) * 0.8 + (Math.random() - 0.5) * 0.6; vx = s * Math.sin(a); vy = -s * Math.cos(a); sfx("shot"); }
    } else {
      fly(dt, L);
      if (state !== "play") return;
      trail.push({ x: bx, y: by }); if (trail.length > 6) trail.shift();
    }
    for (i = drops.length - 1; i >= 0; i--) {   // 落ちてくる パワーアップ。パドルで取ると のびる
      var d = drops[i];
      d.y += H * 0.3 * dt;
      if (d.y >= L.py && d.y <= L.py + L.ph + L.r * 2 && Math.abs(d.x - padX * W) <= L.pw / 2 + L.r) { wideT = CFG.wideSec; var p = at(d.x, L.py); gotIt(p.x, p.y, 0, "のびた！"); drops.splice(i, 1); }
      else if (d.y > H + 40) drops.splice(i, 1);
    }
  },
  timeUp: function () { finish(score >= CFG.need, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(T);
    var L = lay(), u = unit(), r, c, i, px = padX * W, X = stuck > 0 ? px : bx, Y = stuck > 0 ? L.py - L.r : by;
    for (r = 0; r < bricks.length; r++) for (c = 0; c < CFG.cols; c++) {
      if (!bricks[r][c]) continue;
      var x = c * L.bw, y = L.y0 + r * L.bh;
      g.fillStyle = CFG.colors[r % CFG.colors.length]; g.fillRect(x + 1.5, y + 1.5, L.bw - 3, L.bh - 3);
      g.fillStyle = "rgba(255,255,255,0.35)"; g.fillRect(x + 1.5, y + 1.5, L.bw - 3, Math.max(2, L.bh * 0.2));
      if (bricks[r][c] > 1) { g.strokeStyle = "#ffffff"; g.lineWidth = 2; g.strokeRect(x + 4, y + 4, L.bw - 8, L.bh - 8); }   // かたいブロックの印
    }
    g.fillStyle = "#000"; g.font = (u * 1.1) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (i = 0; i < drops.length; i++) g.fillText(CFG.power, drops[i].x, drops[i].y);
    g.fillStyle = wideT > 0 ? CFG.spark : CFG.line; g.fillRect(px - L.pw / 2, L.py, L.pw, L.ph);
    g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(px - L.pw / 2, L.py, L.pw, Math.max(2, L.ph * 0.25));
    g.fillStyle = CFG.ball;
    if (stuck <= 0) for (i = 0; i < trail.length; i++) { g.globalAlpha = 0.08 * (i + 1); g.beginPath(); g.arc(trail[i].x, trail[i].y, L.r * 0.8, 0, 6.3); g.fill(); }   // 玉の尾
    g.globalAlpha = 1; g.beginPath(); g.arc(X, Y, L.r, 0, 6.3); g.fill();
    if (state === "play") {
      var info = "面 " + wave + (wideT > 0 ? "　" + CFG.power + " " + Math.ceil(wideT) : "");
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text(info, W / 2, 24 + u * 1.6, u * 0.85, wideT > 0 ? "#ffe27a" : "#fff");
      showCombo(combo);
    }
  }
};`,

    pinball: String.raw`// ピンボール（Issue #152）: 上から落ちてくる玉を、左右のフリッパーで 打ち返す。左をタップで 左、右で 右、まん中で 両方（PC は ← → ・スペース）。
// バンパー（CFG.bumpers）に当てると 点。続けて当てると コンボ。上の 5 つの ランプを 全部つけると ジャックポットで、CFG.feverSec 秒 点が 2 倍。
// 玉が 下へ落ちると ❤ が減る（出てから CFG.saveSec 秒のうちは セーフで、1 度だけ 出し直す）。時間までに CFG.need 点で 勝ち
var b = { x: 0, y: 0, vx: 0, vy: 0 }, fl = [], lamps = [], bumpT = [0, 0, 0], lives = 0, combo = 0, comboT = 0, best = 0, wait = 0, dropX = 0.5, saveT = 0, feverT = 0, lampT = 0;
var BUMP = [[0.27, 0.3], [0.73, 0.3], [0.5, 0.5]];   // バンパーの場所（台の幅に対する横・台の上からフリッパーまでに対する たて）
function tbl() {   // 台の場所と大きさ（画面の大きさから 毎こま決める。場面の台と同じ幅）。r 玉・th 壁の太さの半分・lx rx py フリッパーの軸・wy ななめの壁の上の端・ly ランプ・sy 玉の出る所
  var tw = Math.min(W, H * 0.62), x0 = (W - tw) / 2, top = 24 + unit() * 2.4, py = H * 0.86;
  return { tw: tw, x0: x0, top: top, py: py, r: tw * 0.028, th: tw * 0.012, lx: x0 + tw * 0.22, rx: x0 + tw * 0.78, len: tw * 0.23, br: tw * 0.075, wy: top + (py - top) * 0.76, ly: top + tw * 0.2, sy: top + tw * 0.28 };
}
function at(px, py) { var road = Math.min(W * 0.3, H * 0.34); return { x: (px - W / 2) / road, y: (H * 0.92 - py) / road }; }   // 画面の場所を、手ごたえの部品の場所（奥行き 0）にする
function serve(save) { wait = 0.9; dropX = 0.42 + Math.random() * 0.16; saveT = save ? CFG.saveSec : 0; }   // 少し待ってから、上の ▼ の所に 玉を出す
function flip(i) { if (fl[i].t <= 0) tone(180, 0.05, "square", 0.12); fl[i].t = CFG.flipSec; }   // フリッパーを上げる（押している間。長くても CFG.flipSec 秒）
function drop(i) { fl[i].t = Math.min(fl[i].t, 0.05); }
function ln(ax, ay, cx, cy, w, col) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.stroke(); }
function addScore(n, px, py) { var a = at(px, py), add = n * (feverT > 0 ? 2 : 1); score += add; pop("+" + add, a.x, a.y, 0); }
function bounce(ax, ay, cx, cy, R, e, wx, wy) {   // 線（a から c）に R より近ければ、押し出して はね返す。wx・wy は 線の先（c）の速さ（フリッパーが ふり上がる分だけ 強く飛ぶ）
  var dx = cx - ax, dy = cy - ay, k = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.y - ay) * dy) / (dx * dx + dy * dy)));
  var qx = ax + dx * k, qy = ay + dy * k, nx = b.x - qx, ny = b.y - qy, d = Math.sqrt(nx * nx + ny * ny);
  if (d >= R || d === 0) return 0;
  nx /= d; ny /= d; b.x = qx + nx * R; b.y = qy + ny * R;
  var dot = (b.vx - wx * k) * nx + (b.vy - wy * k) * ny;
  if (dot < 0) { b.vx -= (1 + e) * dot * nx; b.vy -= (1 + e) * dot * ny; }
  return 1;
}
function stepFlips(h) {   // フリッパーの角度を進める（a は 水平から下向きの角度。w は 角の速さ）
  for (var i = 0; i < 2; i++) {
    var f = fl[i], want = f.t > 0 ? -CFG.flipUp : CFG.flipRest;
    f.w = 0;
    if (f.a > want) { f.w = -CFG.flipSpeed; f.a = Math.max(want, f.a + f.w * h); }
    else if (f.a < want) { f.w = CFG.flipSpeed * 0.5; f.a = Math.min(want, f.a + f.w * h); }
  }
}
function stepBall(h, t) {   // 1 きざみ ぶん 玉を動かし、壁・フリッパー・バンパー・ランプ・落ちたかを見る
  var i, lim = H * 1.8, R = t.r + t.th, c = t.tw * 0.16;
  b.vy += H * CFG.gravity * h;
  var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  if (sp > lim) { b.vx *= lim / sp; b.vy *= lim / sp; }
  b.x += b.vx * h; b.y += b.vy * h;
  if (b.x < t.x0 + t.r) { b.x = t.x0 + t.r; b.vx = Math.abs(b.vx) * 0.7; }
  if (b.x > t.x0 + t.tw - t.r) { b.x = t.x0 + t.tw - t.r; b.vx = -Math.abs(b.vx) * 0.7; }
  if (b.y < t.top + t.r) { b.y = t.top + t.r; b.vy = Math.abs(b.vy) * 0.7; }
  bounce(t.x0, t.top + c, t.x0 + c, t.top, R, 0.7, 0, 0);   // 上の 2 つの角（ななめ）
  bounce(t.x0 + t.tw, t.top + c, t.x0 + t.tw - c, t.top, R, 0.7, 0, 0);
  bounce(t.x0, t.wy, t.lx, t.py, R, 0.3, 0, 0);   // フリッパーへ下る ななめの壁
  bounce(t.x0 + t.tw, t.wy, t.rx, t.py, R, 0.3, 0, 0);
  for (i = 0; i < 2; i++) {
    var f = fl[i], dir = i ? -1 : 1, px = i ? t.rx : t.lx, ca = Math.cos(f.a) * t.len, sa = Math.sin(f.a) * t.len;
    bounce(px, t.py, px + dir * ca, t.py + sa, R, 0.4, -dir * sa * f.w, ca * f.w);
  }
  for (i = 0; i < BUMP.length; i++) {   // バンパー: 外へ はじく
    var ux = t.x0 + t.tw * BUMP[i][0], uy = t.top + (t.py - t.top) * BUMP[i][1], nx = b.x - ux, ny = b.y - uy, d = Math.sqrt(nx * nx + ny * ny);
    if (d < t.br + t.r && d > 0) {
      nx /= d; ny /= d; b.x = ux + nx * (t.br + t.r); b.y = uy + ny * (t.br + t.r);
      b.vx = b.vx * 0.3 + nx * H * CFG.kick; b.vy = b.vy * 0.3 + ny * H * CFG.kick;
      bumpT[i] = 0.15; combo++; comboT = 2; best = Math.max(best, combo);
      addScore(1 + Math.floor(combo / 5), ux, uy - t.br); chime(combo);   // 5 回続くごとに 1 回の点が増える
      var o = at(b.x, b.y); burst(o.x, o.y, 0, CFG.spark, 5);
      if (combo % 5 === 0) quake(unit() * 0.3, 0.12);
    }
  }
  for (i = 0; i < 5; i++) {   // ランプ: 上を通ると つく。全部ついたら ジャックポット
    var mx = t.x0 + t.tw * (0.18 + i * 0.16);
    if (lampT <= 0 && !lamps[i] && Math.abs(b.x - mx) < t.tw * 0.06 && Math.abs(b.y - t.ly) < t.tw * 0.05) {
      lamps[i] = 1; addScore(2, mx, t.ly); tone(880 + i * 110, 0.08, "triangle", 0.18);
      if (lamps.indexOf(0) < 0) {
        lamps = [0, 0, 0, 0, 0]; score += CFG.jackpot; feverT = CFG.feverSec; lampT = 1;   // 1 秒は つけ直さない（同じ所で すぐ付かないように）
        var q = at(W / 2, H * 0.4); gotIt(q.x, q.y, 0, "ジャックポット +" + CFG.jackpot); quake(unit() * 0.5, 0.25); flashOn("rgba(255,255,255,0.3)", 0.2);
      }
    }
  }
  if (b.y > H + t.r * 2) {   // 下へ落ちた
    if (saveT > 0) { var s = at(W / 2, H * 0.8); pop("セーフ！", s.x, s.y, 0, "#9be7ff"); sfx("tap"); serve(false); return; }
    lives--; combo = 0; var p = at(b.x, H * 0.9); ouch(p.x, p.y, 0);
    if (lives <= 0) finish(false, "コンボ最高 " + best); else serve(true);
  }
}
var game = {
  start: function () {
    lamps = [0, 0, 0, 0, 0]; bumpT = [0, 0, 0]; fl = [{ a: CFG.flipRest, t: 0, w: 0 }, { a: CFG.flipRest, t: 0, w: 0 }];
    lives = CFG.lives; combo = 0; comboT = 0; best = 0; feverT = 0; lampT = 0; serve(true);
  },
  tap: function (i) { if (i !== 2) flip(0); if (i !== 0) flip(1); },   // 0 左・1 両方・2 右
  touch: function (px, py, down) {
    var i = px < W * 0.4 ? 0 : px > W * 0.6 ? 2 : 1;
    if (down) game.tap(i);
    else { if (i !== 2) drop(0); if (i !== 0) drop(1); }
  },
  key: function (k, down) {
    var i = k === "ArrowLeft" ? 0 : k === "ArrowRight" ? 2 : (k === " " || k === "ArrowUp") ? 1 : -1;
    if (i < 0) return false;
    if (down) game.tap(i);
    else { if (i !== 2) drop(0); if (i !== 0) drop(1); }
    return true;
  },
  update: function (dt) {
    var t = tbl(), h = dt / 6, i;
    comboT -= dt; if (comboT <= 0) combo = 0;   // 2 秒 当たらないと コンボが切れる
    feverT -= dt; lampT -= dt; fl[0].t -= dt; fl[1].t -= dt;
    for (i = 0; i < bumpT.length; i++) bumpT[i] -= dt;
    if (wait > 0) { wait -= dt; b.x = t.x0 + t.tw * dropX; b.y = t.sy; b.vx = (Math.random() - 0.5) * t.tw * 0.4; b.vy = 0; }
    else saveT -= dt;
    for (i = 0; i < 6; i++) { stepFlips(h); if (wait <= 0 && state === "play") stepBall(h, t); }   // 6 きざみ（速くても すり抜けないように）
  },
  timeUp: function () { finish(score >= CFG.need, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(T);
    var t = tbl(), u = unit(), i, c = t.tw * 0.16, w = t.th * 2, X = wait > 0 ? t.x0 + t.tw * dropX : b.x, Y = wait > 0 ? t.sy : b.y;
    g.lineCap = "round";
    ln(t.x0, t.top + c, t.x0 + c, t.top, w, CFG.line); ln(t.x0 + t.tw, t.top + c, t.x0 + t.tw - c, t.top, w, CFG.line);
    ln(t.x0, t.wy, t.lx, t.py, w, CFG.line); ln(t.x0 + t.tw, t.wy, t.rx, t.py, w, CFG.line);
    for (i = 0; i < fl.length; i++) { var px = i ? t.rx : t.lx; ln(px, t.py, px + (i ? -1 : 1) * t.len * Math.cos(fl[i].a), t.py + t.len * Math.sin(fl[i].a), w, CFG.flipper); }
    g.lineCap = "butt";
    for (i = 0; i < 5; i++) {   // ランプ
      g.beginPath(); g.arc(t.x0 + t.tw * (0.18 + i * 0.16), t.ly, t.tw * 0.03, 0, 6.3);
      if (lamps[i]) { g.fillStyle = CFG.spark; g.fill(); } else { g.strokeStyle = CFG.road; g.lineWidth = 2; g.stroke(); }
    }
    for (i = 0; i < BUMP.length; i++) {   // バンパー（当たった瞬間は 白く光って ふくらむ）
      var ux = t.x0 + t.tw * BUMP[i][0], uy = t.top + (t.py - t.top) * BUMP[i][1], br = t.br * (bumpT[i] > 0 ? 1.15 : 1);
      g.fillStyle = bumpT[i] > 0 ? "#ffffff" : CFG.road; g.beginPath(); g.arc(ux, uy, br, 0, 6.3); g.fill();
      g.strokeStyle = CFG.line; g.lineWidth = 3; g.stroke();
      g.fillStyle = "#000"; g.font = (br * 1.1) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(CFG.bumpers[i % CFG.bumpers.length], ux, uy);
    }
    g.fillStyle = CFG.ball; g.beginPath(); g.arc(X, Y, t.r, 0, 6.3); g.fill();
    g.fillStyle = "rgba(255,255,255,0.7)"; g.beginPath(); g.arc(X - t.r * 0.3, Y - t.r * 0.3, t.r * 0.3, 0, 6.3); g.fill();
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      bar(W * 0.3, 24 + u * 1.1, W * 0.4, u * 0.35, score / CFG.need, CFG.line);   // 勝ちまでの点
      if (feverT > 0) text("🔥 2 倍 " + Math.ceil(feverT), W / 2, t.py + u * 2.2, u, "#ffe27a");
      else if (wait <= 0 && saveT > 0) text("セーフ " + Math.ceil(saveT), W / 2, t.py + u * 2.2, u * 0.8, "#9be7ff");
      if (wait > 0 && Math.floor(T * 6) % 2) text("▼", X, Y - t.r * 3, u, "#ffe27a");
      showCombo(combo);
    }
  }
};`,

    // ---- ここから下の 3 つは Issue #152 の返事（2026-12-09）で足した レトロなゲーム。昔からある遊びの形だけを使い、実在のゲームの名前・絵・面は まねしない。
    invade: String.raw`// レトロシューティング（Issue #152 の返事）: ならんだ敵が 横に動き、はしに着くたびに 1 段おりてくる。数が減るほど 速くなる。
// 自分は 下で 左右に動く（指でなぞった所・マウス・← →）。弾は CFG.fireEvery 秒ごとに 自動で出る。外さずに 続けて当てると コンボ（外すと切れる）。
// 敵は CFG.bomb を落とす（当たると ❤ が減る。3 つの かべが 4 回まで ふせぐ）。ときどき 上を横切る CFG.bonus は 5 点。全部たおすと 次の面。
// 敵が 自分の高さまで おりたら 負け。時間までに CFG.need 点で 勝ち。場所は 画面の幅・高さに対する割合（0〜1）で持つ
var foes = [], fx0 = 0, fy0 = 0, dir = 1, shots = [], bombs = [], walls = [], shipX = 0.5, aimX = 0.5, keyL = false, keyR = false;
var fireT = 0, bombT = 0, lives = 0, combo = 0, best = 0, wave = 0, hurtT = 0, bonus = null, bonusT = 0, alive = 0;
var GX = 0.11, GY = 0.055, SY = 0.88;   // 敵の間（横・たて）と、自分の高さ
if (cv.style) cv.style.touchAction = "none";   // なぞっている間に 画面が動かないように
cv.addEventListener("pointermove", function (e) { if (state === "play" && W) aimX = e.clientX / W; });
cv.addEventListener("touchmove", function (e) { var t = e.changedTouches && e.changedTouches[0]; if (t && state === "play" && W) aimX = t.clientX / W; }, { passive: true });
function at(x, y) { var road = Math.min(W * 0.3, H * 0.34); return { x: (x * W - W / 2) / road, y: (H * 0.92 - y * H) / road }; }   // 割合の場所を、手ごたえの部品の場所（奥行き 0）にする
function newWave() {   // 次の面（少し下から始まり、少し速い）
  wave++; foes = []; fx0 = 0.5 - (CFG.cols - 1) * GX / 2; fy0 = 0.17 + Math.min(3, wave - 1) * 0.03; dir = 1;
  for (var r = 0; r < CFG.rows; r++) for (var c = 0; c < CFG.cols; c++) foes.push({ c: c, r: r, on: true });
  alive = foes.length;
}
function foeSpeed() { return CFG.speed * (1 + (1 - alive / foes.length) * CFG.rush) * (1 + (wave - 1) * 0.15); }   // 減るほど速い
function kill(f) {
  var p = at(fx0 + f.c * GX, fy0 + f.r * GY);
  f.on = false; alive--; combo++; best = Math.max(best, combo);
  var add = 1 + Math.floor(combo / 5) + (f.r === 0 ? 1 : 0);   // 5 つ続くごとに 1 回の点が増える。いちばん上の段は 1 点多い
  score += add; burst(p.x, p.y, 0, CFG.spark, 8); pop("+" + add, p.x, p.y, 0); chime(combo);
  if (alive <= 0) { score += CFG.clearBonus; pop("クリア +" + CFG.clearBonus, 0, 2, 0); flashOn("rgba(255,255,255,0.3)", 0.2); sfx("win"); bombs = []; newWave(); }
}
function hurt() {   // 当たった（少しの間は 無敵）
  if (hurtT > 0) return;
  lives--; combo = 0; hurtT = 1.2;
  var p = at(shipX, SY); ouch(p.x, p.y, 0);
  if (lives <= 0) finish(false, "コンボ最高 " + best);
}
var game = {
  start: function () {
    wave = 0; newWave(); shots = []; bombs = []; walls = [{ x: 0.2, hp: 4 }, { x: 0.5, hp: 4 }, { x: 0.8, hp: 4 }];
    shipX = 0.5; aimX = 0.5; keyL = false; keyR = false; fireT = 0.3; bombT = 1.5; lives = CFG.lives; combo = 0; best = 0; hurtT = 0; bonus = null; bonusT = CFG.bonusEvery * 0.6;
  },
  tap: function (i) { aimX = (i + 0.5) / 3; },   // キーの 1 2 3
  touch: function (px, py, down) { if (down && W) aimX = px / W; },
  key: function (k, down) { if (k === "ArrowLeft") keyL = down; else if (k === "ArrowRight") keyR = down; else return false; return true; },
  update: function (dt) {
    var i, j, f, s, p, minC = 99, maxC = -1, low = 0, hitW;
    hurtT -= dt;
    if (keyL) aimX -= dt * 1.2;
    if (keyR) aimX += dt * 1.2;
    aimX = Math.max(0.06, Math.min(0.94, aimX));
    shipX += (aimX - shipX) * Math.min(1, dt * 16);
    for (i = 0; i < foes.length; i++) if (foes[i].on) { minC = Math.min(minC, foes[i].c); maxC = Math.max(maxC, foes[i].c); low = Math.max(low, foes[i].r); }
    fx0 += dir * foeSpeed() * dt;   // 横に動き、はしで 向きを変えて 1 段おりる
    if ((dir > 0 && fx0 + maxC * GX > 0.93) || (dir < 0 && fx0 + minC * GX < 0.07)) { dir = -dir; fy0 += CFG.stepDown; tone(110, 0.08, "square", 0.12); }
    if (fy0 + low * GY > SY - 0.06) { finish(false, "せめこまれた"); return; }
    fireT -= dt;
    if (fireT <= 0) { fireT = CFG.fireEvery; shots.push({ x: shipX, y: SY - 0.04 }); tone(900, 0.06, "square", 0.05, 300); }
    for (i = shots.length - 1; i >= 0; i--) {
      s = shots[i]; s.y -= CFG.shotSpeed * dt;
      if (s.y < 0.08) { shots.splice(i, 1); combo = 0; continue; }   // 外すと コンボが切れる
      if (bonus && Math.abs(s.x - bonus.x) < 0.06 && Math.abs(s.y - 0.12) < 0.03) { score += 5; p = at(bonus.x, 0.12); gotIt(p.x, p.y, 0, "+5"); bonus = null; shots.splice(i, 1); continue; }
      for (j = 0; j < foes.length; j++) {
        f = foes[j];
        if (f.on && Math.abs(s.x - fx0 - f.c * GX) < 0.045 && Math.abs(s.y - fy0 - f.r * GY) < 0.028) { shots.splice(i, 1); kill(f); break; }
      }
    }
    bombT -= dt;
    if (bombT <= 0 && alive > 0) {   // どれかの敵が 落とす（面が進むほど 多い）
      bombT = CFG.bombEvery / (1 + (wave - 1) * 0.2);
      f = pick(foes.filter(function (o) { return o.on; }));
      bombs.push({ x: fx0 + f.c * GX, y: fy0 + f.r * GY });
    }
    for (i = bombs.length - 1; i >= 0; i--) {
      s = bombs[i]; s.y += CFG.bombSpeed * dt; hitW = false;
      for (j = 0; j < walls.length; j++) if (walls[j].hp > 0 && Math.abs(s.x - walls[j].x) < 0.08 && Math.abs(s.y - 0.76) < 0.02) { walls[j].hp--; hitW = true; break; }
      if (hitW) { bombs.splice(i, 1); tone(160, 0.06, "square", 0.12); continue; }
      if (Math.abs(s.x - shipX) < 0.05 && Math.abs(s.y - SY) < 0.03) { bombs.splice(i, 1); hurt(); if (state !== "play") return; continue; }
      if (s.y > 1) bombs.splice(i, 1);
    }
    bonusT -= dt;
    if (!bonus && bonusT <= 0) { bonusT = CFG.bonusEvery; bonus = { x: -0.05 }; }
    if (bonus) { bonus.x += 0.25 * dt; if (bonus.x > 1.05) bonus = null; }
  },
  timeUp: function () { finish(score >= CFG.need, "コンボ最高 " + best); },
  draw: function () {
    drawWorld(T);
    var u = unit(), i, f, fs = Math.min(W * GX * 0.8, H * GY * 0.9);
    for (i = 0; i < walls.length; i++) if (walls[i].hp > 0) { g.globalAlpha = 0.2 + walls[i].hp * 0.2; g.fillStyle = CFG.wall; g.fillRect((walls[i].x - 0.08) * W, 0.75 * H, 0.16 * W, 0.02 * H); }
    g.globalAlpha = 1;
    g.fillStyle = "#000"; g.font = fs + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (i = 0; i < foes.length; i++) { f = foes[i]; if (f.on) g.fillText(CFG.foes[f.r % CFG.foes.length], (fx0 + f.c * GX) * W, (fy0 + f.r * GY) * H + Math.sin(T * 6 + f.c) * 2); }
    if (bonus) g.fillText(CFG.bonus, bonus.x * W, 0.12 * H);
    for (i = 0; i < bombs.length; i++) g.fillText(CFG.bomb, bombs[i].x * W, bombs[i].y * H);
    g.font = (fs * 1.2) + "px system-ui, sans-serif";
    if (hurtT <= 0 || Math.floor(T * 12) % 2) g.fillText(CFG.hero, shipX * W, SY * H);   // 無敵の間は 点滅
    g.fillStyle = CFG.line;
    for (i = 0; i < shots.length; i++) g.fillRect(shots[i].x * W - 2, shots[i].y * H - u * 0.4, 4, u * 0.8);
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text("面 " + wave, W / 2, 24 + u * 1.6, u * 0.85, "#fff");
      showCombo(combo);
    }
  }
};`,

    snake: String.raw`// ヘビゲーム（Issue #152 の返事）: ヘビは 升目の上を 止まらずに進む。左をタップで 左へ曲がり、右で 右へ曲がる（PC は 矢印キーで その向き）。
// CFG.good を食べると 1 つ のびる。CFG.comboSec 秒のうちに 続けて食べると コンボ。ときどき出る CFG.gold は 5 点（CFG.goldSec 秒で消える）。
// 点が増えると CFG.rock が 置かれる。かべ・自分の体・CFG.rock に ぶつかると ❤ が減り、短くなって まん中から やり直す。のびるほど 速い。時間までに CFG.need 点で 勝ち
var snake = [], d = 0, q = [], stepT = 0, grow = 0, food = { x: -1, y: -1, ch: "" }, gold = null, goldT = 0, rocks = [], lives = 0, combo = 0, comboT = 0, best = 0;
var DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];   // 向き: 0 上・1 右・2 下・3 左
function lay() {   // 盤の場所と 升の大きさ（画面の大きさから 毎こま決める）
  var top = 24 + unit() * 2.6, cs = Math.min(W / CFG.cols, (H * 0.97 - top) / CFG.rows);
  return { cs: cs, x0: (W - cs * CFG.cols) / 2, y0: top + (H * 0.97 - top - cs * CFG.rows) / 2 };
}
function at(c) {   // 升の場所を、手ごたえの部品の場所（奥行き 0）にする
  var L = lay(), road = Math.min(W * 0.3, H * 0.34);
  return { x: (L.x0 + (c.x + 0.5) * L.cs - W / 2) / road, y: (H * 0.92 - L.y0 - (c.y + 0.5) * L.cs) / road };
}
function taken(x, y) {
  var i;
  for (i = 0; i < snake.length; i++) if (snake[i].x === x && snake[i].y === y) return true;
  for (i = 0; i < rocks.length; i++) if (rocks[i].x === x && rocks[i].y === y) return true;
  return (food.x === x && food.y === y) || (!!gold && gold.x === x && gold.y === y);
}
function place() {   // 空いている升を 1 つ選ぶ（頭のすぐ近くは さける）
  var x = 0, y = 0, k, h = snake[0];
  for (k = 0; k < 60; k++) { x = rnd(CFG.cols); y = rnd(CFG.rows); if (!taken(x, y) && Math.abs(x - h.x) + Math.abs(y - h.y) > 2) break; }
  return { x: x, y: y, ch: pick(CFG.good) };
}
function reset() {   // 長さ 3 で まん中から 上へ。少し待ってから 動き出す
  var cx = Math.floor(CFG.cols / 2), cy = Math.floor(CFG.rows / 2), i;
  snake = []; for (i = 0; i < 3; i++) snake.push({ x: cx, y: cy + i });
  d = 0; q = []; grow = 0; rocks = []; gold = null; goldT = CFG.goldEvery; stepT = CFG.stepSec * 3;
  food = { x: -1, y: -1, ch: "" }; food = place();
}
function turn(nd) {   // 向きを 予約する（2 つまで）。今の向き・ま後ろは 受けない
  var cur = q.length ? q[q.length - 1] : d;
  if (nd === cur || (nd + 2) % 4 === cur || q.length >= 2) return;
  q.push(nd); sfx("tap");
}
function crash() {
  var p = at(snake[0]);
  lives--; combo = 0; ouch(p.x, p.y, 0);
  if (lives <= 0) { finish(false, "長さ " + snake.length); return; }
  reset();
}
function step() {   // 1 升 進む
  if (q.length) d = q.shift();
  var h = snake[0], nx = h.x + DX[d], ny = h.y + DY[d], i, p, add;
  if (nx < 0 || ny < 0 || nx >= CFG.cols || ny >= CFG.rows) { crash(); return; }
  for (i = 0; i < snake.length - (grow > 0 ? 0 : 1); i++) if (snake[i].x === nx && snake[i].y === ny) { crash(); return; }   // しっぽの先は どくので 当たらない
  for (i = 0; i < rocks.length; i++) if (rocks[i].x === nx && rocks[i].y === ny) { crash(); return; }
  snake.unshift({ x: nx, y: ny });
  if (grow > 0) grow--; else snake.pop();
  if (food.x === nx && food.y === ny) {
    combo = comboT > 0 ? combo + 1 : 1; comboT = CFG.comboSec; best = Math.max(best, combo);
    add = 1 + Math.floor(combo / 3);   // 3 つ続くごとに 1 回の点が増える
    score += add; grow++; p = at(food); burst(p.x, p.y, 0, CFG.spark, 8); pop("+" + add, p.x, p.y, 0); chime(combo);
    food = place();
    if (rocks.length < CFG.maxRocks && score >= (rocks.length + 1) * CFG.rockEvery) rocks.push(place());
  }
  if (gold && gold.x === nx && gold.y === ny) { score += 5; p = at(gold); gotIt(p.x, p.y, 0, "+5"); gold = null; goldT = CFG.goldEvery; }
}
function put(L, ch, c) { g.fillText(ch, L.x0 + (c.x + 0.5) * L.cs, L.y0 + (c.y + 0.5) * L.cs); }
var game = {
  start: function () { lives = CFG.lives; combo = 0; comboT = 0; best = 0; reset(); },
  tap: function (i) {   // 0 左へ曲がる・2 右へ曲がる（今の向きから見て）
    var cur = q.length ? q[q.length - 1] : d;
    if (i === 0) turn((cur + 3) % 4); else if (i === 2) turn((cur + 1) % 4);
  },
  touch: function (px, py, down) { if (down) game.tap(px < W / 3 ? 0 : px > W * 2 / 3 ? 2 : 1); },
  key: function (k, down) {
    var nd = k === "ArrowUp" ? 0 : k === "ArrowRight" ? 1 : k === "ArrowDown" ? 2 : k === "ArrowLeft" ? 3 : -1;
    if (nd < 0) return false;
    if (down) turn(nd);
    return true;
  },
  update: function (dt) {
    comboT -= dt; if (comboT <= 0) combo = 0;
    goldT -= dt;
    if (goldT <= 0) { if (gold) { gold = null; goldT = CFG.goldEvery; } else { gold = place(); goldT = CFG.goldSec; } }
    stepT -= dt;
    if (stepT <= 0) { stepT += CFG.stepSec * Math.max(0.55, 1 - snake.length * 0.02); step(); }   // のびるほど 速い
  },
  timeUp: function () { finish(score >= CFG.need, "長さ " + snake.length); },
  draw: function () {
    drawWorld(T);
    var L = lay(), u = unit(), i, x, y, c;
    for (y = 0; y < CFG.rows; y++) for (x = 0; x < CFG.cols; x++) { g.fillStyle = (x + y) % 2 ? CFG.road : CFG.line; g.fillRect(L.x0 + x * L.cs, L.y0 + y * L.cs, L.cs + 0.5, L.cs + 0.5); }
    g.fillStyle = CFG.snake;
    for (i = snake.length - 1; i >= 0; i--) { c = snake[i]; g.beginPath(); g.arc(L.x0 + (c.x + 0.5) * L.cs, L.y0 + (c.y + 0.5) * L.cs, L.cs * (i ? 0.4 : 0.48), 0, 6.3); g.fill(); }
    g.fillStyle = "#000"; g.font = (L.cs * 0.8) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    put(L, CFG.hero, snake[0]);
    if (food.x >= 0) put(L, food.ch, food);
    for (i = 0; i < rocks.length; i++) put(L, CFG.rock, rocks[i]);
    if (gold && (goldT > 2 || Math.floor(T * 8) % 2)) put(L, CFG.gold, gold);   // 消える前は 点滅
    if (state === "play") {
      text(hearts(lives), 12, 24 + u * 1.6, u, "#ff8a8a", "left");
      text("長さ " + snake.length, W / 2, 24 + u * 1.6, u * 0.85, "#fff");
      showCombo(combo);
    }
  }
};`,

    paddle: String.raw`// パドルテニス（Issue #152 の返事）: 下が自分、上が あいて（コンピューター）。玉を 打ち返して、あいての うしろへ通すと 1 点。自分の うしろへ通されると あいての 1 点。
// パドルは 指でなぞった所（マウス・← →）へ動く。パドルの はしで打つと ななめに飛ぶ。ラリーが続くほど 玉が速くなる。
// あいては 玉を追うが、動ける速さに かぎりがある（こちらの点が増えるほど 速くなる）。先に CFG.need 点で 勝ち。時間が来たら 点の多いほう
var bx = 0, by = 0, vx = 0, vy = 0, stuck = 0, toMe = true, padX = 0.5, aimX = 0.5, cpuX = 0.5, keyL = false, keyR = false, mine = 0, theirs = 0, rally = 0, best = 0, trail = [];
if (cv.style) cv.style.touchAction = "none";   // なぞっている間に 画面が動かないように
cv.addEventListener("pointermove", function (e) { if (state === "play" && W) aimX = e.clientX / W; });
cv.addEventListener("touchmove", function (e) { var t = e.changedTouches && e.changedTouches[0]; if (t && state === "play" && W) aimX = t.clientX / W; }, { passive: true });
function lay() {   // 2 つのパドル・玉の 場所と大きさ（画面の大きさから 毎こま決める）。cy あいて・py 自分
  var u = unit(), top = 24 + u * 2.4;
  return { top: top, cy: top + u * 1.4, py: H * 0.88, pw: W * CFG.paddle, ph: u * 0.6, r: u * 0.4 };
}
function at(px, py) { var road = Math.min(W * 0.3, H * 0.34); return { x: (px - W / 2) / road, y: (H * 0.92 - py) / road }; }   // 画面の場所を、手ごたえの部品の場所（奥行き 0）にする
function serve(me) { stuck = 0.9; toMe = me; rally = 0; trail = []; }   // まん中に置き、少し待って me（自分）のほうへ 出す
function ballSpeed() { return H * CFG.speed * (1 + Math.min(rally, 12) * CFG.rallyUp); }
function back(px, L, up) {   // パドルで 打ち返す。当たった場所で 向きが変わる（はしほど ななめ）
  rally++; best = Math.max(best, rally);
  var s = ballSpeed(), a = Math.max(-1, Math.min(1, (bx - px) / (L.pw / 2))) + (Math.random() - 0.5) * 0.1;
  vx = s * Math.sin(a); vy = (up ? -1 : 1) * s * Math.cos(a);
  tone(up ? 440 : 330, 0.05, "square", 0.15);
}
function fly(dt, L) {   // 玉を 4 きざみで動かし、壁・パドル・点を見る
  var i, px = padX * W, cx = cpuX * W, p;
  for (i = 0; i < 4; i++) {
    bx += vx * dt / 4; by += vy * dt / 4;
    if (bx < L.r) { bx = L.r; vx = Math.abs(vx); tone(240, 0.03, "square", 0.08); }
    if (bx > W - L.r) { bx = W - L.r; vx = -Math.abs(vx); tone(240, 0.03, "square", 0.08); }
    if (vy > 0 && by + L.r >= L.py && by - L.r <= L.py + L.ph && Math.abs(bx - px) <= L.pw / 2 + L.r) {
      by = L.py - L.r; back(px, L, true);
      if (rally % 5 === 0) { p = at(bx, by); pop("ラリー " + rally, p.x, p.y, 0); chime(rally / 5); }
    }
    if (vy < 0 && by - L.r <= L.cy + L.ph && by + L.r >= L.cy && Math.abs(bx - cx) <= L.pw / 2 + L.r) { by = L.cy + L.ph + L.r; back(cx, L, false); }
    if (by < L.top - L.r * 2) {   // あいての うしろへ 通した
      mine++; score = mine; p = at(bx, L.top + unit() * 3); gotIt(p.x, p.y, 0, "+1"); quake(unit() * 0.3, 0.15);
      if (mine >= CFG.need) finish(true, mine + " - " + theirs); else serve(false);
      return;
    }
    if (by > H + L.r * 2) {   // 自分の うしろへ 通された
      theirs++; p = at(bx, H * 0.9); ouch(p.x, p.y, 0);
      if (theirs >= CFG.need) finish(false, mine + " - " + theirs); else serve(true);
      return;
    }
  }
}
var game = {
  start: function () { mine = 0; theirs = 0; best = 0; padX = 0.5; aimX = 0.5; cpuX = 0.5; keyL = false; keyR = false; serve(true); },
  tap: function (i) { aimX = (i + 0.5) / 3; },   // キーの 1 2 3
  touch: function (px, py, down) { if (down && W) aimX = px / W; },
  key: function (k, down) { if (k === "ArrowLeft") keyL = down; else if (k === "ArrowRight") keyR = down; else return false; return true; },
  update: function (dt) {
    var L = lay(), half = L.pw / 2 / W, s, a;
    if (keyL) aimX -= dt * 1.3;
    if (keyR) aimX += dt * 1.3;
    aimX = Math.max(half, Math.min(1 - half, aimX));
    padX += (aimX - padX) * Math.min(1, dt * 18);
    var want = stuck <= 0 && vy < 0 ? bx / W : 0.5, sp = CFG.cpuSpeed * (1 + mine * 0.12) * dt;   // あいては 来る玉を追い、行った玉のあとは まん中へ戻る
    cpuX += Math.max(-sp, Math.min(sp, want - cpuX));
    cpuX = Math.max(half, Math.min(1 - half, cpuX));
    if (stuck > 0) {
      stuck -= dt; bx = W / 2; by = (L.cy + L.py) / 2;
      if (stuck <= 0) { s = ballSpeed(); a = (Math.random() - 0.5) * 0.8; vx = s * Math.sin(a); vy = (toMe ? 1 : -1) * s * Math.cos(a); sfx("shot"); }
    } else {
      fly(dt, L);
      if (state !== "play") return;
      trail.push({ x: bx, y: by }); if (trail.length > 6) trail.shift();
    }
  },
  timeUp: function () { finish(mine > theirs, mine + " - " + theirs); },
  draw: function () {
    drawWorld(T);
    var L = lay(), u = unit(), i, X = stuck > 0 ? W / 2 : bx, Y = stuck > 0 ? (L.cy + L.py) / 2 : by;
    g.fillStyle = CFG.foe; g.fillRect(cpuX * W - L.pw / 2, L.cy, L.pw, L.ph);
    g.fillStyle = CFG.me; g.fillRect(padX * W - L.pw / 2, L.py, L.pw, L.ph);
    g.fillStyle = CFG.ball;
    if (stuck <= 0) for (i = 0; i < trail.length; i++) { g.globalAlpha = 0.08 * (i + 1); g.beginPath(); g.arc(trail[i].x, trail[i].y, L.r * 0.8, 0, 6.3); g.fill(); }   // 玉の尾
    g.globalAlpha = 1; g.beginPath(); g.arc(X, Y, L.r, 0, 6.3); g.fill();
    if (state === "play") {
      text("あいて " + theirs + " / " + CFG.need, 12, 24 + u * 1.6, u * 0.85, "#ff8a8a", "left");
      if (stuck > 0 && Math.floor(T * 6) % 2) text(toMe ? "▼" : "▲", W / 2, Y + (toMe ? 1 : -1) * u * 1.5, u, "#ffe27a");
      showCombo(rally);
    }
  }
};`
  };

  // 型ごとの、手ごたえの初めの値。ジャンルの設定で上書きする。
  const DEFAULTS = {
    run: { speed: 6.5, speedUp: 0.7, spawnEvery: 0.75, lives: 3, coinRate: 0.35, lowRate: 0.45, jump: 4.2, gravity: 12, spark: "#ffe27a" },
    dodge: { goodRate: 0.35, speed: 6, speedUp: 0.6, spawnEvery: 0.7, lives: 3, fall: 0, shieldSec: 3, spark: "#ffe27a" },
    shoot: { speed: 2.6, speedUp: 0.6, spawnEvery: 0.9, fireEvery: 0.35, shotSpeed: 16, lives: 3, scroll: 2, toughRate: 0.25, bossHp: 12, tripleSec: 5, spark: "#ffe27a" },
    timing: { speed: 6, every: 1, window: 1.1, need: 50, scroll: 6, fever: 10, double: 0.2 },
    duel: { myHp: 24, foeHp: 8, foeUp: 3, foeMin: 1, foeMax: 4, need: 3, button: "#3b4a8a", strongRate: 0.3, critZone: 0.22, needleSpeed: 2.6, bossHp: 8, spark: "#ffe27a" },
    memory: { lives: 3, startLen: 2, showSec: 0.6, need: 5, glow: "#fff3a0", stepSec: 3, twist: 3 },
    // #186: speed・shotSpeed は 1 秒に進む長さ、range は 塔の届く輪の半径（どれも 地図の幅に対する割合）
    build: { speed: 0.2, foeHp: 3, hpUp: 1, cost: 5, startGold: 10, income: 1.2, fireEvery: 0.7, shotSpeed: 2.5, range: 0.3, lives: 5, bossHp: 40, restSec: 2.5, spawnEvery: 1, spark: "#ffe27a" },
    explore: { lives: 3, need: 3, walkSec: 0.7, trapUp: 0.02, spark: "#ffe27a" },
    stealth: { lives: 3, goal: 40, calm: 3.2, warnSec: 1.1, watchSec: 1.6, speed: 1.2, spawnEvery: 3.5, battery: 5 },
    stack: { rows: 6, dropSec: 3.5, badRate: 0.08, wildRate: 0.06, need: 40, spark: "#ffe27a" },
    fish: { lives: 3, waitSec: 2.5, biteSec: 0.7, reel: 0.08, pull: 0.12, need: 20 },
    cook: { lives: 3, patience: 9, comeEvery: 2.6, vipRate: 0.12, cookSec: [2, 3, 1.5], burnSec: 4, prices: [3, 4, 2], tip: 3, need: 100 },
    fight: { myHp: 20, foeHp: 14, foeUp: 4, bossHp: 10, need: 3, punch: 2, special: 10, gain: 0.15, guardSec: 0.5, tell: 0.9, blockRate: 0.2, grabRate: 0.3, foeDmg: 2, button: "#3b4a8a" },
    cards: { chips: 10, bet: 2, need: 30, button: "#b45309", back: "#1e3a8a" },
    escape: { rooms: 3, codeLen: 3, penalty: 3 },
    brawl: { myHp: 40, foeHp: 30, foeUp: 8, bossHp: 20, need: 3, gain: 0.12, special: 12, foeDmg: 3, tell: 0.45, blockRate: 0.2, spark: "#ffe27a" },
    camera: { lives: 3, need: 30, life: 2.6, spawnEvery: 0.9, speedUp: 0.8, badRate: 0.15, goldRate: 0.07, sense: 30, hits: 2, size: 1, camAlpha: 0.75, spark: "#ffe27a" },
    // #152: speed は 1 秒に進む長さ（画面の高さに対する割合）、paddle は パドルの幅（画面の幅に対する割合）
    breakout: { lives: 3, need: 40, cols: 7, rows: 5, hardRows: 1, paddle: 0.24, speed: 0.5, speedUp: 0.5, dropRate: 0.12, wideSec: 8, clearBonus: 10, spark: "#ffe27a" },
    // #152: gravity・kick は 画面の高さに対する割合、flipRest・flipUp は フリッパーの角度（ラジアン。水平から 下・上）、flipSpeed は 角の速さ
    pinball: { lives: 3, need: 30, gravity: 0.9, kick: 0.7, flipSec: 0.3, flipSpeed: 12, flipRest: 0.5, flipUp: 0.5, saveSec: 6, jackpot: 10, feverSec: 8, spark: "#ffe27a" },
    // #152 の返事: 場所と速さは 画面の幅・高さに対する割合（speed 敵の横の速さ・rush 減ったときに速くなる分・stepDown 1 段おりる量）
    invade: { lives: 3, need: 30, cols: 6, rows: 4, speed: 0.09, rush: 1.5, stepDown: 0.03, fireEvery: 0.45, shotSpeed: 0.9, bombEvery: 1.6, bombSpeed: 0.35, bonusEvery: 9, clearBonus: 10, spark: "#ffe27a" },
    // #152 の返事: stepSec は 1 升 進むのにかかる秒、rockEvery は 何点ごとに 岩を 1 つ置くか
    snake: { lives: 3, need: 12, cols: 11, rows: 15, stepSec: 0.24, comboSec: 4, goldEvery: 9, goldSec: 6, rockEvery: 4, maxRocks: 5, spark: "#ffe27a" },
    // #152 の返事: need は 先に取ると勝ちの点、cpuSpeed は あいてのパドルが 1 秒に動ける長さ（画面の幅に対する割合）
    paddle: { need: 5, paddle: 0.26, speed: 0.5, rallyUp: 0.05, cpuSpeed: 0.5, spark: "#ffe27a" }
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
    memory: "光った順をおぼえて 同じ順にタップ　ときどき ぎゃく順",
    build: "○ をタップで 塔を建てる　もう一度で 強くする",
    explore: "進む道を タップ　手がかりを 読もう",
    stealth: "まん中で 進む　左右で 明かり",
    stack: "落とす列を タップ　3 つ並べて 消す",
    fish: "列をタップで 投げる　！で合わせて 巻く",
    cook: "台をタップで 作る　できたら もう一度で 出す",
    fight: "左 ガード・まん中 パンチ・右 必殺",
    cards: "左 ひく・まん中 とめる・右 倍にする",
    escape: "左・まん中・右を しらべる　暗号は ◀ ● ▶",
    brawl: "画面の ボタンで 動かす（PC は ← → ↑ Z X C）",
    camera: "カメラが 使えないときは 指で タッチ",
    breakout: "指で なぞって パドルを動かす（PC は マウスか ← →）",
    pinball: "左をタップで 左のフリッパー・右で 右・まん中で 両方",
    invade: "指で なぞって 左右に動く（PC は マウスか ← →）",
    snake: "左をタップで 左へ曲がる・右で 右へ曲がる（PC は 矢印キー）",
    paddle: "指で なぞって パドルを動かす（PC は マウスか ← →）"
  };

  // ジャンルごとの設定（core.js の GENRES と同じ 21 個。テストで確かめる。カメラは #138、ブロックくずし・ピンボールは #152、レトロシューティング・ヘビゲーム・パドルテニスは #152 の返事で足した）。
  const THEMES = {
    "アクション": { kind: "brawl", title: "まちかど ファイト", how: ["左下で 歩く・右下で ジャンプ・パンチ・キック", "あいてと 反対へ 押すと ガード・❗ が見えたら 守る"], scoreLabel: "⭐", winText: "まちの チャンピオン！", loseText: "K.O.…", seconds: 60,
      sky: ["#1b2a6b", "#f29f6b"], ground: "#3b3355", road: "#6b5e55", line: "#ffd36e", side: "🏮", scene: "street", bpm: 150, bgm: [330, 0, 392, 440, 0, 392, 330, 294, 330, 0, 494, 440, 392, 0, 330, 0],
      hero: "🦸", foes: ["🥷", "🤼", "🧟"], boss: "🦹", ball: "🔵", foeBall: "🔥" },
    "スポーツ・レース": { kind: "dodge", title: "ハイウェイ レース", how: ["車をよけて ⛽ を集めよう"], scoreLabel: "⛽", winText: "ゴール！", loseText: "クラッシュ…", seconds: 30,
      sky: ["#4aa8ff", "#cfeaff"], ground: "#4f9a5b", road: "#3f3f46", line: "#fde047", side: "🌳", scene: "highway",bpm: 160, bgm: [262, 262, 392, 0, 349, 0, 330, 294, 262, 262, 440, 0, 392, 0, 349, 330],
      hero: "🏎️", bad: ["🚙", "🚌", "🚧"], good: ["⛽", "🏁"], power: "⭐", speed: 7, spawnEvery: 0.6 },
    "アドベンチャー": { kind: "explore", title: "ジャングル探検", how: ["👣 は安全・🦴 は危ない・✨ は宝のしるし", "かぎを 3 こ集めて 遺跡へ"], scoreLabel: "💎", winText: "遺跡に着いた！", loseText: "ひきかえそう…", seconds: 50,
      sky: ["#0f766e", "#a7f3d0"], ground: "#166534", road: "#a16207", line: "#fef3c7", side: "🌴", scene: "path",bpm: 120, bgm: [294, 0, 349, 0, 440, 0, 392, 349, 294, 0, 330, 0, 262, 0, 294, 0],
      hero: "🤠", bad: ["🐍", "🕷️", "🪨"], good: ["💎", "👑", "🏺"], key: "🗝️", food: "🍌", map: "🗺️", gate: "🏛️" },
    "ホラー": { kind: "stealth", title: "まよなかの廊下", how: ["👁 が見ている間は うごかない", "左右の 👻 は 明かりで 追いはらう"], scoreLabel: "🕯️", winText: "外へ出た！", loseText: "つかまった…", seconds: 45,
      sky: ["#05010d", "#2a1245"], ground: "#120a1c", road: "#2b2233", line: "#7c3aed", side: "🕯️", scene: "hall",bpm: 90, bgm: [220, 0, 0, 233, 0, 0, 220, 0, 208, 0, 0, 220, 0, 0, 165, 0],
      hero: "🧒", boss: "🧟", bad: ["👻", "💀", "🦇"], good: ["🔋", "🕯️"], light: "🔦" },
    "落ちもの": { kind: "stack", title: "フルーツ つみ", how: ["同じフルーツを 3 つ並べて 消そう", "🌈 は なんにでもなる・💣 は じゃま"], scoreLabel: "🍎", winText: "大収穫！", loseText: "あふれた…", seconds: 50,
      sky: ["#7dd3fc", "#fef9c3"], ground: "#86efac", road: "#fde68a", line: "#f59e0b", side: "🌻", scene: "field",bpm: 140, bgm: [392, 0, 440, 392, 330, 0, 262, 0, 349, 0, 392, 349, 294, 0, 247, 0],
      hero: "🧺", bad: ["💣"], good: ["🍎", "🍊", "🍇", "🍓"], wild: "🌈", spark: "#fb7185" },
    "シューティング": { kind: "shoot", title: "スター ディフェンダー", how: ["👾 を全部うちおとせ"], scoreLabel: "💥", winText: "地球を守った！", loseText: "突破された…", seconds: 30,
      sky: ["#020617", "#1e1b4b"], ground: "#0b1026", road: "#111a3a", line: "#38bdf8", side: "✨", scene: "space",bpm: 170, bgm: [440, 0, 440, 523, 0, 440, 392, 0, 349, 0, 349, 440, 0, 392, 330, 0],
      hero: "🚀", foes: ["👾", "☄️"], tough: ["🛸"], boss: "🐙", power: "🔋", shot: "🔹" },
    "タワーディフェンス": { kind: "build", title: "お城をまもれ", how: ["道のわきの ○ を タップして 塔を建てよう", "敵は 曲がった道を 城へ進む・速い 🐗 と かたい 👹 に 注意"], scoreLabel: "🏆", winText: "守りきった！", loseText: "お城が落ちた…", seconds: 60,
      sky: ["#4d7c0f", "#bef264"], ground: "#65a30d", road: "#d6b98c", line: "#7c5a35", side: "🌳", scene: "map",bpm: 110, bgm: [262, 0, 330, 0, 392, 0, 330, 0, 294, 0, 349, 0, 440, 0, 349, 0],
      hero: "🏰", tower: "🗼", foes: ["🧟", "💀"], fast: "🐗", tough: "👹", boss: "🐉", shot: "⚫" },
    "音楽・リズム": { kind: "timing", title: "ビート ロード", how: ["音に合わせて タップ！"], scoreLabel: "🎵", winText: "フルコンボ級！", loseText: "もう一曲…", seconds: 30,
      sky: ["#4c1d95", "#f472b6"], ground: "#1e1b4b", road: "#312e81", line: "#f0abfc", side: "🔊", scene: "stage",bpm: 120, bgm: [392, 0, 494, 0, 587, 0, 494, 0, 440, 0, 523, 0, 659, 0, 523, 0],
      hero: "🎧", notes: ["🎵", "🎶", "🥁"], ring: "#f0abfc", need: 60 },
    "釣り": { kind: "fish", title: "みなとの釣り名人", how: ["右ほど深くて 大物が いる", "張りの棒が 赤くなったら 手を止める"], scoreLabel: "🐟", winText: "大漁だ！", loseText: "ぼうず…", seconds: 50,
      sky: ["#38bdf8", "#e0f2fe"], ground: "#0369a1", road: "#0ea5e9", line: "#bae6fd", side: "⛵", scene: "sea",bpm: 100, bgm: [330, 0, 0, 392, 0, 0, 440, 0, 392, 0, 0, 330, 0, 0, 294, 0],
      hero: "🎣", fish: [["🐟", 1, 1], ["🐠", 2, 1.2], ["🦑", 3, 1.5], ["🐡", 4, 1.8]], rare: ["🦈", 10, 2.4], float: "🔴" },
    "シミュレーション": { kind: "cook", title: "らーめん屋 はんじょう記", how: ["台を タップして 作り、✨ で もう一度 タップして 出す", "客が 帰る前に 出そう"], scoreLabel: "💰", winText: "大はんじょう！", loseText: "お客が帰った…", seconds: 50,
      sky: ["#7c2d12", "#fdba74"], ground: "#78350f", road: "#b45309", line: "#fde68a", side: "🏮", scene: "shop", bpm: 105,bgm: [294, 0, 349, 392, 0, 349, 294, 0, 262, 0, 294, 349, 0, 294, 262, 0],
      hero: "🧑‍🍳", stove: "♨️", dishes: ["🍜", "🥟", "🍚"], guests: ["🧑", "👩", "👴", "🧒"], vip: "🤵" },
    "RPG": { kind: "duel", title: "まものの塔", how: ["まものを 3 体たおせ（3 体目は ボス）"], scoreLabel: "⚔️", winText: "塔を制覇！", loseText: "ぜんめつ…", seconds: 60,
      sky: ["#1e293b", "#64748b"], ground: "#334155", road: "#475569", line: "#94a3b8", side: "🔥", scene: "dungeon", bpm: 130,bgm: [220, 0, 262, 330, 0, 262, 220, 0, 196, 0, 247, 294, 0, 247, 196, 0],
      hero: "🧙", foes: ["🟢", "🦇", "🐺"], boss: "🐉", moves: MOVES(["⚔️", "こうげき"], ["🔥", "まほう"], ["🧪", "かいふく"]) },
    "格闘": { kind: "fight", title: "ストリート どうじょう", how: ["👊 は ガード・✋ は パンチで止める", "ゲージが たまったら 💥 必殺"], scoreLabel: "🥊", winText: "チャンピオン！", loseText: "ノックアウト…", seconds: 60,
      sky: ["#b91c1c", "#fca5a5"], ground: "#7f1d1d", road: "#44403c", line: "#fecaca", side: "🏮", scene: "ring", bpm: 150,bgm: [196, 196, 0, 233, 0, 196, 262, 0, 196, 196, 0, 294, 0, 262, 233, 0],
      hero: "🥋", foes: ["🤼", "🦍", "🤖"], boss: "👹", button: "#9f1239" },
    "テーブル・カード": { kind: "cards", title: "テーブルの 21", how: ["合計を 21 に 近づけよう", "こえたら 負け・親は 17 まで ひく"], scoreLabel: "🪙", winText: "大もうけ！", loseText: "すっからかん…", seconds: 60,
      sky: ["#064e3b", "#10b981"], ground: "#065f46", road: "#047857", line: "#a7f3d0", side: "🎴", scene: "table",bpm: 115, bgm: [330, 0, 392, 0, 494, 0, 392, 0, 349, 0, 440, 0, 523, 0, 440, 0],
      hero: "🃏", dealer: "🤵", chip: "🪙" },
    "パズル": { kind: "memory", title: "ひかりの順番", how: ["5 回そろえたら クリア"], scoreLabel: "🧩", winText: "ひらめいた！", loseText: "こんがらがった…", seconds: 60,
      sky: ["#0c4a6e", "#7dd3fc"], ground: "#075985", road: "#0284c7", line: "#e0f2fe", side: "🔷", scene: "puzzle",bpm: 100, bgm: [262, 0, 0, 330, 0, 0, 392, 0, 330, 0, 0, 262, 0, 0, 196, 0],
      pads: ["🔴", "🟡", "🔵"] },
    "脱出": { kind: "escape", title: "3 つの部屋", how: ["しらべて 道具と 暗号のメモを 見つけよう", "暗号の順に とびらへ 入れる"], scoreLabel: "🚪", winText: "脱出成功！", loseText: "とじこめられた…", seconds: 60,
      sky: ["#1c1917", "#57534e"], ground: "#292524", road: "#44403c", line: "#fbbf24", side: "🔒", scene: "room",bpm: 95, bgm: [196, 0, 0, 0, 233, 0, 0, 0, 196, 0, 0, 0, 175, 0, 0, 0],
      hero: "🕵️", spots: ["🖼️", "🪴", "📦", "🗄️", "🧸", "🕰️"], tool: "🔑" },
    // #138: カメラに うつった 自分の動きで 遊ぶ（映像は この画面の中だけで使う）
    "カメラ": { kind: "camera", title: "からだで タッチ！", how: ["カメラに うつった 手を動かして 🎈 に さわろう", "💣 は よける・⭐ は 5 点・続けて さわると コンボ"], scoreLabel: "🎈", winText: "ナイス ムーブ！", loseText: "もうひと 動き…", seconds: 45,
      sky: ["#0f172a", "#334155"], ground: "#1e293b", road: "#334155", line: "#38bdf8", side: "💡", scene: "mirror", bpm: 128, bgm: [392, 0, 523, 0, 659, 523, 0, 392, 440, 0, 587, 0, 698, 587, 0, 440],
      hero: "🙌", good: ["🎈", "🫧", "🍎"], bad: ["💣"], gold: "⭐" },
    // #152: レトロなゲーム 2 つ（平らな画面。玉の動きを その場で計算する）
    "ブロックくずし": { kind: "breakout", title: "ネオン ブロック", how: ["玉を はね返して ブロックを 全部こわそう", "続けて こわすと コンボ・⭐ を取ると パドルが のびる"], scoreLabel: "🧱", winText: "ハイスコア！", loseText: "ゲームオーバー…", seconds: 60,
      sky: ["#05060f", "#0b1030"], ground: "#05060f", road: "#1e2a5a", line: "#38e8ff", side: "🕹️", scene: "arcade", bpm: 140, bgm: [330, 0, 330, 392, 0, 330, 494, 0, 440, 0, 392, 330, 0, 294, 330, 0],
      hero: "🧱", ball: "#ffffff", power: "⭐", colors: ["#ff4d6d", "#ff9f1c", "#ffe14d", "#4ade80", "#38bdf8"] },
    "ピンボール": { kind: "pinball", title: "スター ピンボール", how: ["フリッパーで 玉を打ち返して バンパーに 当てよう", "上の ランプを 全部つけると ジャックポットで 点が 2 倍"], scoreLabel: "🎯", winText: "ハイスコア！", loseText: "ゲームオーバー…", seconds: 60,
      sky: ["#1e1b4b", "#4c1d95"], ground: "#0b0b14", road: "#a78bfa", line: "#f0abfc", side: "✨", scene: "pintable", bpm: 132, bgm: [262, 330, 392, 0, 523, 0, 392, 330, 294, 349, 440, 0, 587, 0, 440, 349],
      hero: "🪩", bumpers: ["🌟", "🌙", "🪐"], ball: "#e5e7eb", flipper: "#fb7185" },
    // #152 の返事: レトロなゲームを さらに 3 つ
    "レトロシューティング": { kind: "invade", title: "ほしぞら ぼうえい隊", how: ["ならんで おりてくる 敵を 全部 うちおとそう（弾は 自動で 出る）", "💧 は よけるか かべで ふせぐ・外さずに 当てると コンボ"], scoreLabel: "💥", winText: "まもりきった！", loseText: "せめこまれた…", seconds: 60,
      sky: ["#020617", "#1e1b4b"], ground: "#0f172a", road: "#1e293b", line: "#a3e635", side: "✨", scene: "nightsky", bpm: 120, bgm: [196, 0, 175, 0, 165, 0, 147, 0, 196, 0, 175, 0, 165, 0, 147, 147],
      hero: "🚀", foes: ["👾", "👽", "🤖", "🦑"], bomb: "💧", bonus: "☄️", wall: "#a3e635" },
    "ヘビゲーム": { kind: "snake", title: "はらぺこ ヘビ", how: ["🍎 を食べると のびる・かべと 自分の体に ぶつからないように", "続けて食べると コンボ・⭐ は 5 点・🪨 に 注意"], scoreLabel: "🍎", winText: "おなか いっぱい！", loseText: "ごっつんこ…", seconds: 60,
      sky: ["#14532d", "#166534"], ground: "#14532d", road: "#4ade80", line: "#86efac", side: "🌼", scene: "garden", bpm: 126, bgm: [262, 0, 294, 330, 0, 294, 262, 0, 392, 0, 330, 294, 0, 262, 247, 0],
      hero: "🐍", good: ["🍎", "🍓", "🍊"], gold: "⭐", rock: "🪨", snake: "#facc15" },
    "パドルテニス": { kind: "paddle", title: "ピコピコ テニス", how: ["玉を 打ち返して あいての うしろへ 通そう（先に 5 点で 勝ち）", "パドルの はしで 打つと ななめに 飛ぶ・ラリーが 続くと 速くなる"], scoreLabel: "🏓", winText: "勝ち！", loseText: "負け…", seconds: 60,
      sky: ["#0a0f1e", "#0a0f1e"], ground: "#0a0f1e", road: "#334155", line: "#f8fafc", side: "🏓", scene: "court", bpm: 136, bgm: [330, 0, 0, 440, 0, 0, 330, 0, 294, 0, 0, 392, 0, 0, 294, 0],
      hero: "🏓", ball: "#fde047", me: "#38bdf8", foe: "#fb7185" }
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
    const view = Object.prototype.hasOwnProperty.call(SCENE_VIEW, name) ? SCENE_VIEW[name] : FLAT;   // 物の置き方（#199）
    const main = "var VIEW = " + JSON.stringify(view) + ";\nvar scene = " + String(fn) + ";";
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
