import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

describe('GET /api/health', () => {
  it('returns ok with the environment name', async () => {
    const res = await exports.default.fetch('https://kolkdamo.test/api/health')
    expect(res.status).toBe(200)
    const body = await res.json<{ ok: boolean; env: string; time: string }>()
    expect(body.ok).toBe(true)
    expect(body.env).toBe('production')
    expect(Number.isNaN(Date.parse(body.time))).toBe(false)
  })

  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await exports.default.fetch('https://kolkdamo.test/api/nope')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'Not found' } })
  })
})
