import { ref } from 'vue'
import { themeColors } from '@karine/design-tokens'

export type Appearance = 'light' | 'dark'

/** Read by the inline script in index.html, so the cached theme paints before the app loads. */
const STORAGE_KEY = 'karine.appearance'

const readCachedAppearance = (): Appearance => {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** The theme on screen. Follows the signed-in user's saved appearance once their profile loads. */
export const appearance = ref<Appearance>(readCachedAppearance())

export const applyAppearance = (next: Appearance) => {
  appearance.value = next
  document.documentElement.dataset.theme = next
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors(next).bgApp)
  try {
    localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // The theme still applies for this visit.
  }
}
