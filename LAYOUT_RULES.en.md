[日本語](LAYOUT_RULES.md) | English

# Layout rules (Stage 0 review, v0.1)

This describes how positions are computed from data. Coordinates are not stored; they are calculated whenever a view is shown.

## 1. Engine flow

1. **Filter:** Find visible people, relations, and groups for the time, spoiler setting, and N-hop range.
2. **Arrange:** Compute positions with the selected mode.
3. **Resolve overlaps:** Adjust collisions between people, names, and frames.
4. **Move:** Animate briefly from the previous positions to the new ones.

Steps 1, 3, and 4 are shared by all modes. Only step 2 differs. Existing libraries provide the computation base; the layout rules are custom.

### Shared conventions

- The same data, time, mode, and settings always produce the same layout, regardless of which time point was visited first.
- Network mode starts from reference positions computed from the whole dataset and adjusts only visible people. Faction mode uses stable group reference positions.
- Changing a type or group-tag visibility does not rearrange people. Changes to time, mode, spoiler setting, or N-hop center/range do.
- The main-character filter lays out data after removing people who are never main. At each time it also hides people who have become minor and groups with one or more direct members, all minor. Groups with no direct members remain only as ancestors of a kept group. Positions, generations, counts, and derived relations update; group-box order is based on the whole-period reduced data.
- Time and spoiler setting carry over when changing modes.
- The UI remains interactive during layout calculation.

## 2. Network diagram

**Purpose:** See who is connected to whom. Supports 2D and 3D.

1. Place people with strong relations near each other.
2. When two people have multiple relations, use the strongest value.
3. Place highly connected people nearer the center.
4. Pull people in the same group toward each other weakly.
5. Keep unrelated people from drifting too far away.
6. Bend multiple edges between the same two people differently.

Use “Faction” to choose nation, house, faction, or organization. “None” uses the normal force-based network layout; it does not apply “Arrangement”.
“Match work settings” follows `network.direction_by_changes` over time. Choosing a specific grouping keeps it fixed.

When a faction is selected, arrangements are “Generations” (default), “Boxes”, and “Radial”.

### Generations (default)

| Item | Rule |
|---|---|
| Rows | Compute rows from the whole dataset. The upper side of a lineage edge is at least one row above the lower side. Spouses are aligned to one row unless constraints conflict. |
| Time | Cache whole-dataset row order. Empty invisible rows are compressed, while relative order is preserved between time points. |
| Frames | Arrange faction frames as vertical columns side by side. Preserve nesting; people without a frame sit outside the columns. |
| Lineage edges | Route configured lineage relations like a family tree. Routed paths have no arrowheads; row placement shows direction. |
| Spouse edges | Adjacent spouses on one row use a short straight path; non-adjacent spouses use a bracket path. |
| Sibling edges | Same-row siblings without a visible shared parent use brackets. Pairs that share a person share one horizontal line; unrelated pairs get separate lines. If a shared parent is visible, omit the sibling edge and use the parent's shared bus. |
| Birth years | Components not connected by lineage or spouse edges are aligned toward the row whose placed members' average birth year is closest. With no birth year, use the top row. |
| Former membership | When no membership is active, use the latest-ended membership in the selected grouping that passes spoiler-visibility checks. Dead people are gray. |
| Fallback | If the dataset has no relation type listed in `lineage`, use Boxes. “Faction = None” uses the normal network layout, not Generations. |

### Boxes

- Enclose each faction in a rectangular frame and arrange frames vertically and horizontally. Nested group frames remain inside their parent.
- Place each person in only one frame. Choose the main frame as in faction mode. Hide empty frames.
- Place strongly related factions and allies near each other, and hostile factions farther apart. Within a frame, seat strongly related people and people with other shared memberships nearby.
- Frame order and rows come from the whole time span, so they do not change when time moves. Frame size changes with membership.
- Route edges around people and names, avoiding other edges where possible.
- People in `network.axis` get a double ring and a central seat. If omitted, use the most connected person.
- People with no faction are grouped outside frames.

### Radial

- Put the axis person at the center and pull other people toward their faction directions.
- **Group direction:** Assign each group a direction by nation, house, faction, or organization. Choose memberships as in faction mode.
- **Direction assignment:** Divide the circle by group size. Keep child groups inside their parent's span, place allies next to each other, and hostile groups farther apart.
- **When time changes:** Group directions stay fixed. Only people whose membership changed move to a new direction.
- **No group:** Do not assign a direction; place people near their relations.
- **Spacing groups:** Weaken attraction across different directions. Higher `network.direction_pull` separates groups more.

### 3D

- **Boxes:** Place group frames in a relation-aware 3D lattice. Keep each leaf panel's 2D seat grid; parent frames contain children on all three axes.
- Route edges in the same direction as 2D and bulge them toward the viewer. They are less likely to overlap people and names from the front, but perspective can cause overlap from other angles.
- **Radial:** Place groups on the sphere and keep child groups within their parent's cap. Strongly related groups are closer; hostile groups are farther apart.
- **Generations:** Keep generations vertically ordered and spouses on the same row; place each group's children on an x-z lattice. Routed paths stay at the start node's depth until the last segment moves to the other endpoint.
- **None:** Use a 3D force layout based on relationships between people.
- Sibling edges omitted from the normal generations view remain available in the selected-person relationship view.
- **When a person is selected (network):** Center that person and arrange directly related people around them by category. Add more rings in front and behind when needed.
- Clear selection with “Clear selection”, the detail panel’s “×”, Esc, or a click on empty space. The original layout and view are restored.
- People and labels always face the camera and are slightly larger at a distance.

### Relation labels (2D network and family tree)

- Show a label in an open part of an edge that does not overlap a person, name, frame label, other edge, or relation label.
- Skip short edges where text would hide most of the line. When labels compete for space, prefer stronger relations.
- Zooming in can reveal more labels.
- In the family tree, show parent labels above children, once per relation type. While a person is selected, show only their relation labels.

### Lineage relations: `network.lineage`

| Setting | Use |
|---|---|
| Omitted (`["child_of"]`) | Set generations from parent-child relations only. |
| `["child_of", "succeeds"]` | Use both parent-child and succession relations. |
| `["disciple_of"]` | Lay out a one-heir teacher-disciple lineage. |
| Imperial family, etc. (`["child_of"]`) | Preserve parent-child generations only. |

| Note | Detail |
|---|---|
| Succession | Adding `succeeds` places the successor below the predecessor, e.g. a younger brother succeeding an older brother can shift generations. |
| Relation IDs | IDs must be defined and directed. Undefined or undirected IDs fail validation. |
| Custom relations | For a custom `x_` relation, set the upper side with `upper` (`source` or `target`). |

### Arrow directions

| Relation | Authoring side (`source`) | Arrow |
|---|---|---|
| `child_of` | Child | Parent → child |
| `serves` | Vassal | Lord → vassal |
| `succeeds` | Successor | Predecessor → successor |
| `disciple_of` | Disciple | Teacher → disciple |
| `loves` | Person who loves | Source → target |
| Custom directed relation | Defined by the work | Side selected by `upper` → the other side |

- `succeeds` is displayed as “Succession”; its arrow remains predecessor → successor.

Keep the authored relation direction: the author is `source`, and the other person is `target`. Do not swap them to change the arrow.

### Group tags (network and faction)

- Turning a tag off hides people who belong only to that group and their edges. People also belonging to an enabled group stay visible.
- A parent group's tag also toggles its child groups.
- Group-tag filtering changes visibility only; it does not move the remaining people.
- Group tags are not used in the family tree because hiding an intermediate person would break bloodline tracing.

## 3. Family tree

**Purpose:** Explore blood relations, marriage, and adoption. 2D only.

1. Choose between “All” and “Selected person's family”; “All” is the default.
2. “All” shows everyone connected by a visible parent-child, spouse, or non-sworn sibling relation. People with no visible family link are omitted. Visible people listed in `tree.centers` are emphasized as axis people. Rows and left-to-right order use the full-period data, so changing the time or character filter does not reorder people who remain visible.
3. In “Selected person's family,” center the selected person if visible. Otherwise, use the first visible person in `tree.centers`, then the person with the most parent-child and spouse relations.
4. “Selected person's family” shows the center person's ancestors and descendants. There is no generation limit; choose “All generations.” The initial view shows two generations in each direction, from grandparents to grandchildren.
5. Put parents one row above children; spouses and siblings share a row.
6. “Selected person's family” includes the center person's siblings and spouses of visible blood relatives. “All” also shows collateral relatives such as aunts, uncles, and cousins.
7. Place spouses next to one another on the same row. For multiple spouses, use marriage order when arranging them.
8. In “Selected person's family,” order siblings left to right by `birth.order`, then birth year. If neither is available, use ID order.
9. In “Selected person's family,” place adopted children below adoptive parents and draw a separate line to birth parents. The preferred parent can be changed in settings.
10. In “Selected person's family,” if a person cannot fit in one place, e.g. because of cousin marriage, show them twice and mark them as the same person.
11. In “All,” selecting a person highlights them and shows details without changing the layout. In “Selected person's family,” selecting a person centers and rearranges the tree.
12. Separate parent lines with different kinds or parent sets to reduce overlap. Branch siblings with the same kind and parent set from one shared line. Order rows to reduce crossings and add space where many lines pass. Route parent-child edges spanning multiple rows around people and names.
13. Parent-kind colors are consistent across network, family-tree, and 3D views: biological `#0f766e`, adoptive `#7c3aed`, foster `#ea580c`, and step `#64748b`. In the family tree, spread child-side attachment points by up to 12 px and parent-side starts by up to 10 px. Leave a background-colored gap where lines from different parent groups cross, but not between branches within one group.
14. The initial 2D view includes routed lines.

- Use a foster parent as the generation reference only when neither adoptive nor birth parents are visible. Otherwise, show the foster parent beside the child with an edge.
- When a foster or step-parent is centered, place their child one row below.

## 4. Faction diagram

**Purpose:** Show group regions and group relations. Supports 2D and 3D; people appear only as counts.

| Item | Rule |
|---|---|
| Regions | Choose nation, house, faction, or organization. Show every visible group, including empty groups. Counts include descendants; show the direct count when it differs. |
| Unassigned | Use one gray region, omitted when its count is zero. |
| Explicit relations | Render data `ally`, `hostile`, `at_war`, and `subject_of` as thick lines. The `subject_of` arrow points from lord to subject. |
| Derived relations | Thin dashed lines count political/social relations as cooperation, kinship/romance as family/romance, and hostile relations as hostility. Ignore other categories. |
| Suppression | Any explicit relation between a group pair suppresses all derived lines for that pair. Do not derive lines between ancestor and descendant groups. |
| Placement | Assign each person to one home group by direct membership, `primary`, then parent membership. Pack child regions inside parents; explicit bonds affect placement more strongly than derived bonds. |
| Interaction | Selecting a group shows its summary, counts, members, and relations. Member buttons open network mode and select that person. Group tags hide regions and connected edges. |
| 3D | Place top-level regions in all three axes; keep nested regions in the parent plane. Prioritize the selected group, then groups nearer the viewer; use member count to break distance ties, and show only non-overlapping region labels. Name only relations touching the selected group, or explicit relations when none is selected. |
| Dissolved groups | Hide a group from frames, regions, and tags once its `dissolved` state is revealed; show it again if a later state makes it `active`. |

The “Derive from people’s relations” toggle is on by default and hides derived lines when off.
“Match work settings” follows `faction.group_by_changes` over time. Choosing a specific grouping keeps it fixed.

## 5. Per-work settings

Write only values to change under `layout` in `meta.json`. Omitted values use these defaults.

| Setting | Default | Meaning |
|---|---|---|
| `network.relation_strength.{type}` | 2 (see section 2) | Attraction strength per relation type (0–10) |
| `network.same_group_pull` | 2 | Attraction between people in the same group (0–10); used by Boxes only for groups of at most 60 people |
| `network.center_pull` | 3 | Pull of highly connected people toward the center (0–10) |
| `network.arrangement` | `generations` | Faction arrangement: `generations`, `boxes`, or `radial` |
| `network.lineage` | `["child_of"]` | Directed relation IDs used to place upper roles above lower roles in Generations |
| `network.axis` | Most connected person | Person IDs to place at the center |
| `network.direction_by` | `nation` | Grouping: `nation`, `house`, `faction`, `organization`, or `none`. Use `category_labels` to change the displayed category names |
| `network.direction_by_changes` | None | Change network grouping over time (format `1.2` or later; `from` values are in timeline order) |
| `network.direction_pull` | 8 | Radial attraction toward group direction (0–10) |
| `tree.centers` | None | Person IDs (format `1.5` or later). Emphasized as axis people in “All” and used as fallback centers in “Selected person's family” |
| `tree.generations` | 2 | Generations initially shown in each direction in “Selected person's family”; integer ≥1 or `"all"` |
| `tree.primary_parent` | `adoptive` | Parent used for adopted children: `adoptive` or `biological` |
| `faction.group_by` | `nation` | Initial work grouping: `nation`, `house`, `faction`, or `organization` |
| `faction.group_by_changes` | None | Change faction grouping over time (format `1.2` or later; `from` values are in timeline order) |
| `faction.ally_distance` | 0.7 | Distance multiplier for allied factions |
| `faction.hostile_distance` | 1.6 | Distance multiplier for hostile factions |

See [Lineage relations](#lineage-relations-networklineage) for `network.lineage`.

Relation strength priority is relation-level `strength`, work-level `layout`, then the shared default. Defaults are tuned using a 25-person example in Stage 1.

## 6. Adding a mode

A new mode needs:

- Layout rules.
- Defaults and per-work settings.
- 2D/3D support and edge/frame rendering.

Filtering, overlap handling, animation, and the detail panel are shared.

## 7. Stage 1 completion criteria

- All three modes show a 25-person example without overlap between circles and names.
- Opening the same time point twice gives the same layout, regardless of whether it was reached from an earlier or later point.
- “All generations” in the family tree shows every ancestor and descendant in the data.
- In the family tree, parents are always above children and spouses are adjacent; remarriage, adoption, and cousin marriage do not stall layout.
- Different parent edges do not overlap, and edges do not cross people or names. Crossings between edges may remain.
- In the faction diagram, defectors move to their new faction and different faction frames do not overlap.
- With spoiler guard on, invisible people's circles, edges, labels, and counts do not appear.
- Measure layout time for 2,000 people and 5,000 relations to set the Stage 2 performance target.

Assigning time, generation, or rank to 3D height is planned for Stage 5.
