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

## Branches

- `main` — production
- `dev` — integration
- `feature/*` — work in progress
