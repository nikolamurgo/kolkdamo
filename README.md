# kolkdamo

A small private web app for a two-person household: shared receipts, who owes whom, and shared shopping lists.

Built as an installable PWA for iPhone, running on Cloudflare Workers.

## Stack

- React + Vite + TypeScript (client)
- Hono on Cloudflare Workers (API)
- Cloudflare D1, R2 and Durable Objects
- Vitest with the Workers runtime for tests

## Development

```bash
npm install
npm run dev        # local app + API on http://localhost:5173
npm run test       # tests in the Workers runtime
npm run typecheck
npm run lint
npm run build
```

## Database

D1 tables are defined in `src/worker/db/schema.ts`. Migrations are generated from the schema and applied with wrangler.

```bash
npm run db:generate          # after changing the schema: writes a new file to migrations/
npm run db:migrate:local     # apply to the local database
npm run db:migrate:remote    # apply to production (before deploying code that needs it)
```

## Accounts

There is no sign-up. The two accounts (ids `A` and `B`) are created from the command line. The password is asked for twice and is not shown or stored in shell history. Add `--remote` to write to production instead of the local database.

```bash
npm run user:create -- --id A --name <name> --dative <name in dative> --gender m|f --email <email>
npm run user:reset-password -- --email <email>    # also signs the account out everywhere
npm run user:set-grammar -- --id A --gender m|f --dative <name in dative>
```

Gender and the dative form of the name are only used to pick Slovenian word forms (for example "plačal" / "plačala").

## Branches

- `main` — production
- `dev` — integration
- `feature/*` — work in progress
