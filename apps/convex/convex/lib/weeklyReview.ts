import { SERIES_KIND, seriesState } from '@karine/types/series'
import {
  REVIEW_KIND,
  WEEKLY_REVIEW_NO_DATE_CAP,
  WEEKLY_REVIEW_SECTION,
  WEEKLY_REVIEW_STALE_LIST_DAYS,
} from '@karine/types/catch-up'
import { isCollectionList } from '@karine/task-logic/list-kind'
import { filter, groupBy, includes, keyBy, map, sortBy, take, values } from 'lodash'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import {
  catchUpTaskIsActionableByViewer,
  enrichTasks,
  filterCatchUpCardsByAttention,
  filterReviewCardSource,
  hiddenKeysFromActiveAttentionRecords,
  resolveCatchUpAllowedTeamsForUser,
  type CatchUpBacklogCard,
} from './catchUp'
import { loadMissedHabitTargetCards, type MissedHabitTargetCards } from './missedHabitTargets'
import { loadOrgVisibleTasks } from './orgVisibleTaskLoad'
import { normalizeRecurrence } from './series'
import { resolveLiveHead } from './seriesHead'
import { fromConvexTask, type ConvexTaskDoc } from './taskDoc'

/** One section's cards: `cards` is what the session may show, `total` how many the source holds. */
export type WeeklyReviewSectionCards<T = CatchUpBacklogCard> = { cards: T[]; total: number }

/** A Stale List card: one `tasks` List gone quiet. `ownerIds` lets the client offer the owner decisions. */
export type StaleListCard = {
  _id: Doc<'teams'>['_id']
  name: string
  lastActivityAt: number
  ownerIds: string[]
}

export type WeeklyReviewCards = {
  sections: {
    [WEEKLY_REVIEW_SECTION.noDate]: WeeklyReviewSectionCards
    [WEEKLY_REVIEW_SECTION.staleLists]: WeeklyReviewSectionCards<StaleListCard>
    [WEEKLY_REVIEW_SECTION.missedHabitTargets]: MissedHabitTargetCards
    [WEEKLY_REVIEW_SECTION.pausedSeries]: WeeklyReviewSectionCards
  }
  excludedTeamIds: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000

/** List last activity before this time makes a `tasks` List stale. */
export const staleListCutoff = (nowMs: number): number => nowMs - WEEKLY_REVIEW_STALE_LIST_DAYS * DAY_MS

type TeamById = Record<string, { name: string; kind?: string | null; isDeletable?: boolean }>

const emptySection = <T>(): WeeklyReviewSectionCards<T> => ({ cards: [], total: 0 })

export const emptyWeeklyReviewCards = (
  excludedTeamIds: string[] = [],
  missedHabitTargets: MissedHabitTargetCards = { cards: [], total: 0 },
): WeeklyReviewCards => ({
  sections: {
    [WEEKLY_REVIEW_SECTION.noDate]: emptySection(),
    [WEEKLY_REVIEW_SECTION.staleLists]: emptySection(),
    [WEEKLY_REVIEW_SECTION.missedHabitTargets]: missedHabitTargets,
    [WEEKLY_REVIEW_SECTION.pausedSeries]: emptySection(),
  },
  excludedTeamIds,
})

/** Oldest first: creation time, then id so equal times keep one order. */
const oldestFirst = (tasks: ConvexTaskDoc[]): ConvexTaskDoc[] =>
  sortBy(tasks, [(task) => task._creationTime ?? 0, (task) => String(task._id)])

const isSeriesTask = (task: ConvexTaskDoc): boolean => !!normalizeRecurrence(task.recurrence)?.rrule

/**
 * No date: open Tasks with no start that the viewer owns or holds by placed membership,
 * not on a Collection, not a Series, oldest first. A card kept in a Weekly review stays
 * out until its attention row expires. `cards` holds at most `cap`.
 */
export const assembleNoDateCards = (input: {
  tasks: ConvexTaskDoc[]
  membershipTaskIds: Set<string>
  viewerUserId: string
  teamById: TeamById
  hiddenKeys: Set<string>
  cap?: number
}): WeeklyReviewSectionCards => {
  const eligible = filter(
    filterReviewCardSource(input.tasks, input.teamById),
    (task) =>
      task.status === 'active' &&
      typeof task.dueTime !== 'number' &&
      !isSeriesTask(task) &&
      catchUpTaskIsActionableByViewer(task, input.viewerUserId, input.membershipTaskIds),
  )
  const shown = oldestFirst(filterCatchUpCardsByAttention(eligible, input.hiddenKeys))
  return {
    cards: enrichTasks(take(shown, input.cap ?? WEEKLY_REVIEW_NO_DATE_CAP), input.teamById),
    total: shown.length,
  }
}

/**
 * Paused Series: Karine-owned Series with Recurrence off that the viewer owns, one card per
 * Series (its live head), not on a Collection, oldest first. A teammate's Series never shows.
 */
export const assemblePausedSeriesCards = (input: {
  tasks: ConvexTaskDoc[]
  viewerUserId: string
  teamById: TeamById
}): WeeklyReviewSectionCards => {
  const paused = filter(
    filterReviewCardSource(input.tasks, input.teamById),
    (task) =>
      task.status === 'active' &&
      task.ownerId === input.viewerUserId &&
      seriesState(fromConvexTask(task)).kind === SERIES_KIND.karinePaused,
  )
  const bySeries = groupBy(paused, (task) => String(normalizeRecurrence(task.recurrence)?.rootTaskId ?? task._id))
  const heads = oldestFirst(map(values(bySeries), (members) => resolveLiveHead(members)))
  return { cards: enrichTasks(heads, input.teamById), total: heads.length }
}

/**
 * Stale Lists: active `tasks` Lists the viewer belongs to (less excluded Lists) whose List last
 * activity is older than 14 days, quietest first. The Inbox and Collections never show.
 */
export const assembleStaleListCards = (input: {
  lists: Doc<'teams'>[]
  allowedTeamIds: string[]
  nowMs: number
}): WeeklyReviewSectionCards<StaleListCard> => {
  const cutoff = staleListCutoff(input.nowMs)
  const stale = filter(
    input.lists,
    (list): list is Doc<'teams'> & { lastActivityAt: number } =>
      includes(input.allowedTeamIds, String(list._id)) &&
      list.isActive !== false &&
      list.isDeletable !== false &&
      !isCollectionList(list) &&
      typeof list.lastActivityAt === 'number' &&
      list.lastActivityAt < cutoff,
  )
  const ordered = sortBy(stale, [(list) => list.lastActivityAt, (list) => String(list._id)])
  return {
    cards: map(ordered, (list) => ({
      _id: list._id,
      name: list.name,
      lastActivityAt: list.lastActivityAt,
      ownerIds: list.ownerIds,
    })),
    total: ordered.length,
  }
}

/** Reads only the org's Lists last active before the cutoff, through the List last activity index. */
export const loadStaleListCards = async (
  ctx: QueryCtx,
  params: { orgId: string; allowedTeamIds: string[]; nowMs: number },
): Promise<WeeklyReviewSectionCards<StaleListCard>> => {
  const quiet = await ctx.db
    .query('teams')
    .withIndex('by_orgId_and_lastActivityAt', (q) =>
      q.eq('orgId', params.orgId).gte('lastActivityAt', 0).lt('lastActivityAt', staleListCutoff(params.nowMs)),
    )
    .collect()
  return assembleStaleListCards({ lists: quiet, allowedTeamIds: params.allowedTeamIds, nowMs: params.nowMs })
}

/**
 * Fetch port: the viewer's Lists less excluded and Collection Lists, org-visible Tasks, then each
 * section. Missed Habit targets reads the viewer's Habits in the org, which belong to no List.
 */
export const loadWeeklyReviewCardsForUser = async (
  ctx: QueryCtx,
  params: { user: Doc<'users'>; orgId: string; nowMs: number },
): Promise<WeeklyReviewCards> => {
  const { excludedTeamIds, allowedTeamIds } = await resolveCatchUpAllowedTeamsForUser(ctx, params.user, params.orgId)
  const missedHabitTargets = await loadMissedHabitTargetCards(ctx, params)
  if (allowedTeamIds.length === 0) return emptyWeeklyReviewCards(excludedTeamIds, missedHabitTargets)

  const orgTeams = await ctx.db
    .query('teams')
    .withIndex('by_orgId', (q) => q.eq('orgId', params.orgId))
    .collect()
  const teamById = keyBy(orgTeams, '_id') as Record<string, Doc<'teams'>>
  const workTeamIds = filter(allowedTeamIds, (teamId) => !isCollectionList(teamById[teamId]))

  const attentionRows = await ctx.db
    .query('catchUpAttentionStates')
    .withIndex('by_userId', (q) => q.eq('userId', params.user._id))
    .collect()
  const keptInWeeklyReview = hiddenKeysFromActiveAttentionRecords(
    filter(attentionRows, (row) => row.reviewKind === REVIEW_KIND.weeklyReview),
    params.nowMs,
  )

  const { tasks, placedMembershipTaskIds } = await loadOrgVisibleTasks(ctx, {
    userId: params.user._id as string,
    teamIds: workTeamIds,
    status: 'active',
  })
  const viewerUserId = params.user._id as string
  const staleLists = await loadStaleListCards(ctx, {
    orgId: params.orgId,
    allowedTeamIds,
    nowMs: params.nowMs,
  })

  return {
    sections: {
      [WEEKLY_REVIEW_SECTION.noDate]: assembleNoDateCards({
        tasks,
        membershipTaskIds: placedMembershipTaskIds,
        viewerUserId,
        teamById,
        hiddenKeys: keptInWeeklyReview,
      }),
      [WEEKLY_REVIEW_SECTION.staleLists]: staleLists,
      [WEEKLY_REVIEW_SECTION.missedHabitTargets]: missedHabitTargets,
      [WEEKLY_REVIEW_SECTION.pausedSeries]: assemblePausedSeriesCards({ tasks, viewerUserId, teamById }),
    },
    excludedTeamIds,
  }
}
