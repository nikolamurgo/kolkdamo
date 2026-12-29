/**
 * Reads the same receipt photos with several models and compares the answers with the correct
 * values. Photos, correct values and results stay in a local folder, never in the repo:
 *
 *   <folder>/photos/*.jpg     the photos, shrunk like the app does (1600 px)
 *   <folder>/expected.json    the correct values (ExpectedReceipt[])
 *   <folder>/answers/         every answer, so a second run only asks for what is missing
 *   <folder>/results.md       the comparison
 *
 *   npm run ocr:compare -- --folder <folder> --models <model>,<model> [--fresh]
 *
 * Needs GEMINI_API_KEY in .dev.vars.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { ReceiptDraft } from '../src/shared/receipt-draft.ts'
import { createGemini } from '../src/worker/ocr/gemini.ts'
import { OcrError, type OcrProvider } from '../src/worker/ocr/provider.ts'
import { main, readArgs } from './lib/cli.ts'
import { scoreDraft, type ExpectedReceipt, type Grade, type Score } from './lib/ocr-score.ts'

/** The free tier allows only a few requests a minute for each model. */
const PAUSE_MS = 13_000
const RETRY_AFTER_MS = 60_000

interface Answer {
  ms: number
  draft: ReceiptDraft | null
  raw: string | null
  error: string | null
}

const GRADES: Record<Grade, string> = {
  ready: 'ready',
  small_fixes: 'small fixes',
  unusable: 'unusable',
}

await main(async () => {
  const args = readArgs({
    folder: { type: 'string' },
    models: { type: 'string' },
    fresh: { type: 'boolean' },
  })
  const { folder } = args
  const models = args.models?.split(',').filter(Boolean) ?? []
  if (!folder || models.length === 0) throw new Error('Give --folder and --models.')
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing from .dev.vars.')

  const expected = JSON.parse(
    readFileSync(join(folder, 'expected.json'), 'utf8'),
  ) as ExpectedReceipt[]

  // Each model has its own quota, so the models can run side by side.
  const results = await Promise.all(
    models.map(async (model) => {
      const provider = createGemini({ apiKey, model })
      const answers = await readAll(provider, model, expected, folder, args.fresh === true)
      return { model, answers }
    }),
  )

  const report = writeReport(expected, results)
  writeFileSync(join(folder, 'results.md'), report)
  console.log(`\n${report}`)
})

async function readAll(
  provider: OcrProvider,
  model: string,
  expected: ExpectedReceipt[],
  folder: string,
  fresh: boolean,
): Promise<Map<string, Answer>> {
  const answers = new Map<string, Answer>()
  const cacheFolder = join(folder, 'answers', model)
  mkdirSync(cacheFolder, { recursive: true })
  let asked = false
  for (const { photo } of expected) {
    const cacheFile = join(cacheFolder, `${photo}.json`)
    if (!fresh && existsSync(cacheFile)) {
      answers.set(photo, JSON.parse(readFileSync(cacheFile, 'utf8')) as Answer)
      continue
    }
    if (asked) await wait(PAUSE_MS)
    asked = true
    const image = readFileSync(join(folder, 'photos', photo))
    try {
      const answer = await readOne(provider, image)
      writeFileSync(cacheFile, JSON.stringify(answer, null, 2))
      answers.set(photo, answer)
      console.log(`${model}  ${photo}  ${answer.error ?? `${(answer.ms / 1000).toFixed(1)} s`}`)
    } catch (error) {
      // Not the model's fault, so it isn't scored; the next run continues from here.
      console.log(`${model}  stopped at ${photo}: ${(error as Error).message}`)
      break
    }
  }
  return answers
}

/** Tries once more when the service is busy. An unusable answer is a result, not an error. */
async function readOne(provider: OcrProvider, image: Uint8Array): Promise<Answer> {
  for (let attempt = 1; ; attempt += 1) {
    const started = performance.now()
    try {
      const { draft, raw } = await provider.read(image, 'image/jpeg')
      return { ms: Math.round(performance.now() - started), draft, raw, error: null }
    } catch (error) {
      if (!(error instanceof OcrError)) throw error
      if (error.problem === 'bad_answer') {
        const ms = Math.round(performance.now() - started)
        return { ms, draft: null, raw: null, error: error.message }
      }
      if (error.problem === 'refused' || attempt === 2) throw error
      await wait(RETRY_AFTER_MS)
    }
  }
}

function writeReport(
  expected: ExpectedReceipt[],
  results: { model: string; answers: Map<string, Answer> }[],
): string {
  const scored = results.map(({ model, answers }) => ({
    model,
    answers,
    scores: new Map(
      expected.flatMap((receipt): [string, Score | null][] => {
        const answer = answers.get(receipt.photo)
        if (!answer) return []
        return [[receipt.photo, answer.draft && scoreDraft(receipt, answer.draft)]]
      }),
    ),
  }))

  const summary = scored.map(({ model, answers, scores }) => {
    const all = [...scores.values()]
    const count = (test: (score: Score) => boolean) => all.filter((s) => s && test(s)).length
    const items = all.reduce((sum, s) => sum + (s?.itemsRight ?? 0), 0)
    const itemsExpected = expected
      .filter((receipt) => scores.has(receipt.photo))
      .reduce((sum, receipt) => sum + receipt.items.length, 0)
    const times = [...answers.values()].map((a) => a.ms).sort((a, b) => a - b)
    const seconds = (ms: number | undefined) => (ms === undefined ? '–' : (ms / 1000).toFixed(1))
    return row([
      model,
      `${all.length}/${expected.length}`,
      count((s) => s.grade === 'ready'),
      count((s) => s.grade === 'small_fixes'),
      all.length - count((s) => s.grade !== 'unusable'),
      count((s) => s.storeOk),
      count((s) => s.dateOk),
      count((s) => s.totalOk),
      `${items}/${itemsExpected}`,
      `${seconds(times[Math.floor(times.length / 2)])} / ${seconds(times.at(-1))}`,
    ])
  })

  const perReceipt = expected.map((receipt) =>
    row([
      receipt.store[0]!,
      receipt.items.length,
      ...scored.map(({ scores }) => {
        const score = scores.get(receipt.photo)
        return score ? GRADES[score.grade] : score === null ? 'no answer' : 'not read'
      }),
    ]),
  )

  const mistakes = scored.flatMap(({ model, answers, scores }) => [
    `### ${model}`,
    ...expected.flatMap((receipt) => {
      const error = answers.get(receipt.photo)?.error
      const list = error ? [error] : (scores.get(receipt.photo)?.mistakes ?? [])
      return list.map((mistake) => `- ${receipt.store[0]} (${receipt.photo}): ${mistake}`)
    }),
    '',
  ])

  return [
    table(
      [
        'Model',
        'Read',
        'Ready',
        'Small fixes',
        'Unusable',
        'Store',
        'Date',
        'Total',
        'Items',
        'Seconds (middle / slowest)',
      ],
      summary,
    ),
    table(['Receipt', 'Items', ...scored.map((s) => s.model)], perReceipt),
    '## Mistakes\n',
    ...mistakes,
  ].join('\n')
}

function table(head: string[], rows: string[]): string {
  return [row(head), row(head.map(() => '---')), ...rows, ''].join('\n')
}

function row(cells: (string | number)[]): string {
  return `| ${cells.join(' | ')} |`
}
