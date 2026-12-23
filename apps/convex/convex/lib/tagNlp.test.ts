import { describe, expect, it, vi } from 'vitest'
import { deriveTagsFromTitleForTeams, loadActiveTagEntriesForTeams } from './tagNlp'

const makeTagsQuery = (
  tagsByTeam: Record<string, Array<{ _id: string; title: string; status: string; teamId: string }>>,
) => ({
  withIndex: vi.fn(
    (
      _index: string,
      cb: (q: { eq: (field: string, value: string) => { eq: typeof cb extends never ? never : unknown } }) => unknown,
    ) => {
      let teamId = ''
      const q = {
        eq: (_field: string, value: string) => {
          teamId = value
          return q
        },
      }
      cb(q)
      return {
        collect: vi.fn(async () => tagsByTeam[teamId] ?? []),
      }
    },
  ),
})

describe('loadActiveTagEntriesForTeams', () => {
  it('loads active tags across all provided team ids', async () => {
    const ctx = {
      db: {
        query: vi.fn(() =>
          makeTagsQuery({
            'team-inbox': [
              { _id: 'tag-inbox', title: 'InboxTag', status: 'active', teamId: 'team-inbox' },
              { _id: 'tag-deleted', title: 'Gone', status: 'deleted', teamId: 'team-inbox' },
            ],
            'team-house': [{ _id: 'tag-leroy', title: 'Leroy', status: 'active', teamId: 'team-house' }],
          }),
        ),
      },
    }

    const entries = await loadActiveTagEntriesForTeams(ctx as never, ['team-inbox', 'team-house'])
    expect(entries).toEqual([
      { id: 'tag-inbox', title: 'InboxTag' },
      { id: 'tag-leroy', title: 'Leroy' },
    ])
  })
})

describe('deriveTagsFromTitleForTeams', () => {
  it('resolves cross-team #leroy when creating into inbox team', async () => {
    const ctx = {
      db: {
        query: vi.fn(() =>
          makeTagsQuery({
            'team-inbox': [],
            'team-house': [{ _id: 'tag-leroy', title: 'Leroy', status: 'active', teamId: 'team-house' }],
          }),
        ),
      },
    }

    const result = await deriveTagsFromTitleForTeams(ctx as never, ['team-inbox', 'team-house'], '#leroy buy a chair')
    expect(result.tagIds).toEqual(['tag-leroy'])
    expect(result.cleanedTitle).toBe('buy a chair')
  })

  it('leaves ambiguous duplicate titles unresolved', async () => {
    const ctx = {
      db: {
        query: vi.fn(() =>
          makeTagsQuery({
            'team-a': [{ _id: 'tag-a', title: 'Work', status: 'active', teamId: 'team-a' }],
            'team-b': [{ _id: 'tag-b', title: 'work', status: 'active', teamId: 'team-b' }],
          }),
        ),
      },
    }

    const result = await deriveTagsFromTitleForTeams(ctx as never, ['team-a', 'team-b'], '#work task')
    expect(result.tagIds).toEqual([])
    expect(result.cleanedTitle).toBe('#work task')
  })

  it('leaves unknown #foo in title', async () => {
    const ctx = {
      db: {
        query: vi.fn(() => makeTagsQuery({ 'team-inbox': [] })),
      },
    }

    const result = await deriveTagsFromTitleForTeams(ctx as never, ['team-inbox'], '#foo task')
    expect(result.tagIds).toEqual([])
    expect(result.cleanedTitle).toBe('#foo task')
  })
})
