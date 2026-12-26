// ゲーム工房（Issue #38）の画面。決まりは core.js（window.CL_GAME）、土台のゲームは base_game.js（window.CL_GAME_BASE）。
// 設定（API キーを含む）・遊ぶ版・履歴は、この端末のブラウザの IndexedDB（crypto_lab_game）にだけ置く。
// AI へはこのブラウザから Anthropic の API へ直接送る。ゲームは sandbox の iframe（allow-same-origin なし）の srcdoc で出す。
"use strict";
(function () {
  const C = window.CL_GAME;
  const CM = window.CL_CLAUDE;   // モデルの系統と版（claude_models.js）
  const Q = window.CL_QUIZ;   // 10 問テスト（Issue #41）
  const BASE = window.CL_GAME_BASE;
  const S = window.CL_GAME_SAMPLES || null;   // ジャンルごとのサンプルのゲーム（#90）。読み込めていなければ、前と同じく AI に全部書いてもらう
  const $ = (id) => document.getElementById(id);
  const BASE_VERSION = { n: 0, at: "", model: "", mode: "base", from: null, instruction: "", note: "", html: BASE };

  // ---- IndexedDB（kv: settings・current、versions: 版）。開けないときは開いている間だけ覚える ----
  let dbp = null;
  const mem = { kv: new Map(), versions: new Map() };
  let memOnly = false;
  function db() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        if (!window.indexedDB) { reject(new Error("IndexedDB がありません")); return; }
        const req = indexedDB.open("crypto_lab_game", 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv");
          if (!d.objectStoreNames.contains("versions")) d.createObjectStore("versions", { keyPath: "n" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error("IndexedDB が開けません（ほかのタブが使っています）"));
        // iPhone の Safari では、open の返事が来ないまま止まることがある。待ち続けると起動しない（ゲームも出ない）ので、
        // 4 秒で見切って、開いている間だけ覚える形で動かす（#38 の返事「iPhone の Safari では動かない」）。
        setTimeout(() => reject(new Error("IndexedDB の返事がありません")), 4000);
      }).catch((e) => { memOnly = true; throw e; });
    }
    return dbp;
  }
  async function tx(store, mode, fn) {
    let d;
    try { d = await db(); } catch (e) { return null; }
    return new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const r = fn(t.objectStore(store));
      t.oncomplete = () => resolve(r && "result" in r ? r.result : undefined);
      // 1 つの書き込みが失敗したときは t.error がまだ null のことがある。null で断ると、受けた側の err.message で落ちて知らせが出ない（#82）
      t.onerror = (ev) => reject(t.error || (ev && ev.target && ev.target.error) || new Error("この端末に書き込めませんでした（IndexedDB）"));
      t.onabort = () => reject(t.error || new Error("この端末への書き込みが取り消されました（IndexedDB）"));
    });
  }
  async function kvGet(k) {
    const v = await tx("kv", "readonly", (s) => s.get(k));
    return memOnly ? mem.kv.get(k) : v;
  }
  async function kvPut(k, v) {
    mem.kv.set(k, v);
    await tx("kv", "readwrite", (s) => s.put(v, k));
  }
  async function allVersions() {
    const list = await tx("versions", "readonly", (s) => s.getAll());
    return (memOnly ? [...mem.versions.values()] : list || []).sort((a, b) => a.n - b.n);
  }
  async function putVersion(v) {
    mem.versions.set(v.n, v);
    await tx("versions", "readwrite", (s) => s.put(v));
  }
  async function clearAll() {
    mem.kv.clear();
    mem.versions.clear();
    await tx("kv", "readwrite", (s) => s.clear());
    await tx("versions", "readwrite", (s) => s.clear());
  }

  // ---- 状態 ----
  const DEFAULT_SETTINGS = { apiKey: "", model: C.DEFAULT_MODEL, modelV: CM.MODEL_V, limit: C.DEFAULT_LIMIT, lockMin: C.DEFAULT_LOCK_MIN, budget: C.DEFAULT_BUDGET, webSearch: false, genreScratch: false };
  let settings = { ...DEFAULT_SETTINGS };
  let versions = [];
  let currentN = 0;
  let lockState = C.normLock(null);     // kv "lock"（作り変えの回数とロック。Issue #41）
  let spend = C.normSpend(null);        // kv "spend"（使った金額の概算。Issue #45。初期化でも消さない）
  let quizState = Q.normState(null);    // kv "quiz"（むずかしさ・最近出した問題・点の履歴）
  let shelf = [];                       // kv "shelf"（広場の棚に置いた作品の番号。#157）
  let shareStats = {};                  // kv "shareStats"（送った作品の 👍 と受け取られた数。#157）
  const M = window.CL_META || null;     // あそびの記録（#185）。読み込めていなければ、記録なしで遊ぶ
  let meta = M ? M.normMeta(null) : null;   // kv "meta"（Lv・🔥 続けた日・今日のお題・図鑑・ゲームごとの自己ベスト）

  const byN = (n) => (n === 0 ? BASE_VERSION : versions.find((v) => v.n === n));
  const current = () => byN(currentN) || BASE_VERSION;

  async function load() {
    const s = await kvGet("settings");
    settings = {
      apiKey: (s && s.apiKey) || "",
      model: CM.loadModel(s),
      modelV: CM.MODEL_V,
      // 回数・ロックの長さ・予算の上限は、設定から外して決まった値にした（#45 の返事。前に保存した値は使わない）
      limit: C.DEFAULT_LIMIT,
      lockMin: C.DEFAULT_LOCK_MIN,
      budget: C.DEFAULT_BUDGET,
      webSearch: C.searchOn(s),   // 作る前に人気のゲームを調べる（#104 の返事。既定は切）
      genreScratch: C.scratchOn(s)   // ジャンルのボタンで 一から作る（#121 の返事）。#137 から既定は切（サンプルを書き換えて早く作る）
    };
    spend = C.normSpend(await kvGet("spend"));
    versions = await allVersions();
    const n = await kvGet("current");
    currentN = Number.isInteger(n) && byN(n) ? n : 0;
    lockState = C.normLock(await kvGet("lock"));
    quizState = Q.normState(await kvGet("quiz"));
    shelf = C.normShelf(await kvGet("shelf"));
    shareStats = C.normStats(await kvGet("shareStats"));
    if (M) meta = M.normMeta(await kvGet("meta"));
  }

  // ---- 画面の切り替え（quiz はタブのボタンを持たず、ロックの欄から入る） ----
  const TABS = ["play", "change", "history", "settings", "quiz"];
  let shownTab = "play";
  // ページのずれと拡大を戻す（#67）: 拡大やずれが残ると、タブの下に空白が出て戻らない。
  // ページ（html・body）は動かない作りなので、ずれていたら 0 に戻す。拡大は viewport を書き直すと iPhone が等倍に戻す。
  // 字を打っている間（キーボードが出ている間）は、入力欄が隠れないように触らない。
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  function typing() {
    const a = document.activeElement;
    return !!a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && a.type !== "radio") || a.tagName === "SELECT");
  }
  function resetView() {
    if (typing()) return;
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    const vv = window.visualViewport;
    if (viewportMeta && vv && vv.scale > 1.01) {
      const c = viewportMeta.content;
      viewportMeta.content = c + ", ";
      viewportMeta.content = c;
    }
  }
  window.addEventListener("scroll", () => { if (!typing()) window.scrollTo(0, 0); }, { passive: true });
  document.addEventListener("focusout", () => setTimeout(resetView, 100));
  if (window.visualViewport) window.visualViewport.addEventListener("resize", () => setTimeout(resetView, 300));

  function show(tab) {
    resetView();
    shownTab = tab;
    for (const t of TABS) $(t + "View").hidden = t !== tab;
    for (const b of document.querySelectorAll("[data-tab]")) b.classList.toggle("on", b.dataset.tab === tab);
    if (tab !== "quiz") { quiz = null; voice.stop(); }
    // あそぶ の間だけ、iPhone の消音スイッチが入っていてもゲームの音が鳴るようにする（#122）。音の出し方はページ全体で 1 つなので、
    // ほかのタブ（ロックの演出・10 問テストの音）では元（auto。消音スイッチに従う）に戻す。決められない端末はそのまま
    try { if (navigator.audioSession) navigator.audioSession.type = tab === "play" ? "playback" : "auto"; } catch (e) { /* そのまま */ }
    if (tab === "play") startGame();
    else $("stage").srcdoc = "";   // 裏でゲームを動かし続けない
    if (tab === "change") fillChange();
    if (tab === "history") fillHistory();
    if (tab === "settings") fillSettings();
  }
  for (const b of document.querySelectorAll("[data-tab]")) b.addEventListener("click", () => show(b.dataset.tab));

  // ---- ゲーム開始 ----
  function modelText(v) {
    return v.n === 0 ? "はじめから入っているゲーム" : v.mode === "import" ? "ファイルから取り込んだ" : C.modelLabel(v.model) + "が作った";
  }
  // ゲームが動き出したかを確かめる（#38 の返事「うんこゲームが動かない」）。ゲームの頭にインラインの小さな script を足し、
  // 親へ知らせさせる。3 秒たっても来なければ、配ったサイトの CSP がインラインの script を止めている見込みとして知らせる。
  // 足すのは出すときだけで、版の HTML（履歴・AI へ送る中身）は変えない。
  // あわせて、ゲームの中で起きたエラー（読めない書き方・動かない関数）の文を親へ送らせ、ゲームの上に出す
  // （#38 の返事「iPhone ではまだ動かない」: 端末だけで起きる原因を、画面の文から突き止めるため）。
  // あわせて、ゲームの中も続けて押したときに拡大しないようにする（#67。AI が書いたゲームが touch-action を書いていなくても）。
  const READY_JS = "<style>html,body{touch-action:manipulation}</style>" +
    "<script>try{parent.postMessage({clGameReady:1},\"*\");" +
    "window.addEventListener(\"error\",function(e){try{parent.postMessage({clGameError:String(e.message||\"エラー\")+(e.lineno?\"（\"+e.lineno+\" 行）\":\"\")},\"*\")}catch(x){}});" +
    "}catch(e){}<\/script>";
  const WARN_CSP = $("stageWarn").textContent;
  let readyTimer = 0;
  function withReady(html) {
    const m = /<head[^>]*>/i.exec(html);
    return m ? html.slice(0, m.index + m[0].length) + READY_JS + html.slice(m.index + m[0].length) : READY_JS + html;
  }
  window.addEventListener("message", (e) => {
    if (e.source !== $("stage").contentWindow || !e.data) return;
    if (e.data.clGameReady) {
      clearTimeout(readyTimer);
      $("stageWarn").hidden = true;
    }
    if (e.data.clAiMenuWanted) offerGenres();   // ゲームの中で受け口ができてから頼まれる（#72）
    if (typeof e.data.clAiGenre === "string") askGenre(e.data.clAiGenre);
    if (typeof e.data.clGameError === "string" && shownTab === "play") {
      $("stageWarn").textContent = "ゲームの中でエラー: " + e.data.clGameError.slice(0, 300);
      $("stageWarn").hidden = false;
    }
    if (shownTab === "play" && M) metaFromGame(e.data);
  });
  // あそびの記録（#185）: ゲームの始めに clMetaWanted（ゲームの名前）が来たら、いまの様子を返す。
  // 1 回遊び終わると clMetaPlay（名前・点・勝ったか）が来るので、記録を足して保存し、その回にもらった物と文を返す。
  // 数えるのはこのページで、ゲームの中からは記録を書き換えられない（来るのは 1 回の結果だけ。2 秒より短い間に続けて来たら数えない）。
  // 記録はこの端末の IndexedDB だけに置き、外へは送らない。どの作品からも受ける（AI が作った作品も、同じ知らせを送れば記録に入る）
  let metaLastAt = 0;
  function metaReply(msg) { try { $("stage").contentWindow.postMessage(msg, "*"); } catch (err) { /* 枠が閉じた */ } }
  function metaFromGame(d) {
    const today = M.dayKey(new Date());
    if (typeof d.clMetaWanted === "string") {
      const sum = M.summary(meta, d.clMetaWanted, today);
      metaReply({ clMeta: sum, clMetaLines: M.sumLines(sum) });
    }
    if (d.clMetaPlay && typeof d.clMetaPlay === "object") {
      const now = Date.now();
      if (now - metaLastAt < 2000) return;
      metaLastAt = now;
      const r = M.addPlay(meta, d.clMetaPlay, today);
      meta = r.meta;
      kvPut("meta", meta).catch(() => {});   // 保存できなくても、開いている間は残る
      metaReply({ clMeta: r.sum, clMetaLines: M.sumLines(r.sum), clMetaGot: r.got, clMetaGotLines: M.gotLines(r.got, 5) });
    }
  }
  // 「🤖 AI に作ってもらう」（#72）: 土台のゲーム（作品 0）の始めの画面にだけ、ランダムな 3 つのジャンルを送って出させる。
  // 押されたら、送ったジャンルのどれかで、遊んでいるのが作品 0 のときだけ、つくる で「新しく作る」として AI に頼む。
  // AI が作った作品からの知らせは受けない（作品の中の script が勝手に送って予算を使わないように）。
  let offered = [];
  function offerGenres() {
    if (shownTab !== "play" || current().n !== 0) { offered = []; return; }
    offered = C.pickGenres(3);
    try { $("stage").contentWindow.postMessage({ clAiMenu: offered }, "*"); } catch (err) { offered = []; }
  }
  function askGenre(genre) {
    if (shownTab !== "play" || current().n !== 0 || !offered.includes(genre) || busy) return;
    const instruction = C.genreInstruction(genre);
    if (!instruction) return;
    offered = [];
    show("change");
    $("instruction").value = instruction;
    for (const r of document.querySelectorAll('input[name="mode"]')) r.checked = r.value === "new";
    genreAsk = genre;
    const form = $("askForm");
    if (form.requestSubmit) form.requestSubmit();
    else form.dispatchEvent(new Event("submit", { cancelable: true }));
    // 送らずに戻ったとき（API キーが無い・予算・ロックなど。送るときは busy がすぐ立つ）は、印を残さない。
    // 残すと、次に自分で送ったときに作り方が「作り変える」に替わる（#82）
    if (!busy) genreAsk = false;
  }
  function startGame() {
    const v = current();
    offered = [];
    // 字を減らした（#47）: 上の帯は版の見出しだけ。誰が作ったかは title に
    $("playing").textContent = C.versionLabel(v);
    $("playing").title = modelText(v);
    clearTimeout(readyTimer);
    $("stageWarn").hidden = true;
    readyTimer = setTimeout(() => {
      if (shownTab !== "play") return;
      $("stageWarn").textContent = WARN_CSP;
      $("stageWarn").hidden = false;
    }, 3000);
    // はじめから入っているゲーム（base_game.js）が読み込めていないとき（取り置きが古い・欠けている など）は、そう知らせる（#71）
    if (typeof v.html !== "string" || !v.html) {
      clearTimeout(readyTimer);
      $("stageWarn").textContent = "はじめから入っているゲームが読み込めていません。ページを開き直すか、せっていの「最新か確かめる」を押してください。";
      $("stageWarn").hidden = false;
      $("stage").srcdoc = "";
      return;
    }
    $("stage").srcdoc = withReady(v.html);
    setTimeout(() => { try { $("stage").focus(); } catch (e) { /* 何もしない */ } }, 50);
  }
  $("restart").addEventListener("click", startGame);

  async function setCurrent(n) {
    currentN = n;
    await kvPut("current", n);
  }

  // ---- ゲーム変更 ----
  function fillPick() {
    const sel = $("pick");
    sel.textContent = "";
    for (const v of [BASE_VERSION].concat(versions).reverse()) {
      const o = document.createElement("option");
      o.value = String(v.n);
      o.textContent = (v.n === currentN ? "▶ " : "") + C.versionLabel(v);   // ▶ ＝遊んでいる版（#47）
      sel.appendChild(o);
    }
    // 遊んでいる作品（作り変えの元）を選んでおく（#66。前の #44 の返事では、いつも最新を選んでいた）
    sel.value = String(current().n);
    // 作り方の絵の札は「作品 n」だけ。くわしい名前は title に（#44 の返事。「版」を「作品」と呼ぶことにした）
    $("baseName").textContent = "作品 " + current().n;
    $("baseName").parentElement.parentElement.title = "今遊んでいる作品を作り変える（" + C.versionLabel(current()) + "）";
  }
  function fillChange() {
    fillPick();
    $("askError").textContent = "";
    fillModel();
    fillLock();
    fillBudget();
  }

  // ---- 予算の欄（Issue #45）: 使った金額の概算と残り。上限に着いたら送れない ----
  function fillBudget() {
    const b = C.budgetInfo(spend, settings.budget);
    $("budgetLeft").textContent = C.usd(b.left);
    $("budgetCap").textContent = "$" + settings.budget;
    // 文字を減らした（#44 の返事）。使った額と回数は、押さえる・重ねると出す
    $("budgetPanel").title = "使った予算 " + C.usd(b.used) + "（" + spend.calls + " 回）・上限 $" + settings.budget;
    const bar = $("budgetBar");
    bar.style.width = (b.frac * 100).toFixed(1) + "%";
    bar.classList.toggle("warn", b.frac >= 0.8);
    $("budgetPanel").classList.toggle("over", b.over);
    $("budgetOver").hidden = !b.over;
  }
  async function addCost(model, usage) {
    spend = C.addSpend(spend, C.costOf(model, usage));
    try { await kvPut("spend", spend); } catch (e) { /* 保存できなくても、開いている間は覚えている */ }
    if (shownTab === "change") fillBudget();
  }
  // 一覧で選んだ時点で、遊ぶ作品と作り変えの元を切り替える（#66。「▶ 遊ぶ」のボタンは外した）。画面は つくる のまま
  $("pick").addEventListener("change", async () => {
    const n = Number($("pick").value);
    if (!byN(n) || busy) { fillPick(); return; }   // 作っている間は元を変えない
    await setCurrent(n);
    fillPick();
  });

  // ---- 頼む相手（Issue #44）: 3 人のキャラか「ほかのモデル」で選び、選んだらすぐ端末に保存する ----
  function fillModel() {
    const inCrew = C.CREW.some((c) => c.id === settings.model);
    for (const b of document.querySelectorAll(".persona")) {
      const on = b.dataset.model === settings.model;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      // 役と説明は title に（#47 で字を外した）
      const c = C.CREW.find((x) => x.id === b.dataset.model);
      if (c) b.title = c.name + "（" + c.role + "）: " + c.tip;
    }
    // 3 人以外を選んでいるときだけ、⋯ の横にその名前を出す（3 人なら枠で分かる。#47）
    $("modelName").textContent = inCrew ? "" : C.modelLabel(settings.model);
    const sel = $("model");
    sel.textContent = "";
    for (const [id, label] of C.MODELS.concat([["__other", "その他（名前を書く）"]])) {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = id === "__other" ? label : label + " — " + CM.known(id);
      sel.appendChild(o);
    }
    const known = C.MODELS.some((m) => m[0] === settings.model);
    sel.value = known ? settings.model : "__other";
    $("otherModel").value = known ? "" : settings.model;
    $("otherWrap").hidden = known;
    $("modelError").textContent = "";
    if (!inCrew) $("moreModel").open = true;   // 3 人以外を使っているときは開いておく
  }
  async function setModel(model) {
    $("modelError").textContent = "";
    if (!C.validModel(model)) { $("modelError").textContent = "モデルの名前は、英数字と - . _ だけで入れてください"; return; }
    settings = { ...settings, model };
    try { await kvPut("settings", settings); } catch (err) { $("modelError").textContent = "保存できませんでした: " + err; }
    fillModel();
  }
  for (const b of document.querySelectorAll(".persona")) {
    b.addEventListener("click", () => { sfx.wake(); sfx.tap(); $("moreModel").open = false; setModel(b.dataset.model); });
  }
  $("model").addEventListener("change", () => {
    const v = $("model").value;
    $("otherWrap").hidden = v !== "__other";
    if (v !== "__other") setModel(v);
    else $("otherModel").focus();
  });
  $("otherModel").addEventListener("change", () => setModel($("otherModel").value.trim()));
  $("otherModel").addEventListener("keydown", (e) => {   // Enter で「AI に送る」が動かないように
    if (e.key === "Enter") { e.preventDefault(); setModel($("otherModel").value.trim()); }
  });

  async function askAi(user, opt) {
    const text = C.readText(await callAi(user, opt));
    if (!text.trim()) throw new Error("AI の返事に文がありませんでした");
    return text;
  }

  // ゲームの作り変え（#49）: 返事が出力の上限で切れたら、続きを頼んでつなぐ（MAX_CONTINUE 回まで）。
  // 続きの 1 回ごとに、予算を超えないかを見てから送る。
  async function askGame(user, onStep, search) {
    let text = "";
    const system = C.SYSTEM;   // 面白さの作り方は足さない（#180 の返事）
    for (let i = 0; ; i++) {
      const opt = i === 0 ? { system } : { system, messages: C.continueMessages(user, text) };
      if (i > 0) {
        const inChars = user + text + C.CONTINUE_PROMPT;
        const maxCost = C.maxCostOf(settings.model, inChars, system);
        if (C.budgetInfo(spend, settings.budget, maxCost).wouldOver) {
          fillBudget();
          throw new Error("AI の返事が長すぎて途中で切れました。続きを頼むと 💰 予算を超えうるので止めました。作品は作っていません。指示を小さく分けてください");
        }
        if (onStep) onStep(i);
      }
      // 1 回目だけ、せってい で入れていれば調べてから作る（#104 の返事）。続きは調べない
      const r = C.readReply(i === 0 ? await callAiMaybeSearch(user, opt, search) : await callAi(user, opt));
      text = i === 0 ? r.text : C.joinContinuation(text, r.text);
      if (!r.cut) break;
      // 文が 1 字も無いまま切れたら（考えるだけで上限に着いた）、付けて返す文が無いので続きは頼めない
      if (!text.trim()) throw new Error("AI の返事が、文を書き始める前に長さの上限で切れました。作品は作っていません。もう一度送るか、指示を小さく分けてください");
      if (i >= C.MAX_CONTINUE) throw new Error(C.CUT_MESSAGE);
    }
    if (!text.trim()) throw new Error("AI の返事に文がありませんでした");
    return text;
  }

  // 全部書いてもらうゲームの返事から HTML を取り出す（#189）。返事に HTML がまったく無い（説明や質問だけ・調べた結果だけ）ときは、
  // 「HTML を囲んで全部書いて」と添えて 1 回だけ頼み直す（調べ直さない。予算を超えうるなら頼み直さず、元のエラーを出す）。
  async function askGameHtml(user, onStep, search, onRetry) {
    try {
      return C.splitReply(await askGame(user, onStep, search));
    } catch (e) {
      if (!e || !e.noHtml) throw e;
      const again = user + C.NO_HTML_PROMPT;
      const system = C.SYSTEM;
      if (C.budgetInfo(spend, settings.budget, C.maxCostOf(settings.model, again, system)).wouldOver) { fillBudget(); throw e; }
      if (onRetry) onRetry();
      return C.splitReply(await askGame(again, onStep, false));
    }
  }

  // 作る前に人気のゲームを調べる（#104 の返事）: search のときだけ、ウェブ検索の道具と調べ方の前書きを付けて送る。
  // 検索が長いと、サーバーが途中で止める（pause_turn）。止まった中身をそのまま付けて、MAX_PAUSE 回まで続きを頼み、中身をつなぐ。
  async function callAiMaybeSearch(user, opt, search) {
    if (!search) return callAi(user, opt);
    const o = { ...(opt || {}), tools: [C.WEB_SEARCH_TOOL], system: C.searchSystem((opt && opt.system) || C.SYSTEM, true) };
    let content = [];
    for (let i = 0; ; i++) {
      const v = await callAi(user, i === 0 ? o : { ...o, messages: C.pauseMessages(user, content) });
      content = content.concat(Array.isArray(v.content) ? v.content : []);
      if (v.stop_reason !== "pause_turn" || i >= C.MAX_PAUSE) return { ...v, content };
      // 続きは、調べた結果を付けて送り直すぶん高くなる。予算を超えうるなら、そこまでの返事で止める
      const more = C.maxCostOf(settings.model, user + JSON.stringify(content), o.system, o.maxTokens);
      if (C.budgetInfo(spend, settings.budget, more).wouldOver) return { ...v, content };
    }
  }

  // ---- 試運転（#104 の返事「品質を落とさずにクオリティを上げる工夫」） ----
  // できたゲームを、つくる のカードの中の小さな枠（#trial。押せない）で TRIAL_MS 動かす。読み込みの 0.5・1.2・1.9 秒後に
  // 真ん中を押した形（pointer・click・スペース）を送ってゲームを始めさせ、起きたエラー（読めない書き方・動かない関数・
  // サンプルの画面の下に出るエラーの欄）を集める。合図の script を足すのは試運転の枠に出すときだけで、作品の HTML は変えない。
  // 押した形は利用者の操作ではないので、ブラウザは音を鳴らし始めない（試運転の間は音が出ない）。
  const TRIAL_JS = "<script>try{var clR=function(m){try{parent.postMessage({clTrialError:String(m).slice(0,300)},\"*\")}catch(x){}};" +
    "window.addEventListener(\"error\",function(e){clR((e.message||\"エラー\")+(e.lineno?\"（\"+e.lineno+\" 行）\":\"\"))});" +
    "window.addEventListener(\"unhandledrejection\",function(e){clR(\"Promise: \"+((e.reason&&e.reason.message)||e.reason))});" +
    "var clPoke=function(){try{var x=innerWidth/2,y=innerHeight/2,t=document.elementFromPoint(x,y)||document.body,P=window.PointerEvent||MouseEvent;" +
    "[\"pointerdown\",\"pointerup\"].forEach(function(n){t.dispatchEvent(new P(n,{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,isPrimary:true}))});" +
    "t.dispatchEvent(new MouseEvent(\"click\",{bubbles:true,cancelable:true,clientX:x,clientY:y}));" +
    "[\"keydown\",\"keyup\"].forEach(function(n){document.dispatchEvent(new KeyboardEvent(n,{key:\" \",code:\"Space\",bubbles:true}))})}catch(e){clR(e.message)}};" +
    "setTimeout(clPoke,500);setTimeout(clPoke,1200);setTimeout(clPoke,1900);" +
    "setTimeout(function(){var d=document.getElementById(\"err\");if(d&&d.textContent&&d.style.display!==\"none\")clR(d.textContent)},2600);" +
    "parent.postMessage({clTrialReady:1},\"*\")}catch(e){}<\/script>";
  function withTrial(html) {
    const m = /<head[^>]*>/i.exec(html);
    return m ? html.slice(0, m.index + m[0].length) + TRIAL_JS + html.slice(m.index + m[0].length) : TRIAL_JS + html;
  }
  /** 試運転して { ready（合図が届いた）, errors } を返す。合図が届かない（CSP など）ときは確かめられなかったとみなす。 */
  function trialRun(html) {
    return new Promise((ok) => {
      const fr = $("trial");
      const got = [];
      let ready = false;
      const on = (e) => {
        if (e.source !== fr.contentWindow || !e.data) return;
        if (e.data.clTrialReady) ready = true;
        if (typeof e.data.clTrialError === "string") got.push(e.data.clTrialError);
      };
      window.addEventListener("message", on);
      $("mkTrial").hidden = false;
      fr.srcdoc = withTrial(html);
      setTimeout(() => {
        window.removeEventListener("message", on);
        fr.srcdoc = "";   // 裏で動かし続けない
        $("mkTrial").hidden = true;
        ok({ ready, errors: C.trialErrors(got) });
      }, C.TRIAL_MS);
    });
  }
  /** 試運転して、エラーが出たら直した reply を返す。直せなければ、元の reply にエラーの断りを足して返す（作品は残す）。 */
  async function checkReply(reply, sample, got, onStep) {
    let t = await trialRun(reply.html);
    if (!t.errors.length) return reply;
    if (sample) {
      // サンプルから: 費用をかけずに戻す。まず設定（CFG）の書き換えだけ、それでも出ればサンプルのまま
      const cfgOnly = C.applyEdits(sample, got.text, { onlyCfg: true, cut: got.cut });
      if (cfgOnly.applied && cfgOnly.html !== reply.html) {
        t = await trialRun(cfgOnly.html);
        if (!t.errors.length) return { ...cfgOnly, note: cfgOnly.note + "\n（🧪 試運転で、足した工夫がエラーになったので外し、設定の書き換えだけにしました）" };
      }
      return { html: sample, note: "（🧪 試運転で、書き換えるとエラーになったので、サンプルのままにしました）", applied: 0, failed: 0 };
    }
    // 全部書いてもらったもの: エラーを添えて、AI に 1 回だけ直してもらう（予算を超えうるなら直さない）
    const errNote = "\n（🧪 試運転でエラー: " + t.errors[0] + "）";
    const fixText = C.userMessage("change", reply.html, C.fixInstruction(t.errors));
    const system = C.SYSTEM;
    if (C.budgetInfo(spend, settings.budget, C.maxCostOf(settings.model, fixText, system)).wouldOver) return { ...reply, note: reply.note + errNote };
    $("mkTitle").textContent = "🔧 試運転で見つかったエラーを AI が直しています";
    try {
      const fixed = C.splitReply(await askGame(fixText, onStep, false));
      const t2 = await trialRun(fixed.html);
      if (t2.errors.length && t2.ready) return { ...reply, note: reply.note + errNote };   // 直しても出るなら、元のほうを残す
      return { html: fixed.html, note: reply.note + "\n（🧪 試運転でエラーが出たので、AI に 1 回直してもらいました）" };
    } catch (e) {
      return { ...reply, note: reply.note + errNote };   // 直す頼みが失敗しても、作れたゲームは捨てない
    }
  }

  // runModel: 1 つの作品を作る間に使う版。続き・頼み直し・直しも同じ版に送る（前の返事の考えは、同じモデルにしか返せない）
  let runModel = "";
  async function callAi(user, opt) {
    const model = await CM.resolve((opt && opt.model) || runModel || settings.model, settings.apiKey);
    const r = C.buildRequest(settings, user, { ...(opt || {}), model });
    for (let tries = 0; ; tries++) {
      // ほかのアプリへ切り替えると、スマホは裏に回ったページの通信を切ることがある（iPhone では「Load failed」。#74）。
      // 待っている間に画面が隠れたかを覚えておき、隠れた間に切れたときだけ、戻ってきてから同じ頼みを送り直す。
      let hid = document.hidden;
      const onHide = () => { if (document.hidden) hid = true; };
      document.addEventListener("visibilitychange", onHide);
      let res, v, lost = null;
      try {
        res = await fetch(r.url, { method: "POST", headers: r.headers, body: JSON.stringify(r.body), credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
        try { v = await res.json(); } catch (e) {
          if (res.ok && hid) lost = e;   // 返事を読んでいる途中で切れた
          else v = {};
        }
      } catch (e) {
        lost = e;
      } finally {
        document.removeEventListener("visibilitychange", onHide);
      }
      if (lost) {
        if (C.shouldResend(hid, tries)) {
          // 送り直しも 1 回分かかるので、予算を超えないかを見てから送る（切れた回の払いは、返事が届かないので数えられない）
          const maxCost = C.maxCostOf(r.body.model, JSON.stringify(r.body.messages), r.body.system, r.body.max_tokens);
          if (C.budgetInfo(spend, settings.budget, maxCost).wouldOver) {
            fillBudget();
            throw new Error("ほかのアプリへ切り替えている間に、AI との通信が切れました。送り直すと 💰 予算を超えうるので止めました。作品は作っていません");
          }
          resent++;
          await untilVisible();
          await new Promise((ok) => setTimeout(ok, 1000));   // 戻ってすぐは、通信がまだ使えないことがある
          continue;
        }
        if (hid) throw new Error(C.LOST_MESSAGE);
        // 配ったサイトの決まり（CSP）が Anthropic への通信を許していないときも、ここに来る（ブラウザは理由を JS に教えない。#38 の返事）
        throw new Error("AI に届きませんでした。ネットにつながっていないか、このページを配ったサイトの決まり（CSP）が Anthropic への通信を許していません: " + lost.message);
      }
      // 返事に使ったトークン数が付いていれば、版が作れなかった回（途中で切れた・HTML が無い）でも払いは出るので数える（Issue #45）
      if (res.ok && v.usage) await addCost(r.body.model, v.usage);
      if (!res.ok) throw new Error("AI の返事がエラーでした（" + res.status + "）: " + ((v.error && v.error.message) || "（説明なし）"));
      return v;
    }
  }
  // 画面が見えるようになるまで待つ（見えていればすぐ。#74）
  function untilVisible() {
    return new Promise((ok) => {
      if (!document.hidden) { ok(); return; }
      const f = () => { if (!document.hidden) { document.removeEventListener("visibilitychange", f); ok(); } };
      document.addEventListener("visibilitychange", f);
    });
  }

  // ---- 作っている間のカード（#72 の返事「作っているのか、ただ移っただけなのか分かりにくい」） ----
  // 送ったら、送る欄を隠して大きなカードを出す: 何を作っているか・段（送った → 作っている → できあがり）・秒・目安の棒。
  // 棒は返事の進み具合を知る道が無い（返事は最後にまとめて来る）ので、かかった時間からの目安（95% で止まる）。
  const making = {
    tau: 70,   // 目安の棒の進む速さ（秒）。サンプルを少し書き換えるだけのときは短い（#90）
    begin(what, fast, search) {
      // 調べてから作るとき（#104 の返事）は、検索のぶん長くかかる（目安は測った値ではない見込み）
      this.tau = search ? (fast ? 40 : 100) : fast ? 10 : 70;
      $("mkHint").textContent = search ? (fast ? "🔎 調べてから作る 目安 30 秒〜1 分半" : "🔎 調べてから作る 目安 1〜4 分") : fast ? "目安 10〜30 秒" : "目安 1〜3 分";
      const box = $("making");
      box.classList.remove("done", "fail");
      box.hidden = false;
      $("askForm").hidden = true;
      $("mkWhat").textContent = what;
      $("mkTitle").textContent = search ? "AI が人気のゲームを調べて作っています" : fast ? "AI がサンプルを仕上げています" : "AI がゲームを作っています";
      $("mkErr").textContent = "";
      $("mkClose").hidden = true;
      $("mkRetry").hidden = true;
      $("mkNote").hidden = false;
      $("mkS1").className = "ok";
      $("mkS2").className = "on";
      $("mkS3").className = "";
      this.tick(0, 0, 0);
      try { box.scrollIntoView({ block: "start" }); } catch (e) { /* 何もしない */ }
    },
    tick(sec, step, resentN) {
      $("mkSec").textContent = String(sec);
      $("mkBarIn").style.width = (3 + 92 * (1 - Math.exp(-sec / this.tau))).toFixed(1) + "%";
      $("mkExtra").textContent = (step ? "➕ 続きを頼んでいる " + step + "/" + C.MAX_CONTINUE : "") + (resentN ? " 🔁 送り直し " + resentN : "");
    },
    done() {
      $("making").classList.add("done");
      $("mkTitle").textContent = "🎉 できた！";
      $("mkS2").className = "ok";
      $("mkS3").className = "ok";
      $("mkNote").hidden = true;
      try { sfx.good(); } catch (e) { /* 音なしで続ける */ }
    },
    fail(msg) {
      $("making").classList.add("fail");
      $("mkTitle").textContent = "😢 うまく作れませんでした";
      $("mkS2").className = "";
      $("mkNote").hidden = true;
      $("mkErr").textContent = msg + " （書いた指示は消していません。🔁 で同じ頼みをもう一度送れます）";
      $("mkClose").hidden = false;
      $("mkRetry").hidden = false;
      try { sfx.bad(); } catch (e) { /* 音なしで続ける */ }
    },
    end() {
      $("making").hidden = true;
      fillLock();   // 送る欄を戻す（ロック中ならロックの欄のまま）
    }
  };
  $("mkClose").addEventListener("click", () => making.end());
  // 🔁 もう一度送る（#189）: 失敗した回と同じ指示・作り方で送り直す。ジャンルのボタンからの回なら、そのジャンルのサンプルからもう一度。
  // 送るときの確かめ（API キー・予算・ロック）は「🚀 送る」と同じ。失敗した回の払いは戻らない（AI の返事は使えなかったので、続きからはできない）
  $("mkRetry").addEventListener("click", () => {
    if (busy) return;
    making.end();
    genreAsk = lastGenre;
    const form = $("askForm");
    if (form.requestSubmit) form.requestSubmit();
    else form.dispatchEvent(new Event("submit", { cancelable: true }));
    if (!busy) genreAsk = false;
  });

  // 🎤 声で（#192）: ページから端末の音声入力（キーボードのマイク）を直接は呼べないので、指示の欄に入って（スマホはキーボードが出る）、
  // その 🎤 を押すよう案内する。声を聞き取るのは端末で、この app は声を受け取らず、どこへも送らない（ブラウザの音声認識 API は使わない）
  function micHintText() {
    const touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (touch) return "🎤 キーボードの マイク を押して話してください（iPhone は右下か空白キーの横、Android は上の列の 🎤）";
    return "🎤 PC の音声入力: Windows は Windows キー＋H、Mac は fn（🌐）キーを 2 回";
  }
  $("mic").addEventListener("click", () => {
    const box = $("instruction");
    box.focus();   // 押した操作の中で入るので、iPhone でもキーボードが出る
    const end = box.value.length;
    try { box.setSelectionRange(end, end); } catch (e) { /* 選べない端末はそのまま */ }
    const hint = $("micHint");
    hint.textContent = micHintText();
    hint.hidden = false;
  });
  // 字が入ったら、送ったら、案内を消す
  $("instruction").addEventListener("input", () => { $("micHint").hidden = true; });
  $("askForm").addEventListener("submit", () => { $("micHint").hidden = true; });

  let resent = 0;   // 画面が隠れた間に通信が切れて、送り直した回数（#74。送るたびに 0 に戻す）
  let busy = false;
  let lastGenre = false;   // 最後に送った回の genreAsk（🔁 もう一度送る で使う。#189）
  let genreAsk = false;   // いま送っているのが「🤖 AI に作ってもらう」のジャンルのボタンからなら、そのジャンルの名前（#72）。ちがえば false
  $("askForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    $("askError").textContent = "";
    // ジャンルのボタンからで、そのジャンルのサンプルがあれば、サンプルを送って「書き換える所だけ」を返してもらう（#90。返事が短いので早い）
    const genre = genreAsk;
    lastGenre = genre;
    // 「一から作る」（#121 の返事。#137 から既定は切）を入れたときだけ サンプルを使わず、ジャンルごとの遊びの芯と画面の向きを渡して 全部書いてもらう（違う画面になるが、1〜3 分かかる）
    const sample = genre && S && !settings.genreScratch ? S.sampleHtml(genre) : null;
    const instruction = sample ? C.sampleInstruction(genre) : $("instruction").value.trim();
    const mode = document.querySelector('input[name="mode"]:checked').value;
    if (!instruction) { $("askError").textContent = "💬 指示を書いてください"; $("instruction").focus(); return; }
    if (!settings.apiKey) { $("askError").textContent = "🔑 先に「せってい」で API キーを入れてください"; return; }
    if (C.lockInfo(lockState, settings.limit, Date.now()).locked) { fillLock(); return; }
    // 予算（Issue #45）: 使い切ったら送らない。この 1 回でかかりうるいちばん多い額が残りを超えるときも送らない
    const userText = sample ? C.sampleMessage(genre, sample) : C.userMessage(mode, current().html, instruction);
    const search = C.searchOn(settings);   // 作る前に人気のゲームを調べる（#104 の返事）。調べる分の費用も見積もりに足す
    const maxCost = (sample ? C.maxCostOf(settings.model, userText, C.SYSTEM_SAMPLE, C.SAMPLE_MAX_TOKENS) : C.maxCostOf(settings.model, userText, C.SYSTEM)) +
      (search ? C.searchMaxCost(settings.model) : 0);
    const bud = C.budgetInfo(spend, settings.budget, maxCost);
    if (bud.over || bud.wouldOver) {
      fillBudget();
      $("askError").textContent = bud.over
        ? "🚫 💰 $" + settings.budget + " 使い切り"
        : "🚫 💰 " + C.usd(bud.left) + " < " + C.usd(maxCost) + "（この 1 回で最大）。💰 のハイクなら送れることがあります";
      return;
    }
    sfx.wake();   // 音は、押したときに鳴らす準備をしておく（ブラウザの決まり）
    busy = true;
    $("send").disabled = true;
    const started = Date.now();
    let step = 0;   // 続きを頼んだ回数（#49）
    resent = 0;
    const tick = setInterval(() => {
      // 字を減らした（#47）: 🤖🔨 と秒だけ。数分かかりうることは title に。続きを頼んでいる間は ➕1/2 を添える（#49）。
      // ほかのアプリへ切り替えて通信が切れ、送り直したら 🔁 と回数を添える（#74）
      $("status").textContent = "🤖🔨 " + Math.round((Date.now() - started) / 1000) + " 秒…" + (step ? " ➕" + step + "/" + C.MAX_CONTINUE : "") +
        (resent ? " 🔁" + resent : "");
      making.tick(Math.round((Date.now() - started) / 1000), step, resent);
    }, 1000);
    // 何を作っているかをカードの上に（#72 の返事）。ジャンルのボタンからなら、そのジャンル
    making.begin(genre ? "🎮 「" + genre + "」のゲーム"
      : mode === "new" ? "✨ 新しいゲーム" : "✏️ 作品 " + current().n + " を作り変え", !!sample, search);
    $("status").title = "AI が作っています。数分かかることがあります。この画面のまま待ってください（ほかのアプリへ切り替えて通信が切れたら、戻ったときに送り直します 🔁）";
    $("status").textContent = "🚀…";
    try {
      const from = current();
      const model = runModel = await CM.resolve(settings.model, settings.apiKey);
      // サンプルから（#90）: 返ってきた書き換えの組をサンプルに当てはめる。返事が途中で切れても、そこまでの組を使う。
      // 1 つも当たらなければ、サンプルのまま作品にする（遊べる物は必ず残る）
      const onStep = (i) => {
        step = i;
        $("status").title = "AI の返事が長く、1 回に書ける量で切れたので、続きを頼んでいます（" + i + "/" + C.MAX_CONTINUE + "）";
      };
      const got = sample ? C.readReply(await callAiMaybeSearch(userText, { system: C.SYSTEM_SAMPLE, maxTokens: C.SAMPLE_MAX_TOKENS }, search)) : { text: "", cut: false };
      let reply = sample
        ? C.applyEdits(sample, got.text, { cut: got.cut })
        : await askGameHtml(userText, onStep, search, () => {
          $("mkTitle").textContent = "🔁 AI の返事にゲームが無かったので、もう一度頼んでいます";
        });
      // 試運転（#104 の返事）: 作品にする前に動かしてエラーを集め、出たら直す（サンプルは書き換えを戻す、全部書いたものは AI に 1 回直してもらう）
      reply = await checkReply(reply, sample, got, onStep);
      const v = C.makeVersion(C.nextN(versions), {
        at: new Date().toISOString(), model, mode, from: from.n, instruction, note: reply.note, html: reply.html
      });
      // この端末に保存できなくても（容量など）、作れたゲームは捨てない。開いている間は遊べる（前は、保存で落ちると作品ごと無くなった。#82）
      let saveErr = null;
      try { await putVersion(v); } catch (e) { saveErr = e; }
      versions.push(v);
      try { await setCurrent(v.n); } catch (e) { saveErr = saveErr || e; }
      $("instruction").value = "";
      $("status").textContent = "";
      // 作れた回数を数える。上限に着いたらロックして、その演出を出す（Issue #41）
      const wasLocked = !!C.settleLock(lockState, Date.now()).lockUntil;
      lockState = C.countChange(lockState, settings.limit, settings.lockMin, Date.now());
      await kvPut("lock", lockState).catch((e) => { saveErr = saveErr || e; });
      // ジャンルのボタンから作ったら（#72）、次に書く指示はその作品の作り変えになるよう、作り方を「作り変える」に戻す
      if (genreAsk) for (const r of document.querySelectorAll('input[name="mode"]')) r.checked = r.value === "change";
      // できたことを 1 秒ほど見せてから遊ぶ画面へ（#72 の返事。前は黙って移っていた）
      clearInterval(tick);
      making.done();
      await new Promise((ok) => setTimeout(ok, 1200));
      making.end();
      show("play");
      if (saveErr) $("askError").textContent = "⚠️ 作ったゲームをこの端末に保存できませんでした（開いている間だけ遊べます）: " + String((saveErr && saveErr.message) || saveErr);
      if (lockState.lockUntil && !wasLocked) {
        showFx("lock", "ロック！", "🔨×" + settings.limit + " → ⏳ " + settings.lockMin + " 分\n🔓 " +
          hhmm(lockState.lockUntil) + "\n「つくる」の 🎓 10 問テストで早く解ける");
      }
    } catch (err) {
      $("status").textContent = "";
      $("askError").textContent = String((err && err.message) || err);
      clearInterval(tick);
      making.fail(String((err && err.message) || err));
    } finally {
      clearInterval(tick);
      busy = false;
      runModel = "";
      genreAsk = false;
      $("send").disabled = false;
    }
  });

  // ---- 履歴 ----
  function el(tag, cls, text) {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text !== undefined) x.textContent = text;
    return x;
  }
  // 3 人なら呼び名だけ、ほかはモデルの名前（#47）
  function shortModel(id) {
    const c = C.crewOf(id);
    return c ? c.name : String(id || "?");
  }
  // 見出しの字のかわりに絵を左に置いた 1 行（名前は title と aria-label。#47）
  function lined(icon, name, body) {
    const row = el("div", "lined");
    const i = el("span", "lineIcon", icon);
    i.title = name;
    i.setAttribute("aria-label", name);
    i.setAttribute("role", "img");
    row.appendChild(i);
    row.appendChild(body);
    return row;
  }
  function fillHistory() {
    const ol = $("historyList");
    ol.textContent = "";
    for (const v of [BASE_VERSION].concat(versions).reverse()) {
      const li = el("li", v.n === currentN ? "item on" : "item");
      const head = el("div", "head");
      head.appendChild(el("b", "", "作品 " + v.n));
      if (v.at) head.appendChild(el("span", "when", new Date(v.at).toLocaleString("ja-JP")));
      if (v.n === currentN) {
        const tag = el("span", "tag", "▶ 遊んでいる");
        tag.title = "遊んでいる作品";
        head.appendChild(tag);
      }
      li.appendChild(head);
      // 字を減らした（#47）: 作り方は ✏️（作り変えた）・✨（新しく作った）の絵、モデルは呼び名だけ。くわしくは title
      const imported = v.mode === "import";   // ファイルから取り込んだ作品（#125）。AI は作っていない
      const meta = el("div", "meta", v.n === 0 ? "🎁 はじめから" : imported ? "📥 取り込んだ" : (v.mode === "new" ? "✨ 新しく" : "✏️ 作品 " + v.from + " から") + " 🤖 " + shortModel(v.model));
      meta.title = C.originLabel(v) + (v.n && !imported ? "・モデル: " + C.modelLabel(v.model) : "");
      li.appendChild(meta);
      if (v.n === 0) {
        li.appendChild(el("p", "inst", "💩🏃 → 🚽"));
      } else if (imported) {
        li.appendChild(el("p", "inst", v.instruction));
        if (v.note) li.appendChild(el("p", "note", v.note));
      } else {
        li.appendChild(lined("💬", "指示", el("p", "inst", v.instruction)));
        if (v.note) li.appendChild(lined("🤖", "AI のメモ", el("p", "note", v.note)));
      }
      const btn = el("button", "", "▶ 遊ぶ");
      btn.title = "この作品で遊ぶ";
      btn.type = "button";
      btn.addEventListener("click", async () => { await setCurrent(v.n); show("play"); });
      const acts = el("div", "row itemActs");
      acts.appendChild(btn);
      // 📤 送る: 送り方を選ぶ欄を開く（#157 の返事で 1 つのボタンにまとめた）。
      // 選べるのは「📡 コードで直接送る」（#157）と「📄 ファイルにする」（#125。共有の画面かダウンロード）
      const out = el("button", "", "📤 送る");
      out.title = "この作品を送る（コード・QR コードで直接か、ファイルにして）";
      out.setAttribute("aria-label", "作品 " + v.n + " を送る");
      out.type = "button";
      out.addEventListener("click", () => openShare(v));
      acts.appendChild(out);
      // 🏪 棚に置く（#157 の返事「1 は B」）: 広場にいる人が、この作品を受け取れるようにする。土台のゲームは置かない
      if (v.n > 0) {
        const on = shelf.indexOf(v.n) >= 0;
        const sh = el("button", on ? "on" : "", on ? "🏪 棚から下げる" : "🏪 棚に置く");
        sh.title = on ? "広場の棚から下げる（広場の人が受け取れなくなる）" : "広場の棚に置く（🌐 広場にいる誰でも受け取れる）";
        sh.setAttribute("aria-label", "作品 " + v.n + (on ? " を棚から下げる" : " を広場の棚に置く"));
        sh.type = "button";
        sh.addEventListener("click", () => toggleShelf(v.n));
        acts.appendChild(sh);
      }
      // 送った作品の 👍 と受け取られた数（#157。コードで送る・広場で数える）
      const st = shareStats[v.n];
      if (st && (st.likes || st.gets)) {
        const badge = el("span", "shareStat", "👍 " + st.likes + " · 📥 " + st.gets);
        badge.title = "👍 = ありがとうをもらった数、📥 = 受け取られた数（数はごまかせるので目安）";
        acts.appendChild(badge);
      }
      li.appendChild(acts);
      ol.appendChild(li);
    }
  }

  // ---- 作品をファイルで送る・取り込む（#125） ----
  // この app からはどこへも送らない。共有できる端末（iPhone など）は共有の画面を出し（そこでメールを選ぶのは人）、できなければダウンロード。
  // ファイルに入るのはゲームの HTML だけ（指示の文・AI のメモ・API キーは入らない。core.js の exportHtml）。
  // ファイルの作り方は、既存の部品（共有の画面かダウンロードでファイルを渡す）を元にした（2026-12-08）。
  async function exportVersion(v) {
    const msg = $("ioMsg");
    $("ioError").textContent = "";
    try {
      if (typeof v.html !== "string" || !v.html) throw new Error("この作品の中身が読み込めていません");
      const name = C.exportFileName(v);
      const file = new File([C.exportHtml(v)], name, { type: "text/html" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: C.versionLabel(v) }); msg.textContent = "📤 共有の画面を出しました（メールなどを選んで送れます）"; return; }
        catch (e) { if (e && e.name === "AbortError") { msg.textContent = "やめました"; return; } }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      msg.textContent = "📥 " + name + " を保存しました。メールに付けて送れます";
    } catch (e) {
      msg.textContent = "";
      $("ioError").textContent = "ファイルにできませんでした: " + ((e && e.message) || e);
    }
    try { msg.scrollIntoView({ block: "nearest" }); } catch (e) { /* 何もしない */ }
  }

  // 📥 取り込む: 選んだ HTML ファイルを、新しい作品として足す（遊ぶ作品にもする）。ファイルはこの端末で読むだけで、どこへも送らない。
  // 取り込んだゲームも、ほかの作品と同じ sandbox の枠（allow-same-origin なし）で動くので、API キーやほかの作品には触れない。
  // AI に頼んでいないので、作り変えの回数（🔨）と予算（💰）には数えない。
  $("importBtn").addEventListener("click", () => { $("importFile").value = ""; $("importFile").click(); });
  $("importFile").addEventListener("change", async () => {
    const f = $("importFile").files && $("importFile").files[0];
    $("importFile").value = "";
    if (!f) return;
    const msg = $("ioMsg");
    msg.textContent = "";
    $("ioError").textContent = "";
    try {
      // 字にする前に大きさを見る（UTF-8 は 1 字が 3 バイトまで。大きなファイルを丸ごと読まない）
      if (f.size > C.MAX_HTML * 3) throw new Error("ファイルが大きすぎます（2 MB まで）");
      const got = C.importCheck(await f.text(), f.name);
      if (!confirm(IMPORT_ASK(got.title, "ファイル"))) { msg.textContent = "やめました"; return; }
      const r = await addImported(got, "ファイルから取り込んだ作品（" + String(f.name || "").slice(0, 80) + "）");
      msg.textContent = "✅ 作品 " + r.v.n + " として足しました。「▶ 遊ぶ」で遊べます";
      if (r.saveErr) $("ioError").textContent = "⚠️ この端末に保存できませんでした（開いている間だけ遊べます）: " + String((r.saveErr && r.saveErr.message) || r.saveErr);
    } catch (e) {
      $("ioError").textContent = "取り込めませんでした: " + ((e && e.message) || e);
    }
  });
  const IMPORT_ASK = (title, what) => "「" + title + "」を作品に足しますか？\n\n知っている人からもらった" + what + "だけを取り込んでください。ゲームの中で API キーやパスワードを聞かれても、入れないでください。";

  // 取り込んだ作品を足す（ファイルから #125・コードから #157 の共通）。足した作品を遊ぶ作品にする。
  async function addImported(got, note) {
    if (busy) throw new Error("AI が作っている間は取り込めません。できあがってから、もう一度やってください");
    const v = C.makeVersion(C.nextN(versions), {
      at: new Date().toISOString(), model: "", mode: "import", from: null,
      instruction: "📥 " + got.title, note: note, html: got.html
    });
    versions.push(v);
    // この端末に保存できなくても（容量など）、開いている間は遊べる（AI が作ったときと同じ。#82）
    let saveErr = null;
    try { await putVersion(v); } catch (e) { saveErr = e; }
    try { await setCurrent(v.n); } catch (e) { saveErr = saveErr || e; }
    fillHistory();
    return { v, saveErr };
  }

  // ---- コードで直接送る・受け取る（#157） ----
  // 送る側は 8 字のコードを出して待ち、受ける側がそのコードを入れると、端末どうしが WebRTC のデータの通り道でつながって作品の HTML が届く。
  // つなぎ方の情報（SDP・候補）の受け渡しだけ、登録の要らない無料の中継（PeerJS の公開サーバー。core.js の P2P_HOST）に WebSocket で頼む。
  // 中継に渡るのは、中継の上での名前（コードを含む）とつなぎ方の情報だけで、作品の中身・指示・API キーは渡らない。
  // 作品の中身は端末どうしで直接届く（つながらない回線の組み合わせでは、PeerJS の公開の TURN が暗号のまま中継する）。
  // 受けた作品は、ファイルの「📥 取り込む」と同じ確かめ（importCheck と確かめの窓）を通してから足す。
  let p2p = null;   // いま開いている 1 つ
  const rand = (buf) => crypto.getRandomValues(buf);

  function p2pStop() {
    const s = p2p;
    p2p = null;
    if (!s) return;
    s.closed = true;
    for (const t of s.timers) { clearTimeout(t); clearInterval(t); }
    try { if (s.dc) s.dc.close(); } catch (e) { /* 何もしない */ }
    try { if (s.pc) s.pc.close(); } catch (e) { /* 何もしない */ }
    try { if (s.ws) s.ws.close(); } catch (e) { /* 何もしない */ }
  }
  function p2pFail(s, ui, e) {
    if (!s || s.closed || p2p !== s) return;
    ui.status.textContent = "";
    ui.err.textContent = "⚠️ " + ((e && e.message) || e);
    ui.close.textContent = "閉じる";
    p2pStop();
  }
  function p2pPanel(title) {
    const box = $("p2pBox");
    box.textContent = "";
    box.hidden = false;
    box.appendChild(el("b", "p2pTitle", title));
    const body = el("div", "p2pBody");
    const status = el("p", "note p2pStatus");
    status.setAttribute("aria-live", "polite");
    const bar = el("progress", "p2pBar");
    bar.max = 100;
    bar.value = 0;
    bar.hidden = true;
    const err = el("p", "error");
    err.setAttribute("role", "alert");
    const close = el("button", "", "✖ やめる");
    close.type = "button";
    close.addEventListener("click", () => { p2pStop(); box.hidden = true; box.textContent = ""; });
    box.appendChild(body);
    box.appendChild(status);
    box.appendChild(bar);
    box.appendChild(err);
    box.appendChild(close);
    try { box.scrollIntoView({ block: "nearest" }); } catch (e) { /* 何もしない */ }
    const progress = (pct) => { bar.hidden = false; bar.value = Math.max(0, Math.min(100, pct)); };
    return { body, status, err, close, progress };
  }
  // 📤 送る: 送り方を選ぶ（#157 の返事。前は「📤 送る」と「📡 コードで送る」の 2 つのボタンだった）
  function openShare(v) {
    p2pStop();
    const ui = p2pPanel("📤 作品 " + v.n + " を送る");
    ui.close.textContent = "閉じる";
    const pick = (label, hint, fn) => {
      const b = el("button", "p2pPick", label);
      b.type = "button";
      b.addEventListener("click", fn);
      ui.body.appendChild(b);
      ui.body.appendChild(el("p", "note", hint));
    };
    pick("📡 コード・QR コードで直接送る", "相手の端末で QR コードを読むか、8 字のコードを入れてもらうと届きます。離れた相手にはリンクを送れます", () => p2pSend(v));
    pick("📄 ファイルにする", "1 枚の HTML ファイルにして、メール・AirDrop などで渡します（開くだけで遊べます）", () => {
      $("p2pBox").hidden = true;
      $("p2pBox").textContent = "";
      exportVersion(v);
    });
  }
  // 受け取りのリンク（送る側の QR コード）。このページの住所 ＋ #get=<コード>。file:// では作らない
  function p2pLink(code) {
    if (!/^https?:$/.test(location.protocol)) return "";
    return location.origin + location.pathname + "#get=" + code;
  }
  function p2pReady(ui) {
    if (typeof RTCPeerConnection === "undefined" || typeof WebSocket === "undefined" || !window.crypto || !crypto.getRandomValues) {
      ui.err.textContent = "⚠️ この端末のブラウザでは使えません。「📤 送る」でファイルを渡してください";
      ui.close.textContent = "閉じる";
      return false;
    }
    return true;
  }
  // 中継につなぐ。届いた知らせは 1 つずつ順に onMsg へ渡す（答えを置く前に候補が届いても、順に足せるように）
  function p2pSession(myId, ui, onMsg) {
    const s = { ws: null, pc: null, dc: null, timers: [], closed: false, linked: false, finished: false, peer: "", chain: Promise.resolve() };
    p2p = s;
    const ws = new WebSocket(C.p2pSocketUrl(myId, C.p2pCode(rand)));
    s.ws = ws;
    s.send = (type, dst, payload) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type, dst, payload })); };
    ws.onopen = () => { s.timers.push(setInterval(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: "HEARTBEAT" })); }, 5000)); };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || typeof m !== "object") return;
      s.chain = s.chain.then(() => (s.closed ? null : onMsg(m))).catch((e) => p2pFail(s, ui, e));
    };
    ws.onclose = () => { if (!s.closed && !s.linked && !s.finished) p2pFail(s, ui, new Error("中継のサーバーにつながりませんでした（通信が無いか、中継が混んでいる・止まっている見込み）。「📤 送る」でファイルを渡すこともできます")); };
    return s;
  }
  function p2pServerError(m) {
    if (m.type === "ID-TAKEN") return new Error("コードがほかとぶつかりました。もう一度やり直してください");
    const why = m.payload && m.payload.msg ? String(m.payload.msg).slice(0, 120) : "";
    return new Error("中継のサーバーに断られました" + (why ? "（" + why + "）" : ""));
  }
  function p2pPc(s, ui) {
    const pc = new RTCPeerConnection({ iceServers: C.P2P_ICE });
    s.pc = pc;
    pc.onicecandidate = (e) => { if (e.candidate && s.peer) s.send("CANDIDATE", s.peer, { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && !s.finished) p2pFail(s, ui, new Error("端末どうしがつながりませんでした（回線の組み合わせによっては、つながらないことがあります）。「📤 送る」でファイルを渡してください"));
    };
    return pc;
  }
  const descOf = (pc) => ({ type: pc.localDescription.type, sdp: pc.localDescription.sdp });
  async function p2pCandidate(s, m) {
    if (s.pc && m.src === s.peer && m.payload && m.payload.candidate) {
      try { await s.pc.addIceCandidate(m.payload.candidate); } catch (e) { /* 使えない候補は飛ばす */ }
    }
  }

  // 送る側: コードを出して待ち、先に来た 1 人にだけ送る
  function p2pSend(v) {
    p2pStop();
    const ui = p2pPanel("📡 作品 " + v.n + " をコードで送る");
    if (!p2pReady(ui)) return;
    let packets;
    try { packets = C.p2pPackets(v.html, C.htmlTitle(v.html) || C.versionLabel(v)); }
    catch (e) { ui.err.textContent = "⚠️ " + e.message; ui.close.textContent = "閉じる"; return; }
    const code = C.p2pCode(rand);
    ui.status.textContent = "中継のサーバーにつないでいます…";
    const s = p2pSession(C.p2pPeerId(code, "send"), ui, async (m) => {
      if (m.type === "OPEN") {
        ui.body.textContent = "";
        const link = p2pLink(code);
        // QR コード（#157 の返事の UI の直し）: 相手がカメラで読むと、ゲーム工房が開いてそのまま受け取りが始まる
        if (link && window.CL_QR) {
          const qr = el("div", "p2pQr");
          try { qr.innerHTML = window.CL_QR.svg(window.CL_QR.encode(link, "M")); ui.body.appendChild(qr); } catch (e) { /* 出せなければコードだけ */ }
        }
        const big = el("p", "p2pCode", code.slice(0, 4) + " " + code.slice(4));
        big.setAttribute("aria-label", "コード " + code.split("").join(" "));
        ui.body.appendChild(big);
        const row = el("div", "row");
        const copy = el("button", "", "📋 コードをコピー");
        copy.type = "button";
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(code); copy.textContent = "✅ コピーしました"; } catch (e) { copy.textContent = "コピーできませんでした"; }
        });
        row.appendChild(copy);
        if (link) {
          // 離れた相手へは、受け取りのリンクを共有の画面（LINE・メールなど）で送る。送るのは人。中身は住所とコードだけ
          const share = el("button", "", "🔗 リンクを送る");
          share.type = "button";
          share.addEventListener("click", async () => {
            try {
              if (navigator.share) { await navigator.share({ title: "ゲーム工房の作品", text: "ゲーム工房の作品を受け取ってね（10 分のあいだ）", url: link }); return; }
              await navigator.clipboard.writeText(link);
              share.textContent = "✅ リンクをコピーしました";
            } catch (e) { if (!(e && e.name === "AbortError")) share.textContent = "送れませんでした"; }
          });
          row.appendChild(share);
        }
        ui.body.appendChild(row);
        ui.status.textContent = (link ? "相手のカメラで QR コードを読んでもらうか、" : "") + "相手の さくひん の「📡 コードで受け取る」に、このコードを入れてもらってください。この画面を開いたまま待ちます（10 分まで）";
        s.timers.push(setTimeout(() => p2pFail(s, ui, new Error("10 分たったので、待つのをやめました")), C.P2P_WAIT_MS));
        return;
      }
      if (m.type === "ID-TAKEN" || m.type === "ERROR") throw p2pServerError(m);
      if (m.type === "OFFER") {
        const from = String(m.src || "");
        if (s.peer || from.indexOf(C.P2P_PREFIX + "r-") !== 0 || !m.payload || !m.payload.sdp) return;   // 先に来た 1 人だけ
        s.peer = from;
        const pc = p2pPc(s, ui);
        pc.ondatachannel = (e) => {
          const dc = e.channel;
          s.dc = dc;
          dc.onmessage = (ev) => {
            if (ev.data === JSON.stringify({ t: "ok" }) && !s.finished) {
              s.finished = true;
              bumpStat(v.n, "gets");
              ui.status.textContent = "✅ 届きました。相手の 👍 ありがとう を少し待ちます（閉じてもかまいません）";
              ui.close.textContent = "閉じる";
              try { s.ws.close(); } catch (e) { /* もう中継は要らない */ }
              // 👍 ありがとう（#157 の返事「2 はおすすめ」）: 届いたあと 100 秒まで、つないだまま待つ
              s.timers.push(setTimeout(() => { if (p2p === s) p2pStop(); }, 100000));
            } else if (ev.data === JSON.stringify({ t: "like" }) && s.finished && !s.liked) {
              s.liked = true;
              bumpStat(v.n, "likes");
              ui.status.textContent = "👍 ありがとう が届きました！";
              s.timers.push(setTimeout(() => { if (p2p === s) p2pStop(); }, 1500));
            }
          };
          dc.onopen = () => { p2pPump(s, dc, packets, ui).catch((e) => p2pFail(s, ui, e)); };
        };
        await pc.setRemoteDescription(m.payload.sdp);
        await pc.setLocalDescription(await pc.createAnswer());
        s.send("ANSWER", s.peer, { sdp: descOf(pc) });
        ui.status.textContent = "相手が見つかりました。つないでいます…";
        return;
      }
      if (m.type === "CANDIDATE") return p2pCandidate(s, m);
      if ((m.type === "LEAVE" || m.type === "EXPIRE") && s.peer && m.src === s.peer && !s.finished) throw new Error("相手との通信が切れました");
    });
  }
  // 中身を切って順に送る。送り待ちがたまったら減るまで待つ
  async function p2pPump(s, dc, packets, ui) {
    s.linked = true;
    dc.bufferedAmountLowThreshold = 256 * 1024;
    for (let i = 0; i < packets.length; i++) {
      if (s.closed) return;
      if (dc.bufferedAmount > 1024 * 1024) await new Promise((ok) => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; ok(); }; });
      dc.send(packets[i]);
      const pct = Math.round((100 * (i + 1)) / packets.length);
      ui.status.textContent = "送っています… " + pct + "%";
      ui.progress(pct);
    }
    ui.status.textContent = "送りました。相手の受け取りを待っています…";
  }

  // 受ける側: コードを入れて、送る側を呼ぶ
  // prefill: リンク（#get=<コード>）から開いたときのコード。正しければ、すぐ受け取りを始める
  function p2pRecv(prefill) {
    p2pStop();
    const ui = p2pPanel("📡 コードで受け取る");
    if (!p2pReady(ui)) return;
    const inp = el("input", "p2pInput");
    inp.type = "text";
    inp.maxLength = 16;
    inp.autocomplete = "off";
    inp.setAttribute("autocapitalize", "off");
    inp.spellcheck = false;
    inp.placeholder = "8 字のコード";
    inp.setAttribute("aria-label", "相手の端末に出たコード（8 字）");
    const go = el("button", "", "受け取る");
    go.type = "button";
    const row = el("div", "row");
    row.appendChild(inp);
    row.appendChild(go);
    ui.body.appendChild(row);
    ui.status.textContent = "送る人の作品の「📤 送る」→「📡 コード・QR コードで直接送る」で出たコードを入れてください（QR コードはカメラで読めば、ここに来なくても受け取れます）";
    const start = () => {
      const code = C.p2pNormCode(inp.value);
      ui.err.textContent = "";
      if (!code) { ui.err.textContent = "コードは英字と数字の 8 字です（空白はあってもかまいません）"; return; }
      inp.disabled = true;
      go.disabled = true;
      p2pFetch(code, ui);
    };
    go.addEventListener("click", start);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") start(); });
    // 8 字がそろったら、押さなくても始める
    inp.addEventListener("input", () => { if (!inp.disabled && C.p2pNormCode(inp.value)) start(); });
    if (typeof prefill === "string" && C.p2pNormCode(prefill)) { inp.value = C.p2pNormCode(prefill); start(); return; }
    try { inp.focus(); } catch (e) { /* 何もしない */ }
  }
  function p2pFetch(code, ui) {
    ui.status.textContent = "中継のサーバーにつないでいます…";
    let st = null;
    const s = p2pSession(C.p2pPeerId(C.p2pCode(rand), "recv"), ui, async (m) => {
      if (m.type === "OPEN") {
        s.peer = C.p2pPeerId(code, "send");
        const pc = p2pPc(s, ui);
        const dc = pc.createDataChannel("game", { ordered: true });
        s.dc = dc;
        dc.onopen = () => { s.linked = true; ui.status.textContent = "つながりました。受け取っています…"; };
        dc.onmessage = (ev) => {
          if (s.finished) return;
          try {
            st = C.p2pTake(st, ev.data);
            if (st.head) {
              const pct = Math.round((100 * st.got) / st.head.len);
              ui.status.textContent = "受け取っています… " + pct + "%";
              ui.progress(pct);
            }
            if (st.done) p2pGot(s, ui, st);
          } catch (e) { p2pFail(s, ui, e); }
        };
        await pc.setLocalDescription(await pc.createOffer());
        s.send("OFFER", s.peer, { sdp: descOf(pc), type: "data" });
        ui.status.textContent = "送る側を探しています…";
        s.timers.push(setTimeout(() => { if (!s.linked) p2pFail(s, ui, new Error("つながりませんでした。コードが合っているか、送る側の画面がまだ開いているかを確かめてください")); }, 45000));
        return;
      }
      if (m.type === "ID-TAKEN" || m.type === "ERROR") throw p2pServerError(m);
      if (m.type === "ANSWER" && s.pc && m.src === s.peer && m.payload && m.payload.sdp) {
        await s.pc.setRemoteDescription(m.payload.sdp);
        ui.status.textContent = "送る側が見つかりました。つないでいます…";
        return;
      }
      if (m.type === "CANDIDATE") return p2pCandidate(s, m);
      if (m.type === "EXPIRE" && m.src === s.peer && !s.linked) throw new Error("送る側が見つかりません。コードが合っているか、送る側の画面がまだ開いているかを確かめてください");
      if (m.type === "LEAVE" && m.src === s.peer && !s.finished) throw new Error("送る側との通信が切れました");
    });
  }
  async function p2pGot(s, ui, st) {
    s.finished = true;
    try { s.dc.send(JSON.stringify({ t: "ok" })); } catch (e) { /* 何もしない */ }
    try { s.ws.close(); } catch (e) { /* もう中継は要らない */ }
    // 👍 ありがとう を送れるように、90 秒まではつないだままにする（#157 の返事「2 はおすすめ」）
    s.timers.push(setTimeout(() => { if (p2p === s) p2pStop(); }, 90000));
    ui.close.textContent = "閉じる";
    try {
      const got = C.importCheck(st.html, st.title || "コードで受け取った作品");
      if (!confirm(IMPORT_ASK(got.title, "作品"))) { ui.status.textContent = "やめました（作品には足していません）"; if (p2p === s) p2pStop(); return; }
      const r = await addImported(got, "コードで直接受け取った作品");
      ui.status.textContent = "✅ 作品 " + r.v.n + " として足しました。「▶ 遊ぶ」で遊べます";
      if (r.saveErr) ui.err.textContent = "⚠️ この端末に保存できませんでした（開いている間だけ遊べます）: " + String((r.saveErr && r.saveErr.message) || r.saveErr);
      ui.body.appendChild(likeButton(() => {
        if (p2p !== s || !s.dc || s.dc.readyState !== "open") return false;
        s.dc.send(JSON.stringify({ t: "like" }));
        s.timers.push(setTimeout(() => { if (p2p === s) p2pStop(); }, 1500));
        return true;
      }));
    } catch (e) {
      ui.status.textContent = "";
      ui.err.textContent = "取り込めませんでした: " + ((e && e.message) || e);
      if (p2p === s) p2pStop();
    }
  }
  // 👍 ありがとう のボタン（コードで受け取ったとき・広場で受け取ったとき）。send が false を返したら、もう届けられない
  function likeButton(send) {
    const b = el("button", "likeBtn", "👍 ありがとう を送る");
    b.type = "button";
    b.title = "作った人に「ありがとう」を届ける（作品に 👍 の数が付く）";
    b.addEventListener("click", () => {
      let ok = false;
      try { ok = send(); } catch (e) { ok = false; }
      b.disabled = true;
      b.textContent = ok ? "👍 送りました" : "相手との通信が切れていて送れませんでした";
    });
    return b;
  }
  async function bumpStat(n, key) {
    if (!Number.isInteger(n) || n <= 0) return;
    shareStats = C.bumpStats(shareStats, n, key);
    try { await kvPut("shareStats", shareStats); } catch (e) { /* 保存できなくても数は開いている間だけ残る */ }
    if (shownTab === "history") fillHistory();
    plazaShelfChanged();   // 広場にいれば、棚の 👍 と数を配り直す
  }
  async function toggleShelf(n) {
    const on = shelf.indexOf(n) >= 0;
    if (!on && shelf.length >= C.PLAZA_SHELF_MAX) { $("ioError").textContent = "棚に置けるのは " + C.PLAZA_SHELF_MAX + " 作品までです"; return; }
    if (!on && (await kvGet("plazaOk")) !== PLAZA_OK && !confirm(PLAZA_ASK)) return;
    if (!on) await kvPut("plazaOk", PLAZA_OK).catch(() => {});
    shelf = on ? shelf.filter((x) => x !== n) : shelf.concat([n]);
    try { await kvPut("shelf", shelf); } catch (e) { /* 開いている間だけ */ }
    $("ioError").textContent = "";
    $("ioMsg").textContent = on ? "🏪 作品 " + n + " を棚から下げました" : "🏪 作品 " + n + " を棚に置きました。🌐 広場に入っている間、誰でも受け取れます";
    fillHistory();
    plazaShelfChanged();
  }

  // ---- 🌐 広場（#157 の返事「1 は B」。core.js の「広場」の決まり） ----
  // ゲーム工房を開いている誰でも入れる。作品を置いておくサーバーは無く、いま広場にいる人の棚の作品だけが見える。
  // 中継（PeerJS の公開サーバー）で決まった名前を先に取った端末がまとめ役になり、ほかの端末はまとめ役と WebRTC でつながる。
  // まとめ役は、棚の一覧（人気の順）を配り、受け取りの頼み・作品の中身・👍 を宛先へ回す（作品の中身はまとめ役の端末を通る）。
  // 届いた作品は、ファイルの取り込みと同じ確かめ（importCheck と確かめの窓）を通してから足す。
  const PLAZA_ASK = "🌐 広場について\n\n広場では、ゲーム工房を開いている知らない人と作品をやり取りします。\n・棚に置いた作品は、広場にいる誰でも受け取れます（作品の中身は、まとめ役の人の端末も通ります）。\n・端末どうしが直接つながらないときは、作品の中身が、つなぎ役の中継のサーバー（PeerJS の公開サーバー）も通ります（サーバーの上では読める形です）。\n・受け取った作品は、遊べば中身が分かるので、人に見られて困るものは置かないでください。\n・知らない人の作品で、API キーやパスワードを聞かれても入れないでください。\n・👍 や受け取られた数は、ごまかせるので目安です。\n\n使いますか？";
  // 確かめの窓の版。文を変えたら上げる（前の文で「はい」と答えた人にも、もう一度出す）。2＝中継のサーバーも通ることを足した（#165 の返事「B」）
  const PLAZA_OK = 2;
  let plaza = null;

  function relaySocket(id, onMsg, onClose) {
    const r = { ws: new WebSocket(C.p2pSocketUrl(id, C.p2pCode(rand))), chain: Promise.resolve(), timer: 0, closed: false, opened: false };
    r.send = (type, dst, payload) => { if (r.ws.readyState === 1) r.ws.send(JSON.stringify({ type, dst, payload })); };
    r.ws.onopen = () => { r.opened = true; r.timer = setInterval(() => { if (r.ws.readyState === 1) r.ws.send(JSON.stringify({ type: "HEARTBEAT" })); }, 5000); };
    r.ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (!m || typeof m !== "object") return;
      r.chain = r.chain.then(() => (r.closed ? null : onMsg(m))).catch((e) => plazaLost((e && e.message) || String(e)));
    };
    r.ws.onclose = () => { clearInterval(r.timer); if (!r.closed) { r.closed = true; onClose(); } };
    r.close = () => { r.closed = true; clearInterval(r.timer); try { r.ws.close(); } catch (e) { /* 何もしない */ } };
    return r;
  }
  function closeLink(l) {
    if (!l) return;
    try { if (l.dc) l.dc.close(); } catch (e) { /* 何もしない */ }
    try { if (l.pc) l.pc.close(); } catch (e) { /* 何もしない */ }
  }
  function plazaReset(P) {
    for (const t of P.timers) { clearTimeout(t); clearInterval(t); }
    P.timers = [];
    P.castTimer = 0;
    if (P.ws) P.ws.close();
    P.ws = null;
    closeLink(P.hubLink);
    P.hubLink = null;
    for (const l of P.links.values()) closeLink(l);
    P.links.clear();
    P.shelves.clear();
    P.hub = false;
    P.recv.clear();
    P.relayChain = Promise.resolve();
  }
  function plazaClose() {
    const P = plaza;
    plaza = null;
    if (P) { P.closed = true; plazaReset(P); }
    const box = $("plazaBox");
    box.hidden = true;
    box.textContent = "";
  }
  function plazaLost(why) {
    const P = plaza;
    if (!P || P.closed) return;
    plazaReset(P);
    P.closed = true;
    plaza = null;
    P.ui.status.textContent = "";
    P.ui.err.textContent = "⚠️ " + why + "。もう一度「🌐 広場」を押してください";
    P.ui.list.textContent = "";
    P.ui.leave.textContent = "閉じる";
  }
  function plazaPc(P, peer, r) {
    const pc = new RTCPeerConnection({ iceServers: C.P2P_ICE });
    // 見つかった通り道の種類を数える（#165 の返事。つながらなかったときに、TURN に届いているかを画面に出す）
    pc.kinds = { host: 0, srflx: 0, relay: 0 };
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      const k = C.iceKind(e.candidate);
      if (k) pc.kinds[k]++;
      r.send("CANDIDATE", peer, { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "failed" || plaza !== P) return;
      // もう別のつなぎ方（中継のサーバー経由）に替わった相手の、古い通り道の知らせは読み飛ばす
      if (P.hub) { const l = P.links.get(peer); if (l && l.pc === pc) hubDrop(peer); return; }
      if (!P.hubLink || P.hubLink.pc !== pc) return;
      if (P.hubLink.opened) plazaRejoin("left");
      else plazaViaRelay(P, r);
    };
    return pc;
  }
  // ---- 中継のサーバー経由（#165 の返事「B」。core.js の「まとめ役に直接つながらないときは」） ----
  // 中継のサーバーへ 1 つ送る。続けて送るときは間をあけ、送り待ちがたまっていれば減るまで待つ。送れたら true
  function relaySend(P, dst, raw) {
    const r = P.ws;
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const job = P.relayChain.then(async () => {
      for (let i = 0; i < 100 && plaza === P && P.ws === r && r && r.ws.readyState === 1 && r.ws.bufferedAmount > 256 * 1024; i++) await wait(100);
      if (plaza !== P || P.ws !== r || !r || r.ws.readyState !== 1) return false;
      r.send("CANDIDATE", dst, C.plazaRelayWrap(raw));
      await wait(C.PLAZA_RELAY_GAP_MS);
      return true;
    });
    P.relayChain = job.catch(() => false);
    return job;
  }
  // 広場の人: まとめ役に直接つながらなかったので、中継のサーバー経由でつなぐ。返事が無ければ（前の版のまとめ役・止まっているまとめ役）、別の入り口へ
  function plazaViaRelay(P, r) {
    if (plaza !== P || P.closed || P.ws !== r || (P.hubLink && P.hubLink.relay)) return;
    const old = P.hubLink;
    if (old && old.pc && old.pc.kinds) P.ice = "（" + C.iceSummary(old.pc.kinds) + "）";
    const link = { pc: null, dc: null, opened: false, relay: true, seen: 0 };
    P.hubLink = link;
    closeLink(old);
    if (r.ws.readyState !== 1) { plazaRejoin("relay"); return; }
    r.send("CANDIDATE", P.hubId, C.plazaRelayWrap(C.PLAZA_RELAY_HI));
    P.ui.status.textContent = "まとめ役に直接つながらないので、中継のサーバー経由でつないでいます…";
    P.timers.push(setTimeout(() => { if (plaza === P && P.hubLink === link && !link.opened) plazaRejoin("reach"); }, C.PLAZA_RELAY_WAIT_MS));
    P.timers.push(setInterval(() => {
      if (plaza !== P || P.hubLink !== link || !link.opened) return;
      if (Date.now() - link.seen > C.PLAZA_RELAY_DEAD_MS) { plazaRejoin("left"); return; }
      r.send("CANDIDATE", P.hubId, C.plazaRelayWrap(C.PLAZA_RELAY_HI));
    }, C.PLAZA_RELAY_PING_MS));
  }
  // 広場の人: 中継のサーバー経由で、まとめ役から届いた
  function plazaRelayIn(P, payload) {
    const link = P.hubLink;
    const raw = C.plazaRelayRead(payload);
    if (!raw || !link || !link.relay) return;
    link.seen = Date.now();
    if (raw === C.PLAZA_RELAY_HI) {
      if (link.opened) return;
      link.opened = true;
      P.tries = 0;
      P.fails[P.slot] = 0;
      P.noDirect[P.slot] = true;   // 次に入り直すときは、直接を待たずに中継のサーバー経由でつなぐ
      P.ui.status.textContent = "広場に入りました（まとめ役に直接つながらなかったので、中継のサーバー経由です。作品の受け渡しは少し遅くなります）";
      plazaShelfChanged();
      return;
    }
    if (link.opened) plazaFromHub(raw);
  }
  // まとめ役: 中継のサーバー経由で、広場の人から届いた
  function hubRelayIn(P, from, payload) {
    const raw = C.plazaRelayRead(payload);
    if (!raw || from.indexOf(C.P2P_PREFIX + "p-") !== 0) return;
    let l = P.links.get(from);
    if (raw === C.PLAZA_RELAY_HI) {
      if (!l || !l.relay) {
        if (l && l.dc && l.dc.readyState === "open") return;   // 直接つながっている人は、そのまま
        if (!l && P.links.size >= C.PLAZA_MAX) return;
        const link = { pc: null, dc: null, relay: true, seen: Date.now() };
        P.links.set(from, link);
        closeLink(l);
        l = link;
        hubBroadcast();
      }
      l.seen = Date.now();
      P.ws.send("CANDIDATE", from, C.plazaRelayWrap(C.PLAZA_RELAY_HI));
      return;
    }
    if (l && l.relay) { l.seen = Date.now(); hubHandle(from, raw); }
  }

  async function plazaOpen() {
    if (plaza) return;
    if ((await kvGet("plazaOk")) !== PLAZA_OK && !confirm(PLAZA_ASK)) return;
    await kvPut("plazaOk", PLAZA_OK).catch(() => {});
    const box = $("plazaBox");
    box.textContent = "";
    box.hidden = false;
    box.appendChild(el("b", "p2pTitle", "🌐 広場"));
    const status = el("p", "note p2pStatus");
    status.setAttribute("aria-live", "polite");
    const err = el("p", "error");
    err.setAttribute("role", "alert");
    const hint = el("p", "note", "");
    const list = el("ol", "plazaList");
    const leave = el("button", "", "🚪 広場を出る");
    leave.type = "button";
    leave.addEventListener("click", plazaClose);
    box.appendChild(status);
    box.appendChild(hint);
    box.appendChild(list);
    box.appendChild(err);
    box.appendChild(leave);
    try { box.scrollIntoView({ block: "nearest" }); } catch (e) { /* 何もしない */ }
    if (typeof RTCPeerConnection === "undefined" || typeof WebSocket === "undefined" || !window.crypto || !crypto.getRandomValues) {
      err.textContent = "⚠️ この端末のブラウザでは使えません";
      leave.textContent = "閉じる";
      return;
    }
    plaza = {
      me: "", hub: false, ws: null, hubLink: null, links: new Map(), shelves: new Map(), cat: [], people: 0,
      recv: new Map(), got: new Set(), liked: new Set(), gave: new Set(), thanked: new Set(), sendChain: Promise.resolve(),
      timers: [], closed: false, tries: 0, slot: 0, hubId: C.PLAZA_HUB_ID, fails: C.PLAZA_HUB_IDS.map(() => 0), noDirect: C.PLAZA_HUB_IDS.map(() => false), relayChain: Promise.resolve(), why: "", ui: { status, err, hint, list, leave }
    };
    plazaHint();
    plazaJoin();
  }
  function plazaHint() {
    if (!plaza) return;
    plaza.ui.hint.textContent = shelf.length
      ? "🏪 あなたの棚：" + shelf.length + " 作品（さくひん の各作品の「🏪 棚に置く」「🏪 棚から下げる」で変えられます）"
      : "🏪 あなたの棚は空です。さくひん の作品の「🏪 棚に置く」で、広場の人に作品を渡せます";
  }
  // まず まとめ役の名前で入ってみる。もう使われていたら（ID-TAKEN）、まとめ役がいるので、自分の名前で入ってつなぐ。
  // まとめ役の名前は 3 つあり、つなげなかった名前は避ける（#165。止まった・つながらないまとめ役 1 人で、広場の全員が入れなくならないように）
  function plazaJoin() {
    const P = plaza;
    if (!P || P.closed) return;
    P.slot = C.plazaNextSlot(P.fails);
    P.hubId = C.PLAZA_HUB_IDS[P.slot];
    P.ui.status.textContent = "広場を探しています…" + (P.slot ? "（入り口 " + (P.slot + 1) + "）" : "");
    const r = relaySocket(P.hubId, async (m) => {
      if (plaza !== P) return;
      if (m.type === "OPEN") {
        P.hub = true;
        P.me = P.hubId;
        P.tries = 0;
        P.ui.status.textContent = "広場に入りました（あなたが まとめ役 です。この画面を開いている間、みんなの棚の一覧を配ります）"
          + (P.slot ? "。入り口 1 のまとめ役につながらなかったので、入り口 " + (P.slot + 1) + " にいます。入り口 1 の人とは別の広場です" + (P.ice || "") : "");
        plazaShelfChanged();
        hubBroadcast();
        // 中継のサーバー経由の人は、生きている印がしばらく無ければ外す
        P.timers.push(setInterval(() => {
          if (plaza !== P || !P.hub) return;
          const now = Date.now();
          for (const [peer, l] of Array.from(P.links)) if (l.relay && now - l.seen > C.PLAZA_RELAY_DEAD_MS) hubDrop(peer);
        }, C.PLAZA_RELAY_PING_MS));
        return;
      }
      if (m.type === "ID-TAKEN") { r.close(); plazaAsMember(); return; }
      if (m.type === "ERROR") throw p2pServerError(m);
      if (P.hub) await hubSignal(m);
    }, () => {
      if (plaza !== P || P.ws !== r) return;
      // 中継に入れなかった（通信が無い・中継が混んでいる・止まっている）か、まとめ役のまま中継が切れた
      plazaRejoin(r.opened && P.hub ? "left" : "relay");
    });
    P.ws = r;
  }
  function plazaAsMember() {
    const P = plaza;
    if (!P || P.closed || (P.ws && P.ws.member)) return;
    P.hub = false;
    P.me = C.plazaMemberId(C.p2pCode(rand));
    const r = relaySocket(P.me, async (m) => {
      if (plaza !== P) return;
      if (m.type === "OPEN") {
        const hubId = P.hubId;
        // この入り口で前に直接つながらなかったときは、待たずに中継のサーバー経由でつなぐ（#165 の返事「B」）
        if (P.noDirect[P.slot]) { plazaViaRelay(P, r); return; }
        const pc = plazaPc(P, hubId, r);
        const dc = pc.createDataChannel("plaza", { ordered: true });
        const link = { pc, dc, opened: false };
        P.hubLink = link;
        dc.onopen = () => {
          if (plaza !== P) return;
          link.opened = true;
          P.tries = 0;
          P.fails[P.slot] = 0;
          P.ui.status.textContent = "広場に入りました";
          plazaShelfChanged();
        };
        dc.onmessage = (ev) => plazaFromHub(ev.data);
        dc.onclose = () => {
          if (plaza !== P || P.hubLink !== link) return;
          if (link.opened) plazaRejoin("left");
          else plazaViaRelay(P, r);
        };
        await pc.setLocalDescription(await pc.createOffer());
        r.send("OFFER", hubId, { sdp: descOf(pc) });
        P.ui.status.textContent = "まとめ役につないでいます…";
        // つながる組み合わせなら数秒で開く。開かなければ、同じまとめ役に中継のサーバー経由でつなぐ（#165 の返事「B」。前は別の入り口へ移っていた）
        P.timers.push(setTimeout(() => { if (plaza === P && P.hubLink === link && !link.opened) plazaViaRelay(P, r); }, C.PLAZA_DIRECT_WAIT_MS));
        return;
      }
      if (m.src !== P.hubId) { if (m.type === "ERROR" || m.type === "ID-TAKEN") throw p2pServerError(m); return; }
      const viaRelay = !!(P.hubLink && P.hubLink.relay);
      if (m.type === "CANDIDATE" && m.payload && m.payload.plz !== undefined) { if (viaRelay) plazaRelayIn(P, m.payload); return; }
      if (m.type === "ANSWER" && P.hubLink && P.hubLink.pc && m.payload && m.payload.sdp) { await P.hubLink.pc.setRemoteDescription(m.payload.sdp); return; }
      if (m.type === "CANDIDATE" && P.hubLink && P.hubLink.pc && m.payload && m.payload.candidate) { try { await P.hubLink.pc.addIceCandidate(m.payload.candidate); } catch (e) { /* 飛ばす */ } return; }
      // まとめ役が抜けた（中継のサーバー経由のときは、つながったあとでも、届け先がいないと知らされる）
      if ((m.type === "EXPIRE" || m.type === "LEAVE") && (viaRelay || !(P.hubLink && P.hubLink.opened))) plazaRejoin("left");
    }, () => {
      // まとめ役と直接つながったあとは、中継が切れてもかまわない。中継のサーバー経由のときは、入り直す
      if (plaza !== P || P.ws !== r) return;
      if (P.hubLink && P.hubLink.relay && P.hubLink.opened) plazaRejoin("left");
      else if (!(P.hubLink && P.hubLink.opened)) plazaRejoin(r.opened ? "reach" : "relay");
    });
    r.member = true;
    P.ws = r;
  }
  // まとめ役が抜けた・つながらない: みんなを外して、少し待ってから入り直す（誰か 1 人がまとめ役を引き継ぐ）。
  // why: "left"＝まとめ役が抜けた・中継が切れた、"reach"＝まとめ役はいるのに端末どうしがつながらなかった（その名前を避ける）、"relay"＝中継に入れなかった
  function plazaRejoin(why) {
    const P = plaza;
    if (!P || P.closed) return;
    P.tries++;
    P.why = why || "left";
    if (P.why === "reach") P.fails[P.slot] = (P.fails[P.slot] || 0) + 1;
    const ice = P.why === "reach" && P.hubLink && P.hubLink.pc && P.hubLink.pc.kinds ?"（" + C.iceSummary(P.hubLink.pc.kinds) + "）" : "";
    if (ice) P.ice = ice;
    plazaReset(P);
    plazaRender();
    if (P.tries > 8) {
      plazaLost(P.why === "relay"
        ? "広場の中継のサーバーにつながりませんでした（通信が無いか、中継が混んでいる・止まっている見込み。少し時間をおいてから）"
        : "まとめ役の端末につながりませんでした（直接でも、中継のサーバー経由でも返事がありませんでした。まとめ役の端末が止まっているか、前の版のままの見込み。Wi-Fi とモバイル回線を切り替えると、つながることがあります）" + (P.ice || ""));
      return;
    }
    P.ui.status.textContent = (P.why === "relay" ? "中継のサーバーにつながりませんでした" : P.why === "reach" ? "まとめ役につながらなかったので、別の入り口を試します" + ice : "まとめ役が抜けました")
      + "。入り直しています…（" + P.tries + " 回目）";
    P.timers.push(setTimeout(() => { if (plaza === P && !P.closed) plazaJoin(); }, 500 + Math.random() * 3000));
  }

  // ---- まとめ役のしごと ----
  async function hubSignal(m) {
    const P = plaza;
    const from = String(m.src || "");
    if (m.type === "OFFER") {
      if (from.indexOf(C.P2P_PREFIX + "p-") !== 0 || P.links.has(from) || P.links.size >= C.PLAZA_MAX || !m.payload || !m.payload.sdp) return;
      const pc = plazaPc(P, from, P.ws);
      const link = { pc, dc: null };
      P.links.set(from, link);
      pc.ondatachannel = (e) => {
        link.dc = e.channel;
        link.dc.onopen = () => hubBroadcast();
        link.dc.onmessage = (ev) => hubHandle(from, ev.data);
        link.dc.onclose = () => { if (P.links.get(from) === link) hubDrop(from); };
      };
      await pc.setRemoteDescription(m.payload.sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      P.ws.send("ANSWER", from, { sdp: descOf(pc) });
      P.timers.push(setTimeout(() => { if (plaza === P && P.links.get(from) === link && !(link.dc && link.dc.readyState === "open")) hubDrop(from); }, 30000));
      return;
    }
    if (m.type === "CANDIDATE" && m.payload && m.payload.plz !== undefined) { hubRelayIn(P, from, m.payload); return; }
    if (m.type === "CANDIDATE") {
      const l = P.links.get(from);
      if (l && l.pc && m.payload && m.payload.candidate) { try { await l.pc.addIceCandidate(m.payload.candidate); } catch (e) { /* 飛ばす */ } }
      return;
    }
    if (m.type === "LEAVE" || m.type === "EXPIRE") hubDrop(from);
  }
  function hubDrop(peer) {
    const P = plaza;
    if (!P || !P.hub) return;
    const l = P.links.get(peer);
    if (!l) return;
    P.links.delete(peer);
    P.shelves.delete(peer);
    closeLink(l);
    hubBroadcast();
  }
  // 宛先へ 1 つ届ける（自分あてならそのまま読む）
  function hubDeliver(peer, obj) {
    const P = plaza;
    if (!P || !P.hub) return;
    const raw = JSON.stringify(obj);
    if (peer === P.me) { plazaFromHub(raw); return; }
    const l = P.links.get(peer);
    if (l && l.relay) { relaySend(P, peer, raw); return; }   // 中継のサーバー経由の人へ
    if (l && l.dc && l.dc.readyState === "open") { try { l.dc.send(raw); } catch (e) { hubDrop(peer); } }
  }
  // 一覧を配る（続けて変わったときは 0.3 秒まとめる）
  function hubBroadcast() {
    const P = plaza;
    if (!P || !P.hub || P.castTimer) return;
    P.castTimer = setTimeout(() => {
      P.castTimer = 0;
      if (plaza !== P) return;
      const msg = { k: "cat", items: C.plazaCatalog(P.shelves), n: P.links.size + 1 };
      hubDeliver(P.me, msg);
      for (const peer of P.links.keys()) hubDeliver(peer, msg);
    }, 300);
    P.timers.push(P.castTimer);
  }
  function hubHandle(from, raw) {
    const P = plaza;
    if (!P || !P.hub) return;
    let m;
    try { m = C.plazaParse(raw); } catch (e) { return; }
    if (m.k === "shelf") { P.shelves.set(from, m.items); hubBroadcast(); return; }
    if ((m.k === "get" || m.k === "like") && m.owner && P.shelves.has(m.owner) && m.owner !== from) { hubDeliver(m.owner, { k: m.k, from, w: m.w }); return; }
    if ((m.k === "pkt" || m.k === "nope") && m.to && (m.to === P.me || P.links.has(m.to))) {
      const out = { k: m.k, from, w: m.w };
      if (m.k === "pkt") out.d = m.d;
      hubDeliver(m.to, out);
    }
  }

  // ---- 広場の人（まとめ役も）のしごと ----
  // まとめ役へ送る（自分がまとめ役ならそのまま読む）。作品の中身は送り待ちがたまったら減るまで待つ
  async function toHub(obj) {
    const P = plaza;
    if (!P || P.closed) return false;
    const raw = JSON.stringify(obj);
    if (P.hub) { hubHandle(P.me, raw); return true; }
    if (P.hubLink && P.hubLink.relay) return P.hubLink.opened ? relaySend(P, P.hubId, raw) : false;   // 中継のサーバー経由
    const dc = P.hubLink && P.hubLink.dc;
    if (!dc || dc.readyState !== "open") return false;
    if (dc.bufferedAmount > 1024 * 1024) {
      dc.bufferedAmountLowThreshold = 256 * 1024;
      await new Promise((ok) => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; ok(); }; });
    }
    if (dc.readyState !== "open") return false;
    dc.send(raw);
    return true;
  }
  function plazaShelfChanged() {
    plazaHint();
    if (!plaza || plaza.closed) return;
    toHub({ k: "shelf", items: C.shelfItems(shelf, versions, shareStats) });
  }
  function plazaFromHub(raw) {
    const P = plaza;
    if (!P || P.closed) return;
    let m;
    try { m = C.plazaParse(raw); } catch (e) { return; }
    if (m.k === "cat") { P.cat = m.items; P.people = m.n; plazaRender(); return; }
    if (m.k === "get" && m.from) { P.sendChain = P.sendChain.then(() => plazaGive(P, m.from, m.w)).catch(() => {}); return; }
    if (m.k === "like" && m.from) {
      // 👍 は、その作品を実際に渡した相手から、1 回だけ数える
      const key = m.from + ":" + m.w;
      if (P.gave.has(key) && !P.thanked.has(key)) { P.thanked.add(key); bumpStat(m.w, "likes"); }
      return;
    }
    if (m.k === "nope" && m.from) { plazaRecvFail(P, m.from + ":" + m.w, "その作品は、もう棚にありません"); return; }
    if (m.k === "pkt" && m.from) {
      const key = m.from + ":" + m.w;
      const r = P.recv.get(key);
      if (!r) return;   // 頼んでいない作品は受けない
      try {
        r.st = C.p2pTake(r.st, m.d);
        if (r.st.head) r.pct = Math.round((100 * r.st.got) / r.st.head.len);
        if (r.st.done) { P.recv.delete(key); plazaGot(P, key, r); }
        else plazaRender();
      } catch (e) { plazaRecvFail(P, key, (e && e.message) || String(e)); }
    }
  }
  // 頼まれた作品を、切って順にまとめ役へ送る（棚に置いた作品だけ）
  async function plazaGive(P, to, w) {
    if (plaza !== P) return;
    const v = shelf.indexOf(w) >= 0 ? byN(w) : null;
    if (!v || typeof v.html !== "string" || !v.html) { await toHub({ k: "nope", to, w }); return; }
    const packets = C.p2pPackets(v.html, C.htmlTitle(v.html) || C.versionLabel(v));
    for (const d of packets) {
      if (plaza !== P) return;
      if (!(await toHub({ k: "pkt", to, w, d }))) return;
    }
    const key = to + ":" + w;
    if (!P.gave.has(key)) { P.gave.add(key); bumpStat(w, "gets"); }
  }
  function plazaRecvFail(P, key, why) {
    const r = P.recv.get(key);
    P.recv.delete(key);
    if (r) r.err = why;
    P.errs = P.errs || new Map();
    P.errs.set(key, why);
    plazaRender();
  }
  function plazaAsk(it) {
    const P = plaza;
    if (!P || P.closed) return;
    const key = it.o + ":" + it.w;
    if (P.recv.has(key)) return;
    if (P.errs) P.errs.delete(key);
    const r = { st: null, pct: 0, it };
    P.recv.set(key, r);
    plazaRender();
    toHub({ k: "get", owner: it.o, w: it.w });
    // 60 秒たっても届き終わらなければ、やめる（失敗のあとに頼み直した分は、前の時計では止めない。#201）
    P.timers.push(setTimeout(() => { if (plaza === P && P.recv.get(key) === r) plazaRecvFail(P, key, "届きませんでした（作った人が広場を出たかもしれません）"); }, 60000));
  }
  async function plazaGot(P, key, r) {
    try {
      const got = C.importCheck(r.st.html, r.st.title || r.it.t || "広場で受け取った作品");
      if (!confirm(IMPORT_ASK(got.title, "作品（広場で知らない人からもらうもの）"))) { plazaRender(); return; }
      const res = await addImported(got, "🌐 広場で受け取った作品");
      P.got.add(key);
      $("ioMsg").textContent = "✅ 作品 " + res.v.n + " として足しました。「▶ 遊ぶ」で遊べます";
      if (res.saveErr) $("ioError").textContent = "⚠️ この端末に保存できませんでした（開いている間だけ遊べます）";
    } catch (e) {
      P.errs = P.errs || new Map();
      P.errs.set(key, "取り込めませんでした: " + ((e && e.message) || e));
    }
    plazaRender();
  }
  // 一覧を描く（人気の順。まとめ役が並べた順のまま）
  function plazaRender() {
    const P = plaza;
    if (!P) return;
    const list = P.ui.list;
    list.textContent = "";
    const others = P.cat.filter((it) => it.o !== P.me);
    if (P.people) P.ui.status.textContent = "🌐 いま広場に " + P.people + " 人" + (P.hub ? "（あなたが まとめ役）" : P.hubLink && P.hubLink.relay ? "（中継のサーバー経由）" : "") + "・棚の作品 " + P.cat.length;
    if (!P.cat.length) { list.appendChild(el("li", "note", P.people ? "まだ誰も棚に作品を置いていません" : "")); return; }
    let rank = 0;
    for (const it of P.cat) {
      rank++;
      const key = it.o + ":" + it.w;
      const mine = it.o === P.me;
      const li = el("li", "plazaItem" + (mine ? " mine" : ""));
      const head = el("div", "head");
      head.appendChild(el("b", "", (rank <= 3 && C.plazaScore(it) > 0 ? ["🥇", "🥈", "🥉"][rank - 1] + " " : "") + it.t));
      head.appendChild(el("span", "when", "👍 " + it.l + " · 📥 " + it.g + " · " + Math.max(1, Math.round(it.len / 1024)) + " KB" + (mine ? " · あなたの作品" : "")));
      li.appendChild(head);
      if (!mine) {
        const r = P.recv.get(key);
        const err = P.errs && P.errs.get(key);
        if (r) {
          const bar = el("progress", "p2pBar");
          bar.max = 100;
          bar.value = r.pct || 0;
          li.appendChild(bar);
        } else if (P.got.has(key)) {
          li.appendChild(P.liked.has(key) ? el("span", "note", "👍 送りました") : likeButton(() => {
            if (plaza !== P) return false;
            P.liked.add(key);
            toHub({ k: "like", owner: it.o, w: it.w });
            setTimeout(plazaRender, 0);
            return true;
          }));
        } else {
          const b = el("button", "", "📥 受け取る");
          b.type = "button";
          b.addEventListener("click", () => plazaAsk(it));
          li.appendChild(b);
        }
        if (err) li.appendChild(el("p", "error", err));
      }
      list.appendChild(li);
    }
    if (!others.length) list.appendChild(el("li", "note", "ほかの人の作品は、まだありません"));
  }
  $("plazaBtn").addEventListener("click", () => plazaOpen());
  $("p2pRecvBtn").addEventListener("click", () => p2pRecv());
  // 送る側の QR コード・リンク（#get=<コード>）から開いたら、さくひん へ移って受け取りを始める。コードは住所から消す
  function p2pFromLink() {
    const m = /^#get=([A-Za-z0-9]{8})$/.exec(location.hash || "");
    if (!m) return false;
    try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* 何もしない */ }
    show("history");
    p2pRecv(m[1]);
    return true;
  }

  // ---- 設定 ----
  // 設定は API キーと初期化だけ（#45 の返事）。モデルはゲーム変更で選ぶ（Issue #44）
  function fillSettings() {
    $("appVer").textContent = C.shortVersion(C.APP_VERSION);
    $("apiKey").value = "";
    $("keyHint").textContent = settings.apiKey ? "✅ 保存済み 🔑 …" + settings.apiKey.slice(-4) : "";
    $("forgetKey").hidden = !settings.apiKey;
    $("webSearch").checked = C.searchOn(settings);
    $("fromScratch").checked = C.scratchOn(settings);
    $("settingsMsg").textContent = memOnly ? "このブラウザでは、開いている間だけ覚えます。" : "";
    $("settingsError").textContent = "";
  }

  $("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("settingsError").textContent = "";
    const model = settings.model;
    const apiKey = $("apiKey").value.trim() || settings.apiKey;
    if (apiKey && !C.validKey(apiKey)) { $("settingsError").textContent = "API キーの形が違います"; return; }
    settings = { ...settings, apiKey, model };
    try {
      await kvPut("settings", settings);
      fillSettings();
      $("settingsMsg").textContent = "✅ 保存しました";
    } catch (err) {
      $("settingsError").textContent = "保存できませんでした: " + err;
    }
  });
  // 作る前に人気のゲームを調べる（#104 の返事）: 押したらすぐ端末に保存する
  $("webSearch").addEventListener("change", async () => {
    settings = { ...settings, webSearch: $("webSearch").checked };
    try {
      await kvPut("settings", settings);
      $("settingsMsg").textContent = settings.webSearch ? "✅ 🔎 作る前に調べます" : "✅ 🔎 調べずに作ります";
    } catch (err) {
      $("settingsError").textContent = "保存できませんでした: " + err;
    }
  });
  // ジャンルのボタンで 一から作る（#121 の返事）: 押したらすぐ端末に保存する
  $("fromScratch").addEventListener("change", async () => {
    settings = { ...settings, genreScratch: $("fromScratch").checked };
    try {
      await kvPut("settings", settings);
      $("settingsMsg").textContent = settings.genreScratch ? "✅ ✨ ジャンルのボタンは 一から作ります" : "✅ ⚡ ジャンルのボタンは サンプルから早く作ります";
    } catch (err) {
      $("settingsError").textContent = "保存できませんでした: " + err;
    }
  });
  $("forgetKey").addEventListener("click", async () => {
    if (!confirm("API キーを、この端末から消しますか？（作った作品は残ります）")) return;
    settings = { ...settings, apiKey: "" };
    await kvPut("settings", settings);
    fillSettings();
    $("settingsMsg").textContent = "✅ キーを消しました";
  });
  $("resetAll").addEventListener("click", async () => {
    if (!confirm("API キーと作ったゲームと あそびの記録（Lv・図鑑・自己ベスト）を、全部消しますか？元に戻せません。")) return;
    try {
      await clearAll();
      // 使った金額の概算は、初期化しても消さない（消すと上限が効かなくなる。Issue #45）
      await kvPut("spend", spend).catch(() => {});
      settings = { ...DEFAULT_SETTINGS };
      versions = [];
      currentN = 0;
      lockState = C.normLock(null);
      quizState = Q.normState(null);
      shelf = [];
      shareStats = {};
      if (M) meta = M.normMeta(null);   // あそびの記録も消える（#185）
      plazaClose();   // 広場にいたら出る（棚が空になるため。#157）
      fillSettings();
      $("settingsMsg").textContent = "✅ はじめの状態に戻しました";
    } catch (err) {
      $("settingsError").textContent = "消せませんでした: " + err;
    }
  });

  // ---- 音（Issue #41）。Web Audio でその場で作る。音のファイルもネットも使わない ----
  const sfx = (() => {
    let ac = null;
    function ctx() {
      try {
        if (!ac) {
          const A = window.AudioContext || window.webkitAudioContext;
          if (!A) return null;
          ac = new A();
        }
        if (ac.state === "suspended") ac.resume().catch(() => {});
      } catch (e) { return null; }
      return ac;
    }
    function tone(freq, at, dur, type, vol, slideTo) {
      const a = ctx();
      if (!a) return;
      const t = a.currentTime + at;
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.18, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(a.destination);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    return {
      wake: ctx,
      tap() { tone(880, 0, 0.07, "sine", 0.1); },
      tick() { tone(1400, 0, 0.04, "square", 0.05); },
      lock() {   // 下がる 3 音のあと、ガチャン
        tone(700, 0, 0.12, "triangle"); tone(520, 0.12, 0.12, "triangle"); tone(390, 0.24, 0.2, "triangle");
        tone(140, 0.75, 0.35, "square", 0.2, 70); tone(90, 0.78, 0.4, "sine", 0.3);
      },
      unlock() {   // カチャッのあと、上がる和音
        tone(1200, 0.2, 0.05, "square", 0.1);
        [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3 + i * 0.1, 0.3, "triangle"));
        tone(1568, 0.75, 0.5, "sine", 0.12); tone(2093, 0.85, 0.5, "sine", 0.08);
      },
      cut() { tone(300, 0, 0.5, "sawtooth", 0.06, 900); },
      good() { tone(784, 0, 0.15, "triangle"); tone(1047, 0.15, 0.3, "triangle"); },
      bad() { tone(330, 0, 0.2, "triangle"); tone(262, 0.2, 0.35, "triangle"); },
      fanfare() { [523, 523, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, i === 7 ? 0.6 : 0.14, "square", 0.08)); }
    };
  })();

  // ---- 読み上げ（Issue #41）。端末の中の日本語の声（localService）だけを使い、文をネットへ送る声は使わない ----
  const voice = {
    ok() { return "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function"; },
    pick() {
      if (!this.ok()) return null;
      return speechSynthesis.getVoices().find((v) => /^ja/i.test(v.lang) && v.localService) || null;
    },
    gen: 0,   // 止めるたびに増やす。止めたあとに届く終わりの知らせ（ブラウザによっては cancel でも end が来る）を見分ける
    stop() {
      this.gen++;
      if (this.ok()) speechSynthesis.cancel();
      for (const x of document.querySelectorAll(".speaking")) x.classList.remove("speaking");
    },
    /** parts: [{ text, pitch, rate, el, after }]。el は読んでいる間だけ印を付ける。after は最後まで読めたら呼ぶ。声が無ければ false。 */
    say(parts) {
      this.stop();
      const v = this.pick();
      if (!v) return false;
      const gen = this.gen;
      for (const p of parts) {
        const u = new SpeechSynthesisUtterance(p.text);
        u.voice = v;
        u.lang = v.lang;
        u.pitch = p.pitch || 1;
        u.rate = p.rate || 1.05;
        if (p.el || p.start) {
          u.onstart = () => {
            if (p.start && gen === voice.gen) p.start();   // 読む前に呼ぶ（解説のカードへ移る。#52）
            if (p.el) p.el.classList.add("speaking");
          };
        }
        if (p.el) {
          u.onerror = () => p.el.classList.remove("speaking");
        }
        // 最後まで読めたときだけ after を呼ぶ（止めた・失敗したときは呼ばない。解説を「読んだ」にする合図。#41）
        u.onend = () => {
          if (p.el) p.el.classList.remove("speaking");
          if (p.after && gen === voice.gen) p.after();
        };
        speechSynthesis.speak(u);
      }
      return true;
    }
  };
  function sayOrTell(parts, msgEl) {
    msgEl.textContent = "";
    if (!voice.say(parts)) {
      msgEl.textContent = voice.ok()
        ? "この端末の中に日本語の声が見つかりませんでした（文をネットへ送る声は使いません）。"
        : "このブラウザは読み上げができません。";
    }
  }

  // ---- ロックする・解けるときの演出（Issue #41） ----
  let fxTimer = 0;
  function showFx(kind, title, text) {
    const fx = $("fx");
    clearTimeout(fxTimer);
    fx.className = "fx";
    void fx.offsetWidth;   // 演出を最初から動かす
    fx.className = "fx " + (kind === "lock" ? "locking" : "unlocking");
    fx.hidden = false;
    $("fxTitle").textContent = title;
    $("fxText").textContent = text || "";
    const sp = $("fxSparks");
    sp.textContent = "";
    if (kind === "lock") {
      sfx.lock();
    } else {
      sfx.unlock();
      for (let i = 0; i < 14; i++) {
        const s = el("span", "spark", ["✨", "⭐", "🎉"][i % 3]);
        const ang = (i / 14) * Math.PI * 2;
        s.style.setProperty("--dx", Math.round(Math.cos(ang) * 130) + "px");
        s.style.setProperty("--dy", Math.round(Math.sin(ang) * 130) + "px");
        s.style.animationDelay = (0.55 + (i % 4) * 0.05) + "s";
        sp.appendChild(s);
      }
    }
    fxTimer = setTimeout(hideFx, kind === "lock" ? 6000 : 3800);
  }
  function hideFx() {
    clearTimeout(fxTimer);
    $("fx").hidden = true;
  }
  $("fx").addEventListener("click", hideFx);

  function hhmm(ms) {
    const d = new Date(ms);
    const day = d.toDateString() !== new Date().toDateString() ? "あしたの " : "";
    return day + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
  }

  // 残りの輪（満ちている分が残り）。instant は動かさずに置く
  const RING = 2 * Math.PI * 52;
  function setRing(id, frac, instant) {
    const c = $(id);
    if (instant) c.classList.add("still");
    c.style.strokeDasharray = RING.toFixed(1);
    c.style.strokeDashoffset = (RING * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1);
    if (instant) { void c.getBoundingClientRect(); c.classList.remove("still"); }
  }

  // ---- ロックの欄（ゲーム変更の中） ----
  function fillLock() {
    const info = C.lockInfo(lockState, settings.limit, Date.now());
    $("lockPanel").hidden = !info.locked;
    $("askForm").hidden = info.locked || !$("making").hidden;   // 作っている間のカードが出ている間は、送る欄を隠したまま（#72 の返事）
    // 作り変えられる回数（#44 の返事でアイコンと数だけにした）: 残りを ● 、使った分を ○ で。10 回を超えるときは数だけ
    $("leftNum").textContent = String(info.left);
    $("leftDots").textContent = settings.limit <= 10 ? "●".repeat(info.left) + "○".repeat(Math.max(0, settings.limit - info.left)) : "";
    $("leftCount").classList.toggle("warn", info.left <= 1);
    $("leftCount").title = settings.limit + " 回作り変えるとロック " + settings.lockMin + " 分";
    if (!info.locked) return;
    $("lockClock").textContent = C.clock(info.remainMs);
    $("lockUntilText").textContent = "🔓 " + hhmm(lockState.lockUntil);
    $("lockPerQ").textContent = Math.max(1, Math.round(info.totalMs / 10 / 60000)) + " 分";
    setRing("ringProg", info.totalMs ? info.remainMs / info.totalMs : 0);
    // むずかしさは ★ の数、これまでの点は小さな札（#47）。言葉は title に
    const box = $("quizPast");
    box.textContent = "";
    const lv = el("span", "stars", stars(quizState.rating));
    lv.title = "今のむずかしさ: " + Q.levelLabel(quizState.rating);
    box.appendChild(lv);
    for (const h of quizState.history.slice(0, 5)) {
      const s = el("span", "scoreChip" + (h.score >= Q.TARGET ? " good" : ""), String(h.score));
      s.title = "これまでの点（新しい順）";
      box.appendChild(s);
    }
    if (quizState.ai) {
      const a = el("span", "aiSay", "🤖 " + stars(quizState.ai.level) + (quizState.ai.comment ? "「" + quizState.ai.comment + "」" : ""));
      a.title = "AI の見立て（" + quizState.ai.tests + " 回目のあと）: " + Q.levelLabel(quizState.ai.level);
      box.appendChild(a);
    }
  }
  // むずかしさ（段 1〜5）を ★ の数で（#47）
  function stars(rating) {
    const n = Math.max(1, Math.min(5, Math.round(Number(rating) || 1)));
    return "★".repeat(n) + "☆".repeat(5 - n);
  }

  // 1 秒ごと: 残りを進め、時が来たら明ける
  function tickLock() {
    const s = C.settleLock(lockState, Date.now());
    if (lockState.lockUntil && !s.lockUntil) {
      lockState = s;
      kvPut("lock", lockState).catch(() => {});
      if (shownTab === "change") {
        fillLock();
        showFx("unlock", "ロック解除！", "⏰ → また「つくる」で頼めます");
      }
      return;
    }
    if (shownTab === "change" && lockState.lockUntil) fillLock();
  }

  // ---- 10 問テスト（Issue #41） ----
  let quiz = null;          // { qs, answers, i }
  let explainParts = [];    // 今の解説のカードの読み上げ（「🔊 読む」）
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function startQuiz() {
    sfx.wake();
    show("quiz");
    quiz = { qs: Q.pickQuiz(Q.BANK, quizState.rating, quizState.recent), answers: [], i: 0 };
    $("quizResult").hidden = true;
    $("quizExplain").hidden = true;
    voice.stop();
    renderQuestion();
  }
  $("quizStart").addEventListener("click", startQuiz);
  $("quizAgain").addEventListener("click", startQuiz);
  $("quizBack").addEventListener("click", () => show("change"));
  $("readAll").addEventListener("click", () => sayOrTell(explainParts, $("voiceMsg")));
  $("readStop").addEventListener("click", () => voice.stop());

  function renderQuestion() {
    const cur = quiz;
    const q = cur.qs[cur.i];
    const box = $("quizAsk");
    box.hidden = false;
    box.textContent = "";
    const head = el("div", "qhead");
    head.appendChild(el("b", "", (cur.i + 1) + " / " + cur.qs.length));
    head.appendChild(el("span", "tag", q.cat));
    const lvTag = el("span", "tag lv", stars(q.lv));   // むずかしさは ★ の数（#47）。言葉は title
    lvTag.title = Q.LEVELS[q.lv];
    head.appendChild(lvTag);
    box.appendChild(head);
    const dots = el("div", "dots");
    for (let k = 0; k < cur.qs.length; k++) dots.appendChild(el("span", k < cur.i ? "dot done" : k === cur.i ? "dot now" : "dot"));
    box.appendChild(dots);
    const qt = el("p", "qtext", q.q);
    box.appendChild(qt);
    const msg = el("p", "note", "");
    const say = el("button", "ghost", "🔊 読む");
    say.title = "問題を読む";
    say.setAttribute("aria-label", "問題を読む");
    say.type = "button";
    say.addEventListener("click", () => sayOrTell([{ text: q.q + "。" + q.c.map((c, k) => (k + 1) + "、" + c).join("。"), el: qt }], msg));
    box.appendChild(say);
    const list = el("div", "choices");
    q.c.forEach((c, k) => {
      const b = el("button", "choice", (k + 1) + ". " + c);
      b.type = "button";
      b.style.animationDelay = (0.08 * k) + "s";
      b.addEventListener("click", () => {
        if (quiz !== cur || cur.answers.length !== cur.i) return;   // 2 度押し
        sfx.tap();
        voice.stop();
        cur.answers.push(k);
        b.classList.add("picked");
        setTimeout(() => {
          if (quiz !== cur) return;
          cur.i++;
          if (cur.i < cur.qs.length) renderQuestion();
          else finishQuiz().catch((e) => { $("scoreMsg").textContent = "採点で止まりました: " + e; });
        }, 280);
      });
      list.appendChild(b);
    });
    box.appendChild(list);
    box.appendChild(msg);
    $("quizView").scrollTop = 0;
    resetView();   // 4 択を続けて押して拡大していたら戻す（#67）
  }

  async function finishQuiz() {
    const cur = quiz;
    const g = Q.grade(cur.qs, cur.answers);
    const now = Date.now();
    quizState = Q.record(quizState, cur.qs, g.score, new Date(now).toISOString(), cur.answers);
    try { await kvPut("quiz", quizState); } catch (e) { /* 保存できなくても、開いている間は覚えている */ }

    $("quizAsk").hidden = true;
    $("quizAsk").textContent = "";
    $("quizResult").hidden = true;
    $("voiceMsg").textContent = "";
    $("aiText").textContent = "";
    aiLevel(cur).catch(() => {});   // 決まった回なら、裏で AI の見立てを頼む（採点の演出は待たない）

    // 答え終えたら、すぐ 1 問目の解説から（#52 の返事、2026-12-05）。1 問ずつの一方通行で、最後の OK のあとに採点と
    // ロックの短縮（輪が縮む演出と、残りの時間を減らす）へ進む。ロックを縮めるのは解説を全部読んでから（#41 の返事）のまま。
    // 全問正解（解説なし）なら、すぐ採点へ
    if (g.wrong.length) {
      const pre = C.lockInfo(lockState, settings.limit, Date.now());
      await new Promise((done) => renderExplain(cur, g.wrong, done,
        pre.locked && g.score ? "🔒 読み終えると −" + C.clock(Math.round(pre.totalMs * g.score / g.total)) : ""));
      if (quiz !== cur) return;
    }
    await showResult(cur, g);
  }

  // 採点の演出（ドラムロール・点の数え上げ）のあと、ロック中なら点の分だけ縮める
  async function showResult(cur, g) {
    const wasLocked = C.lockInfo(lockState, settings.limit, Date.now()).locked;
    $("quizExplain").hidden = true;
    $("quizResult").hidden = false;
    $("scoreNum").textContent = "0";
    $("scoreMsg").textContent = "採点中…";
    $("cutRow").hidden = true;
    $("levelText").textContent = "";
    $("quizAgain").hidden = true;
    $("quizView").scrollTop = 0;

    // ドラムロールのあと、点を 1 つずつ数え上げる
    for (let k = 0; k < 8; k++) { if (quiz !== cur) return; sfx.tick(); await sleep(90); }
    for (let k = 1; k <= g.score; k++) { if (quiz !== cur) return; $("scoreNum").textContent = String(k); sfx.tap(); await sleep(140); }
    const num = $("scoreNum");
    num.classList.remove("bump");
    void num.offsetWidth;
    num.classList.add("bump");
    if (g.score === g.total) { sfx.fanfare(); $("scoreMsg").textContent = "全問正解！ 天才か！"; }
    else if (g.score >= Q.TARGET) { sfx.good(); $("scoreMsg").textContent = "よくできました！"; }
    else { sfx.bad(); $("scoreMsg").textContent = g.score >= 5 ? "おしい！ 解説を思い出して、もう一回いこう。" : "むずかしかったね。次は少しやさしくなります。"; }
    // 字を減らした（#47）: 次のむずかしさは ★ の数。言葉は title
    $("levelText").textContent = (wasLocked ? "" : "🔓 ") + "次 " + stars(quizState.rating);
    $("levelText").title = (wasLocked ? "" : "ロックはもう明けていました。") +
      "次のむずかしさ: " + Q.levelLabel(quizState.rating) + "（だいたい " + Q.TARGET + " 点になるように合わせます）";

    if (wasLocked) {
      await sleep(450);
      if (quiz !== cur) return;
      await applyCut(cur, g);
    }
  }

  // ロックを点の分だけ縮め、輪が縮む演出と音。明けたら錠が開く演出
  async function applyCut(cur, g) {
    const now = Date.now();
    const before = C.lockInfo(lockState, settings.limit, now);
    const r = C.quizCut(lockState, g.score, g.total, now);
    lockState = r.state;
    try { await kvPut("lock", lockState); } catch (e) { /* 開いている間は覚えている */ }
    if (!r.wasLocked) return;   // 読んでいる間に時間で明けていた
    await sleep(300);
    if (quiz !== cur) return;
    $("cutRow").hidden = false;
    $("quizRingIcon").textContent = "🔒";
    setRing("quizRing", before.totalMs ? before.remainMs / before.totalMs : 0, true);
    const cutText = $("cutText");
    cutText.textContent = g.score ? "ロック −" + C.clock(r.cutMs) : "ロックは そのまま";
    cutText.title = "";
    cutText.classList.remove("float");
    void cutText.offsetWidth;
    cutText.classList.add("float");
    await sleep(60);
    if (g.score) sfx.cut();
    const after = C.lockInfo(lockState, settings.limit, Date.now());
    setRing("quizRing", after.locked && after.totalMs ? after.remainMs / after.totalMs : 0);
    $("cutLeft").textContent = after.locked ? "⏳ " + C.clock(after.remainMs) + "（🔓 " + hhmm(lockState.lockUntil) + "）" : "🔓！";
    $("quizAgain").hidden = !after.locked;
    if (r.unlocked) {
      await sleep(1000);
      if (quiz !== cur) return;
      $("quizRingIcon").textContent = "🔓";
      showFx("unlock", g.score === g.total ? "完全解除！" : "ロック解除！", "また「つくる」で頼めます");
    }
  }

  // ---- AI の見立て（Issue #41 の返事、案 A。2026-12-03） ----
  // 1・5・15・25…回目のテストのあとに、点の数字の要約だけを安いモデル（ハイク）へ送り、返ってきた段で今のむずかしさを置き換える。
  // API キーが無い・予算を超えうる・届かない・返事が読めないときは、手元の合わせ方のまま。使った分は予算に数える。
  let aiBusy = false;
  async function aiLevel(cur) {
    if (aiBusy || !Q.aiDue(quizState.tests) || !settings.apiKey) return;
    const tell = (t) => { if (quiz === cur) $("aiText").textContent = t; };
    const user = Q.aiUserMessage(quizState);
    const maxCost = C.maxCostOf(Q.AI_MODEL, user, Q.AI_SYSTEM, Q.AI_MAX_TOKENS);
    const bud = C.budgetInfo(spend, settings.budget, maxCost);
    if (bud.over || bud.wouldOver) { tell("AI の見立ては、予算の上限に着くので頼みませんでした（手元の合わせ方のまま）。"); return; }
    aiBusy = true;
    tell("🤖 " + quizState.tests + " 回目なので、AI にむずかしさを見立ててもらっています…（送るのは点の数字だけ）");
    try {
      const got = Q.readAiLevel(await askAi(user, { model: Q.AI_MODEL, system: Q.AI_SYSTEM, maxTokens: Q.AI_MAX_TOKENS }));
      if (!got) { tell("AI の返事が読めなかったので、手元の合わせ方のままにしました。"); return; }
      quizState = Q.applyAi(quizState, got, new Date().toISOString());
      await kvPut("quiz", quizState).catch(() => {});
      tell("🤖 AI の見立て: 次は「" + Q.levelLabel(got.level) + "」（段 " + got.level + "）" + (got.comment ? "。「" + got.comment + "」" : ""));
    } catch (e) {
      tell("AI の見立ては今回できませんでした（手元の合わせ方のまま）: " + (e.message || e));
    } finally {
      aiBusy = false;
    }
  }

  // まちがえた問題の解説（#52。返事で一方通行にした、2026-12-05）。1 枚のカードに 1 問ずつ、1 問目から順に出す。前へは戻らない。
  // カードの中: 問題 → 4 つの選び（⭕ 正解・❌ 選んだ答え・それぞれ「なぜちがうか」の一言）→ 📘 くわしい解説 → 🙃 ボケ → 👋 ツッコミ → OK。
  // OK は、行が出そろい、かつカードのいちばん下（OK のボタン）まで画面に入ってから押せる。そのカードの読み上げを最後まで聞いても押せる。
  // OK を押すと次のカードへ。最後のカードの OK で onDone() を呼ぶ（採点とロックの短縮へ）。
  const EX_STEP = 0.5;   // カードの行が 1 行ずつ出る間（秒）

  function renderExplain(cur, wrong, onDone, goal) {
    const ol = $("explainList");
    const dotsBox = $("exDots");
    dotsBox.textContent = "";
    const dots = wrong.map(() => dotsBox.appendChild(el("span", "dot")));
    $("exGoal").textContent = goal || "";
    $("quizExplain").hidden = false;
    showCard(0);

    function showCard(idx) {
      const w = wrong[idx];
      const last = idx === wrong.length - 1;
      const q = w.q;
      ol.textContent = "";
      voice.stop();
      $("voiceMsg").textContent = "";
      $("exPos").textContent = (idx + 1) + " / " + wrong.length;
      dots.forEach((d, j) => { d.className = "dot" + (j < idx ? " done" : j === idx ? " now" : ""); });
      const li = el("li", "ex" + (idx ? " fromRight" : ""));
      let k = 0;
      const line = (node) => { node.classList.add("line"); node.style.animationDelay = (0.15 + EX_STEP * k++).toFixed(2) + "s"; li.appendChild(node); return node; };
      const qLine = line(el("p", "exq", "第 " + w.n + " 問（" + q.cat + "・" + stars(q.lv) + "） " + q.q));
      // 4 つの選びを全部並べ、正解には ⭕、選んだ答えには ❌、まちがいには「なぜちがうか」を添える
      const ul = line(el("ul", "exChoices"));
      const mineText = w.chosen >= 0 && q.c[w.chosen] !== undefined ? q.c[w.chosen] : "";
      q.c.forEach((c, ci) => {
        const ok = ci === q.a;
        const mine = ci === w.chosen;
        const item = el("li", ok ? "right" : mine ? "mine" : "other");
        item.appendChild(el("span", "mark", ok ? "⭕" : mine ? "❌" : "・"));
        const body = el("span", "body");
        body.appendChild(el("span", "ctext", c + (mine ? "（あなたの答え）" : ok ? "（正解）" : "")));
        if (!ok && q.why && q.why[ci]) body.appendChild(el("span", "why", q.why[ci]));
        item.appendChild(body);
        ul.appendChild(item);
      });
      const kaiLine = q.kai ? line(el("p", "kai", "📘 " + q.kai)) : null;
      const bokeLine = line(el("p", "boke", "🙃「" + q.boke + "」"));
      const tsukLine = line(el("p", "tsukkomi", "👋「" + q.tsukkomi + "」"));
      const showAt = 0.15 + EX_STEP * k;   // 行が出そろう時刻（秒）

      const mineWhy = w.chosen >= 0 && q.why ? q.why[w.chosen] || "" : "";
      const parts = [
        { text: "第 " + w.n + " 問。" + q.q + "。", el: qLine },
        mineText ? { text: "あなたの答えは、" + mineText + "。" + mineWhy, el: ul } : null,
        { text: "正解は、" + q.c[q.a] + "。" + (q.kai || ""), el: kaiLine || ul },
        { text: q.boke, pitch: 1.5, rate: 1.1, el: bokeLine },
        { text: q.tsukkomi, pitch: 0.8, rate: 1.15, el: tsukLine }
      ].filter(Boolean);
      explainParts = parts;

      // いちばん下の OK。行が出そろい（linesDone）、かつ OK が画面に入った（seenBottom）ら押せる
      const ok = el("button", "big exOk", last ? "OK ▶ 結果へ" : "OK ▶ 次の解説");
      ok.type = "button";
      ok.title = last ? "読んだ（採点とロックの短縮へ）" : "読んだ（次の解説へ）";
      ok.setAttribute("aria-label", ok.title);
      ok.disabled = true;
      const hint = el("p", "note exHint", "⬇ いちばん下まで読むと押せます");
      let linesDone = false, seenBottom = false, io = null;
      const check = () => {
        if (!linesDone || !seenBottom || !ok.disabled || ok.dataset.used) return;
        ok.disabled = false;
        hint.textContent = "";
      };
      setTimeout(() => { linesDone = true; check(); }, Math.round(showAt * 1000));
      if ("IntersectionObserver" in window) {
        io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seenBottom = true; io.disconnect(); check(); } }, { threshold: 0.9 });
      } else {
        seenBottom = true;
      }
      // 読み上げを最後まで聞いても、読んだことにする（止めた読み上げは数えない）
      parts[parts.length - 1].after = () => { linesDone = true; seenBottom = true; check(); };
      ok.addEventListener("click", () => {
        if (ok.disabled || ok.dataset.used || quiz !== cur) return;
        ok.dataset.used = "1";
        ok.disabled = true;
        if (io) io.disconnect();
        voice.stop();
        sfx.tap();
        li.classList.add("read");
        dots[idx].className = "dot done";
        setTimeout(() => {
          if (quiz !== cur) return;
          if (last) { ol.textContent = ""; onDone(); }
          else showCard(idx + 1);
        }, 250);
      });
      line(ok);
      line(hint);
      ol.appendChild(li);
      if (io) io.observe(ok);
      $("quizView").scrollTop = 0;
      window.scrollTo(0, 0);
    }
  }

  // ---- 最新か確かめる（#44 の返事）----
  // 配ったサイトの sw.js を取り置きを通さずに読み（?fresh は Service Worker も素通しする）、その VERSION と、今動いている core.js の APP_VERSION を比べる。
  // 読むのはこのページと同じ住所のファイルだけ。外へは何も送らない。
  // 新しければ、ページのファイルを取り直し、Service Worker を新しくしてから開き直す。
  const PAGE_FILES = ["./", "index.html", "claude_models.js", "core.js", "quiz.js", "base_game.js", "samples.js", "app.js", "style.css", "manifest.webmanifest", "icon.svg"];
  let checkingVer = false;
  async function checkVersion() {
    if (checkingVer) return;
    const msg = $("verMsg");
    if (location.protocol === "file:") { msg.textContent = "📁 ファイルから開いているので確かめられません。再読み込みで最新を読みます。"; return; }
    checkingVer = true;
    $("checkVer").disabled = true;
    msg.textContent = "🔄 確かめています…";
    try {
      const res = await fetch("sw.js?fresh=" + Date.now(), { cache: "no-store", credentials: "omit" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const latest = C.parseSwVersion(await res.text());
      if (!latest) throw new Error("バージョンを読めませんでした");
      if (latest === C.APP_VERSION) { msg.textContent = "✅ 最新です（" + C.shortVersion(latest) + "）"; return; }
      // 出した直後は、配るサイトが前のファイルを返すことがある。古いほうへ「更新」しない（#196）
      if (C.isOlder(latest, C.APP_VERSION)) {
        msg.textContent = "⏳ 今動いているのは " + C.shortVersion(C.APP_VERSION) + " です。サイトからは前の " + C.shortVersion(latest) + " が返ってきたので、更新しませんでした。10 分ほどおいて、もう一度確かめてください";
        return;
      }
      msg.textContent = "🆕 " + C.shortVersion(latest) + " があります（今は " + C.shortVersion(C.APP_VERSION) + "）。更新しています…";
      await applyUpdate();
    } catch (e) {
      msg.textContent = "⚠️ 確かめられませんでした（" + ((e && e.message) || e) + "）。つながっているか見て、もう一度押してください。";
    } finally {
      checkingVer = false;
      $("checkVer").disabled = false;
    }
  }
  async function applyUpdate() {
    // HTTP の取り置きを新しくする（失敗しても続ける）
    await Promise.all(PAGE_FILES.map((u) => fetch(u, { cache: "reload", credentials: "omit" }).catch(() => null)));
    // Service Worker を新しくし、入れ替わったら開き直す。入れ替わりが来なくても 5 秒で開き直す
    const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration().catch(() => null) : null;
    if (reg) {
      await new Promise((resolve) => {
        const done = () => resolve();
        navigator.serviceWorker.addEventListener("controllerchange", done, { once: true });
        setTimeout(done, 5000);
        reg.update().catch(done);
      });
    }
    location.reload();
  }
  $("checkVer").addEventListener("click", checkVersion);

  // ---- 新しい版を自分で見つける（#88）----
  // iPhone のホーム画面から開いた app は、裏から戻るだけでページを読み直さないので、新しい版を見に行くきっかけが無い。
  // 開いたとき・表に戻ったときに自分の sw.js を見に行き（同じ住所だけ）、新しい Service Worker に入れ替わったら「更新」のボタンを出す。
  // 遊んでいる途中・書いている途中で勝手に開き直さないよう、開き直すのはボタンを押したときだけ。
  function showUpdateBar() {
    if (document.getElementById("updateBar")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.id = "updateBar";
    b.className = "updateBar";
    b.textContent = "🆕 新しい版があります。押すと更新します";
    b.addEventListener("click", () => location.reload());
    document.body.appendChild(b);
  }
  function watchUpdate() {
    if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
    const sw = navigator.serviceWorker;
    let had = !!sw.controller;   // はじめて入れたときの入れ替わりでは知らせない
    sw.addEventListener("controllerchange", () => { if (had) showUpdateBar(); had = true; });
    sw.register("sw.js").then((reg) => {
      const look = () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); };
      document.addEventListener("visibilitychange", look);
      window.addEventListener("pageshow", look);
    }).catch(() => {});
  }

  // ---- はじめ ----
  async function start() {
    watchUpdate();
    await load();
    if (voice.ok()) speechSynthesis.getVoices();   // 声の一覧を先に読み込ませる
    setInterval(tickLock, 1000);
    if (!p2pFromLink()) show("play");
  }
  start().catch((err) => { document.body.textContent = "起動できませんでした: " + err; });
})();
