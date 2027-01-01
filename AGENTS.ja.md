日本語 | [English](AGENTS.md)

# 開発エージェント向け

## 先に読む

| 資料 | 内容 |
|---|---|
| [README.md](README.md) | 起動・公開・構成 |
| [DATA_SCHEMA.md](DATA_SCHEMA.md) | データ形式と検証 |
| [LAYOUT_RULES.md](LAYOUT_RULES.md) | 配置・線・表示の仕様 |

## コマンド

Node.js 24 を使います。

| コマンド | 用途 |
|---|---|
| `npm ci` | 依存関係を入れる |
| `npm test` | Vitest を実行する |
| `npm run validate` | 見本データを検証する |
| `npm run bench` | 配置性能を測る |
| `npx tsc -b` | TypeScript のビルド確認 |
| `npx eslint .` | lint |
| `npm run build` | Workers 用ファイルをビルドする |

- `npx tsc -b` が作る `tsconfig.tsbuildinfo` はコミット前に削除します。
- 公開設定は `wrangler.jsonc` にあります。設定を変えるときは `npm run build` と Workers の配信設定を確認します。

## コードの場所

| 場所 | 役割 |
|---|---|
| `src/schema` / `src/data` | スキーマ・検証・統合 |
| `src/time` | 時点とネタバレ判定 |
| `src/layout` | 配置エンジン。各モードは `modes/` |
| `src/app` | 2D・3D の画面 |
| `tests` | Vitest |
| `examples` | 見本データ |

## 変更ルール

- 画面や配置の仕様を変えたら、同じ変更で `LAYOUT_RULES.md`、`DATA_SCHEMA.md` と英語版も更新します。
- 人が読む説明は短い表か、1項目1事実の箇条書きにします。
- 有向の上下関係は、上の立場から下の立場へ矢印を描きます。
- `child_of` は `source=子`、`target=親` のまま扱います。矢印のためにデータやエッジの向きを入れ替えません。
- データ形式の説明は [DATA_SCHEMA.md](DATA_SCHEMA.md) にまとめ、ここへ重複して書きません。

## バージョン管理

| 番号 | ルール |
|---|---|
| `APP_VERSION` | アプリのsemver。表示・配置だけの変更はminorまたはpatchを上げ、データ形式は変えません。 |
| `FORMAT_VERSION` | データ形式の独立した「大.小」番号です。 |
| 省略できる項目・値の追加 | 形式の小番号とアプリの番号を上げます。古い小番号を宣言したデータが新項目を使う場合、必要な形式番号を示すエラーにします。`CHANGELOG.md` とREADMEの互換表も更新します。 |
| 互換性を壊す形式変更 | 形式の大番号とアプリのmajorを上げ、移行コマンドを用意します。 |

`CHANGELOG.md` の各アプリリリースに、対応する `FORMAT_VERSION` を書きます。

- 変更のたびに下位互換を考えること。既存のデータセットや古い形式は、できる範囲で開けるようにする。必ず維持する必要はないが、壊す場合は上の互換性のない変更の決まりに従い、`CHANGELOG.md` に書く。

## データ検証ツールの配布

- データリポジトリの `tools/dataset.mjs` は、`scripts/dataset.ts` と依存コードをまとめた Node.js 用 ESM バンドルです。
- `npm run dataset-tool -- /path/to/dataset-repo/tools/dataset.mjs` で生成します。
- バージョン・元ソースのコミットIDを先頭コメントに記録し、`scripts/THIRD_PARTY_LICENSES.txt` を隣にコピーします。
- 対象データリポジトリで `node tools/dataset.mjs version`、`validate .`、`build .` を実行します。
- バンドル済みの `tools/dataset.mjs` は手で直さず、必ず元ソースから作り直します。
