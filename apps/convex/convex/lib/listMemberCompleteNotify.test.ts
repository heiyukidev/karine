// @vitest-environment edge-runtime
import { describe, expect, it, vi } from 'vitest'
import { compact, filter, get, map } from 'lodash'
import { teamAccessBackend } from './teamAccess.fixture.test'
import {
  LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR,
  LIST_MEMBER_COMPLETE_NOTIFY_COOLDOWN_MS,
  resolveListMemberCompleteRecipients,
  scheduleListMemberCompleteNotify,
  shouldSkipListMemberCompleteNotify,
} from './listMemberCompleteNotify'
import { internal } from '../_generated/api'
import type { MutationCtx } from '../_generated/server'

type TableRow = Record<string, unknown> & { _id: string }

/** A migrated List whose members are the users `links` name. */
const migratedTeam = async (links: Array<{ userId: string }>) =>
  await teamAccessBackend({ teams: { team_a: {} }, links: map(links, ({ userId }) => ({ userId, team: 'team_a' })) })

describe('resolveListMemberCompleteRecipients', () => {
  it('excludes the actor, includes other members and owner, unique', async () => {
    const actorUserId = 'actor_1'
    const ownerId = 'owner_1'
    const { t, teamId } = await migratedTeam([
      { userId: actorUserId },
      { userId: 'member_1' },
      { userId: 'member_1' },
      { userId: ownerId },
    ])

    const recipients = await t.run(
      async (ctx) =>
        await resolveListMemberCompleteRecipients(ctx, {
          teamId: teamId('team_a'),
          ownerId,
          actorUserId,
        }),
    )
    expect(map(recipients, 'userId').sort()).toEqual(['member_1', ownerId])
    expect(compact(map(recipients, 'userId'))).not.toContain(actorUserId)
  })

  it('is empty when the actor is the only member (including owner)', async () => {
    const actorUserId = 'solo_1'
    const { t, teamId } = await migratedTeam([{ userId: actorUserId }])

    const recipients = await t.run(
      async (ctx) =>
        await resolveListMemberCompleteRecipients(ctx, {
          teamId: teamId('team_a'),
          ownerId: actorUserId,
          actorUserId,
        }),
    )
    expect(recipients).toEqual([])
  })

  it('includes owner who is not a link member when they are not the actor', async () => {
    const { t, teamId } = await migratedTeam([{ userId: 'member_1' }])

    const recipients = await t.run(
      async (ctx) =>
        await resolveListMemberCompleteRecipients(ctx, {
          teamId: teamId('team_a'),
          ownerId: 'owner_1',
          actorUserId: 'member_1',
        }),
    )
    expect(map(recipients, 'userId').sort()).toEqual(['owner_1'])
  })

  it('notifies other members when the owner is the actor', async () => {
    const ownerId = 'owner_1'
    const { t, teamId } = await migratedTeam([{ userId: 'member_1' }, { userId: ownerId }])

    const recipients = await t.run(
      async (ctx) =>
        await resolveListMemberCompleteRecipients(ctx, {
          teamId: teamId('team_a'),
          ownerId,
          actorUserId: ownerId,
        }),
    )
    expect(map(recipients, 'userId')).toEqual(['member_1'])
    expect(get(filter(recipients, { userId: ownerId }), 'length', 0)).toBe(0)
  })
})

describe('shouldSkipListMemberCompleteNotify', () => {
  it('skips when actor is missing', () => {
    expect(shouldSkipListMemberCompleteNotify({ teamId: 'team_a', actorUserId: '' })).toBe(true)
  })

  it('skips when teamId is missing', () => {
    expect(shouldSkipListMemberCompleteNotify({ teamId: '', actorUserId: 'user_1' })).toBe(true)
  })

  it('does not skip a normal complete ping', () => {
    expect(shouldSkipListMemberCompleteNotify({ teamId: 'team_a', actorUserId: 'user_1' })).toBe(false)
  })
})

const cooldownCtx = () => {
  const rows: TableRow[] = []
  const runAfter = vi.fn(async () => undefined)
  const ctx = {
    scheduler: { runAfter },
    db: {
      query: () => ({
        withIndex: (_name: string, indexFn: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
          const constraints: Array<(row: TableRow) => boolean> = []
          const q = {
            eq: (field: string, value: unknown) => {
              constraints.push((row) => get(row, field) === value)
              return q
            },
            gte: (field: string, value: number) => {
              constraints.push((row) => (get(row, field) as number) >= value)
              return q
            },
          }
          indexFn(q as never)
          const hits = () => rows.filter((row) => constraints.every((c) => c(row)))
          return { unique: async () => hits()[0] ?? null, take: async (n: number) => hits().slice(0, n) }
        },
      }),
      insert: async (_table: string, doc: Record<string, unknown>) => {
        const _id = `cd_${rows.length}`
        rows.push({ ...doc, _id })
        return _id
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        const row = rows.find((r) => r._id === id)
        if (row) Object.assign(row, patch)
      },
    },
  } as unknown as MutationCtx
  return { ctx, runAfter }
}

const notifyArgs = (overrides: Partial<Parameters<typeof scheduleListMemberCompleteNotify>[1]> = {}) => ({
  teamId: 'team_a',
  ownerId: 'owner_1',
  actorUserId: 'actor_1',
  taskId: 'task_1',
  taskTitle: 'Gluciel',
  kind: 'complete' as const,
  ...overrides,
})

describe('scheduleListMemberCompleteNotify', () => {
  it('sends one notify per actor and task while the cooldown runs, however often the task is toggled', async () => {
    vi.useFakeTimers()
    try {
      const { ctx, runAfter } = cooldownCtx()
      for (let i = 0; i < 10; i += 1) {
        await scheduleListMemberCompleteNotify(ctx, notifyArgs({ kind: i % 2 === 0 ? 'complete' : 'uncomplete' }))
      }
      expect(runAfter).toHaveBeenCalledTimes(1)

      await scheduleListMemberCompleteNotify(ctx, notifyArgs({ taskId: 'task_2' }))
      await scheduleListMemberCompleteNotify(ctx, notifyArgs({ actorUserId: 'actor_2' }))
      expect(runAfter).toHaveBeenCalledTimes(3)

      vi.advanceTimersByTime(LIST_MEMBER_COMPLETE_NOTIFY_COOLDOWN_MS)
      await scheduleListMemberCompleteNotify(ctx, notifyArgs({ kind: 'uncomplete' }))
      expect(runAfter).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('caps one actor across many tasks, then frees up after an hour', async () => {
    vi.useFakeTimers()
    try {
      const { ctx, runAfter } = cooldownCtx()
      for (let i = 0; i < LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR + 5; i += 1) {
        await scheduleListMemberCompleteNotify(ctx, notifyArgs({ taskId: `task_${i}` }))
      }
      expect(runAfter).toHaveBeenCalledTimes(LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR)

      await scheduleListMemberCompleteNotify(ctx, notifyArgs({ actorUserId: 'actor_2', taskId: 'task_x' }))
      expect(runAfter).toHaveBeenCalledTimes(LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR + 1)

      vi.advanceTimersByTime(60 * 60 * 1000 + 1)
      await scheduleListMemberCompleteNotify(ctx, notifyArgs({ taskId: 'task_new' }))
      expect(runAfter).toHaveBeenCalledTimes(LIST_MEMBER_COMPLETE_NOTIFIES_PER_HOUR + 2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('schedules sendListMemberCompleteNotify via static internal ref (no dynamic import)', async () => {
    const { ctx, runAfter } = cooldownCtx()

    await scheduleListMemberCompleteNotify(ctx, {
      teamId: 'team_a',
      ownerId: 'owner_1',
      actorUserId: 'actor_1',
      taskId: 'task_1',
      taskTitle: 'Gluciel',
      kind: 'complete',
    })

    expect(runAfter).toHaveBeenCalledWith(0, internal.listMemberCompleteNotify.sendListMemberCompleteNotify, {
      teamId: 'team_a',
      ownerId: 'owner_1',
      actorUserId: 'actor_1',
      taskId: 'task_1',
      taskTitle: 'Gluciel',
      kind: 'complete',
    })
  })
})
