日本語 | [English](DATA_SCHEMA.en.md)

# データ仕様（データ形式 1.4）

作品リポジトリに置くJSONの書き方です。実例は `examples/ash-tower/` にあります。

## 1. ファイル構成

```text
dataset-xxx/
  meta.json              作品情報、時間軸、身分、作品独自の関係、配置の調整
  characters/{id}.json   1人1ファイル
  groups/{id}.json       1グループ1ファイル
  dist/dataset.json      自動生成する配信用ファイル（手で編集しない）
```

- `id` は半角英小文字・数字・`_` で書き、ファイル名と一致させます。
- `id` は共有URLに出ます。正体や結末が分かる言葉を使わないでください。
- 人物の座標は保存しません。配置は `LAYOUT_RULES.md` のルールで自動計算し、3D配置も表示専用です。

## 2. 共通の書き方

### 言語別の文字

`{ "ja": "王党派", "en": "Royalists" }` の形で書きます。表示言語の訳がなければ `default_lang`、それもなければ存在する言語を表示します。

### 時期を表す項目

| 項目 | 意味 | 省略した場合 |
|---|---|---|
| `from` | 事実が始まった時点 | 作品の開始前から続いている |
| `to` | 事実が続いた最後の時点（その時点を含む） | 終わっていない |
| `reveal_at` | 読者に判明した時点 | `from` と、関係する人物・グループの `appear_at` のうち最も遅い時点 |
| `end_reveal_at` | 終わったことが判明した時点 | `to` と同時に判明 |
| `believed_until` | 誤って信じられていた内容が、誤りと判明した時点 | 誤りではない |

`end_reveal_at` は `to` と一緒に使います。`believed_until` は `to` と一緒に使いません。

### 表示の判定

表示中の時点を `t` とします。

| 内容 | ネタバレ防止ON（既定） | ネタバレ防止OFF |
|---|---|---|
| 人物・グループ | `appear_at` 以降に表示 | 最初の `states` の `from` 以降に表示 |
| 通常の事実 | `from` と `reveal_at` の両方を過ぎたら表示 | `from` を過ぎたら表示 |
| 終わった事実 | `to` まで表示。`end_reveal_at` があれば、その直前まで続いているように表示 | `to` まで表示 |
| 誤って信じられていた内容 | `believed_until` の直前まで表示 | 表示しない |

- 関係は両端の人物、所属は人物とグループの両方が見えているときだけ表示します。
- ネタバレ防止ONでは、検索候補、経路検索、所属人数、時間軸の未来の章タイトルにも同じ判定を使います。未来の章は番号だけを示します。
- 開始位置は最初の時間軸です。スライダーは制限なく動かせます。
- 説明文に書いた未来の情報は、機械では検出できません。時点ごとに `states` を分けてください。
- 配信用JSONを直接開けば、未来の情報も読めます。

## 3. `meta.json`

| 項目 | 必須 | 内容 |
|---|---|---|
| `schema_version` | 必須 | データ形式の版（現行は `1.5`、`0.1` は旧形式） |
| `id` / `title` | 必須 | 作品IDと作品名 |
| `default_lang` / `supported_langs` | 必須 | 既定の言語と対応言語 |
| `timeline_mode` | 必須 | `discrete`（巻・章）または `continuous`（年・日付） |
| `timeline` | 必須 | 時間軸。下記参照 |
| `calendars` | 任意 | 連続時間で使う暦の換算 |
| `ranks` | 任意 | 身分の一覧。`order` が大きいほど上位 |
| `custom_relation_types` | 任意 | 作品独自の関係。IDは `x_` で始める |
| `layout` | 任意 | 配置ルールや初期表示の調整。変えたい値だけを書く |
| `category_labels` | 任意 | 分け方の表示名（形式 `1.1` 以降）。`nation` / `house` / `faction` / `organization` のうち、変えたい分類の名詞を書く |

```json
{
  "category_labels": { "house": { "ja": "寮", "en": "House" } }
}
```

| 項目 | 内容 |
|---|---|
| `layout.characters` | 形式 `1.3` 以降。初期表示する人物。`all`（既定）または `main` |
| `layout.tree.centers` | 形式 `1.5` 以降。人物IDを1つ以上並べます。家系図の軸と未選択時の中心候補に使います。 |
| `layout.faction.group_by_changes` | 形式 `1.2` 以降。`{ "from": "vol3", "group_by": "faction" }` の配列。時点は時間軸順に並べます。 |
| `layout.network.direction_by_changes` | 形式 `1.2` 以降。`{ "from": "vol3", "direction_by": "none" }` の配列。`direction_by` は `nation` / `house` / `faction` / `organization` / `none`。時点は時間軸順に並べます。 |

人物フィルターが `main` のとき、全期間を通じて主要人物にならない人物と、主要人物が残らないグループを配置前に除きます。時点ごとに脇役になった人物と、全メンバーが脇役のグループも隠します。残る下位グループを含む上位グループは残します。

```json
{
  "layout": {
    "faction": { "group_by": "house", "group_by_changes": [{ "from": "vol5", "group_by": "faction" }] },
    "network": { "direction_by": "nation", "direction_by_changes": [{ "from": "vol3", "direction_by": "faction" }] }
  }
}
```

| 項目 | 内容 |
|---|---|
| `custom_relation_types[].upper` | 有向関係で上の立場を指定します。`source` / `target`。省略時は `source` が上で、矢印は上から下へ向きます。 |

```json
{
  "id": "x_heir",
  "label": { "ja": "後継", "en": "Heir" },
  "category": "political",
  "directed": true,
  "upper": "target",
  "style": { "color": "#2563eb", "line": "solid" },
  "strength": 5
}
```

### 巻・章で進む作品

```json
"timeline_mode": "discrete",
"timeline": [
  { "id": "vol1", "order": 1, "label": { "ja": "第1巻", "en": "Vol. 1" } },
  { "id": "vol2", "order": 2, "label": { "ja": "第2巻", "en": "Vol. 2" } }
]
```

参照する時点は、すべてここに定義します。

### 年・日付で進む作品

```json
"timeline_mode": "continuous",
"timeline": { "start": "0796", "end": "0801", "step": "year" },
"calendars": [
  { "id": "uc", "base": true, "label": { "ja": "宇宙暦", "en": "Universal Calendar" } },
  { "id": "ic", "offset": -309, "label": { "ja": "帝国暦", "en": "Imperial Calendar" } }
]
```

- 時点はすべて基準の暦（`base: true`）で書きます。上の例では、宇宙暦796年を帝国暦487年と表示します。
- 書式は `"1560"`、`"1560-06"`、`"1560-06-12"` です。紀元前は `"-0044"` のように書きます。
- 年だけの `from` は年初、`to` は年末として扱います。
- 「頃」は `"1534~"`、「不確か」は `"1534?"` と書きます。判定には数字の部分を使い、画面には「頃」「推定」と表示します。
- `timeline.end` に月日まで書くと、最後の時点はその日で終わります。
- `timeline` の長さは1万年までです。
- 時期が不明なら省略します。
- 和暦は `{ "id": "wareki", "eras": [{ "from": "1558-02-28", "label": {...} }] }` の形で元号を並べます。

## 4. 人物 `characters/{id}.json`

| 項目 | 必須 | 内容 |
|---|---|---|
| `id` | 必須 | 人物ID |
| `appear_at` | 必須 | 読者の前に登場する時点 |
| `importance` | 任意 | `main` / `minor`。省略時は全時点で `main`。状態に指定した値は、その時点以降の人物フィルターを上書きします |
| `birth` | 任意 | `at`（生年）、`order`（兄弟の並び順）、`reveal_at` |
| `states` | 必須 | 時期によって変わる情報 |
| `relations` | 必須 | この人物の側に書く関係。なければ `[]` |

### `states` に書ける項目

`importance`（形式 `1.4` 以降）、`name`、`aliases`、`title`（肩書）、`rank`（身分）、`status`、`summary`（1〜3行）、`external_links`

- 最初の `states` には `name` と `status` が必要です。
- 2つ目以降は、**変わった項目だけ**を書きます。書かなかった項目は前の値を引き継ぎます。
- 項目ごとに、判定を通った中で `from` が最も新しい値を使います。同じ `from` なら `reveal_at` が遅い値を使います。
- `importance` は `main` / `minor`。時点の値、省略時は人物全体の値、どちらもなければ `main` です。ネタバレ防止ONでは `reveal_at` 前の状態は使いません。
- `status` は `alive`、`dead`、`missing`（失踪）、`left`（退場）、`unknown` のいずれかです。
- 外部リンクのURLは `https://` または `http://` だけを許可します。

「失踪したと思われていたが、実は匿われていた」は次のように書きます。

```json
{ "from": "vol3", "status": "missing" },
{ "from": "vol3", "reveal_at": "vol5", "status": "alive" }
```

## 5. 人物同士の関係

関係は**1回だけ**書きます。逆向きの表示はアプリが自動で補います。

| `type` | 意味 | 書く側 | 分類 | 2Dの線 | 矢印の向き |
|---|---|---|---|---|---|
| `child_of` | 〜の子 | 子 | `kinship` | 実線。実子以外は破線 | 親 → 子 |
| `sibling` | 兄弟姉妹 | どちらか一方 | `kinship` | 実線 | — |
| `spouse` | 夫婦 | どちらか一方 | `romance` | 実線（太） | — |
| `engaged` | 婚約 | どちらか一方 | `romance` | 破線 | — |
| `lover` | 恋人 | どちらか一方 | `romance` | 実線 | — |
| `loves` | 片思い | 思う側 | `romance` | 実線 | 想う側 → 相手 |
| `serves` | 〜に仕える | 仕える側 | `political` | 実線 | 主君 → 家臣 |
| `succeeds` | 継承 | 継ぐ側 | `political` | 実線 | 先代 → 後継者 |
| `ally` | 同盟・協力 | どちらか一方 | `political` | 破線 | — |
| `disciple_of` | 〜の弟子 | 弟子 | `social` | 実線 | 師匠 → 弟子 |
| `friend` | 友人 | どちらか一方 | `social` | 実線 | — |
| `hostile` | 敵対 | どちらか一方 | `hostile` | 赤い二重線 | — |
| `same_person` | 実は同一人物 | どちらか一方 | `other` | 点線 | — |

家系図での兄弟線の配置ルールは [LAYOUT_RULES.md](LAYOUT_RULES.md) を参照してください。

3Dでは二重線の代わりに太い線を使います。破線・色・矢印は2Dと同じです。

| 追加の項目 | 内容 |
|---|---|
| `target` | 相手の人物ID（必須） |
| `kind` | `child_of`：`biological` 実子、`adoptive` 養子、`foster` 育ての子、`step` 継子（必須） / `sibling`：`blood` 実、`half` 異父・異母、`adoptive` 養子縁組、`sworn` 義兄弟 |
| `label` | 線に出す言葉を変える場合に書く |
| `strength` | 相関図で引き寄せる強さ（0〜10）。この関係だけ変える場合に書く |
| 時期の項目 | 2章の5項目 |

- 共通の親がいる兄弟は自動で補います。`sibling` は、親がデータにいない場合と義兄弟にだけ使います。
- 復縁や再仕官は、時期の重ならない関係を2つ書きます。
- 名前や身分が変わるだけなら1人の `states` に書きます。`same_person` は、別人として登場した2人が後で同一人物と判明する場合にだけ使います。

「実の母だと思われていたが、実は育ての母だった」は次のように書きます。

```json
{ "type": "child_of", "target": "ira", "kind": "biological", "believed_until": "vol5" },
{ "type": "child_of", "target": "ira", "kind": "foster", "reveal_at": "vol5" }
```

## 6. グループ `groups/{id}.json`

| 項目 | 必須 | 内容 |
|---|---|---|
| `id` / `appear_at` / `color` | 必須 | ID、登場する時点、表示色 |
| `category` | 必須 | `nation` 国家、`house` 家門、`faction` 派閥、`organization` 組織、`other` |
| `states` | 必須 | `name`、`summary`、`external_links`、`status`（`active` / `dissolved`）。人物と同じ規則 |
| `belongs_to` | 必須 | 上位グループ。`id` と時期の項目を書く。なければ `[]` |
| `members` | 必須 | 所属する人物。`id`、`role`、`primary`、時期の項目を書く |
| `relations` | 必須 | グループ同士の関係。なければ `[]` |

- 解決した状態の `status` が `dissolved` なら表示せず、後の状態で `active` に戻れば再表示します。`reveal_at` がある場合は判明時点に従います。
- グループ同士の関係は `ally`（同盟）、`hostile`（敵対）、`at_war`（戦争）、`subject_of`（従属。従う側に書く）です。
- 勢力図では人物の所属数と関係を表示します。人物関係からの派生線は表示だけの補助で、データ形式 `1.1` は変わりません。
- 3D勢力図では選択中のグループを優先し、次に手前の領域を優先して重ならない名前を表示します。距離が同じなら人数が多い順です。関係名は選択中のグループに関わる線だけ（未選択時は明示関係だけ）を表示します。
- 下位グループの人物は、上位グループにも属するとみなします。二重に書く必要はありません。
- 直接の所属は、上位グループ経由の所属より優先します。
- 同じ `category` の複数グループに同時に直接所属する場合は、主な所属に `"primary": true` を付けます。
- 役職が変わったら、期間を分けて `members` に書きます。

## 7. 自動チェック

**エラー（統合を止める）**

1. 必須項目の不足、型の違い、未定義の `type`・`kind`・`status`・`rank`
2. 存在しない人物、グループ、時点への参照
3. `id` とファイル名の不一致、`id` の重複
4. 自分自身との関係、自分自身への所属
5. 期間が重なる同じ関係の重複（`type` と `kind` が同じもの）。対等な関係を両側に書いた場合も含む
6. 期間が重なる同じグループへの所属の重複
7. `from` が `to` より後、`to` のない `end_reveal_at`、`to` と `believed_until` の併用
8. 実の親子関係や、グループの上下関係の循環
9. 登場時点で名前か生死が決まらない人物
10. `https://` / `http://` 以外の外部リンク

**警告（統合は続ける）**

1. 対応言語の訳がない
2. `reveal_at` が、関係する人物の `appear_at` より前
3. 説明が長い（日本語120字、英語240字を超える）
4. 同じ `category` に同時所属しているのに、主な所属が1つに決まらない
5. 共通の親がいるのに `sibling` を書いている
6. 同じ期間に、互いに `serves` になっている
7. どの関係にも所属にも出てこない人物

## 8. 配信用ファイル `dist/dataset.json`

自動チェックを通ったデータを1つにまとめます。省略された `reveal_at` はこのとき補います。逆向きの関係名と兄弟関係は、隠れた親の存在が漏れないよう、表示する時点ごとに見えている情報だけから補います。ドラッグ＆ドロップで読み込むのも、このファイルです。

## 9. 形式の番号と互換性

`schema_version` は `FORMAT_VERSION` を表します。アプリの `APP_VERSION`（semver）とは独立しています。

| 項目 | 決まり |
|---|---|
| 番号 | 「大.小」の形です。 |
| 小を上げる | 省略できる項目・値だけを追加します。 |
| 大を上げる | 名前変更・削除・意味変更を含みます。移行コマンドも用意します。 |
| 古いデータ | 同じ大番号の古い小番号は開けます。`0.1` は `1.0` として扱います。 |
| 新しすぎるデータ | 開けず、新しいアプリを案内します。未知の項目を無視するとネタバレ制御を見落とす恐れがあるためです。 |
| データに書く番号 | データが使う全項目を含む、最も低い形式番号にします。 |

| 形式 | 追加項目 |
|---|---|
| `1.5` | `layout.tree.centers` |
| `1.4` | `characters[].states[].importance` |
| `1.3` | `characters[].importance`、`layout.characters` |
| `1.2` | `layout.faction.group_by_changes`、`layout.network.direction_by_changes` |
| `1.1` | `category_labels` |
