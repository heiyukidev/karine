import { describe, expect, it } from 'vitest'
import { createForUserInner } from './lib/taskWrite'
import { baseUser, createFixtureCtx } from './tasks.interactions.fixture.test'

describe('createForUserInner Create id', () => {
  it('returns the existing Task and does not rewrite it', async () => {
    const ctx = createFixtureCtx()
    const user = baseUser as never

    const first = await createForUserInner(ctx as never, user, {
      title: 'Buy milk',
      teamId: 'team_a',
      createId: 'create_1',
    })
    const second = await createForUserInner(ctx as never, user, {
      title: 'Rewritten',
      teamId: 'team_a',
      description: 'should not land',
      createId: 'create_1',
    })

    expect(second?._id).toBe(first?._id)
    expect(second?.title).toBe('Buy milk')
    expect(second?.description).toBeUndefined()
    expect(second?.createId).toBe('create_1')
    expect(ctx._data.tasks).toHaveLength(1)
  })

  it('does not return another owner’s Task for the same Create id', async () => {
    const ctx = createFixtureCtx()
    ctx._data.tasks.push({
      _id: 'other_task',
      ownerId: 'user_2',
      createId: 'create_1',
      title: 'Theirs',
      teamId: 'team_a',
      status: 'active',
      priority: 'Neutral',
    })

    const created = await createForUserInner(ctx as never, baseUser as never, {
      title: 'Mine',
      teamId: 'team_a',
      createId: 'create_1',
    })

    expect(created?._id).not.toBe('other_task')
    expect(created?.title).toBe('Mine')
    expect(created?.createId).toBe('create_1')
    expect(ctx._data.tasks).toHaveLength(2)
  })

  it('still inserts when no Create id is sent', async () => {
    const ctx = createFixtureCtx()
    const created = await createForUserInner(ctx as never, baseUser as never, {
      title: 'Buy milk',
      teamId: 'team_a',
    })

    expect(created?.createId).toBeUndefined()
    expect(ctx._data.tasks).toHaveLength(1)
  })
})
