import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { find, get, trim } from 'lodash'

export const createTaskDescriptionExtensions = (placeholder: string) => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: {
      openOnClick: true,
      autolink: true,
      defaultProtocol: 'https',
    },
  }),
  Markdown.configure({
    markedOptions: {
      gfm: true,
      breaks: false,
    },
  }),
  Image.configure({
    inline: true,
    allowBase64: false,
  }),
  Placeholder.configure({
    placeholder,
  }),
]

export const handleTaskDescriptionLinkClick = (event: MouseEvent): boolean =>
  Boolean(find(event.composedPath(), (element) => get(element, 'tagName') === 'IMG'))

export const descriptionMarkdownFromEditor = (editor: { getMarkdown: () => string }): string => {
  const markdown = editor.getMarkdown()
  return trim(markdown) === '' ? '' : markdown
}

export const descriptionMarkdownEquals = (left: string, right: string): boolean => trim(left) === trim(right)
