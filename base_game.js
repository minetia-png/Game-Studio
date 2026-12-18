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
  html, body { margin: 0; height: 100%; overflow: hidden; background: #bfe6ff; touch-action: manipulation; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
  canvas { display: block; position: fixed; left: 0; top: 0; width: 100%; height: 100%; cursor: pointer; touch-action: manipulation; }
  #menu { position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%); width: min(94vw, 420px); box-sizing: border-box; padding: 10px; border-radius: 14px; background: rgba(255,255,255,0.88); box-shadow: 0 2px 10px rgba(0,0,0,0.15); font: bold 15px/1.3 system-ui, sans-serif; color: #2b2118; text-align: center; display: none; }
  #menu button { font: inherit; min-height: 44px; border-radius: 10px; border: 2px solid #5e3a17; cursor: pointer; touch-action: manipulation; }
  #start { width: 100%; background: #5e3a17; color: #fff; font-size: 18px; }
  #ai { margin-top: 10px; display: none; }
  #ai .row { display: flex; gap: 8px; margin-top: 6px; }
  #ai .row button { flex: 1; min-width: 0; padding: 4px 6px; background: #fff7e8; color: #5e3a17; }
  #aiMsg { margin-top: 6px; font-size: 13px; color: #1b6fb3; min-height: 1em; }
  @media (max-height: 420px) and (orientation: landscape) { #menu { bottom: 6px; padding: 6px 8px; } #ai { margin-top: 6px; } }
  #err { position: fixed; left: 8px; right: 8px; bottom: 8px; padding: 8px 10px; border-radius: 8px; background: #fdecea; color: #8a1c12; font: 13px/1.5 system-ui, sans-serif; white-space: pre-wrap; display: none; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<div id="menu">
  <button type="button" id="start">▶ スタート</button>
  <div id="ai"><div>🤖 AI に作ってもらう（音つき）</div><div class="row" id="aiRow"></div><div id="aiMsg"></div></div>
</div>
<div id="err"></div>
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
  // 画面の大きさに合わせる（#38 の返事「iPhone SE で入り切らない」）: 遊ぶ帯（高さ H）を、横は少なくとも MINW だけ見えるように縮める。
  // 縦長の画面では帯が画面の高さより低くなるので、上下の空きに空と土を描き足し、帯を少し下寄りの真ん中に置く（offY）。
  var MINW = 560, VH = 360, offY = 0;
  var st, px, py, vy, t, flushT, lastTap = -1e9, endAt = 0, passed = 0, stepT = 0;
  var jumpWant = -1e9;   // 跳びたいと押した時刻（着地の少し前に押しても、着地したら跳ぶ。#71 の返事）
  var ripples = [];      // 押した所に出す丸（押したのが届いたかが目で分かる。#71 の返事）
  // 🪙 コイン（#185）: 障害物の上に 3 つの弧（跳ぶと取れる）と、間の地面に少し。並びは毎回少し変わり、弧の 1 つは ⭐（5 まい分）。
  // 続けて取るとコンボで音が上がる。点 ＝ コイン × 10 ＋ こえた障害物 × 5 ＋ ゴール 50
  var coins = [], got = 0, combo = 0, comboT = 0, pops = [], score = 0;
  var metaSum = [], metaGot = [];   // あそびの記録（#185）。親（ゲーム工房）が数えて返す文。親が無ければ空のまま
  function makeCoins() {
    coins = [];
    var star = Math.floor(Math.random() * OBST.length);
    for (var i = 0; i < OBST.length; i++) {
      var x = OBST[i].x + (Math.random() * 30 - 15);
      coins.push({ x: x - 42, h: 55, v: 1 }, { x: x, h: 86, v: i === star ? 5 : 1 }, { x: x + 42, h: 55, v: 1 });
      var nx = i + 1 < OBST.length ? OBST[i + 1].x : GOAL - 60;
      if (Math.random() < 0.6) { var mx = (OBST[i].x + nx) / 2; coins.push({ x: mx - 22, h: 0, v: 1 }, { x: mx + 22, h: 0, v: 1 }); }
    }
  }
  function metaPost(m) { try { if (window.parent && window.parent !== window) window.parent.postMessage(m, "*"); } catch (err) { /* 親が無ければそのまま */ } }
  function gameOver(win) {
    score = got * 10 + passed * 5 + (win ? 50 : 0);
    metaGot = [];
    metaPost({ clMetaPlay: { game: "うんこラン", score: score, win: win } });
  }

  // ---- 音（Web Audio でその場で作る。音のファイルは使わない。#38 の返事「音を豪華に」） ----
  // スマホは、タップを離したとき（pointerup・touchend）でないと音を出せないので、そこで鳴らし始める。
  // 右上の 🔊 か M のキーで消す・戻す。
  var AC = null, master = null, noiseBuf = null, muted = false, VOL = 0.55;
  var bgmOn = false, bgmStep = 0, bgmNext = 0, BEAT = 60 / 150 / 2;   // 150 BPM の 8 分音符
  // 音が作れない・始まらない端末でも、遊ぶ動きは止めない（#71）。作るのに失敗したら、その後は音なしで遊ぶ（AC は null のまま）。
  var audioFailed = false;
  function unlock() {
    if (audioFailed) return;
    // iPhone の消音スイッチが入っていても鳴るように、音の出し方を playback にする（#122。決められない端末はそのまま）
    try { if (typeof navigator !== "undefined" && navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) { /* そのまま */ }
    if (!AC) {
      var Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) { audioFailed = true; return; }
      try {
        var ac = new Ctor();
        var comp = ac.createDynamicsCompressor();
        var mg = ac.createGain(); mg.gain.value = muted ? 0 : VOL;
        mg.connect(comp); comp.connect(ac.destination);
        var nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        var d = nb.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        AC = ac; master = mg; noiseBuf = nb;
      } catch (e) { AC = null; master = null; noiseBuf = null; audioFailed = true; return; }
    }
    if (AC.state !== "running" && AC.resume) {
      // iPhone では resume が拒まれる（Promise が reject）ことがある。拒まれても次のタップでまた試す
      try { var p = AC.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* 次のタップでまた試す */ }
    }
  }
  function ready() { return AC && AC.state === "running" && !muted; }
  function env(t0, dur, vol, attack) {
    var gn = AC.createGain();
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.exponentialRampToValueAtTime(vol, t0 + (attack || 0.008));
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    gn.connect(master);
    return gn;
  }
  function tone(type, f0, f1, t0, dur, vol, attack) {
    var o = AC.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    o.connect(env(t0, dur, vol, attack));
    o.start(t0); o.stop(t0 + dur + 0.05);
    return o;
  }
  function noise(ftype, f0, f1, q, t0, dur, vol, attack) {
    var s = AC.createBufferSource();
    s.buffer = noiseBuf; s.loop = true;
    var f = AC.createBiquadFilter();
    f.type = ftype; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t0);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    s.connect(f); f.connect(env(t0, dur, vol, attack));
    s.start(t0); s.stop(t0 + dur + 0.05);
  }
  function hz(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function sfxStart() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    [60, 64, 67, 72].forEach(function (m, i) { tone("square", hz(m), 0, t0 + i * 0.07, 0.12, 0.12); });
  }
  function sfxJump() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    tone("square", 320, 960, t0, 0.16, 0.16);
    tone("triangle", 640, 1900, t0, 0.14, 0.12);
    noise("highpass", 3000, 0, 0.7, t0, 0.06, 0.05);
  }
  function sfxLand() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    noise("lowpass", 700, 200, 1, t0, 0.09, 0.22);
    tone("sine", 140, 70, t0, 0.08, 0.18);
  }
  function sfxStep() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    tone("sine", 210, 120, t0, 0.05, 0.07);
    noise("bandpass", 900, 0, 2, t0, 0.04, 0.04);
  }
  function sfxPass() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    tone("square", hz(83), 0, t0, 0.08, 0.1);
    tone("square", hz(88), 0, t0 + 0.08, 0.22, 0.1);
    tone("sine", hz(100), 0, t0 + 0.08, 0.22, 0.05);
  }
  function sfxCrash() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    noise("lowpass", 2400, 150, 0.8, t0, 0.35, 0.45, 0.003);
    tone("sawtooth", 220, 40, t0, 0.5, 0.25);
    var o = tone("sawtooth", 95, 70, t0 + 0.12, 0.55, 0.22, 0.02);   // ブッ（震える低い音）
    var lfo = AC.createOscillator(), lg = AC.createGain();
    lfo.frequency.value = 28; lg.gain.value = 30;
    lfo.connect(lg); lg.connect(o.frequency); lfo.start(t0 + 0.12); lfo.stop(t0 + 0.7);
    [67, 63, 60, 55].forEach(function (m, i) { tone("triangle", hz(m), 0, t0 + 0.55 + i * 0.16, 0.2, 0.14); });
  }
  function sfxFlush() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    tone("square", hz(72), hz(96), t0, 0.5, 0.08);                    // 飛び込む
    noise("lowpass", 1800, 500, 1, t0 + 0.5, 0.25, 0.3, 0.005);       // ぽちゃん
    tone("sine", 600, 180, t0 + 0.5, 0.2, 0.25);
    noise("bandpass", 2600, 260, 0.6, t0 + 0.6, 1.9, 0.5, 0.15);     // ジャー
    noise("lowpass", 400, 120, 1, t0 + 0.6, 1.9, 0.35, 0.3);          // 渦の低い音
    for (var i = 0; i < 14; i++) {                                     // ごぼごぼ
      var tb = t0 + 0.8 + i * 0.11 + Math.random() * 0.05;
      var f = 260 + Math.random() * 420;
      tone("sine", f, f * 1.8, tb, 0.07, 0.12);
    }
  }
  function sfxFanfare() {
    if (!ready()) return;
    var t0 = AC.currentTime;
    var line = [[72, 0.12], [72, 0.12], [72, 0.12], [76, 0.36], [74, 0.12], [76, 0.12], [79, 0.6]];
    var at = t0;
    line.forEach(function (n) {
      tone("square", hz(n[0]), 0, at, n[1] + 0.05, 0.12);
      tone("triangle", hz(n[0] - 12), 0, at, n[1] + 0.05, 0.12);
      at += n[1];
    });
    [60, 64, 67, 72, 76].forEach(function (m) { tone("sawtooth", hz(m), 0, at, 1.2, 0.05, 0.03); });
    tone("triangle", hz(48), 0, at, 1.2, 0.2, 0.02);
    for (var i = 0; i < 6; i++) noise("highpass", 6000, 0, 0.5, at + i * 0.09, 0.08, 0.06);
  }
  function sfxCoin(n) {   // コンボが続くほど高い音（#185）
    if (!ready()) return;
    var t0 = AC.currentTime, m = 83 + Math.min(n, 12);
    tone("square", hz(m), 0, t0, 0.06, 0.09);
    tone("square", hz(m + 7), 0, t0 + 0.05, 0.12, 0.09);
  }
  function sfxPrize(rare) {   // 🎁 ごほうびの箱が開く（レア以上は高く長く。#185）
    if (!ready()) return;
    var t0 = AC.currentTime + 0.7;
    [79, 83, 86, 91].slice(0, rare ? 4 : 2).forEach(function (m, i) { tone("square", hz(m), 0, t0 + i * 0.1, 0.14, 0.1); });
  }

  // BGM: 4 小節 32 歩を繰り返す（メロディ・ベース・バスドラム・ハイハット）。0 は休み。
  var MEL = [72, 0, 76, 79, 81, 79, 76, 0, 74, 0, 77, 81, 84, 81, 77, 0, 76, 0, 79, 84, 86, 84, 79, 76, 74, 76, 77, 79, 76, 74, 72, 0];
  var ROOT = [48, 53, 52, 55];
  // 最初のタップでは、音は指を離したときに始まる（#71）ので、ここでは AC が無くても BGM を「鳴らす」にしておき、音が始まったら bgmTick が鳴らす
  function bgmStart() {
    bgmOn = true; bgmStep = 0; bgmNext = AC ? AC.currentTime + 0.25 : -1;
  }
  function bgmStop() { bgmOn = false; }
  function bgmTick() {
    if (!bgmOn || !AC || AC.state !== "running") return;
    if (bgmNext < AC.currentTime - 0.1) bgmNext = AC.currentTime + 0.05;   // 眠っていた間の分・音が始まる前の分は鳴らさない
    while (bgmNext < AC.currentTime + 0.15) {
      if (!muted) {
        var s = bgmStep % 32, t0 = bgmNext, root = ROOT[Math.floor(s / 8)];
        if (MEL[s]) { tone("square", hz(MEL[s]), 0, t0, BEAT * 0.9, 0.06); tone("triangle", hz(MEL[s] + 12), 0, t0, BEAT * 0.6, 0.025); }
        if (s % 2 === 0) tone("triangle", hz(root + (s % 4 === 2 ? 12 : 0)), 0, t0, BEAT * 1.6, 0.16);
        if (s % 4 === 0) tone("sine", 150, 40, t0, 0.14, 0.32, 0.002);
        if (s % 2 === 1) noise("highpass", 7000, 0, 0.7, t0, 0.04, 0.05, 0.002);
        if (s % 8 === 4) noise("bandpass", 1800, 0, 0.8, t0, 0.12, 0.12, 0.002);
      }
      bgmNext += BEAT;
      bgmStep++;
    }
  }
  function onSoundButton(e) {
    if (!e || typeof e.clientX !== "number") return false;
    var k = cv.width / Math.max(1, cv.clientWidth || cv.width);   // 画面の点 → canvas の点（2 倍までに抑えた倍率）
    var gx = e.clientX * k / scale, gy = e.clientY * k / scale;
    return Math.abs(gx - (W - 30)) < 26 && Math.abs(gy - 34) < 26;
  }
  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : VOL;
  }

  // iPhone の Safari では、iframe の中の大きさが読み込みの直後に 0 のことがあり、そのあと resize が来ないことがある
  // （#38 の返事「PC では動くが iPhone の Safari では動かない」）。そのため毎こま大きさを見て、変わっていたら測り直す（frame の中）。
  function viewSize() {
    var de = document.documentElement;
    var w = (de && de.clientWidth) || window.innerWidth || 0;
    var h = (de && de.clientHeight) || window.innerHeight || 0;
    var dpr = Math.min(2, window.devicePixelRatio || 1);   // iPhone の canvas の大きさの上限に当たらないように 2 倍まで
    return { w: Math.max(1, Math.floor(w * dpr)), h: Math.max(1, Math.floor(h * dpr)) };
  }
  function resize() {
    var s = viewSize();
    cv.width = s.w;
    cv.height = s.h;
    scale = Math.min(cv.height / H, cv.width / MINW);
    W = cv.width / scale;
    VH = cv.height / scale;
    offY = Math.max(0, (VH - H) * 0.55);
  }
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", function () { setTimeout(resize, 200); });
  resize();

  // 始めの画面のボタン（#72）: 「▶ スタート」と、親（ゲーム工房）から頼まれたときだけ「🤖 AI に作ってもらう」のジャンル 3 つ。
  // ジャンルは親が選んで送ってくる（clAiMenu）。押すと親へジャンルの名前を知らせ（clAiGenre）、親が API キーで新しいゲームを頼む。
  var menu = document.getElementById("menu");
  function showMenu(on) { menu.style.display = on ? "block" : "none"; }
  function inMenu(e) { return !!(e && e.target && e.target.closest && e.target.closest("#menu")); }
  document.getElementById("start").addEventListener("click", function () {
    try { unlock(); } catch (err) { /* 音なしで始める */ }
    if (st === "title") go();
  });
  window.addEventListener("message", function (e) {   // あそびの記録（#185）: 始めの画面の 3 行と、終わったときにもらった物の文
    if (e.source !== window.parent || !e.data || !Array.isArray(e.data.clMetaLines)) return;
    metaSum = e.data.clMetaLines.slice(0, 3).map(String);
    if (!Array.isArray(e.data.clMetaGotLines)) return;
    metaGot = e.data.clMetaGotLines.slice(0, 5).map(String);
    var p = e.data.clMetaGot && e.data.clMetaGot.prize;
    try { sfxPrize(!!(p && p.rarity)); } catch (err) { /* 音なしで続ける */ }
  });
  metaPost({ clMetaWanted: "うんこラン" });
  window.addEventListener("message", function (e) {
    if (e.source !== window.parent || !e.data || !Array.isArray(e.data.clAiMenu)) return;
    var row = document.getElementById("aiRow");
    row.textContent = "";
    e.data.clAiMenu.slice(0, 3).forEach(function (name) {
      if (typeof name !== "string" || !name || name.length > 20) return;
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = name;
      b.setAttribute("aria-label", "AI に「" + name + "」のゲームを作ってもらう");
      b.addEventListener("click", function () {
        document.getElementById("aiMsg").textContent = "🤖 「" + name + "」を頼みます…";
        try { window.parent.postMessage({ clAiGenre: name }, "*"); } catch (err) { showErr(err); }
      });
      row.appendChild(b);
    });
    document.getElementById("ai").style.display = row.children.length ? "block" : "none";
  });
  // 受け口ができたので、親にジャンルを頼む（親が無い・ゲーム工房でないときは何も来ず、ボタンは「▶ スタート」だけ）
  try { if (window.parent && window.parent !== window) window.parent.postMessage({ clAiMenuWanted: 1 }, "*"); } catch (err) { /* 親が無ければそのまま */ }

  function reset() { st = "title"; px = 0; py = GROUND; vy = 0; t = 0; flushT = 0; passed = 0; stepT = 0; jumpWant = -1e9; got = 0; combo = 0; comboT = 0; pops = []; score = 0; makeCoins(); showMenu(true); }
  reset();

  function go() { reset(); st = "run"; showMenu(false); try { sfxStart(); bgmStart(); } catch (err) { showErr(err); } }
  // 押した合図（#71）: touchstart で preventDefault はしない（iPhone でタップが「操作」と数えられなくなるため）。
  // 音は離したとき（pointerup・touchend・click）に始める。
  // #71 の返事「スタートのボタンでは始まるが、画面をタップしても跳ばない」: iPhone は、ボタンでない所（canvas）へのタップを
  // ページ全体（window）の受け口に届けないことがあるので、canvas に直接受け口を付け、cursor: pointer で押せる所の印を付ける。
  function tap(e) {
    if (inMenu(e)) return;   // 始めの画面のボタンは、ボタンの click で受ける（#72）
    var now = performance.now();
    if (now - lastTap < 80) return;
    lastTap = now;
    addRipple(e, now);
    if (onSoundButton(e)) { toggleMute(); return; }
    if (st === "title") { go(); return; }
    if (st === "run") { jumpWant = now; tryJump(); return; }
    if ((st === "crash" || st === "clear") && now - endAt > 500) go();
  }
  function tryJump() {
    if (py >= GROUND - 1) { py = GROUND; vy = -JUMP; jumpWant = -1e9; sfxJump(); }
  }
  function addRipple(e, now) {
    if (!e || typeof e.clientX !== "number") return;
    var k = cv.width / Math.max(1, cv.clientWidth || cv.width);
    ripples.push({ x: e.clientX * k / scale, y: e.clientY * k / scale, at: now });
    if (ripples.length > 6) ripples.shift();
  }
  // 音の部品で何か起きても、遊ぶ動き（タップ・こま）は止めない（#38 の返事「iPhone で動かない」）
  function safe(fn) { return function (e) { try { fn(e); } catch (err) { showErr(err); } }; }
  function showErr(err) {
    var box = document.getElementById("err");
    if (box) { box.textContent = "うまく動かない所がありました: " + ((err && err.message) || err); box.style.display = "block"; }
  }
  var unlockSafe = safe(function () { unlock(); });
  // 受け口は canvas に直接付ける。pointerdown と touchstart の両方を受け（どちらかしか来ない端末があるため）、
  // 1 回のタップで両方来ても、tap の中で 80 ミリ秒の中の 2 回目は数えない。
  // mousedown・click は、pointerdown・touchstart が来なかったタップだけ受ける（来ていれば 700 ミリ秒の中は数えない）。
  var lastDirect = -1e9, lastLate = -1e9;
  function direct(e) { lastDirect = performance.now(); safe(tap)(e); }
  function late(e) {
    var n = performance.now();
    if (n - lastDirect > 700 && n - lastLate > 400) { lastLate = n; safe(tap)(e); }
  }
  cv.addEventListener("pointerdown", function (e) { if (e.isPrimary !== false) direct(e); });
  cv.addEventListener("touchstart", function (e) { direct(e.changedTouches && e.changedTouches[0]); }, { passive: true });
  cv.addEventListener("mousedown", late);
  cv.addEventListener("click", function (e) { unlockSafe(); late(e); });
  cv.addEventListener("pointerup", unlockSafe);   // canvas にも直接付ける（window に届かない端末のため。#122）
  cv.addEventListener("touchend", unlockSafe, { passive: true });
  window.addEventListener("pointerup", unlockSafe);
  window.addEventListener("touchend", unlockSafe, { passive: true });
  window.addEventListener("keydown", safe(function (e) {
    unlock();
    if (e.code === "Space" || e.key === " ") { e.preventDefault(); tap(); }
    else if (e.key === "m" || e.key === "M") toggleMute();
  }));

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
      var air = py < GROUND;
      vy += GRAV * dt;
      py += vy * dt;
      if (py >= GROUND) { py = GROUND; vy = 0; if (air) sfxLand(); if (performance.now() - jumpWant < 150) tryJump(); }
      stepT += dt;
      if (!air && stepT > 0.22) { stepT = 0; sfxStep(); }
      while (passed < OBST.length && OBST[passed].x + 24 < px) { passed++; sfxPass(); }
      comboT -= dt;
      if (comboT <= 0) combo = 0;
      for (var c = 0; c < coins.length; c++) {   // 取る物の判定は見た目より少し大きく
        var cn = coins[c];
        if (cn.taken || Math.abs(px - cn.x) > 26 || Math.abs((py - 22) - (GROUND - 22 - cn.h)) > 30) continue;
        cn.taken = true; got += cn.v; combo++; comboT = 1.2;
        pops.push({ s: cn.v > 1 ? "⭐ +" + cn.v : combo >= 3 ? "+1 ×" + combo : "+1", x: cn.x, y: GROUND - 50 - cn.h, at: performance.now() });
        sfxCoin(combo + (cn.v > 1 ? 5 : 0));
      }
      if (hit()) { st = "crash"; endAt = performance.now(); bgmStop(); sfxCrash(); gameOver(false); }
      else if (px >= GOAL - 40) { st = "flush"; flushT = 0; bgmStop(); sfxFlush(); }
    } else if (st === "flush") {
      flushT += dt;
      if (flushT > 2.6) { st = "clear"; endAt = performance.now(); sfxFanfare(); gameOver(true); }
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
    var w = g.measureText(s).width;
    if (w > W - 24) { size = Math.max(10, Math.floor(size * (W - 24) / w)); g.font = "bold " + size + "px system-ui, sans-serif"; }   // 幅に入るまで字を小さく
    g.lineWidth = 5; g.strokeStyle = "#fff"; g.strokeText(s, x, y);
    g.fillStyle = color || "#333"; g.fillText(s, x, y);
  }

  function draw() {
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.fillStyle = "#bfe6ff"; g.fillRect(0, 0, W, offY + GROUND);          // 画面全体の空と土（縦長の空きも埋める）
    g.fillStyle = "#c79a64"; g.fillRect(0, offY + GROUND, W, VH);
    g.setTransform(scale, 0, 0, scale, 0, offY * scale);                  // ここから遊ぶ帯
    var cam = Math.min(px - W * 0.25, GOAL - W * 0.6);
    for (var k = Math.floor(cam * 0.4 / 260) - 1; k < Math.floor((cam * 0.4 + W) / 260) + 2; k++) {
      var cx = k * 260 - cam * 0.4 + 60, cy = 60 + (k * 37 % 3 + 3) % 3 * 22;
      ell(cx, cy, 34, 13, "#fff"); ell(cx + 24, cy - 8, 22, 12, "#fff");
    }
    g.fillStyle = "#7cc36b"; g.fillRect(0, GROUND, W, 8);
    toilet(GOAL - cam, st === "flush" || st === "clear" ? flushT : 0);
    for (var i = 0; i < OBST.length; i++) {
      var ox = OBST[i].x - cam;
      if (ox > -40 && ox < W + 40) obstacle(OBST[i], ox);
    }
    var nowC = performance.now();
    for (var c = 0; c < coins.length; c++) {   // 🪙 と ⭐（くるくる回って見える）
      var cn = coins[c], cx2 = cn.x - cam, cy2 = GROUND - 22 - cn.h + Math.sin(nowC / 200 + c) * 3;
      if (cn.taken || cx2 < -20 || cx2 > W + 20) continue;
      var sq = Math.abs(Math.cos(nowC / 260 + c * 0.7)) * 0.7 + 0.3;
      if (cn.v > 1) { g.font = "22px system-ui, sans-serif"; g.textAlign = "center"; g.fillStyle = "#000"; g.fillText("⭐", cx2, cy2 + 8); }
      else { g.save(); g.translate(cx2, cy2); g.scale(sq, 1); ell(0, 0, 9, 9, "#ffd23f", "#b8860b"); ell(0, 0, 4, 5, "#ffe98a"); g.restore(); }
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

    for (var q = pops.length - 1; q >= 0; q--) {   // 取ったときに浮かぶ「+1」
      var age2 = (nowC - pops[q].at) / 700;
      if (age2 >= 1) { pops.splice(q, 1); continue; }
      g.globalAlpha = 1 - age2; text(pops[q].s, pops[q].x - cam, pops[q].y - age2 * 30, 16, "#b8860b"); g.globalAlpha = 1;
    }

    // 文の札（遊ぶ帯の中）。あそびの記録（#185）は、始めは上に、終わりは結果の下に出す
    var k2;
    if (st === "title") {
      for (k2 = 0; k2 < metaSum.length; k2++) text(metaSum[k2], W / 2, 60 + k2 * 19, 14, k2 === 2 ? "#c0392b" : "#1b4f72");
      text("うんこラン", W / 2, 136, 40, "#8b5a2b");
      text("タップでジャンプ。🪙 を取って便器までたどり着こう", W / 2, 170, 18);
      text("▶ スタート か タップではじめる", W / 2, 204, 20, "#1b6fb3");
      if (VH > W * 1.1) text("横向きにすると大きく遊べます", W / 2, 236, 15, "#555");
    } else if (st === "crash" || st === "clear") {
      var win = st === "clear";
      text(win ? "ゴール！" : "ぶつかった！", W / 2, 92, win ? 40 : 34, win ? "#2e8b57" : "#c0392b");
      text((win ? t.toFixed(1) + " 秒で流れた　" : "") + "🪙 " + got + " まい　点 " + score, W / 2, 126, 19);
      for (k2 = 0; k2 < metaGot.length; k2++) text(metaGot[k2], W / 2, 152 + k2 * 20, 14, k2 === 0 ? "#b8860b" : "#333");
      text("タップでもう一回", W / 2, 262, 20, "#1b6fb3");
    }

    // 上の帯（進み具合・秒・音のボタン）は、画面のいちばん上に出す
    g.setTransform(scale, 0, 0, scale, 0, 0);
    var p = Math.min(1, px / (GOAL - 40));
    g.fillStyle = "rgba(255,255,255,0.7)"; g.fillRect(12, 12, W - 24, 8);
    g.fillStyle = "#8b5a2b"; g.fillRect(12, 12, (W - 24) * p, 8);
    g.font = "bold 16px system-ui, sans-serif"; g.textAlign = "left"; g.fillStyle = "#333";
    g.fillText(t.toFixed(1) + " 秒　🪙 " + got + (combo >= 3 && st === "run" ? "　" + combo + " コンボ" : ""), 14, 42);
    // 右上の音のボタン（押すと消す・戻す）
    ell(W - 30, 34, 18, 18, "rgba(255,255,255,0.8)", "#8a9aa8");
    g.font = "18px system-ui, sans-serif"; g.textAlign = "center";
    g.fillText(muted || !AC ? "🔇" : "🔊", W - 30, 40);
    // 押した所の丸（0.4 秒で広がって消える）
    var nowR = performance.now();
    for (var r = 0; r < ripples.length; r++) {
      var age = (nowR - ripples[r].at) / 400;
      if (age < 0 || age >= 1) continue;
      g.beginPath(); g.arc(ripples[r].x, ripples[r].y, 10 + age * 26, 0, Math.PI * 2);
      g.strokeStyle = "rgba(255,255,255," + (0.9 * (1 - age)).toFixed(2) + ")"; g.lineWidth = 4; g.stroke();
    }
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    try {
      var s = viewSize();
      if (s.w !== cv.width || s.h !== cv.height) resize();
      step(Math.max(0, dt));
      try { bgmTick(); } catch (err) { bgmOn = false; showErr(err); }
      draw();
    } catch (err) {
      showErr(err);
    }
    requestAnimationFrame(frame);   // 何か起きても、次のこまは続ける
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
