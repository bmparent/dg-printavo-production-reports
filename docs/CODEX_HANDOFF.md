# Codex handoff: deploy DG Printavo Production Reports

## What this project is

A small Cloudflare Workers + D1 app that pulls a light Printavo production schedule into a cache, then lets staff filter, print, and export reports without hitting Printavo every page load.

## Preferred deployment path

Use GitHub + GitHub Actions so Codex can work on the repo without seeing private tokens.

### One-time human setup

1. Create a private GitHub repo and upload this project.
2. In Cloudflare, create a D1 database named `dg_printavo_reports`, or run locally:

   ```bash
   npx wrangler d1 create dg_printavo_reports
   ```

3. Add these GitHub repository secrets under Settings → Secrets and variables → Actions:

   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_D1_DATABASE_ID`
   - `PRINTAVO_EMAIL`
   - `PRINTAVO_TOKEN`
   - `ADMIN_TOKEN`

4. Push to `main`, or run the `Deploy Cloudflare Worker` workflow manually.

The workflow patches `wrangler.toml` at deploy time, runs `schema.sql` against D1, uploads Worker secrets to Cloudflare, and deploys the Worker.

## Prompt to give Codex

```text
You are working in the dg-printavo-production-reports repo. Follow AGENTS.md.

Goal: finish deployment of this Cloudflare Workers + D1 app.

Tasks:
1. Inspect package.json, wrangler.toml, schema.sql, src/worker.js, and .github/workflows/deploy-cloudflare.yml.
2. Confirm the app can build/lint at least with `npm install` and `node --check src/worker.js`.
3. Do not request or print any real Printavo or Cloudflare secrets.
4. If GitHub repository secrets are already configured, run or guide the GitHub Actions deploy workflow.
5. If Cloudflare deployment fails, fix only code/config issues. Do not increase Printavo polling, do not add nested line-item queries, and do not add mutations.
6. After deploy, verify /api/health and the root page load.
7. Report the deployed workers.dev URL and any follow-up needed.
```

## Manual local deploy alternative

If you are deploying from your own computer instead of GitHub Actions:

```bash
npm install
npx wrangler login
npx wrangler d1 create dg_printavo_reports
# Copy returned database_id into wrangler.toml
npx wrangler d1 execute dg_printavo_reports --remote --file=./schema.sql
npx wrangler secret put PRINTAVO_EMAIL
npx wrangler secret put PRINTAVO_TOKEN
npx wrangler secret put ADMIN_TOKEN
npm run deploy
```

## Security notes

- Do not put secrets into prompts, README examples, commits, screenshots, or issue comments.
- `ADMIN_TOKEN` is just for the app's manual refresh button. Use a long random value.
- Staff viewing/printing/exporting reports do not need `ADMIN_TOKEN`.
