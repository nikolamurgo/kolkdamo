import { Hono } from 'hono'
import { apiError, type AppEnv } from './http'
import { requireAuth, sameOrigin, withDb } from './middleware'
import { liveApi } from './live'
import { auth } from './routes/auth'
import { listsApi } from './routes/lists'
import { ocrApi } from './routes/ocr'
import { balanceApi, receiptsApi, storesApi } from './routes/receipts'
import { settlementsApi } from './routes/settlements'
import { uploadsApi } from './routes/uploads'

export type { AppEnv }

export const app = new Hono<AppEnv>().basePath('/api')

app.use(sameOrigin, withDb, requireAuth)

app.get('/health', (c) => c.json({ ok: true, env: c.env.APP_ENV, time: new Date().toISOString() }))
app.route('/auth', auth)
app.route('/receipts', receiptsApi)
app.route('/balance', balanceApi)
app.route('/stores', storesApi)
app.route('/settlements', settlementsApi)
app.route('/uploads', uploadsApi)
app.route('/ocr', ocrApi)
// Before /lists, so `live` isn't read as a list id.
app.route('/lists/live', liveApi)
app.route('/lists', listsApi)

app.notFound((c) => apiError(c, 404, 'not_found'))

app.onError((err, c) => {
  console.error(err)
  return apiError(c, 500, 'internal')
})

export default app satisfies ExportedHandler<Env>
