# DG Printavo Production Reports

A lightweight Cloudflare Worker app for DG Promo production scheduling.

It gives staff a clean internal web page for:

- Due today / tomorrow / this week production views
- Department filtering: Embroidery, Screen Print, Digital, Receiving, Finishing, Shipping, Delivery
- CSV export
- Print-friendly paper schedule
- Admin-only manual refresh from Printavo
- Hourly scheduled refresh via Cloudflare Cron Trigger
- D1 cache so employees do not hit Printavo every time they open or print a report

## Architecture

```text
Browser UI
  -> Cloudflare Worker static assets
  -> /api/report reads cached D1 rows
  -> /api/refresh pulls Printavo, normalizes rows, writes D1
  -> Cron trigger runs refresh hourly
```

The app is read-only against Printavo. It does not update invoices, production notes, or line items.

## Why Worker + D1 instead of Google Sheets

The Google Sheet route uses Apps Script UrlFetch, which shares account-level daily quotas with any other scripts running on the same Google account. This app moves the refresh work to Cloudflare and caches the schedule in D1. Staff can filter, print, and export without triggering new Printavo API calls.

## Files

```text
public/             Static UI files
src/worker.js       Cloudflare Worker API and Printavo refresh logic
schema.sql          D1 database schema and default department rules
wrangler.toml       Cloudflare Worker, assets, D1, cron, and env config
.dev.vars.example   Local-only example secrets
```

## Deploy

1. Install Node.js 22+.
2. Unzip this folder.
3. Install dependencies:

```bash
npm install
```

4. Log in to Cloudflare:

```bash
npx wrangler login
```

5. Create the D1 database:

```bash
npx wrangler d1 create dg_printavo_reports
```

6. Copy the returned database ID into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "dg_printavo_reports"
database_id = "PASTE_REAL_ID_HERE"
```

7. Initialize the remote D1 database:

```bash
npx wrangler d1 execute dg_printavo_reports --remote --file=./schema.sql
```

8. Add secrets:

```bash
npx wrangler secret put PRINTAVO_EMAIL
npx wrangler secret put PRINTAVO_TOKEN
npx wrangler secret put ADMIN_TOKEN
```

Use a long random value for `ADMIN_TOKEN`. Staff do not need it. Only the person refreshing from Printavo manually needs it.

9. Deploy:

```bash
npm run deploy
```

Wrangler will print a free Cloudflare URL, usually like:

```text
https://dg-printavo-production-reports.YOUR-SUBDOMAIN.workers.dev
```

## Local dev

1. Copy `.dev.vars.example` to `.dev.vars` and fill in local values.
2. Initialize local D1:

```bash
npm run d1:init:local
```

3. Start local server:

```bash
npm run dev
```

## Safe first-week settings

The defaults are intentionally gentle:

```toml
PAGE_SIZE = "50"
MAX_PAGES_PER_REFRESH = "4"
MIN_REFRESH_MINUTES = "30"
LOOKBACK_DAYS = "3"
LOOKAHEAD_DAYS = "14"
```

That means a refresh pulls at most 200 invoices and will not run repeatedly inside 30 minutes unless you explicitly force it.

## Department classification

The app classifies department from:

- Status name
- Tags
- Invoice nickname / job name
- Production note

Default rules live in `schema.sql` and are seeded automatically if the rules table is empty. You can edit rules directly in D1 later.

Example rule rows:

| Department | Match text |
|---|---|
| Embroidery | embroidery |
| Screen Print | screen print |
| Digital | dtf |
| Shipping | shipping |
| Delivery | delivery |

Anything unmatched goes to **Needs Review**.

## Routes

| Route | Purpose |
|---|---|
| `/` | Staff dashboard |
| `/api/health` | Last refresh and dashboard counts |
| `/api/departments` | Department dropdown values |
| `/api/report?range=tomorrow&department=Embroidery` | JSON report rows |
| `/api/report.csv?range=week&department=ALL` | CSV export |
| `/api/refresh` | Admin-only Printavo refresh |
| `/api/admin/refresh-log` | Admin-only recent refresh log |

## Print view

Use the **Print Schedule** button. Browser print can print directly to paper or save as PDF. The print stylesheet hides controls and formats the table landscape.

## Security notes

- `PRINTAVO_EMAIL`, `PRINTAVO_TOKEN`, and `ADMIN_TOKEN` are Cloudflare secrets.
- Printavo credentials are never exposed in the browser.
- The app only reads Printavo data and writes to D1.
- Employee report/filter/print/export actions read cached rows only.

## Future upgrades

- Optional Cloudflare Access login
- Department rule editor in the UI
- Morning auto-email PDF/CSV
- One-invoice detail loader for line-item summaries
- Saved print presets for each department
- QR code on the production floor that opens today's schedule
