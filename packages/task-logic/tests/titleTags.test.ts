import { describe, expect, it } from 'vitest'
import {
  appendHashFragmentToTitle,
  DEFAULT_TAG_COLOR,
  deriveTagsFromTitle,
  filterTagsByHashPrefix,
  getHashAutocompleteContext,
  parseHashTokenSpans,
  PRESET_COLORS,
  resolveUniqueTagForTokenBody,
  tagCatalogForNlp,
  titleHasResolvableHashToken,
  type TagTitleEntry,
} from '../title-tags'

const tags: TagTitleEntry[] = [
  { id: '1', title: 'Work' },
  { id: '2', title: 'Personal' },
]

describe('tag colors', () => {
  it('exports the preset palette and default gray', () => {
    expect(PRESET_COLORS).toEqual([
      '#FF5576',
      '#3B82F6',
      '#10B981',
      '#F59E0B',
      '#8B5CF6',
      '#EC4899',
      '#06B6D4',
      '#F97316',
      '#808080',
    ])
    expect(DEFAULT_TAG_COLOR).toBe('#808080')
  })
})

describe('tagCatalogForNlp', () => {
  it('maps all tags without team filtering', () => {
    expect(
      tagCatalogForNlp([
        { id: 'a', title: 'Leroy', teamId: 'team-house' },
        { id: 'b', title: 'Work', teamId: 'team-inbox' },
      ]),
    ).toEqual([
      { id: 'a', title: 'Leroy' },
      { id: 'b', title: 'Work' },
    ])
  })

  it('accepts Convex _id on catalog rows', () => {
    expect(tagCatalogForNlp([{ _id: 'tag_leroy', title: 'Leroy', teamId: 'team-house' }])).toEqual([
      { id: 'tag_leroy', title: 'Leroy' },
    ])
  })
})

describe('parseHashTokenSpans', () => {
  it('returns empty for no hashes', () => {
    expect(parseHashTokenSpans('hello world')).toEqual([])
  })

  it('captures body until whitespace or end', () => {
    expect(parseHashTokenSpans('a #Work b')).toEqual([{ start: 2, end: 7, body: 'Work' }])
  })

  it('supports multiple tokens', () => {
    const spans = parseHashTokenSpans('#Work #Personal')
    expect(spans).toHaveLength(2)
    expect(spans[0]).toMatchObject({ body: 'Work' })
    expect(spans[1]).toMatchObject({ body: 'Personal' })
  })

  it('allows empty body after hash', () => {
    expect(parseHashTokenSpans('x # y')).toEqual([{ start: 2, end: 3, body: '' }])
  })
})

describe('resolveUniqueTagForTokenBody', () => {
  it('matches case-insensitively', () => {
    expect(resolveUniqueTagForTokenBody('work', tags)?.id).toBe('1')
  })

  it('returns null when no match', () => {
    expect(resolveUniqueTagForTokenBody('Nope', tags)).toBeNull()
  })

  it('returns null when ambiguous (duplicate titles)', () => {
    const dup: TagTitleEntry[] = [
      { id: 'a', title: 'Dup' },
      { id: 'b', title: 'dup' },
    ]
    expect(resolveUniqueTagForTokenBody('dup', dup)).toBeNull()
  })

  it('returns null for empty body', () => {
    expect(resolveUniqueTagForTokenBody('', tags)).toBeNull()
  })
})

describe('deriveTagsFromTitle', () => {
  it('strips uniquely resolvable tokens and collects ids', () => {
    const r = deriveTagsFromTitle('Buy milk #Work today', tags)
    expect(r.tagIds).toEqual(['1'])
    expect(r.cleanedTitle).toBe('Buy milk today')
  })

  it('leaves ambiguous or unknown tokens in title', () => {
    const r = deriveTagsFromTitle('#Unknown #Work', tags)
    expect(r.tagIds).toEqual(['1'])
    expect(r.cleanedTitle).toContain('#Unknown')
    expect(r.cleanedTitle).not.toContain('#Work')
  })

  it('dedupes same tag twice', () => {
    const r = deriveTagsFromTitle('#Work #work', tags)
    expect(r.tagIds).toEqual(['1'])
    expect(r.cleanedTitle).toBe('')
  })
})

describe('titleHasResolvableHashToken', () => {
  it('is true when at least one token resolves uniquely', () => {
    expect(titleHasResolvableHashToken('x #Work', tags)).toBe(true)
  })

  it('is false for unknown hash text', () => {
    expect(titleHasResolvableHashToken('#Nope', tags)).toBe(false)
  })
})

describe('filterTagsByHashPrefix', () => {
  it('filters case-insensitive prefix', () => {
    const more: TagTitleEntry[] = [...tags, { id: '3', title: 'Workshop' }]
    const r = filterTagsByHashPrefix('work', more)
    expect(r.map((t) => t.title).sort()).toEqual(['Work', 'Workshop'])
  })
})

describe('getHashAutocompleteContext', () => {
  const tagList: TagTitleEntry[] = [{ id: '1', title: 'Work' }]

  it('returns active token when cursor inside hash run', () => {
    const title = 'hello #Wo'
    const ctx = getHashAutocompleteContext(title, title.length, tagList)
    expect(ctx).toEqual({ start: 6, end: 9, query: 'Wo' })
  })

  it('returns null when cursor before any typed query char after hash', () => {
    expect(getHashAutocompleteContext('hello #', 7, tagList)).toBeNull()
  })

  it('does not throw when title is undefined during warm form mount', () => {
    expect(getHashAutocompleteContext(undefined as unknown as string, 0, tagList)).toBeNull()
  })

  it('returns null when whitespace ended the token', () => {
    const title = 'hello #Wo r'
    expect(getHashAutocompleteContext(title, title.length, tagList)).toBeNull()
  })

  it('uses last hash before cursor', () => {
    const title = '#a #bb'
    const ctx = getHashAutocompleteContext(title, title.length, tagList)
    expect(ctx).toEqual({ start: 3, end: 6, query: 'bb' })
  })

  it('returns null at EOL when query is a complete unique tag match', () => {
    expect(getHashAutocompleteContext('#Work', 5, tagList)).toBeNull()
    expect(getHashAutocompleteContext('#WORK', 5, tagList)).toBeNull()
  })

  it('still returns context at EOL for partial prefix', () => {
    const t = '#Wo'
    expect(getHashAutocompleteContext(t, t.length, tagList)).toEqual({ start: 0, end: 3, query: 'Wo' })
  })
})

describe('appendHashFragmentToTitle', () => {
  it('appends the Tag hash fragment to a non-empty title', () => {
    expect(appendHashFragmentToTitle('Buy milk', 'Work')).toBe('Buy milk #Work')
  })

  it('is just the hash fragment when the title is empty', () => {
    expect(appendHashFragmentToTitle('   ', 'Personal')).toBe('#Personal')
  })
})
