# Deployment checklist

1. Install Node.js 20+.
2. Unzip the project folder.
3. Run `npm install`.
4. Run `npx wrangler login`.
5. Create the D1 database:
   ```bash
   npx wrangler d1 create dg_printavo_reports
   ```
6. Copy the returned `database_id` into `wrangler.toml`, replacing `REPLACE_WITH_D1_DATABASE_ID`.
7. Initialize the remote database:
   ```bash
   npx wrangler d1 execute dg_printavo_reports --remote --file=./schema.sql
   ```
8. Add secrets:
   ```bash
   npx wrangler secret put PRINTAVO_EMAIL
   npx wrangler secret put PRINTAVO_TOKEN
   npx wrangler secret put ADMIN_TOKEN
   ```
9. Deploy:
   ```bash
   npm run deploy
   ```
10. Open the workers.dev URL, click **Refresh from Printavo**, paste the ADMIN_TOKEN, and test one manual refresh.

## First-week safety settings

Keep these in `wrangler.toml` for the first week:

```toml
PAGE_SIZE = "50"
MAX_PAGES_PER_REFRESH = "4"
MIN_REFRESH_MINUTES = "30"
LOOKBACK_DAYS = "3"
LOOKAHEAD_DAYS = "14"
```

That caps refreshes at 200 invoices per refresh and prevents accidental rapid repeats.
