// ゲーム工房（game_studio/。Issue #38）の、DOM に触らない部品。
// 送り先は Anthropic の Messages API だけ（ページの CSP でも connect-src をそこだけに絞る）。キーは URL に入れない。
// ブラウザでは window.CL_GAME に、Node（テスト）では module.exports に出す。
(function (root) {
  "use strict";

  const ENDPOINT = "https://api.anthropic.com/v1/messages";
  const MAX_HTML = 2 * 1024 * 1024;
  const MAX_TOKENS = 16000;
  const MAX_INSTRUCTION = 4000;
  const DEFAULT_MODEL = "claude-sonnet-5-5";
  // せどり帳の「AI で読み取る」と同じ並び（2026-12-01 の名前）。ほかは設定の「その他」で書く。
  const MODELS = [
    ["claude-sonnet-5-5", "Sonnet 5.5（既定。出来と値段のつり合い）"],
    ["claude-haiku-5-5", "Haiku 5.5（安くて速い。大きな作り変えは苦手）"],
    ["claude-opus-5-5", "Opus 5.5（出来を重く見る。高い）"],
    ["claude-fable-5-2", "Fable 5.2（いちばん高性能。いちばん高い）"]
  ];
  // ゲーム変更で選ぶ 3 人（Issue #44）。Claude の 3 つのモデルを人にした、この app だけのキャラ。ほかのモデルは「ほかのモデル」で選ぶ。
  const CREW = [
    { id: "claude-haiku-5-5", name: "ハイク", role: "すばやい見習い", tip: "安くて速い。小さな直し向き" },
    { id: "claude-sonnet-5-5", name: "ソネット", role: "頼れる職人", tip: "出来と値段のつり合い（既定）" },
    { id: "claude-opus-5-5", name: "オーパス", role: "物知りの博士", tip: "大きな作り変えも丁寧。高い" }
  ];
  /** モデルの名前を、人に見せる呼び名にする（3 人のどれかならその名前も添える） */
  function modelLabel(id) {
    const c = CREW.find((x) => x.id === id);
    return c ? c.name + "（" + id + "）" : String(id || "モデル不明");
  }

  const SYSTEM = [
    "あなたは、スマホのブラウザで遊ぶ 1 枚の HTML のゲームを、利用者の指示に合わせて作る・作り変える係です。",
    "完全な HTML を 1 つだけ、```html で始まり ``` で終わるコードの囲みで返してください。",
    "決まり:",
    "- CSS と JavaScript は、そのファイルの中に書く。外のファイル・外の URL・ネットへの通信（fetch・XMLHttpRequest・WebSocket・外の画像やフォント）は使わない。絵は canvas か SVG か CSS で描く。",
    "- この HTML は sandbox の iframe（allow-scripts だけ）の中で動く。localStorage・cookie・IndexedDB・window.open・alert・confirm・prompt・フォームの送信は使えない。",
    "- 操作はタップ（pointer のイベント）でできるようにし、PC ではクリックとスペースキーでもできるようにする。画面いっぱいに出し、縦向きと横向きのどちらでも遊べるようにする。",
    "- 1 回の遊びは短く（15 秒から 1 分ほど）、終わったらタップでもう一度遊べるようにする。",
    "- 作り変えのときは、指示されていない所は残す・壊さない。",
    "- 画面の文は日本語。",
    "- コードの囲みの前に、何を変えたかを 3 行までで書く。"
  ].join("\n");

  function validModel(m) {
    return typeof m === "string" && m.length > 0 && m.length <= 100 && /^[A-Za-z0-9._-]+$/.test(m);
  }

  function validKey(k) {
    return typeof k === "string" && k.length >= 10 && k.length <= 300 && /^[\x21-\x7e]+$/.test(k);
  }

  /** 送る文。mode "change" は元の HTML と指示、"new" は指示だけ（元にしない）。 */
  function userMessage(mode, html, instruction) {
    if (mode === "new") return "## 作ってほしい新しいゲーム\n" + instruction;
    return "## 今のゲームの HTML\n```html\n" + html + "\n```\n\n## 作り変えの指示\n" + instruction;
  }

  /** 設定と送る文から、送る先・見出し・中身を作る。opt で model・system・maxTokens を替えられる（10 問テストの AI の見立て。#41）。 */
  function buildRequest(s, user, opt) {
    const o = opt || {};
    const model = o.model || s.model;
    if (!validKey(s.apiKey)) throw new Error("API キーが入っていないか、形が違います（設定で入れてください）");
    if (!validModel(model)) throw new Error("モデルの名前は、英数字と - . _ だけです（設定で選んでください）");
    return {
      url: ENDPOINT,
      headers: {
        "content-type": "application/json",
        "x-api-key": s.apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      },
      body: { model, max_tokens: o.maxTokens || MAX_TOKENS, system: o.system || SYSTEM, messages: [{ role: "user", content: user }] }
    };
  }

  /** Messages API の返事から文を取り出す。途中で切れたときは投げる。 */
  function readText(v) {
    v = v || {};
    if (v.stop_reason === "max_tokens") throw new Error("AI の返事が長すぎて途中で切れました。指示を小さく分けるか、ほかのモデルで試してください");
    return (Array.isArray(v.content) ? v.content : []).map((b) => (b && b.type === "text" && typeof b.text === "string" ? b.text : "")).join("");
  }

  /** AI の返事から「何を変えたか」と HTML を取り出す。取り出せなければ投げる。 */
  function splitReply(text) {
    const OPEN = "```html";
    const start = text.indexOf(OPEN);
    if (start < 0) throw new Error("AI の返事に HTML の囲み（```html）がありませんでした");
    const rest = text.slice(start + OPEN.length);
    const end = rest.lastIndexOf("```");
    if (end < 0) throw new Error("AI の返事の HTML の囲みが閉じていませんでした");
    const html = rest.slice(0, end).trim();
    if (!html || html.indexOf("<") < 0) throw new Error("AI の返事の HTML が空でした");
    if (html.length > MAX_HTML) throw new Error("AI の返事の HTML が大きすぎます（2 MB まで）");
    return { note: text.slice(0, start).trim(), html };
  }

  /** 履歴の 1 件。n は 1 から。from は元にした版（新しく作ったときは null）。 */
  function makeVersion(n, o) {
    return {
      n,
      at: o.at,
      model: o.model,
      mode: o.mode === "new" ? "new" : "change",
      from: o.mode === "new" ? null : o.from,
      instruction: o.instruction,
      note: o.note || "",
      html: o.html
    };
  }

  /** 次の版の番号。 */
  function nextN(list) {
    return list.reduce((m, v) => Math.max(m, v.n), 0) + 1;
  }

  /** 版の一覧の見出し（版 0 は土台のゲーム）。画面では「版」を「作品」と呼ぶ（#44 の返事）。 */
  function versionLabel(v) {
    if (!v || v.n === 0) return "作品 0： 土台（うんこラン）";
    const first = String(v.instruction || "").split("\n")[0];
    return "作品 " + v.n + "： " + (first.length > 24 ? first.slice(0, 24) + "…" : first);
  }

  /** 作り方の説明（履歴に出す）。 */
  function originLabel(v) {
    if (!v || v.n === 0) return "はじめから入っているゲーム";
    return v.mode === "new" ? "新しいゲームとして作った" : "作品 " + v.from + " を作り変えた";
  }

  // ---- 作り変えの回数とロック（Issue #41） ----
  // AI が版を作れた回数を数え、上限（limit）に着いたら lockMin 分のロック。ロックが明けたら回数は 0 から。
  // 10 問テストで当たった数 × (ロックの長さ ÷ 10) だけ明けが早まり、全問正解なら すぐ明ける。
  const DEFAULT_LIMIT = 5;
  const DEFAULT_LOCK_MIN = 60;
  const UNLOCKED = { used: 0, lockUntil: 0, lockMs: 0 };

  function validLimit(n) { return Number.isInteger(n) && n >= 1 && n <= 100; }
  function validLockMin(n) { return Number.isInteger(n) && n >= 1 && n <= 1440; }

  /** 保存の形をそろえる。 */
  function normLock(s) {
    s = s && typeof s === "object" ? s : {};
    const num = (x) => (typeof x === "number" && isFinite(x) && x > 0 ? x : 0);
    return { used: Math.floor(num(s.used)), lockUntil: num(s.lockUntil), lockMs: num(s.lockMs) };
  }

  /** 時が過ぎて明けたロックを外す。 */
  function settleLock(s, now) {
    s = normLock(s);
    return s.lockUntil && s.lockUntil <= now ? { ...UNLOCKED } : s;
  }

  /** 今の様子（ロック中か・残り・あと何回）。 */
  function lockInfo(s, limit, now) {
    s = settleLock(s, now);
    const locked = s.lockUntil > now;
    return { locked, remainMs: locked ? s.lockUntil - now : 0, totalMs: s.lockMs, left: locked ? 0 : Math.max(0, limit - s.used) };
  }

  /** AI が版を作れたら 1 回数える。上限に着いたらロックを始める。 */
  function countChange(s, limit, lockMin, now) {
    s = settleLock(s, now);
    if (s.lockUntil) return s;
    const used = s.used + 1;
    if (used >= limit) {
      const ms = lockMin * 60000;
      return { used: 0, lockUntil: now + ms, lockMs: ms };
    }
    return { used, lockUntil: 0, lockMs: 0 };
  }

  /** 10 問テストの点でロックを縮める。全問正解か、縮めて時が来ていれば明ける。 */
  function quizCut(s, correct, total, now) {
    s = settleLock(s, now);
    if (!s.lockUntil) return { state: s, cutMs: 0, unlocked: false, wasLocked: false };
    const k = Math.max(0, Math.min(total, correct));
    const cut = Math.round(s.lockMs * k / total);
    if (k >= total || s.lockUntil - cut <= now) return { state: { ...UNLOCKED }, cutMs: s.lockUntil - now, unlocked: true, wasLocked: true };
    return { state: { ...s, lockUntil: s.lockUntil - cut }, cutMs: cut, unlocked: false, wasLocked: true };
  }

  /** 残りの時間の文（1:05:09・4:32）。 */
  function clock(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    const two = (x) => String(x).padStart(2, "0");
    return h ? h + ":" + two(m) + ":" + two(sec) : m + ":" + two(sec);
  }

  // ---- 使った金額の概算と予算の上限（Issue #45） ----
  // Anthropic に使用料を問い合わせる口は、ふつうの API キーでは使えない（管理者のキーが要る）。
  // そこで、返事に付く使ったトークン数（usage）× 下の値段で、この端末で数える。本当の請求とは少しずれうる（概算）。
  // 値段は 100 万トークンあたりのドル（2026-12-03 の公式の料金表）。[入力, 出力]。
  const PRICES = {
    "claude-haiku-5-5": [0.10, 0.50],
    "claude-sonnet-5-5": [2, 10],
    "claude-opus-5-5": [4, 20],
    "claude-fable-5-2": [8, 40]
  };
  const HAIKU_LONG = { over: 100000, price: [0.50, 2.50] };   // Haiku 5.5 は入力が 10 万トークンを超えると高くなる
  const PRICE_UNKNOWN = [8, 40];                               // 表に無いモデルは、いちばん高い値段で数える（少なく見積もらない）
  const DEFAULT_BUDGET = 50;

  function validBudget(n) { return typeof n === "number" && isFinite(n) && n >= 1 && n <= 10000; }

  /** モデルの値段 [入力, 出力]（100 万トークンあたりのドル）。inTokens は Haiku の長い入力の値段に使う。 */
  function priceOf(model, inTokens) {
    if (model === "claude-haiku-5-5" && inTokens > HAIKU_LONG.over) return HAIKU_LONG.price;
    return PRICES[model] || PRICE_UNKNOWN;
  }

  /** 返事の usage から、その 1 回のドル。キャッシュに書いた分は入力の 1.25 倍、読んだ分は 0.1 倍で数える。 */
  function costOf(model, usage) {
    const u = usage && typeof usage === "object" ? usage : {};
    const n = (x) => (typeof x === "number" && isFinite(x) && x > 0 ? x : 0);
    const inT = n(u.input_tokens), cw = n(u.cache_creation_input_tokens), cr = n(u.cache_read_input_tokens), outT = n(u.output_tokens);
    const p = priceOf(model, inT + cw + cr);
    return ((inT + cw * 1.25 + cr * 0.1) * p[0] + outT * p[1]) / 1e6;
  }

  /** 送る前に見積もる、1 回でかかりうるいちばん多いドル。文字数をトークン数とみなし（日本語や HTML では多めになる）、出力は上限いっぱい。 */
  function maxCostOf(model, user, system, maxTokens) {
    const inT = String(system || SYSTEM).length + String(user || "").length;
    const p = priceOf(model, inT);
    return (inT * p[0] + (maxTokens || MAX_TOKENS) * p[1]) / 1e6;
  }

  /** 保存の形をそろえる。usd は使った概算のドル、calls は数えた回数。 */
  function normSpend(s) {
    s = s && typeof s === "object" ? s : {};
    const num = (x) => (typeof x === "number" && isFinite(x) && x > 0 ? x : 0);
    return { usd: num(s.usd), calls: Math.floor(num(s.calls)) };
  }

  /** 1 回分を足す。 */
  function addSpend(s, usd) {
    s = normSpend(s);
    return { usd: s.usd + (isFinite(usd) && usd > 0 ? usd : 0), calls: s.calls + 1 };
  }

  /** 予算の様子。next を渡すと、その 1 回で上限を超えうるかも見る。 */
  function budgetInfo(s, budget, next) {
    s = normSpend(s);
    const left = Math.max(0, budget - s.usd);
    return { used: s.usd, left, budget, over: s.usd >= budget, wouldOver: s.usd + (next || 0) > budget, frac: budget ? Math.min(1, s.usd / budget) : 1 };
  }

  /** ドルの文（$0.0123・$1.23）。1 ドル未満は細かく出す。 */
  function usd(x) {
    x = isFinite(x) && x > 0 ? x : 0;
    return "$" + (x < 1 ? x.toFixed(4) : x.toFixed(2));
  }

  const api = {
    ENDPOINT, MAX_HTML, MAX_TOKENS, MAX_INSTRUCTION, DEFAULT_MODEL, MODELS, CREW, SYSTEM,
    modelLabel, validModel, validKey, userMessage, buildRequest, readText, splitReply, makeVersion, nextN, versionLabel, originLabel,
    DEFAULT_LIMIT, DEFAULT_LOCK_MIN, validLimit, validLockMin, normLock, settleLock, lockInfo, countChange, quizCut, clock,
    PRICES, DEFAULT_BUDGET, validBudget, priceOf, costOf, maxCostOf, normSpend, addSpend, budgetInfo, usd
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL_GAME = api;
})(typeof window !== "undefined" ? window : globalThis);
