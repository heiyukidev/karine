import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { find } from 'lodash'
import * as productAnalytics from './lib/productAnalytics'
import { createMultiTableMockCtx } from './tasks.interactions.fixture.test'
import { LIST_ACTIVITY_GRANULARITY_MS } from './lib/listActivity'
import {
  archiveForUserInner,
  createForUserInner,
  markAsCompletedForUserInner,
  unarchiveForUserInner,
  uncompleteForUserInner,
  updateForUserInner,
} from './lib/taskWrite'

const START = Date.UTC(2026, 9, 1, 12, 0, 0)
const CREATED = Date.UTC(2026, 0, 1)

const house = () => {
  const ctx = createMultiTableMockCtx({
    users: [{ _id: 'user_1', clerkId: 'clerk_user_1' }],
    teams: [
      { _id: 'team_a', memberIds: ['user_1'], ownerIds: [], orgId: 'org_1', _creationTime: CREATED },
      { _id: 'team_b', memberIds: ['user_1'], ownerIds: [], orgId: 'org_1', _creationTime: CREATED },
    ],
    teamMemberLinks: [],
    tasks: [],
  }) as any
  const owner = ctx._data.users[0]
  const lastActivity = (teamId: string) => find(ctx._data.teams, { _id: teamId })?.lastActivityAt
  const later = (ms = LIST_ACTIVITY_GRANULARITY_MS) => {
    const at = Date.now() + ms
    vi.setSystemTime(at)
    return at
  }
  const createTask = async () =>
    (await createForUserInner(ctx, owner, { title: 'Water the plants', teamId: 'team_a' }))!._id as string
  return { ctx, owner, lastActivity, later, createTask }
}

describe('List last activity stamped by Task write', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(START)
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('create stamps the List the Task lands on', async () => {
    const { lastActivity, createTask } = house()
    await createTask()
    expect(lastActivity('team_a')).toBe(START)
    expect(lastActivity('team_b')).toBeUndefined()
  })

  it('edit stamps the List', async () => {
    const { ctx, owner, lastActivity, later, createTask } = house()
    const taskId = await createTask()
    const at = later()
    await updateForUserInner(ctx, owner, { taskId, title: 'Water the ferns' })
    expect(lastActivity('team_a')).toBe(at)
  })

  it('complete and uncomplete stamp the List', async () => {
    const { ctx, owner, lastActivity, later, createTask } = house()
    const taskId = await createTask()
    const completedAt = later()
    await markAsCompletedForUserInner(ctx, owner, { taskId })
    expect(lastActivity('team_a')).toBe(completedAt)
    const uncompletedAt = later()
    await uncompleteForUserInner(ctx, owner, { taskId })
    expect(lastActivity('team_a')).toBe(uncompletedAt)
  })

  it('archive and unarchive stamp the List', async () => {
    const { ctx, owner, lastActivity, later, createTask } = house()
    const taskId = await createTask()
    const archivedAt = later()
    await archiveForUserInner(ctx, owner, { taskId })
    expect(find(ctx._data.tasks, { _id: taskId }).status).toBe('archived')
    expect(lastActivity('team_a')).toBe(archivedAt)
    const unarchivedAt = later()
    await unarchiveForUserInner(ctx, owner, { taskId })
    expect(lastActivity('team_a')).toBe(unarchivedAt)
  })

  it('a move between Lists stamps both Lists', async () => {
    const { ctx, owner, lastActivity, later, createTask } = house()
    const taskId = await createTask()
    const movedAt = later()
    await updateForUserInner(ctx, owner, { taskId, teamId: 'team_b' })
    expect(find(ctx._data.tasks, { _id: taskId }).teamId).toBe('team_b')
    expect(lastActivity('team_a')).toBe(movedAt)
    expect(lastActivity('team_b')).toBe(movedAt)
  })

  it('leaves a List stamped within the last minute alone', async () => {
    const { ctx, owner, lastActivity, later, createTask } = house()
    const taskId = await createTask()
    later(LIST_ACTIVITY_GRANULARITY_MS - 1)
    await updateForUserInner(ctx, owner, { taskId, title: 'Water the ferns' })
    expect(lastActivity('team_a')).toBe(START)
  })
})
