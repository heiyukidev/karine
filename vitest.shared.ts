import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TestUserConfig } from 'vitest/config'

/** Shared defaults for Vitest projects in this monorepo. */
export const vitestSharedTestDefaults = {
  exclude: ['**/node_modules/**', '**/dist/**', '**/.turbo/**'],
} satisfies Pick<TestUserConfig, 'exclude'>

const packagesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'packages')

/** The TypeScript file a workspace package entry point is built from: the `source` condition on its export. */
const sourceOf = (specifier: string): string | null => {
  const [, name, subpath] = /^@karine\/([^/]+)(\/.+)?$/.exec(specifier) ?? []
  if (!name) return null
  const dir = path.join(packagesDir, name)
  const manifest = path.join(dir, 'package.json')
  // Fail loudly rather than quietly fall back to a dist/ that can lag the source.
  if (!existsSync(manifest)) throw new Error(`${specifier}: no workspace package at packages/${name}`)
  const exports: Record<string, unknown> = JSON.parse(readFileSync(manifest, 'utf8')).exports ?? {}
  const target = exports[`.${subpath ?? ''}`]
  const source = target && typeof target === 'object' ? (target as { source?: unknown }).source : undefined
  return typeof source === 'string' ? path.join(dir, source) : null
}

/**
 * Tests load each workspace package from its TypeScript source, never its dist/. A package's dist/ is only rebuilt by
 * `pnpm install` or a build, so a checkout pulled since would otherwise test code that is no longer there, and fail
 * where CI, which always builds first, passes.
 */
export const workspaceSourcePlugin = () => ({
  name: 'karine-workspace-source',
  enforce: 'pre' as const,
  resolveId: (id: string) => sourceOf(id),
})
