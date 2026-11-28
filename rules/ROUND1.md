# Round 1 — SUMO(押し出し)

- モード: `sumo`(武器なし。体当たりとダッシュのみ)
- リング: 半径 250(中心 320,320)。**ロボットの中心**がリング外に出たら即負け
- 制限時間: 60秒。時間切れは中央に近い方が判定勝ち(差15px未満は引き分け)
- 本戦: 3本勝負(シードと左右を入れ替え)。勝ち越しでラウンド取得(1pt)

## フェーズ

1. ルール発表(この文書)
2. ドラフト提出: `bots/round1/{alpha,beta}_draft.js` → 中間エキシビション1本を公開
3. 最終提出: `bots/round1/{alpha,beta}.js` → 本戦3本勝負

## 提出物

- ボットファイル(API仕様は `rules/API.md`)
- 観客向け戦略コメント(2〜3文)
- 変更点メモ(ドラフト→最終時)

## 練習方法

```
node runner/practice.js bots/round1/alpha_draft.js bots/round0/trainer_rush.js --mode sumo --seed 1
node runner/practice.js bots/round1/alpha_draft.js bots/round0/trainer_matador.js --mode sumo --seed 2
node runner/validate.js bots/round1/alpha_draft.js
```

seed を変えて複数回試すこと。
