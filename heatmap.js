/* ============================================================
   PORTFOLIO HEAT MAP - heatmap.js (Portfolio page, "Heat map" tab)
   Values, day change and unrealised result come from /api/snapshot (valuation.py: the one valuation of the whole app, the
   browser prices nothing itself); /api/assets only adds metadata (type, country); sector / fund category from /api/sectors
   (Yahoo Finance via sectors.py).
   ============================================================ */
'use strict';
const Heat = (() => {
const S = { snap: null, sig: null, timers: [], data: null, heat: { group: 'cat', color: 'day' }, sectors: null, charts: {}, tab: '' };
// colours come from the CSS tokens (style.css / heatmap.css, light + dark), read at render time; the values here are dark fallbacks
const tok = (name, dflt) => (window.TVTheme && TVTheme.css(name)) || dflt;
const SERIES = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];
const C = {
  get s() { return SERIES.map((d, i) => tok('--s' + (i + 1), d)); },
  get other() { return tok('--other', '#5d6170'); }, get grid() { return tok('--border', '#2A2E39'); },
  get text() { return tok('--text', '#D1D4DC'); }, get surface() { return tok('--surface', '#1E2130'); },
};
const COUNTRY = { US: 'United States', SE: 'Sweden', NO: 'Norway', DE: 'Germany', GB: 'United Kingdom',
  IE: 'Ireland', LU: 'Luxembourg', NL: 'Netherlands', FI: 'Finland', DK: 'Denmark', CA: 'Canada',
  FR: 'France', KY: 'Cayman Is.', JE: 'Jersey', CH: 'Switzerland', IT: 'Italy', ES: 'Spain', BM: 'Bermuda',
  IL: 'Israel', CN: 'China', TW: 'Taiwan', JP: 'Japan', BE: 'Belgium', AT: 'Austria', '??': 'Unknown' };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf0 = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
const fmt = n => (n == null || isNaN(n)) ? '—' : nf0.format(Math.round(n)).replace('−', '-');
const sgn = n => (n == null || isNaN(n)) ? '—' : (n > 0 ? '+' : '') + fmt(n);
const pct = (n, d = 1) => (n == null || isNaN(n)) ? '—' : n.toFixed(d).replace('.', ',') + '%';
const cls = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const dayLabel = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';

function mkChart(id, cfg) {
  if (S.charts[id]) S.charts[id].destroy();
  const el = $(id);
  if (!el || typeof Chart === 'undefined') return;
  cfg.options = cfg.options || {};
  cfg.options.responsive = true;
  cfg.options.maintainAspectRatio = false;
  cfg.options.animation = { duration: 250 };
  S.charts[id] = new Chart(el, cfg);
}

function doughnut(id, entries, nameFn) {
  const MAX = 7;
  const items = entries.slice(0, MAX);
  const rest = entries.slice(MAX).reduce((s, e) => s + e[1], 0);
  const labels = items.map(e => nameFn(e[0])), data = items.map(e => e[1]);
  const series = C.s, text = C.text;
  const colors = items.map((_, i) => series[i]);
  if (rest > 0) { labels.push('Other'); data.push(rest); colors.push(C.other); }
  const total = data.reduce((a, b) => a + b, 0);
  mkChart(id, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderColor: C.surface, borderWidth: 2 }] },
    options: { cutout: '58%', plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, font: { size: 11 }, color: text,
        generateLabels: ch => ch.data.labels.map((l, i) => ({ text: `${l} ${total ? (data[i] / total * 100).toFixed(0) : 0}%`,
          fillStyle: colors[i], strokeStyle: colors[i], index: i, fontColor: text })) } },
      tooltip: { callbacks: { label: c => ` ${c.label}: ${fmt(c.parsed)} kr (${total ? (c.parsed / total * 100).toFixed(1) : 0}%)` } } } },
  });
}

function table(id, head, rows) {          // class 'stack': wraps, and becomes labelled cards on phones (responsive.css)
  const lab = head.map(h => String(h).replace(/<[^>]*>/g, '').replace(/"/g, '&quot;').trim());
  $(id).classList.add('stack');
  $(id).innerHTML = `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${
    rows.map(r => `<tr>${r.map((c, i) => `<td data-label="${lab[i] || ''}"${c && c.c ? ` class="${c.c}"` : ''}>${c && c.v !== undefined ? c.v : c}</td>`).join('')}</tr>`).join('')}</tbody>`;
}

// ───────── render: portfolio heat map tab ─────────
// Tile size = market value (SEK), tile colour = day change or unrealised %, groups = Yahoo sector / type / country.
const HEAT_SCALE = { day: 3, unreal: 25 };               // % at which the colour is fully saturated
// diverging fills from the heatmap.css tokens --heat-neutral / --heat-good / --heat-bad (light + dark); dark fallbacks here
const HEAT_DARK = { neutral: [58, 63, 80], good: [27, 138, 127], bad: [192, 64, 62] };
const rgbOf = (s, d) => { const m = /^#([0-9a-f]{6})$/i.exec(String(s || '').trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : d; };
const heatPalette = () => ({ neutral: rgbOf(tok('--heat-neutral'), HEAT_DARK.neutral), good: rgbOf(tok('--heat-good'), HEAT_DARK.good), bad: rgbOf(tok('--heat-bad'), HEAT_DARK.bad) });
// tile text: white (TradingView style) unless the fill is too light for it (light theme, small moves), then near-black
const lum = c => c.reduce((s, x, i) => { x /= 255; return s + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); }, 0);
const tileInk = c => { const L = lum(c), white = 1.05 / (L + 0.05), black = (L + 0.05) / 0.0544; return white >= 4 || white >= black ? '#fff' : '#0B0E14'; };

async function ensureSectors() {
  const gen = S.data.generated;
  if (S.sectors && (S.sectors.for === gen || S.sectors.pending_for === gen)) return;
  S.sectors = { ...(S.sectors || {}), pending_for: gen };
  let r;
  try { r = await (await fetch('/api/sectors')).json(); } catch (e) { r = { ok: false, error: String(e), sectors: {} }; }
  S.sectors = { ...r, for: r.pending > 0 ? null : gen, pending_for: null };
  if (S.tab === 'heatmap') renderHeat();
  if (r.pending > 0) setTimeout(ensureSectors, 4000);   // Yahoo lookups still running: ask again
}

function heatCategory(a) {
  const s = S.sectors && S.sectors.sectors && S.sectors.sectors[a.isin];
  if (s) {
    if (s.sector) return s.sector;
    if (s.category) return s.category;
    if (s.quote_type === 'ETF') return 'ETFs';
    if (s.quote_type === 'MUTUALFUND') return 'Funds';
  }
  return a.type === 'ETF/ETC' ? 'ETFs' : a.type === 'Fund' ? 'Funds' : 'Unclassified';
}

function heatRgb(v, kind, P) {
  if (v == null || isNaN(v)) return P.neutral;
  const t = Math.min(Math.abs(v) / HEAT_SCALE[kind], 1), to = v >= 0 ? P.good : P.bad;
  return P.neutral.map((n, i) => Math.round(n + (to[i] - n) * t));
}

// squarified treemap: items [{v}] sorted by v desc -> [{item, x, y, w, h}]
function squarify(items, x, y, w, h) {
  const out = [], total = items.reduce((s, i) => s + i.v, 0);
  if (!total || w <= 0 || h <= 0) return out;
  let rest = items.map(i => ({ i, a: i.v / total * w * h }));
  const worst = (row, side) => {
    const s = row.reduce((t, r) => t + r.a, 0), mx = Math.max(...row.map(r => r.a)), mn = Math.min(...row.map(r => r.a));
    return Math.max(side * side * mx / (s * s), s * s / (side * side * mn));
  };
  while (rest.length) {
    const side = Math.min(w, h);
    const row = [rest[0]]; let k = 1;
    while (k < rest.length && worst([...row, rest[k]], side) <= worst(row, side)) row.push(rest[k++]);
    const s = row.reduce((t, r) => t + r.a, 0);
    if (w >= h) { const cw = s / h; let cy = y; for (const r of row) { const rh = r.a / cw; out.push({ item: r.i, x, y: cy, w: cw, h: rh }); cy += rh; } x += cw; w -= cw; }
    else { const rh = s / w; let cx = x; for (const r of row) { const rw = r.a / rh; out.push({ item: r.i, x: cx, y, w: rw, h: rh }); cx += rw; } y += rh; h -= rh; }
    rest = rest.slice(row.length);
  }
  return out;
}

function heatGroups() {
  const keyFn = { cat: heatCategory, type: a => a.type, country: a => COUNTRY[a.domicile] || a.domicile }[S.heat.group];
  const mk = S.heat.color === 'day' ? 'day_pct' : 'unrealized_pct';
  const held = holdings();
  const total = S.snap ? S.snap.totals.holdings : held.reduce((s, a) => s + a.value, 0);
  const m = new Map();
  for (const a of held) {
    const k = keyFn(a) || 'Unclassified';
    if (!m.has(k)) m.set(k, { name: k, v: 0, items: [], pnl: 0, day: 0 });
    const g = m.get(k);
    g.v += a.value; g.items.push({ a, v: a.value, m: a[mk] });
    g.pnl += a.unrealized || 0;
    g.day += a.day_pnl || 0;                                                        // today's change in kr (snapshot)
  }
  const groups = [...m.values()].sort((x, y) => y.v - x.v);
  for (const g of groups) {
    g.items.sort((x, y) => y.v - x.v);
    g.weight = g.v / total * 100;
    // value-weighted average of the colour metric; none known (funds valued at an older export have no day change) -> null, shown "—"
    g.metric = g.items.some(i => i.m != null) ? g.items.reduce((s, i) => s + (i.m ?? 0) * i.v, 0) / g.v : null;
  }
  return { groups, total, held: S.snap ? S.snap.totals.positions : held.length };
}

function renderHeat() {
  if (!S.data) return;
  ensureSectors();
  document.querySelectorAll('#heat-group .chip').forEach(b => b.classList.toggle('active', b.dataset.g === S.heat.group));
  document.querySelectorAll('#heat-color .chip').forEach(b => b.classList.toggle('active', b.dataset.c === S.heat.color));
  const { groups, total, held } = heatGroups();
  const kind = S.heat.color, unit = kind === 'day' ? 'today' : 'vs. your cost (GAV)';
  const loading = S.heat.group === 'cat' && (!S.sectors || S.sectors.pending > 0 || S.sectors.pending_for);
  const prev = kind === 'day' && S.snap ? S.snap.totals.day_prev : 0;
  $('heat-hint').innerHTML = `${held} holdings, <span class="pv">${fmt(total)} kr</span>. Tile size = market value, colour = change ${unit}`
    + (S.heat.group === 'cat' ? '. Category = sector from Yahoo Finance for stocks; ETFs and funds have no sector there and are grouped as ETFs / Funds.' : '.')
    + (prev ? ` ${prev} holdings whose market has not opened yet today show their last close until it opens.` : '')
    + (loading ? ' Looking up categories…' : '');
  const P = heatPalette();
  $('heat-scale').innerHTML = `<span>−${HEAT_SCALE[kind]}%</span><i style="background:linear-gradient(90deg,rgb(${P.bad}),rgb(${P.neutral}),rgb(${P.good}))"></i><span>+${HEAT_SCALE[kind]}%</span>`;

  const box = $('heat-map'), W = box.clientWidth, H = box.clientHeight, HEAD = 20;
  const tip = $('heat-tip');
  const el = (c, st, html) => `<div class="${c}" style="left:${st.x}px;top:${st.y}px;width:${st.w}px;height:${st.h}px;${st.bg ? 'background:' + st.bg : ''}">${html || ''}</div>`;
  let html = '';
  const data = [];
  for (const gr of squarify(groups, 0, 0, W, H)) {
    const g = gr.item, gx = gr.x + 1, gy = gr.y + 1, gw = gr.w - 2, gh = gr.h - 2;
    const head = gh > 44 && gw > 60;
    html += `<div class="hm-group" style="left:${gx}px;top:${gy}px;width:${gw}px;height:${gh}px"></div>`;
    if (head) html += `<div class="hm-title" style="left:${gx + 4}px;top:${gy + 2}px;width:${gw - 8}px">${esc(g.name)} · ${g.weight.toFixed(1).replace('.', ',')}%</div>`;
    const top = head ? HEAD : 0;
    for (const t of squarify(g.items, gx + 1, gy + top + 1, gw - 2, gh - top - 2)) {
      const a = t.item.a, id = data.push({ a, g }) - 1;
      const big = t.w > 64 && t.h > 36, mid = t.w > 34 && t.h > 20;
      const m = t.item.m, label = m == null ? '' : (m > 0 ? '+' : '') + m.toFixed(1).replace('.', ',') + '%';
      const fill = heatRgb(m, kind, P);
      html += `<div class="hm-tile" data-i="${id}" style="left:${t.x}px;top:${t.y}px;width:${t.w - 1}px;height:${t.h - 1}px;background:rgb(${fill});color:${tileInk(fill)}">`
        + (mid ? `<b style="font-size:${big ? 12 : 11}px">${esc(a.name)}</b>` : '') + (big ? `<span>${label}</span>` : '') + '</div>';
    }
  }
  box.innerHTML = html;
  const move = e => {
    const t = e.target.closest('.hm-tile');
    if (!t) { tip.hidden = true; return; }
    const { a, g } = data[+t.dataset.i], s = S.sectors && S.sectors.sectors && S.sectors.sectors[a.isin] || {};
    tip.innerHTML = `<b>${esc(a.name)}</b><br><span class="pv">${fmt(a.value)} kr</span> · ${(a.value / total * 100).toFixed(1).replace('.', ',')}% of portfolio<br>`
      + `Today: <span class="${cls(a.day_pct)}">${a.day_pct == null ? '—' : pct(a.day_pct, 2)}</span>${a.day_prev ? ` <span class="dim">(last close ${esc(dayLabel(a.day_asof))}, not open yet)</span>` : ''} · Unrealised: <span class="pv ${cls(a.unrealized)}">${sgn(a.unrealized)} kr (${a.unrealized_pct == null ? '—' : pct(a.unrealized_pct, 1)})</span><br>`
      + `${esc(g.name)}${s.industry ? ' · ' + esc(s.industry) : ''} · ${esc(a.type)} · ${esc(COUNTRY[a.domicile] || a.domicile)}`;
    tip.hidden = false;
    const r = box.getBoundingClientRect();
    tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 270) + 'px';
    tip.style.top = Math.min(e.clientY - r.top + 14, r.height - 90) + 'px';
  };
  box.onmousemove = move; box.onmouseleave = () => { tip.hidden = true; };

  // ---- distribution: doughnut + table
  const gname = { cat: 'category', type: 'type', country: 'country' }[S.heat.group];
  $('heat-pie-title').textContent = `Distribution by ${gname} (share of market value)`;
  doughnut('h-pie', groups.map(g => [g.name, g.v]), k => k);
  const dayKr = groups.reduce((s, g) => s + g.day, 0);
  table('tb-heat', [gname[0].toUpperCase() + gname.slice(1), 'Value kr', 'Weight', 'Holdings', 'Unrealised kr', S.heat.color === 'day' ? 'Today' : 'vs. cost'],
    groups.map(g => [esc(g.name), { v: `<span class="pv">${fmt(g.v)}</span>` }, g.weight.toFixed(1).replace('.', ',') + '%', g.items.length,
      { v: `<span class="pv">${sgn(g.pnl)}</span>`, c: cls(g.pnl) }, { v: g.metric == null ? '—' : (g.metric > 0 ? '+' : '') + g.metric.toFixed(2).replace('.', ',') + '%', c: cls(g.metric) }]));

  // ---- concentration read-out
  const plural = gname === 'category' ? 'categories' : gname + 's';
  const top3 = groups.slice(0, 3), topAsset = [...groups.flatMap(g => g.items)].sort((x, y) => y.v - x.v).slice(0, 5);
  const hhi = groups.reduce((s, g) => s + (g.weight / 100) ** 2, 0);
  $('heat-notes').innerHTML = [
    `Biggest ${plural}: ${top3.map(g => `<b>${esc(g.name)}</b> ${g.weight.toFixed(0)}%`).join(', ')} — together ${top3.reduce((s, g) => s + g.weight, 0).toFixed(0)}% of the portfolio.`,
    `Biggest holdings: ${topAsset.map(i => `${esc(i.a.name)} ${(i.v / total * 100).toFixed(1).replace('.', ',')}%`).join(', ')}.`,
    `Spread across ${groups.length} ${plural} (concentration index ${hhi.toFixed(2).replace('.', ',')}; 1 = everything in one, ${(1 / groups.length).toFixed(2).replace('.', ',')} = perfectly even).`,
    S.heat.color === 'day' ? `Today the portfolio moved about <span class="pv">${sgn(dayKr)} kr</span> (live day changes where available).` : `Open positions are <span class="pv">${sgn(groups.reduce((s, g) => s + g.pnl, 0))} kr</span> vs. your average cost.`,
  ].map(x => `<li>${x}</li>`).join('');
}


// ───────── the holdings to draw: snapshot values joined with the /api/assets metadata ─────────
function holdings() {
  const meta = new Map((S.data.assets || []).map(a => [a.isin, a]));
  if (!S.snap) return (S.data.assets || []).filter(a => a.value > 0);            // snapshot not loaded: /api/assets is already valued by the server
  return Object.entries(S.snap.assets).filter(([, x]) => x.value > 0).map(([isin, x]) => ({ ...(meta.get(isin) || {}), isin, name: x.name, type: x.type || (meta.get(isin) || {}).type,
    value: x.value, unrealized: x.unrealized, unrealized_pct: x.unrealized_pct, day_pct: x.day_pct, day_pnl: x.day_pnl, day_prev: x.day_prev, day_asof: x.day_asof, live: x.live }));
}

function status() {
  const el = $('heat-status');
  if (!S.data) return;
  const t = S.snap && S.snap.totals;
  if (!t) { el.innerHTML = '<span class="dot"></span>Valuation not loaded yet.'; return; }
  const when = S.snap.asof ? S.snap.asof.slice(11, 16) : '';
  el.innerHTML = t.live_positions
    ? `<span class="dot live"></span>Valued ${when} with live prices for ${t.live_positions} of ${t.positions} holdings; the others at the Nordnet export of ${esc(S.snap.export_date || '?')}.`
    : `<span class="dot"></span>Live prices unavailable; all ${t.positions} holdings at the Nordnet export of ${esc(S.snap.export_date || '?')}.`;
}

// ───────── load + public API ─────────
async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store' });
  const d = await r.json();
  if (!r.ok || d.error) throw new Error(d.error || 'HTTP ' + r.status);
  return d;
}

async function load() {
  try {
    [S.data, S.snap] = await Promise.all([getJSON('/api/assets'), getJSON('/api/snapshot').catch(() => null)]);
    $('heat-error').hidden = true;
    renderHeat();
    status();
  } catch (e) {
    $('heat-error').hidden = false;
    $('heat-error').textContent = 'Could not load holdings: ' + e.message + '. Start the app with python server.py.';
  }
}

// No timers of its own (keeps the page light): the Portfolio page sends every fresh valuation ('tvsnapshot') and every
// file change ('tvfiles'). The map is redrawn only while it is on screen; otherwise once when it scrolls into view.
let onScreen = true, dirty = false;
function redraw() {
  if (S.tab !== 'heatmap' || !S.data) return;
  if (!onScreen) { dirty = true; return; }
  dirty = false; renderHeat(); status();
}
window.addEventListener('tvsnapshot', e => { S.snap = e.detail; redraw(); });
window.addEventListener('tvfiles', () => { if (S.tab === 'heatmap') { S.sectors = null; S.snap = null; load(); } });

function show() {
  S.tab = 'heatmap';
  load();
  const sec = document.getElementById('heatmap-section');
  if (sec && 'IntersectionObserver' in window && !S.io) {
    S.io = new IntersectionObserver(es => { onScreen = es.some(x => x.isIntersecting); if (onScreen && dirty) redraw(); }, { rootMargin: '200px' });
    S.io.observe(sec);
  }
}
function hide() { S.tab = ''; }

function bind() {
  $('heat-group').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { S.heat.group = b.dataset.g; renderHeat(); } });
  $('heat-color').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { S.heat.color = b.dataset.c; renderHeat(); } });
  window.addEventListener('resize', () => { if (S.tab === 'heatmap') renderHeat(); });
  window.addEventListener('tvthemechange', () => { if (S.tab === 'heatmap') renderHeat(); });      // light / dark switch (theme.js)
  $('heat-refresh').addEventListener('click', () => { S.sectors = null; S.snap = null; load(); });
}
bind();
return { show, hide };
})();
