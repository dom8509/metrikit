# Concept: from PoC to Metrikit

Date: 2026-12-15. Status: draft, not implemented. Target design: `docs/design.md`.

## Goal

The PoC in `index.html` computes synthetic metrics and displays them in the browser. An existing Python metrics tool already computes real metrics and writes them as JSON. The goal is a browser-based kit that builds dashboards from this JSON out of extensible components. The way the kit fetches the JSON and the structure of the JSON are configurable as extensions.

## Decisions

| ID | Decision | Consequence |
|---|---|---|
| D1 | The Python tool computes all values, aggregations, plan values, and RAG statuses. The kit only displays. | The kit has no metric formulas and no thresholds. The tool must precompute every scope combination that a dashboard shows. |
| D2 | Mappings are declarative by default. A code module handles cases that the declarative form cannot express. | The kit needs a small path language and a code interface with the same output. |
| D3 | The kit is static and has no server. | Snapshots, history, CLI commands, and quality gates stay with the Python tool. |

D1 to D3 replace the earlier idea of a full metrics platform with its own core, adapters, snapshot store, and `metrikit` CLI.

## References and adopted principles

| Reference | Principle | Application to the kit |
|---|---|---|
| Pi | Small core, features as extensions through `pi.register*` and `pi.on` | Registries for sources, mappings, widgets, dashboard types, and actions; event bus |
| Pi | Packages bundle extensions and resources | A package bundles widgets, mappings, and dashboard templates |
| Rex | Generic core object, the block with creators and flavors | Generic core object, the table with typed fields |
| Rex | Named actions as a shared vocabulary | One action registry for buttons, keys, URL, and scripts |
| Rex | Self-describing API through `rex api describe` | `describe()` lists all extensions with parameter schemas; the configuration dialog is built from them |
| Dagu | Declarative definitions as files, web UI as viewer | Dashboards, sources, and mappings as JSON in Git |
| Grafana | Data frames between data sources and panels | Neutral table model between mappings and widgets |

## Mapping of the PoC to the kit

| PoC part | Location in `index.html` | Target |
|---|---|---|
| `build()` with synthetic data | master data and measurement section | Python tool; for demos a sample JSON file with a mapping |
| `agg()`, `rag()`, `ragAbs()`, `ragMax()` | measurement section | Python tool (D1) |
| Metric literals and thresholds in widgets | `wKpis`, `detailGroups`, other widgets | Python tool delivers values and statuses; widgets get field bindings |
| `WIDGETS` registry | widget list | Widget registry with parameter schemas |
| 17 special widgets | widget functions | Six generic widgets: `kpi`, `table`, `heatmap`, `trend`, `stacked`, `vmodel` |
| `detailGroups()` with `if/else` per step kind | detail section | Dashboard definition per process step kind, or a `table` widget with field groups |
| `TYPES` | dashboard types | Dashboard type registry |
| Dashboard JSON with export and import | state section | Dashboard files in the workspace |
| `data-act` click chain | event section | Action registry |
| `render()` with `try/catch` per widget | rendering section | Render loop, unchanged in principle |
| SVG helpers `spark`, `stack`, `bar`, `lineChart`, `legend` | chart section | Shared rendering helpers for widget extensions |

## Similar tools

- **Grafana with the Infinity data source plugin** reads JSON from URLs and maps it with JSONPath onto Grafana tables. It needs a Grafana server and has no V-model view. It is the main alternative to building the kit and should be evaluated first. Its current state has not been checked.
- **Observable Framework** is a static site generator for dashboards whose data loaders may be written in any language, including Python. It is an option as the base for the kit.
- **Squore** by Vector is a commercial quality dashboard for safety-critical projects and replaces the Python tool rather than the kit.

## Steps

1. Obtain a sample JSON file from the Python tool and write its first declarative mapping by hand.
2. Define the table model and the declarative mapping language, and validate the sample mapping against it.
3. Extract the runtime core from `index.html`: definition loader, registries, table store, render loop.
4. Convert the PoC widgets into the six generic widgets with parameter schemas, reusing the SVG helpers.
5. Add the sources `url`, `manifest`, and `file`.
6. Build the configuration dialog from `describe()`.
7. Add the code interfaces for mappings, sources, and widgets, and load project extensions from the workspace.

## Open questions

- Q5: What structure does the JSON of the Python tool have today?
- Q6: How is the JSON delivered: as files next to the kit, from a server URL, or as CI artifacts?
- Q7: Which scope combinations does the Python tool precompute, for example per application, per target, and for all targets together?
