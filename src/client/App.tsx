import { useEffect, useState } from 'react'

type Health = { ok: boolean; env: string; time: string }

// Temporary start page: checks that the client can reach the Worker API.
export function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<Health>
      })
      .then(setHealth)
      .catch((err: unknown) => setError(String(err)))
  }, [])

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>kolkdamo</h1>
      {health && <p data-testid="health">API: ok ({health.env})</p>}
      {error && <p data-testid="health-error">API error: {error}</p>}
      {!health && !error && <p>Nalagam …</p>}
    </main>
  )
}
