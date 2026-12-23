import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// One id per build. The tab compiles it in, and the deploy serves it, so a tab can tell it runs an old version.
const BUILD_ID = `${process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 12) ?? 'local'}-${Date.now().toString(36)}`

/**
 * Writes the build id where a running tab can compare it: `version.json`, read after a failed code-split load,
 * and the service worker, whose changed bytes make the browser install it again and fire `updated`.
 */
const buildStamp = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'karine-build-stamp',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) })
    },
    // After the public folder is copied in, so the stamp lands on the copied service worker.
    async closeBundle() {
      const worker = path.join(outDir, 'service-worker.js')
      await writeFile(worker, `${await readFile(worker, 'utf8')}// build ${BUILD_ID}\n`)
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false,
    __APP_BUILD__: JSON.stringify(BUILD_ID),
  },
  plugins: [vue(), buildStamp()],
  clearScreen: false,
  server: {
    port: 8080,
  },
  resolve: {
    extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.vue'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@convex': fileURLToPath(new URL('../convex/convex/_generated', import.meta.url)),
    },
  },
  css: {
    preprocessorOptions: {
      scss: {
        api: 'modern-compiler',
      },
    },
  },
})
