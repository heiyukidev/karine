import { applyMarkdownImageOpen, imageViewerImagesFromMarkdown } from '@karine/task-logic/image-viewer-chrome'
import { find, forEach } from 'lodash'
import { MARKDOWN_IMAGE_ID_ATTR } from '@/logic/markdown'

const hasMarkdownImageMarker = (element: unknown): element is HTMLImageElement => {
  if (typeof element !== 'object' || element === null) {
    return false
  }
  const candidate = element as { tagName?: string; hasAttribute?: (name: string) => boolean }
  return (
    candidate.tagName === 'IMG' &&
    typeof candidate.hasAttribute === 'function' &&
    candidate.hasAttribute(MARKDOWN_IMAGE_ID_ATTR)
  )
}

export const annotateMarkdownImagesInRoot = (root: ParentNode, markdownSource: string): void => {
  const images = imageViewerImagesFromMarkdown(markdownSource)
  forEach(root.querySelectorAll('img'), (img, index) => {
    const image = images[index]
    if (image) {
      img.setAttribute(MARKDOWN_IMAGE_ID_ATTR, image.id)
      return
    }
    img.removeAttribute(MARKDOWN_IMAGE_ID_ATTR)
  })
}

/** The parts of a click this module reads, so any click event (mouse or pointer) can be handed in. */
type MarkdownImageClick = Pick<Event, 'composedPath' | 'preventDefault' | 'stopPropagation'>

export const findClickedMarkdownImage = (event: Pick<Event, 'composedPath'>): HTMLImageElement | null =>
  find(event.composedPath(), hasMarkdownImageMarker) ?? null

export const handleMarkdownImageClick = (event: MarkdownImageClick, markdownSource: string): boolean => {
  const image = findClickedMarkdownImage(event)
  if (!image) {
    return false
  }

  return applyMarkdownImageOpen({
    markdown: markdownSource,
    imageId: image.getAttribute(MARKDOWN_IMAGE_ID_ATTR),
    preventDefault: () => {
      event.preventDefault()
      event.stopPropagation()
    },
    restoreInvoker: () => {
      if (typeof image.focus === 'function') {
        image.focus()
      }
    },
  })
}
