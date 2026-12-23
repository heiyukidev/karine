import { createApp } from 'vue'
import { clerkPlugin } from '@clerk/vue'
import { convexVue } from 'convex-vue'
import { createPinia } from 'pinia'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { clerkAppearanceFor } from '@/lib/clerk-appearance'
import { appearance } from '@/lib/appearance'

const pinia = createPinia()

import './scripts'
import App from './App.vue'
import './registerServiceWorker'
import router from '@/router'
import './assets/index.css'

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY
const CONVEX_URL = import.meta.env.VITE_CONVEX_URL

if (!PUBLISHABLE_KEY) {
  throw new Error('Missing VITE_CLERK_PUBLISHABLE_KEY in environment variables')
}

if (!CONVEX_URL) {
  throw new Error('Missing VITE_CONVEX_URL in environment variables')
}

createApp(App)
  .use(clerkPlugin, {
    publishableKey: PUBLISHABLE_KEY,
    appearance: clerkAppearanceFor(appearance.value),
    telemetry: {
      disabled: true,
    },
  })
  .use(convexVue, { url: CONVEX_URL })
  .use(pinia)
  .use(router)
  .use(VueQueryPlugin)
  .mount('#app')
