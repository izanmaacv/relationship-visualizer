# 変更履歴 / Changelog

## 1.10.1

- **日本語:** アプリ `APP_VERSION` は `1.10.1`、対応する `FORMAT_VERSION` は `1.5` です。人物を共有しない兄弟関係は個別の横線で結び、2Dの初期表示範囲には経路線も含めます。
- **English:** App `APP_VERSION` is `1.10.1`; supported `FORMAT_VERSION` is `1.5`. Unrelated sibling brackets use separate horizontal lines, and routed lines are included in the initial 2D view.

## 1.10.0

- **日本語:** アプリ `APP_VERSION` は `1.10.0`、対応する `FORMAT_VERSION` は `1.5` です。親子関係の種類ごとに線の色を分け、家系図の接続位置と交差の見やすさを改善しました。
- **English:** App `APP_VERSION` is `1.10.0`; supported `FORMAT_VERSION` is `1.5`. Parent-kind colors distinguish parent-child relations, and family-tree attachment points and crossing gaps are clearer.

## 1.9.0

- **日本語:** アプリ `APP_VERSION` は `1.9.0`、対応する `FORMAT_VERSION` は `1.5` です。家系図に全員表示と選択人物の家系表示を追加し、作品ごとに複数の中心候補を設定できます。
- **English:** App `APP_VERSION` is `1.9.0`; supported `FORMAT_VERSION` is `1.5`. The family tree can show all visible family lines or the selected person's family, with optional per-work center people.

## 1.8.0

- **日本語:** アプリ `APP_VERSION` は `1.8.0`、対応する `FORMAT_VERSION` は `1.4` です。状態ごとに人物の `importance` を変更でき、主要人物のみの表示を時点に合わせて更新します。
- **English:** App `APP_VERSION` is `1.8.0`; supported `FORMAT_VERSION` is `1.4`. Character `importance` can change by state, updating the main-only view at each time point.

## 1.7.0

- **日本語:** アプリ `APP_VERSION` は `1.7.0`、対応する `FORMAT_VERSION` は `1.3` です。人物に `importance` を設定し、主要人物だけを残したデータから配置とグループ人数・関係を再計算できます。
- **English:** App `APP_VERSION` is `1.7.0`; supported `FORMAT_VERSION` is `1.3`. Set character `importance` and recompute layouts, group counts, and relations from main characters only.

## 1.6.0

- **日本語:** アプリ `APP_VERSION` は `1.6.0`、対応する `FORMAT_VERSION` は `1.2` です。解散状態が判明したグループを表示しません。表示だけの変更です。
- **English:** App `APP_VERSION` is `1.6.0`; supported `FORMAT_VERSION` is `1.2`. Groups are hidden once their dissolved state is revealed. This is a display-only change.

## 1.5.0

- **日本語:** アプリ `APP_VERSION` は `1.5.0`、対応する `FORMAT_VERSION` は `1.2` です。作品設定で相関図と勢力図の分け方を時点ごとに変更できます。
- **English:** App `APP_VERSION` is `1.5.0`; supported `FORMAT_VERSION` is `1.2`. Work settings can change the grouping in network and faction views over time.

## 1.4.0

- **日本語:** アプリ `APP_VERSION` は `1.4.0`、対応する `FORMAT_VERSION` は `1.1` です。勢力図をグループ中心にし、人数と明示・人物関係由来のグループ関係を表示します。表示だけの変更です。
- **English:** App `APP_VERSION` is `1.4.0`; supported `FORMAT_VERSION` is `1.1`. Faction mode now shows group regions, member counts, and explicit or person-relation-derived group relations. This is a display-only change.
- **日本語:** 3D勢力図では領域名と関係名の重なりを減らし、選択状態に応じて関係名を表示します。
- **English:** 3D faction mode reduces region and relation label overlap and filters relation names by selection.

## 1.3.0

- **日本語:** アプリ `APP_VERSION` は `1.3.0`、対応する `FORMAT_VERSION` は `1.1` です。相関図の3D配置を更新しました。表示だけの変更です。
- **English:** App `APP_VERSION` is `1.3.0`; supported `FORMAT_VERSION` is `1.1`. Updates 3D network layouts; this is a display-only change.

## 1.2.0

- **日本語:** アプリ `APP_VERSION` は `1.2.0`、対応する `FORMAT_VERSION` は `1.1` です。相関図と勢力図の分け方の表示名を、作品ごとに `category_labels` で変更できます。
- **English:** App `APP_VERSION` is `1.2.0`; supported `FORMAT_VERSION` is `1.1`. Works can customize their grouping labels in the network and faction views with `category_labels`.

## 1.1.0

- **日本語:** アプリ `APP_VERSION` は `1.1.0`、対応する `FORMAT_VERSION` は引き続き `1.0` です。データセットの履歴、ローカル保存、既定データの指定に対応し、`succeeds` の表示名を「継承」にしました。
- **English:** App `APP_VERSION` is `1.1.0`; supported `FORMAT_VERSION` remains `1.0`. Adds dataset history, local browser storage, default dataset configuration, and changes the `succeeds` label to “Succession”.

## 1.0.0

- **日本語:** アプリ `APP_VERSION` は `1.0.0`、対応する `FORMAT_VERSION` は `1.0` です。形式 1.0 に `network.lineage` とカスタム関係の `upper` を含みます。旧形式 `0.1` も読み込めます。
- **English:** App `APP_VERSION` is `1.0.0`; supported `FORMAT_VERSION` is `1.0`. Format 1.0 includes `network.lineage` and custom relation `upper`. Legacy format `0.1` is still accepted.
- **Release:** First versioned release.
