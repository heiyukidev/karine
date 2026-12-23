// @vitest-environment edge-runtime
import { convexTest } from 'convex-test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filter } from 'lodash'
import schema from './schema'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts'])

const ADA = 'ada'
const GRACE = 'grace'

const insertUser = (clerkId: string) => ({
  clerkId,
  firstName: clerkId,
  lastName: 'Test',
  email: `${clerkId}@example.com`,
  isActive: true,
  isBlocked: false,
  isEmailValid: true,
  isAgreeingToTermsOfService: true,
})

/**
 * Ada keeps an Inbox of her own and a List she shares with Grace. Scheduled functions stay queued
 * (fake timers) so each test runs only the file releases, not the rest of what a delete schedules.
 */
const setUp = async () => {
  const t = convexTest(schema, modules)
  const ids = await t.run(async (ctx) => {
    const adaId = await ctx.db.insert('users', insertUser(ADA))
    const graceId = await ctx.db.insert('users', insertUser(GRACE))
    const orgId = await ctx.db.insert('orgs', { name: 'Home', ownerIds: [adaId], isActive: true })
    const list = (name: string, memberIds: Id<'users'>[]) =>
      ctx.db.insert('teams', { name, orgId, ownerIds: [adaId], memberIds, isActive: true, isDeletable: true })
    const inboxId = await list('Inbox', [adaId])
    const sharedId = await list('Family', [adaId, graceId])
    for (const [userId, teamId] of [
      [adaId, inboxId],
      [adaId, sharedId],
      [graceId, sharedId],
    ] as const) {
      await ctx.db.insert('teamMemberLinks', { userId, teamId })
    }
    await ctx.db.insert('migrationFlags', { key: 'teamMemberLinksBackfill_v1', done: true })
    return { adaId, inboxId, sharedId }
  })
  const ada = t.withIdentity({ subject: ADA })
  const createTask = async (teamId: Id<'teams'>, extra: Record<string, unknown> = {}) =>
    (await ada.mutation(api.tasks.createForCurrentUser, { title: 'Scan', teamId, ...extra }))!._id as Id<'tasks'>
  const storeFile = () => t.run((ctx) => ctx.storage.store(new Blob(['file'], { type: 'image/png' })))
  /** Adds an attachment row on the Task, as an upload or a Series copy does. */
  const attach = (taskId: Id<'tasks'>, storageId: Id<'_storage'>) =>
    t.run(async (ctx) => {
      await ctx.db.insert('taskAttachments', {
        taskId,
        storageId,
        kind: 'image',
        contentType: 'image/png',
        fileName: 'scan.png',
        sizeBytes: 4,
        sortOrder: 0,
        createdAt: Date.now(),
      })
    })
  /** Sets the legacy image field without a mirroring attachment row, as Tasks written before attachments have. */
  const setLegacyImage = (taskId: Id<'tasks'>, storageId: Id<'_storage'>) =>
    t.run((ctx) => ctx.db.patch(taskId, { imageStorageId: storageId }))
  /** Runs the queued file releases, and only those. */
  const runReleases = async () => {
    const queued = await t.run(async (ctx) =>
      filter(
        await ctx.db.system.query('_scheduled_functions').collect(),
        (job) => job.state.kind === 'pending' && job.name.startsWith('attachmentStorage'),
      ),
    )
    for (const job of queued) {
      await t.mutation(internal.attachmentStorage.releaseIfUnreferenced, job.args[0])
    }
  }
  const fileExists = async (storageId: Id<'_storage'>) =>
    (await t.run((ctx) => ctx.db.system.get('_storage', storageId))) !== null
  return { t, ada, ...ids, createTask, storeFile, attach, setLegacyImage, runReleases, fileExists }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('deleting a Task releases every file it references', () => {
  it('releases its attachments and its legacy image, keeping a file another Task attaches', async () => {
    const { ada, inboxId, createTask, storeFile, attach, setLegacyImage, runReleases, fileExists } = await setUp()
    const taskId = await createTask(inboxId)
    const otherTaskId = await createTask(inboxId)
    const [attached, legacy, shared] = [await storeFile(), await storeFile(), await storeFile()]
    await attach(taskId, attached)
    await attach(taskId, shared)
    await setLegacyImage(taskId, legacy)
    await attach(otherTaskId, shared)

    await ada.mutation(api.tasks.deleteForCurrentUser, { taskId })
    await runReleases()

    expect(await fileExists(attached)).toBe(false)
    expect(await fileExists(legacy)).toBe(false)
    expect(await fileExists(shared)).toBe(true)
  })

  it('keeps a legacy image another Task still holds in its own legacy field', async () => {
    const { ada, inboxId, createTask, storeFile, setLegacyImage, runReleases, fileExists } = await setUp()
    const taskId = await createTask(inboxId)
    const otherTaskId = await createTask(inboxId)
    const legacy = await storeFile()
    await setLegacyImage(taskId, legacy)
    await setLegacyImage(otherTaskId, legacy)

    await ada.mutation(api.tasks.deleteForCurrentUser, { taskId })
    await runReleases()

    expect(await fileExists(legacy)).toBe(true)
  })

  it('releases the files of every member when a whole Series is deleted', async () => {
    const { t, ada, inboxId, createTask, storeFile, attach, setLegacyImage, runReleases, fileExists } = await setUp()
    const rootId = await createTask(inboxId, {
      dueTime: Date.UTC(2026, 10, 2, 9),
      recurrence: { rrule: 'FREQ=WEEKLY', timezone: 'UTC', isActive: true },
    })
    // A peeled occurrence: a member row that shares the root's files, as a Series copy does.
    const memberId = await t.run(async (ctx) => {
      const root = (await ctx.db.get(rootId))!
      const { _id, _creationTime, ...fields } = root
      return await ctx.db.insert('tasks', {
        ...fields,
        recurrence: { ...root.recurrence!, rootTaskId: String(rootId), previousTaskId: String(rootId) },
      })
    })
    const [attached, legacy] = [await storeFile(), await storeFile()]
    await attach(rootId, attached)
    await attach(memberId, attached)
    await setLegacyImage(rootId, legacy)
    await setLegacyImage(memberId, legacy)

    await ada.mutation(api.tasks.deleteForCurrentUser, { taskId: rootId })
    await runReleases()

    expect(await t.run((ctx) => ctx.db.get(memberId))).toBeNull()
    expect(await fileExists(attached)).toBe(false)
    expect(await fileExists(legacy)).toBe(false)
  })

  it('account deletion releases a deleted Task’s files and keeps those of a Task moved to a teammate', async () => {
    const { t, adaId, inboxId, sharedId, createTask, storeFile, attach, setLegacyImage, runReleases, fileExists } =
      await setUp()
    const inboxTaskId = await createTask(inboxId)
    const sharedTaskId = await createTask(sharedId)
    const [attached, legacy, kept] = [await storeFile(), await storeFile(), await storeFile()]
    await attach(inboxTaskId, attached)
    await setLegacyImage(inboxTaskId, legacy)
    await attach(inboxTaskId, kept)
    await attach(sharedTaskId, kept)

    // The first step of the chain: Ada's own Tasks.
    await t.mutation(internal.accountDeletion.runStep, { userId: adaId })
    await runReleases()

    expect(await t.run((ctx) => ctx.db.get(inboxTaskId))).toBeNull()
    expect(await fileExists(attached)).toBe(false)
    expect(await fileExists(legacy)).toBe(false)
    expect(await fileExists(kept)).toBe(true)
  })
})
