const els = {
  range: document.getElementById('rangeSelect'),
  department: document.getElementById('departmentSelect'),
  from: document.getElementById('fromDate'),
  to: document.getElementById('toDate'),
  search: document.getElementById('searchInput'),
  includeCompleted: document.getElementById('includeCompleted'),
  apply: document.getElementById('applyBtn'),
  csv: document.getElementById('csvBtn'),
  print: document.getElementById('printBtn'),
  refresh: document.getElementById('refreshBtn'),
  body: document.getElementById('reportBody'),
  summary: document.getElementById('reportSummary'),
  printMeta: document.getElementById('printMeta'),
  lastRefresh: document.getElementById('lastRefresh'),
  lateCount: document.getElementById('lateCount'),
  todayCount: document.getElementById('todayCount'),
  tomorrowCount: document.getElementById('tomorrowCount'),
  weekCount: document.getElementById('weekCount'),
  dialog: document.getElementById('adminDialog'),
  adminToken: document.getElementById('adminToken'),
  forceRefresh: document.getElementById('forceRefresh'),
  confirmRefresh: document.getElementById('confirmRefresh'),
  emptyTemplate: document.getElementById('emptyTemplate'),
};

let currentReport = null;

init();

async function init() {
  const params = new URLSearchParams(location.search);
  if (params.has('range')) els.range.value = params.get('range');
  if (params.has('department')) els.department.value = params.get('department');
  if (params.has('from')) els.from.value = params.get('from');
  if (params.has('to')) els.to.value = params.get('to');
  if (params.has('search')) els.search.value = params.get('search');
  if (params.get('includeCompleted') === 'true') els.includeCompleted.checked = true;

  wireEvents();
  await Promise.all([loadDepartments(), loadHealth()]);
  await loadReport();
}

function wireEvents() {
  els.apply.addEventListener('click', () => loadReport({ updateUrl: true }));
  els.range.addEventListener('change', () => {
    document.body.classList.toggle('custom-range', els.range.value === 'custom');
  });
  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') loadReport({ updateUrl: true });
  });
  els.csv.addEventListener('click', () => {
    location.href = `/api/report.csv?${buildQueryString()}`;
  });
  els.print.addEventListener('click', () => window.print());
  els.refresh.addEventListener('click', () => openRefreshDialog());
  els.confirmRefresh.addEventListener('click', async (event) => {
    event.preventDefault();
    await refreshNow();
  });
}

async function loadDepartments() {
  const data = await api('/api/departments');
  els.department.innerHTML = '';
  for (const department of data.departments || ['ALL']) {
    const opt = document.createElement('option');
    opt.value = department;
    opt.textContent = department;
    els.department.appendChild(opt);
  }
  const requested = new URLSearchParams(location.search).get('department');
  if (requested) els.department.value = requested;
}

async function loadHealth() {
  try {
    const data = await api('/api/health');
    const last = data.lastRefresh;
    els.lastRefresh.textContent = last ? `${formatDateTime(last.finished_at || last.started_at)} (${last.status})` : 'Never';
    els.lateCount.textContent = Number(data.counts?.late || 0);
    els.todayCount.textContent = Number(data.counts?.due_today || 0);
    els.tomorrowCount.textContent = Number(data.counts?.due_tomorrow || 0);
    els.weekCount.textContent = Number(data.counts?.due_this_week || 0);
  } catch (err) {
    els.lastRefresh.textContent = `Error: ${err.message}`;
  }
}

async function loadReport(options = {}) {
  setLoading(true);
  try {
    const qs = buildQueryString();
    if (options.updateUrl) history.replaceState(null, '', `/?${qs}`);
    const data = await api(`/api/report?${qs}`);
    currentReport = data;
    renderReport(data);
  } catch (err) {
    els.body.innerHTML = `<tr><td colspan="11" class="empty">${escapeHtml(err.message)}</td></tr>`;
  } finally {
    setLoading(false);
  }
}

function buildQueryString() {
  const params = new URLSearchParams();
  params.set('range', els.range.value);
  params.set('department', els.department.value || 'ALL');
  if (els.range.value === 'custom') {
    if (els.from.value) params.set('from', els.from.value);
    if (els.to.value) params.set('to', els.to.value);
  }
  if (els.search.value.trim()) params.set('search', els.search.value.trim());
  if (els.includeCompleted.checked) params.set('includeCompleted', 'true');
  return params.toString();
}

function renderReport(data) {
  const rows = data.rows || [];
  const range = data.range || {};
  const department = data.filters?.department || 'ALL';

  els.summary.innerHTML = `
    <span class="pill"><strong>${rows.length}</strong> row(s)</span>
    <span class="pill">Range <strong>${escapeHtml(range.from || '')} → ${escapeHtml(range.to || '')}</strong></span>
    <span class="pill">Department <strong>${escapeHtml(department)}</strong></span>
    <span class="pill">Late <strong>${data.summary?.late || 0}</strong></span>
    <span class="pill">Due today <strong>${data.summary?.dueToday || 0}</strong></span>
  `;

  els.printMeta.textContent = `${range.label || 'Report'} · ${range.from || ''} to ${range.to || ''} · Department: ${department} · Printed ${new Date().toLocaleString()}`;

  if (!rows.length) {
    els.body.innerHTML = els.emptyTemplate.innerHTML;
    return;
  }

  els.body.innerHTML = rows.map((row) => `
    <tr class="${row.late ? 'late' : ''}">
      <td>${escapeHtml(row.productionDue || '')}</td>
      <td><span class="badge">${escapeHtml(row.department || '')}</span></td>
      <td>${escapeHtml(row.invoice || '')}</td>
      <td>${escapeHtml(row.customer || '')}</td>
      <td>${escapeHtml(row.jobName || '')}</td>
      <td>${Number(row.quantity || 0)}</td>
      <td>${escapeHtml(row.status || '')}</td>
      <td>${escapeHtml(row.customerDue || '')}</td>
      <td>${escapeHtml(row.tags || '')}</td>
      <td class="no-print"><div class="links">${link(row.workorderUrl, 'WO')}${link(row.invoiceUrl, 'Invoice')}</div></td>
      <td>${escapeHtml(row.productionNote || '')}</td>
    </tr>
  `).join('');
}

function openRefreshDialog() {
  const saved = localStorage.getItem('dgReportsAdminToken') || '';
  els.adminToken.value = saved;
  els.forceRefresh.checked = false;
  els.dialog.showModal();
}

async function refreshNow() {
  const token = els.adminToken.value.trim();
  if (!token) {
    alert('Paste the admin token first.');
    return;
  }
  localStorage.setItem('dgReportsAdminToken', token);
  els.confirmRefresh.disabled = true;
  els.confirmRefresh.textContent = 'Refreshing…';
  try {
    const url = `/api/refresh${els.forceRefresh.checked ? '?force=true' : ''}`;
    const data = await api(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    els.dialog.close();
    alert(data.skipped ? data.message : `Refresh complete: ${data.invoiceCount} invoices pulled.`);
    await Promise.all([loadHealth(), loadReport()]);
  } catch (err) {
    alert(err.message);
  } finally {
    els.confirmRefresh.disabled = false;
    els.confirmRefresh.textContent = 'Refresh';
  }
}

async function api(path, options = {}) {
  const res = await fetch(path, options);
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed: ${res.status}`);
  return data;
}

function setLoading(isLoading) {
  els.apply.disabled = isLoading;
  els.csv.disabled = isLoading;
  if (isLoading) els.body.innerHTML = `<tr><td colspan="11" class="empty">Loading…</td></tr>`;
}

function link(url, label) {
  if (!url) return '';
  return `<a href="${escapeAttr(url)}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, '&#39;');
}

function formatDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
}
