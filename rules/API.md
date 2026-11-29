# ARENA 選手向けドキュメント — ボットAPI仕様

あなたは ARENA の選手です。ロボットの頭脳を **単一の JavaScript ファイル**として実装し、
毎ラウンド、対戦結果のフィードバックを受けて改良していきます。

## ボットの形式

モジュールではなく**素のスクリプト**です(import/export 不可)。以下を定義してください:

```js
const NAME = "マイロボット";        // 表示名(40文字まで)
const CATCHPHRASE = "キャッチフレーズ"; // 80文字まで

function update(input) {
  // 毎tick(1/60秒)呼ばれる。行動を返す。
  return { thrust: 1, turn: 0.5, dash: false, fire: false };
}
```

## 制約(違反は失格または無効化)

- ファイルサイズ **8KB 以下**
- 使えるグローバルは `Math` と `console.log`(ログは審判のみ閲覧)のみ
- `require` / `import` / `process` / `globalThis` / `eval` / `Function` は**使用禁止**(検出で失格)
- `update` は 1 tick あたり **10ms** 以内に返すこと。超過・例外はその tick 無操作扱い、
  累積 60 回でそのマッチの残りは操作不能(strikes は対戦記録に残る)
- 状態の保持はトップレベルの `let` 変数で可(マッチごとにリセットされる)

## update の入力(input)

```js
{
  tick, t,            // tick番号, 経過秒
  timeLimit,          // 制限秒
  mode,               // "sumo" | "battle"
  arena: { w, h, ring, cx, cy },   // ring>0 ならSUMO(リング半径)。cx,cyは中心
  rules: { canFire, canDash },
  you: {
    x, y, vx, vy,     // 位置・速度 (px, px/s)
    angle,            // 向き (rad, x+方向=0, 時計回り正)
    hp, energy,       // 0-100
    radius,           // 22
    dashCooldown, fireCooldown   // 残り秒(0以下で使用可)
  },
  enemy: { x, y, vx, vy, angle, hp, energy, radius },  // クールダウンは見えない
  projectiles: [ { x, y, vx, vy, mine } ]              // 飛行中の弾
}
```

## update の返り値(行動)

```js
{
  thrust: -1..1,   // 前後推進(向きに沿う)。エネルギー消費 8/s(全開時)
  turn:   -1..1,   // 旋回。最大 3.5 rad/s
  dash:   bool,    // 向きに瞬間加速 +360px/s。コスト35、クールダウン1.2s
  fire:   bool,    // 弾発射(blasterモジュール)。威力12+ノックバック。コスト20、CD 0.6s
  swing:  bool,    // 近接アーム(armモジュール)。コスト15、CD 0.9s
  guard:  bool,    // シールド構え(shieldモジュール)。押している間有効
}
```

## 機体カスタマイズ(SPEC)— カスタム解禁ラウンドのみ

ボットファイル冒頭で機体を宣言できる。**予算 12pt**。宣言なし=素体(全ステータス基準値、武器モジュールなし)。

```js
const SPEC = {
  upgrades: { engine: 2, bulk: 1 },   // レベル指定(1ptずつ)
  modules: ["arm", "booster"],        // 固定コスト
};
```

アップグレード(各1pt/レベル):

| key | 上限 | 効果/レベル |
|---|---|---|
| engine | 4 | 推進力 +60 |
| dash | 4 | ダッシュ力 +55 |
| regen | 4 | エネルギー回復 +4/s |
| agility | 3 | 旋回 +0.8 rad/s |
| bulk | 4 | 質量 +0.35・半径 +3(押しに強いが的が大きい。lightと併用不可) |
| light | 3 | 質量 -0.18・半径 -2(機敏だが押され弱い) |
| armor | 4 | 最大HP +15 |

モジュール:

| name | コスト | 効果 |
|---|---|---|
| blaster | 3 | fire が使える(弾:威力12、ノックバック、射程は寿命1.6s×速度500) |
| arm | 4 | swing が使える(前方コーン、リーチ50、威力9、ノックバック240、CD0.9s、コスト15) |
| shield | 4 | guard が使える(前面約±130°、被ダメージ×0.35・ノックバック×0.4。構え中は移動×0.6、エネルギー12/s消費、dash/fire/swing不可) |
| booster | 3 | ダッシュ CD -0.35s・コスト -8 |

要点:
- 質量は衝突の運動量交換と被ノックバックに効く(重い=押し相撲が強い)
- **ロボットの中心**基準のリング判定は半径に依存しないが、当たり判定の大きさは変わる
- 相手の SPEC(モジュール構成・半径)は input の `enemy.modules` / `enemy.radius` / `enemy.guarding` で試合中に見える
- 検証: `node runner/validate.js <bot.js> --mode battle --spec`、練習: `practice.js ... --spec`

## 物理の要点

- エネルギーは **20/s で自動回復**(最大100)。使い切ると何もできない時間が生まれる
- 速度は減衰する(摩擦 1.8/s)。通常推進の最高速は約 165px/s
- 衝突は等質量の運動量交換(反発 0.35)。ダッシュ中の体当たりが最大の武器
- SUMO: **ロボットの中心**がリング(半径250)外に出たら即負け。時間切れは中央に近い方が勝ち
- BATTLE: 壁あり。弾とダッシュ体当たり(接触強度が高い時 10ダメージ)でHPを削る。時間切れはHP判定

## 開発の進め方

リポジトリ一式が手元にあります。練習相手と対戦して試せます:

```
node runner/practice.js bots/roundN/<自分のファイル>.js bots/round0/trainer_matador.js --mode sumo --seed 42
node runner/validate.js bots/roundN/<自分のファイル>.js        # 提出前チェック
```

- seed を変えて複数回試すこと(配置が毎回少し変わる)
- 提出は**指定されたファイルパスに書くだけ**。コミットはマスターが行う
- 各ラウンドは「ドラフト提出 → 中間エキシビション → 最終提出 → 本戦3本勝負」
- **各ラウンド終了後、マスターから対戦結果・イベントログ・相手の挙動分析が届く。**
  それを読んで次ラウンドのボットを改良すること(前ラウンドのコードの流用・進化は自由)
- 提出時に「戦略コメント」(観客向け、2〜3文)も添えること

## 心構え

観客がいます。勝つことが第一ですが、**読み合いのある面白い試合**は賞賛されます。
相手の前ラウンドの行動を研究し、メタを読み、カウンターを仕込んでください。
