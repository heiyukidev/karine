import { DateTime } from 'luxon'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Id } from '../_generated/dataModel'
import * as auth from './auth'
import * as productAnalytics from './productAnalytics'
import { createForUserInner } from './taskWrite'

const FIXTURE_TIMEZONE = 'Europe/Paris'
const FIXTURE_NOW = DateTime.fromObject(
  { year: 2026, month: 8, day: 5, hour: 12, minute: 0, second: 0 },
  { zone: FIXTURE_TIMEZONE },
).toMillis()

const user = { _id: 'user-1' } as { _id: Id<'users'> }

function midnight(year: number, month: number, day: number): number {
  return DateTime.fromObject({ year, month, day }, { zone: FIXTURE_TIMEZONE }).startOf('day').toMillis()
}

function tagsQueryMock(tags: Array<{ _id: string; title: string; status: string; teamId: string }>) {
  return vi.fn(() => ({
    withIndex: vi.fn(() => ({
      collect: vi.fn(async () => tags),
    })),
  }))
}

function createCtx(options?: {
  tags?: Array<{ _id: string; title: string; status: string; teamId: string }>
  insertedTaskId?: string
}) {
  const insertedTaskId = (options?.insertedTaskId ?? 'task-new') as Id<'tasks'>
  const insertedDocs: Array<{ table: string; doc: Record<string, unknown> }> = []
  const insert = vi.fn(async (table: string, doc: Record<string, unknown>) => {
    insertedDocs.push({ table, doc })
    return insertedTaskId
  })
  const ctx = {
    db: {
      query: tagsQueryMock(options?.tags ?? [{ _id: 'tag-work', title: 'Work', status: 'active', teamId: 'team-1' }]),
      insert,
      get: vi.fn(async (id: string) => (id === insertedTaskId ? { _id: insertedTaskId } : null)),
      patch: vi.fn(async () => undefined),
    },
    scheduler: { runAfter: vi.fn() },
  }
  return { ctx, insert, insertedDocs, insertedTaskId }
}

describe('createForUserInner Capture NLP', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('parses !high tomorrow from a raw MCP-like title into High and day-level due', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXTURE_NOW)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx()

    await createForUserInner(ctx as never, user as never, {
      title: 'Buy milk !high tomorrow',
      teamId: 'team-1',
      timezone: FIXTURE_TIMEZONE,
      taskWriteOrigin: 'mcp',
    })

    const taskDoc = insertedDocs.find((row) => row.table === 'tasks')?.doc
    expect(taskDoc).toMatchObject({
      title: 'Buy milk',
      priority: 'High',
      dueTime: midnight(2026, 8, 6),
    })
  })

  it('derives #tag from the raw title and merges explicit tagIds', async () => {
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx()

    await createForUserInner(ctx as never, user as never, {
      title: 'Buy milk #Work',
      teamId: 'team-1',
      tagIds: ['tag-view'],
      timezone: FIXTURE_TIMEZONE,
      taskWriteOrigin: 'mcp',
    })

    const taskDoc = insertedDocs.find((row) => row.table === 'tasks')?.doc
    expect(taskDoc).toMatchObject({
      title: 'Buy milk',
      tagIds: ['tag-view', 'tag-work'],
    })
  })

  it('skips Capture NLP when taskWriteOrigin is google_sync', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXTURE_NOW)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx()

    await createForUserInner(ctx as never, user as never, {
      title: 'Sync !high tomorrow #Work',
      teamId: 'team-1',
      timezone: FIXTURE_TIMEZONE,
      taskWriteOrigin: 'google_sync',
    })

    const taskDoc = insertedDocs.find((row) => row.table === 'tasks')?.doc
    expect(taskDoc).toMatchObject({
      title: 'Sync !high tomorrow #Work',
      priority: 'Neutral',
    })
    expect(taskDoc?.dueTime).toBeUndefined()
    expect(taskDoc?.tagIds).toBeUndefined()
  })

  it('lets explicit dueTime win over a due phrase in the title', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXTURE_NOW)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs } = createCtx()
    const explicitDue = midnight(2026, 9, 1)

    await createForUserInner(ctx as never, user as never, {
      title: 'Buy milk tomorrow',
      teamId: 'team-1',
      timezone: FIXTURE_TIMEZONE,
      dueTime: explicitDue,
      taskWriteOrigin: 'mcp',
    })

    const taskDoc = insertedDocs.find((row) => row.table === 'tasks')?.doc
    expect(taskDoc).toMatchObject({
      title: 'Buy milk',
      dueTime: explicitDue,
    })
  })

  it('skips due and recurrence phrases when timezone is omitted', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXTURE_NOW)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const { ctx, insert, insertedDocs } = createCtx()

    await createForUserInner(ctx as never, user as never, {
      title: 'Buy milk !high tomorrow every day',
      teamId: 'team-1',
      taskWriteOrigin: 'mcp',
    })

    const taskDoc = insertedDocs.find((row) => row.table === 'tasks')?.doc
    expect(taskDoc).toMatchObject({
      title: 'Buy milk tomorrow every day',
      priority: 'High',
    })
    expect(taskDoc?.dueTime).toBeUndefined()
    expect(insert).toHaveBeenCalled()
    expect(ctx.db.patch).not.toHaveBeenCalled()
  })

  it('attaches Recurrence from an every-day phrase and sets day-level due today', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(FIXTURE_NOW)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue(undefined)
    const { ctx, insertedDocs, insertedTaskId } = createCtx()

    await createForUserInner(ctx as never, user as never, {
      title: 'standup every day',
      teamId: 'team-1',
      timezone: FIXTURE_TIMEZONE,
      taskWriteOrigin: 'mcp',
    })

    const taskDoc = insertedDocs.find((row) => row.table === 'tasks')?.doc
    expect(taskDoc).toMatchObject({
      title: 'standup',
      dueTime: midnight(2026, 8, 5),
    })
    expect(ctx.db.patch).toHaveBeenCalledWith(
      insertedTaskId,
      expect.objectContaining({
        recurrence: expect.objectContaining({
          rrule: 'FREQ=DAILY',
          timezone: FIXTURE_TIMEZONE,
          isActive: true,
        }),
      }),
    )
  })
})
