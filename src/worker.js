const PRINTAVO_ENDPOINT = 'https://www.printavo.com/api/v2';
const DEFAULT_TZ = 'America/New_York';
const DEFAULT_LOOKBACK_DAYS = 3;
const DEFAULT_LOOKAHEAD_DAYS = 14;
const DEFAULT_PAGE_SIZE = 50;
const PRINTAVO_MAX_PAGE_SIZE = 25;
const DEFAULT_MAX_PAGES = 4;
const DEFAULT_MAX_RESULTS = 500;

const DEFAULT_DEPARTMENTS = [
  'Embroidery',
  'Screen Print',
  'Digital',
  'Receiving',
  'Finishing',
  'Shipping',
  'Delivery',
  'Needs Review',
];

const DEFAULT_DEPARTMENT_RULES = [
  ['Embroidery', 'embroidery', 1, 'TRUE'],
  ['Embroidery', 'embroider', 2, 'TRUE'],
  ['Screen Print', 'screen print', 10, 'TRUE'],
  ['Screen Print', 'screenprint', 11, 'TRUE'],
  ['Screen Print', 'screen printing', 12, 'TRUE'],
  ['Digital', 'digital', 20, 'TRUE'],
  ['Digital', 'dtf', 21, 'TRUE'],
  ['Digital', 'dtg', 22, 'TRUE'],
  ['Digital', 'wide format', 23, 'TRUE'],
  ['Receiving', 'receiving', 30, 'TRUE'],
  ['Receiving', 'goods', 31, 'TRUE'],
  ['Finishing', 'finishing', 40, 'TRUE'],
  ['Finishing', 'folding', 41, 'TRUE'],
  ['Finishing', 'bagging', 42, 'TRUE'],
  ['Finishing', 'qc', 43, 'TRUE'],
  ['Shipping', 'shipping', 50, 'TRUE'],
  ['Shipping', 'ship', 51, 'TRUE'],
  ['Delivery', 'delivery', 60, 'TRUE'],
  ['Delivery', 'route', 61, 'TRUE'],
  ['Needs Review', 'unmatched', 99, 'FALSE'],
];

export default {
  async fetch(request, env, ctx) {
    try {
      await ensureDb(env);
      const url = new URL(request.url);

      if (url.pathname.startsWith('/api/')) {
        return await routeApi(request, env, ctx, url);
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      return json({ ok: false, error: messageOf(err) }, err && err.status ? err.status : 500);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      await ensureDb(env);
      await refreshFromPrintavo(env, { mode: 'scheduled', force: false });
    })());
  },
};

async function routeApi(request, env, ctx, url) {
  if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));

  if (url.pathname === '/api/health') {
    const lastRefresh = await getLastRefresh(env);
    const counts = await getDashboardCounts(env, getTz(env));
    return json({ ok: true, lastRefresh, counts, timezone: getTz(env) });
  }

  if (url.pathname === '/api/departments') {
    const departments = await getDepartments(env);
    return json({ ok: true, departments });
  }

  if (url.pathname === '/api/report') {
    const result = await getReport(env, url);
    return json({ ok: true, ...result });
  }

  if (url.pathname === '/api/report.csv') {
    const result = await getReport(env, url, { maxResults: 2000 });
    const csv = toCsv(result.rows);
    const filename = `dg-printavo-report-${result.range.from}-to-${result.range.to}.csv`;
    return cors(new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    }));
  }

  if (url.pathname === '/api/refresh') {
    if (request.method !== 'POST') return json({ ok: false, error: 'Use POST for refresh.' }, 405);
    requireAdmin(request, env);
    const force = url.searchParams.get('force') === 'true';
    const result = await refreshFromPrintavo(env, { mode: 'manual', force });
    return json({ ok: true, ...result });
  }

  if (url.pathname === '/api/admin/refresh-log') {
    requireAdmin(request, env);
    const rows = await env.DB.prepare(
      `SELECT * FROM refresh_runs ORDER BY id DESC LIMIT 50`
    ).all();
    return json({ ok: true, rows: rows.results || [] });
  }

  if (url.pathname === '/api/admin/rules') {
    requireAdmin(request, env);
    if (request.method === 'GET') {
      const rows = await env.DB.prepare(
        `SELECT id, department, match_text, priority, active FROM department_rules ORDER BY priority ASC, department ASC`
      ).all();
      return json({ ok: true, rows: rows.results || [] });
    }
    return json({ ok: false, error: 'Unsupported method.' }, 405);
  }

  return json({ ok: false, error: 'Not found.' }, 404);
}

async function ensureDb(env) {
  // These are intentionally idempotent so the Worker can self-heal if a migration was missed.
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS schedule_items (
      invoice_id TEXT PRIMARY KEY,
      visual_id TEXT,
      department TEXT NOT NULL DEFAULT 'Needs Review',
      department_source TEXT,
      production_due TEXT,
      production_due_iso TEXT,
      customer_due TEXT,
      customer_name TEXT,
      contact_name TEXT,
      job_name TEXT,
      status_name TEXT,
      status_type TEXT,
      quantity INTEGER,
      tags TEXT,
      owner_name TEXT,
      owner_email TEXT,
      invoice_url TEXT,
      workorder_url TEXT,
      production_note TEXT,
      raw_updated_at TEXT,
      pulled_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      is_completed INTEGER NOT NULL DEFAULT 0
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS refresh_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      invoice_count INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 0,
      fetched_complete INTEGER NOT NULL DEFAULT 0,
      date_from TEXT,
      date_to TEXT,
      message TEXT
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS department_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department TEXT NOT NULL,
      match_text TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 100,
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(department, match_text)
    )
  `).run();

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `).run();

  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_schedule_due ON schedule_items(production_due)`).run();
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_schedule_department ON schedule_items(department)`).run();
  await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_schedule_status ON schedule_items(status_name)`).run();
  await seedDepartmentRules(env);
}

async function seedDepartmentRules(env) {
  const count = await env.DB.prepare(`SELECT COUNT(*) AS count FROM department_rules`).first();
  if ((count && Number(count.count)) > 0) return;

  const stmts = DEFAULT_DEPARTMENT_RULES.map(([department, matchText, priority, active]) =>
    env.DB.prepare(`
      INSERT OR IGNORE INTO department_rules (department, match_text, priority, active)
      VALUES (?, ?, ?, ?)
    `).bind(department, matchText, priority, active === 'TRUE' ? 1 : 0)
  );
  await env.DB.batch(stmts);
}

async function refreshFromPrintavo(env, options = {}) {
  const startedAt = new Date().toISOString();
  const mode = options.mode || 'manual';
  const force = !!options.force;
  const tz = getTz(env);
  const minMinutes = Number(env.MIN_REFRESH_MINUTES || 30);

  if (!force) {
    const lastStarted = await getMeta(env, 'last_refresh_started_at');
    if (lastStarted) {
      const ageMs = Date.now() - new Date(lastStarted).getTime();
      if (ageMs >= 0 && ageMs < minMinutes * 60 * 1000) {
        return {
          skipped: true,
          message: `Refresh skipped: last refresh started ${Math.round(ageMs / 60000)} minute(s) ago. Use force=true only for testing.`,
          lastStarted,
        };
      }
    }
  }

  await setMeta(env, 'last_refresh_started_at', startedAt);

  const lookback = Number(env.LOOKBACK_DAYS || DEFAULT_LOOKBACK_DAYS);
  const lookahead = Number(env.LOOKAHEAD_DAYS || DEFAULT_LOOKAHEAD_DAYS);
  const pageSize = Math.min(Number(env.PAGE_SIZE || DEFAULT_PAGE_SIZE), PRINTAVO_MAX_PAGE_SIZE);
  const maxPages = Number(env.MAX_PAGES_PER_REFRESH || DEFAULT_MAX_PAGES);
  const today = localToday(tz);
  const fromDate = addDays(today, -lookback);
  const toDate = addDays(today, lookahead);
  const afterIso = zonedDateToIsoUtc(fromDate, tz, false);
  const beforeIso = zonedDateToIsoUtc(toDate, tz, true);

  let rows = [];
  let after = null;
  let pageCount = 0;
  let fetchedComplete = 0;
  let message = 'OK';

  try {
    while (pageCount < maxPages) {
      pageCount += 1;
      const data = await callPrintavoGraphQL(env, PRODUCTION_REPORT_QUERY, {
        first: pageSize,
        after,
        inProductionAfter: afterIso,
        inProductionBefore: beforeIso,
      });

      const connection = data && data.invoices;
      const nodes = (connection && connection.nodes) || [];
      rows.push(...nodes);

      const pageInfo = connection && connection.pageInfo;
      if (!pageInfo || !pageInfo.hasNextPage) {
        fetchedComplete = 1;
        break;
      }
      after = pageInfo.endCursor;
      if (!after) break;
    }

    if (!fetchedComplete) {
      message = `Refresh hit max page cap (${maxPages}). Raise MAX_PAGES_PER_REFRESH if needed, but keep Printavo complexity in mind.`;
    }

    const rules = await loadDepartmentRules(env);
    const pulledAt = new Date().toISOString();
    const normalized = rows.map((invoice) => normalizeInvoiceForDb(invoice, rules, pulledAt, tz));
    await upsertScheduleItems(env, normalized);

    if (fetchedComplete) {
      // Only delete stale rows for the same window if we know pagination completed.
      await env.DB.prepare(`
        DELETE FROM schedule_items
        WHERE production_due BETWEEN ? AND ?
          AND last_seen_at < ?
      `).bind(fromDate, toDate, pulledAt).run();
    }

    const finishedAt = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO refresh_runs
        (started_at, finished_at, mode, status, invoice_count, page_count, fetched_complete, date_from, date_to, message)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(startedAt, finishedAt, mode, 'success', normalized.length, pageCount, fetchedComplete, fromDate, toDate, message).run();

    await setMeta(env, 'last_successful_refresh_at', finishedAt);

    return {
      skipped: false,
      status: 'success',
      invoiceCount: normalized.length,
      pageCount,
      fetchedComplete: !!fetchedComplete,
      dateFrom: fromDate,
      dateTo: toDate,
      message,
    };
  } catch (err) {
    const finishedAt = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO refresh_runs
        (started_at, finished_at, mode, status, invoice_count, page_count, fetched_complete, date_from, date_to, message)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(startedAt, finishedAt, mode, 'error', rows.length, pageCount, fetchedComplete, fromDate, toDate, messageOf(err)).run();
    throw err;
  }
}

const PRODUCTION_REPORT_QUERY = `
  query ProductionReportInvoices(
    $first: Int!,
    $after: String,
    $inProductionAfter: ISO8601DateTime,
    $inProductionBefore: ISO8601DateTime
  ) {
    invoices(
      first: $first,
      after: $after,
      inProductionAfter: $inProductionAfter,
      inProductionBefore: $inProductionBefore
    ) {
      nodes {
        id
        visualId
        nickname
        dueAt
        customerDueAt
        productionNote
        totalQuantity
        url
        workorderUrl
        tags
        contact {
          fullName
          email
          customer { companyName }
        }
        owner { name email }
        status { id name type }
        timestamps { updatedAt }
      }
      pageInfo { hasNextPage endCursor }
      totalNodes
    }
  }
`;

async function callPrintavoGraphQL(env, query, variables) {
  const email = env.PRINTAVO_EMAIL;
  const token = env.PRINTAVO_TOKEN;
  if (!email || !token) throw new Error('Missing PRINTAVO_EMAIL or PRINTAVO_TOKEN secret.');

  const response = await fetch(PRINTAVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      email,
      token,
    },
    body: JSON.stringify({ query, variables }),
  });

  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch (err) {
    throw new Error(`Printavo returned non-JSON response (${response.status}): ${text.slice(0, 500)}`);
  }

  if (!response.ok) {
    throw new Error(`Printavo HTTP ${response.status}: ${JSON.stringify(payload).slice(0, 1000)}`);
  }
  if (payload.errors && payload.errors.length) {
    throw new Error(`Printavo GraphQL error: ${JSON.stringify(payload.errors).slice(0, 2000)}`);
  }
  return payload.data;
}

function normalizeInvoiceForDb(invoice, rules, pulledAt, tz) {
  const text = [
    invoice.status && invoice.status.name,
    Array.isArray(invoice.tags) ? invoice.tags.join(' ') : '',
    invoice.nickname,
    invoice.productionNote,
  ].filter(Boolean).join(' ').toLowerCase();

  const match = classifyDepartment(text, rules);
  const productionDue = invoice.dueAt ? formatDateLocal(invoice.dueAt, tz) : '';
  const customerDue = invoice.customerDueAt ? String(invoice.customerDueAt).slice(0, 10) : '';
  const statusName = (invoice.status && invoice.status.name) || '';
  const isCompleted = isCompletedStatus(statusName);
  const customerName = safe(invoice, 'contact.customer.companyName') || '';
  const contactName = safe(invoice, 'contact.fullName') || '';
  const ownerName = safe(invoice, 'owner.name') || '';
  const ownerEmail = safe(invoice, 'owner.email') || '';

  return {
    invoice_id: String(invoice.id || ''),
    visual_id: String(invoice.visualId || ''),
    department: match.department,
    department_source: match.source,
    production_due: productionDue,
    production_due_iso: invoice.dueAt || '',
    customer_due: customerDue,
    customer_name: customerName,
    contact_name: contactName,
    job_name: String(invoice.nickname || ''),
    status_name: statusName,
    status_type: (invoice.status && invoice.status.type) || '',
    quantity: Number(invoice.totalQuantity || 0),
    tags: Array.isArray(invoice.tags) ? invoice.tags.join(', ') : '',
    owner_name: ownerName,
    owner_email: ownerEmail,
    invoice_url: invoice.url || '',
    workorder_url: invoice.workorderUrl || '',
    production_note: trimNote(invoice.productionNote || ''),
    raw_updated_at: safe(invoice, 'timestamps.updatedAt') || '',
    pulled_at: pulledAt,
    last_seen_at: pulledAt,
    is_completed: isCompleted ? 1 : 0,
  };
}

async function upsertScheduleItems(env, rows) {
  if (!rows.length) return;

  const stmt = env.DB.prepare(`
    INSERT INTO schedule_items (
      invoice_id, visual_id, department, department_source, production_due, production_due_iso,
      customer_due, customer_name, contact_name, job_name, status_name, status_type, quantity,
      tags, owner_name, owner_email, invoice_url, workorder_url, production_note,
      raw_updated_at, pulled_at, last_seen_at, is_completed
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(invoice_id) DO UPDATE SET
      visual_id = excluded.visual_id,
      department = excluded.department,
      department_source = excluded.department_source,
      production_due = excluded.production_due,
      production_due_iso = excluded.production_due_iso,
      customer_due = excluded.customer_due,
      customer_name = excluded.customer_name,
      contact_name = excluded.contact_name,
      job_name = excluded.job_name,
      status_name = excluded.status_name,
      status_type = excluded.status_type,
      quantity = excluded.quantity,
      tags = excluded.tags,
      owner_name = excluded.owner_name,
      owner_email = excluded.owner_email,
      invoice_url = excluded.invoice_url,
      workorder_url = excluded.workorder_url,
      production_note = excluded.production_note,
      raw_updated_at = excluded.raw_updated_at,
      pulled_at = excluded.pulled_at,
      last_seen_at = excluded.last_seen_at,
      is_completed = excluded.is_completed
  `);

  const batch = rows.filter((r) => r.invoice_id).map((r) => stmt.bind(
    r.invoice_id, r.visual_id, r.department, r.department_source, r.production_due, r.production_due_iso,
    r.customer_due, r.customer_name, r.contact_name, r.job_name, r.status_name, r.status_type, r.quantity,
    r.tags, r.owner_name, r.owner_email, r.invoice_url, r.workorder_url, r.production_note,
    r.raw_updated_at, r.pulled_at, r.last_seen_at, r.is_completed
  ));

  // D1 supports batches, but keep chunks modest.
  for (let i = 0; i < batch.length; i += 50) {
    await env.DB.batch(batch.slice(i, i + 50));
  }
}

async function getReport(env, url, options = {}) {
  const tz = getTz(env);
  const range = resolveRange(url, tz);
  const department = url.searchParams.get('department') || 'ALL';
  const includeCompleted = parseBool(url.searchParams.get('includeCompleted'));
  const search = (url.searchParams.get('search') || '').trim();
  const maxResults = Math.min(Number(url.searchParams.get('limit') || options.maxResults || DEFAULT_MAX_RESULTS), 2000);

  const where = [];
  const bind = [];

  where.push(`production_due BETWEEN ? AND ?`);
  bind.push(range.from, range.to);

  if (department && department !== 'ALL') {
    where.push(`department = ?`);
    bind.push(department);
  }

  if (!includeCompleted) {
    where.push(`is_completed = 0`);
  }

  if (search) {
    where.push(`(
      visual_id LIKE ? OR customer_name LIKE ? OR contact_name LIKE ? OR job_name LIKE ?
      OR status_name LIKE ? OR tags LIKE ? OR production_note LIKE ?
    )`);
    const like = `%${search}%`;
    bind.push(like, like, like, like, like, like, like);
  }

  bind.push(maxResults);

  const sql = `
    SELECT * FROM schedule_items
    WHERE ${where.join(' AND ')}
    ORDER BY production_due ASC, department ASC, visual_id ASC
    LIMIT ?
  `;

  const rows = await env.DB.prepare(sql).bind(...bind).all();
  const resultRows = (rows.results || []).map((row) => hydrateRowForUi(row, tz));
  const summary = summarizeRows(resultRows, range, tz);
  const lastRefresh = await getLastRefresh(env);

  return { rows: resultRows, summary, range, filters: { department, includeCompleted, search }, lastRefresh };
}

function hydrateRowForUi(row, tz = DEFAULT_TZ) {
  return {
    pulledAt: row.pulled_at,
    department: row.department,
    productionDue: row.production_due,
    productionDueIso: row.production_due_iso,
    customerDue: row.customer_due,
    invoice: row.visual_id,
    invoiceId: row.invoice_id,
    customer: row.customer_name || row.contact_name,
    contact: row.contact_name,
    jobName: row.job_name,
    status: row.status_name,
    quantity: row.quantity || 0,
    tags: row.tags,
    owner: row.owner_name || row.owner_email,
    invoiceUrl: row.invoice_url,
    workorderUrl: row.workorder_url,
    productionNote: row.production_note,
    departmentSource: row.department_source,
    late: !!(row.production_due && row.production_due < localToday(tz) && !row.is_completed),
    isCompleted: !!row.is_completed,
    rawUpdatedAt: row.raw_updated_at,
  };
}

function summarizeRows(rows, range, tz = DEFAULT_TZ) {
  const byDepartment = {};
  let late = 0;
  let dueToday = 0;
  const today = localToday(tz);

  rows.forEach((row) => {
    byDepartment[row.department] = (byDepartment[row.department] || 0) + 1;
    if (row.productionDue && row.productionDue < today && !row.isCompleted) late += 1;
    if (row.productionDue === today && !row.isCompleted) dueToday += 1;
  });

  return { total: rows.length, late, dueToday, byDepartment, from: range.from, to: range.to };
}

async function getDashboardCounts(env, tz) {
  const today = localToday(tz);
  const tomorrow = addDays(today, 1);
  const week = currentWeekRange(tz);
  const rows = await env.DB.prepare(`
    SELECT
      COUNT(*) AS total_open,
      SUM(CASE WHEN production_due = ? AND is_completed = 0 THEN 1 ELSE 0 END) AS due_today,
      SUM(CASE WHEN production_due = ? AND is_completed = 0 THEN 1 ELSE 0 END) AS due_tomorrow,
      SUM(CASE WHEN production_due BETWEEN ? AND ? AND is_completed = 0 THEN 1 ELSE 0 END) AS due_this_week,
      SUM(CASE WHEN production_due < ? AND is_completed = 0 THEN 1 ELSE 0 END) AS late
    FROM schedule_items
    WHERE is_completed = 0
  `).bind(today, tomorrow, week.from, week.to, today).first();
  return rows || {};
}

async function getDepartments(env) {
  const rows = await env.DB.prepare(`
    SELECT DISTINCT department FROM department_rules WHERE active = 1
    UNION
    SELECT DISTINCT department FROM schedule_items WHERE department IS NOT NULL AND department <> ''
    ORDER BY department
  `).all();
  const names = (rows.results || []).map((r) => r.department).filter(Boolean);
  const custom = names.filter((name) => !DEFAULT_DEPARTMENTS.includes(name)).sort();
  const ordered = [
    'ALL',
    ...DEFAULT_DEPARTMENTS.filter((name) => name !== 'Needs Review'),
    ...custom,
    'Needs Review',
  ];
  return [...new Set(ordered)];
}

async function loadDepartmentRules(env) {
  const rows = await env.DB.prepare(`
    SELECT department, match_text, priority FROM department_rules
    WHERE active = 1
    ORDER BY priority ASC, length(match_text) DESC
  `).all();
  return rows.results || [];
}

function classifyDepartment(text, rules) {
  const haystack = String(text || '').toLowerCase();
  for (const rule of rules) {
    if (!rule.match_text) continue;
    const needle = String(rule.match_text).toLowerCase();
    if (needle && haystack.includes(needle)) {
      return { department: rule.department, source: `matched: ${rule.match_text}` };
    }
  }
  return { department: 'Needs Review', source: 'fallback: no department rule matched status/tags/nickname/production note' };
}

function isCompletedStatus(statusName) {
  const s = String(statusName || '').toLowerCase();
  return /(complete|completed|cancel|cancelled|archive|archived|picked up|closed|delivered)/.test(s);
}

function trimNote(note) {
  const s = String(note || '').replace(/\s+/g, ' ').trim();
  return s.length > 500 ? `${s.slice(0, 500)}…` : s;
}

function resolveRange(url, tz) {
  const range = url.searchParams.get('range') || 'tomorrow';
  const today = localToday(tz);

  if (range === 'today') return { label: 'Today', from: today, to: today };
  if (range === 'tomorrow') {
    const tomorrow = addDays(today, 1);
    return { label: 'Tomorrow', from: tomorrow, to: tomorrow };
  }
  if (range === 'week') return { label: 'This Week', ...currentWeekRange(tz) };
  if (range === 'next7') return { label: 'Next 7 Days', from: today, to: addDays(today, 7) };
  if (range === 'late') return { label: 'Late', from: '2000-01-01', to: addDays(today, -1) };
  if (range === 'custom') {
    const from = url.searchParams.get('from') || today;
    const to = url.searchParams.get('to') || today;
    return { label: 'Custom', from, to };
  }
  return { label: 'Tomorrow', from: addDays(today, 1), to: addDays(today, 1) };
}

function currentWeekRange(tz) {
  const today = localToday(tz);
  const date = new Date(`${today}T00:00:00Z`);
  const day = date.getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = addDays(today, mondayOffset);
  return { from: monday, to: addDays(monday, 6) };
}

function localToday(tz) {
  return formatDateLocal(new Date().toISOString(), tz);
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function formatDateLocal(iso, tz) {
  if (!iso) return '';
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz || DEFAULT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return dtf.format(new Date(iso));
}

function zonedDateToIsoUtc(dateStr, tz, endOfDay) {
  const [year, month, day] = dateStr.split('-').map(Number);
  const hour = endOfDay ? 23 : 0;
  const minute = endOfDay ? 59 : 0;
  const second = endOfDay ? 59 : 0;
  let utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 3; i++) {
    const offset = getTimeZoneOffsetMs(new Date(utcMs), tz || DEFAULT_TZ);
    utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offset;
  }
  return new Date(utcMs).toISOString();
}

function getTimeZoneOffsetMs(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return asUtc - date.getTime();
}

async function getLastRefresh(env) {
  const row = await env.DB.prepare(`
    SELECT * FROM refresh_runs ORDER BY id DESC LIMIT 1
  `).first();
  return row || null;
}

async function getMeta(env, key) {
  const row = await env.DB.prepare(`SELECT value FROM app_meta WHERE key = ?`).bind(key).first();
  return row ? row.value : null;
}

async function setMeta(env, key, value) {
  await env.DB.prepare(`
    INSERT INTO app_meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).bind(key, value).run();
}

function toCsv(rows) {
  const columns = [
    ['productionDue', 'Production Due'],
    ['department', 'Department'],
    ['invoice', 'Invoice #'],
    ['customer', 'Customer'],
    ['jobName', 'Job Name'],
    ['quantity', 'Qty'],
    ['status', 'Status'],
    ['customerDue', 'Customer Due'],
    ['tags', 'Tags'],
    ['owner', 'Owner'],
    ['productionNote', 'Production Note'],
    ['workorderUrl', 'Workorder URL'],
    ['invoiceUrl', 'Invoice URL'],
  ];
  const header = columns.map(([, label]) => label);
  const lines = [header, ...rows.map((row) => columns.map(([key]) => row[key] ?? ''))];
  return lines.map((line) => line.map(csvCell).join(',')).join('\n');
}

function csvCell(value) {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function requireAdmin(request, env) {
  const configured = env.ADMIN_TOKEN;
  if (!configured) throw new HttpError(500, 'ADMIN_TOKEN secret is not configured.');

  const auth = request.headers.get('Authorization') || '';
  const headerToken = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const directToken = request.headers.get('X-Admin-Token') || '';
  const token = headerToken || directToken;
  if (token !== configured) throw new HttpError(401, 'Admin token required.');
}

function json(data, status = 200) {
  return cors(new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  }));
}

function cors(response) {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Authorization, X-Admin-Token, Content-Type');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function parseBool(value) {
  return ['1', 'true', 'yes', 'y'].includes(String(value || '').toLowerCase());
}

function getTz(env) {
  return env.REPORT_TIMEZONE || DEFAULT_TZ;
}

function safe(obj, path) {
  return String(path).split('.').reduce((acc, key) => (acc && acc[key] != null ? acc[key] : ''), obj) || '';
}

function messageOf(err) {
  if (err instanceof HttpError) return err.message;
  return err && err.message ? err.message : String(err);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
