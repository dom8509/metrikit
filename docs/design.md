# Design: Metrikit

Date: 2026-12-15. Status: draft. Background, decisions, and migration path from the PoC: `docs/architecture-concept.md`.

## 1. Purpose

An existing Python metrics tool computes the metrics of an automotive project over the whole V-cycle and writes them as JSON. Metrikit is a browser-based kit that builds dashboards from that JSON. It consists of a small runtime and extensible components. How the kit fetches the JSON, how the JSON is structured, and how the data is displayed are all configurable as extensions.

The kit displays data and never computes metrics. Every value, aggregation, and status comes from the Python tool.

## 2. Design principles

**P1. Small core, everything else is an extension.**
The core contains only mechanisms: loading definitions, the registries, the event bus, the table store, and the render loop. Data sources, data mappings, widgets, dashboard types, and actions are extensions that register with the core.

**P2. The Python tool is the single source of truth.**
The Python tool computes all values, aggregations, plan values, and RAG statuses, and keeps the history of weekly states. The kit performs no arithmetic and applies no thresholds. A dashboard and a report of the Python tool therefore always show the same number for the same metric, scope, and week.

The kit may format values, for example `0.857` as `86%`, and it may select rows by dimension values. Both operations leave the numbers unchanged.

**P3. A neutral table model decouples data from widgets.**
Widgets read only tables with named and typed fields. They never see the JSON format of the Python tool. When the tool changes its format or a second tool is added, only the mapping changes and every widget keeps working.

**P4. Declarative first, code as escape hatch.**
Sources, mappings, widgets, and dashboards are configured as JSON. When the declarative form is not enough, a code extension takes over the same role through the same interface. Example: a mapping handles nested objects declaratively, and a code mapping handles a format that needs a lookup table.

**P5. Definitions are versioned files.**
Dashboards, source configurations, and mappings are JSON files in Git. The kit holds no state of its own beyond user preferences such as the theme.

**P6. Static and serverless.**
The kit is a set of static files. It runs from any web server, from a file share, or from CI artifacts. It needs no backend of its own.

**P7. Shared vocabulary of named actions.**
Every user-facing operation is a named action with an argument schema. Buttons, keyboard shortcuts, the URL, and scripts invoke the same actions.

**P8. Self-description.**
The runtime lists its registered sources, mappings, widgets, actions, and their parameter schemas. The configuration dialog builds its forms from these schemas, so a new widget extension appears in the dialog without changes to the dialog.

**P9. Failure stays local.**
A failing widget breaks only its own tile. A failing source or mapping marks the widgets that depend on it with an error and the age of the last valid data. The rest of the dashboard keeps working.

## 3. Architecture overview

```
 Python metrics tool ──writes──► JSON files or URL
                                       │
 ┌─────────────────────────────── Kit runtime (browser) ──────────────────────────────┐
 │                                     ▼                                               │
 │  Source extension ──raw JSON──► Mapping extension ──tables──► Table store            │
 │                                                                 │                   │
 │  Dashboard definition ──► Scope (release, week, app, ...) ──► row selection          │
 │                                                                 │                   │
 │                                                                 ▼                   │
 │                                         Widget extensions ──► DOM                   │
 │                                                                                     │
 │  Definition loader · Registries · Event bus · Actions · describe()                  │
 └─────────────────────────────────────────────────────────────────────────────────────┘
```

Data flows in one direction: source, mapping, table store, scope selection, widget. Extensions depend on the core, and the core depends on no extension.

## 4. Neutral table model

A table has a name, a list of fields, and rows.

```json
{
  "name": "stepMetrics",
  "fields": [
    { "name": "release",  "role": "dimension" },
    { "name": "week",     "role": "dimension", "order": "time" },
    { "name": "app",      "role": "dimension" },
    { "name": "step",     "role": "dimension" },
    { "name": "maturity", "role": "value",  "unit": "ratio" },
    { "name": "plan",     "role": "value",  "unit": "ratio" },
    { "name": "maturity_status", "role": "status", "of": "maturity" }
  ],
  "rows": [
    { "release": "R3.2", "week": "CW50", "app": "AEB", "step": "SYSQT",
      "maturity": 0.81, "plan": 0.93, "maturity_status": "bad" }
  ]
}
```

Field roles:
- `dimension` identifies a row and can be used for scope selection, heat map axes, and grouping;
- `value` is a number to display, with a unit that controls formatting;
- `status` is one of `ok`, `warn`, `bad`, `na` and belongs to a value field through `of`;
- `plan` and `target` are reference values that belong to a value field through `of`, for example a plan value or a resource budget;
- `label` is display text, for example a description or a link.

A field may carry a `label` with its display name, for example `"label": "Overall maturity"`. Without it, the kit derives a name from the field name.

A table whose only dimension is `step` acts as the catalog of that dimension. The kit takes display names and the order of values from it, so a heat map lists process steps in V-model order.

The Python tool must deliver a row for every scope combination that a dashboard shows. Example: a dashboard "AEB on all targets" needs rows with `app: "AEB"` and `target: "*"`. When no row matches a scope, the widget shows "no data".

## 5. Extension points

| Extension point | Role | Declarative form | Code form |
|---|---|---|---|
| Source | Fetch raw JSON | URL, file list, manifest of weekly files, drag and drop | `load(config, ctx) → raw` |
| Mapping | Turn raw JSON into tables | Path expressions with wildcards and field assignments | `map(raw, ctx) → Table[]` |
| Widget | Render tables | Generic widgets with field bindings | `render(el, data, params, ctx)` |
| Dashboard type | Template for new dashboards | JSON template | not needed |
| Action | Named operation | Not available | `run(args, ctx)` |

### 5.1 Source

A source returns raw JSON and its timestamp. Built-in sources:
- `url`: one JSON file or endpoint;
- `manifest`: a manifest file lists one JSON file per release and week, so the kit loads only the weeks a dashboard needs;
- `file`: JSON that the user drops into the page.

A source can reload on demand or at an interval and emits `source_loaded` or `source_failed`.

### 5.2 Mapping

A declarative mapping walks the raw JSON with path expressions. Wildcards capture keys, and field assignments build rows.

Path and field syntax:
- `rows` is a dot-separated path. `*` matches every key of an object or every element of an array, and each `*` captures the key or index.
- `$1`, `$2`, ... return the captured keys in order.
- `@` returns the matched node, and `@.a.b` returns a value inside it.
- A field is either a short string, for example `"$1"`, or an object with `from`, `role`, and optional `unit`, `unitFrom`, `order`, and `of`.
- A path that matches nothing yields no rows. A field whose expression finds nothing becomes `null`.

Example. Raw JSON from the Python tool:

```json
{ "releases": { "R3.2": { "CW50": { "SYSQT": { "AEB": { "maturity": 0.81, "status": "bad" } } } } } }
```

Mapping:

```json
{
  "table": "stepMetrics",
  "rows": "releases.*.*.*.*",
  "fields": {
    "release": "$1", "week": "$2", "step": "$3", "app": "$4",
    "maturity": "@.maturity", "maturity_status": "@.status"
  }
}
```

Result: one row `{ release: "R3.2", week: "CW50", step: "SYSQT", app: "AEB", maturity: 0.81, maturity_status: "bad" }`.

A code mapping is an ES module with `map(raw, ctx)` and returns the same tables. It covers transformations that the path language cannot express, for example turning one record per metric into one row per step.

A complete example with real-sized data, a declarative mapping, and a code mapping is in `examples/workspace/`. The runtime validates every table against its field list and reports violations per mapping.

### 5.3 Widget

A widget declares its parameters as a schema and receives the rows that match the dashboard scope. Built-in generic widgets:
- `kpi`: tiles with value, status, and sparkline over the `time` dimension;
- `table`: rows with chosen fields;
- `heatmap`: two dimensions as axes, one value field with its status as colour;
- `trend`: value fields over the `time` dimension;
- `stacked`: several value fields as a stacked bar;
- `vmodel`: process steps arranged as a V with value, plan, and status.

A widget in a dashboard is a configuration:

```json
{ "widget": "heatmap", "table": "stepMetrics", "rows": "app", "cols": "step", "value": "maturity" }
```

The heat map takes the colour from `maturity_status`, which the Python tool delivers, and computes nothing itself.

## 6. Dashboard definition

```json
{
  "id": "aeb",
  "name": "AEB Emergency Braking",
  "sources": ["metrics"],
  "scope": { "app": ["AEB"], "target": "*" },
  "controls": [ { "dimension": "release" }, { "dimension": "week", "default": "latest" } ],
  "widgets": [
    { "widget": "kpi", "table": "kpis", "values": ["maturity", "trace", "passRate"] },
    { "widget": "vmodel", "table": "stepMetrics" }
  ]
}
```

`scope` fixes dimension values. `controls` adds selectors to the toolbar, which change the scope at runtime and emit `scope_changed`. A widget may override the dashboard scope with its own `scope`.

Scope values:
- a dimension value, for example `"AEB"`, selects the rows with that value;
- `"*"` selects the rows that the Python tool precomputed over all values of the dimension;
- `"all"` selects the rows of every single value, for example one heat map row per release;
- `"latest"` and `"latestPerRelease"` select weeks by the `time` order.

## 7. Runtime core

| Component | Responsibility |
|---|---|
| Definition loader | Reads the workspace configuration, dashboards, sources, mappings, and extension modules; validates them against their schemas; skips invalid entries with a warning that names the file |
| Registries | Hold sources, mappings, widgets, dashboard types, and actions |
| Event bus | Emits `source_loaded`, `source_failed`, `tables_updated`, `scope_changed`, `before_render`, `widget_failed`; handlers run in registration order |
| Table store | Holds the current tables in memory and answers row selections by scope |
| Render loop | Renders each widget in isolation and shows an error tile when a widget fails |
| `describe()` | Returns all registered entries with their schemas |

## 8. Workspace layout

```
workspace/
├── metrikit.json     # sources, mappings, extension modules, settings
├── sources/          # source configurations
├── mappings/         # declarative mappings or code modules
├── dashboards/       # dashboard definitions
├── extensions/       # project-specific widgets, sources, mappings, actions
└── data/             # JSON output of the Python tool, when served from files
```

## 9. Trust and security

Code extensions run in the page with full access to all loaded data, as in Pi. The kit loads code extensions only from the workspace or from URLs that `metrikit.json` lists. Declarative sources, mappings, and widgets need no trust decision. The kit stores no credentials. When a source needs authentication, the web server or the browser session provides it.

## 10. Technology

The kit is written in TypeScript and delivered as ES modules and static files. Extensions are ES modules that the runtime imports at startup. The Python tool stays unchanged except for its JSON output, which the mapping adapts to.

## 11. Open points

| ID | Open point | Affected parts |
|---|---|---|
| Q5 | Structure of the JSON that the Python tool writes today | Section 5.2, first mapping |
| Q6 | Delivery of the JSON: files next to the kit, a URL of a server, or CI artifacts | Section 5.1, section 8 |
| Q7 | Which scope combinations the Python tool precomputes | Section 4, possible dashboards |
