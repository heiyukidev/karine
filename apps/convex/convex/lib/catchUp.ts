import { addLocalDays, atLocalTime, startOfLocalDay } from '@karine/datetime'
import { SERIES_KIND, occurrenceWriteArgs, seriesState } from '@karine/types/series'
import {
  CATCH_UP_DECISION,
  REVIEW_DATE_MOVE_DECISIONS,
  REVIEW_DECISION,
  REVIEW_KIND,
  REVIEW_NON_OWNER_DECISIONS,
  catchUpAttentionForTask,
  catchUpAttentionHiddenKey,
  parseCatchUpDecision,
  parseReviewDecision,
  parseReviewKind,
  reviewAttentionWriteFromDecision,
  reviewDecisionFromCatchUpDecision,
  reviewKindOffersDecision,
  reviewSeriesCardOffersDecision,
  resolveReviewTimes,
  type CatchUpAttentionReason,
  type CatchUpAttentionTarget,
  type CatchUpAttentionTargetKind,
  type CatchUpDecision,
  type ReviewDecision,
  type ReviewKind,
  type ReviewTime,
} from '@karine/types/catch-up'
import { isCollectionList } from '@karine/task-logic/list-kind'
import { reviewDateMovePatch } from '@karine/task-logic/review-season'
import { filter, get, includes, keyBy, map, sortBy, uniqBy } from 'lodash'
import { Info } from 'luxon'
import { ConvexError } from 'convex/values'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { getUserTeamIds } from './auth'
import { loadOrgVisibleTasks } from './orgVisibleTaskLoad'
import { scheduleDomainEvent } from './productAnalytics'
import { fromConvexTask, type ConvexTaskDoc } from './taskDoc'
import { loadSeries, normalizeRecurrence } from './series'
import { loadPlacedMembershipTaskIdSet } from './taskShareAuthz'
import { toggleMyDoneHandler } from './taskShare'
import {
  archiveForUserInner,
  markAsCompletedForUserInner,
  skipOccurrenceForUserInner,
  updateForUserInner,
} from './taskWrite'
import { expandCatchUpBacklogWithKarineSlots } from './virtualOccurrences'
import { getDocById } from './getDocById'
import { reviewCardRefusal } from './reviewCardRefusal'
import { assertTaskInScope, type ToolScope } from './toolScope'

export type CatchUpBacklogCard = ConvexTaskDoc & { teamName: string }

export type CatchUpBacklogList = {
  overdue: CatchUpBacklogCard[]
  dueToday: CatchUpBacklogCard[]
  overdueCount: number
  dueTodayCount: number
  excludedTeamIds: string[]
}

export type AssembleCatchUpBacklogInput = {
  tasks: ConvexTaskDoc[]
  membershipTaskIds: Set<string>
  viewerUserId: string
  nowMs: number
  startOfToday: number
  startOfTomorrow: number
  hiddenAttentionKeys: Set<string>
  teamById: Record<string, { name: string; kind?: string | null; isDeletable?: boolean }>
}

const emptyCatchUpBacklogList = (excludedTeamIds: string[] = []): CatchUpBacklogList => ({
  overdue: [],
  dueToday: [],
  overdueCount: 0,
  dueTodayCount: 0,
  excludedTeamIds,
})

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

const catchUpBaseFilter = (task: ConvexTaskDoc) => task.status === 'active'

export const catchUpTaskIsActionableByViewer = (
  task: { ownerId: string; _id?: string },
  viewerUserId: string,
  placedMembershipTaskIds: Set<string>,
): boolean => task.ownerId === viewerUserId || (task._id !== undefined && placedMembershipTaskIds.has(task._id))

export const filterCatchUpCardsByAttention = (tasks: ConvexTaskDoc[], hiddenKeySet: Set<string>): ConvexTaskDoc[] =>
  filter(tasks, (task) => !hiddenKeySet.has(get(catchUpAttentionForTask(fromConvexTask(task)), 'hiddenKey')))

export const hiddenKeysFromActiveAttentionRecords = (
  rows: ReadonlyArray<{
    attentionTargetKind: CatchUpAttentionTargetKind
    attentionTargetId: string
    expiresAt: number
  }>,
  nowMs: number,
): Set<string> =>
  new Set(
    map(
      filter(rows, (row) => row.expiresAt > nowMs),
      (row) =>
        catchUpAttentionHiddenKey({
          attentionTargetKind: row.attentionTargetKind,
          attentionTargetId: row.attentionTargetId,
        }),
    ),
  )

/**
 * Tomorrow at the user's Start the day time. Always on the next local day, so
 * {@link reviewHiddenAttentionKeys} can read "decided today" from the expiry.
 */
const computeCatchUpAttentionExpiresAtMs = ({
  nowMs,
  timezone,
  startTheDay,
}: {
  nowMs: number
  timezone: string
  startTheDay: ReviewTime
}): number => {
  const tz = assertValidCatchUpTimezone(timezone)
  return atLocalTime(addLocalDays(nowMs, 1, tz), tz, startTheDay)
}

export const enrichTasks = (tasks: ConvexTaskDoc[], teamById: Record<string, { name: string }>): CatchUpBacklogCard[] =>
  map(tasks, (task) => ({
    ...task,
    teamName: get(teamById, [String(task.teamId), 'name'], '') as string,
  }))

/**
 * The one admission point every Review kind's card source passes through, before
 * Late / starting-today partition and Karine slot expansion. Lists of kind
 * collection (ADR-0033) are excluded here.
 */
export const filterReviewCardSource = (
  tasks: ConvexTaskDoc[],
  teamById: Record<string, { name: string; kind?: string | null; isDeletable?: boolean }>,
): ConvexTaskDoc[] =>
  // A Task shared into a work List still sits on its own List; drop it when that List is a Collection.
  filter(tasks, (task) => !isCollectionList(teamById[String(task.teamId)]))

export type AssembleReviewCardsInput = Omit<AssembleCatchUpBacklogInput, 'hiddenAttentionKeys'> & {
  /** Attention keys that hide a Late card. */
  hiddenLateKeys: Set<string>
  /** Attention keys that hide a card starting today. */
  hiddenStartingTodayKeys: Set<string>
}

/** Start the day (Catch Up): one attention set hides cards in both buckets. */
export const assembleCatchUpBacklog = (
  input: AssembleCatchUpBacklogInput,
): { overdue: CatchUpBacklogCard[]; dueToday: CatchUpBacklogCard[] } =>
  assembleReviewCards({
    ...input,
    hiddenLateKeys: input.hiddenAttentionKeys,
    hiddenStartingTodayKeys: input.hiddenAttentionKeys,
  })

/** Shared Late / starting-today card source for Start the day and Close out. */
export const assembleReviewCards = (
  reviewInput: AssembleReviewCardsInput,
): { overdue: CatchUpBacklogCard[]; dueToday: CatchUpBacklogCard[] } => {
  const input = { ...reviewInput, tasks: filterReviewCardSource(reviewInput.tasks, reviewInput.teamById) }
  const viewerOwns = (task: ConvexTaskDoc) =>
    catchUpTaskIsActionableByViewer(task, input.viewerUserId, input.membershipTaskIds)

  const eligible = filter(input.tasks, (task) => catchUpBaseFilter(task) && viewerOwns(task))

  const overduePersisted = filter(
    eligible,
    (task) => typeof task.dueTime === 'number' && task.dueTime < input.startOfToday,
  )

  const recurringTemplatesForCatchUp = filter(
    input.tasks,
    (task) =>
      catchUpBaseFilter(task) &&
      viewerOwns(task) &&
      task.status === 'active' &&
      !!task.recurrence?.rrule &&
      typeof task.dueTime === 'number',
  )

  const { karineCards: karineCatchUpCards, excludeKarinePersisted } = expandCatchUpBacklogWithKarineSlots({
    recurringTemplates: recurringTemplatesForCatchUp,
    allTasks: input.tasks,
    startOfToday: input.startOfToday,
    startOfTomorrow: input.startOfTomorrow,
    nowMs: input.nowMs,
  })

  const overduePersistedForMerge = excludeKarinePersisted(overduePersisted)

  const karineOverdueCards = filter(
    karineCatchUpCards,
    (task) => typeof task.dueTime === 'number' && task.dueTime < input.startOfToday,
  )

  const overdueRaw = sortBy(
    uniqBy(
      filter(
        [...overduePersistedForMerge, ...karineOverdueCards],
        (task) => typeof task.dueTime === 'number' && task.dueTime < input.startOfToday,
      ),
      '_id',
    ),
    (task) => task.dueTime as number,
  )

  const dueTodayPersisted = filter(
    eligible,
    (task) =>
      typeof task.dueTime === 'number' && task.dueTime >= input.startOfToday && task.dueTime < input.startOfTomorrow,
  )

  const karineDueTodayCards = filter(
    karineCatchUpCards,
    (task) =>
      typeof task.dueTime === 'number' && task.dueTime >= input.startOfToday && task.dueTime < input.startOfTomorrow,
  )

  const dueTodayPersistedForMerge = excludeKarinePersisted(dueTodayPersisted)

  const dueTodayRaw = sortBy(
    uniqBy(
      filter(
        [...dueTodayPersistedForMerge, ...karineDueTodayCards],
        (task) =>
          typeof task.dueTime === 'number' &&
          task.dueTime >= input.startOfToday &&
          task.dueTime < input.startOfTomorrow,
      ),
      '_id',
    ),
    (task) => task.dueTime as number,
  )

  return {
    overdue: enrichTasks(filterCatchUpCardsByAttention(overdueRaw, input.hiddenLateKeys), input.teamById),
    dueToday: enrichTasks(filterCatchUpCardsByAttention(dueTodayRaw, input.hiddenStartingTodayKeys), input.teamById),
  }
}

type ReviewAttentionRow = {
  attentionTargetKind: CatchUpAttentionTargetKind
  attentionTargetId: string
  expiresAt: number
  reviewKind?: ReviewKind
}

/**
 * Which attention rows hide which bucket, per Review kind.
 * Start the day: any active row hides the card.
 * Close out: a Late card hides on any decision today; a card starting today hides only
 * on a Close out decision today, so a morning `today` does not drop it from the evening pass.
 * Rows expire at the next day's Start the day time, so a row decided today expires
 * on or after the start of tomorrow and one decided yesterday expires before it.
 */
export const reviewHiddenAttentionKeys = (
  kind: ReviewKind,
  rows: ReadonlyArray<ReviewAttentionRow>,
  window: { nowMs: number; startOfTomorrow: number },
): { hiddenLateKeys: Set<string>; hiddenStartingTodayKeys: Set<string> } => {
  if (kind === REVIEW_KIND.startTheDay) {
    const hidden = hiddenKeysFromActiveAttentionRecords(rows, window.nowMs)
    return { hiddenLateKeys: hidden, hiddenStartingTodayKeys: hidden }
  }
  if (kind !== REVIEW_KIND.closeOut) {
    throw new Error('Unsupported Review kind')
  }
  const decidedToday = filter(rows, (row) => row.expiresAt >= window.startOfTomorrow)
  return {
    hiddenLateKeys: hiddenKeysFromActiveAttentionRecords(decidedToday, window.nowMs),
    hiddenStartingTodayKeys: hiddenKeysFromActiveAttentionRecords(
      filter(decidedToday, (row) => row.reviewKind === REVIEW_KIND.closeOut),
      window.nowMs,
    ),
  }
}

/** Excluded Lists → remaining org Lists the viewer belongs to. */
export const resolveCatchUpAllowedTeamsForUser = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  orgId: string,
): Promise<{ excludedTeamIds: string[]; allowedTeamIds: string[] }> => {
  const excludedTeamIds = user.catchUpExcludedTeamIds ?? []
  const allowedTeamIds = filter(await getUserTeamIds(ctx, user._id, orgId), (id) => !includes(excludedTeamIds, id))
  return { excludedTeamIds, allowedTeamIds }
}

/** Decision authz walk: excluded Lists → org team filter → placed-membership task ids. */
const resolveCatchUpMembershipForUser = async (
  ctx: QueryCtx,
  user: Doc<'users'>,
  orgId: string,
): Promise<{ excludedTeamIds: string[]; allowedTeamIds: string[]; placedMembershipTaskIds: Set<string> }> => {
  const { excludedTeamIds, allowedTeamIds } = await resolveCatchUpAllowedTeamsForUser(ctx, user, orgId)
  const placedMembershipTaskIds = await loadPlacedMembershipTaskIdSet(ctx, user._id as string, allowedTeamIds)
  return { excludedTeamIds, allowedTeamIds, placedMembershipTaskIds }
}

/** Start the day fetch port; Catch Up's name for {@link loadReviewCardsForUser}. */
export const loadCatchUpBacklogForUser = async (
  ctx: QueryCtx,
  params: { user: Doc<'users'>; orgId: string; timezone: string; nowMs: number },
): Promise<CatchUpBacklogList> => loadReviewCardsForUser(ctx, { ...params, kind: REVIEW_KIND.startTheDay })

/** Fetch port: excluded-team filter, org-visible Task load, the kind's attention rule, then assemble. */
export const loadReviewCardsForUser = async (
  ctx: QueryCtx,
  params: { user: Doc<'users'>; orgId: string; timezone: string; nowMs: number; kind: ReviewKind },
): Promise<CatchUpBacklogList> => {
  if (params.kind !== REVIEW_KIND.startTheDay && params.kind !== REVIEW_KIND.closeOut) {
    throw new Error('Unsupported Review kind')
  }
  const { excludedTeamIds: excludedSet, allowedTeamIds } = await resolveCatchUpAllowedTeamsForUser(
    ctx,
    params.user,
    params.orgId,
  )

  if (allowedTeamIds.length === 0) {
    return emptyCatchUpBacklogList(excludedSet)
  }

  const attentionRows = await ctx.db
    .query('catchUpAttentionStates')
    .withIndex('by_userId', (q) => q.eq('userId', params.user._id))
    .collect()

  const orgTeams = await ctx.db
    .query('teams')
    .withIndex('by_orgId', (q) => q.eq('orgId', params.orgId))
    .collect()
  const teamById = keyBy(orgTeams, '_id') as Record<string, Doc<'teams'>>
  // Collections hold items, not work (ADR-0033): their Tasks never reach the backlog. Per-user excluded Lists are already gone.
  const workTeamIds = filter(allowedTeamIds, (teamId) => !isCollectionList(teamById[teamId]))

  const { tasks, placedMembershipTaskIds } = await loadOrgVisibleTasks(ctx, {
    userId: params.user._id as string,
    teamIds: workTeamIds,
    status: 'active',
  })

  const tz = assertValidCatchUpTimezone(params.timezone)
  const startOfToday = catchUpStartOfTodayMs(params.nowMs, tz)
  const startOfTomorrow = addLocalDays(params.nowMs, 1, tz)

  const { overdue, dueToday } = assembleReviewCards({
    tasks,
    membershipTaskIds: placedMembershipTaskIds,
    viewerUserId: params.user._id as string,
    nowMs: params.nowMs,
    startOfToday,
    startOfTomorrow,
    ...reviewHiddenAttentionKeys(params.kind, attentionRows, { nowMs: params.nowMs, startOfTomorrow }),
    teamById,
  })

  return {
    overdue,
    dueToday,
    overdueCount: overdue.length,
    dueTodayCount: dueToday.length,
    excludedTeamIds: excludedSet,
  }
}

export const assertValidCatchUpTimezone = (timezone: string | undefined): string => {
  const z = timezone?.trim()
  if (!z) {
    throw new Error('timezone is required')
  }
  // Not `DateTime.now()`: a query that reads the clock is never served from Convex's query cache.
  if (!Info.normalizeZone(z).isValid) {
    throw new Error('invalid timezone')
  }
  return z
}

export const catchUpStartOfTodayMs = (nowMs: number, timezone: string): number =>
  startOfLocalDay(nowMs, assertValidCatchUpTimezone(timezone))

const resolveCatchUpMarkOrArchiveParams = (input: {
  isVirtualCard: boolean
  templateTaskId: string
  rowTaskId: string
  virtualOccurrence?: number
}): { taskId: string; occurrenceDueTime?: number } =>
  input.isVirtualCard
    ? {
        taskId: input.templateTaskId,
        occurrenceDueTime: input.virtualOccurrence,
      }
    : { taskId: input.rowTaskId }

const upsertCatchUpAttentionState = async (
  ctx: MutationCtx,
  params: {
    userId: string
    target: CatchUpAttentionTarget
    reason: CatchUpAttentionReason
    reviewKind: ReviewKind
    expiresAt: number
  },
) => {
  const purgeAfter = params.expiresAt + THIRTY_DAYS_MS
  const existing = await ctx.db
    .query('catchUpAttentionStates')
    .withIndex('by_user_target', (q) =>
      q
        .eq('userId', params.userId)
        .eq('attentionTargetKind', params.target.attentionTargetKind)
        .eq('attentionTargetId', params.target.attentionTargetId),
    )
    .unique()
  if (existing) {
    await ctx.db.patch(existing._id, {
      reason: params.reason,
      reviewKind: params.reviewKind,
      expiresAt: params.expiresAt,
      purgeAfter,
    })
    return existing._id
  }
  return await ctx.db.insert('catchUpAttentionStates', {
    userId: params.userId,
    attentionTargetKind: params.target.attentionTargetKind,
    attentionTargetId: params.target.attentionTargetId,
    reason: params.reason,
    reviewKind: params.reviewKind,
    expiresAt: params.expiresAt,
    purgeAfter,
  })
}

/** Catch Up entry: a Start the day Review Decision spelled in the Catch Up vocabulary. */
export const applyCatchUpDecision = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: {
    decision: CatchUpDecision
    taskId: string
    timezone: string
    membershipTaskIds: Set<string>
    nowMs: number
    skipAnalytics?: boolean
  },
) =>
  applyReviewDecision(ctx, user, {
    ...args,
    kind: REVIEW_KIND.startTheDay,
    decision: reviewDecisionFromCatchUpDecision(args.decision),
  })

export const applyReviewDecision = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: {
    kind: ReviewKind
    decision: ReviewDecision
    taskId: string
    timezone: string
    membershipTaskIds: Set<string>
    nowMs: number
    /** Local day `YYYY-MM-DD` for `pickDate`. */
    date?: string
    skipAnalytics?: boolean
  },
) => {
  const { nowMs, decision } = args
  if (!reviewKindOffersDecision(args.kind, decision)) throw new Error('Unsupported decision')
  const tz = assertValidCatchUpTimezone(args.timezone)

  const writeArgs = occurrenceWriteArgs(args.taskId)
  const baseTaskId = get(writeArgs, 'baseTaskId')
  const virtualOccurrence = get(writeArgs, 'slot')
  const isVirtualCard = virtualOccurrence !== undefined

  const trackReviewDecision = async () => {
    if (args.skipAnalytics) return
    const isStartTheDay = args.kind === REVIEW_KIND.startTheDay
    await scheduleDomainEvent(ctx, {
      distinctId: String(user._id),
      event: isStartTheDay ? 'catch_up_decision' : 'review_decision',
      properties: {
        decision: decision === REVIEW_DECISION.today ? CATCH_UP_DECISION.do : decision,
        task_card_id: args.taskId,
        is_virtual: isVirtualCard,
        ...(isStartTheDay ? {} : { review_kind: args.kind }),
      },
    })
  }

  const rowTask = await getDocById(ctx, 'tasks', baseTaskId)
  if (!rowTask) throw new Error('Task not found')

  if (!catchUpTaskIsActionableByViewer(rowTask, user._id as string, args.membershipTaskIds)) {
    throw new Error('Access denied')
  }
  const isOwner = rowTask.ownerId === user._id
  if (!isOwner && !includes(REVIEW_NON_OWNER_DECISIONS, decision)) {
    throw new Error(decision === REVIEW_DECISION.archive ? 'Archive is owner-only' : 'Decision is owner-only')
  }

  const isSeriesCard = isVirtualCard || !!normalizeRecurrence(rowTask.recurrence)?.rrule
  if (isSeriesCard && !reviewSeriesCardOffersDecision(args.kind, decision)) {
    throw new Error(
      includes(REVIEW_DATE_MOVE_DECISIONS, decision)
        ? 'A Series card takes done or skip, not a date move'
        : `A Series card takes done or skip here, not ${decision}`,
    )
  }
  if (decision === REVIEW_DECISION.clearDate && typeof rowTask.dueTime !== 'number') {
    throw new Error('Clear date needs a start')
  }

  const templateDoc = rowTask

  const attentionTaskShape = isVirtualCard
    ? {
        _id: args.taskId,
        recurrence: (() => {
          const nr = normalizeRecurrence(templateDoc.recurrence)!
          return {
            ...nr,
            rootTaskId: nr.rootTaskId ?? templateDoc._id,
            isActive: true,
          }
        })(),
        googleEvent: rowTask.googleEvent,
      }
    : { _id: rowTask._id, recurrence: rowTask.recurrence, googleEvent: rowTask.googleEvent }

  const attentionTarget = get(catchUpAttentionForTask(fromConvexTask(attentionTaskShape)), 'target')

  const startOfToday = catchUpStartOfTodayMs(nowMs, tz)

  // A No date card has no start, so it is never Late.
  const effectiveStart = isVirtualCard ? virtualOccurrence : rowTask.dueTime
  const isLate = typeof effectiveStart === 'number' && effectiveStart < startOfToday

  const expiresAt = computeCatchUpAttentionExpiresAtMs({
    nowMs,
    timezone: tz,
    startTheDay: resolveReviewTimes(user.reviewTimes).startTheDay,
  })

  const updateTaskId = isVirtualCard ? String(templateDoc._id) : String(rowTask._id)
  const updateOccurrence = isVirtualCard ? virtualOccurrence : undefined

  const { taskId: markOrArchiveTaskId, occurrenceDueTime: markOrArchiveOccurrence } = resolveCatchUpMarkOrArchiveParams(
    {
      isVirtualCard,
      templateTaskId: String(templateDoc._id),
      rowTaskId: String(rowTask._id),
      virtualOccurrence,
    },
  )

  const reason = reviewAttentionWriteFromDecision(decision)
  if (reason) {
    const attentionRowId = await upsertCatchUpAttentionState(ctx, {
      userId: user._id,
      target: attentionTarget,
      reason,
      reviewKind: args.kind,
      expiresAt,
    })
    if (decision === REVIEW_DECISION.delay || decision === REVIEW_DECISION.keep) {
      await trackReviewDecision()
      return { ok: true as const, attentionRowId, attentionTarget, isLate }
    }

    const dueBefore = rowTask.dueTime
    if (isLate) {
      const normalizedForKarineCheck = normalizeRecurrence(rowTask.recurrence)
      let karineCheckTask = rowTask
      if (normalizedForKarineCheck?.rrule) {
        const series = await loadSeries(ctx, String(rowTask._id), rowTask)
        if (series) karineCheckTask = series.headTask
      }
      if (get(seriesState(fromConvexTask(karineCheckTask)), 'kind') !== SERIES_KIND.karineActive) {
        await updateForUserInner(ctx, user, {
          taskId: updateTaskId,
          dueTime: startOfToday,
          ...(updateOccurrence !== undefined ? { occurrenceDueTime: updateOccurrence } : {}),
        })
      }
    }
    await trackReviewDecision()
    const refreshed = await ctx.db.get(rowTask._id)
    return {
      ok: true as const,
      attentionRowId,
      attentionTarget,
      isLate,
      dueTimeUnchanged: refreshed?.dueTime === dueBefore,
    }
  }

  if (includes(REVIEW_DATE_MOVE_DECISIONS, decision)) {
    await updateForUserInner(ctx, user, {
      taskId: String(rowTask._id),
      ...reviewDateMovePatch(rowTask, decision, { nowMs, tz, date: args.date }),
    })
    await trackReviewDecision()
    return { ok: true as const, isLate }
  }

  if (decision === REVIEW_DECISION.skip) {
    if (!isVirtualCard) {
      throw new Error('Skip needs a Series current open slot')
    }
    await skipOccurrenceForUserInner(ctx, user, {
      taskId: String(templateDoc._id),
      occurrenceDueTime: virtualOccurrence,
    })
    await trackReviewDecision()
    return { ok: true as const, isLate }
  }

  if (decision === REVIEW_DECISION.done) {
    if (!isOwner) {
      await toggleMyDoneHandler(ctx, { taskId: markOrArchiveTaskId, myDone: true }, user)
      await trackReviewDecision()
      return { ok: true as const, isLate }
    }
    await markAsCompletedForUserInner(ctx, user, {
      taskId: markOrArchiveTaskId,
      ...(markOrArchiveOccurrence !== undefined ? { occurrenceDueTime: markOrArchiveOccurrence } : {}),
    })
    await trackReviewDecision()
    return { ok: true as const, isLate }
  }

  if (decision === REVIEW_DECISION.archive) {
    const archived = await archiveForUserInner(ctx, user, {
      taskId: markOrArchiveTaskId,
      ...(markOrArchiveOccurrence !== undefined ? { occurrenceDueTime: markOrArchiveOccurrence } : {}),
    })
    await trackReviewDecision()
    return { ok: true as const, archivedTaskId: String(archived?._id ?? markOrArchiveTaskId), isLate }
  }

  throw new Error('Unsupported decision')
}

/** Catch Up decision port: Start the day, Catch Up vocabulary only. */
export const applyCatchUpDecisionForUser = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: {
    orgId: string
    decision: string
    taskId: string
    timezone: string
    nowMs: number
    skipAnalytics?: boolean
  },
) => {
  const decision: CatchUpDecision | undefined = parseCatchUpDecision(args.decision)
  if (!decision) throw new Error('Unsupported decision')
  return applyReviewDecisionForUser(ctx, user, {
    ...args,
    kind: REVIEW_KIND.startTheDay,
    decision: reviewDecisionFromCatchUpDecision(decision),
  })
}

/**
 * The decisions a teammate (not the Owner) applies by writing only their own rows: Done ticks their membership's
 * `myDoneAt`, Delay and Keep write their attention row. Every other decision, and every Owner decision, writes the
 * Task itself (Today moves a late Task's `dueTime`).
 */
const NON_OWNER_OWN_ROW_DECISIONS: readonly ReviewDecision[] = [
  REVIEW_DECISION.done,
  REVIEW_DECISION.delay,
  REVIEW_DECISION.keep,
]

/**
 * A tool caller's checks before a Review decision. A decision that writes the Task must find it in scope, with every
 * member of its Series (the write may complete or archive the live head). A teammate's decision that writes only
 * their own rows skips the List check, since the Task sits on the Owner's List. The card's own refusal comes first,
 * as a sentence the caller reads back; neither check writes.
 */
const assertToolCallerMayDecide = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  scope: ToolScope,
  kind: ReviewKind,
  decision: ReviewDecision,
  taskId: string,
) => {
  const task = await getDocById(ctx, 'tasks', occurrenceWriteArgs(taskId).baseTaskId)
  if (!task) throw new ConvexError('Task not found')
  const refusal = reviewCardRefusal(
    kind,
    decision,
    { _id: taskId, ownerId: task.ownerId, recurrence: task.recurrence, dueTime: task.dueTime },
    String(user._id),
  )
  if (refusal !== undefined) throw new ConvexError(refusal)
  const writesOnlyOwnRows = task.ownerId !== user._id && includes(NON_OWNER_OWN_ROW_DECISIONS, decision)
  if (!writesOnlyOwnRows) await assertTaskInScope(ctx, scope, taskId)
}

/** Review decision port: parses kind and decision, owns the membership/authz walk, then applies. */
export const applyReviewDecisionForUser = async (
  ctx: MutationCtx,
  user: Doc<'users'>,
  args: {
    orgId: string
    kind: string
    decision: string
    taskId: string
    timezone: string
    date?: string
    nowMs: number
    skipAnalytics?: boolean
    /** A tool caller's List scope: checked, with the card's decisions, in this transaction before the write. */
    scope?: ToolScope
  },
) => {
  const kind = parseReviewKind(args.kind)
  if (!kind) throw new Error('Unsupported Review kind')
  const decision = parseReviewDecision(args.decision)
  if (!decision) throw new Error('Unsupported decision')
  if (args.scope !== undefined) await assertToolCallerMayDecide(ctx, user, args.scope, kind, decision, args.taskId)
  const { placedMembershipTaskIds } = await resolveCatchUpMembershipForUser(ctx, user, args.orgId)
  return applyReviewDecision(ctx, user, {
    kind,
    decision,
    taskId: args.taskId,
    timezone: args.timezone,
    date: args.date,
    membershipTaskIds: placedMembershipTaskIds,
    nowMs: args.nowMs,
    skipAnalytics: args.skipAnalytics,
  })
}
