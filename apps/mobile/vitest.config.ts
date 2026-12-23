import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineProject } from 'vitest/config'
import { vitestSharedTestDefaults, workspaceSourcePlugin } from '../../vitest.shared'

const mobileRoot = path.dirname(fileURLToPath(import.meta.url))

export default defineProject({
  root: mobileRoot,
  plugins: [workspaceSourcePlugin()],
  resolve: {
    alias: {
      '@': mobileRoot,
      '~': mobileRoot,
      '@convex': path.join(mobileRoot, '../convex/convex/_generated'),
    },
  },
  test: {
    ...vitestSharedTestDefaults,
    environment: 'node',
    include: ['logic/**/*.test.ts', 'hooks/**/*.test.tsx'],
  },
})
