// ゲーム工房の「あそびの記録」（Issue #185「ゲームを面白くする要素を取り入れて」）。
// 土台のゲームとサンプルの終わりに、ゲームの枠から親（このページ）へ 1 回の結果（ゲームの名前・点・勝ったか）が届く。
// 親はこの決まりで記録を足し、ゲームへ返す。記録は端末の IndexedDB（kv "meta"）にだけ置き、外へは送らない。
// 取り入れた要素（Issue の例を、ひとりで遊ぶ・外へ送らない形に絞った）:
//   達成感（小さな成長）   … 遊ぶたびに けいけん がたまり Lv が上がる。負けても少しはたまる
//   ステータス（称号・順位） … Lv ごとの称号。ゲームごとの自己ベストの 5 位まで（この端末の中だけ）
//   損失回避（続けた日）   … 🔥 続けて遊んだ日の数。とぎれそうな日は始めの画面で知らせる。7 日ごとに 🛌 おやすみ札（1 日休んでも続く。2 枚まで）
//   確率的報酬（ガチャ）   … 1 回遊ぶごとに 🎁 ごほうびの箱が開き、図鑑のシール（ふつう・レア・超レア）が出る。10 箱に 1 回はかならずレア以上（天井）
//   実利的報酬（知識）     … シールに お金と暗号資産の 豆知識 が 1 つずつ付く
//   目標（今日のお題）     … 毎日 3 つ。たっせいで けいけん を足す
// お金を払って箱を開ける作りは無い（課金なし）。繋がり（協力・みんなの順位）は外へ送る作りが要るので、ここには入れない。
// ブラウザでは window.CL_META に、Node（テスト）では module.exports に出す。
(function (root) {
  "use strict";

  /** 図鑑のシール。[絵, 名前, 豆知識, 珍しさ（0 ふつう・1 レア・2 超レア）] */
  const STICKERS = [
    ["🪙", "コイン", "お金は、物と物を とりかえる 道具", 0],
    ["🐷", "ちょきんばこ", "先に ためて、のこりを 使うと たまりやすい", 0],
    ["🧾", "レシート", "使った お金を 書くと、むだが 見える", 0],
    ["📈", "グラフ", "値段は 上がる日も 下がる日も ある", 0],
    ["🏦", "ぎんこう", "あずけた お金に 利息が つくことが ある", 0],
    ["🧺", "かご", "たまごは 1 つの かごに 盛らない（分散）", 0],
    ["⏳", "すなどけい", "複利は 長い 時間を かけるほど 大きくなる", 0],
    ["🔑", "かぎ", "秘密鍵を 知る人が、その 暗号資産を 動かせる", 0],
    ["📝", "メモ", "復元の ことばは 紙に書き、人に 見せない", 0],
    ["🧱", "ブロック", "ブロックチェーンは 取引の 記録を つないだ 帳簿", 0],
    ["⛓️", "くさり", "前の ブロックの ハッシュで 次を つなぐ", 0],
    ["🎣", "つりばり", "「かならず もうかる」は さぎの 合図", 0],
    ["💱", "りょうがえ", "両替や 送金には 手数料が かかる", 0],
    ["🧮", "そろばん", "72 ÷ 年利（%） ≒ お金が 倍になる 年数", 0],
    ["🦊", "きつね", "知らない リンクで 鍵や 合言葉を 入れない", 1],
    ["🛡️", "たて", "2 段階認証で、合言葉が もれても 守れる", 1],
    ["🌐", "ちきゅう", "暗号資産は 国を こえて 送れる", 1],
    ["⚖️", "てんびん", "もうけが 大きい 話ほど、大きく 損する ことも ある", 1],
    ["🔍", "むしめがね", "送る前に、送り先の アドレスを 見直す", 1],
    ["🌱", "ふたば", "同じ 額を 少しずつ 買うと、買う 値段が ならされる", 1],
    ["🐢", "かめ", "あわてて 売り買い しない", 1],
    ["🐉", "りゅう", "ビットコインの 発行の 上限は 2100 万枚", 2],
    ["🦄", "ユニコーン", "送った 暗号資産は、ふつう 取り消せない", 2],
    ["💎", "ほうせき", "1 BTC は 1 億 satoshi に 分けられる", 2]
  ];
  const RARITY = ["ふつう", "レア", "超レア"];
  /** 珍しさの出やすさ（百分率）。勝った回は レア以上が出やすい。 */
  const ODDS = { base: [72, 23, 5], win: [62, 30, 8] };
  const PITY = 10;   // この数の箱に 1 回は かならず レア以上

  /** Lv と称号。[この Lv から, 称号] */
  const TITLES = [[1, "たまご"], [2, "ひよこ"], [4, "見習い"], [6, "なかま入り"], [9, "うでっぷし"], [13, "名人"], [18, "達人"], [25, "でんせつ"]];
  /** Lv を 1 つ上げるのに要る けいけん。 */
  function xpNeed(lv) { return 20 + 10 * (Math.max(1, lv) - 1); }
  function titleOf(lv) { let t = TITLES[0][1]; for (const [from, name] of TITLES) if (lv >= from) t = name; return t; }

  /** 今日のお題（毎日同じ 3 つ。どのゲームでも数える）。 */
  const MISSIONS = [
    { id: "plays", label: "3 回 あそぶ", goal: 3 },
    { id: "wins", label: "1 回 勝つ（ゴールする）", goal: 1 },
    { id: "bests", label: "自己ベストを 出す", goal: 1 }
  ];
  const MISSION_XP = 10, ALL_MISSION_XP = 20, DUP_XP = 3;
  const MAX_GAMES = 40, TOP_N = 5, NAME_MAX = 40, SCORE_MAX = 1e9, FREEZE_MAX = 2, FREEZE_EVERY = 7;

  const nat = (x, max) => (typeof x === "number" && isFinite(x) && x > 0 ? Math.min(max || 1e12, Math.floor(x)) : 0);
  const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

  /** その時刻の、この端末の暦の日（YYYY-MM-DD）。 */
  function dayKey(d) {
    d = d instanceof Date ? d : new Date(d);
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  /** 2 つの日（YYYY-MM-DD）の間の日数。読めなければ大きな数。 */
  function daysBetween(a, b) {
    if (!isDay(a) || !isDay(b)) return 1e9;
    const u = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    return Math.round((u(b) - u(a)) / 86400000);
  }
  /** ゲームの名前をそろえる（字の数を切る・空白をつめる）。 */
  function gameName(s) {
    s = String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
    return s || "ゲーム";
  }

  /** 保存の形をそろえる（壊れた・古い形でも動く）。 */
  function normMeta(x) {
    x = x && typeof x === "object" ? x : {};
    const st = x.streak && typeof x.streak === "object" ? x.streak : {};
    const dy = x.daily && typeof x.daily === "object" ? x.daily : {};
    const book = {};
    if (x.book && typeof x.book === "object") for (let i = 0; i < STICKERS.length; i++) { const n = nat(x.book[i], 9999); if (n) book[i] = n; }
    const games = {};
    if (x.games && typeof x.games === "object") {
      const list = Object.keys(x.games).map((k) => [gameName(k), x.games[k]]).filter((e) => e[1] && typeof e[1] === "object");
      list.sort((a, b) => String(b[1].at || "").localeCompare(String(a[1].at || "")));
      for (const [k, v] of list.slice(0, MAX_GAMES)) {
        const top = (Array.isArray(v.top) ? v.top : []).filter((e) => e && typeof e === "object")
          .map((e) => ({ s: nat(e.s, SCORE_MAX), d: isDay(e.d) ? e.d : "" })).sort((a, b) => b.s - a.s).slice(0, TOP_N);
        games[k] = { plays: nat(v.plays), wins: nat(v.wins), top, at: isDay(v.at) ? v.at : "" };
      }
    }
    return {
      xp: nat(x.xp), boxes: nat(x.boxes), sinceRare: nat(x.sinceRare, PITY),
      streak: { last: isDay(st.last) ? st.last : "", n: nat(st.n, 99999), best: nat(st.best, 99999), freeze: nat(st.freeze, FREEZE_MAX) },
      daily: { day: isDay(dy.day) ? dy.day : "", plays: nat(dy.plays), wins: nat(dy.wins), bests: nat(dy.bests), paid: (Array.isArray(dy.paid) ? dy.paid : []).slice(0, MISSIONS.length).map(Boolean) },
      book, games
    };
  }

  /** けいけんの合計から、Lv・その Lv の中のけいけん・次までに要る数。 */
  function levelOf(xp) {
    let lv = 1, left = nat(xp);
    while (left >= xpNeed(lv) && lv < 999) { left -= xpNeed(lv); lv++; }
    return { lv, xp: left, need: xpNeed(lv), title: titleOf(lv) };
  }

  /** 今日の様子の 🔥（とぎれていれば 0）。today は遊んだか、keep は今日遊べば続くか。 */
  function streakNow(st, today) {
    const gap = daysBetween(st.last, today);
    if (gap === 0) return { n: st.n, today: true, risk: false };
    if (gap === 1 || (gap === 2 && st.freeze > 0)) return { n: st.n, today: false, risk: st.n > 0, freeze: gap === 2 };
    return { n: 0, today: false, risk: false };
  }

  /** 始めの画面に出す様子。 */
  function summary(m, game, today) {
    m = normMeta(m);
    const lv = levelOf(m.xp), name = gameName(game), gm = m.games[name];
    const d = m.daily.day === today ? m.daily : { plays: 0, wins: 0, bests: 0, paid: [] };
    const fire = streakNow(m.streak, today);
    return {
      lv: lv.lv, xp: lv.xp, need: lv.need, title: lv.title,
      streak: fire.n, playedToday: fire.today, streakRisk: fire.risk, freeze: m.streak.freeze,
      missions: MISSIONS.map((q, i) => ({ label: q.label, cur: Math.min(q.goal, d[q.id] || 0), goal: q.goal, done: !!d.paid[i] })),
      book: Object.keys(m.book).length, bookTotal: STICKERS.length,
      game: name, best: gm && gm.top.length ? gm.top[0].s : 0, top: gm ? gm.top.slice() : [], plays: gm ? gm.plays : 0
    };
  }

  /** 箱を 1 つ開ける。rnd は 0 以上 1 未満を返す関数。 */
  function openBox(m, win, rnd) {
    const odds = win ? ODDS.win : ODDS.base;
    let r = rnd() * 100, rare = r < odds[2] ? 2 : r < odds[2] + odds[1] ? 1 : 0;
    if (rare === 0 && m.sinceRare + 1 >= PITY) rare = 1;   // 天井
    const pool = [];
    for (let i = 0; i < STICKERS.length; i++) if (STICKERS[i][3] === rare) pool.push(i);
    const id = pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
    m.sinceRare = rare ? 0 : m.sinceRare + 1;
    m.boxes++;
    const isNew = !m.book[id];
    m.book[id] = (m.book[id] || 0) + 1;
    const s = STICKERS[id];
    return { id, icon: s[0], name: s[1], tip: s[2], rarity: rare, rarityLabel: RARITY[rare], isNew };
  }

  /**
   * 1 回遊んだ結果を足す。play は { game, score, win }。today は dayKey、rnd は乱数（テストで決められる）。
   * 返すのは { meta（保存する形）, got（その回にもらった物。ゲームの終わりの画面に出す）, sum（足したあとの様子） }。
   */
  function addPlay(meta, play, today, rnd) {
    rnd = typeof rnd === "function" ? rnd : Math.random;
    const m = normMeta(meta);
    play = play && typeof play === "object" ? play : {};
    const name = gameName(play.game), score = nat(play.score, SCORE_MAX), win = play.win === true;
    const before = levelOf(m.xp);

    // 🔥 続けた日
    const st = m.streak, gap = daysBetween(st.last, today);
    let streakUp = false, usedFreeze = false, gotFreeze = false;
    if (gap !== 0) {
      if (gap === 1) st.n++;
      else if (gap === 2 && st.freeze > 0) { st.freeze--; st.n++; usedFreeze = true; }
      else st.n = 1;
      st.last = today; streakUp = true;
      if (st.n % FREEZE_EVERY === 0 && st.freeze < FREEZE_MAX) { st.freeze++; gotFreeze = true; }
      st.best = Math.max(st.best, st.n);
    }

    // 自己ベストと順位（このゲームの、この端末の中だけ）
    const gm = m.games[name] || { plays: 0, wins: 0, top: [], at: "" };
    const oldBest = gm.top.length ? gm.top[0].s : 0;
    const newBest = score > 0 && score > oldBest;
    gm.plays++; if (win) gm.wins++; gm.at = today;
    const row = { s: score, d: today };
    gm.top.push(row);
    gm.top.sort((a, b) => b.s - a.s);
    const rankAt = gm.top.indexOf(row);
    gm.top = gm.top.slice(0, TOP_N);
    m.games[name] = gm;
    const names = Object.keys(m.games);
    if (names.length > MAX_GAMES) {   // いちばん前に遊んだゲームから消す
      names.sort((a, b) => String(m.games[a].at).localeCompare(String(m.games[b].at)));
      for (const k of names.slice(0, names.length - MAX_GAMES)) if (k !== name) delete m.games[k];
    }

    // 今日のお題
    if (m.daily.day !== today) m.daily = { day: today, plays: 0, wins: 0, bests: 0, paid: [] };
    const d = m.daily;
    d.plays++; if (win) d.wins++; if (newBest) d.bests++;
    d.paid = MISSIONS.map((q, i) => !!d.paid[i]);   // 空きの無い配列にする（空きがあると every が飛ばす）
    const cleared = [];
    let xpMission = 0;
    MISSIONS.forEach((q, i) => {
      if (!d.paid[i] && d[q.id] >= q.goal) { d.paid[i] = true; cleared.push(q.label); xpMission += MISSION_XP; }
    });
    const allDone = cleared.length > 0 && d.paid.every(Boolean);
    if (allDone) xpMission += ALL_MISSION_XP;

    // 🎁 ごほうびの箱
    const prize = openBox(m, win, rnd);

    // けいけん: 遊ぶ 5・勝つ 5・自己ベスト 5。🔥 が続くほど 1 割ずつ増える（6 日目からは 1.5 倍）。お題とかぶったシールの分は そのまま足す
    const boost = 1 + 0.1 * Math.min(5, Math.max(0, st.n - 1));
    const xpPlay = Math.round((5 + (win ? 5 : 0) + (newBest ? 5 : 0)) * boost);
    const xp = xpPlay + xpMission + (prize.isNew ? 0 : DUP_XP);
    m.xp += xp;
    const after = levelOf(m.xp);

    const got = {
      xp, boost: Math.round(boost * 10) / 10, lvUp: after.lv > before.lv, lv: after.lv, title: after.title, newTitle: after.title !== before.title,
      score, newBest, rank: rankAt >= 0 && rankAt < TOP_N ? rankAt + 1 : 0, toBest: newBest || !oldBest ? 0 : Math.max(0, oldBest - score + 1),
      streak: st.n, streakUp, usedFreeze, gotFreeze, missions: cleared, allMissions: allDone, prize,
      book: Object.keys(m.book).length, bookTotal: STICKERS.length
    };
    return { meta: m, got, sum: summary(m, name, today) };
  }

  /**
   * ゲームの終わりの画面に出す短い文（上から大事な順。max 行まで）。ゲームの側でも同じ文を作れるよう、ここで決めて渡す。
   */
  function gotLines(got, max) {
    if (!got || typeof got !== "object") return [];
    const out = [];
    if (got.newBest) out.push("🏆 自己ベスト！" + (got.rank ? "（" + got.rank + " 位）" : ""));
    else if (got.rank) out.push("🏅 この端末の " + got.rank + " 位" + (got.toBest ? "（ベストまで あと " + got.toBest + "）" : ""));
    else if (got.toBest) out.push("ベストまで あと " + got.toBest);
    const p = got.prize;
    if (p) out.push("🎁 " + p.rarityLabel + " " + p.icon + " " + p.name + (p.isNew ? "（はじめて！ 図鑑 " + got.book + "/" + got.bookTotal + "）" : "（もってる・けいけん +" + DUP_XP + "）"));
    if (p && p.isNew) out.push("💡 " + p.tip);
    out.push("✨ けいけん +" + got.xp + (got.boost > 1 ? "（🔥×" + got.boost + "）" : "") + (got.lvUp ? "　Lv " + got.lv + " に上がった！" + (got.newTitle ? "「" + got.title + "」" : "") : ""));
    if (got.missions && got.missions.length) out.push("✅ お題「" + got.missions.join("」「") + "」" + (got.allMissions ? " 全部たっせい！" : ""));
    if (got.streakUp && got.streak > 1) out.push("🔥 " + got.streak + " 日 つづけて あそんだ" + (got.usedFreeze ? "（🛌 おやすみ札を使った）" : "") + (got.gotFreeze ? "　🛌 おやすみ札 +1" : ""));
    return out.slice(0, max || 6);
  }

  /** 始めの画面に出す 3 行（3 行目は 🔥 がとぎれそうな知らせ・自己ベスト・箱の案内のどれか）。 */
  function sumLines(sum) {
    if (!sum || typeof sum !== "object") return [];
    const ms = sum.missions || [], done = ms.filter((q) => q.done).length;
    const next = ms.find((q) => !q.done);
    const a = "Lv " + sum.lv + "「" + sum.title + "」 けいけん " + sum.xp + "/" + sum.need;
    const b = "🔥 " + sum.streak + " 日　📒 図鑑 " + sum.book + "/" + sum.bookTotal + "　✅ お題 " + done + "/" + ms.length + (next ? "：" + next.label : "");
    let c = "";
    if (sum.streakRisk) c = "🔥 今日 あそぶと " + (sum.streak + 1) + " 日（とぎれると 1 から）";
    else if (sum.best) c = "🏆 このゲームの 自己ベスト " + sum.best;
    else c = "🎁 1 回 あそぶごとに ごほうびの箱が 1 つ 開く";
    return [a, b, c];
  }

  const api = { STICKERS, RARITY, ODDS, PITY, TITLES, MISSIONS, MAX_GAMES, TOP_N, xpNeed, titleOf, dayKey, daysBetween, gameName, normMeta, levelOf, summary, openBox, addPlay, gotLines, sumLines };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL_META = api;
})(typeof window !== "undefined" ? window : globalThis);
