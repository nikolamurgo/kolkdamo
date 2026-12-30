/**
 * Secrets, which wrangler.jsonc can't list: `.dev.vars` locally, `wrangler secret put` online.
 * Merged into the generated Env (worker-configuration.d.ts).
 */
interface __BaseEnv_Env {
  /** For reading receipts (src/worker/ocr). Without it, reading is unavailable. */
  GEMINI_API_KEY: string
}
