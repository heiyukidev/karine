import { defineProject } from 'vitest/config'
import { concat, uniq } from 'lodash'
import { vitestSharedTestDefaults, workspaceSourcePlugin } from '../../vitest.shared'

export default defineProject({
  plugins: [workspaceSourcePlugin()],
  test: {
    ...vitestSharedTestDefaults,
    environment: 'node',
    // convex-test loads a function's modules on its first call in each file. That can take
    // seconds on a busy CI runner, so a file's first test needs more than the 5 s default.
    testTimeout: 20_000,
    include: ['convex/**/*.test.ts'],
    exclude: uniq(concat(vitestSharedTestDefaults.exclude, ['convex/**/*.fixture.test.ts'])),
  },
})
