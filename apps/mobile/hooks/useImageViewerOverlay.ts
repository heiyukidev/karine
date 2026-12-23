import { getImageViewerChrome } from '@karine/task-logic/image-viewer-chrome'
import { useEffect, useState } from 'react'

export function useImageViewerOverlay() {
  const chrome = getImageViewerChrome()
  const [version, setVersion] = useState(0)

  useEffect(() => chrome.subscribe(() => setVersion((current) => current + 1)), [chrome])

  void version
  return {
    chrome,
    view: chrome.getView(),
  }
}
