// ゲーム工房（Issue #38）の土台のゲーム「うんこラン」。1 枚の HTML を文字列で持つ（版 0）。
// うんこが右へ走り、画面をタップするとジャンプ。障害物をよけ、便器に着いたらゴールで流れる。約 15 秒。
// この中身では ` と ${ を使わない（String.raw の囲みが切れるため）。
// ブラウザでは window.CL_GAME_BASE に、Node（テスト）では module.exports に出す。
(function (root) {
  "use strict";
  const html = String.raw`<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>うんこラン</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #bfe6ff; touch-action: manipulation; -webkit-user-select: none; user-select: none; }
  canvas { display: block; width: 100vw; height: 100vh; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
(function () {
  "use strict";
  var cv = document.getElementById("c");
  var g = cv.getContext("2d");
  var H = 360;          // 描く高さ（この単位で描く）
  var GROUND = 300;     // 地面の高さ
  var SPEED = 200;      // 1 秒に進む量
  var GOAL = 3000;      // 便器の位置（SPEED で約 15 秒）
  var GRAV = 1500, JUMP = 560;
  var OBST = [
    { x: 450, k: "rock" }, { x: 800, k: "cone" }, { x: 1120, k: "rock" }, { x: 1480, k: "cone" },
    { x: 1780, k: "rock" }, { x: 2150, k: "cone" }, { x: 2480, k: "rock" }, { x: 2750, k: "cone" }
  ];
  var SIZE = { rock: { w: 36, h: 26 }, cone: { w: 26, h: 42 } };
  var W = 640, scale = 1;
  var st, px, py, vy, t, flushT, lastTap = 0, endAt = 0;

  function resize() {
    var dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.floor(window.innerWidth * dpr));
    cv.height = Math.max(1, Math.floor(window.innerHeight * dpr));
    scale = cv.height / H;
    W = cv.width / scale;
  }
  window.addEventListener("resize", resize);
  resize();

  function reset() { st = "title"; px = 0; py = GROUND; vy = 0; t = 0; flushT = 0; }
  reset();

  function tap() {
    var now = performance.now();
    if (now - lastTap < 80) return;
    lastTap = now;
    if (st === "title") { st = "run"; return; }
    if (st === "run") { if (py >= GROUND) vy = -JUMP; return; }
    if ((st === "crash" || st === "clear") && now - endAt > 500) { reset(); st = "run"; }
  }
  window.addEventListener("pointerdown", function (e) { e.preventDefault(); tap(); });
  window.addEventListener("keydown", function (e) { if (e.code === "Space" || e.key === " ") { e.preventDefault(); tap(); } });

  function hit() {
    for (var i = 0; i < OBST.length; i++) {
      var o = OBST[i], s = SIZE[o.k];
      if (Math.abs(px - o.x) < s.w / 2 + 14 && py > GROUND - s.h + 6) return true;
    }
    return false;
  }

  function step(dt) {
    if (st === "run") {
      t += dt;
      px += SPEED * dt;
      vy += GRAV * dt;
      py += vy * dt;
      if (py >= GROUND) { py = GROUND; vy = 0; }
      if (hit()) { st = "crash"; endAt = performance.now(); }
      else if (px >= GOAL - 40) { st = "flush"; flushT = 0; }
    } else if (st === "flush") {
      flushT += dt;
      if (flushT > 2.6) { st = "clear"; endAt = performance.now(); }
    }
  }

  // ---- 絵 ----
  function ell(x, y, rx, ry, fill, stroke) {
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 2; g.stroke(); }
  }
  function poop(x, y, rot, sc, squish) {
    g.save(); g.translate(x, y); g.rotate(rot || 0); g.scale(sc * (1 + squish), sc * (1 - squish));
    var c = "#8b5a2b", d = "#5e3a17";
    ell(0, -10, 22, 10, c, d);
    ell(0, -23, 16, 8, c, d);
    ell(1, -34, 10, 6, c, d);
    g.beginPath(); g.moveTo(-3, -38); g.quadraticCurveTo(4, -48, 8, -44); g.quadraticCurveTo(4, -40, 5, -37);
    g.fillStyle = c; g.fill(); g.strokeStyle = d; g.lineWidth = 2; g.stroke();
    ell(-6, -23, 4, 5, "#fff"); ell(6, -23, 4, 5, "#fff");
    ell(-5, -22, 2, 2.5, "#222"); ell(7, -22, 2, 2.5, "#222");
    g.beginPath(); g.arc(1, -15, 4, 0.2, Math.PI - 0.2); g.strokeStyle = "#3b220c"; g.lineWidth = 1.5; g.stroke();
    g.restore();
  }
  function toilet(x, swirl) {
    var y = GROUND;
    g.fillStyle = "#eef3f7"; g.strokeStyle = "#8a9aa8"; g.lineWidth = 2;
    g.fillRect(x + 22, y - 118, 44, 66); g.strokeRect(x + 22, y - 118, 44, 66);
    g.fillRect(x + 18, y - 124, 52, 8); g.strokeRect(x + 18, y - 124, 52, 8);
    g.beginPath(); g.moveTo(x - 44, y - 56); g.quadraticCurveTo(x - 40, y - 14, x - 14, y - 10);
    g.lineTo(x - 18, y); g.lineTo(x + 26, y); g.lineTo(x + 22, y - 10); g.quadraticCurveTo(x + 46, y - 18, x + 48, y - 56);
    g.closePath(); g.fill(); g.stroke();
    ell(x + 2, y - 56, 48, 12, "#ffffff", "#8a9aa8");
    ell(x + 2, y - 55, 38, 8, "#7fd3ff");
    if (swirl > 0) {
      g.save(); g.beginPath(); g.ellipse(x + 2, y - 55, 38, 8, 0, 0, Math.PI * 2); g.clip();
      g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = 2;
      for (var i = 0; i < 4; i++) {
        var a = swirl * 9 + i * Math.PI / 2;
        g.beginPath(); g.ellipse(x + 2, y - 55, 30 - i * 6, 6 - i, 0, a, a + 2.2); g.stroke();
      }
      g.restore();
    }
  }
  function obstacle(o, x) {
    var s = SIZE[o.k];
    if (o.k === "rock") {
      g.beginPath(); g.moveTo(x - s.w / 2, GROUND); g.lineTo(x - s.w / 2 + 5, GROUND - s.h + 6);
      g.lineTo(x - 4, GROUND - s.h); g.lineTo(x + s.w / 2 - 4, GROUND - s.h + 8); g.lineTo(x + s.w / 2, GROUND); g.closePath();
      g.fillStyle = "#8d939a"; g.fill(); g.strokeStyle = "#5c6168"; g.lineWidth = 2; g.stroke();
    } else {
      g.beginPath(); g.moveTo(x - s.w / 2, GROUND); g.lineTo(x - 4, GROUND - s.h); g.lineTo(x + 4, GROUND - s.h); g.lineTo(x + s.w / 2, GROUND); g.closePath();
      g.fillStyle = "#ff7a1a"; g.fill(); g.strokeStyle = "#b34d00"; g.lineWidth = 2; g.stroke();
      g.fillStyle = "#fff"; g.fillRect(x - 8, GROUND - 26, 16, 6);
    }
  }
  function text(s, x, y, size, color) {
    g.font = "bold " + size + "px system-ui, sans-serif"; g.textAlign = "center";
    g.lineWidth = 5; g.strokeStyle = "#fff"; g.strokeText(s, x, y);
    g.fillStyle = color || "#333"; g.fillText(s, x, y);
  }

  function draw() {
    g.setTransform(scale, 0, 0, scale, 0, 0);
    var cam = Math.min(px - W * 0.25, GOAL - W * 0.6);
    g.fillStyle = "#bfe6ff"; g.fillRect(0, 0, W, H);
    for (var k = Math.floor(cam * 0.4 / 260) - 1; k < Math.floor((cam * 0.4 + W) / 260) + 2; k++) {
      var cx = k * 260 - cam * 0.4 + 60, cy = 60 + (k * 37 % 3 + 3) % 3 * 22;
      ell(cx, cy, 34, 13, "#fff"); ell(cx + 24, cy - 8, 22, 12, "#fff");
    }
    g.fillStyle = "#7cc36b"; g.fillRect(0, GROUND, W, 8);
    g.fillStyle = "#c79a64"; g.fillRect(0, GROUND + 8, W, H - GROUND);
    toilet(GOAL - cam, st === "flush" || st === "clear" ? flushT : 0);
    for (var i = 0; i < OBST.length; i++) {
      var ox = OBST[i].x - cam;
      if (ox > -40 && ox < W + 40) obstacle(OBST[i], ox);
    }

    if (st === "flush" || st === "clear") {
      var bx = GOAL + 2 - cam, by = GROUND - 52;
      var sx = Math.min(px, GOAL - 40) - cam;
      if (flushT < 0.6) {
        var f = flushT / 0.6;
        poop(sx + (bx - sx) * f, GROUND + (by - GROUND) * f - Math.sin(f * Math.PI) * 70, f * 3, 1, 0);
      } else if (flushT < 2.2) {
        var f2 = (flushT - 0.6) / 1.6;
        poop(bx, by + f2 * 6, 3 + f2 * 20, 1 - f2, 0);
      }
      if (flushT > 0.6) text("ジャー…", bx, GROUND - 140, 26, "#1b6fb3");
    } else {
      var squish = st === "run" && py >= GROUND ? Math.sin(t * 22) * 0.06 : 0;
      poop(px - cam, py, st === "crash" ? -0.4 : 0, 1, squish);
    }

    var p = Math.min(1, px / (GOAL - 40));
    g.fillStyle = "rgba(255,255,255,0.7)"; g.fillRect(12, 12, W - 24, 8);
    g.fillStyle = "#8b5a2b"; g.fillRect(12, 12, (W - 24) * p, 8);
    g.font = "bold 16px system-ui, sans-serif"; g.textAlign = "left"; g.fillStyle = "#333";
    g.fillText(t.toFixed(1) + " 秒", 14, 42);

    if (st === "title") {
      text("うんこラン", W / 2, 120, 40, "#8b5a2b");
      text("タップでジャンプ。便器までたどり着こう", W / 2, 160, 18);
      text("タップではじめる", W / 2, 200, 20, "#1b6fb3");
    } else if (st === "crash") {
      text("ぶつかった！", W / 2, 130, 34, "#c0392b");
      text("タップでもう一回", W / 2, 172, 20, "#1b6fb3");
    } else if (st === "clear") {
      text("ゴール！", W / 2, 110, 40, "#2e8b57");
      text(t.toFixed(1) + " 秒で流れた", W / 2, 150, 20);
      text("タップでもう一回", W / 2, 186, 20, "#1b6fb3");
    }
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    step(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
</script>
</body>
</html>
`;
  if (typeof module !== "undefined" && module.exports) module.exports = html;
  else root.CL_GAME_BASE = html;
})(typeof window !== "undefined" ? window : globalThis);
