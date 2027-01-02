[日本語](DATA_SCHEMA.md) | English

# Data schema (format 1.4)

How to write JSON in a work's repository. See `examples/ash-tower/` for a complete example.

## 1. File structure

```text
dataset-xxx/
  meta.json              Work info, timeline, ranks, custom relations, layout settings
  characters/{id}.json   One file per person
  groups/{id}.json       One file per group
  dist/dataset.json      Generated file for distribution (do not edit)
```

- Use lowercase ASCII letters, digits, and `_` in IDs. Match each filename to its ID.
- IDs appear in share URLs. Do not use words that reveal a person's identity or the ending.
- Do not store character coordinates. The app computes positions from [layout rules](LAYOUT_RULES.en.md); 3D placement is display-only.

## 2. Shared conventions

### Localized text

Use `{ "ja": "王党派", "en": "Royalists" }`. If the display language is missing, the app uses `default_lang`, then any available language.

### Time fields

| Field | Meaning | If omitted |
|---|---|---|
| `from` | When a fact begins | It continues from before the work starts |
| `to` | Last time a fact is true (inclusive) | It has not ended |
| `reveal_at` | When readers learn the fact | The latest of `from` and the related people/groups' `appear_at` values |
| `end_reveal_at` | When readers learn the fact ended | Revealed at the same time as `to` |
| `believed_until` | When a false belief is revealed as wrong | It is not a false belief |

Use `end_reveal_at` with `to`. Do not use `believed_until` with `to`.

### Visibility rules

Let `t` be the selected time.

| Item | Spoiler guard ON (default) | Spoiler guard OFF |
|---|---|---|
| People and groups | Visible from `appear_at` | Visible from the first state's `from` |
| Ordinary facts | Visible after both `from` and `reveal_at` | Visible after `from` |
| Ended facts | Visible through `to`; with `end_reveal_at`, they appear to continue until just before it | Visible through `to` |
| False beliefs | Visible until just before `believed_until` | Hidden |

- Relations appear only when both people are visible. Memberships need both the person and group to be visible.
- With spoiler guard on, the same rules apply to search, route finding, membership counts, and future timeline labels. Future chapter labels show only their numbers.
- The initial time is the first timeline entry. The slider can move without limits.
- The app cannot detect future facts in prose. Split `states` by time.
- Opening the distribution JSON directly can reveal future information.

## 3. `meta.json`

| Field | Required | Meaning |
|---|---|---|
| `schema_version` | Yes | Data format version (current: `1.5`; `0.1` is legacy) |
| `id` / `title` | Yes | Work ID and title |
| `default_lang` / `supported_langs` | Yes | Default and supported languages |
| `timeline_mode` | Yes | `discrete` (volumes/chapters) or `continuous` (years/dates) |
| `timeline` | Yes | Timeline; see below |
| `calendars` | Optional | Calendar conversion for continuous time |
| `ranks` | Optional | Rank list; higher `order` means higher rank |
| `custom_relation_types` | Optional | Custom relation types; IDs start with `x_` |
| `layout` | Optional | Layout and initial display settings; write only values to change |
| `category_labels` | Optional | Grouping labels (format `1.1` or later). Provide localized nouns for any of `nation`, `house`, `faction`, or `organization` |

```json
{
  "category_labels": { "house": { "ja": "寮", "en": "House" } }
}
```

| Field | Meaning |
|---|---|
| `layout.characters` | Format `1.3` or later. Initial character filter: `all` (default) or `main`. |
| `layout.tree.centers` | Format `1.5` or later. A list of one or more person IDs used as family-tree axis people and fallback centers. |
| `layout.faction.group_by_changes` | Format `1.2` or later. An array of `{ "from": "vol3", "group_by": "faction" }`; times must be in timeline order. |
| `layout.network.direction_by_changes` | Format `1.2` or later. An array of `{ "from": "vol3", "direction_by": "none" }`; `direction_by` is `nation`, `house`, `faction`, `organization`, or `none`. Times must be in timeline order. |

With the `main` character filter, people who are never main and groups without a main person are removed before layout. At each time, people whose effective importance is minor and groups whose members are all minor are also hidden. Ancestors of kept child groups remain.

```json
{
  "layout": {
    "faction": { "group_by": "house", "group_by_changes": [{ "from": "vol5", "group_by": "faction" }] },
    "network": { "direction_by": "nation", "direction_by_changes": [{ "from": "vol3", "direction_by": "faction" }] }
  }
}
```

| Field | Meaning |
|---|---|
| `custom_relation_types[].upper` | Upper role in a custom directed relation: `source` or `target`. Defaults to `source`; arrows point from upper to lower. |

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

### Discrete timelines

```json
"timeline_mode": "discrete",
"timeline": [
  { "id": "vol1", "order": 1, "label": { "ja": "第1巻", "en": "Vol. 1" } },
  { "id": "vol2", "order": 2, "label": { "ja": "第2巻", "en": "Vol. 2" } }
]
```

Reference only time IDs defined here.

### Continuous timelines

```json
"timeline_mode": "continuous",
"timeline": { "start": "0796", "end": "0801", "step": "year" },
"calendars": [
  { "id": "uc", "base": true, "label": { "ja": "宇宙暦", "en": "Universal Calendar" } },
  { "id": "ic", "offset": -309, "label": { "ja": "帝国暦", "en": "Imperial Calendar" } }
]
```

- Write all times in the base calendar. In this example, Universal Calendar 796 displays as Imperial Calendar 487.
- Formats: `"1560"`, `"1560-06"`, or `"1560-06-12"`. Use `"-0044"` for BCE.
- A year-only `from` means the start of the year; a year-only `to` means its end.
- Use `"1534~"` for an approximate date and `"1534?"` for an uncertain date. Comparisons use the numeric part; the UI displays “circa” or “estimated”.
- If `timeline.end` includes a month or day, the last time point ends on that date.
- A timeline can span up to 10,000 years.
- Omit unknown times.
- Write Japanese eras as `{ "id": "wareki", "eras": [{ "from": "1558-02-28", "label": {...} }] }`.

## 4. People: `characters/{id}.json`

| Field | Required | Meaning |
|---|---|---|
| `id` | Yes | Person ID |
| `appear_at` | Yes | When readers first see the person |
| `importance` | Optional | `main` or `minor`; defaults to `main` at all times. A state value overrides it from that state onward. |
| `birth` | Optional | `at` (birth date/year), `order` (sibling order), and `reveal_at` |
| `states` | Yes | Information that changes over time |
| `relations` | Yes | Relations authored from this person's side; use `[]` if none |

### Fields in `states`

`importance` (format `1.4` or later), `name`, `aliases`, `title`, `rank`, `status`, `summary` (1–3 lines), and `external_links`.

- The first state needs `name` and `status`.
- Later states contain **only changed fields**. Omitted fields keep their previous values.
- For each field, use the eligible value with the latest `from`. If `from` ties, use the one with the later `reveal_at`.
- `importance` is `main` or `minor`. The state value takes precedence, then the person-level value, then `main`. With spoiler guard on, a state is not used before its `reveal_at`.
- `status` is `alive`, `dead`, `missing`, `left`, or `unknown`.
- External link URLs must start with `https://` or `http://`.

Write “believed missing, later revealed to have been sheltered” like this:

```json
{ "from": "vol3", "status": "missing" },
{ "from": "vol3", "reveal_at": "vol5", "status": "alive" }
```

## 5. Relations between people

Write each relation **once**. The app adds the reverse display automatically.

| `type` | Meaning | Authoring side | Category | 2D line | Arrow direction |
|---|---|---|---|---|---|
| `child_of` | Child of | Child | `kinship` | Solid; dashed for non-biological children | Parent → child |
| `sibling` | Sibling | Either one | `kinship` | Solid | — |
| `spouse` | Spouses | Either one | `romance` | Thick solid | — |
| `engaged` | Engaged | Either one | `romance` | Dashed | — |
| `lover` | Lover | Either one | `romance` | Solid | — |
| `loves` | Loves | Person who loves | `romance` | Solid | Source → target |
| `serves` | Serves | Vassal | `political` | Solid | Lord → vassal |
| `succeeds` | Succession | Successor | `political` | Solid | Predecessor → successor |
| `ally` | Ally/cooperates with | Either one | `political` | Dashed | — |
| `disciple_of` | Disciple of | Disciple | `social` | Solid | Teacher → disciple |
| `friend` | Friend | Either one | `social` | Solid | — |
| `hostile` | Hostile to | Either one | `hostile` | Red double line | — |
| `same_person` | Actually the same person | Either one | `other` | Dotted | — |

For sibling-edge routing in the family tree, see [LAYOUT_RULES.en.md](LAYOUT_RULES.en.md).

In 3D, double lines become thick lines. Dashes, colors, and arrows are the same as in 2D.

| Additional field | Meaning |
|---|---|
| `target` | Other person ID (required) |
| `kind` | `child_of`: `biological`, `adoptive`, `foster`, `step` (required); `sibling`: `blood`, `half`, `adoptive`, `sworn` |
| `label` | Override the text on the edge |
| `strength` | Network attraction strength (0–10); write it to override this relation only |
| Time fields | The five fields in section 2 |

- The app infers siblings with a shared parent. Use `sibling` only if the parent is not in the data or for sworn siblings.
- For remarriage or re-entering service, write two relations with non-overlapping time ranges.
- If only a name or rank changes, keep one person and use `states`. Use `same_person` only when two separately introduced people are later revealed to be one person.

Write “believed to be the birth mother, later revealed to be the foster mother” like this:

```json
{ "type": "child_of", "target": "ira", "kind": "biological", "believed_until": "vol5" },
{ "type": "child_of", "target": "ira", "kind": "foster", "reveal_at": "vol5" }
```

## 6. Groups: `groups/{id}.json`

| Field | Required | Meaning |
|---|---|---|
| `id` / `appear_at` / `color` | Yes | ID, first visible time, and display color |
| `category` | Yes | `nation`, `house`, `faction`, `organization`, or `other` |
| `states` | Yes | `name`, `summary`, `external_links`, and `status` (`active` / `dissolved`); same rules as people |
| `belongs_to` | Yes | Parent groups, with `id` and time fields; use `[]` if none |
| `members` | Yes | People with `id`, `role`, `primary`, and time fields |
| `relations` | Yes | Relations between groups; use `[]` if none |

- When the resolved state has `status: "dissolved"`, hide the group; a later `active` state makes it visible again. A `reveal_at` delays the status change until it is revealed.
- Group relations are `ally`, `hostile`, `at_war`, and `subject_of` (author `subject_of` on the subordinate side).
- Faction mode displays membership counts and group relations. Derived lines from person relations are display-only; this does not change format `1.1`.
- In 3D faction mode, label the selected group first, then groups nearer the viewer, avoiding overlap; use member count to break distance ties. Relation names are shown only for edges touching the selected group, or explicit edges when none is selected.
- People in a child group also count as members of its parent groups; do not duplicate memberships.
- Direct memberships take priority over memberships through a parent group.
- If a person directly belongs to multiple groups of the same category at once, set `"primary": true` on the main one.
- When a role changes, use separate membership periods.

## 7. Automatic validation

**Errors (stop integration)**

1. Missing required fields, wrong types, or undefined `type`, `kind`, `status`, or `rank`.
2. References to missing people, groups, or time points.
3. ID/filename mismatch or duplicate IDs.
4. A relation or membership to itself.
5. Overlapping duplicate relations with the same `type` and `kind`, including a mutual relation written on both sides.
6. Overlapping duplicate membership in the same group.
7. `from` after `to`, `end_reveal_at` without `to`, or using `to` with `believed_until`.
8. Cycles in biological parentage or group nesting.
9. A person has no name or life status at their first appearance.
10. External links not using `https://` or `http://`.

**Warnings (integration continues)**

1. A translation is missing for a supported language.
2. `reveal_at` is earlier than a related person's `appear_at`.
3. A summary is too long (over 120 Japanese or 240 English characters).
4. A person belongs to multiple groups of one category at once without exactly one primary group.
5. A `sibling` relation is present despite a shared parent.
6. Two people serve each other during the same period.
7. A person has no relation or membership.

## 8. Distribution file: `dist/dataset.json`

This file combines data that passed validation. Omitted `reveal_at` values are filled in during the build. Reverse relation labels and inferred siblings use only information visible at each time point, to avoid revealing hidden parents. The app also uses this file for drag-and-drop.

## 9. Format version and compatibility

`schema_version` stores `FORMAT_VERSION`. It is independent of the app's semver `APP_VERSION`.

| Item | Rule |
|---|---|
| Number | Use `major.minor`. |
| Minor bump | Add optional fields or values only. |
| Major bump | Rename, remove, or change the meaning of data; ship a migration command. |
| Older data | Earlier minors of the same major always open. Legacy `0.1` is treated as `1.0`. |
| Newer data | Refuse it and ask for a newer app. Ignoring unknown fields could ignore spoiler controls. |
| Version to declare | Use the lowest format version that includes every field/value the data uses. |

| Format | Added field |
|---|---|
| `1.5` | `layout.tree.centers` |
| `1.4` | `characters[].states[].importance` |
| `1.3` | `characters[].importance`, `layout.characters` |
| `1.2` | `layout.faction.group_by_changes`, `layout.network.direction_by_changes` |
| `1.1` | `category_labels` |
