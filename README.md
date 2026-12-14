# V-cycle metrics dashboard

Proof of concept for a monitoring dashboard that shows metrics over the whole V-cycle of an automotive project, from customer requirements (SYS.1) to system test (SYS.5), following the Automotive SPICE process steps.

The PoC is one static page without dependencies. Open `index.html` in a browser.

## Features

- V-model dashboard with maturity against plan, traceability, and test coverage per process step
- Dashboards per application, per target, per process step, and per release, created in a dialog from a type template, a scope, and a widget selection
- Release selection with a reporting week, and a comparison of all releases
- Detail metrics for each process step, opened as a widget or by a click on a step
- 17 widgets, among them key figures, heat maps, requirements status, test status, defects, code quality, and target resources
- Export and import of a dashboard as JSON

## Data

All figures are synthetic. The page generates them in `build()` from fixed seeds for one fictional project with 4 releases, 5 applications, and 4 targets. The browser keeps the dashboards in local storage under the key `vcycle-dash-poc-v2`.
