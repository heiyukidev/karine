import { compact, findIndex, first, includes, map, without } from 'lodash'
import { PushNotifications } from '@convex-dev/expo-push-notifications'

import { components, internal } from '../_generated/api'
import type { Doc, Id, TableNames } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { scheduleAttachmentStorageRelease } from './attachmentStorageRelease'
import { deleteTaskWithAttachments } from './taskAttachments'
import { loadTeamsForUserId, removeTeamMemberLinksForTeam, replaceTeamMemberLinksForTeam } from './teamMemberLinks'
import { getDocById } from './getDocById'

/**
 * Account deletion (ADR-0015): an ordered list of steps, each run one bounded batch
 * per transaction by `accountDeletion.runStep`, which reschedules itself. A step
 * answers `more` while rows are left, so the same step runs again, and `done` to
 * move on. The `users` row goes last, after every step reported `done`.
 */

export const ACCOUNT_DELETION_BATCH = 100
/** Tasks touch several tables each (attachments, shares, reminders), so they go in smaller batches. */
export const ACCOUNT_DELETION_TASK_BATCH = 25

export const POSTHOG_PERSON_DELETE_DELAY_MS = 5 * 60_000

export type StepOutcome = 'more' | 'done'

type Step = {
  name: string
  run: (ctx: MutationCtx, userId: Id<'users'>) => Promise<StepOutcome>
}

const outcomeFor = (count: number, limit: number): StepOutcome => (count < limit ? 'done' : 'more')

const deleteAll = async (ctx: MutationCtx, rows: Array<{ _id: Id<TableNames> }>) => {
  for (const row of rows) {
    await ctx.db.delete(row._id)
  }
}

const getTeam = async (ctx: MutationCtx, teamId: string): Promise<Doc<'teams'> | null> => {
  try {
    return (await getDocById(ctx, 'teams', teamId)) ?? null
  } catch {
    return null
  }
}

/** Who takes over the user's place in a List: another owner, else another member. */
export const teamSuccessor = (team: Doc<'teams'>, userId: string): string | null =>
  first(without(team.ownerIds, userId)) ?? first(without(team.memberIds, userId)) ?? null

/** Deletes a Task with its attachments and every row that only exists for it. */
export const deleteTaskForAccountDeletion = async (ctx: MutationCtx, task: Doc<'tasks'>) => {
  const taskId = task._id
  await deleteAll(
    ctx,
    await ctx.db
      .query('taskMemberships')
      .withIndex('by_taskId', (q) => q.eq('taskId', taskId))
      .collect(),
  )
  await deleteAll(
    ctx,
    await ctx.db
      .query('taskShareHistory')
      .withIndex('by_taskId', (q) => q.eq('taskId', taskId))
      .collect(),
  )
  await deleteAll(
    ctx,
    await ctx.db
      .query('reminders')
      .withIndex('by_owner_taskId', (q) => q.eq('owner.taskId', taskId))
      .collect(),
  )
  await deleteAll(
    ctx,
    await ctx.db
      .query('habitLinks')
      .withIndex('by_taskId_and_habitId', (q) => q.eq('taskId', taskId))
      .collect(),
  )
  await deleteAll(
    ctx,
    await ctx.db
      .query('seriesPeels')
      .withIndex('by_rootTaskId', (q) => q.eq('rootTaskId', String(taskId)))
      .collect(),
  )
  await deleteTaskWithAttachments(ctx, taskId)
}

/** A Task or Tag in a List someone else keeps moves to that List's successor; otherwise it is deleted. */
const ownedTasks: Step = {
  name: 'ownedTasks',
  run: async (ctx, userId) => {
    const tasks = await ctx.db
      .query('tasks')
      .withIndex('by_ownerId', (q) => q.eq('ownerId', userId))
      .take(ACCOUNT_DELETION_TASK_BATCH)
    for (const task of tasks) {
      const team = await getTeam(ctx, task.teamId)
      const successor = team ? teamSuccessor(team, userId) : null
      if (successor) {
        await ctx.db.patch(task._id, { ownerId: successor, updatedAt: Date.now() })
      } else {
        await deleteTaskForAccountDeletion(ctx, task)
      }
    }
    return outcomeFor(tasks.length, ACCOUNT_DELETION_TASK_BATCH)
  },
}

const ownedTags: Step = {
  name: 'ownedTags',
  run: async (ctx, userId) => {
    const tags = await ctx.db
      .query('tags')
      .withIndex('by_ownerId', (q) => q.eq('ownerId', userId))
      .take(ACCOUNT_DELETION_BATCH)
    for (const tag of tags) {
      const team = await getTeam(ctx, tag.teamId)
      const successor = team ? teamSuccessor(team, userId) : null
      if (successor) {
        await ctx.db.patch(tag._id, { ownerId: successor })
      } else {
        await ctx.db.delete(tag._id)
      }
    }
    return outcomeFor(tags.length, ACCOUNT_DELETION_BATCH)
  },
}

/** One batch of what a solo List holds. `more` while anything is left. */
const deleteTeamContents = async (ctx: MutationCtx, team: Doc<'teams'>): Promise<StepOutcome> => {
  const teamId = team._id as string
  const tasks = await ctx.db
    .query('tasks')
    .withIndex('by_teamId', (q) => q.eq('teamId', teamId))
    .take(ACCOUNT_DELETION_TASK_BATCH)
  for (const task of tasks) {
    await deleteTaskForAccountDeletion(ctx, task)
  }
  if (tasks.length === ACCOUNT_DELETION_TASK_BATCH) {
    return 'more'
  }
  const batches = [
    () =>
      ctx.db
        .query('tags')
        .withIndex('by_teamId', (q) => q.eq('teamId', teamId))
        .take(ACCOUNT_DELETION_BATCH),
    () =>
      ctx.db
        .query('listShareGrants')
        .withIndex('by_teamId', (q) => q.eq('teamId', team._id))
        .take(ACCOUNT_DELETION_BATCH),
    () =>
      ctx.db
        .query('listShareHistory')
        .withIndex('by_teamId', (q) => q.eq('teamId', team._id))
        .take(ACCOUNT_DELETION_BATCH),
  ]
  for (const load of batches) {
    const rows = await load()
    await deleteAll(ctx, rows)
    if (rows.length === ACCOUNT_DELETION_BATCH) {
      return 'more'
    }
  }
  return 'done'
}

const leaveTeam = async (ctx: MutationCtx, team: Doc<'teams'>, userId: string, successor: string) => {
  const memberIds = without(team.memberIds, userId)
  const remainingOwners = without(team.ownerIds, userId)
  const ownerIds = remainingOwners.length > 0 ? remainingOwners : [successor]
  await ctx.db.patch(team._id, { memberIds, ownerIds })
  await replaceTeamMemberLinksForTeam(ctx, team._id, memberIds, ownerIds)
}

/** Deletes an org with no Lists left; otherwise drops the user from its owners, promoting a successor if none remain. */
const settleOrg = async (ctx: MutationCtx, orgId: string, userId: string) => {
  let org: Doc<'orgs'> | null = null
  try {
    org = (await getDocById(ctx, 'orgs', orgId)) ?? null
  } catch {
    org = null
  }
  if (!org) {
    return
  }
  const remainingTeam = await ctx.db
    .query('teams')
    .withIndex('by_orgId', (q) => q.eq('orgId', orgId))
    .first()
  if (!remainingTeam) {
    await deleteAll(
      ctx,
      await ctx.db
        .query('dashboards')
        .withIndex('by_orgId', (q) => q.eq('orgId', orgId))
        .collect(),
    )
    await ctx.db.delete(org._id)
    return
  }
  if (!includes(org.ownerIds, userId)) {
    return
  }
  const remainingOwners = without(org.ownerIds, userId)
  const successor = teamSuccessor(remainingTeam, userId)
  const ownerIds = remainingOwners.length > 0 ? remainingOwners : compact([successor])
  await ctx.db.patch(org._id, { ownerIds })
}

/** One List per run: leave it when others stay, else empty and delete it. Then settle its org. */
const teams: Step = {
  name: 'teams',
  run: async (ctx, userId) => {
    const [team] = await loadTeamsForUserId(ctx, userId)
    if (!team) {
      return 'done'
    }
    const successor = teamSuccessor(team, userId)
    if (successor) {
      await leaveTeam(ctx, team, userId, successor)
    } else {
      if ((await deleteTeamContents(ctx, team)) === 'more') {
        return 'more'
      }
      await removeTeamMemberLinksForTeam(ctx, team._id)
      await ctx.db.delete(team._id)
    }
    await settleOrg(ctx, team.orgId, userId)
    return 'more'
  },
}

const habits: Step = {
  name: 'habits',
  run: async (ctx, userId) => {
    const habit = await ctx.db
      .query('habits')
      .withIndex('by_ownerId_and_orgId', (q) => q.eq('ownerId', userId))
      .first()
    if (!habit) {
      return 'done'
    }
    const checks = await ctx.db
      .query('habitChecks')
      .withIndex('by_habitId_and_at', (q) => q.eq('habitId', habit._id))
      .take(ACCOUNT_DELETION_BATCH)
    await deleteAll(ctx, checks)
    if (checks.length === ACCOUNT_DELETION_BATCH) {
      return 'more'
    }
    await deleteAll(
      ctx,
      await ctx.db
        .query('habitLinks')
        .withIndex('by_habitId', (q) => q.eq('habitId', habit._id))
        .collect(),
    )
    await deleteAll(
      ctx,
      await ctx.db
        .query('reminders')
        .withIndex('by_owner_habitId', (q) => q.eq('owner.habitId', habit._id))
        .collect(),
    )
    await ctx.db.delete(habit._id)
    return 'more'
  },
}

/** A step that deletes every row of `table` whose leading index field is the user id. */
const deleteKeyedRows = (table: TableNames, index: string, field: string): Step => ({
  name: `${table}.${index}`,
  run: async (ctx, userId) => {
    // Table, index and field come from the list below; the generic query types cannot follow them.
    const rows = await (ctx.db.query(table) as any)
      .withIndex(index, (q: any) => q.eq(field, userId))
      .take(ACCOUNT_DELETION_BATCH)
    await deleteAll(ctx, rows)
    return outcomeFor(rows.length, ACCOUNT_DELETION_BATCH)
  },
})

/** A Contact someone else sent stays in their list; it only stops pointing at this user. */
const contactsReceived: Step = {
  name: 'contactsReceived',
  run: async (ctx, userId) => {
    const rows = await ctx.db
      .query('contacts')
      .withIndex('by_inviteeUserId', (q) => q.eq('inviteeUserId', userId))
      .take(ACCOUNT_DELETION_BATCH)
    for (const row of rows) {
      await ctx.db.patch(row._id, { inviteeUserId: undefined })
    }
    return outcomeFor(rows.length, ACCOUNT_DELETION_BATCH)
  },
}

/**
 * Uploads not yet attached to a Task. The registration goes now; the file goes too
 * unless an attachment (say, on a Task moved to a teammate) still uses it.
 */
const taskImageUploads: Step = {
  name: 'taskImageUploads',
  run: async (ctx, userId) => {
    const rows = await ctx.db
      .query('taskImageUploads')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(ACCOUNT_DELETION_BATCH)
    await deleteAll(ctx, rows)
    await scheduleAttachmentStorageRelease(ctx, map(rows, 'storageId'))
    return outcomeFor(rows.length, ACCOUNT_DELETION_BATCH)
  },
}

/**
 * One connected Google account per run: its Calendars' push channels are stopped and
 * its grant revoked with Google (`revokeGoogleAccess`, after this commits), then the
 * Calendars and the account row are deleted.
 */
const googleAccounts: Step = {
  name: 'googleAccounts',
  run: async (ctx, userId) => {
    const account = await ctx.db
      .query('googleAccounts')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .first()
    if (!account) {
      return 'done'
    }
    const calendars = await ctx.db
      .query('googleCalendars')
      .withIndex('by_googleAccountId', (q) => q.eq('googleAccountId', account._id))
      .collect()
    const channels = compact(
      map(calendars, (calendar) =>
        calendar.webhookChannelId && calendar.webhookResourceId
          ? { id: calendar.webhookChannelId, resourceId: calendar.webhookResourceId }
          : null,
      ),
    )
    await deleteAll(ctx, calendars)
    await ctx.db.delete(account._id)
    await ctx.scheduler.runAfter(0, internal.accountDeletion.revokeGoogleAccess, {
      refreshToken: account.refresh_token,
      email: account.accountEmail,
      channels,
    })
    return 'more'
  },
}

const pushTokens: Step = {
  name: 'pushTokens',
  run: async (ctx, userId) => {
    await new PushNotifications(components.pushNotifications).removeToken(ctx, { userId })
    return 'done'
  },
}

export const ACCOUNT_DELETION_STEPS: readonly Step[] = [
  ownedTasks,
  teams,
  ownedTags,
  habits,
  deleteKeyedRows('reminders', 'by_userId', 'userId'),
  deleteKeyedRows('apiKeys', 'by_userId', 'userId'),
  deleteKeyedRows('contacts', 'by_inviterUserId_inviteeEmailNormalized', 'inviterUserId'),
  contactsReceived,
  deleteKeyedRows('contactInviteRateLimits', 'by_inviterUserId', 'inviterUserId'),
  deleteKeyedRows('uploadRateLimits', 'by_userId', 'userId'),
  deleteKeyedRows('taskMemberships', 'by_userId', 'userId'),
  deleteKeyedRows('listShareGrants', 'by_userId', 'userId'),
  deleteKeyedRows('taskShareNotifyDebounces', 'by_ownerUserId_taskId', 'ownerUserId'),
  deleteKeyedRows('listMemberCompleteNotifyCooldowns', 'by_actorUserId_taskId', 'actorUserId'),
  deleteKeyedRows('dashboards', 'by_userId', 'userId'),
  deleteKeyedRows('activity', 'by_userId_and_at', 'userId'),
  deleteKeyedRows('mcpAgents', 'by_userId_and_clientId', 'userId'),
  taskImageUploads,
  googleAccounts,
  // Calendars whose account row is already gone.
  deleteKeyedRows('googleCalendars', 'by_userId', 'userId'),
  deleteKeyedRows('catchUpAttentionStates', 'by_userId', 'userId'),
  deleteKeyedRows('reviewCompletions', 'by_userId_and_kind', 'userId'),
  // Links to Lists already gone are invisible to `loadTeamsForUserId`; clear what is left.
  deleteKeyedRows('teamMemberLinks', 'by_userId', 'userId'),
  pushTokens,
]

/** The chain's last step, after every step above: the `users` row itself. */
export const ACCOUNT_DELETION_USER_ROW_STEP = 'userRow'

/**
 * Runs one batch of the step named `stepName` (the first step when absent). Returns the step to run next, or null once
 * the account is gone. Steps are named, not numbered, so a chain in flight when a deploy adds or removes steps resumes
 * at the same step; a name no longer in the list starts over from the first step, which is safe because every step
 * only deletes what is left.
 */
export const runAccountDeletionStep = async (
  ctx: MutationCtx,
  userId: Id<'users'>,
  stepName?: string,
): Promise<string | null> => {
  const user = await ctx.db.get(userId)
  if (!user) {
    return null
  }
  if (stepName !== ACCOUNT_DELETION_USER_ROW_STEP) {
    const index = Math.max(
      0,
      findIndex(ACCOUNT_DELETION_STEPS, (step) => step.name === stepName),
    )
    const current = ACCOUNT_DELETION_STEPS[index]!
    const outcome = await current.run(ctx, userId)
    if (outcome === 'more') return current.name
    return ACCOUNT_DELETION_STEPS[index + 1]?.name ?? ACCOUNT_DELETION_USER_ROW_STEP
  }
  await ctx.db.delete(userId)
  // Late, so server events captured while the chain ran are deleted with the person.
  await ctx.scheduler.runAfter(POSTHOG_PERSON_DELETE_DELAY_MS, internal.accountDeletion.deletePostHogPerson, {
    distinctId: userId,
    attempt: 1,
  })
  console.info('account deletion finished', { userId })
  return null
}

/**
 * Marks the account and schedules the first step. Returns false when deletion has
 * already started, so the settings path and the Clerk webhook can both call it.
 */
export const startAccountDeletion = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  { deleteClerkUser }: { deleteClerkUser: boolean },
): Promise<boolean> => {
  if (user.deletionRequestedAt !== undefined) {
    return false
  }
  await ctx.db.patch(user._id, { deletionRequestedAt: Date.now() })
  await ctx.scheduler.runAfter(0, internal.accountDeletion.runStep, { userId: user._id })
  if (deleteClerkUser) {
    await ctx.scheduler.runAfter(0, internal.accountDeletion.deleteClerkUser, { clerkId: user.clerkId })
  }
  console.info('account deletion started', { userId: user._id })
  return true
}
