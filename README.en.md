[日本語](README.md) | English

# relationship-visualizer

An app for exploring complex relationships in stories and history at a chosen time, with spoiler settings. It has network, family-tree, and faction views; node positions are computed from the data. Faction mode shows group regions and their relations, with member counts instead of people. Network and faction views also work in 3D. Selecting a person in the network or a group in faction mode shows time-specific details and relations.
Groups are hidden once their dissolved state is revealed and reappear if a later state makes them `active`.

## Before you use it

> [!IMPORTANT]
> - **You are responsible for the rights to the data you enter.** When you create or publish data or diagrams based on other people's works, such as novels, manga, or games, check the law, the rights holder's guidelines, and the terms of the site where you publish. Obtain any permission you need yourself. The author does not review the data you enter.
> - **The author does not receive or store your data.** Local files are used only inside your browser and are never sent anywhere. The history of opened datasets is also stored only in your browser. Data opened by URL is fetched directly by your browser from its source, such as GitHub. The public site is served by Cloudflare, so ordinary access logs are kept.

## Getting started

Use Node.js 24.

```sh
npm ci
npm run dev        # preview
npm test           # tests
npm run validate   # validate example datasets
npm run bench      # measure layouts with 2,000 people and 5,000 relations
```

Validate your dataset with `npx tsx scripts/dataset.ts validate <dataset-folder>` and use `build` to create `dist/dataset.json`. Open the result from the dataset menu (click the work title at the top left) with “手元の dataset.json を開く” (Open local dataset.json), or drag it into the browser. Local files are stored only in this browser and are never sent anywhere.

## Open a dataset

Use the dataset menu to open a URL or switch to a previous entry.

| Item | Behavior |
|---|---|
| GitHub repository or JSON URL | Fetched directly by the browser. GitHub data must be public. |
| URL history | Saved in the browser; the saved copy appears before the latest version is fetched and remains visible if fetching fails. |
| Local file | Stored only in this browser and never sent anywhere. Reopen it from history after a reload. |
| Delete history | Remove entries individually. Removing the current entry returns to the default dataset; deleting the default itself shows an empty start screen. |
| IndexedDB unavailable | History is not saved, but datasets can still be opened. |

When building or self-hosting the app, set `VITE_DEFAULT_DATA` to the dataset to show first:

```sh
VITE_DEFAULT_DATA=owner/repository
```

Vite applies this at build time. If unset, the app uses `izanmaacv/dataset-european-royalty`; set `VITE_DEFAULT_DATA=` for an empty start screen. Showing the default does not add `?data=` to the address.

Start from the [dataset-template](https://github.com/izanmaacv/dataset-template).

## Sample datasets

The tool holds no data. Each sample lives in its own repository and opens through `?data=`. The Harry Potter, Ascendance of a Bookworm, and Star Wars datasets are unofficial fan data; all rights to the works belong to their owners.

| Work | Scope | People | Data | Viewer |
|---|---|---|---|---|
| European royalty | 1485–1558 | 32 | [dataset-european-royalty](https://github.com/izanmaacv/dataset-european-royalty) | [Open](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-european-royalty) |
| Harry Potter (films) | 8 films | 95 | [dataset-harry-potter-films](https://github.com/izanmaacv/dataset-harry-potter-films) | [Open](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-harry-potter-films) |
| Ascendance of a Bookworm | Light novels, Parts 1–5 | 95 | [dataset-ascendance-of-a-bookworm](https://github.com/izanmaacv/dataset-ascendance-of-a-bookworm) | [Open](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-ascendance-of-a-bookworm) |
| Star Wars | Episodes I–IX (release order) | 46 | [dataset-star-wars](https://github.com/izanmaacv/dataset-star-wars) | [Open](https://relationship-visualizer.izanma-acv.workers.dev/?data=izanmaacv/dataset-star-wars) |

Find more datasets under the GitHub topic [relationship-visualizer-dataset](https://github.com/topics/relationship-visualizer-dataset).

## Link to a selected work

Add `?data=` to the page URL to open a work first, so a dataset README can link directly to its viewer.

| Form | Example |
|---|---|
| Public GitHub repository (reads `dist/dataset.json`) | `?data=izanmaacv/dataset-european-royalty` |
| Pin a GitHub ref | `?data=owner/repo@tag` |
| Integrated JSON URL (with CORS access) | `?data=https://example.com/dataset.json` |

Selecting a URL dataset updates the address bar. Opening a local file removes `?data=`. If a JSON URL contains `?` or `&`, encode it with `encodeURIComponent`.

## Versions

The app version, `APP_VERSION` (semver), and data format version, `FORMAT_VERSION`, are independent.

| Tool | Supported data formats |
|---|---|
| `1.10.1 and later` | `0.1` (legacy), `1.0`, `1.1`, `1.2`, `1.3`, `1.4`, `1.5` |
| `1.10.0` | `0.1` (legacy), `1.0`, `1.1`, `1.2`, `1.3`, `1.4`, `1.5` |
| `1.9.0` | `0.1` (legacy), `1.0`, `1.1`, `1.2`, `1.3`, `1.4`, `1.5` |
| `1.8.0` | `0.1` (legacy), `1.0`, `1.1`, `1.2`, `1.3`, `1.4` |
| `1.7.0` | `0.1` (legacy), `1.0`, `1.1`, `1.2`, `1.3` |
| `1.6.0` | `0.1` (legacy), `1.0`, `1.1`, `1.2` |
| `1.5.0` | `0.1` (legacy), `1.0`, `1.1`, `1.2` |
| `1.4.0` | `0.1` (legacy), `1.0`, `1.1` |
| `1.3.0` | `0.1` (legacy), `1.0`, `1.1` |
| `1.2.0` | `0.1` (legacy), `1.0`, `1.1` |
| `1.1.0` | `0.1` (legacy), `1.0` |

- Run `node tools/dataset.mjs version` to see both versions.
- Pin GitHub links to a tag or branch with `@tag` or `@branch`. Without a ref, the link reads `HEAD`.
- See [CHANGELOG.md](CHANGELOG.md) for release details.

## Deployment

The app is published as static files on Cloudflare Workers. Settings are in `wrangler.jsonc`. Connecting this repository in Cloudflare publishes changes merged to `main` automatically.

| Setting | Value |
|---|---|
| Worker name | `relationship-visualizer` (match `name` in `wrangler.jsonc`) |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

Run `npm run build && npx wrangler dev` locally to test the same serving setup.

## Docs

| Quick reference | Read |
|---|---|
| Layout | [Generations and network view](LAYOUT_RULES.en.md#generations-default) |
| Arrows | [Arrow directions](LAYOUT_RULES.en.md#arrow-directions) |
| Lineage | [`network.lineage`](LAYOUT_RULES.en.md#lineage-relations-networklineage) |
| Data format | [DATA_SCHEMA.en.md](DATA_SCHEMA.en.md) |

| Dataset creation | Repository |
|---|---|
| Start from a template | [dataset-template](https://github.com/izanmaacv/dataset-template) |
| Full example | [Sample datasets](#sample-datasets) |

- [Data authoring](DATA_SCHEMA.en.md)
- [Layout rules](LAYOUT_RULES.en.md)
- Examples: `examples/ash-tower` (5 people, with expected validation results) and `examples/twin-crowns` (25 people)

## Architecture

| Path | Role |
|---|---|
| `src/schema` | Data types and relation types |
| `src/data` | Validation, integration, loading, and browser history |
| `src/time` | Time and spoiler checks |
| `src/layout` | Layout engine; one mode per directory in `modes/` |
| `src/app` | Preview UI |

3D rendering uses three.js, loaded only when a 3D view is opened.

To add a mode, implement `LayoutMode` and register it in `layoutModes` in `src/layout/engine.ts`.

## License

Licensed under the [MIT License](LICENSE). You may use, modify, redistribute, and sell it, including for commercial purposes. Keep the copyright notice and permission notice from `LICENSE` in copies and modified versions.

Third-party libraries retain their own licenses. `npm run build` creates their license list at `dist/licenses.md`.

## User responsibility and disclaimer

- **Data rights:** See [Before you use it](#before-you-use-it).
- **No warranty:** The tool is provided as-is. Accuracy, fitness for a purpose, and continued availability are not guaranteed. Specifications may change and publication may stop without notice.
- **Limitation of liability:** To the extent permitted by law, the authors are not responsible for losses or disputes arising from use of the tool or from generated diagrams or data.

## Contributing

This is an individually maintained project; responses to or acceptance of Issues and Pull Requests are not guaranteed.
