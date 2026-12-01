import { spawnSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'

export function readArgs<T extends Record<string, { type: 'string' | 'boolean' }>>(options: T) {
  return parseArgs({ options: { ...options, remote: { type: 'boolean' } }, strict: true }).values
}

/** Runs SQL on the D1 database through wrangler and returns the rows of the last statement. */
export function d1(sql: string, remote: boolean): Record<string, unknown>[] {
  const result = spawnSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      'DB',
      remote ? '--remote' : '--local',
      '--json',
      '--command',
      sql,
    ],
    { encoding: 'utf8' },
  )
  if (result.status !== 0) {
    throw new Error(`wrangler failed:\n${result.stderr || result.stdout}`)
  }
  const output = JSON.parse(result.stdout) as { results: Record<string, unknown>[] }[]
  return output.at(-1)?.results ?? []
}

/**
 * Asks for a line without echoing it. When stdin is not a terminal (piped
 * input), lines are read as they come, which keeps the scripts testable.
 */
export async function askHidden(question: string): Promise<string> {
  process.stdout.write(question)
  if (!process.stdin.isTTY) return nextPipedLine()

  return new Promise((resolve) => {
    let value = ''
    const stdin = process.stdin
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', onData)
          process.stdout.write('\n')
          resolve(value)
          return
        }
        if (char === '\u0003') {
          stdin.setRawMode(false)
          process.stdout.write('\n')
          process.exit(130)
        }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1)
        else value += char
      }
    }
    stdin.on('data', onData)
  })
}

let pipedLines: AsyncIterator<string> | undefined

async function nextPipedLine(): Promise<string> {
  pipedLines ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]()
  const line = await pipedLines.next()
  process.stdout.write('\n')
  return line.done ? '' : line.value
}

export function target(remote: boolean): string {
  return remote ? 'REMOTE (production) database' : 'local database'
}

export async function main(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (error) {
    console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
