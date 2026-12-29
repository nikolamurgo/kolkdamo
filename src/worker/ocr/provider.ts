import type { ReceiptDraft } from '../../shared/receipt-draft.ts'

/** Reads a receipt photo. Which service does it is decided where the provider is created. */
export interface OcrProvider {
  /** Stored with the receipt, e.g. "gemini:<model>". */
  name: string
  read(image: Uint8Array, mimeType: string): Promise<OcrResult>
}

export interface OcrResult {
  /** The name of the provider that read the photo. */
  provider: string
  draft: ReceiptDraft
  /** The service's answer as it came (JSON text), kept for finding out what went wrong. */
  raw: string
}

export type OcrProblem =
  /** The free quota is used up for now. */
  | 'quota'
  /** The service is down, unreachable or too slow. */
  | 'unavailable'
  /** The request was refused: a wrong key, model or setting. */
  | 'refused'
  /** The answer is not a receipt we can use. */
  | 'bad_answer'

export class OcrError extends Error {
  readonly problem: OcrProblem
  /** The HTTP status, when the service answered. */
  readonly status: number | null

  constructor(problem: OcrProblem, message: string, status: number | null = null) {
    super(message)
    this.name = 'OcrError'
    this.problem = problem
    this.status = status
  }
}
