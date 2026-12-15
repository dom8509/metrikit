// Built-in generic widgets. Each widget declares its parameters, receives the rows that match
// the scope, and renders them. No widget computes metric values; values and statuses come from the data.

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PALETTE = ['var(--ok)', 'var(--bad)', 'var(--warn)', 'var(--na)', 'var(--c1)', 'var(--c2)', 'var(--c4)'];
const LINE = ['var(--c1)', 'var(--mute)', 'var(--c2)', 'var(--ok)', 'var(--c4)', 'var(--bad)'];
const act = (name, args) => `data-action="${name}" data-args="${esc(JSON.stringify(args))}"`;

/* ---------- SVG helpers, taken over from the PoC ---------- */
export function spark(v, c = 'var(--accent)', W = 84, H = 22) {
  v = v.filter(x => typeof x === 'number' && isFinite(x));
  if (v.length < 2) return '';
  const mx = Math.max(...v), mn = Math.min(...v), d = mx - mn || 1;
  const pts = v.map((y, i) => (2 + i * (W - 4) / (v.length - 1)).toFixed(1) + ',' + (H - 3 - (y - mn) / d * (H - 6)).toFixed(1)).join(' ');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:${W}px;height:${H}px;flex:none"><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="1.6"/></svg>`;
}
export function legend(items) {
  return `<div class="legend">${items.map(([c, l]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('')}</div>`;
}
function bar(v, cls, mark) {
  const w = Math.max(0, Math.min(1, v || 0)) * 100;
  return `<div class="bar ${cls}"><i style="width:${w}%"></i>${typeof mark === 'number' ? `<b style="left:${Math.min(1, mark) * 100}%"></b>` : ''}</div>`;
}
function lineChart(labels, series, { ratio }) {
  const W = 560, H = 190, pl = 44, pr = 16, pt = 10, pb = 22, n = Math.max(labels.length - 1, 1);
  const vals = series.flatMap(s => s.v).filter(x => typeof x === 'number');
  const max = ratio ? 1 : (Math.max(...vals, 0) || 1) * 1.12;
  const x = i => pl + i * (W - pl - pr) / n, y = v => pt + (H - pt - pb) * (1 - v / max);
  let s = '';
  for (let g = 0; g <= 4; g++) {
    const v = max * g / 4;
    s += `<line class="gl" x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${pl - 6}" y="${y(v) + 3.5}" text-anchor="end">${ratio ? Math.round(v * 100) + '%' : Math.round(v)}</text>`;
  }
  labels.forEach((l, i) => { if (labels.length <= 6 || i % 2 === 1) s += `<text class="ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`; });
  for (const se of series) {
    const pts = se.v.map((v, i) => (typeof v === 'number' ? x(i).toFixed(1) + ',' + y(v).toFixed(1) : '')).filter(Boolean).join(' ');
    s += `<polyline points="${pts}" fill="none" stroke="${se.c}" stroke-width="2" ${se.dash ? 'stroke-dasharray="5 4"' : ''}/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}">${s}</svg>` + legend(series.map(se => [se.c, se.l]));
}

/* ---------- widgets ---------- */
export default function registerBuiltinWidgets(rt) {
  rt.registerWidget('kpi', {
    name: 'Key figures', description: 'Tiles with value, status, reference value, and trend', span: 12,
    params: {
      table: { type: 'table', required: true },
      values: { type: 'fields', of: 'table', role: 'value', required: true },
      sparkline: { type: 'boolean', default: true },
    },
    render(el, rows, p, ctx) {
      const row = rows[0];
      if (!row) { el.innerHTML = '<div class="mut">No data for this scope.</div>'; return; }
      const hist = p.sparkline === false ? [] : ctx.history();
      el.innerHTML = `<div class="kpis">${p.values.map(f => {
        const st = rt.status(p.table, f, row), ref = rt.companion(p.table, f, 'plan') || rt.companion(p.table, f, 'target');
        const sub = ref ? `${ref.role === 'plan' ? 'Plan' : 'Target'} ${rt.format(p.table, ref.name, row)}` : '&nbsp;';
        return `<div class="kpi ${st}"><div class="l">${esc(rt.fieldLabel(p.table, f))}</div><div class="v">${rt.format(p.table, f, row)}</div>
          <div class="d"><span>${sub}</span>${spark(hist.map(h => h[f]), 'var(--c)', 70, 20)}</div></div>`;
      }).join('')}</div>`;
    },
  });

  rt.registerWidget('table', {
    name: 'Table', description: 'One row per value of a dimension, chosen fields as columns', span: 6,
    params: {
      table: { type: 'table', required: true },
      rowsBy: { type: 'dimension', of: 'table', required: true },
      columns: { type: 'fields', of: 'table', role: 'value', required: true },
    },
    render(el, rows, p) {
      const keys = rt.order(p.rowsBy, rows);
      el.innerHTML = `<table><tr><th></th><th>${esc(rt.fieldLabel(p.table, p.rowsBy))}</th>${p.columns.map(c => `<th class="n">${esc(rt.fieldLabel(p.table, c))}</th>`).join('')}</tr>
        ${keys.map(k => {
          const row = rows.find(r => r[p.rowsBy] === k);
          const lead = p.columns.find(c => rt.companion(p.table, c, 'status')), st = lead ? rt.status(p.table, lead, row) : 'na';
          return `<tr class="click ${st}" ${act('showRow', { table: p.table, match: { [p.rowsBy]: k } })}><td><span class="dot"></span></td>
            <td>${esc(rt.label(p.rowsBy, k))}${rt.label(p.rowsBy, k) !== k ? ` <span class="mut">${esc(k)}</span>` : ''}</td>
            ${p.columns.map(c => { const s = rt.status(p.table, c, row); return `<td class="n ${s}">${s !== 'na' ? '<span class="dot"></span> ' : ''}${rt.format(p.table, c, row)}</td>`; }).join('')}</tr>`;
        }).join('')}</table>`;
    },
  });

  rt.registerWidget('heatmap', {
    name: 'Heat map', description: 'Two dimensions as axes, one value with its status as colour', span: 6,
    params: {
      table: { type: 'table', required: true },
      rows: { type: 'dimension', of: 'table', required: true },
      cols: { type: 'dimension', of: 'table', required: true },
      value: { type: 'field', of: 'table', role: 'value', required: true },
    },
    render(el, rows, p) {
      const rk = rt.order(p.rows, rows), ck = rt.order(p.cols, rows);
      const colHead = k => rt.catalogRow(p.cols, k)?.aspice || k;
      el.innerHTML = `<table class="heat"><tr><th></th>${ck.map(k => `<th class="c" title="${esc(rt.label(p.cols, k))}">${esc(colHead(k))}</th>`).join('')}</tr>
        ${rk.map(r => `<tr><td><b>${esc(r)}</b> <span class="mut">${esc(rt.label(p.rows, r) !== r ? rt.label(p.rows, r) : '')}</span></td>
          ${ck.map(c => { const row = rows.find(x => x[p.rows] === r && x[p.cols] === c);
            return `<td class="h ${rt.status(p.table, p.value, row)}" title="${esc(rt.label(p.cols, c))}: ${rt.format(p.table, p.value, row)}">${row ? rt.format(p.table, p.value, row).replace('%', '') : '–'}</td>`; }).join('')}</tr>`).join('')}</table>
        <div class="legend">Cell value = ${esc(rt.fieldLabel(p.table, p.value))}, colour = status delivered by the data.</div>`;
    },
  });

  rt.registerWidget('trend', {
    name: 'Trend', description: 'Values over the time dimension up to the selected week', span: 6,
    params: {
      table: { type: 'table', required: true },
      values: { type: 'fields', of: 'table', role: 'value', required: true },
    },
    render(el, rows, p, ctx) {
      const hist = ctx.history(), time = rt.timeField(p.table)?.name;
      if (hist.length < 2) { el.innerHTML = '<div class="mut">Not enough weeks for a trend.</div>'; return; }
      const ratio = p.values.every(f => rt.field(p.table, f)?.unit === 'ratio');
      el.innerHTML = lineChart(hist.map(h => h[time]), p.values.map((f, i) => ({
        l: rt.fieldLabel(p.table, f), c: LINE[i % LINE.length], dash: rt.field(p.table, f)?.role === 'plan', v: hist.map(h => h[f]),
      })), { ratio });
    },
  });

  rt.registerWidget('stacked', {
    name: 'Stacked status', description: 'Several counts per row as one stacked bar', span: 6,
    params: {
      table: { type: 'table', required: true },
      rowsBy: { type: 'dimension', of: 'table', required: true },
      values: { type: 'fields', of: 'table', role: 'value', required: true },
    },
    render(el, rows, p) {
      const keys = rt.order(p.rowsBy, rows);
      el.innerHTML = `<table>${keys.map(k => {
        const row = rows.find(r => r[p.rowsBy] === k);
        return `<tr><td>${esc(rt.label(p.rowsBy, k))}</td><td style="width:60%"><div class="stack">${p.values.map((f, i) => row[f] > 0
          ? `<i style="flex:${row[f]};background:${PALETTE[i % PALETTE.length]}" title="${esc(rt.fieldLabel(p.table, f))}: ${rt.format(p.table, f, row)}"></i>` : '').join('')}</div></td></tr>`;
      }).join('')}</table>` + legend(p.values.map((f, i) => [PALETTE[i % PALETTE.length], rt.fieldLabel(p.table, f)]));
    },
  });

  rt.registerWidget('vmodel', {
    name: 'V-model', description: 'Process steps arranged as a V with value, plan, and links', span: 12,
    params: {
      table: { type: 'table', required: true },
      layout: { type: 'object', description: '{ "table": catalog table with side, level, pairedWith, name, aspice }', required: true },
      value: { type: 'field', of: 'table', role: 'value', required: true },
      plan: { type: 'field', of: 'table', role: 'plan' },
      links: { type: 'field', of: 'table', role: 'value' },
    },
    render(el, rows, p) {
      const layout = rt.select(p.layout.table) || [];
      const BW = 220, BH = 60, DY = 86, DX = 52, W = 1100, H = 14 + 5 * DY + BH + 34;
      const pos = s => ({ x: s.side === 'L' ? 16 + s.level * DX : W - 16 - BW - s.level * DX, y: 14 + s.level * DY });
      const by = Object.fromEntries(layout.map(s => [s.step, s])), data = id => rows.find(r => r.step === id);
      let svg = '';
      for (const s of layout.filter(s => s.pairedWith && by[s.pairedWith])) {
        const a = pos(by[s.pairedWith]), b = pos(s), row = data(s.step), yy = a.y + BH / 2, x1 = a.x + BW, x2 = b.x, cx = (x1 + x2) / 2;
        const py = x2 - x1 > 170 ? yy : a.y + BH + 20, st = p.links ? rt.status(p.table, p.links, row) : 'na';
        svg += `<line class="pl" x1="${x1}" y1="${yy}" x2="${x2}" y2="${yy}"/>`;
        if (p.links) svg += `<g class="${st}"><title>${esc(s.traceLink || '')}</title><rect class="pill" x="${cx - 80}" y="${py - 11}" width="160" height="22" rx="11" stroke="var(--c)"/>
          <text class="pt" x="${cx}" y="${py + 4}" text-anchor="middle">${esc(rt.fieldLabel(p.table, p.links))} ${rt.format(p.table, p.links, row)}</text></g>`;
      }
      for (const s of layout) {
        const { x, y } = pos(s), row = data(s.step), st = rt.status(p.table, p.value, row), bw = BW - 24;
        const v = row?.[p.value], pl = p.plan ? row?.[p.plan] : undefined;
        svg += `<g class="node ${st}" ${act('showRow', { table: p.table, match: { step: s.step } })} tabindex="0"><title>${esc(s.name)}</title>
          <rect class="nb" x="${x}" y="${y}" width="${BW}" height="${BH}" rx="8"/><rect x="${x}" y="${y + 6}" width="5" height="${BH - 12}" rx="2.5" fill="var(--c)"/>
          <text class="nt" x="${x + 14}" y="${y + 19}">${esc(s.name)}</text><text class="na2" x="${x + BW - 10}" y="${y + 19}" text-anchor="end">${esc(s.aspice || s.step)}</text>
          <text class="nv" x="${x + 14}" y="${y + 42}">${rt.format(p.table, p.value, row)}</text>
          ${p.plan ? `<text class="ns" x="${x + 66}" y="${y + 41}">Plan ${rt.format(p.table, p.plan, row)}</text>` : ''}
          <rect class="pbg" x="${x + 14}" y="${y + 49}" width="${bw}" height="4" rx="2"/>
          <rect x="${x + 14}" y="${y + 49}" width="${bw * Math.max(0, Math.min(1, v || 0))}" height="4" rx="2" fill="var(--c)"/>
          ${typeof pl === 'number' ? `<rect class="pm" x="${x + 13 + bw * Math.min(1, pl)}" y="${y + 46.5}" width="2" height="9"/>` : ''}</g>`;
      }
      el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">${svg}</svg>` + legend([['var(--ok)', 'ok'], ['var(--warn)', 'warn'], ['var(--bad)', 'bad'], ['var(--na)', 'no data']]) +
        '<div class="legend">Colours are the statuses delivered by the data. Click a process step for all its fields.</div>';
    },
  });
}

export { bar };
