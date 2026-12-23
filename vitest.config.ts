import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      'apps/back',
      'apps/front',
      'apps/convex',
      'apps/mobile',
      'packages/recurrence',
      'packages/task-logic',
      'packages/datetime',
      'packages/types',
      'packages/device-copy',
    ],
  },
})
