# Metrikit

Metrikit is a browser-based kit that builds metric dashboards from JSON. It targets automotive projects that track maturity over the whole V-cycle, from customer requirements (SYS.1) to system test (SYS.5), following the Automotive SPICE process steps.

An external metrics tool, for example a Python tool, computes all values, plan values, and statuses and writes them as JSON. Metrikit only displays them. How Metrikit fetches the JSON, how the JSON is structured, and which components display it are configurable as extensions. The design follows tools with a small core and an open extension layer, such as Pi, Rex, and Dagu.

## Contents

| Path | Content |
|---|---|
| `kit/` | Runtime and built-in widgets as ES modules without a build step |
| `examples/workspace/` | Example workspace with sample JSON, mappings, dashboards, and a project extension |
| `docs/design.md` | Design principles and architecture |
| `docs/architecture-concept.md` | Decisions and migration path from the PoC |
| `index.html` | Original proof of concept: one static page with synthetic data |

## Try it

The kit loads its files with `fetch`, so it needs an HTTP server:

```sh
python3 -m http.server 8765
```

Then open:
- http://localhost:8765/examples/workspace/ for the kit with the example workspace;
- http://localhost:8765/ for the original proof of concept.

`examples/workspace/README.md` describes the example data, the mappings, and the keyboard shortcuts.

## Status

Draft. The JSON format of the example (`example-metrics/0.1`) is an assumption, and the kit is plain JavaScript while the design names TypeScript as the target language. All figures are synthetic.
