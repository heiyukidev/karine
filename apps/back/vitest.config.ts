import { defineProject } from 'vitest/config'
import { vitestSharedTestDefaults, workspaceSourcePlugin } from '../../vitest.shared'

export default defineProject({
  plugins: [workspaceSourcePlugin()],
  test: {
    ...vitestSharedTestDefaults,
    include: ['src/**/*.test.ts'],
  },
})
