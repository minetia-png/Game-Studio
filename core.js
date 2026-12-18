// ゲーム工房（game_studio/。Issue #38）の、DOM に触らない部品。
// 送り先は Anthropic の Messages API と、「📡 コードで送る」のつなぎ方の受け渡しの中継（#157）だけ（ページの CSP でも connect-src をそこだけに絞る）。キーは URL に入れない。
// ブラウザでは window.CL_GAME に、Node（テスト）では module.exports に出す。
(function (root) {
  "use strict";

  // アプリのバージョン（#44 の返事）。sw.js の VERSION と同じ文字にする（テストで確かめる）。中身を変えたら両方を上げる。
  const APP_VERSION = "crypto_lab_game-v62";
  /** sw.js の中身から VERSION を読む。読めなければ null。 */
  function parseSwVersion(text) {
    const m = /const VERSION = "([^"]+)"/.exec(String(text || ""));
    return m ? m[1] : null;
  }
  /** 人に見せる短い形（crypto_lab_game-v19 → v19）。 */
  function shortVersion(v) {
    return String(v || "").replace(/^crypto_lab_game-/, "");
  }

  const ENDPOINT = "https://api.anthropic.com/v1/messages";
  const MAX_HTML = 2 * 1024 * 1024;
  const MAX_TOKENS = 16000;
  const MAX_INSTRUCTION = 4000;
  // 返事が出力の上限（MAX_TOKENS）で切れたら、続きを頼んでつなぐ回数（#49）。最初の 1 回と合わせて最大 3 回送る。
  const MAX_CONTINUE = 2;
  const CONTINUE_PROMPT = "返事が出力の上限で途中で切れました。前置きや説明、コードの囲みの書き出し（```html）を付けず、切れた文字のすぐ続きから書いてください。前に書いた所は繰り返さないでください。HTML を書き終えたら ``` で閉じてください。";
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

  // 音が鳴り始めるための書き方（#122）: AI が全部書くゲームでも、スマホで音が出るようにする
  const AUDIO_HOW = "AudioContext は、指を離したとき（canvas と window の両方の pointerup・touchend・click）に作り、state が running でなければそのたびに resume() する（失敗しても遊びは止めない）。";
  const SYSTEM_LINES = [
    "あなたは、スマホのブラウザで遊ぶ 1 枚の HTML のゲームを、利用者の指示に合わせて作る・作り変える係です。",
    "完全な HTML を 1 つだけ、```html で始まり ``` で終わるコードの囲みで返してください。",
    "決まり:",
    "- CSS と JavaScript は、そのファイルの中に書く。外のファイル・外の URL・ネットへの通信（fetch・XMLHttpRequest・WebSocket・外の画像やフォント）は使わない。絵は canvas か SVG か CSS で描く。",
    "- この HTML は sandbox の iframe（allow-scripts だけ）の中で動く。localStorage・cookie・IndexedDB・window.open・alert・confirm・prompt・フォームの送信は使えない。",
    "- 操作はタップ（pointer のイベント）でできるようにし、PC ではクリックとスペースキーでもできるようにする。画面いっぱいに出し、縦向きと横向きのどちらでも遊べるようにする。",
    "- 1 回の遊びは短く（15 秒から 1 分ほど）、終わったらタップでもう一度遊べるようにする。",
    "- 作り変えのときは、指示されていない所は残す・壊さない。",
    "- 画面の文は日本語。",
    "- コードは短く保つ（長いコメントや空行を減らし、同じ処理はまとめる）。",
    "- コードの囲みの前に、何を変えたかを 3 行までで書く。",
    // Issue #104: 遊んで気持ちよいゲームにするための作り方（ゲームの手ごたえ〔game feel・juice〕として広く知られた工夫）
    "遊んで気持ちよくするための作り方（新しく作るときは必ず、作り変えのときは壊さない範囲で）:",
    "- 作り: 状態は「始めの画面 → 遊ぶ → 終わり」。requestAnimationFrame で回し、こまの間の秒（dt、0.05 秒まで）で動かす。canvas は devicePixelRatio（2 まで）に合わせ、毎こま画面の大きさを確かめる。",
    "- 遊びの芯を 1 つに決め（例: アクションなら 走る・跳ぶ・よける）、それを気持ちよくすることに集中する。操作は 1〜3 つまで（画面にボタンを描くと頼まれたときは、そのボタン）。",
    "- 音を付けるとき: Web Audio でその場で作る。" + AUDIO_HOW,
    "- 押したらすぐ反応する: どの操作にも、その場で音と見た目の返事を出す。跳ぶ・撃つは押した瞬間に動かし、着く少し前の押しも受ける（先行入力）。",
    "- 手ごたえ: 当たったら画面を少し揺らし、0.05〜0.1 秒だけ止め（ヒットストップ）、色を光らせ、粒を飛ばす。取ったら粒と「+1」を浮かべ、続けて取ると音を上げる（コンボ）。動きは少しなめらかに追いかけさせる（急に跳ばない）。",
    "- 公平さ: 危ない物は先に見せる。かならず通れる道を残す。自分の当たり判定は見た目より少し小さく、当たったあとは 1 秒ほど無敵にする。",
    "- むずかしさ: 始めの数秒はやさしく、だんだん速く・多くする。ゴールまでの道のりか残り時間を見せる。",
    "- 見やすさ: 主役と危ない物ははっきり違う色・形にし、背景より目立たせる。点・残り・❤ は画面の上の端にまとめる。",
    "- 返す前に、使っている変数と関数がどれも決まっているか、名前がぶつかっていないか（同じ名前の var と function など）を読み直す。"
  ];
  const SYSTEM = SYSTEM_LINES.join("\n");
  // 決まりだけ（面白さの作り方の前まで）。fun.md が読めたときは、作り方をそちらに替える（#104 の返事）
  const SYSTEM_BASE = SYSTEM_LINES.slice(0, SYSTEM_LINES.findIndex((l) => l.startsWith("遊んで気持ちよく"))).join("\n");

  // ---- 面白さの基準（game_studio/fun.md。Issue #104 の返事、2026-12-06） ----
  // repo に置いた Markdown を、AI に頼むたびに前書きへ足す。直せば次の版から AI の作り方が変わる（コードを直さなくてよい）。
  // 読めないとき（古い取り置き・通信なしで初めて開いた など）は、SYSTEM に書いた作り方をそのまま使う。
  const FUN_MAX = 6000;
  const FUN_HEAD = "## 面白さの基準（このアプリの repo の fun.md。作るとき・作り変えるときに従う）\n";
  /** fun.md の中身を、前書きに足せる形にする（HTML のコメントを外し、長さを確かめる）。使えなければ null。 */
  function normFun(text) {
    if (typeof text !== "string" || /^\s*<(!doctype|html)/i.test(text)) return null;   // 通信なしで index.html が代わりに返ったとき
    const t = text.replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n").trim();
    return t.length >= 50 && t.length <= FUN_MAX ? t : null;
  }
  /** 全部書いてもらうときの前書き。fun.md が使えれば、作り方をそれに替える。 */
  function gameSystem(fun) { const f = normFun(fun); return f ? SYSTEM_BASE + "\n\n" + FUN_HEAD + f : SYSTEM; }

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

  // 土台のゲームの始めの画面の「🤖 AI に作ってもらう」（#72）: ここからランダムに 3 つ選んでボタンにし、押すと 3D・音付きの新しいゲームを頼む。
  // 前の 9 つが Issue の例、後ろの 6 つはこちらで足したもの。そのあと カメラ（#138）と、レトロの 5 つ（ブロックくずし・ピンボール・レトロシューティング・ヘビゲーム・パドルテニス。#152）を足した。
  const GENRES = [
    "アクション", "RPG", "シミュレーション", "アドベンチャー", "シューティング", "パズル", "スポーツ・レース", "音楽・リズム", "テーブル・カード",
    "落ちもの", "タワーディフェンス", "格闘", "ホラー", "脱出", "釣り",
    "カメラ",   // #138: カメラに うつった 自分の動きで 遊ぶ
    "ブロックくずし", "ピンボール",   // #152: レトロなゲーム
    "レトロシューティング", "ヘビゲーム", "パドルテニス"   // #152 の返事: レトロなゲームを さらに 3 つ
  ];
  /** GENRES から重ならずに n 個を選ぶ。rnd は 0 以上 1 未満を返す関数（テストで差し替える）。 */
  function pickGenres(n, rnd) {
    const r = rnd || Math.random;
    const a = GENRES.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, Math.max(0, Math.min(n, a.length)));
  }
  // ジャンルごとの遊びの芯と、画面の向き（Issue #121 の返事、2026-12-08）。サンプル（samples.js）の型と同じ仕組み。
  // 前は どのジャンルにも「透視投影・奥行き・カメラの動き」を頼んでいて、AI が全部書くと どれも「奥へ進んでいく」画面になった。
  const GENRE_PLAY = {
    "アクション": "横から見た 1 対 1 の アクション（対戦格闘の形）。画面の下に ◀ ▶（押している間 歩く）と ジャンプ・パンチ・キック・必殺 のボタンを描いて、ボタンで動かす。上に 2 人の体力の棒、あいてと反対へ押すと ガード、わざの前の予告、コンボ、必殺のゲージ。画面は 横から",
    "RPG": "ターン制の戦い（こうげき・まほう・かいふくを選ぶ。あいては次の手を先に見せる）。画面は 正面から見た あいて",
    "シミュレーション": "お店をまわす（注文・同時に作る・待てる時間の棒・早いほどチップ）。画面は お店の中を 見わたす",
    "アドベンチャー": "探検（分かれ道や部屋を 手がかりを読んで選び、宝・かぎ・わなに会う）。画面は 先の道を見る",
    "シューティング": "敵の波を うち落とす（自分を動かし、かたい敵とボス）。画面は 上か奥から 敵が来る",
    "パズル": "盤の上で考える（並べる・そろえる・順番をおぼえる）。画面は 盤を 正面か上から",
    "スポーツ・レース": "走って よけて 追いぬく。画面は 奥へのびるコース",
    "音楽・リズム": "流れてくる印を 拍に合わせてタップ（判定・コンボ）。画面は 光る道か 舞台",
    "テーブル・カード": "トランプなどの台の遊び（手札を見て ひく・とめる などを選ぶ）。画面は 机の上を 見下ろす",
    "落ちもの": "落ちてくる物を 盤に積み、そろえて消す・連鎖。画面は 盤を 正面から",
    // #186: 「上から見た地図」とだけ書いていたら、3 本の まっすぐな道を 奥から来る形（シューティングやレースと同じ見た目）になった。道の形と置き方まで書く
    "タワーディフェンス": "曲がった道の わきの 空き地に 塔を置いて強くし、波で来る敵から守る（お金・届く範囲の輪・波の予告・速い敵と かたい敵・波が進むと 入口が増える）。画面は 真上から見た 地図で、敵は 何度も曲がる 1〜2 本の道を 城へ進む（まっすぐな列を 奥から 手前へ来る形にしない）",
    "格闘": "1 対 1 の読み合い（ガード・こうげき・つかみ・必殺のゲージ）。画面は 横か正面から見た 2 人",
    "ホラー": "見つからずに進む（気配のあと 見ている間は動かない・明かりで追いはらう）。画面は 暗い廊下や部屋",
    "脱出": "部屋を調べて 道具と暗号を見つけ、とびらをあける。画面は 部屋を 見わたす",
    "釣り": "投げる・合わせる・糸の張りを見て巻く。画面は 水面と 釣り場",
    "カメラ": "前のカメラ（getUserMedia の facingMode: user）に うつった 自分の体を動かして、画面に出る的に さわる（前のこまとの明るさの差で 動いた所を見つける）。カメラは 始めのタップのあとに頼み、使えない・断られたときは 指のタッチで遊べるようにする。映像は この画面の中だけで使い、送らない・残さない。画面は 左右反転して うすく出した 自分の映像",
    "ブロックくずし": "レトロな ブロックくずし（下のパドルを 指でなぞって 左右に動かし、玉を はね返して 上に並んだ ブロックを 全部こわす。パドルに当たる場所で はね返る向きが変わる・かたいブロック・落ちてくる パワーアップ・面が進むほど速い）。画面は 正面から見た 平らな盤（昔の ゲーム機のような 暗い地に 明るい色）",
    "ピンボール": "レトロな ピンボール（左右の フリッパーで 玉を 打ち返し、バンパーや 的に 当てて点を取る。玉は 重力で落ち、壁で はね返る。続けて当てると コンボ・的を全部で ジャックポット。左をタップで 左のフリッパー、右で 右）。画面は 上から見た たてに長い台",
    "レトロシューティング": "レトロな 固定画面のシューティング（敵が 何段にも ならんで 横に動き、はしに着くたびに 1 段おりてくる。数が減るほど 速い。自分は 下で 左右に動いて うつ。敵の弾・弾をふせぐ かべ・ときどき 上を横切る ボーナス・全部たおすと 次の面）。題名・敵・絵は 新しく考える。画面は 正面から見た 平らな夜空",
    "ヘビゲーム": "レトロな ヘビのゲーム（ヘビが 升目の上を 止まらずに進み、えさを食べるたびに のびる。かべと 自分の体に ぶつかると ミス。左右のタップで 曲がる。のびるほど 速い）。画面は 上から見た 升目の盤",
    "パドルテニス": "レトロな パドルのテニス（上下に 1 つずつの パドルで 玉を 打ち合い、あいての うしろへ 通すと 点。あいては コンピューター。パドルに当たる場所で 向きが変わり、ラリーが続くほど 速い。パドルは 指でなぞって動かす）。画面は 上から見た 平らなコート"
  };
  /** ジャンルのボタンで送る指示（新しく作る）。GENRES に無いジャンルは null。 */
  function genreInstruction(genre) {
    if (!GENRES.includes(genre)) return null;
    return "ジャンル「" + genre + "」のゲームを新しく 1 つ作ってください。題名・主人公・世界は自由に決めてよい。\n" +
      "- 遊びの芯: " + GENRE_PLAY[genre] + "。そのジャンルで人気のゲームに共通するこの仕組みを芯にし、手ごたえ（音・揺れ・粒・コンボ）を付けて気持ちよくする。\n" +
      "- 見た目は、上に書いた そのジャンルに合う向きで描く。ほかのジャンルと同じ「奥へ進んでいく」画面にしない（奥へ進むのは そう書いたジャンルだけ）。" +
      "絵は canvas の 2D で、平らでよい（WebGL は使わない。奥へのびる画面も 2D の大きさの違いで描く）。\n" +
      // Issue #137: 一から作るときに 終わらない・長い。待ちのほとんどは AI が書く量なので、条件を減らして短く書いてもらう
      "- 早く返すことを大事にする。遊びの芯 1 つに絞り、HTML 全体で 300 行ほどまでの短いコードにする（凝った演出・面・設定の画面は足さない）。\n" +
      "- 音を付ける。BGM と効果音を Web Audio でその場で作る（音のファイルは使わない）。音は最初のタップのあとに鳴らし始め、画面の隅の 🔊 で消す・戻すができるようにする。" + AUDIO_HOW + "\n" +
      "- 始めの画面に題名と遊び方を短く出し、タップで始める。";
  }

  // ---- サンプルのゲームを少し書き換えてもらう（Issue #90） ----
  // ジャンルのボタンは、前は AI に HTML を全部書かせていた（出力が長く、1〜3 分かかる）。
  // かかる時間のほとんどは AI が書く量で決まるので、はじめから入れてあるサンプル（samples.js）を送り、
  // 「書き換える所だけ」を組で返してもらって、この端末でサンプルに当てはめる。返事が短いぶん早い。
  const SAMPLE_MAX_TOKENS = 3000;
  const EDIT_OPEN = "<<<<<<< 元", EDIT_MID = "=======", EDIT_CLOSE = ">>>>>>> 新";  const SYSTEM_SAMPLE = [
    "あなたは、スマホのブラウザで遊ぶ 1 枚の HTML のゲームのサンプルを、少しだけ書き換えて別のゲームに仕上げる係です。早く返すことがいちばん大事です。",
    "HTML の全体は返さないでください。書き換える所だけを、次の形の組で返してください（8 組まで。書き換えたあとの行は合わせて 60 行まで）。",
    EDIT_OPEN,
    "（今の HTML にある行を、空白も含めて 1 文字も変えずに写す。HTML の中で 1 か所だけに当たるように、行をまるごと写す）",
    EDIT_MID,
    "（置き換えたあとの行）",
    EDIT_CLOSE,
    "決まり:",
    "- 主に、始めのほうの「var CFG = { … }」の中の値（題名 title・遊び方の文 how・絵文字・色・速さ・数・BGM の音の並び bgm）を変えて、ジャンルに合う新しい題名と世界にする。値の名前と形（文字列・数・配列）は変えない。行の終わりの , を落とさない。",
    "- 背景は「場面」の関数（var scene）がジャンルに合わせて描いている（#121）。場面の作りは変えず、色（sky・ground・road・line）と絵文字 side で新しい世界に合わせる。",
    "- 余裕があれば、「ゲームの決まり」のコードに小さな工夫を 1 つだけ足してよい（10 行まで）。関数と変数の名前・全体の作りは変えない。JavaScript として正しく動くことを必ず確かめる。",
    "- 手ごたえの部品は共通の部品にある（取ったとき gotIt(x, y, z, 文字)・当たったとき ouch(x, y, z)・粒 burst(x, y, z, 色, 数)・浮かぶ文字 pop(文字, x, y, z, 色)・揺れ quake(大きさ, 秒)・コンボの音 chime(数)・コンボの表示 showCombo(数)・地面の輪 ring(x, z, 色, 大きさ)）。工夫を足すときはこれを使い、同じ名前の変数や関数を新しく作らない。",
    "- 場面の見た目と Web Audio の音は残す。外の URL・通信・localStorage・alert は足さない。",
    "- 画面の文は日本語。",
    "- 組の前に、何を変えたかを 2 行までで書く。ほかの説明は書かない。"
  ].join("\n");
  /** サンプルを書き換えてもらうときの前書き。fun.md が使えれば後ろに足す（小さな工夫を選ぶときの基準）。 */
  function sampleSystem(fun) { const f = normFun(fun); return f ? SYSTEM_SAMPLE + "\n\n" + FUN_HEAD + f : SYSTEM_SAMPLE; }
  /** ジャンルのボタンで作った作品に残す指示の文（さくひん に出る）。GENRES に無いジャンルは null。 */
  function sampleInstruction(genre) {
    if (!GENRES.includes(genre)) return null;
    return "ジャンル「" + genre + "」のサンプルのゲームを、少しだけ書き換えて別のゲームにしてください。\n" +
      "題名と世界（絵文字・色・文・BGM）を新しくし、手ごたえ（速さ・数）を少し変える。場面の見た目と Web Audio の音は残す。";
  }
  // ---- 作る前に人気のゲームを調べる（Issue #104 の返事、2026-12-06） ----
  // Anthropic の API のウェブ検索（web_search）を使う。検索は Anthropic のサーバーが行うので、この端末の送り先は今と同じ（api.anthropic.com だけ）。
  // 検索 1 回ごとに費用（SEARCH_USD）と、読んだ結果の入力トークンの分がかかる。せってい で入れたときだけ使う（既定は切）。
  const SEARCH_MAX_USES = 3;
  const SEARCH_USD = 0.01;
  const SEARCH_IN_TOKENS = 20000;   // 検索 1 回で読む結果の入力トークンの見込み（予算の見積もりに使う。測った値ではない）
  const WEB_SEARCH_TOOL = { type: "web_search_20250305", name: "web_search", max_uses: SEARCH_MAX_USES };
  const MAX_PAUSE = 2;              // 検索が長く、サーバーが途中で止めた（pause_turn）ときに続きを頼む回数
  const SEARCH_NOTE = [
    "",
    "ウェブ検索（web_search）が使えます。作る前に、そのジャンルの人気のゲームのランキングや、長く遊ばれている名作の評判を 1〜3 回だけ調べてください。",
    "- 調べた中から、面白さの理由（遊びの芯・手ごたえ・むずかしさの上げ方・遊ぶたびに変わる所など）を 1〜2 つ選び、このゲームの仕組みに取り入れる。",
    "- まねるのは遊び方の仕組みだけ。実在のゲームの名前・キャラクター・絵・音楽・ステージはまねしない（題名も主人公も新しく作る）。",
    "- 調べた文を長く書き写さない。何を取り入れたかを、変えたことの説明の 1 行に短く書く。"
  ].join("\n");
  function searchOn(s) { return !!(s && s.webSearch === true); }
  /**
   * ジャンルのボタンで 一から作るか（#121 の返事で足した）。Issue #137「処理が終わらない」で既定を切に戻した（サンプルから早く作る）。
   * 前の版は fromScratch: true を設定に保存していたので、名前を genreScratch に替え、true と決めたときだけ入にする。
   */
  function scratchOn(s) { return !!(s && s.genreScratch === true); }
  /** 調べるときの前書き（元の前書きに SEARCH_NOTE を足す）。 */
  function searchSystem(system, search) { return search ? system + "\n" + SEARCH_NOTE : system; }
  /** 調べるときに足しうる、いちばん多いドル（検索の費用＋読んだ結果の入力）。 */
  function searchMaxCost(model) {
    const p = priceOf(model, SEARCH_MAX_USES * SEARCH_IN_TOKENS);
    return SEARCH_MAX_USES * (SEARCH_USD + SEARCH_IN_TOKENS * p[0] / 1e6);
  }
  /** 止まった（pause_turn）返事の続きを頼むときの messages。返事の中身（検索の結果を含む）をそのまま assistant に置く。 */
  function pauseMessages(user, content) {
    return [{ role: "user", content: user }, { role: "assistant", content }];
  }

  /** サンプルを少し書き換えてもらうときに送る文。 */
  function sampleMessage(genre, html) {
    return "## サンプルのゲームの HTML\n```html\n" + html + "\n```\n\n## 頼み\n" + sampleInstruction(genre);
  }
  /**
   * 返事の「書き換えの組」を HTML に当てはめる。当たらない組は飛ばす（空白の違いだけなら、前後の空白を外して当てる）。
   * 1 つも当たらない・当てたら HTML の形が壊れたときは、元のまま返す（サンプルはそのまま遊べる）。
   * 返すのは { html, note（何を変えたか）, applied（当てた数）, failed（飛ばした数） }。
   */
  function applyEdits(html, text, opt) {
    const src = String(html);
    const t = String(text || "").replace(/\r\n/g, "\n");
    const re = /<{5,}[^\n]*\n([\s\S]*?)\n={5,}[ \t]*\n([\s\S]*?)\n?>{5,}[^\n]*/g;
    const onlyCfg = !!(opt && opt.onlyCfg);   // 設定（var CFG = { … }）の中の書き換えだけを当てる（試運転でエラーが出たとき。#104 の返事）
    let out = src, applied = 0, failed = 0, first = -1, m;
    while ((m = re.exec(t))) {
      if (first < 0) first = m.index;
      let find = m[1], put = m[2];
      let at = find ? out.indexOf(find) : -1;
      if (at < 0 && find.trim()) { find = find.trim(); put = put.trim(); at = out.indexOf(find); }
      if (at >= 0 && onlyCfg) {
        const s = out.indexOf("var CFG = {"), e = s < 0 ? -1 : out.indexOf("\n};", s);
        if (s < 0 || e < 0 || at < s || at + find.length > e + 3) { failed++; continue; }
      }
      if (at < 0) { failed++; continue; }
      out = out.slice(0, at) + put + out.slice(at + find.length);
      applied++;
    }
    if (applied && (out.length > MAX_HTML || !/<script>[\s\S]*<\/script>/.test(out) || out.indexOf("<canvas") < 0)) {
      out = src; failed += applied; applied = 0;
    }
    let note = (first < 0 ? t : t.slice(0, first)).replace(/```[a-z]*\s*$/, "").trim().slice(0, 300);
    if (!applied) note = "（AI の書き換えが当てはまらなかったので、サンプルのままです）";
    else if (failed) note += "\n（当てはまらなかった書き換え " + failed + " つは飛ばしました）";
    return { html: out, note, applied, failed };
  }

  // ---- 試運転（Issue #104 の返事、2026-12-06「品質を落とさずにクオリティを上げる工夫」） ----
  // できたゲームを、作品にする前に つくる のカードの中の小さな枠で数秒動かし、真ん中を何度か押して、起きたエラーを集める。
  // エラーが出たら、全部書いてもらったゲームは AI に 1 回だけ直してもらう（その分の費用がかかる）。
  // サンプルからのゲームは、費用をかけずに「設定の書き換えだけ」→「サンプルのまま」と戻す（どちらも動くのを確かめてある形）。
  const TRIAL_MS = 3000;
  const TRIAL_MAX_ERRORS = 5;
  /** 集めたエラーの文をそろえる（重なりを外し、長さと数を絞る）。 */
  function trialErrors(list) {
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const s = String(x || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (s && !out.includes(s)) out.push(s);
      if (out.length >= TRIAL_MAX_ERRORS) break;
    }
    return out;
  }
  /** 試運転でエラーが出たゲームを直してもらう指示。 */
  function fixInstruction(errors) {
    return "このゲームをブラウザで試しに動かし、画面の真ん中を何度か押すと、次のエラーが出ました。原因を探して直してください。" +
      "遊び方・見た目・題名など、エラーに関係しない所は変えないでください。\n" + trialErrors(errors).map((e) => "- " + e).join("\n");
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
      body: Object.assign(
        { model, max_tokens: o.maxTokens || MAX_TOKENS, system: o.system || SYSTEM, messages: o.messages || [{ role: "user", content: user }] },
        Array.isArray(o.tools) && o.tools.length ? { tools: o.tools } : {}   // 調べるとき（#104 の返事）だけ道具を付ける
      )
    };
  }

  // 出力の上限で切れたときの説明（#49）。送ったファイルの大きさや時間切れではなく、AI が 1 回に書ける量を超えたということ。
  const CUT_MESSAGE = "AI の返事が長すぎて、続きを頼んでも書き終わりませんでした（1 回に書ける量の上限 × " + (MAX_CONTINUE + 1) +
    " 回）。作品は作っていません。指示を小さく分けるか、「新しく作る」でもっと小さなゲームにしてください";

  // ほかのアプリへ切り替えて通信が切れたとき（#74）: スマホは裏に回ったページの通信を切ることがある（iPhone では「Load failed」）。
  // 画面が隠れた間に切れた通信だけ、戻ってきてから同じ頼みを送り直す（MAX_RESEND 回まで）。隠れていないときの失敗は送り直さない。
  const MAX_RESEND = 2;
  function shouldResend(wasHidden, tries) {
    return !!wasHidden && tries < MAX_RESEND;
  }
  const LOST_MESSAGE = "ほかのアプリへ切り替えている間に、AI との通信が切れました（送り直しても " + MAX_RESEND +
    " 回切れました）。作品は作っていません。この画面を開いたままにして、もう一度送ってください";

  /** Messages API の返事から文と、出力の上限で切れたか（cut）を取り出す（#49）。 */
  function readReply(v) {
    v = v || {};
    const text = (Array.isArray(v.content) ? v.content : []).map((b) => (b && b.type === "text" && typeof b.text === "string" ? b.text : "")).join("");
    return { text, cut: v.stop_reason === "max_tokens", paused: v.stop_reason === "pause_turn" };
  }

  /** Messages API の返事から文を取り出す。途中で切れたときは投げる（続きを頼まない呼び方。10 問テストの見立てなど）。 */
  function readText(v) {
    const r = readReply(v);
    if (r.cut) throw new Error("AI の返事が長すぎて途中で切れました（AI が 1 回に書ける量の上限に着いた）。指示を小さく分けるか、ほかのモデルで試してください");
    return r.text;
  }

  /** 切れた返事の続きを頼むときの messages（#49）。前の返事を assistant に置き、続きを頼む。 */
  function continueMessages(user, partial) {
    return [
      { role: "user", content: user },
      { role: "assistant", content: String(partial).replace(/\s+$/, "") },
      { role: "user", content: CONTINUE_PROMPT }
    ];
  }

  /** 続きを前の文につなぐ（#49）。頼んでも付いてくる囲みの書き出しを外し、前の終わりと重なる所（20 字以上）は 1 つにする。 */
  function joinContinuation(prev, more) {
    prev = String(prev);
    more = String(more).replace(/^\s*```html[^\n]*\n/, "");
    // 送るときは終わりの空白を外している（API の決まり）ので、重なりは外した形で探す。外した空白はそのまま残す
    const head = prev.replace(/\s+$/, "");
    const max = Math.min(2000, head.length, more.length);
    for (let k = max; k >= 20; k--) {
      if (head.endsWith(more.slice(0, k))) return head + more.slice(k);
    }
    return prev + more;
  }

  /**
   * AI の返事から「何を変えたか」と HTML を取り出す。取り出せなければ投げる。
   * 囲みの書き方の揺れも受ける（#189）: ```HTML・```htm・言葉の無い ``` のすぐ後が <!DOCTYPE か <html のもの・
   * 囲みが無く <!DOCTYPE html> か <html> から </html> まで書いたもの。囲みが閉じていなくても </html> があれば、そこまでを使う。
   * HTML がまったく無いときは、err.noHtml を立てて投げる（app.js が 1 回だけ HTML を頼み直す）。
   */
  function splitReply(text) {
    text = String(text || "");
    // いちばん後ろの </html> の終わりの位置（無ければ -1）
    const lastClose = (s) => { const m = /<\/html\s*>(?![\s\S]*<\/html\s*>)/i.exec(s); return m ? m.index + m[0].length : -1; };
    let start = -1, body = 0;
    const tagged = /```[ \t]*html?\b[^\n]*\n?/i.exec(text);
    if (tagged) { start = tagged.index; body = start + tagged[0].length; }
    else {
      const bare = /```[ \t]*\n\s*(?=<!doctype|<html)/i.exec(text);
      if (bare) { start = bare.index; body = start + bare[0].length; }
    }
    let html;
    if (start >= 0) {
      const rest = text.slice(body);
      const end = rest.lastIndexOf("```");
      const close = lastClose(rest);
      if (end >= 0) html = rest.slice(0, end);
      else if (close >= 0) html = rest.slice(0, close);
      else throw new Error("AI の返事の HTML の囲みが閉じていませんでした");
    } else {
      const open = text.search(/<!doctype html|<html[\s>]/i);
      const close = lastClose(text);
      if (open < 0 || close <= open) {
        const err = new Error("AI の返事に HTML の囲み（```html）がありませんでした");
        err.noHtml = true;
        throw err;
      }
      start = open;
      html = text.slice(open, close);
    }
    html = html.trim();
    if (!html || html.indexOf("<") < 0) throw new Error("AI の返事の HTML が空でした");
    if (html.length > MAX_HTML) throw new Error("AI の返事の HTML が大きすぎます（2 MB まで）");
    return { note: text.slice(0, start).trim(), html };
  }

  // HTML の無い返事（説明や質問だけ・調べた結果だけ）が来たとき、1 回だけ添えて頼み直す文（#189）
  const NO_HTML_PROMPT = "\n\n（前に頼んだときの返事には、ゲームの HTML がありませんでした。質問や説明は要りません。" +
    "分からない所は自分で決めて、1 つの HTML ファイルの全部を ```html と ``` で囲んで書いてください）";

  /** 履歴の 1 件。n は 1 から。from は元にした版（新しく作ったときは null）。 */
  function makeVersion(n, o) {
    return {
      n,
      at: o.at,
      model: o.model,
      // import ＝ファイルから取り込んだ作品（#125）。AI は作っていないので、元の作品は無い
      mode: o.mode === "new" ? "new" : o.mode === "import" ? "import" : "change",
      from: o.mode === "new" || o.mode === "import" ? null : o.from,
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
    if (v.mode === "import") return "ファイルから取り込んだ";
    return v.mode === "new" ? "新しいゲームとして作った" : "作品 " + v.from + " を作り変えた";
  }

  // ---- 作品をファイルで送る・取り込む（#125） ----
  // 作品は 1 枚の HTML（外の住所を読まない）なので、そのままファイルにすれば、開くだけで遊べる。この app からはどこへも送らない
  // （共有の画面かダウンロードでファイルを渡すだけ。メールに付けるのは人）。ファイルに入れるのはゲームの HTML と下の目印だけで、
  // 指示の文・AI のメモ・モデル・日時・API キーは入れない。
  const EXPORT_MARK = "<!-- ゲーム工房（Game Studio）の作品。このファイルをブラウザで開くと、そのまま遊べます。ゲーム工房の「さくひん」の「📥 取り込む」で読むと、自分の作品に足せます。 -->";

  /** ファイルにする HTML（作品の HTML の後ろに目印のコメントを 1 つ）。 */
  function exportHtml(v) {
    const html = String((v && v.html) || "").split(EXPORT_MARK).join("").replace(/\s+$/, "");
    return html + "\n" + EXPORT_MARK + "\n";
  }

  /** ファイルの名前（英数字だけ。メールや端末で化けないように）。 */
  function exportFileName(v) {
    const n = v && Number.isInteger(v.n) && v.n >= 0 ? v.n : 0;
    return "game_studio_sakuhin_" + n + ".html";
  }

  /** HTML の <title> の中身（無ければ ""）。 */
  function htmlTitle(html) {
    const m = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(String(html || ""));
    return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 60) : "";
  }

  /**
   * 取り込むファイルの中身を確かめる。{ html, title } を返し、使えなければ断る。
   * 目印のコメントは外す（作り変えるときに AI へ送らない・もう一度送るときに 2 つ付かない）。
   */
  function importCheck(text, fileName) {
    if (typeof text !== "string") throw new Error("ファイルを読めませんでした");
    const html = text.replace(/^﻿/, "").split(EXPORT_MARK).join("").trim();
    if (!html) throw new Error("ファイルが空でした");
    if (html.length > MAX_HTML) throw new Error("ファイルが大きすぎます（2 MB まで）");
    if (html.indexOf("\u0000") >= 0 || !/<(html|body|script|canvas)[\s>]/i.test(html)) throw new Error("ゲームの HTML ファイルではないようです");
    const base = String(fileName || "").replace(/^.*[\\/]/, "").replace(/\.html?$/i, "").trim().slice(0, 60);
    return { html, title: htmlTitle(html) || base || "取り込んだゲーム" };
  }

  // ---- コードで直接送る（Issue #157） ----
  // 作品の HTML を、端末どうしの直接の通信（WebRTC のデータの通り道）で送る。つなぎ方の情報の受け渡しだけを、
  // 登録の要らない無料の中継（PeerJS の公開サーバー）に頼む。作品の中身は端末どうしで直接（つながらないときは PeerJS の公開の TURN が
  // 暗号のまま中継する。中継は中身を読めない）。中継のサーバーは PeerJS の決まり（WebSocket・OFFER/ANSWER/CANDIDATE）で話す。
  const P2P_HOST = "0.peerjs.com";
  const P2P_KEY = "peerjs";
  const P2P_PREFIX = "crypto-lab-game-";   // 公開の中継を使うほかの app の名前とぶつからないための頭
  const P2P_ICE = [
    { urls: "stun:stun.l.google.com:19302" },
    // UDP の 3478 番を止める回線では、同じ TURN に TCP でも頼む（#165。広場で「中継（TURN） 0」だった。送り先は増えない）
    { urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478", "turn:eu-0.turn.peerjs.com:3478?transport=tcp", "turn:us-0.turn.peerjs.com:3478?transport=tcp"], username: "peerjs", credential: "peerjsp" }
  ];
  const P2P_CODE_CHARS = "abcdefghjkmnpqrstuvwxyz23456789";   // 見まちがえやすい i l o 0 1 を外す
  const P2P_CODE_LEN = 8;
  // 1 回に送る字の数。データの通り道の 1 回の上限（端末によっては 64 KB）より十分小さく。
  // 広場ではもう一度包む（字が増える）ので、日本語ばかりでも 64 KB を超えないよう 8000 にした（#157 の広場で 16000 から下げた）
  const P2P_CHUNK = 8000;
  const P2P_WAIT_MS = 10 * 60 * 1000;     // 送る側がコードを出して待つ長さ

  /** 送るためのコード（8 字。31 字から選ぶので約 8.5 × 10^11 とおり）。randomValues は Uint32Array を埋める関数（crypto.getRandomValues）。 */
  function p2pCode(randomValues) {
    const n = P2P_CODE_LEN;
    const buf = new Uint32Array(n);
    if (typeof randomValues === "function") randomValues(buf);
    else for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 0x100000000);
    let s = "";
    for (let i = 0; i < n; i++) s += P2P_CODE_CHARS[buf[i] % P2P_CODE_CHARS.length];
    return s;
  }
  /** 打った・貼ったコードをそろえる。使えなければ ""。 */
  function p2pNormCode(text) {
    const s = String(text || "").toLowerCase().replace(/[\s\-ー－]/g, "");
    if (s.length !== P2P_CODE_LEN) return "";
    for (const ch of s) if (P2P_CODE_CHARS.indexOf(ch) < 0) return "";
    return s;
  }
  /** 中継の上での名前（送る側はコードから決まる。受ける側は毎回ちがう）。 */
  function p2pPeerId(code, role) { return P2P_PREFIX + (role === "recv" ? "r-" : "s-") + code; }
  /** 中継の WebSocket の住所。 */
  function p2pSocketUrl(id, token) {
    return "wss://" + P2P_HOST + "/peerjs?key=" + P2P_KEY + "&id=" + encodeURIComponent(id) + "&token=" + encodeURIComponent(token) + "&version=1.5.4";
  }
  /** 作品の HTML を送る形（初めに見出し、続けて切った中身、終わりの印）にする。 */
  function p2pPackets(html, title) {
    const text = String(html || "");
    if (!text) throw new Error("この作品の中身が読み込めていません");
    if (text.length > MAX_HTML) throw new Error("作品が大きすぎます（2 MB まで）");
    const out = [JSON.stringify({ t: "head", title: String(title || "").slice(0, 80), len: text.length })];
    for (let i = 0; i < text.length; i += P2P_CHUNK) out.push(JSON.stringify({ t: "part", s: text.slice(i, i + P2P_CHUNK) }));
    out.push(JSON.stringify({ t: "end" }));
    return out;
  }
  /** 受けた順に足していく。{ done, html, title, got, len } を返す。おかしな中身・大きすぎるものは断る。 */
  function p2pTake(state, raw) {
    const st = state || { head: null, parts: [], got: 0, done: false };
    if (typeof raw !== "string" || raw.length > P2P_CHUNK * 7) throw new Error("送られてきた中身が読めません");
    let m;
    try { m = JSON.parse(raw); } catch (e) { throw new Error("送られてきた中身が読めません"); }
    if (!m || typeof m !== "object") throw new Error("送られてきた中身が読めません");
    if (m.t === "head") {
      if (st.head || !Number.isInteger(m.len) || m.len < 1 || m.len > MAX_HTML) throw new Error("送られてきた作品の大きさがおかしいか、2 MB を超えています");
      st.head = { title: String(m.title || "").slice(0, 80), len: m.len };
    } else if (m.t === "part") {
      if (!st.head || typeof m.s !== "string") throw new Error("送られてきた中身の順番がおかしいです");
      st.got += m.s.length;
      if (st.got > st.head.len) throw new Error("送られてきた作品が知らされた大きさを超えました");
      st.parts.push(m.s);
    } else if (m.t === "end") {
      if (!st.head || st.got !== st.head.len) throw new Error("作品が途中までしか届きませんでした");
      st.done = true;
      st.html = st.parts.join("");
      st.title = st.head.title;
    } else throw new Error("送られてきた中身が読めません");
    return st;
  }

  // ---- 広場（Issue #157 の返事「1 は B」） ----
  // ゲーム工房を開いている誰でも入れる広場。作品を置いておくサーバーは無く、各端末の「棚」に置いた作品を、いま広場にいる人どうしで受け渡す。
  // 決まった名前（PLAZA_HUB_ID）を中継で先に取った端末が「まとめ役」になり、ほかの端末はまとめ役と WebRTC でつながる（星の形）。
  // まとめ役は、みんなの棚をまとめた一覧（人気の順）を配り、受け取りの頼み・作品の中身・👍 を宛先へ回す。まとめ役が抜けたら、残った誰かが引き継ぐ。
  // まとめ役の名前は 3 つ（#165）。1 つ目の名前を取ったまとめ役が、止まっている・回線の組み合わせでつながらないとき、
  // 1 つの名前だけだと誰も広場に入れなくなるので、つなげなかった名前を避けて次の名前で入り直す（plazaNextSlot）
  const PLAZA_HUB_IDS = [1, 2, 3].map((n) => P2P_PREFIX + "plaza-hub-" + n);
  const PLAZA_HUB_ID = PLAZA_HUB_IDS[0];
  /** 次に入るまとめ役の名前の番号。fails[i] は i 番目の名前のまとめ役につなげなかった回数。いちばん少ない所（同じなら若い番号）を選ぶ。 */
  function plazaNextSlot(fails) {
    let best = 0;
    for (let i = 1; i < PLAZA_HUB_IDS.length; i++) if (((fails && fails[i]) || 0) < ((fails && fails[best]) || 0)) best = i;
    return best;
  }
  const PLAZA_MAX = 30;          // まとめ役がつなぐ人数の上限
  const PLAZA_SHELF_MAX = 20;    // 1 人の棚に置ける作品の数
  const PLAZA_KINDS = ["shelf", "cat", "get", "like", "pkt", "nope"];

  /** WebRTC の通り道の候補の種類（host＝直接、srflx・prflx＝外向き、relay＝TURN の中継）。分からなければ ""。#165 */
  function iceKind(c) {
    if (!c) return "";
    let t = c.type;
    if (!t) { const m = / typ ([a-z]+)/.exec(String(c.candidate || "")); t = m ? m[1] : ""; }
    if (t === "prflx") t = "srflx";
    return t === "host" || t === "srflx" || t === "relay" ? t : "";
  }
  /** つながらなかったときに出す、見つかった通り道の数。中継（TURN）が 0 なら、そう書く。 */
  function iceSummary(k) {
    const n = (x) => (Number.isInteger(x) && x >= 0 ? x : 0);
    const s = "この端末の通り道：直接 " + n(k && k.host) + "・外向き " + n(k && k.srflx) + "・中継（TURN） " + n(k && k.relay);
    return n(k && k.relay) ? s : s + "。中継の通り道が 0 なので、公開の TURN に届いていない見込み";
  }

  // ---- 広場: まとめ役に直接つながらないときは、中継のサーバー経由で運ぶ（#165 の返事「B」） ----
  // 端末どうし（WebRTC）がつながらない回線の組み合わせ（携帯回線 ↔ Wi-Fi など。公開の TURN が使えない）では、
  // 2 台がもうつないでいる中継のサーバー（PeerJS。つなぎ方の受け渡しと同じ線）に、広場の知らせと作品の中身を載せる。
  // 中継のサーバーは CANDIDATE の知らせを宛先へ回すので、その中身（payload.plz）に広場の知らせの文字列を入れる。
  // 前の版は payload.candidate が無い知らせを読み飛ばすので、まざっても壊れない。
  // 作品の中身は、中継のサーバーの上では読める形で通る（広場の棚の作品は、もともと広場に入った誰でも受け取れるもの）。
  const PLAZA_RELAY_HI = "hi";              // つなぐ合図と、生きている印（広場の知らせは { で始まるので、ぶつからない）
  const PLAZA_DIRECT_WAIT_MS = 10000;       // 直接つながるのを待つ長さ。開かなければ中継のサーバー経由に切り替える
  const PLAZA_RELAY_WAIT_MS = 10000;        // 中継のサーバー経由で、まとめ役の返事を待つ長さ（前の版のまとめ役は返事をしない）
  const PLAZA_RELAY_PING_MS = 20000;        // 生きている印を送る間
  const PLAZA_RELAY_DEAD_MS = 65000;        // これだけ印が無ければ、相手はいないとみなす
  const PLAZA_RELAY_GAP_MS = 40;            // 中継のサーバーへ続けて送るときの間（目的の外の使い方なので、ゆっくり送る）
  /** 中継のサーバー経由で送る知らせの中身（CANDIDATE の payload）。 */
  function plazaRelayWrap(raw) { return { plz: String(raw) }; }
  /** 中継のサーバー経由で届いた中身を読む。形のおかしいもの・大きすぎるものは ""。 */
  function plazaRelayRead(payload) {
    const s = payload && typeof payload === "object" ? payload.plz : undefined;
    return typeof s === "string" && s && s.length <= P2P_CHUNK * 7 + 2000 ? s : "";
  }

  function plazaMemberId(code) { return P2P_PREFIX + "p-" + code; }
  const isPeer = (s) => typeof s === "string" && s.length <= 80 && /^[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*$/.test(s);
  const isCount = (x) => Number.isInteger(x) && x >= 0 && x <= 1000000;
  const isW = (x) => Number.isInteger(x) && x > 0 && x <= 1000000;

  /** 棚（置いた作品の番号の並び）をそろえる。 */
  function normShelf(x) {
    const out = [];
    if (Array.isArray(x)) for (const n of x) if (isW(n) && out.indexOf(n) < 0 && out.length < PLAZA_SHELF_MAX) out.push(n);
    return out;
  }
  /** 送った作品の 👍 と、受け取られた数（作品の番号ごと）をそろえる。 */
  function normStats(x) {
    const out = {};
    if (x && typeof x === "object") {
      for (const k of Object.keys(x)) {
        const n = Number(k);
        const s = x[k];
        if (isW(n) && s && typeof s === "object") out[n] = { likes: isCount(s.likes) ? s.likes : 0, gets: isCount(s.gets) ? s.gets : 0 };
      }
    }
    return out;
  }
  function bumpStats(stats, n, key) {
    const out = normStats(stats);
    const s = out[n] || { likes: 0, gets: 0 };
    s[key] = Math.min(1000000, (s[key] || 0) + 1);
    out[n] = s;
    return out;
  }
  /** 棚に置いた作品を、広場へ出す形（番号・題・大きさ・👍・受け取られた数）にする。中身（HTML）は入れない。 */
  function shelfItems(shelf, versions, stats) {
    const st = normStats(stats);
    const out = [];
    for (const n of normShelf(shelf)) {
      const v = (versions || []).find((x) => x && x.n === n);
      if (!v || typeof v.html !== "string" || !v.html || v.html.length > MAX_HTML) continue;
      const s = st[n] || { likes: 0, gets: 0 };
      out.push({ w: n, t: String(htmlTitle(v.html) || "作品 " + n).slice(0, 80), len: v.html.length, l: s.likes, g: s.gets });
    }
    return out;
  }
  /** 人気の順（👍 を 3 点、受け取られた数を 1 点）。同じ点なら題の順。 */
  function plazaScore(it) { return it.l * 3 + it.g; }
  /** みんなの棚（名前 → 棚の並び）を 1 つの一覧にする。 */
  function plazaCatalog(shelves) {
    const out = [];
    for (const [o, items] of shelves) for (const it of items || []) out.push({ o, w: it.w, t: it.t, len: it.len, l: it.l, g: it.g });
    out.sort((a, b) => plazaScore(b) - plazaScore(a) || (a.t < b.t ? -1 : a.t > b.t ? 1 : 0) || a.w - b.w);
    return out.slice(0, PLAZA_MAX * PLAZA_SHELF_MAX);
  }
  function cleanItem(it, withOwner) {
    if (!it || typeof it !== "object" || !isW(it.w) || typeof it.t !== "string" || !Number.isInteger(it.len) || it.len < 1 || it.len > MAX_HTML || !isCount(it.l) || !isCount(it.g)) return null;
    if (withOwner && !isPeer(it.o)) return null;
    const out = { w: it.w, t: it.t.slice(0, 80), len: it.len, l: it.l, g: it.g };
    if (withOwner) out.o = it.o;
    return out;
  }
  /** 広場の知らせを読む。形のおかしいもの・大きすぎるものは断る（知らない人の端末から届くため）。 */
  function plazaParse(raw) {
    if (typeof raw !== "string" || raw.length > P2P_CHUNK * 7 + 2000) throw new Error("広場の知らせが大きすぎます");
    let m;
    try { m = JSON.parse(raw); } catch (e) { throw new Error("広場の知らせが読めません"); }
    if (!m || typeof m !== "object" || PLAZA_KINDS.indexOf(m.k) < 0) throw new Error("広場の知らせが読めません");
    if (m.k === "shelf") {
      if (!Array.isArray(m.items) || m.items.length > PLAZA_SHELF_MAX) throw new Error("棚の形がおかしいです");
      return { k: "shelf", items: m.items.map((it) => cleanItem(it, false)).filter(Boolean) };
    }
    if (m.k === "cat") {
      if (!Array.isArray(m.items) || m.items.length > PLAZA_MAX * PLAZA_SHELF_MAX) throw new Error("一覧の形がおかしいです");
      return { k: "cat", items: m.items.map((it) => cleanItem(it, true)).filter(Boolean), n: isCount(m.n) ? m.n : 0 };
    }
    if (!isW(m.w)) throw new Error("作品の番号がおかしいです");
    const who = m.owner !== undefined ? m.owner : m.to !== undefined ? m.to : m.from;
    if (!isPeer(who)) throw new Error("宛先がおかしいです");
    const out = { k: m.k, w: m.w };
    for (const f of ["owner", "to", "from"]) if (m[f] !== undefined) { if (!isPeer(m[f])) throw new Error("宛先がおかしいです"); out[f] = m[f]; }
    if (m.k === "pkt") {
      if (typeof m.d !== "string") throw new Error("作品の中身がおかしいです");
      out.d = m.d;
    }
    return out;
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
    const st = u.server_tool_use && typeof u.server_tool_use === "object" ? u.server_tool_use : {};
    return ((inT + cw * 1.25 + cr * 0.1) * p[0] + outT * p[1]) / 1e6 + n(st.web_search_requests) * SEARCH_USD;   // 検索 1 回ごとの費用も足す（#104 の返事）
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
    APP_VERSION, parseSwVersion, shortVersion,
    ENDPOINT, MAX_HTML, MAX_TOKENS, MAX_INSTRUCTION, DEFAULT_MODEL, MODELS, CREW, SYSTEM,
    MAX_RESEND, shouldResend, LOST_MESSAGE,
    MAX_CONTINUE, CONTINUE_PROMPT, CUT_MESSAGE, NO_HTML_PROMPT, readReply, continueMessages, joinContinuation,
    GENRES, GENRE_PLAY, pickGenres, genreInstruction,
    SAMPLE_MAX_TOKENS, SYSTEM_SAMPLE, sampleInstruction, sampleMessage, applyEdits,
    TRIAL_MS, TRIAL_MAX_ERRORS, trialErrors, fixInstruction,
    SYSTEM_BASE, FUN_MAX, FUN_HEAD, normFun, gameSystem, sampleSystem,
    SEARCH_MAX_USES, SEARCH_USD, WEB_SEARCH_TOOL, MAX_PAUSE, SEARCH_NOTE, searchOn, scratchOn, searchSystem, searchMaxCost, pauseMessages,
    modelLabel, validModel, validKey, userMessage, buildRequest, readText, splitReply, makeVersion, nextN, versionLabel, originLabel,
    EXPORT_MARK, exportHtml, exportFileName, htmlTitle, importCheck,
    P2P_HOST, P2P_KEY, P2P_PREFIX, P2P_ICE, P2P_CODE_CHARS, P2P_CODE_LEN, P2P_CHUNK, P2P_WAIT_MS,
    p2pCode, p2pNormCode, p2pPeerId, p2pSocketUrl, p2pPackets, p2pTake,
    PLAZA_RELAY_HI, PLAZA_DIRECT_WAIT_MS, PLAZA_RELAY_WAIT_MS, PLAZA_RELAY_PING_MS, PLAZA_RELAY_DEAD_MS, PLAZA_RELAY_GAP_MS, plazaRelayWrap, plazaRelayRead,
    PLAZA_HUB_ID, PLAZA_HUB_IDS, plazaNextSlot, iceKind, iceSummary,PLAZA_MAX, PLAZA_SHELF_MAX, plazaMemberId, normShelf, normStats, bumpStats, shelfItems, plazaScore, plazaCatalog, plazaParse,
    DEFAULT_LIMIT, DEFAULT_LOCK_MIN, validLimit, validLockMin, normLock, settleLock, lockInfo, countChange, quizCut, clock,
    PRICES, DEFAULT_BUDGET, validBudget, priceOf, costOf, maxCostOf, normSpend, addSpend, budgetInfo, usd
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CL_GAME = api;
})(typeof window !== "undefined" ? window : globalThis);
