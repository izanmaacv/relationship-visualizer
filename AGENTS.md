English | [日本語](AGENTS.ja.md)

# For coding agents

## Read first

| Document | Covers |
|---|---|
| [README.en.md](README.en.md) | Running, deployment, and project structure |
| [DATA_SCHEMA.en.md](DATA_SCHEMA.en.md) | Data format and validation |
| [LAYOUT_RULES.en.md](LAYOUT_RULES.en.md) | Layout, edges, and display behavior |

## Commands

Use Node.js 24.

| Command | Purpose |
|---|---|
| `npm ci` | Install dependencies |
| `npm test` | Run Vitest |
| `npm run validate` | Validate the example datasets |
| `npm run bench` | Measure layout performance |
| `npx tsc -b` | Check the TypeScript build |
| `npx eslint .` | Run lint |
| `npm run build` | Build files for Workers |

- Remove `tsconfig.tsbuildinfo`, created by `npx tsc -b`, before committing.
- Worker settings are in `wrangler.jsonc`. After changing them, check `npm run build` and the Workers deployment configuration.

## Code map

| Path | Role |
|---|---|
| `src/schema` / `src/data` | Schemas, validation, and dataset integration |
| `src/time` | Time and spoiler-guard logic |
| `src/layout` | Layout engine; each mode is in `modes/` |
| `src/app` | 2D and 3D UI |
| `tests` | Vitest tests |
| `examples` | Example datasets |

## Change rules

- When changing UI or layout behavior, update `LAYOUT_RULES.md`, `DATA_SCHEMA.md`, and their English counterparts in the same change.
- Keep human-facing docs concise: use tables or one-fact bullets.
- Directed hierarchy arrows point from the upper role to the lower role.
- Keep `child_of` data as `source=child`, `target=parent`. Never reverse data or layout endpoints just to change the arrow.
- Keep data-format details in [DATA_SCHEMA.en.md](DATA_SCHEMA.en.md), rather than duplicating them here.

## Versioning

| Version | Rule |
|---|---|
| `APP_VERSION` | App semver. Bump minor/patch for display or layout-only releases; keep the data format unchanged. |
| `FORMAT_VERSION` | Independent `major.minor` data format version. |
| Add an optional field/value | Bump the format minor and app version. Reject use under an older declared minor with an error naming the required format. Update `CHANGELOG.md` and the README compatibility table. |
| Breaking format change | Bump the format major and app major; ship a migration command. |

Each app release entry in `CHANGELOG.md` states the supported `FORMAT_VERSION`.

- Consider backward compatibility in every change: existing datasets and old format versions should keep opening where practical. Keeping it is not mandatory; when a change breaks it, follow the breaking-change rule above and state it in `CHANGELOG.md`.

## Distributing the dataset validator

- Dataset repositories use `tools/dataset.mjs`, a Node.js ESM bundle of `scripts/dataset.ts` and its dependencies.
- Generate a bundle with `npm run dataset-tool -- /path/to/dataset-repo/tools/dataset.mjs`.
- The command writes a version and source-commit header and copies `scripts/THIRD_PARTY_LICENSES.txt` next to the bundle.
- In the target dataset repository, run `node tools/dataset.mjs version`, `node tools/dataset.mjs validate .`, and `node tools/dataset.mjs build .`.

- Never hand-edit the generated `tools/dataset.mjs`; rebuild it from the source.
