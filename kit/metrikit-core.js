// metrikit core: registries, event bus, sources, mappings, table store, scope selection, actions, describe().
// The core performs no arithmetic on metric values. It only loads, maps, selects, and formats.

const ROLES = new Set(['dimension', 'value', 'status', 'plan', 'target', 'label']);

/* ---------- declarative mapping ---------- */

function* walk(node, parts, caps) {
  if (!parts.length) { yield [node, caps]; return; }
  if (node === null || typeof node !== 'object') return;
  const [p, ...rest] = parts;
  if (p === '*') for (const [k, v] of Object.entries(node)) yield* walk(v, rest, [...caps, k]);
  else if (Object.prototype.hasOwnProperty.call(node, p)) yield* walk(node[p], rest, caps);
}
const getPath = (node, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), node);
function resolve(expr, node, caps) {
  if (typeof expr !== 'string') return undefined;
  if (/^\$\d+$/.test(expr)) return caps[+expr.slice(1) - 1];
  if (expr === '@') return node;
  if (expr.startsWith('@.')) return getPath(node, expr.slice(2));
  return undefined;
}
export function applyDeclarativeMapping(raw, spec) {
  return spec.tables.map(t => {
    const fields = Object.entries(t.fields).map(([name, f]) => (typeof f === 'string' ? { name, from: f, role: 'value' } : { name, ...f }));
    const rows = [];
    for (const [node, caps] of walk(raw, t.rows ? t.rows.split('.') : [], [])) {
      const row = {};
      for (const f of fields) {
        const v = resolve(f.from, node, caps);
        row[f.name] = v === undefined ? null : v;
        if (f.unitFrom) row[f.name + '@unit'] = resolve(f.unitFrom, node, caps) ?? null;
      }
      rows.push(row);
    }
    return { name: t.table, fields: fields.map(({ from, ...rest }) => rest), rows };
  });
}

function validateTable(t) {
  const problems = [];
  if (!t || typeof t.name !== 'string') return ['table without name'];
  if (!Array.isArray(t.fields) || !Array.isArray(t.rows)) return [`table ${t.name}: fields and rows must be arrays`];
  const names = new Set(t.fields.map(f => f.name));
  for (const f of t.fields) {
    if (!ROLES.has(f.role)) problems.push(`table ${t.name}: field ${f.name} has unknown role ${f.role}`);
    if (f.of && !names.has(f.of)) problems.push(`table ${t.name}: field ${f.name} refers to unknown field ${f.of}`);
  }
  return problems;
}

/* ---------- runtime ---------- */

export function createRuntime() {
  const reg = { sources: new Map(), widgets: new Map(), actions: new Map(), dashboardTypes: new Map(), keys: new Map() };
  const handlers = new Map();
  const tables = new Map();      // name -> {name, fields, rows, source}
  const sources = new Map();     // id -> {id, config, status, loadedAt, error, tables}
  const dashboards = new Map();  // id -> definition
  const warnings = [];
  let base = new URL(location.href);
  let settings = {};

  const rt = {
    /* registries */
    registerSource(type, def) { reg.sources.set(type, { type, ...def }); return rt; },
    registerWidget(id, def) { reg.widgets.set(id, { id, params: {}, span: 6, ...def }); return rt; },
    registerAction(name, def) { reg.actions.set(name, { name, args: {}, ...def }); return rt; },
    registerDashboardType(id, def) { reg.dashboardTypes.set(id, { id, ...def }); return rt; },
    bindKey(key, action, args = {}) { reg.keys.set(key, { action, args }); return rt; },
    widget: id => reg.widgets.get(id),
    dashboardType: id => reg.dashboardTypes.get(id),
    keyBinding: key => reg.keys.get(key),

    /* event bus */
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
      return () => handlers.set(event, handlers.get(event).filter(h => h !== fn));
    },
    emit(event, payload) {
      for (const fn of handlers.get(event) || []) {
        try { fn(payload, rt); } catch (e) { console.error(`metrikit: handler for ${event} failed`, e); }
      }
    },
    warn(message) {
      warnings.push({ at: new Date().toISOString(), message });
      console.warn('metrikit:', message);
      rt.emit('warning', { message });
    },
    get warnings() { return [...warnings]; },

    /* actions */
    async run(name, args = {}) {
      const a = reg.actions.get(name);
      if (!a) { rt.warn(`unknown action ${name}`); return; }
      for (const [k, s] of Object.entries(a.args)) if (s.required && args[k] === undefined) { rt.warn(`action ${name}: argument ${k} missing`); return; }
      try { return await a.run(args, rt); } catch (e) { rt.warn(`action ${name} failed: ${e.message}`); }
    },

    /* workspace */
    get base() { return base; },
    get settings() { return settings; },
    get dashboards() { return dashboards; },
    get sources() { return sources; },
    url: path => new URL(path, base),

    async loadWorkspace(configUrl) {
      base = new URL(configUrl, location.href);
      const cfg = await fetchJson(base);
      settings = cfg.settings || {};
      rt.name = cfg.name || 'Dashboards';
      for (const path of cfg.extensions || []) await rt.loadExtension(path);
      for (const [id, config] of Object.entries(cfg.sources || {})) sources.set(id, { id, config, status: config.enabled === false ? 'disabled' : 'pending', tables: [] });
      for (const path of cfg.dashboards || []) {
        try {
          const d = await fetchJson(rt.url(path));
          if (!d.id || !Array.isArray(d.widgets)) throw new Error('needs id and widgets');
          dashboards.set(d.id, d);
        } catch (e) { rt.warn(`dashboard ${path} skipped: ${e.message}`); }
      }
      await Promise.all([...sources.values()].filter(s => s.status !== 'disabled').map(s => rt.loadSource(s.id)));
      rt.emit('workspace_loaded', { name: rt.name });
    },

    async loadExtension(path) {
      try {
        const mod = await import(rt.url(path).href);
        const init = mod.default || mod.register;
        if (typeof init !== 'function') throw new Error('module exports no default function');
        await init(rt);
      } catch (e) { rt.warn(`extension ${path} not loaded: ${e.message}`); }
    },

    async loadSource(id) {
      const s = sources.get(id);
      const type = reg.sources.get(s.config.type);
      s.status = 'loading';
      try {
        if (!type) throw new Error(`unknown source type ${s.config.type}`);
        const raw = await type.load(s.config, { url: rt.url, warn: rt.warn });
        const produced = await rt.applyMapping(s.config.mapping, raw);
        const problems = produced.flatMap(validateTable);
        if (problems.length) throw new Error(problems.join('; '));
        for (const name of s.tables) if (tables.get(name)?.source === id) tables.delete(name);
        for (const t of produced) tables.set(t.name, { ...t, source: id });
        Object.assign(s, { status: 'ok', loadedAt: new Date(), error: null, tables: produced.map(t => t.name) });
        rt.emit('source_loaded', { source: id, tables: s.tables });
      } catch (e) {
        // Tables of an earlier successful load stay available (failure stays local).
        Object.assign(s, { status: 'failed', error: e.message });
        rt.warn(`source ${id} failed: ${e.message}`);
        rt.emit('source_failed', { source: id, error: e.message });
      }
      rt.emit('tables_updated', { source: id });
    },

    async applyMapping(path, raw) {
      if (!path) throw new Error('source has no mapping');
      if (/\.(m?js)$/.test(path)) {
        const mod = await import(rt.url(path).href);
        if (typeof mod.map !== 'function') throw new Error(`mapping ${path} exports no map()`);
        return mod.map(raw, { warn: rt.warn });
      }
      return applyDeclarativeMapping(raw, await fetchJson(rt.url(path)));
    },

    /* table store */
    table: name => tables.get(name),
    tableNames: () => [...tables.keys()],
    field: (tableName, fieldName) => tables.get(tableName)?.fields.find(f => f.name === fieldName),
    companion(tableName, valueField, role) {
      return tables.get(tableName)?.fields.find(f => f.role === role && f.of === valueField);
    },
    timeField: tableName => tables.get(tableName)?.fields.find(f => f.role === 'dimension' && f.order === 'time'),

    // Select rows by scope. Values: exact value, "*" (precomputed total row), "all" (no filter),
    // "latest" and "latestPerRelease" for the time dimension. Dimensions missing in the table are ignored.
    select(tableName, scope = {}) {
      const t = tables.get(tableName);
      if (!t) return null;
      const dims = t.fields.filter(f => f.role === 'dimension');
      const time = dims.find(f => f.order === 'time');
      let rows = t.rows;
      for (const d of dims) {
        const v = scope[d.name];
        if (v === undefined || v === 'all' || (d === time && (v === 'latest' || v === 'latestPerRelease'))) continue;
        rows = rows.filter(r => r[d.name] === v);
      }
      if (time && scope[time.name] === 'latest') {
        const last = distinct(rows, time.name).pop();
        rows = rows.filter(r => r[time.name] === last);
      }
      if (time && scope[time.name] === 'latestPerRelease') {
        const last = new Map();
        for (const r of rows) last.set(r.release, r[time.name]);
        rows = rows.filter(r => last.get(r.release) === r[time.name]);
      }
      return rows;
    },

    // Rows of all weeks up to the week in scope, in the order the source delivers them.
    history(tableName, scope = {}) {
      const time = rt.timeField(tableName);
      if (!time) return rt.select(tableName, scope) || [];
      const rows = rt.select(tableName, { ...scope, [time.name]: 'all' }) || [];
      const order = distinct(rows, time.name);
      const cur = order.indexOf(scope[time.name]);
      const keep = new Set(cur < 0 ? order : order.slice(0, cur + 1));
      return rows.filter(r => keep.has(r[time.name]));
    },

    // Display name of a dimension value from a catalog table that has this dimension as its only dimension.
    label(dimension, value) {
      if (value === '*') return 'All';
      for (const t of tables.values()) {
        const dims = t.fields.filter(f => f.role === 'dimension');
        if (dims.length === 1 && dims[0].name === dimension) {
          const row = t.rows.find(r => r[dimension] === value);
          if (row) return row.name ?? value;
        }
      }
      return value;
    },
    catalogRow(dimension, value) {
      for (const t of tables.values()) {
        const dims = t.fields.filter(f => f.role === 'dimension');
        if (dims.length === 1 && dims[0].name === dimension) return t.rows.find(r => r[dimension] === value);
      }
      return undefined;
    },
    // Order of dimension values: catalog order when a catalog exists, otherwise source order.
    order(dimension, rows) {
      const vals = distinct(rows, dimension);
      for (const t of tables.values()) {
        const dims = t.fields.filter(f => f.role === 'dimension');
        if (dims.length === 1 && dims[0].name === dimension) {
          const cat = t.rows.map(r => r[dimension]);
          return vals.sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : cat.indexOf(a) - cat.indexOf(b)));
        }
      }
      return vals;
    },

    format(tableName, fieldName, row) {
      const f = rt.field(tableName, fieldName), v = row?.[fieldName];
      if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return '–';
      if (typeof v !== 'number') return String(v);
      const unit = f?.unitFrom ? row[fieldName + '@unit'] : f?.unit;
      if (unit === 'ratio') return Math.round(v * 100) + '%';
      if (unit === 'count') return Math.round(v).toLocaleString('en-US');
      if (unit === '%') return v.toFixed(1) + '%';
      if (unit) return v.toLocaleString('en-US') + ' ' + unit;
      return v.toLocaleString('en-US');
    },
    fieldLabel(tableName, fieldName) {
      const f = rt.field(tableName, fieldName);
      return f?.label || fieldName.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
    },
    status(tableName, valueField, row) {
      const s = rt.companion(tableName, valueField, 'status');
      return (s && row?.[s.name]) || 'na';
    },

    /* self-description */
    describe() {
      return {
        name: rt.name,
        sourceTypes: [...reg.sources.values()].map(({ type, description, params }) => ({ type, description, params })),
        sources: [...sources.values()].map(({ id, config, status, loadedAt, error, tables: t }) => ({ id, type: config.type, mapping: config.mapping, status, loadedAt, error, tables: t })),
        tables: [...tables.values()].map(t => ({ name: t.name, source: t.source, rows: t.rows.length, fields: t.fields })),
        widgets: [...reg.widgets.values()].map(({ id, name, description, params, span }) => ({ id, name, description, span, params })),
        dashboardTypes: [...reg.dashboardTypes.values()].map(({ id, name }) => ({ id, name })),
        actions: [...reg.actions.values()].map(({ name, description, args }) => ({ name, description, args })),
        keys: Object.fromEntries(reg.keys),
        dashboards: [...dashboards.keys()],
        warnings,
      };
    },
  };

  /* built-in source type */
  rt.registerSource('url', {
    description: 'Fetch one JSON document from a URL relative to the workspace',
    params: { url: { type: 'string', required: true } },
    load: async (config, ctx) => fetchJson(ctx.url(config.url)),
  });
  return rt;
}

export function distinct(rows, field) {
  const seen = new Set(), out = [];
  for (const r of rows) if (!seen.has(r[field])) { seen.add(r[field]); out.push(r[field]); }
  return out;
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url.pathname || url}: HTTP ${res.status}`);
  return res.json();
}
