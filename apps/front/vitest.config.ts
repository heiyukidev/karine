import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineProject } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { vitestSharedTestDefaults, workspaceSourcePlugin } from '../../vitest.shared'

const dir = path.dirname(fileURLToPath(import.meta.url))

export default defineProject({
  plugins: [vue(), workspaceSourcePlugin()],
  test: {
    ...vitestSharedTestDefaults,
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.join(dir, 'src'),
      '@convex': path.join(dir, '../convex/convex/_generated'),
    },
  },
})
