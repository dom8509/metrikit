// Code mapping for data/metrics-long.json: one record per metric value.
// The declarative mapping language has no pivot, so this module turns
// records of the form {..., metric: "maturity", value: 0.88, status: "warn"}
// into one row per release, week, application, target, and step.
// It produces the same field names as the table "stepMetrics" in mappings/metrics.json,
// so widgets bound to that table work with either data format.

const DIMENSIONS = ['release', 'week', 'app', 'target', 'step'];

// metric name in the source -> value field and status field in the table
const METRICS = {
  'maturity':        ['maturity', 'maturity_status'],
  'trace':           ['trace', 'trace_status'],
  'tests.passRate':  ['passRate', 'passRate_status'],
  'requirements.changeRate': ['changeRate', 'changeRate_status'],
  'code.misra':      ['misra', 'misra_status'],
  'coverage.statement': ['statementCoverage', 'statementCoverage_status'],
  'coverage.branch': ['branchCoverage', 'branchCoverage_status'],
  'coverage.mcdc':   ['mcdcCoverage', 'mcdcCoverage_status'],
};

export function map(raw, ctx) {
  if (!Array.isArray(raw)) throw new Error('metrics-long: expected an array of records');
  const rows = new Map();
  for (const rec of raw) {
    const target = METRICS[rec.metric];
    if (!target) { ctx?.warn?.(`metrics-long: unknown metric "${rec.metric}" skipped`); continue; }
    const dims = { release: rec.release, week: rec.week, app: rec.application, target: rec.target, step: rec.step };
    const key = DIMENSIONS.map(d => dims[d]).join('|');
    const row = rows.get(key) ?? { ...dims };
    row[target[0]] = rec.value;
    row[target[1]] = rec.status;
    rows.set(key, row);
  }
  const fields = [
    { name: 'release', role: 'dimension' },
    { name: 'week', role: 'dimension', order: 'time' },
    { name: 'app', role: 'dimension' },
    { name: 'target', role: 'dimension' },
    { name: 'step', role: 'dimension' },
    ...Object.values(METRICS).flatMap(([v, s]) => [
      { name: v, role: 'value', unit: v === 'misra' ? 'count' : 'ratio' },
      { name: s, role: 'status', of: v },
    ]),
  ];
  return [{ name: 'stepMetrics', fields, rows: [...rows.values()] }];
}
