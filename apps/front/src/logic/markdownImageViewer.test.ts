// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { getImageViewerChrome, imageViewerImagesFromMarkdown } from '@karine/task-logic/image-viewer-chrome'
import { annotateMarkdownHtmlWithImageIds, MARKDOWN_IMAGE_ID_ATTR } from '@/logic/markdown'
import { findClickedMarkdownImage, handleMarkdownImageClick } from '@/logic/markdownImageViewer'

describe('annotateMarkdownHtmlWithImageIds', () => {
  it('tags rendered markdown images for Image viewer taps', () => {
    const markdown = 'Hello ![One](https://example.com/one.jpg) world'
    const html = annotateMarkdownHtmlWithImageIds(
      '<p>Hello <img src="https://example.com/one.jpg" alt="One"> world</p>',
      markdown,
    )
    const doc = new JSDOM(html).window.document
    const img = doc.querySelector('img')
    expect(img?.getAttribute(MARKDOWN_IMAGE_ID_ATTR)).toBe('md-0')
  })

  it('keeps a ">" inside an attribute value from splitting the tag into live markup', () => {
    // Browsers that don't escape < and > in serialized attributes hand back sanitized HTML like this.
    const markdown = '![x><img src=x onerror=alert(1)>](https://example.com/a.jpg)'
    const html = annotateMarkdownHtmlWithImageIds(
      '<p><img src="https://example.com/a.jpg" alt="x><img src=x onerror=alert(1)>"></p>',
      markdown,
    )
    const doc = new JSDOM(html).window.document
    const imgs = doc.querySelectorAll('img')
    expect(imgs).toHaveLength(1)
    expect(imgs[0]?.hasAttribute('onerror')).toBe(false)
    expect(imgs[0]?.getAttribute(MARKDOWN_IMAGE_ID_ATTR)).toBe('md-0')
  })
})

describe('handleMarkdownImageClick', () => {
  it('opens look-only Image viewer for a tapped markdown-rendered image', () => {
    const markdown =
      '![First](https://example.com/a.jpg)\n[![Linked](https://example.com/b.png)](https://example.com/page)'
    const html = annotateMarkdownHtmlWithImageIds(
      '<p><img src="https://example.com/a.jpg" alt="First"></p><p><a href="https://example.com/page"><img src="https://example.com/b.png" alt="Linked"></a></p>',
      markdown,
    )
    const doc = new JSDOM(`<div>${html}</div>`).window.document
    const linkedImage = doc.querySelector(`img[${MARKDOWN_IMAGE_ID_ATTR}="md-1"]`) as HTMLImageElement

    const chrome = getImageViewerChrome()
    chrome.dismiss()

    const handled = handleMarkdownImageClick(
      {
        composedPath: () => [linkedImage],
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
      },
      markdown,
    )

    expect(handled).toBe(true)
    expect(chrome.getView()).toMatchObject({
      isOpen: true,
      currentIndex: 1,
      currentImage: { id: 'md-1', url: 'https://example.com/b.png', alt: 'Linked' },
      showSave: false,
      showShare: false,
      hostKind: 'look-only',
    })
  })

  it('pages only that body markdown-rendered images', () => {
    const images = imageViewerImagesFromMarkdown('![A](https://example.com/a.jpg) ![B](https://example.com/b.jpg)')
    expect(images).toHaveLength(2)

    const chrome = getImageViewerChrome()
    chrome.dismiss()
    chrome.open({ images, index: 0, hostKind: 'look-only' })

    chrome.pageNext()
    expect(chrome.getView()).toMatchObject({ currentIndex: 1 })
    chrome.pageNext()
    expect(chrome.getView()).toMatchObject({ currentIndex: 1 })
  })

  it('ignores non-markdown image clicks', () => {
    const doc = new JSDOM('<img src="https://example.com/x.jpg" />').window.document
    const img = doc.querySelector('img') as HTMLImageElement
    expect(findClickedMarkdownImage({ composedPath: () => [img] })).toBeNull()
  })
})
