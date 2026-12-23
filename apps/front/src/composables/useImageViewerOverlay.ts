import { getImageViewerChrome } from '@karine/task-logic/image-viewer-chrome'
import { ref } from 'vue'

export const rememberImageViewerInvoker = (element: HTMLElement | null) => {
  getImageViewerChrome().rememberInvoker(
    element && typeof element.focus === 'function'
      ? () => {
          element.focus()
        }
      : null,
  )
}

export const useImageViewerOverlayState = () => {
  const version = ref(0)
  const chrome = getImageViewerChrome()
  const unsubscribe = chrome.subscribe(() => {
    version.value += 1
  })

  return {
    version,
    chrome,
    unsubscribe,
  }
}
