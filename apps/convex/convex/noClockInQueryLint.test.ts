import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = resolve(__dirname, '../../..')
const pluginPath = resolve(repoRoot, 'tools/oxlint/karine-plugin.mjs')

/** Lines `karine/no-clock-in-query` reports in `source`. */
const clockReportLines = (source: string): number[] => {
  const dir = mkdtempSync(join(tmpdir(), 'karine-oxlint-'))
  writeFileSync(
    join(dir, '.oxlintrc.json'),
    JSON.stringify({ jsPlugins: [pluginPath], rules: { 'karine/no-clock-in-query': 'error' } }),
  )
  writeFileSync(join(dir, 'probe.ts'), source)
  let output: string
  try {
    output = execFileSync(
      'pnpm',
      ['exec', 'oxlint', '-c', join(dir, '.oxlintrc.json'), '-f', 'unix', join(dir, 'probe.ts')],
      {
        cwd: repoRoot,
        encoding: 'utf8',
      },
    )
  } catch (error) {
    output = (error as { stdout: string }).stdout
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return output
    .split('\n')
    .filter((line) => line.includes('no-clock-in-query'))
    .map((line) => Number(line.split(':')[1]))
}

describe('karine/no-clock-in-query', () => {
  it('reports a clock read in an inline public query handler', () => {
    expect(
      clockReportLines(`export const a = query({ args: {}, handler: async () => Date.now() })
export const b = query({ args: {}, handler: async () => new Date().getTime() })
export const c = query({ args: {}, handler: async () => new Date(Date.now()).getTime() })
`),
    ).toEqual([1, 2, 3])
  })

  it('reports a clock read in a handler a public query takes by name', () => {
    expect(
      clockReportLines(`const listHandler = async () => Date.now()
export const list = query({ args: {}, handler: listHandler })
`),
    ).toEqual([1])
  })

  it('allows the clock in internal queries, mutations, and dated constructors', () => {
    expect(
      clockReportLines(`const unusedHelper = () => Date.now()
export const a = internalQuery({ args: {}, handler: async () => Date.now() })
export const b = mutation({ args: {}, handler: async () => Date.now() })
export const c = query({ args: { asOfMs: v.number() }, handler: async (_ctx, args) => new Date(args.asOfMs).getTime() })
`),
    ).toEqual([])
  })
})
