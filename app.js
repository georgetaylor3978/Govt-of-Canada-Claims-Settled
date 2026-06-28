/* ================================================================
   app.js
   Government Suits Dashboard — Claims Against the Crown
   Public Accounts of Canada | 2006-2025
   ================================================================ */
'use strict';

/* ── Colour palette ── */
const CHART_COLOURS = [
    '#3b82f6','#c9a227','#10b981','#f43f5e','#8b5cf6',
    '#0ea5e9','#f59e0b','#ec4899','#14b8a6','#6366f1'
];
const CHART_ALPHAS = CHART_COLOURS.map(c => c + 'cc');

/* ── Formatting helpers ── */
const fmt$ = v => {
    if (v >= 1e9)  return '$' + (v/1e9).toFixed(2) + ' B';
    if (v >= 1e6)  return '$' + (v/1e6).toFixed(2) + ' M';
    if (v >= 1e3)  return '$' + (v/1e3).toFixed(1) + ' K';
    return '$' + Math.round(v).toLocaleString();
};
const fmtN = v => v.toLocaleString();
const fmtFull$ = v => '$' + Math.round(v).toLocaleString('en-CA');

/* ── State ── */
let DB = null;          // raw data.json
let filtered = [];      // filtered record indices
let sortCol   = null;
let sortDir   = 1;
let detailPage = 1;
const PAGE_SIZE = 50;

/* ── Chart instances ── */
let trendChart       = null;
let top10Chart       = null;
let portfolioChart   = null;
let claimsCountChart = null;
let claimTypeChart   = null;

/* ── Decode a record (returns plain object) ── */
// records: [year, claimTypeIdx, holderIdx, payeeIdx, deptIdx, portfolioIdx, amount]
const R_YEAR  = 0, R_CT  = 1, R_HOLD = 2, R_PAYEE = 3,
      R_DEPT  = 4, R_PORT = 5, R_AMT  = 6;

function decode(r) {
    return {
        year:      r[R_YEAR],
        claimType: DB.claimTypes[r[R_CT]]  || '',
        holder:    DB.holders[r[R_HOLD]]   || '',
        payee:     DB.payees[r[R_PAYEE]]   || '',
        dept:      DB.depts[r[R_DEPT]]     || '',
        portfolio: DB.portfolios[r[R_PORT]] || '',
        amount:    r[R_AMT]
    };
}

/* ════════════════════════════════════
   BOOT
════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', async () => {
    applyTheme();
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);
    document.getElementById('resetBtn').addEventListener('click', resetFilters);
    document.getElementById('yearFrom').addEventListener('change', onFilterChange);
    document.getElementById('yearTo').addEventListener('change', onFilterChange);
    document.getElementById('portfolioFilter').addEventListener('change', onPortfolioChange);
    document.getElementById('deptFilter').addEventListener('change', onFilterChange);
    document.getElementById('searchBox').addEventListener('input', onFilterChange);

    // table sort headers
    document.querySelectorAll('.data-table th[data-col]').forEach(th => {
        th.addEventListener('click', () => handleSort(th));
    });

    try {
        const resp = await fetch('data.json');
        DB = await resp.json();
        onDataLoaded();
    } catch (e) {
        document.getElementById('dataStatus').textContent = '⚠ Failed to load data';
        console.error(e);
    }
});

/* ════════════════════════════════════
   AFTER DATA LOAD
════════════════════════════════════ */
function onDataLoaded() {
    // set year range from meta
    const minY = DB.meta.minYear || 2006;
    const maxY = DB.meta.maxYear || 2025;
    const yFrom = document.getElementById('yearFrom');
    const yTo   = document.getElementById('yearTo');
    yFrom.min = minY; yFrom.max = maxY; yFrom.value = minY;
    yTo.min   = minY; yTo.max   = maxY; yTo.value   = maxY;

    buildPortfolioFilter();
    buildDeptFilter('');

    applyFilters();
    document.getElementById('dataStatus').textContent =
        `✓ ${fmtN(DB.meta.recordCount)} records loaded`;
    document.getElementById('loadingOverlay').classList.add('hidden');
}

/* ── Portfolio dropdown ── */
function buildPortfolioFilter() {
    const sel = document.getElementById('portfolioFilter');
    sel.innerHTML = '<option value="">‹All Portfolios›</option>';
    const portfolios = [...DB.portfolios].sort();
    portfolios.forEach(p => {
        if (!p || p === 'Unknown') return;
        const opt = document.createElement('option');
        opt.value = p; opt.textContent = p;
        sel.appendChild(opt);
    });
}

function buildDeptFilter(portfolioFilter) {
    const sel = document.getElementById('deptFilter');
    const prev = sel.value;
    sel.innerHTML = '<option value="">‹All Departments›</option>';

    // build dept→portfolio map from records
    const deptPortMap = {};
    DB.records.forEach(r => {
        const d = DB.depts[r[R_DEPT]] || '';
        const p = DB.portfolios[r[R_PORT]] || '';
        if (d) deptPortMap[d] = p;
    });

    const depts = Object.keys(deptPortMap)
        .filter(d => !portfolioFilter || deptPortMap[d] === portfolioFilter)
        .sort();

    depts.forEach(d => {
        if (!d || d === 'Unknown') return;
        const opt = document.createElement('option');
        opt.value = d; opt.textContent = d;
        sel.appendChild(opt);
    });

    // restore previous if still valid
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function onPortfolioChange() {
    const portfolio = document.getElementById('portfolioFilter').value;
    buildDeptFilter(portfolio);
    onFilterChange();
}

/* ════════════════════════════════════
   FILTERING
════════════════════════════════════ */
function onFilterChange() { applyFilters(); }

function applyFilters() {
    const yFrom    = +document.getElementById('yearFrom').value;
    const yTo      = +document.getElementById('yearTo').value;
    const portfolio = document.getElementById('portfolioFilter').value;
    const dept      = document.getElementById('deptFilter').value;
    const search    = document.getElementById('searchBox').value.trim().toLowerCase();

    filtered = DB.records.filter(r => {
        if (r[R_YEAR] < yFrom || r[R_YEAR] > yTo) return false;
        if (portfolio && DB.portfolios[r[R_PORT]] !== portfolio) return false;
        if (dept      && DB.depts[r[R_DEPT]]      !== dept)      return false;
        if (search) {
            const ct  = (DB.claimTypes[r[R_CT]]  || '').toLowerCase();
            const pay = (DB.payees[r[R_PAYEE]]    || '').toLowerCase();
            const dep = (DB.depts[r[R_DEPT]]      || '').toLowerCase();
            const hol = (DB.holders[r[R_HOLD]]    || '').toLowerCase();
            if (!ct.includes(search) && !pay.includes(search) &&
                !dep.includes(search) && !hol.includes(search)) return false;
        }
        return true;
    });

    detailPage = 1;
    updateKPIs();
    updateCharts();
    updateTop10Table();
    updateDetailTable();
}

function resetFilters() {
    const minY = DB.meta.minYear || 2006;
    const maxY = DB.meta.maxYear || 2025;
    document.getElementById('yearFrom').value = minY;
    document.getElementById('yearTo').value   = maxY;
    document.getElementById('portfolioFilter').value = '';
    buildDeptFilter('');
    document.getElementById('deptFilter').value = '';
    document.getElementById('searchBox').value  = '';
    applyFilters();
}

/* ════════════════════════════════════
   KPIs
════════════════════════════════════ */
function updateKPIs() {
    const total   = filtered.reduce((s,r) => s + r[R_AMT], 0);
    const count   = filtered.length;
    const avg     = count ? total / count : 0;
    const largest = filtered.reduce((m,r) => Math.max(m, r[R_AMT]), 0);
    const depts   = new Set(filtered.map(r => r[R_DEPT])).size;

    document.getElementById('kpiTotalPaid').textContent   = fmt$(total);
    document.getElementById('kpiRecordCount').textContent = fmtN(count);
    document.getElementById('kpiDeptCount').textContent   = fmtN(depts);
    document.getElementById('kpiAvgPerClaim').textContent = fmt$(avg);
    document.getElementById('kpiLargestClaim').textContent= fmt$(largest);
}

/* ════════════════════════════════════
   CHARTS
════════════════════════════════════ */
function chartDefaults() {
    const isDark = !document.body.classList.contains('light-mode');
    return {
        gridColor:  isDark ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.07)',
        textColor:  isDark ? '#8b9ab8' : '#5a6d8e',
        legendColor:isDark ? '#e2e8f4' : '#0f1523'
    };
}

function destroyChart(chart) { if (chart) chart.destroy(); }

/* Chart.js global defaults */
Chart.defaults.font.family = "'Inter', system-ui, sans-serif";
Chart.defaults.animation.duration = 400;

/* ─── Trend line ─── */
function buildTrend() {
    const yearMap = {};
    filtered.forEach(r => {
        const y = r[R_YEAR];
        yearMap[y] = (yearMap[y] || 0) + r[R_AMT];
    });
    const years  = Object.keys(yearMap).map(Number).sort((a,b)=>a-b);
    const totals = years.map(y => yearMap[y]);

    const { gridColor, textColor, legendColor } = chartDefaults();

    destroyChart(trendChart);
    trendChart = new Chart(document.getElementById('trendChart'), {
        type: 'line',
        data: {
            labels: years,
            datasets: [{
                label: 'Total Paid ($)',
                data: totals,
                borderColor: '#c9a227',
                backgroundColor: 'rgba(201,162,39,.10)',
                borderWidth: 2.5,
                pointBackgroundColor: '#c9a227',
                pointRadius: 4,
                pointHoverRadius: 7,
                fill: true,
                tension: .35
            }]
        },
        options: {
            responsive: true,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { labels: { color: legendColor, font: { size: 12 } } },
                tooltip: {
                    callbacks: {
                        label: ctx => ' ' + fmtFull$(ctx.raw)
                    }
                }
            },
            scales: {
                x: { ticks: { color: textColor }, grid: { color: gridColor } },
                y: { ticks: { color: textColor, callback: v => fmt$(v) }, grid: { color: gridColor } }
            }
        }
    });
}

/* ─── Top 10 bar ─── */
function buildTop10Chart(top10Data) {
    const { gridColor, textColor } = chartDefaults();
    destroyChart(top10Chart);
    top10Chart = new Chart(document.getElementById('top10Chart'), {
        type: 'bar',
        data: {
            labels: top10Data.map(d => d.dept.length > 30 ? d.dept.slice(0,28)+'…' : d.dept),
            datasets: [{
                label: 'Total Paid',
                data: top10Data.map(d => d.total),
                backgroundColor: CHART_ALPHAS.slice(0,10),
                borderColor:     CHART_COLOURS.slice(0,10),
                borderWidth: 1.5,
                borderRadius: 4
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => ' ' + fmtFull$(ctx.raw) } }
            },
            scales: {
                x: { ticks: { color: textColor, callback: v => fmt$(v) }, grid: { color: gridColor } },
                y: { ticks: { color: textColor, font: { size: 11 } }, grid: { color: gridColor } }
            }
        }
    });
}

/* ─── Portfolio doughnut ─── */
function buildPortfolioChart() {
    const portMap = {};
    filtered.forEach(r => {
        const p = DB.portfolios[r[R_PORT]] || 'Unknown';
        portMap[p] = (portMap[p] || 0) + r[R_AMT];
    });
    const sorted = Object.entries(portMap).sort((a,b)=>b[1]-a[1]).slice(0,10);
    const { legendColor } = chartDefaults();

    destroyChart(portfolioChart);
    portfolioChart = new Chart(document.getElementById('portfolioChart'), {
        type: 'doughnut',
        data: {
            labels: sorted.map(([k]) => k.length > 35 ? k.slice(0,33)+'…' : k),
            datasets: [{
                data: sorted.map(([,v]) => v),
                backgroundColor: CHART_ALPHAS,
                borderColor: CHART_COLOURS,
                borderWidth: 1.5,
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { position: 'right', labels: { color: legendColor, font: { size: 11 }, boxWidth: 14, padding: 10 } },
                tooltip: { callbacks: { label: ctx => ' ' + fmtFull$(ctx.raw) } }
            }
        }
    });
}

/* ─── Claims count bar ─── */
function buildClaimsCount() {
    const yearMap = {};
    filtered.forEach(r => {
        const y = r[R_YEAR];
        yearMap[y] = (yearMap[y] || 0) + 1;
    });
    const years  = Object.keys(yearMap).map(Number).sort((a,b)=>a-b);
    const counts = years.map(y => yearMap[y]);
    const { gridColor, textColor } = chartDefaults();

    destroyChart(claimsCountChart);
    claimsCountChart = new Chart(document.getElementById('claimsCountChart'), {
        type: 'bar',
        data: {
            labels: years,
            datasets: [{
                label: '# Claims',
                data: counts,
                backgroundColor: 'rgba(59,130,246,.65)',
                borderColor: '#3b82f6',
                borderWidth: 1.5,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => ' ' + fmtN(ctx.raw) + ' claims' } }
            },
            scales: {
                x: { ticks: { color: textColor }, grid: { color: gridColor } },
                y: { ticks: { color: textColor }, grid: { color: gridColor } }
            }
        }
    });
}

/* ─── Claim type doughnut ─── */
function buildClaimTypeChart() {
    const ctMap = {};
    filtered.forEach(r => {
        // Simplify / group claim types into broader categories
        let ct = DB.claimTypes[r[R_CT]] || 'Unknown';
        // keep only first ~40 chars for readability
        if (ct.length > 40) ct = ct.slice(0,38) + '…';
        ctMap[ct] = (ctMap[ct] || 0) + r[R_AMT];
    });
    const sorted = Object.entries(ctMap).sort((a,b)=>b[1]-a[1]).slice(0,8);
    const { legendColor } = chartDefaults();

    destroyChart(claimTypeChart);
    claimTypeChart = new Chart(document.getElementById('claimTypeChart'), {
        type: 'doughnut',
        data: {
            labels: sorted.map(([k]) => k),
            datasets: [{
                data: sorted.map(([,v]) => v),
                backgroundColor: CHART_ALPHAS,
                borderColor: CHART_COLOURS,
                borderWidth: 1.5,
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            plugins: {
                legend: { position: 'right', labels: { color: legendColor, font: { size: 10 }, boxWidth: 12, padding: 8 } },
                tooltip: { callbacks: { label: ctx => ' ' + fmtFull$(ctx.raw) } }
            }
        }
    });
}

function updateCharts() {
    buildTrend();
    const top10 = computeTop10();
    buildTop10Chart(top10);
    buildPortfolioChart();
    buildClaimsCount();
    buildClaimTypeChart();
}

/* ════════════════════════════════════
   TOP 10 TABLE
════════════════════════════════════ */
function computeTop10() {
    const deptMap = {};
    const deptPort = {};
    filtered.forEach(r => {
        const d = r[R_DEPT];
        const name = DB.depts[d] || 'Unknown';
        const port = DB.portfolios[r[R_PORT]] || '';
        if (!deptMap[name]) { deptMap[name] = { total: 0, count: 0 }; deptPort[name] = port; }
        deptMap[name].total += r[R_AMT];
        deptMap[name].count++;
    });
    return Object.entries(deptMap)
        .map(([dept, v]) => ({ dept, portfolio: deptPort[dept], total: v.total, count: v.count, avg: v.total/v.count }))
        .sort((a,b) => b.total - a.total)
        .slice(0,10);
}

function updateTop10Table() {
    const top10   = computeTop10();
    const grandTotal = filtered.reduce((s,r)=>s+r[R_AMT], 0);
    const tbody   = document.getElementById('top10Body');
    document.getElementById('top10Count').textContent = `Top ${top10.length} of ${new Set(filtered.map(r=>r[R_DEPT])).size} departments`;

    if (!top10.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="no-data">No data for current filters.</td></tr>';
        return;
    }

    const maxTotal = top10[0].total;
    tbody.innerHTML = top10.map((d, i) => {
        const pct = grandTotal ? (d.total / grandTotal * 100).toFixed(1) : 0;
        const barW = maxTotal ? (d.total / maxTotal * 100).toFixed(1) : 0;
        return `<tr>
            <td class="rank">${i+1}</td>
            <td class="bar-cell" style="position:relative;">
                <div class="mini-bar" style="width:${barW}%"></div>
                <span style="position:relative;z-index:1">${esc(d.dept)}</span>
            </td>
            <td>${esc(d.portfolio)}</td>
            <td style="text-align:right;font-family:'Roboto Mono',monospace">${fmtN(d.count)}</td>
            <td class="amount">${fmtFull$(d.total)}</td>
            <td class="amount">${fmtFull$(d.avg)}</td>
            <td class="pct">${pct}%</td>
        </tr>`;
    }).join('');
}

/* ════════════════════════════════════
   DETAIL TABLE
════════════════════════════════════ */
let detailSortCol = 'year', detailSortDir = -1;  // default newest first

function updateDetailTable() {
    const total  = filtered.length;
    const pages  = Math.ceil(total / PAGE_SIZE) || 1;
    if (detailPage > pages) detailPage = pages;

    // Sort
    let sorted = [...filtered];
    const colFn = {
        year:      r => r[R_YEAR],
        dept:      r => DB.depts[r[R_DEPT]] || '',
        portfolio: r => DB.portfolios[r[R_PORT]] || '',
        claimType: r => DB.claimTypes[r[R_CT]] || '',
        holder:    r => DB.holders[r[R_HOLD]] || '',
        payee:     r => DB.payees[r[R_PAYEE]] || '',
        amount:    r => r[R_AMT]
    };
    if (colFn[detailSortCol]) {
        const fn = colFn[detailSortCol];
        sorted.sort((a,b) => {
            const av = fn(a), bv = fn(b);
            return av < bv ? -detailSortDir : av > bv ? detailSortDir : 0;
        });
    }

    const page = sorted.slice((detailPage-1)*PAGE_SIZE, detailPage*PAGE_SIZE);

    document.getElementById('detailCount').textContent =
        `Showing ${(detailPage-1)*PAGE_SIZE+1}–${Math.min(detailPage*PAGE_SIZE,total)} of ${fmtN(total)} claims`;

    const tbody = document.getElementById('detailBody');
    if (!page.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="no-data">No claims match the current filters.</td></tr>';
    } else {
        tbody.innerHTML = page.map(r => `<tr>
            <td style="font-family:'Roboto Mono',monospace">${r[R_YEAR]}</td>
            <td title="${esc(DB.depts[r[R_DEPT]]||'')}">${esc(truncate(DB.depts[r[R_DEPT]]||'',40))}</td>
            <td title="${esc(DB.portfolios[r[R_PORT]]||'')}">${esc(truncate(DB.portfolios[r[R_PORT]]||'',35))}</td>
            <td title="${esc(DB.claimTypes[r[R_CT]]||'')}">${esc(truncate(DB.claimTypes[r[R_CT]]||'',45))}</td>
            <td title="${esc(DB.holders[r[R_HOLD]]||'')}">${esc(truncate(DB.holders[r[R_HOLD]]||'',35))}</td>
            <td title="${esc(DB.payees[r[R_PAYEE]]||'')}">${esc(truncate(DB.payees[r[R_PAYEE]]||'',35))}</td>
            <td class="amount">${fmtFull$(r[R_AMT])}</td>
        </tr>`).join('');
    }

    // Pagination
    buildPagination(pages);

    // Update sort indicators
    document.querySelectorAll('#detailTable th[data-col]').forEach(th => {
        th.classList.remove('sorted-asc','sorted-desc');
        if (th.dataset.col === detailSortCol) {
            th.classList.add(detailSortDir === 1 ? 'sorted-asc' : 'sorted-desc');
        }
    });
}

function handleSort(th) {
    const col = th.dataset.col;
    // Check if this is a detail table or top10 table header
    const isDetail = th.closest('#detailTable');
    if (isDetail) {
        if (detailSortCol === col) detailSortDir *= -1;
        else { detailSortCol = col; detailSortDir = 1; }
        detailPage = 1;
        updateDetailTable();
    }
}

function buildPagination(pages) {
    const pg = document.getElementById('detailPagination');
    if (pages <= 1) { pg.innerHTML = ''; return; }

    let html = `<span class="page-info">Page ${detailPage} / ${pages}</span>`;

    const makeBtn = (label, page, disabled) =>
        `<button class="page-btn${page===detailPage?' active':''}" ${disabled?'disabled':''} data-page="${page}">${label}</button>`;

    html += makeBtn('«', 1,          detailPage === 1);
    html += makeBtn('‹', detailPage-1, detailPage === 1);

    // window of pages
    const start = Math.max(1, detailPage-2), end = Math.min(pages, detailPage+2);
    for (let p = start; p <= end; p++) html += makeBtn(p, p, false);

    html += makeBtn('›', detailPage+1, detailPage === pages);
    html += makeBtn('»', pages,        detailPage === pages);

    pg.innerHTML = html;
    pg.querySelectorAll('.page-btn[data-page]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!btn.disabled) { detailPage = +btn.dataset.page; updateDetailTable(); }
        });
    });
}

/* ════════════════════════════════════
   THEME
════════════════════════════════════ */
function applyTheme() {
    const saved = localStorage.getItem('suits-theme') || 'dark';
    document.body.classList.toggle('light-mode', saved === 'light');
    document.getElementById('themeToggle').textContent =
        saved === 'light' ? '🌙 Dark' : '☀ Light';
}
function toggleTheme() {
    const isLight = document.body.classList.toggle('light-mode');
    localStorage.setItem('suits-theme', isLight ? 'light' : 'dark');
    document.getElementById('themeToggle').textContent = isLight ? '🌙 Dark' : '☀ Light';
    if (DB) updateCharts();
}

/* ════════════════════════════════════
   HELPERS
════════════════════════════════════ */
function esc(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function truncate(s, n) { return s.length > n ? s.slice(0,n-1)+'…' : s; }
