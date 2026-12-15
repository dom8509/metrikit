// Browser shell of the kit: sidebar, toolbar with scope controls, widget grid, drawer, and dialogs.
// Every user operation is a named action, so buttons, keys, and the URL hash use the same vocabulary.
import { createRuntime, distinct } from './metrikit-core.js';
import registerBuiltinWidgets, { esc } from './widgets.js';

const $ = s => document.querySelector(s);
const act = (name, args = {}) => `data-action="${name}" data-args="${esc(JSON.stringify(args))}"`;

export async function start({ workspace }) {
  const rt = createRuntime();
  window.metrikit = rt; // for the console and for scripts
  registerBuiltinWidgets(rt);
  for (const [id, name] of [['v', 'V-model'], ['app', 'Application'], ['target', 'Target'], ['release', 'Release'], ['custom', 'Custom']]) rt.registerDashboardType(id, { name });

  const ui = { active: null, controls: {}, theme: localStorage.getItem('metrikit-theme') || 'dark', dialog: null };

  /* ---------- actions ---------- */
  rt.registerAction('openDashboard', { description: 'Show a dashboard', args: { id: { type: 'string', required: true } },
    run: ({ id }) => { if (!rt.dashboards.has(id)) throw new Error(`no dashboard ${id}`); ui.active = id; ui.controls = {}; closeDrawer(); syncHash(); render(); } });
  rt.registerAction('setScope', { description: 'Set a dimension value of the active dashboard', args: { dimension: { type: 'string', required: true }, value: { type: 'string', required: true } },
    run: ({ dimension, value }) => { ui.controls[dimension] = value; rt.emit('scope_changed', { dimension, value }); closeDrawer(); syncHash(); render(); } });
  rt.registerAction('reload', { description: 'Reload all sources', run: async () => { for (const s of rt.sources.values()) if (s.status !== 'disabled') await rt.loadSource(s.id); render(); } });
  rt.registerAction('toggleTheme', { description: 'Switch between dark and light theme', run: () => { ui.theme = ui.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('metrikit-theme', ui.theme); render(); } });
  rt.registerAction('showRow', { description: 'Show all fields of the row that matches the scope and the given values', args: { table: { type: 'string', required: true }, match: { type: 'object' } },
    run: ({ table, match }) => drawerRow(table, match || {}) });
  rt.registerAction('describe', { description: 'Show what the runtime has registered', run: () => drawerDescribe() });
  rt.registerAction('closeDrawer', { description: 'Close the side panel', run: () => closeDrawer() });
  rt.registerAction('addWidget', { description: 'Open the dialog to add a widget', run: () => openWidgetDialog() });
  rt.registerAction('removeWidget', { description: 'Remove a widget from the active dashboard', args: { index: { type: 'number', required: true } },
    run: ({ index }) => { cur().widgets.splice(index, 1); render(); } });
  rt.registerAction('moveWidget', { description: 'Move a widget forward or back', args: { index: { type: 'number', required: true }, by: { type: 'number', required: true } },
    run: ({ index, by }) => { const w = cur().widgets, j = index + by; if (j >= 0 && j < w.length) { [w[index], w[j]] = [w[j], w[index]]; render(); } } });
  rt.registerAction('exportDashboard', { description: 'Download the active dashboard definition as JSON', run: () => {
    const d = cur(), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2) + '\n'], { type: 'application/json' }));
    a.download = d.id + '.json'; a.click(); URL.revokeObjectURL(a.href);
  } });
  rt.bindKey('r', 'reload').bindKey('t', 'toggleTheme').bindKey('?', 'describe').bindKey('a', 'addWidget').bindKey('Escape', 'closeDrawer');

  /* ---------- DOM events -> actions ---------- */
  document.addEventListener('click', ev => {
    const el = ev.target.closest('[data-action]');
    if (!el) { if (!ev.target.closest('#drawer') && !ev.target.closest('dialog')) closeDrawer(); return; }
    rt.run(el.dataset.action, JSON.parse(el.dataset.args || '{}'));
  });
  document.addEventListener('change', ev => {
    const el = ev.target.closest('[data-scope]');
    if (el) rt.run('setScope', { dimension: el.dataset.scope, value: el.value });
  });
  document.addEventListener('keydown', ev => {
    if (ev.target.closest('input,select,textarea,dialog')) return;
    const b = rt.keyBinding(ev.key);
    if (b) { ev.preventDefault(); rt.run(b.action, b.args); }
  });
  window.addEventListener('hashchange', () => applyHash());
  rt.on('warning', () => renderStatus());

  /* ---------- load ---------- */
  document.documentElement.dataset.theme = ui.theme;
  $('#grid').innerHTML = '<div class="mut">Loading workspace …</div>';
  try { await rt.loadWorkspace(workspace); } catch (e) { $('#grid').innerHTML = `<div class="err">Workspace ${esc(workspace)} could not be loaded: ${esc(e.message)}. Serve the files over HTTP, for example with <code>python3 -m http.server</code>.</div>`; return; }
  ui.active = [...rt.dashboards.keys()][0];
  applyHash(false);
  render();

  /* ---------- helpers ---------- */
  function cur() { return rt.dashboards.get(ui.active); }
  function syncHash() {
    const params = new URLSearchParams({ dashboard: ui.active, ...ui.controls });
    history.replaceState(null, '', '#' + params);
  }
  function applyHash(doRender = true) {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('dashboard') && rt.dashboards.has(h.get('dashboard'))) ui.active = h.get('dashboard');
    ui.controls = {};
    for (const [k, v] of h) if (k !== 'dashboard') ui.controls[k] = v;
    if (doRender) render();
  }

  // Resolve controls in order. Options come from the first widget table that has the dimension,
  // filtered by the scope resolved so far. A missing or unavailable value falls back to the default.
  function resolveScope(d) {
    const scope = { ...(d.scope || {}) }, controls = [];
    for (const c of d.controls || []) {
      const tableName = d.widgets.map(w => w.table).find(t => rt.field(t, c.dimension)?.role === 'dimension');
      const rows = tableName ? rt.select(tableName, { ...scope, [c.dimension]: 'all' }) || [] : [];
      const options = distinct(rows, c.dimension).filter(v => v !== '*');
      let value = ui.controls[c.dimension];
      if (!options.includes(value)) value = c.default === 'latest' ? options[options.length - 1] : options.includes(c.default) ? c.default : options[0];
      scope[c.dimension] = value;
      controls.push({ ...c, options, value });
    }
    return { scope, controls };
  }

  function render() {
    document.documentElement.dataset.theme = ui.theme;
    const d = cur();
    const groups = new Map();
    for (const x of rt.dashboards.values()) { const t = x.type || 'custom'; if (!groups.has(t)) groups.set(t, []); groups.get(t).push(x); }
    $('#side').innerHTML = `<h1>${esc(rt.name)}</h1><div class="proj">Metrikit · example</div>
      ${[...groups].map(([t, list]) => `<div class="grp">${esc(rt.dashboardType(t)?.name || t)}</div>` +
        list.map(x => `<a class="${x.id === ui.active ? 'on' : ''}" ${act('openDashboard', { id: x.id })}>${esc(x.name)}</a>`).join('')).join('')}
      <div class="foot"><button ${act('reload')}>Reload sources <kbd>r</kbd></button><button ${act('describe')}>Describe runtime <kbd>?</kbd></button>
      <button ${act('toggleTheme')}>${ui.theme === 'dark' ? 'Light' : 'Dark'} theme <kbd>t</kbd></button><div id="status"></div></div>`;
    renderStatus();
    if (!d) { $('#top').innerHTML = '<h2>No dashboard available</h2>'; $('#grid').innerHTML = ''; return; }
    const { scope, controls } = resolveScope(d);
    const fixed = Object.entries(d.scope || {}).map(([k, v]) => `<span class="badge">${esc(k)}: ${esc(rt.label(k, v))}</span>`).join('');
    $('#top').innerHTML = `<h2>${esc(d.name)}</h2><span class="badge t">${esc(rt.dashboardType(d.type)?.name || 'Custom')} dashboard</span>${fixed}<span class="sp"></span>
      ${controls.map(c => `<label class="mut">${esc(c.dimension[0].toUpperCase() + c.dimension.slice(1))} <select data-scope="${esc(c.dimension)}">${c.options.map(o => {
        const extra = c.labelFrom ? rt.catalogRow(c.dimension, o)?.[c.labelFrom.field] : '';
        return `<option value="${esc(o)}" ${o === c.value ? 'selected' : ''}>${esc(o)}${extra ? ' · ' + esc(extra) : ''}</option>`; }).join('')}</select></label>`).join('')}
      <button ${act('addWidget')}>Add widget</button><button ${act('exportDashboard')}>Export</button>`;
    rt.emit('before_render', { dashboard: d.id, scope });
    const grid = $('#grid');
    grid.innerHTML = '';
    d.widgets.forEach((w, i) => grid.appendChild(renderWidget(w, i, scope)));
  }

  // Each widget renders in isolation: an error only affects its own tile.
  function renderWidget(w, i, dashScope) {
    const def = rt.widget(w.widget), art = document.createElement('article');
    art.className = 'w';
    art.style.setProperty('--s', w.span || def?.span || 6);
    const title = w.title || def?.name || w.widget;
    art.innerHTML = `<header><h3>${esc(title)}<small>${esc(w.table || '')}</small></h3><span class="ctl">
      <button class="ghost" ${act('moveWidget', { index: i, by: -1 })} title="Move forward">↑</button><button class="ghost" ${act('moveWidget', { index: i, by: 1 })} title="Move back">↓</button>
      <button class="ghost" ${act('removeWidget', { index: i })} title="Remove widget">✕</button></span></header><div class="body"></div>`;
    const body = art.querySelector('.body');
    try {
      if (!def) throw new Error(`widget type "${w.widget}" is not registered`);
      const scope = { ...dashScope, ...(w.scope || {}), ...(w.filter || {}) };
      const rows = rt.select(w.table, scope);
      if (rows === null) {
        const failed = [...rt.sources.values()].find(s => s.status === 'failed');
        throw new Error(`table "${w.table}" is not available${failed ? ` (source ${failed.id}: ${failed.error})` : ''}`);
      }
      def.render(body, rows, w, { scope, history: () => rt.history(w.table, scope) });
    } catch (e) {
      body.innerHTML = `<div class="err">Widget error: ${esc(e.message)}</div>`;
      rt.emit('widget_failed', { widget: w.widget, error: e.message });
    }
    return art;
  }

  function renderStatus() {
    const el = $('#status');
    if (!el) return;
    el.innerHTML = [...rt.sources.values()].map(s => `<div class="src ${s.status === 'ok' ? 'ok' : s.status === 'failed' ? 'bad' : 'na'}"><span class="dot"></span> ${esc(s.id)}: ${esc(s.status)}${s.loadedAt ? ' · ' + s.loadedAt.toLocaleTimeString() : ''}</div>`).join('') +
      (rt.warnings.length ? `<div class="note">${rt.warnings.length} warning(s), see “Describe runtime”.</div>` : '');
  }

  /* ---------- drawer ---------- */
  function openDrawer(html) { $('#drawer').innerHTML = html; $('#drawer').classList.add('open'); }
  function closeDrawer() { $('#drawer').classList.remove('open'); }
  function drawerRow(table, match) {
    const d = cur(), { scope } = resolveScope(d), t = rt.table(table);
    const row = (rt.select(table, { ...scope, ...match }) || [])[0];
    if (!row) return openDrawer(`<div class="dh"><h3>No data</h3><button ${act('closeDrawer')}>✕</button></div>`);
    const dims = t.fields.filter(f => f.role === 'dimension'), vals = t.fields.filter(f => f.role !== 'dimension' && f.role !== 'status');
    const title = match.step ? rt.label('step', match.step) : Object.values(match).join(' · ');
    openDrawer(`<div class="dh"><div><span class="badge">${esc(table)}</span><h3>${esc(title)}</h3>
      <div class="mut">${dims.map(f => `${esc(f.name)} ${esc(row[f.name])}`).join(' · ')}</div></div><button ${act('closeDrawer')}>✕</button></div>
      <table>${vals.map(f => { const s = rt.status(table, f.name, row);
        return `<tr class="${s}"><td>${esc(rt.fieldLabel(table, f.name))}</td><td class="n"><b>${rt.format(table, f.name, row)}</b></td><td class="mut">${esc(f.role)}</td><td style="width:14px">${s !== 'na' ? '<span class="dot"></span>' : ''}</td></tr>`; }).join('')}</table>
      <div class="legend">Generic view of all fields of one row. Opened by the action <code>showRow</code>.</div>`);
  }
  function drawerDescribe() {
    const x = rt.describe();
    openDrawer(`<div class="dh"><div><h3>Runtime</h3><div class="mut">Result of <code>metrikit.describe()</code></div></div><button ${act('closeDrawer')}>✕</button></div>
      <h4>Sources</h4><table>${x.sources.map(s => `<tr><td>${esc(s.id)}</td><td>${esc(s.type)}</td><td>${esc(s.mapping)}</td><td>${esc(s.status)}${s.error ? ': ' + esc(s.error) : ''}</td></tr>`).join('')}</table>
      <h4>Tables</h4><table>${x.tables.map(t => `<tr><td>${esc(t.name)}</td><td class="n">${t.rows} rows</td><td class="mut">${t.fields.map(f => esc(f.name)).join(', ')}</td></tr>`).join('')}</table>
      <h4>Widgets</h4><table>${x.widgets.map(w => `<tr><td>${esc(w.id)}</td><td class="mut">${esc(w.description || '')}</td><td class="mut">${Object.keys(w.params).join(', ')}</td></tr>`).join('')}</table>
      <h4>Actions</h4><table>${x.actions.map(a => `<tr><td>${esc(a.name)}</td><td class="mut">${esc(a.description || '')}</td></tr>`).join('')}</table>
      <h4>Keys</h4><table>${Object.entries(x.keys).map(([k, b]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(b.action)}</td></tr>`).join('')}</table>
      <h4>Warnings</h4>${x.warnings.length ? `<table>${x.warnings.map(w => `<tr><td class="mut">${esc(w.message)}</td></tr>`).join('')}</table>` : '<div class="mut">none</div>'}`);
  }

  /* ---------- add-widget dialog, built from the widget parameter schemas ---------- */
  function openWidgetDialog() {
    const first = [...rt.describe().widgets][0];
    ui.dialog = { widget: first.id, params: { table: rt.tableNames()[0] } };
    renderDialog();
    $('#dlg').showModal();
  }
  function renderDialog() {
    const m = ui.dialog, def = rt.widget(m.widget), dlg = $('#dlg');
    const fieldsOf = (role, dimension) => (rt.table(m.params.table)?.fields || []).filter(f => (dimension ? f.role === 'dimension' : !role || f.role === role || (role === 'value' && f.role === 'plan')));
    const input = (name, s) => {
      const v = m.params[name];
      if (s.type === 'table') return `<select data-p="${name}">${rt.tableNames().map(t => `<option ${t === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      if (s.type === 'dimension') return `<select data-p="${name}"><option value=""></option>${fieldsOf(null, true).map(f => `<option ${f.name === v ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`;
      if (s.type === 'field') return `<select data-p="${name}"><option value=""></option>${fieldsOf(s.role).map(f => `<option ${f.name === v ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`;
      if (s.type === 'fields') return `<div class="chk">${fieldsOf(s.role).map(f => `<label><input type="checkbox" data-pm="${name}" value="${esc(f.name)}" ${(v || []).includes(f.name) ? 'checked' : ''}> ${esc(f.name)}</label>`).join('')}</div>`;
      if (s.type === 'boolean') return `<input type="checkbox" data-p="${name}" ${v ?? s.default ? 'checked' : ''}>`;
      return `<input type="text" data-p="${name}" value="${esc(v === undefined ? '' : JSON.stringify(v))}" placeholder="JSON">`;
    };
    dlg.innerHTML = `<h3>Add widget</h3>
      <label class="f">Widget type</label><div class="seg">${rt.describe().widgets.map(w => `<button type="button" class="${w.id === m.widget ? 'on' : ''}" data-w="${w.id}">${esc(w.name)}</button>`).join('')}</div>
      <div class="mut" style="margin-top:6px">${esc(def.description || '')}</div>
      ${Object.entries(def.params).map(([n, s]) => `<label class="f">${esc(n)}${s.required ? ' *' : ''}</label>${input(n, s)}`).join('')}
      <div class="err" id="derr"></div><div class="act"><button type="button" data-dlg="cancel">Cancel</button><button type="button" class="pri" data-dlg="add">Add</button></div>
      <div class="legend">This form is generated from the parameter schema of the widget, as returned by <code>describe()</code>.</div>`;
    dlg.onclick = ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.w) { m.widget = b.dataset.w; m.params = { table: m.params.table }; renderDialog(); }
      if (b.dataset.dlg === 'cancel') dlg.close();
      if (b.dataset.dlg === 'add') {
        const missing = Object.entries(def.params).filter(([n, s]) => s.required && (m.params[n] === undefined || m.params[n] === '' || (Array.isArray(m.params[n]) && !m.params[n].length))).map(([n]) => n);
        if (missing.length) { $('#derr').textContent = 'Missing: ' + missing.join(', '); return; }
        cur().widgets.push({ widget: m.widget, ...m.params });
        dlg.close(); render();
      }
    };
    dlg.onchange = ev => {
      const t = ev.target;
      if (t.dataset.p) {
        const s = def.params[t.dataset.p];
        if (s.type === 'boolean') m.params[t.dataset.p] = t.checked;
        else if (['table', 'dimension', 'field'].includes(s.type)) m.params[t.dataset.p] = t.value || undefined;
        else { try { m.params[t.dataset.p] = t.value ? JSON.parse(t.value) : undefined; } catch { $('#derr').textContent = `${t.dataset.p}: invalid JSON`; } }
        if (t.dataset.p === 'table') renderDialog();
      }
      if (t.dataset.pm) {
        const l = m.params[t.dataset.pm] || (m.params[t.dataset.pm] = []);
        if (t.checked) l.push(t.value); else l.splice(l.indexOf(t.value), 1);
      }
    };
  }
}
