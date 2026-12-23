import { filter, get, isEmpty, map, sortBy, toLower, trim, uniq } from 'lodash'

export const PRESET_COLORS = [
  '#FF5576',
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#F97316',
  '#808080',
]

export const DEFAULT_TAG_COLOR = '#808080'

export type TagTitleEntry = { id: string; title: string }

export type TagCatalogSource = {
  id?: string
  _id?: string
  title: string
  teamId?: string
}

export const tagCatalogForNlp = (tags: TagCatalogSource[]): TagTitleEntry[] =>
  map(tags, (tag) => ({
    id: (get(tag, 'id') ?? get(tag, '_id')) as string,
    title: get(tag, 'title'),
  }))

const WS = /\s/

export function parseHashTokenSpans(title: string): Array<{ start: number; end: number; body: string }> {
  const spans: Array<{ start: number; end: number; body: string }> = []
  for (let i = 0; i < title.length; i++) {
    if (title[i] !== '#') continue
    const start = i
    let j = i + 1
    while (j < title.length && !WS.test(title[j]!)) j++
    spans.push({ start, end: j, body: title.slice(i + 1, j) })
    i = j - 1
  }
  return spans
}

export function resolveUniqueTagForTokenBody(body: string, tags: TagTitleEntry[]): TagTitleEntry | null {
  if (!body) return null
  const lower = toLower(body)
  const matches = filter(tags, (t) => toLower(t.title) === lower)
  if (matches.length !== 1) return null
  return matches[0]!
}

export function deriveTagsFromTitle(title: string, tags: TagTitleEntry[]): { cleanedTitle: string; tagIds: string[] } {
  const spans = parseHashTokenSpans(title)
  const resolvedSpans: typeof spans = []
  const ids: string[] = []
  for (const span of spans) {
    if (!span.body) continue
    const hit = resolveUniqueTagForTokenBody(span.body, tags)
    if (hit) {
      resolvedSpans.push(span)
      ids.push(hit.id)
    }
  }
  const sortedRanges = sortBy(resolvedSpans, (r) => -r.start)
  let cleaned = title
  for (const r of sortedRanges) {
    cleaned = cleaned.slice(0, r.start) + cleaned.slice(r.end)
  }
  cleaned = trim(cleaned.replace(/\s+/g, ' '))
  return { cleanedTitle: cleaned, tagIds: uniq(ids) }
}

export function titleHasResolvableHashToken(title: string, tags: TagTitleEntry[]): boolean {
  const spans = parseHashTokenSpans(title)
  for (const s of spans) {
    if (s.body && resolveUniqueTagForTokenBody(s.body, tags)) return true
  }
  return false
}

export function filterTagsByHashPrefix(queryLower: string, tags: TagTitleEntry[]): TagTitleEntry[] {
  return filter(tags, (t) => toLower(t.title).startsWith(queryLower))
}

export function appendHashFragmentToTitle(title: string, tagTitle: string): string {
  const fragment = `#${tagTitle}`
  const trimmed = trim(title ?? '')
  if (isEmpty(trimmed)) return fragment
  return `${trimmed} ${fragment}`
}

export function getHashAutocompleteContext(
  title: string,
  cursorPos: number,
  tags?: TagTitleEntry[],
): { start: number; end: number; query: string } | null {
  const safeTitle = title ?? ''
  const safeCursor = Math.min(Math.max(cursorPos, 0), safeTitle.length)
  const before = safeTitle.slice(0, safeCursor)
  const hashIdx = before.lastIndexOf('#')
  if (hashIdx === -1) return null
  const afterHash = before.slice(hashIdx + 1)
  if (/\s/.test(afterHash)) return null
  if (afterHash.length < 1) return null
  if (tags && tags.length > 0 && safeCursor === safeTitle.length) {
    const resolved = resolveUniqueTagForTokenBody(afterHash, tags)
    if (resolved && toLower(resolved.title) === toLower(afterHash)) {
      return null
    }
  }
  return { start: hashIdx, end: safeCursor, query: afterHash }
}
