# Agent instructions for DG Printavo Production Reports

This is a Cloudflare Workers + D1 app for DG Promo production reports.

## Safety rules

- Do not ask the user to paste Printavo tokens, Cloudflare API tokens, or admin tokens into chat.
- Do not commit real secrets, `.dev.vars`, `.worker-secrets.json`, or Cloudflare database IDs unless the user explicitly wants a non-secret database ID committed.
- Keep the Printavo API query light. Do not add nested `lineItemGroups(first: 25)` / `lineItems(first: 100)` back into the scheduled refresh. That caused Printavo complexity failures.
- The app must remain read-only against Printavo. Do not add invoice mutations unless the user starts a separate automation project.
- Keep cron refresh gentle. Default hourly cron and `MIN_REFRESH_MINUTES = "30"` are intentional.

## Validation commands

Run these before claiming the work is done with Node.js 22 or newer:

```bash
npm install
node --check src/worker.js
npx wrangler --version
```

If Cloudflare credentials are available in the execution environment, also run:

```bash
npx wrangler d1 execute dg_printavo_reports --remote --file=./schema.sql
npx wrangler deploy
```

## Main files

- `src/worker.js` — API routes, Printavo refresh logic, D1 reads/writes
- `public/app.js` — browser UI behavior
- `public/index.html` — staff interface
- `public/styles.css` — normal + print styling
- `schema.sql` — D1 schema and department rules
- `wrangler.toml` — Worker, assets, D1, vars, and cron
- `.github/workflows/deploy-cloudflare.yml` — optional GitHub Actions deployment workflow
