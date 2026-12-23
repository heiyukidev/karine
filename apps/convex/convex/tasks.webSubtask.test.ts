import { describe, expect, it } from 'vitest'
import { map } from 'lodash'
import { createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import { createWebSubtaskHandler, listChildrenForCurrentUserHandler } from './tasks'

const parentTask = {
  _id: 'parent_1',
  ownerId: 'user_1',
  teamId: 'team_a',
  status: 'active',
  title: 'Parent',
  priority: 'Neutral',
}

const ownerCtx = (tasks: Record<string, unknown>[] = [parentTask]) =>
  createMultiTableMockCtx({
    users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
    teams: [{ _id: 'team_a', memberIds: ['user_1'], ownerIds: [], orgId: 'org_1' }],
    teamMemberLinks: [],
    tasks,
    taskMemberships: [],
  })

describe('createWebSubtaskHandler', () => {
  it('rejects an empty title before any read', async () => {
    const ctx = {
      auth: {
        getUserIdentity: async () => {
          throw new Error('read')
        },
      },
      db: {
        normalizeId: (_table: string, id: string) => id,
        query: () => {
          throw new Error('read')
        },
      },
    }

    await expect(
      createWebSubtaskHandler(ctx as never, { parentId: 'parent_1', title: '   ', createId: 'create_1' }),
    ).rejects.toThrow('Title is required')
  })

  it('returns the existing row on createId replay and does not insert another child', async () => {
    const ctx = ownerCtx([
      parentTask,
      {
        _id: 'child_existing',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        title: 'Kept',
        priority: 'Neutral',
        parentId: 'other_parent',
        createId: 'create_1',
      },
    ])

    const result = await createWebSubtaskHandler(ctx as never, {
      parentId: 'parent_1',
      title: 'Rewritten',
      createId: 'create_1',
    })

    expect(result?._id).toBe('child_existing')
    expect(result?.title).toBe('Kept')
    expect(result?.parentId).toBe('other_parent')
    expect(ctx._data.tasks).toHaveLength(2)
  })

  it('copies teamId and ownerId from the parent and stores parentId and createId', async () => {
    const ctx = ownerCtx()

    const result = await createWebSubtaskHandler(ctx as never, {
      parentId: 'parent_1',
      title: 'Buy milk',
      createId: 'create_9',
    })

    expect(result?.title).toBe('Buy milk')
    expect(result?.parentId).toBe('parent_1')
    expect(result?.createId).toBe('create_9')
    expect(result?.teamId).toBe('team_a')
    expect(result?.ownerId).toBe('user_1')
    expect(result?.status).toBe('active')
    expect(ctx._data.tasks).toHaveLength(2)
  })

  it('rejects a missing parent and a parent the caller does not own', async () => {
    const missing = ownerCtx([])
    await expect(
      createWebSubtaskHandler(missing as never, { parentId: 'parent_1', title: 'Buy milk', createId: 'create_2' }),
    ).rejects.toThrow('Task not found')
    expect(missing._data.tasks).toHaveLength(0)

    const denied = ownerCtx([{ ...parentTask, ownerId: 'user_2' }])
    await expect(
      createWebSubtaskHandler(denied as never, { parentId: 'parent_1', title: 'Buy milk', createId: 'create_3' }),
    ).rejects.toThrow('Access denied')
    expect(denied._data.tasks).toHaveLength(1)
  })
})

describe('listChildrenForCurrentUserHandler', () => {
  it('returns active and completed children the caller can read, in canonical order', async () => {
    const ctx = ownerCtx([
      parentTask,
      {
        _id: 'child_later',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        title: 'Later',
        priority: 'Neutral',
        parentId: 'parent_1',
        dueTime: 200,
      },
      {
        _id: 'child_done',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'completed',
        title: 'Done',
        priority: 'Neutral',
        parentId: 'parent_1',
        dueTime: 100,
      },
      {
        _id: 'child_archived',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'archived',
        title: 'Archived',
        priority: 'Neutral',
        parentId: 'parent_1',
        dueTime: 50,
      },
      {
        _id: 'grandchild',
        ownerId: 'user_1',
        teamId: 'team_a',
        status: 'active',
        title: 'Grandchild',
        priority: 'Neutral',
        parentId: 'child_later',
      },
      {
        _id: 'child_hidden',
        ownerId: 'user_2',
        teamId: 'team_b',
        status: 'active',
        title: 'Hidden',
        priority: 'Neutral',
        parentId: 'parent_1',
        dueTime: 10,
      },
    ])

    const result = await listChildrenForCurrentUserHandler(ctx as never, { baseTaskId: 'parent_1' })

    expect(map(result, (task) => task._id)).toEqual(['child_done', 'child_later'])
  })

  it('returns an empty list when the caller cannot read the parent', async () => {
    const ctx = ownerCtx([{ ...parentTask, teamId: 'team_b', ownerId: 'user_2' }])
    ctx._data.tasks.push({
      _id: 'child_1',
      ownerId: 'user_2',
      teamId: 'team_b',
      status: 'active',
      title: 'Child',
      priority: 'Neutral',
      parentId: 'parent_1',
    })

    const result = await listChildrenForCurrentUserHandler(ctx as never, { baseTaskId: 'parent_1' })

    expect(result).toEqual([])
  })
})
