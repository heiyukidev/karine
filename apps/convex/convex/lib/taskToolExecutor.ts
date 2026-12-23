import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import type { ActionCtx } from '../_generated/server'
import {
  compact,
  every,
  filter,
  get,
  includes,
  isEmpty,
  isUndefined,
  map,
  omitBy,
  pick,
  trim,
  uniq,
  values,
} from 'lodash'
import { DateTime } from 'luxon'
import { v } from 'convex/values'
import { validate } from 'convex-helpers/validators'
import {
  MISSED_HABIT_TARGET_DECISION,
  REVIEW_DECISION,
  REVIEW_DECISIONS_BY_KIND,
  REVIEW_KIND,
  STALE_LIST_DECISION,
  parseCatchUpDecision,
  parseMissedHabitTargetDecision,
  parseReviewDecision,
  parseReviewKind,
  parseStaleListDecision,
  reviewKindOffersDecision,
  type ReviewKind,
} from '@karine/types/catch-up'
import { occurrenceWriteArgs } from '@karine/types/series'
import { BULK_TASK_WRITE_LIMIT } from './taskToolCatalog'
import { parseTaskToolArgs, type TaskToolArgs, type TaskToolName } from './taskToolArgs'
import { createForUserArgs, updateForUserArgs } from './taskWriteValidators'
import { taskScopeRefusal, teamScopeRefusal, toolScopeRefusalMessage, type ToolScope } from './toolScope'
import type { CalendarPeriodFreq } from '@karine/task-logic/habit'
import { HABIT_PERIOD_FREQS, habitPeriodRrule } from './habitLedger'
import {
  scopeReviewCardSummaries,
  scopeWeeklyReviewSummaries,
  type ReviewCardSummaryList,
  type WeeklyReviewSummaryList,
} from './reviewCardSummary'

export type TaskToolAuthContext = {
  userId: string
  teamIds: string[]
}

export type TaskToolRunCtx = Pick<ActionCtx, 'runQuery' | 'runMutation'>

export type ExecuteTaskToolOptions = {
  defaultListStatusActive?: boolean
  scopedTeamId?: string
  /** Reads (`list_tasks`, `get_task`) span every team in `auth.teamIds` instead of `scopedTeamId`; writes stay scoped. */
  orgWideReads?: boolean
  /** Writes may target any team in `auth.teamIds` instead of `scopedTeamId` when `teamId` is provided or inferred from the task. */
  orgWideWrites?: boolean
  /** Caller's IANA zone; recurring-expansion window on list, and Capture NLP due/recurrence on create. */
  timeZone?: string
}

const HOUR_MS = 3_600_000

/** A local end-of-day is at most 24h ahead; 48h leaves clock skew room while excluding multi-day asks. */
const TODAY_SHAPED_MAX_LOOKAHEAD_MS = 48 * HOUR_MS

/** Without a usable zone, 36h spans both 23h and 25h DST days from the local end of day. */
const TODAY_WINDOW_FALLBACK_LOOKBACK_MS = 36 * HOUR_MS

/**
 * A Today ask arrives as `beforeDueDate` = the user's local end of day with no `afterDueDate`, so recurring
 * expansion would otherwise start at the *server's* start of day and drop local-day occurrences for users whose
 * day is offset from UTC. This returns an expansion-window start covering the user's local day; it never filters
 * persisted tasks. Multi-day asks ("due before Friday") keep the server default so their window is not shrunk.
 */
export const virtualWindowStartForDueFilter = (params: {
  orgWideReads: boolean
  afterDueDate?: number
  beforeDueDate?: number
  timeZone?: string
  nowMs?: number
}): number | undefined => {
  const { orgWideReads, afterDueDate, beforeDueDate } = params
  if (!orgWideReads || afterDueDate !== undefined || typeof beforeDueDate !== 'number') {
    return undefined
  }
  const nowMs = params.nowMs ?? Date.now()
  const isTodayShaped = beforeDueDate > nowMs && beforeDueDate - nowMs <= TODAY_SHAPED_MAX_LOOKAHEAD_MS
  if (!isTodayShaped) {
    return undefined
  }
  const zone = trim(params.timeZone ?? '')
  if (zone !== '') {
    // Calendar day containing the last instant before the boundary, so DST-shortened days stay exact.
    const localDayStart = DateTime.fromMillis(beforeDueDate - 1, { zone }).startOf('day')
    if (localDayStart.isValid) {
      return localDayStart.toMillis()
    }
  }
  return beforeDueDate - TODAY_WINDOW_FALLBACK_LOOKBACK_MS
}

/** Convex wraps a nested write's error as "... Uncaught Error: <message>\n at ..."; keep the message. */
const reviewRefusalMessage = (error: unknown, fallback = 'Review Decision refused'): string => {
  const data = get(error, 'data')
  if (typeof data === 'string' && data !== '') return data
  const raw = error instanceof Error ? error.message : ''
  const uncaught = /Uncaught (?:Convex)?Error: ([^\n]+)/.exec(raw)
  if (uncaught) return trim(uncaught[1])
  return raw !== '' ? raw : fallback
}

/** A Missed Habit targets card: keep, lowerTarget (with target) or end, through the Habit writes. */
const applyMissedHabitTargetDecisionTool = async (
  ctx: TaskToolRunCtx,
  auth: TaskToolAuthContext,
  params: { orgId: string; kind: ReviewKind; habitId: string; rawArgs: Record<string, unknown> },
): Promise<{ ok: true; data: unknown } | { ok: false; message: string }> => {
  if (params.kind !== REVIEW_KIND.weeklyReview) {
    return { ok: false, message: 'A Habit card is in the Weekly review only, never in startTheDay or closeOut' }
  }
  const decision = parseMissedHabitTargetDecision(params.rawArgs.decision)
  if (!decision) {
    return {
      ok: false,
      message: `A Missed Habit targets card takes ${values(MISSED_HABIT_TARGET_DECISION).join(', ')}`,
    }
  }
  const target = params.rawArgs.target
  if (decision === MISSED_HABIT_TARGET_DECISION.lowerTarget && typeof target !== 'number') {
    return { ok: false, message: 'target (a whole number below the current target) is required for lowerTarget' }
  }
  try {
    const data = await ctx.runMutation(internal.review.applyMissedHabitTargetDecisionForUser, {
      userId: auth.userId as Id<'users'>,
      orgId: params.orgId,
      habitId: params.habitId as Id<'habits'>,
      decision,
      ...(decision === MISSED_HABIT_TARGET_DECISION.lowerTarget ? { target: target as number } : {}),
    })
    return { ok: true, data }
  } catch (error) {
    return { ok: false, message: reviewRefusalMessage(error) }
  }
}

const canAccessTeam = (auth: TaskToolAuthContext, teamId: string): boolean => includes(auth.teamIds, teamId)

const writeScopedTeamId = (options?: ExecuteTaskToolOptions): string | undefined =>
  options?.orgWideWrites === true ? undefined : options?.scopedTeamId

const assertRequestedTeamScope = (
  auth: TaskToolAuthContext,
  teamId: string,
  scopedTeamId?: string,
): { ok: true } | { ok: false; message: string } => {
  if (!canAccessTeam(auth, teamId)) {
    return { ok: false, message: 'Access denied for this team' }
  }
  if (scopedTeamId !== undefined && teamId !== scopedTeamId) {
    return { ok: false, message: 'Access denied for this team' }
  }
  return { ok: true }
}

type ToolResult = { ok: true; data: unknown } | { ok: false; message: string }

/** The Lists a write may reach, checked inside the write's own transaction. */
const writeScope = (auth: TaskToolAuthContext, options?: ExecuteTaskToolOptions): ToolScope =>
  omitBy({ teamIds: auth.teamIds, scopedTeamId: writeScopedTeamId(options) }, isUndefined) as ToolScope

/** The scope reads take: org-wide reads span every List of the User, else the turn's List. */
const readScope = (auth: TaskToolAuthContext, options?: ExecuteTaskToolOptions): ToolScope =>
  omitBy(
    { teamIds: auth.teamIds, scopedTeamId: options?.orgWideReads === true ? undefined : options?.scopedTeamId },
    isUndefined,
  ) as ToolScope

const refused = (message: string) => ({ ok: false as const, message })
const required = (field: string) => refused(`${field} is required`)

/** One write: its scope refusal comes back as the tool's answer; any other failure throws as before. */
const write = async (run: () => Promise<unknown>): Promise<ToolResult> => {
  try {
    return { ok: true, data: await run() }
  } catch (error) {
    const message = toolScopeRefusalMessage(error)
    if (message !== undefined) return refused(message)
    throw error
  }
}

/** A Series slot id (`base::slot`) splits into the Series Task and the slot a write lands on. */
const slotWriteArgs = (taskId: string): { taskId: string; occurrenceDueTime?: number } => {
  const { baseTaskId, slot } = occurrenceWriteArgs(taskId)
  return slot === undefined ? { taskId: baseTaskId } : { taskId: baseTaskId, occurrenceDueTime: slot }
}

const baseTaskId = (taskId: string): string => occurrenceWriteArgs(taskId).baseTaskId

const trimmed = (value: string | undefined): string => trim(value ?? '')

/** The caller's zone first (Capture NLP reads the turn's), then the one the tool was sent. */
const callerZone = (args: { timezone?: string }, options?: ExecuteTaskToolOptions): string =>
  trimmed(options?.timeZone) || trimmed(args.timezone)

type BulkTaskChange = { teamId?: string; addTagIds?: string[]; removeTagIds?: string[] }

const cleanIds = (ids: string[] | undefined): string[] => uniq(compact(map(ids ?? [], trim)))

/**
 * Checks a bulk write's args, then runs `tasks.bulkUpdateForUser`: one mutation, so a refused Task rolls back every
 * Task. A Series slot id names its Series, and the write lands where `update_task`'s would.
 */
const bulkUpdateTasks = async (
  ctx: TaskToolRunCtx,
  userId: Id<'users'>,
  requestedTaskIds: string[] | undefined,
  change: BulkTaskChange,
  scope: ToolScope,
): Promise<ToolResult> => {
  const taskIds = uniq(map(cleanIds(requestedTaskIds), baseTaskId))
  if (isEmpty(taskIds)) return required('taskIds')
  if (taskIds.length > BULK_TASK_WRITE_LIMIT) return refused(`At most ${BULK_TASK_WRITE_LIMIT} taskIds per call`)
  const teamId = trimmed(change.teamId)
  const addTagIds = cleanIds(change.addTagIds)
  const removeTagIds = cleanIds(change.removeTagIds)
  if (addTagIds.length > BULK_TASK_WRITE_LIMIT || removeTagIds.length > BULK_TASK_WRITE_LIMIT) {
    return refused(`At most ${BULK_TASK_WRITE_LIMIT} addTagIds and removeTagIds per call`)
  }
  if (teamId === '' && isEmpty(addTagIds) && isEmpty(removeTagIds)) {
    return refused('Nothing to change: pass teamId, addTagIds or removeTagIds')
  }
  // Only a Tag on a List the caller reaches may go on a Task, as `create_tag` and `update_tag` keep to.
  for (const tagId of addTagIds) {
    const tag = await ctx.runQuery(internal.tags.getById, { id: tagId })
    if (!tag) return refused(`Tag not found: ${tagId}`)
    const tagRefusal = teamScopeRefusal(scope, tag.teamId)
    if (tagRefusal !== undefined) return refused(`${tagRefusal} (tag ${tagId})`)
  }
  const taskChange = omitBy(
    {
      teamId: teamId !== '' ? teamId : undefined,
      addTagIds: isEmpty(addTagIds) ? undefined : addTagIds,
      removeTagIds: isEmpty(removeTagIds) ? undefined : removeTagIds,
    },
    isUndefined,
  )
  return write(() =>
    ctx.runMutation(internal.tasks.bulkUpdateForUser, {
      userId,
      taskIds,
      ...taskChange,
      taskWriteOrigin: 'mcp',
      scope,
    }),
  )
}

/** Tools whose args the catalog schema doesn't check here: the Review decision keeps its own refusals. */
const UNPARSED_TOOLS = new Set<string>(['apply_review_decision'])

export async function executeTaskTool(
  ctx: TaskToolRunCtx,
  auth: TaskToolAuthContext,
  name: string,
  rawArgs: Record<string, unknown>,
  options?: ExecuteTaskToolOptions,
): Promise<ToolResult> {
  // Every caller is Public MCP, so its writes carry that origin.
  const taskWriteOrigin = 'mcp' as const
  let parsedArgs: unknown = rawArgs
  if (!UNPARSED_TOOLS.has(name)) {
    const parsed = parseTaskToolArgs(name as TaskToolName, rawArgs)
    if (!parsed.ok) return parsed
    parsedArgs = parsed.args
  }
  const argsOf = <N extends TaskToolName>(_name: N): TaskToolArgs[N] => parsedArgs as TaskToolArgs[N]
  const userId = auth.userId as Id<'users'>
  const scope = writeScope(auth, options)

  switch (name) {
    case 'list_tasks': {
      const args = argsOf('list_tasks')
      const orgWideReads = options?.orgWideReads === true
      let listTeamIds: string[]
      if (orgWideReads && (args.teamId === undefined || args.teamId === '')) {
        listTeamIds = auth.teamIds
      } else {
        if (!args.teamId) return required('teamId')
        const teamRefusal = teamScopeRefusal(readScope(auth, options), args.teamId)
        if (teamRefusal !== undefined) return refused(teamRefusal)
        listTeamIds = [args.teamId]
      }
      const status = args.status ?? (options?.defaultListStatusActive ? 'active' : undefined)
      const tasks = await ctx.runQuery(
        internal.tasks.listForBackend,
        omitBy(
          {
            ownerId: auth.userId,
            teamIds: listTeamIds,
            status,
            priorities: args.priority !== undefined ? [args.priority] : undefined,
            afterDueDate: args.afterDueDate,
            beforeDueDate: args.beforeDueDate,
            title: args.title,
            virtualWindowStart: virtualWindowStartForDueFilter({
              orgWideReads,
              afterDueDate: args.afterDueDate,
              beforeDueDate: args.beforeDueDate,
              timeZone: options?.timeZone,
            }),
          },
          isUndefined,
        ) as { ownerId: string; teamIds: string[] },
      )
      const wanted = args.tagIds ?? []
      if (isEmpty(wanted)) return { ok: true, data: tasks }
      return { ok: true, data: filter(tasks, (t) => every(wanted, (tid) => includes(t.tagIds ?? [], tid))) }
    }
    case 'get_task': {
      const { taskId } = argsOf('get_task')
      if (!taskId) return required('taskId')
      const { slot } = occurrenceWriteArgs(taskId)
      const task = await ctx.runQuery(internal.tasks.getByIdAdmin, { taskId: baseTaskId(taskId) })
      if (!task) return refused('Task not found')
      const taskRefusal = taskScopeRefusal(readScope(auth, options), task.teamId)
      if (taskRefusal !== undefined) return refused(taskRefusal)
      return { ok: true, data: { ...task, ...(slot !== undefined ? { occurrenceDueTime: slot } : {}) } }
    }
    case 'create_task': {
      const args = argsOf('create_task')
      if (!args.title) return required('title')
      if (!args.teamId) return required('teamId')
      // A new Recurrence starts active: Pause has its own tool, so the schema doesn't offer isActive.
      if (args.recurrence?.isActive === false) {
        return refused('A new Recurrence starts active. Create the task, then call pause_series')
      }
      const timezone = callerZone(args, options)
      const createArgs = omitBy(
        {
          userId: auth.userId,
          title: args.title,
          teamId: args.teamId,
          description: args.description,
          tagIds: args.tagIds,
          priority: args.priority,
          dueTime: args.dueTime,
          timezone: timezone !== '' ? timezone : undefined,
          recurrence: args.recurrence ? { ...args.recurrence, isActive: true } : undefined,
          attachmentStorageIds: args.attachmentStorageIds,
          taskWriteOrigin,
        },
        isUndefined,
      )
      if (!validate(v.object(createForUserArgs), createArgs)) return refused('Invalid create_task arguments')
      return write(() => ctx.runMutation(internal.tasks.createForUser, { ...createArgs, scope }))
    }
    case 'update_task': {
      const { taskId, teamId, ...fields } = argsOf('update_task')
      if (!taskId) return required('taskId')
      const moveTeamId = trimmed(teamId)
      const updateArgs = omitBy(
        {
          ...pick(fields, [
            'title',
            'description',
            'priority',
            'status',
            'tagIds',
            'dueTime',
            'endTime',
            'recurrence',
            'updateAllNext',
          ]),
          teamId: moveTeamId !== '' ? moveTeamId : undefined,
        },
        isUndefined,
      )
      if (isEmpty(updateArgs)) return refused('No fields to update')
      const mutationArgs = { userId: auth.userId, ...slotWriteArgs(taskId), ...updateArgs, taskWriteOrigin }
      if (!validate(v.object(updateForUserArgs), mutationArgs)) return refused('Invalid update_task arguments')
      return write(() => ctx.runMutation(internal.tasks.updateForUser, { ...mutationArgs, scope }))
    }
    case 'move_tasks': {
      const { taskIds, teamId } = argsOf('move_tasks')
      if (trimmed(teamId) === '') return required('teamId')
      return bulkUpdateTasks(ctx, userId, taskIds, { teamId }, scope)
    }
    case 'update_tasks': {
      const { taskIds, ...change } = argsOf('update_tasks')
      return bulkUpdateTasks(ctx, userId, taskIds, change, scope)
    }
    case 'complete_task': {
      const taskId = trimmed(argsOf('complete_task').taskId)
      if (taskId === '') return required('taskId')
      return write(() =>
        ctx.runMutation(internal.tasks.markAsCompletedForUser, { userId, ...slotWriteArgs(taskId), scope }),
      )
    }
    case 'delete_task': {
      const { taskId } = argsOf('delete_task')
      if (!taskId) return required('taskId')
      return write(() => ctx.runMutation(internal.tasks.archiveForUser, { userId, ...slotWriteArgs(taskId), scope }))
    }
    case 'uncomplete_task': {
      const { taskId } = argsOf('uncomplete_task')
      if (!taskId) return required('taskId')
      return write(() => ctx.runMutation(internal.tasks.uncompleteForUser, { userId, ...slotWriteArgs(taskId), scope }))
    }
    case 'skip_occurrence': {
      const { taskId } = argsOf('skip_occurrence')
      if (!taskId) return required('taskId')
      return write(() =>
        ctx.runMutation(internal.tasks.skipOccurrenceForUser, { userId, ...slotWriteArgs(taskId), scope }),
      )
    }
    case 'unarchive_task': {
      const { taskId } = argsOf('unarchive_task')
      if (!taskId) return required('taskId')
      return write(() =>
        ctx.runMutation(internal.tasks.unarchiveForUser, { userId, taskId: baseTaskId(taskId), scope }),
      )
    }
    case 'hard_delete_task': {
      const { taskId } = argsOf('hard_delete_task')
      if (!taskId) return required('taskId')
      return write(() => ctx.runMutation(internal.tasks.deleteForUser, { userId, ...slotWriteArgs(taskId), scope }))
    }
    case 'pause_series': {
      const { taskId } = argsOf('pause_series')
      if (!taskId) return required('taskId')
      return write(() =>
        ctx.runMutation(internal.tasks.pauseSeriesForUser, { userId, taskId: baseTaskId(taskId), scope }),
      )
    }
    case 'reenable_series': {
      const { taskId } = argsOf('reenable_series')
      if (!taskId) return required('taskId')
      return write(() =>
        ctx.runMutation(internal.tasks.reenableSeriesForUser, { userId, taskId: baseTaskId(taskId), scope }),
      )
    }
    case 'list_habits': {
      const orgId = trimmed(argsOf('list_habits').orgId)
      if (orgId === '') return required('orgId')
      const habits = await ctx.runQuery(internal.habitLedger.listForUser, { userId, orgId: orgId as Id<'orgs'> })
      return { ok: true, data: { habits } }
    }
    case 'edit_habit': {
      const { habitId: rawHabitId, title, target, period, interval: rawInterval } = argsOf('edit_habit')
      const habitId = trimmed(rawHabitId)
      if (habitId === '') return required('habitId')
      if (title !== undefined && trim(title) === '') return refused('title must not be empty')
      if (target !== undefined && (!Number.isInteger(target) || target < 1)) {
        return refused('target must be a whole number of at least 1')
      }
      if (period !== undefined && !includes(HABIT_PERIOD_FREQS, period)) {
        return refused(`period must be one of ${HABIT_PERIOD_FREQS.join(', ')}`)
      }
      if (period === undefined && rawInterval !== undefined) {
        return refused('interval needs period: pass both to change the period')
      }
      const interval = rawInterval ?? 1
      if (!Number.isInteger(interval) || interval < 1) return refused('interval must be a whole number of at least 1')
      if (title === undefined && target === undefined && period === undefined) {
        return refused('Pass at least one of title, target or period')
      }
      try {
        await ctx.runMutation(internal.habitLedger.editForUser, {
          userId,
          habitId: habitId as Id<'habits'>,
          ...omitBy({ title, target }, isUndefined),
          ...(period !== undefined
            ? { rrule: habitPeriodRrule({ freq: period as CalendarPeriodFreq, interval }) }
            : {}),
        })
      } catch (error) {
        return refused(reviewRefusalMessage(error, 'Habit edit refused'))
      }
      return { ok: true, data: { habitId } }
    }
    case 'list_review_cards': {
      const args = argsOf('list_review_cards')
      const orgId = trimmed(args.orgId)
      if (orgId === '') return required('orgId')
      const kind = parseReviewKind(args.kind)
      if (!kind) return refused(`kind must be one of ${values(REVIEW_KIND).join(', ')}`)
      const timezone = trimmed(args.timezone)
      if (timezone === '') return required('timezone')
      const scopedTaskIds = args.taskIds ?? []
      if (kind === REVIEW_KIND.weeklyReview) {
        const weekly = (await ctx.runQuery(internal.review.listWeeklyReviewCardSummariesForUser, {
          userId,
          orgId,
        })) as WeeklyReviewSummaryList
        const scopedWeekly = isEmpty(scopedTaskIds) ? weekly : scopeWeeklyReviewSummaries(weekly, scopedTaskIds)
        return { ok: true, data: { ...scopedWeekly, available: true } }
      }
      const summaries = (await ctx.runQuery(internal.review.listReviewCardSummariesForUser, {
        userId,
        orgId,
        timezone,
        kind,
      })) as ReviewCardSummaryList
      const scoped = isEmpty(scopedTaskIds) ? summaries : scopeReviewCardSummaries(summaries, scopedTaskIds)
      return { ok: true, data: { ...scoped, available: true } }
    }
    case 'apply_catch_up_decision': {
      const args = argsOf('apply_catch_up_decision')
      const orgId = trimmed(args.orgId)
      if (orgId === '') return required('orgId')
      const decision = parseCatchUpDecision(args.decision)
      if (decision === undefined) return refused('decision must be one of do, delay, done, archive')
      if (!args.taskId) return required('taskId')
      const timezone = trimmed(args.timezone)
      if (timezone === '') return required('timezone')
      const taskId = args.taskId
      return write(() =>
        ctx.runMutation(internal.catchUp.applyCatchUpDecisionForUser, {
          userId,
          orgId,
          decision,
          taskId,
          timezone,
          scope,
        }),
      )
    }
    case 'apply_review_decision': {
      const orgId = typeof rawArgs.orgId === 'string' ? trim(rawArgs.orgId) : ''
      if (orgId === '') {
        return { ok: false, message: 'orgId is required' }
      }
      const kind = parseReviewKind(rawArgs.kind)
      if (!kind) {
        return { ok: false, message: `kind must be one of ${values(REVIEW_KIND).join(', ')}` }
      }
      const listId = typeof rawArgs.listId === 'string' ? trim(rawArgs.listId) : ''
      if (listId !== '') {
        // A Stale List card in the Weekly review: the card is a List, decided by listId.
        if (kind !== REVIEW_KIND.weeklyReview) {
          return { ok: false, message: 'listId is a Weekly review Stale List card; use kind weeklyReview' }
        }
        const listDecision = parseStaleListDecision(rawArgs.decision)
        if (!listDecision) {
          return {
            ok: false,
            message: `a Stale List card takes one of ${values(STALE_LIST_DECISION).join(', ')}`,
          }
        }
        const listScope = assertRequestedTeamScope(auth, listId, writeScopedTeamId(options))
        if (!listScope.ok) {
          return listScope
        }
        try {
          const decided = await ctx.runMutation(internal.review.applyStaleListDecisionForUser, {
            userId: auth.userId as Id<'users'>,
            orgId,
            listId,
            decision: listDecision,
          })
          return { ok: true, data: decided }
        } catch (error) {
          return { ok: false, message: reviewRefusalMessage(error) }
        }
      }
      const habitId = typeof rawArgs.habitId === 'string' ? trim(rawArgs.habitId) : ''
      if (habitId !== '') {
        return applyMissedHabitTargetDecisionTool(ctx, auth, { orgId, kind, habitId, rawArgs })
      }
      const decision = parseReviewDecision(rawArgs.decision)
      if (!decision) {
        return { ok: false, message: `decision must be one of ${values(REVIEW_DECISION).join(', ')}` }
      }
      if (!reviewKindOffersDecision(kind, decision)) {
        return {
          ok: false,
          message: `${kind} offers only ${REVIEW_DECISIONS_BY_KIND[kind].join(', ')}`,
        }
      }
      const taskId = rawArgs.taskId
      if (typeof taskId !== 'string' || !taskId) {
        return {
          ok: false,
          message: 'taskId (or listId for a Stale List card, habitId for a Missed Habit targets card) is required',
        }
      }
      const timezone = typeof rawArgs.timezone === 'string' ? trim(rawArgs.timezone) : ''
      if (timezone === '') {
        return { ok: false, message: 'timezone is required' }
      }
      const date = typeof rawArgs.date === 'string' ? trim(rawArgs.date) : ''
      if (decision === REVIEW_DECISION.pickDate && date === '') {
        return { ok: false, message: 'date (YYYY-MM-DD) is required for pickDate' }
      }
      try {
        const updated = await ctx.runMutation(internal.review.applyReviewDecisionForUser, {
          userId: auth.userId as Id<'users'>,
          orgId,
          kind,
          decision,
          taskId,
          timezone,
          ...(date !== '' ? { date } : {}),
          scope,
        })
        return { ok: true, data: updated }
      } catch (error) {
        // Out of scope, lost access or a card already decided elsewhere is a refusal the caller reads, not a crash.
        return { ok: false, message: toolScopeRefusalMessage(error) ?? reviewRefusalMessage(error) }
      }
    }
    case 'list_tags': {
      const { teamId } = argsOf('list_tags')
      if (!teamId) return required('teamId')
      const teamRefusal = teamScopeRefusal(scope, teamId)
      if (teamRefusal !== undefined) return refused(teamRefusal)
      return { ok: true, data: await ctx.runQuery(internal.tags.listByOwnerOrTeam, { teamId }) }
    }
    case 'create_tag': {
      const { title, teamId, color } = argsOf('create_tag')
      if (!title) return required('title')
      if (!teamId) return required('teamId')
      return write(() =>
        ctx.runMutation(internal.tags.createForUser, {
          userId: auth.userId,
          teamId,
          title,
          color: color ?? '#808080',
          scope,
        }),
      )
    }
    case 'list_teams': {
      const orgId = trimmed(argsOf('list_teams').orgId)
      const teams = await Promise.all(map(auth.teamIds, (id) => ctx.runQuery(internal.teams.getById, { id })))
      const active = filter(compact(teams), (t) => t.isActive === true)
      return { ok: true, data: orgId === '' ? active : filter(active, (t) => t.orgId === orgId) }
    }
    case 'share_task':
    case 'unshare_task': {
      const { taskId, contactId } = argsOf('share_task')
      if (!taskId) return required('taskId')
      if (!contactId) return required('contactId')
      const shareArgs = { userId, taskId: baseTaskId(taskId), contactId: contactId as Id<'contacts'>, scope }
      return write(() =>
        name === 'share_task'
          ? ctx.runMutation(internal.taskSharing.shareToContactForUser, shareArgs)
          : ctx.runMutation(internal.taskSharing.unshareFromContactForUser, shareArgs),
      )
    }
    case 'place_task': {
      const { taskId, teamId } = argsOf('place_task')
      if (!taskId) return required('taskId')
      if (!teamId) return required('teamId')
      return write(() =>
        ctx.runMutation(internal.taskSharing.placeMembershipForUser, {
          userId,
          taskId: baseTaskId(taskId),
          teamId,
          scope,
        }),
      )
    }
    case 'toggle_my_done': {
      const { taskId, myDone } = argsOf('toggle_my_done')
      if (!taskId) return required('taskId')
      if (myDone === undefined) return required('myDone')
      return write(() =>
        ctx.runMutation(internal.taskSharing.toggleMyDoneForUser, {
          userId,
          taskId: baseTaskId(taskId),
          myDone,
          scope,
        }),
      )
    }
    case 'add_task_attachments': {
      const { taskId, storageIds } = argsOf('add_task_attachments')
      if (!taskId) return required('taskId')
      if (storageIds === undefined) return required('storageIds')
      return write(() =>
        ctx.runMutation(internal.tasks.addAttachmentsForUser, {
          userId,
          taskId: baseTaskId(taskId),
          storageIds: storageIds as Id<'_storage'>[],
          scope,
        }),
      )
    }
    case 'remove_task_attachment': {
      const { taskId, attachmentId } = argsOf('remove_task_attachment')
      if (!taskId) return required('taskId')
      if (!attachmentId) return required('attachmentId')
      return write(() =>
        ctx.runMutation(internal.tasks.removeAttachmentForUser, {
          userId,
          taskId: baseTaskId(taskId),
          attachmentId: attachmentId as Id<'taskAttachments'>,
          scope,
        }),
      )
    }
    case 'update_tag': {
      const { tagId, ...fields } = argsOf('update_tag')
      if (!tagId) return required('tagId')
      const tagPatch = omitBy(pick(fields, ['title', 'color', 'status']), isUndefined)
      if (isEmpty(tagPatch)) return refused('No fields to update')
      return write(() => ctx.runMutation(internal.tags.updateForUser, { userId, tagId, ...tagPatch, scope }))
    }
    case 'archive_tag':
    case 'delete_tag': {
      const { tagId } = argsOf('archive_tag')
      if (!tagId) return required('tagId')
      return write(() =>
        name === 'archive_tag'
          ? ctx.runMutation(internal.tags.archiveForUser, { userId, tagId, scope })
          : ctx.runMutation(internal.tags.deleteForUser, { userId, tagId, scope }),
      )
    }
    case 'update_team': {
      const args = argsOf('update_team')
      if (!args.teamId) return required('teamId')
      const teamName = trimmed(args.name)
      if (teamName === '') return required('name')
      const teamId = args.teamId
      return write(() => ctx.runMutation(internal.teams.renameForUser, { userId, teamId, name: teamName, scope }))
    }
    case 'archive_team':
    case 'unarchive_team':
    case 'delete_team': {
      const { teamId } = argsOf('archive_team')
      if (!teamId) return required('teamId')
      const teamArgs = { userId, teamId, scope }
      return write(() =>
        name === 'archive_team'
          ? ctx.runMutation(internal.teams.archiveForUser, teamArgs)
          : name === 'unarchive_team'
            ? ctx.runMutation(internal.teams.unarchiveForUser, teamArgs)
            : ctx.runMutation(internal.teams.deleteForUser, teamArgs),
      )
    }
    case 'create_team': {
      const args = argsOf('create_team')
      const teamName = trimmed(args.name)
      if (teamName === '') return required('name')
      const orgId = trimmed(args.orgId)
      if (orgId === '') return required('orgId')
      return { ok: true, data: await ctx.runMutation(internal.teams.createForMcp, { userId, orgId, name: teamName }) }
    }
    default:
      return { ok: false, message: `Unknown tool: ${name}` }
  }
}
