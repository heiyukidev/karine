/**
 * Vitest 4 removed the `--ci` CLI flag; turbo/pnpm may still forward it.
 * Strip `--ci`, set CI when that flag was present, then run `vitest run`.
 */
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { createRequire } = require('node:module')
const lodash = require('lodash')

const cwd = process.cwd()
const argv = process.argv.slice(2)
const hadCiFlag = lodash.includes(argv, '--ci')
const filtered = lodash.without(argv, '--ci')

const requireFromPkg = createRequire(path.join(cwd, 'package.json'))
const vitestPkg = requireFromPkg.resolve('vitest/package.json')
const vitestMjs = path.join(path.dirname(vitestPkg), 'vitest.mjs')

const env = hadCiFlag ? { ...process.env, CI: 'true' } : process.env

const r = spawnSync(process.execPath, [vitestMjs, 'run', ...filtered], {
  stdio: 'inherit',
  cwd,
  env,
})

process.exit(r.status === null ? 1 : r.status)
