import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { forEach, trim } from 'lodash'
import { imageViewerImagesFromMarkdown } from '@karine/task-logic/image-viewer-chrome'

export const MARKDOWN_IMAGE_ID_ATTR = 'data-markdown-image-id'

export const renderMarkdown = (content: string): string => {
  if (trim(content) === '') return ''
  return DOMPurify.sanitize(marked.parse(content) as string)
}

export const annotateMarkdownHtmlWithImageIds = (html: string, markdownSource: string): string => {
  const images = imageViewerImagesFromMarkdown(markdownSource)
  if (images.length === 0) {
    return html
  }

  // Parse instead of pattern-matching: the HTML is already sanitized, and a regex over it can split a tag at a
  // ">" inside an attribute value and turn that value into live markup.
  const template = document.createElement('template')
  template.innerHTML = html
  forEach(template.content.querySelectorAll('img'), (img, index) => {
    const image = images[index]
    if (image) {
      img.setAttribute(MARKDOWN_IMAGE_ID_ATTR, image.id)
    }
  })
  return template.innerHTML
}
