import { createGemini, type GeminiOptions } from './gemini.ts'
import { OcrError, type OcrProvider } from './provider.ts'

/**
 * Chosen by reading 11 real receipts with each model (scripts/ocr-compare.ts): both got every
 * price right in 2–8 seconds. Google may shut the backup down from 7 May 2027.
 */
export const MAIN_MODEL = 'gemini-3.5-flash-lite'
export const BACKUP_MODEL = 'gemini-3.1-flash-lite'

/** Long enough for the longest receipts, short enough to still wait for the backup. */
const TIMEOUT_MS = 20_000

/** The reader the app uses: the main model, and the backup when the main one fails. */
export function createOcr(options: Pick<GeminiOptions, 'apiKey' | 'fetch'>): OcrProvider {
  return withBackup(
    createGemini({ ...options, model: MAIN_MODEL, timeoutMs: TIMEOUT_MS }),
    createGemini({ ...options, model: BACKUP_MODEL, timeoutMs: TIMEOUT_MS }),
  )
}

/** Asks the backup whenever the main provider fails. If both fail, the backup's error counts. */
export function withBackup(main: OcrProvider, backup: OcrProvider): OcrProvider {
  return {
    name: main.name,
    async read(image, mimeType) {
      try {
        return await main.read(image, mimeType)
      } catch (error) {
        if (!(error instanceof OcrError)) throw error
        console.warn(`${main.name} failed (${error.problem}): ${error.message}`)
        return backup.read(image, mimeType)
      }
    },
  }
}
