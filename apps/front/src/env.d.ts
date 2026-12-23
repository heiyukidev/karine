/// <reference types="vite/client" />

/** The id of the build this tab runs, from `vite.config.mts`. */
declare const __APP_BUILD__: string

interface ImportMetaEnv {
  readonly VITE_API_URL: string
  readonly VITE_CLERK_PUBLISHABLE_KEY: string
  readonly VITE_CONVEX_URL: string
  readonly VITE_POSTHOG_KEY?: string
  readonly BASE_URL: string
  readonly PROD: boolean
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
