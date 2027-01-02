日本語 | [English](README.en.md)

# 相関図ビューアー（relationship-visualizer）

物語や歴史の複雑な人間関係を、時点とネタバレ設定に合わせて見るためのアプリです。相関図・家系図・勢力図の3モードがあり、人物の位置はデータから自動で決まります。勢力図はグループの領域とグループ間の関係を表示し、人数は領域ごとに示します。相関図と勢力図は3Dでも見られ、相関図では人物、勢力図ではグループを押すと、その時点の説明や関係を横に表示します。
解散状態が判明したグループは、その時点から表示しません。後の状態で `active` になれば再表示します。

## 使う前に

> [!IMPORTANT]
> - **入力データの権利は、利用者の責任です。** 小説・漫画・ゲームなど他者の著作物をもとにデータや図を作る、公開するときは、法令、権利者のガイドライン、公開先の規約を確かめてください。必要な許可も、利用者が得てください。作者は、入力されたデータの内容を確認しません。
> - **作者はデータを受け取らず、保存もしません。** 手元のファイルはブラウザの中だけで使い、どこにも送りません。開いた作品の履歴も、このブラウザの中だけに保存します。URLで開くデータは、利用者のブラウザがGitHubなどの取得先から直接読み込みます。公開中の画面はCloudflareが配信するため、通常のアクセスの記録は残ります。

## 動かし方

Node.js 24 を使います。

```sh
npm ci
npm run dev        # 確認画面
npm test           # テスト
npm run validate   # 見本データの検査
npm run bench      # 2,000人・5,000関係の配置時間を計測
```

自分のデータは `npx tsx scripts/dataset.ts validate <作品フォルダ>` で検査し、`build` で `dist/dataset.json` にまとめます。できた `dist/dataset.json` は、画面左上の作品名→「手元の dataset.json を開く」か、画面へのドラッグ＆ドロップで開けます。ローカルファイルはこのブラウザの中だけに保存し、どこにも送りません。

## データセットを開く

画面のデータセットメニューから、URLや履歴を選べます。

| 項目 | 動作 |
|---|---|
| GitHubリポジトリ・JSON URL | ブラウザが直接取得します。GitHubは公開リポジトリのみ読めます。 |
| URLの履歴 | データをブラウザに保存し、次回は保存版を表示してから最新版を取得します。取得失敗時は保存版を表示します。 |
| ローカルファイル | このブラウザの中だけに保存し、どこにも送りません。再読み込み後も履歴から開けます。 |
| 履歴の削除 | メニューから1件ずつ削除できます。表示中の項目を消すと既定データに戻ります。既定データ自体を消すと空の開始画面になります。 |
| IndexedDBが使えない場合 | 履歴は保存されませんが、データの読み込みは続けます。 |

自分でアプリをビルド・公開するときは、初期表示するデータを `VITE_DEFAULT_DATA` に指定します。

```sh
VITE_DEFAULT_DATA=owner/repository
```

設定はビルド時に反映されます。未設定なら `izanmaacv/dataset-european-royalty` を使い、`VITE_DEFAULT_DATA=` なら空の開始画面になります。既定データを表示しても `?data=` は追加しません。

## 見本のデータセット

ツールはデータを持ちません。見本も、それぞれ別のリポジトリにあるデータを `?data=` で開きます。ハリー・ポッター、本好きの下剋上、スター・ウォーズは非公式のファンデータで、作品の権利は各権利者にあります。

| 作品 | 範囲 | 人数 | データ | 画面 |
|---|---|---|---|---|
| ヨーロッパの王室 | 1485〜1558年 | 32人 | [dataset-european-royalty](https://github.com/izanmaacv/dataset-european-royalty) | [開く](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-european-royalty) |
| 映画版ハリー・ポッター | 映画8作 | 95人 | [dataset-harry-potter-films](https://github.com/izanmaacv/dataset-harry-potter-films) | [開く](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-harry-potter-films) |
| 本好きの下剋上 | 原作小説 第一部〜第五部 | 95人 | [dataset-ascendance-of-a-bookworm](https://github.com/izanmaacv/dataset-ascendance-of-a-bookworm) | [開く](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-ascendance-of-a-bookworm) |
| スター・ウォーズ | エピソード1〜9（公開順） | 46人 | [dataset-star-wars](https://github.com/izanmaacv/dataset-star-wars) | [開く](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-star-wars) |

ほかのデータセットは、GitHubのトピック [relationship-visualizer-dataset](https://github.com/topics/relationship-visualizer-dataset) で探せます。

## 作品を指定したリンク

画面のURLに `?data=` を付けると、その作品を最初に表示します。データセットの説明から、そのデータを開いた画面へ案内できます。

| 書き方 | 例 |
|---|---|
| GitHubの公開リポジトリ（`dist/dataset.json` を読む） | `?data=izanmaacv/dataset-european-royalty` |
| GitHubの特定refを固定 | `?data=owner/repo@tag` |
| 統合JSONのURL（CORSで許可されているもの） | `?data=https://example.com/dataset.json` |

画面でURLの作品を選ぶと、アドレス欄もその作品のURLに変わります。ローカルファイルでは `?data=` を外します。JSON URLに `?` や `&` があるときは、`encodeURIComponent` で変換してから付けます。

## バージョン

アプリの番号 `APP_VERSION`（semver）と、データ形式の番号 `FORMAT_VERSION` は別です。

| ツール | 対応するデータ形式 |
|---|---|
| `1.10.1〜` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2`、`1.3`、`1.4`、`1.5` |
| `1.10.0` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2`、`1.3`、`1.4`、`1.5` |
| `1.9.0` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2`、`1.3`、`1.4`、`1.5` |
| `1.8.0` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2`、`1.3`、`1.4` |
| `1.7.0` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2`、`1.3` |
| `1.6.0` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2` |
| `1.5.0` | `0.1`（旧形式）、`1.0`、`1.1`、`1.2` |
| `1.4.0` | `0.1`（旧形式）、`1.0`、`1.1` |
| `1.3.0` | `0.1`（旧形式）、`1.0`、`1.1` |
| `1.2.0` | `0.1`（旧形式）、`1.0`、`1.1` |
| `1.1.0` | `0.1`（旧形式）、`1.0` |

- `node tools/dataset.mjs version` で両方の番号を確認できます。
- GitHubリンクは `@tag` や `@branch` でrefを固定できます。省略時は `HEAD` を読みます。
- 変更内容は [CHANGELOG.md](CHANGELOG.md) を参照してください。

## 公開

Cloudflare Workers の静的ファイル配信で公開します。設定は `wrangler.jsonc` にあります。Cloudflareの管理画面でこのリポジトリをつなぐと、`main` に入った変更が自動で公開されます。

| 設定 | 値 |
|---|---|
| Worker名 | `relationship-visualizer`（`wrangler.jsonc` の `name` と同じにする） |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

手元では `npm run build && npx wrangler dev` で、公開時と同じ配信を試せます。

## 資料

| 早見 | 読むところ |
|---|---|
| 配置 | [世代順と相関図](LAYOUT_RULES.md#世代順初期値) |
| 矢印 | [矢印の向き](LAYOUT_RULES.md#矢印の向き) |
| 系譜 | [network.lineage](LAYOUT_RULES.md#系譜に使う関係-networklineage) |
| データ書式 | [DATA_SCHEMA.md](DATA_SCHEMA.md) |

| データづくり | リンク |
|---|---|
| ひな形から始める | [dataset-template](https://github.com/izanmaacv/dataset-template) |
| 完成データを見る | [見本のデータセット](#見本のデータセット) |

- [データの書き方](DATA_SCHEMA.md)
- [配置ルール](LAYOUT_RULES.md)
- 見本: `examples/ash-tower`（5人、判定の正解表つき）、`examples/twin-crowns`（25人）

## 構成

| 場所 | 役割 |
|---|---|
| `src/schema` | データの型と関係の種類 |
| `src/data` | 検査・統合・読込・ブラウザ履歴 |
| `src/time` | 時点とネタバレの判定 |
| `src/layout` | 配置エンジン。モードは `modes/` に1つずつ |
| `src/app` | 確認画面 |

3Dの描画は three.js を使い、3Dを開いたときだけ読み込みます。

モードを増やすときは、`LayoutMode` を実装して `src/layout/engine.ts` の `layoutModes` に加えます。

## ライセンス

[MIT License](LICENSE) です。商用利用、改変、再配布、販売を含めて自由に使えます。コピーや改変版には、`LICENSE` の著作権表示と許諾文を残してください。

使っているライブラリには、それぞれのライセンスが適用されます。ビルドすると、一覧が `dist/licenses.md` にできます。

## 利用者の責任と免責事項

- **データの権利:** [使う前に](#使う前に) を見てください。
- **無保証:** 本ツールは現状のまま提供します。正確さ、特定の目的に合うこと、動き続けることは保証しません。予告なく仕様を変えたり、公開をやめたりすることがあります。
- **免責:** 本ツールの利用や、作った図・データによって、利用者や第三者に生じた損害や紛争について、作者は法令で認められる範囲で責任を負いません。

## 開発への参加

個人で開発しているため、IssueやPull Requestへの返信や取り込みは約束できません。
