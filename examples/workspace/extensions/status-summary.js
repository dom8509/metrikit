// Project extension: registers one widget and one event handler.
// It shows how a workspace adds components without changing the kit.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default function register(metrikit) {
  // Counts the statuses that the data delivers, for every status field of a table in the current scope.
  // Counting statuses is display logic: it does not change or derive any metric value.
  metrikit.registerWidget('statusSummary', {
    name: 'Status summary',
    description: 'Number of ok, warn, and bad statuses per field',
    span: 6,
    params: {
      table: { type: 'table', required: true },
      values: { type: 'fields', of: 'table', role: 'value', required: true },
    },
    render(el, rows, p) {
      const kinds = ['bad', 'warn', 'ok'];
      el.innerHTML = `<table><tr><th>Field</th>${kinds.map(k => `<th class="n ${k}"><span class="dot"></span> ${k}</th>`).join('')}</tr>
        ${p.values.map(f => {
          const n = Object.fromEntries(kinds.map(k => [k, rows.filter(r => metrikit.status(p.table, f, r) === k).length]));
          return `<tr><td>${esc(metrikit.fieldLabel(p.table, f))}</td>${kinds.map(k => `<td class="n">${n[k] || '–'}</td>`).join('')}</tr>`;
        }).join('')}</table>
        <div class="legend">Registered by <code>extensions/status-summary.js</code> in this workspace.</div>`;
    },
  });

  // Reports critical defects of the latest data as a warning in the runtime.
  metrikit.on('source_loaded', ({ tables }) => {
    if (!tables.includes('kpis')) return;
    const rows = metrikit.select('kpis', { app: '*', target: '*', week: 'latest', release: 'R3.2' }) || [];
    const row = rows[0];
    if (row && row.openDefects_status === 'bad') metrikit.warn(`R3.2 ${row.week}: open defects have status bad`);
  });
}
