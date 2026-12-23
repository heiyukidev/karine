import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'
import { MARKDOWN_IMAGE_ID_ATTR } from '@/logic/markdown'
import { handleTaskDescriptionLinkClick } from '@/logic/taskDescriptionEditor'

describe('handleTaskDescriptionLinkClick', () => {
  it('consumes a markdown-rendered image click even when wrapped in a link', () => {
    const doc = new JSDOM(
      `<p><a href="https://example.com/should-not-navigate"><img ${MARKDOWN_IMAGE_ID_ATTR}="md-0" src="https://example.com/b.png" alt="Linked"></a></p>`,
    ).window.document
    const img = doc.querySelector('img') as HTMLImageElement
    const link = doc.querySelector('a') as HTMLAnchorElement

    const handled = handleTaskDescriptionLinkClick({
      composedPath: () => [img, link],
    } as unknown as MouseEvent)

    expect(handled).toBe(true)
  })

  it('consumes a wrapped image click even without a markdown image marker', () => {
    const doc = new JSDOM(
      `<p><a href="https://example.com/should-not-navigate"><img src="https://example.com/b.png" alt="Linked"></a></p>`,
    ).window.document
    const img = doc.querySelector('img') as HTMLImageElement
    const link = doc.querySelector('a') as HTMLAnchorElement

    const handled = handleTaskDescriptionLinkClick({
      composedPath: () => [img, link],
    } as unknown as MouseEvent)

    expect(handled).toBe(true)
  })

  it('does not consume a text link click', () => {
    const doc = new JSDOM('<p><a href="https://example.com/page">Read more</a></p>').window.document
    const link = doc.querySelector('a') as HTMLAnchorElement

    const handled = handleTaskDescriptionLinkClick({
      composedPath: () => [link],
    } as unknown as MouseEvent)

    expect(handled).toBe(false)
  })
})
