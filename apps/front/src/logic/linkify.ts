const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const HTTP_URL_REGEX = /https?:\/\/[^\s<>"']+/gi

const TRAILING_URL_PUNCTUATION_REGEX = /[.,;:!?)}\]]+$/

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char)

const isHttpUrl = (url: string): boolean => {
  const lower = url.toLowerCase()
  return lower.startsWith('http://') || lower.startsWith('https://')
}

const splitTrailingUrlPunctuation = (url: string): { href: string; trailing: string } => {
  const trailingMatch = url.match(TRAILING_URL_PUNCTUATION_REGEX)
  if (!trailingMatch) return { href: url, trailing: '' }
  const trailing = trailingMatch[0]
  return { href: url.slice(0, url.length - trailing.length), trailing }
}

const formatUrlMatch = (rawUrl: string): string => {
  if (!isHttpUrl(rawUrl)) return escapeHtml(rawUrl)
  const { href, trailing } = splitTrailingUrlPunctuation(rawUrl)
  if (!href) return escapeHtml(rawUrl)
  const escapedHref = escapeHtml(href)
  return `<a href="${escapedHref}" target="_blank" rel="noopener noreferrer">${escapedHref}</a>${escapeHtml(trailing)}`
}

export const linkify = (text: string): string => {
  const segments: string[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = HTTP_URL_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push(escapeHtml(text.slice(lastIndex, match.index)))
    }
    segments.push(formatUrlMatch(match[0]))
    lastIndex = match.index + match[0].length
  }

  if (lastIndex < text.length) {
    segments.push(escapeHtml(text.slice(lastIndex)))
  }

  return segments.join('')
}
