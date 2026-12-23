import { describe, expect, it } from 'vitest'
import { getDocById } from './getDocById'

const rows: Record<string, { table: string; doc: Record<string, unknown> }> = {
  task_1: { table: 'tasks', doc: { _id: 'task_1', ownerId: 'user_1', teamId: 'team_1' } },
  membership_1: { table: 'taskMemberships', doc: { _id: 'membership_1', userId: 'user_2', teamId: 'team_1' } },
}

const ctx = {
  db: {
    normalizeId: (table: string, id: string) => (rows[id]?.table === table ? id : null),
    get: async (id: string) => rows[id]?.doc ?? null,
  },
} as never

describe('getDocById', () => {
  it('loads a row from the expected table', async () => {
    expect(await getDocById(ctx, 'tasks', 'task_1')).toEqual(rows.task_1!.doc)
  })

  it('answers null for an id from another table, even one with the fields a task check reads', async () => {
    expect(await getDocById(ctx, 'tasks', 'membership_1')).toBeNull()
  })

  it('answers null for a string that is no id at all', async () => {
    expect(await getDocById(ctx, 'tasks', 'not-an-id')).toBeNull()
  })
})
