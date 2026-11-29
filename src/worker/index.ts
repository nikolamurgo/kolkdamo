import { Hono } from 'hono'

export type AppEnv = { Bindings: Env }

export const app = new Hono<AppEnv>().basePath('/api')

app.get('/health', (c) => c.json({ ok: true, env: c.env.APP_ENV, time: new Date().toISOString() }))

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404))

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: { code: 'internal', message: 'Internal error' } }, 500)
})

export default app satisfies ExportedHandler<Env>
