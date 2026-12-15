# Example workspace

This workspace shows how Metrikit, the dashboard kit described in `docs/design.md`, connects to the JSON output of a Python metrics tool. The JSON format is an assumption. Its purpose is to show that the format can change freely, because only the mapping files depend on it.

## Run

The kit loads its files with `fetch`, which browsers block for `file://` pages. Serve the repository root over HTTP:

```sh
python3 -m http.server 8765
```

Then open http://localhost:8765/examples/workspace/. Keys: `r` reloads the sources, `t` switches the theme, `?` shows the result of `metrikit.describe()`, `a` opens the dialog for a new widget, `Escape` closes the side panel. In the browser console, `metrikit` is the runtime, for example `metrikit.select('kpis', { release: 'R3.2', app: '*', target: '*', week: 'CW51' })`.

Widgets added in the dialog live only in memory until "Export" downloads the dashboard as JSON.

## Kit

| File | Content |
|---|---|
| `kit/metrikit-core.js` | Runtime: registries, event bus, `url` source, declarative mapping engine, code mapping loader, table store, scope selection, actions, `describe()` |
| `kit/widgets.js` | Built-in widgets `kpi`, `table`, `heatmap`, `trend`, `stacked`, `vmodel` |
| `kit/app.js` | Browser shell: sidebar, scope controls, widget grid, side panel, add-widget dialog generated from the widget schemas, URL hash, keys |
| `kit/metrikit.css` | Styles, taken over from the PoC |

The kit is plain JavaScript as ES modules, so it runs without a build step. The design names TypeScript as the target language.

## Files

| File | Content |
|---|---|
| `data/metrics.json` | Example output of the Python tool in a nested format, 336 KB |
| `data/metrics-long.json` | The same kind of data in a flat format with one record per metric, for one release, application, and week |
| `mappings/metrics.json` | Declarative mapping of `metrics.json` onto eight tables |
| `mappings/metrics-long.mjs` | Code mapping of `metrics-long.json`, which pivots records into rows |
| `metrikit.json` | Workspace configuration with sources, mappings, and dashboards |
| `dashboards/*.json` | Three dashboards: whole project, application AEB, target HPC-B |
| `extensions/status-summary.js` | Project extension with the widget `statusSummary` and a `source_loaded` handler that warns about critical defects |
| `index.html` | Page that starts the kit with `metrikit.json` |

## Structure of `data/metrics.json`

```
format, generatedAt, generator, project
catalog
  releases[]       id, status, latestWeek, weeks[]
  applications[]   id, name, asil
  targets[]        id, name, description, applications[]
  steps[]          id, aspice, name, kind, side, level, pairedWith, traceLink
releases
  <release>.data.<application | *>.<target | *>.<week>
    kpis           maturity, requirementsApproved, traceability, testProgress,
                   passRate, openDefects, branchCoverage, misraViolations
    steps.<step>   scope, maturity, trace, defects, and by step kind:
                   requirements | architecture | code | tests, coverage
    resources      only for a single target: cpu, ram, rom, stack, boot
```

Each metric is an object with `value`, an optional `plan` or `target`, and a precomputed `status` of `ok`, `warn`, `bad`, or `na`. `*` stands for the value that the tool computed over all applications or all targets.

Release R3.2 contains all twelve weeks for the whole project and the last four weeks for each application and each target. The other releases contain their latest week for the whole project only.

## Tables produced by `mappings/metrics.json`

| Table | Rows | Dimensions |
|---|---|---|
| `releases`, `applications`, `targets`, `steps` | 4, 5, 4, 11 | catalog entries |
| `kpis` | 51 | release, app, target, week |
| `stepMetrics` | 561 | release, app, target, week, step |
| `testResults` | 255 | release, app, target, week, step |
| `resources` | 60 | release, app, target, week, resource |

## Origin of the numbers

The numbers come from the synthetic data generator of the PoC in `index.html`, so the intended hot spots are visible: AEB tests on HPC-B and unstable requirements of PARK. The row counts above were checked with a throwaway implementation of the mapping language that is not part of this repository.
