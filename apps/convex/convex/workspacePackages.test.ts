import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import convexPackage from '../package.json'

const repoDir = new URL('../../../', import.meta.url)
const packagesDir = new URL('packages/', repoDir)

/** Each Vitest project built on the shared defaults, which must also load workspace packages from source. */
const sharedVitestConfigs = ['apps/', 'packages/'].flatMap((group) =>
  readdirSync(new URL(group, repoDir))
    .map((dirName) => `${group}${dirName}/vitest.config.ts`)
    .filter((file) => existsSync(new URL(file, repoDir)))
    .filter((file) => readFileSync(new URL(file, repoDir), 'utf8').includes('vitest.shared')),
)

type ExportTarget = string | Record<string, string | undefined>

/**
 * Every entry point of every workspace package, with the TypeScript file tests load for it: its `source` condition,
 * or, for a package with no build, the `.ts` file its export points at.
 */
const entryPoints = readdirSync(packagesDir)
  .map((dirName) => new URL(`${dirName}/`, packagesDir))
  .filter((dir) => existsSync(new URL('package.json', dir)))
  .flatMap((dir) => {
    const { name, exports = {} } = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8')) as {
      name: string
      exports?: Record<string, ExportTarget>
    }
    return Object.entries(exports).map(([subpath, target]) => {
      const file = typeof target === 'string' ? target : (target.source ?? target.default)
      return {
        name,
        specifier: subpath === '.' ? name : `${name}/${subpath.slice(2)}`,
        source: file === undefined ? null : new URL(file, dir).href,
      }
    })
  })

const convexImports = entryPoints.filter(
  ({ name, specifier }) =>
    name in convexPackage.dependencies &&
    // A component definition only loads in the Convex runtime.
    !specifier.endsWith('/convex.config') &&
    !specifier.endsWith('/convex.config.js'),
)

// A checkout pulled without a rebuild keeps the old dist/, so tests run against it would test code that is no longer
// there: an Undo threw in the Receipt summary until `pnpm install` rebuilt its package.
describe('workspace packages in tests', () => {
  it.each(sharedVitestConfigs)('%s loads workspace packages from source', (file) => {
    expect(readFileSync(new URL(file, repoDir), 'utf8')).toContain('workspaceSourcePlugin()')
  })

  it.each(entryPoints)('$specifier names the TypeScript file it is built from', ({ source }) => {
    expect(source).toMatch(/\.ts$/)
  })

  it.each(convexImports)(
    '$specifier runs from its source, never a build that can lag it',
    async ({ specifier, source }) => {
      expect(await import(/* @vite-ignore */ specifier)).toBe(await import(/* @vite-ignore */ source!))
    },
  )
})
