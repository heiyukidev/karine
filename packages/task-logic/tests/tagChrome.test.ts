import { assign, map } from 'lodash'
import { describe, expect, it, vi } from 'vitest'
import {
  createTagChrome,
  DEFAULT_TAG_COLOR,
  PRESET_COLORS,
  presentTagIdsSyncFromTitle,
  type TagChromePorts,
  type TagChromePresent,
} from '../title-tags'

const houseLeroy = { _id: 'tag_leroy', title: 'Leroy', teamId: 'team-house', color: PRESET_COLORS[0] }
const inboxWork = { _id: 'tag_work', title: 'Work', teamId: 'team-inbox', color: PRESET_COLORS[1] }
const inboxWorkshop = { _id: 'tag_workshop', title: 'Workshop', teamId: 'team-inbox', color: PRESET_COLORS[2] }

const memoryPorts = (overrides: Partial<TagChromePorts> = {}): TagChromePorts =>
  assign(
    {
      createTag: vi.fn(async () => ({ _id: 'tag_new', title: 'Garden' })),
    },
    overrides,
  )

const memoryPresent = (overrides: Partial<TagChromePresent> = {}): TagChromePresent =>
  assign(
    {
      alert: vi.fn(),
    },
    overrides,
  )

const chromeFor = (ports: TagChromePorts = memoryPorts(), present: TagChromePresent = memoryPresent()) =>
  createTagChrome({ ports, present })

describe('createTagChrome view pickerRows', () => {
  it('presents all Tags the user may use, not filtered by List', () => {
    const { pickerRows } = chromeFor().view({
      tags: [houseLeroy, inboxWork],
      query: '',
      teamId: 'team-inbox',
    })

    expect(map(pickerRows, 'id').sort()).toEqual(['tag_leroy', 'tag_work'])
  })

  it('filters by hash prefix, not a substring includes', () => {
    const { pickerRows } = chromeFor().view({
      tags: [inboxWork, inboxWorkshop, houseLeroy],
      query: 'ork',
      teamId: 'team-inbox',
    })

    expect(pickerRows).toEqual([])
  })

  it('matches prefix case-insensitively and keeps Tag color', () => {
    const { pickerRows } = chromeFor().view({
      tags: [inboxWork, inboxWorkshop, houseLeroy],
      query: 'wo',
      teamId: 'team-inbox',
    })

    expect(map(pickerRows, (row) => [row.id, row.title, row.color])).toEqual([
      ['tag_work', 'Work', PRESET_COLORS[1]],
      ['tag_workshop', 'Workshop', PRESET_COLORS[2]],
    ])
  })

  it('omits Tags already uniquely in the title', () => {
    const { pickerRows } = chromeFor().view({
      tags: [inboxWork, houseLeroy],
      query: '',
      title: 'Buy milk #Work',
      teamId: 'team-inbox',
    })

    expect(map(pickerRows, 'id')).toEqual(['tag_leroy'])
  })
})

describe('createTagChrome view selectedRows', () => {
  it('selects rows whose ids are in title-derived tagIds', () => {
    const { selectedRows } = chromeFor().view({
      tags: [inboxWork, houseLeroy],
      query: '',
      title: 'Buy milk #Work',
      tagIds: ['tag_leroy'],
      teamId: 'team-inbox',
    })

    expect(map(selectedRows, (row) => [row.id, row.title, row.color])).toEqual([['tag_work', 'Work', PRESET_COLORS[1]]])
  })

  it('falls back to tagIds when the title has no uniquely derived Tags', () => {
    const { selectedRows } = chromeFor().view({
      tags: [inboxWork, houseLeroy],
      query: '',
      title: 'Buy milk',
      tagIds: ['tag_leroy'],
      teamId: 'team-inbox',
    })

    expect(map(selectedRows, (row) => [row.id, row.title, row.color])).toEqual([
      ['tag_leroy', 'Leroy', PRESET_COLORS[0]],
    ])
  })
})

describe('createTagChrome view canCreate', () => {
  it('skips when the query is empty', () => {
    expect(
      chromeFor().view({
        tags: [],
        query: '   ',
        teamId: 'team-inbox',
      }).canCreate,
    ).toBe(false)
  })

  it('skips when teamId is missing even if the query is set', () => {
    expect(
      chromeFor().view({
        tags: [],
        query: 'Garden',
        teamId: '',
      }).canCreate,
    ).toBe(false)
  })

  it('is ready with trimmed title and teamId for create', () => {
    expect(
      chromeFor().view({
        tags: [],
        query: '  Garden  ',
        teamId: 'team-inbox',
      }).canCreate,
    ).toBe(true)
  })
})

describe('createTagChrome create', () => {
  it('does not write when present skips', async () => {
    const ports = memoryPorts()
    expect(await chromeFor(ports).create({ query: '', teamId: 'team-inbox' })).toEqual({ kind: 'skip' })
    expect(ports.createTag).not.toHaveBeenCalled()
  })

  it('injects teamId only on create', async () => {
    const ports = memoryPorts()
    const present = memoryPresent()
    const outcome = await chromeFor(ports, present).create({
      query: 'Garden',
      teamId: 'team-inbox',
      color: DEFAULT_TAG_COLOR,
    })

    expect(outcome).toEqual({
      kind: 'created',
      tag: { id: 'tag_new', title: 'Garden' },
    })
    expect(ports.createTag).toHaveBeenCalledWith({
      teamId: 'team-inbox',
      title: 'Garden',
      color: DEFAULT_TAG_COLOR,
    })
    expect(present.alert).not.toHaveBeenCalled()
  })

  it('alerts Could not create tag. on write failure', async () => {
    const present = memoryPresent()
    const ports = memoryPorts({
      createTag: vi.fn(async () => {
        throw new Error('Access denied')
      }),
    })

    expect(await chromeFor(ports, present).create({ query: 'Garden', teamId: 'team-inbox' })).toEqual({
      kind: 'skip',
    })
    expect(present.alert).toHaveBeenCalledWith('Error', 'Could not create tag.')
  })
})

describe('createTagChrome pick', () => {
  it('appends the hash fragment to the title and derives tagIds', () => {
    expect(
      chromeFor().pick({
        title: 'Buy milk',
        tagTitle: 'Work',
        catalog: [
          { id: 'tag_work', title: 'Work' },
          { id: 'tag_leroy', title: 'Leroy' },
        ],
      }),
    ).toEqual({
      title: 'Buy milk #Work',
      tagIds: ['tag_work'],
    })
  })

  it('hashes existing tagIds that are not yet in the title so persist does not drop them', () => {
    expect(
      chromeFor().pick({
        title: 'Buy milk',
        tagTitle: 'Work',
        catalog: [
          { id: 'tag_work', title: 'Work' },
          { id: 'tag_leroy', title: 'Leroy' },
        ],
        existingTagIds: ['tag_leroy'],
      }),
    ).toEqual({
      title: 'Buy milk #Work #Leroy',
      tagIds: ['tag_work', 'tag_leroy'],
    })
  })
})

describe('presentTagIdsSyncFromTitle', () => {
  const catalog = [
    { id: 'tag_work', title: 'Work' },
    { id: 'tag_leroy', title: 'Leroy' },
  ]

  it('keeps existing tagIds when the title never had a hash token', () => {
    expect(
      presentTagIdsSyncFromTitle({
        previousTitle: 'Buy milk',
        nextTitle: 'Buy milk now',
        catalog,
        previousTagIds: ['tag_work'],
      }),
    ).toEqual(['tag_work'])
  })

  it('derives tagIds once the title has a hash token', () => {
    expect(
      presentTagIdsSyncFromTitle({
        previousTitle: 'Buy milk',
        nextTitle: 'Buy milk #Leroy',
        catalog,
        previousTagIds: ['tag_work'],
      }),
    ).toEqual(['tag_leroy'])
  })

  it('clears tagIds when the last hash token is removed', () => {
    expect(
      presentTagIdsSyncFromTitle({
        previousTitle: 'Buy milk #Work',
        nextTitle: 'Buy milk',
        catalog,
        previousTagIds: ['tag_work'],
      }),
    ).toEqual([])
  })
})
