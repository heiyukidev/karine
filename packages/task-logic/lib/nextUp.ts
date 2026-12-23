import { filter, find, get, sortBy } from 'lodash'
import { DateTime } from 'luxon'
import { priorityRank, TaskStatus, type Priority } from '@karine/types'
import { formatLateLabel } from './catchUpChrome'
import { computeDateContext, isDayLevelDue } from './dueScheduling'
import { isCollectionList, type ListKindLike } from './listKind'

/**
 * Next up (Frontend ADR 0014): the single most urgent open Task for Chat home.
 * Pure, so web renders it today and mobile can reuse it.
 */
export type NextUpTask = {
  _id?: string
  id?: string
  title: string
  status: string
  ownerId: string
  teamId: string
  priority: Priority | string
  dueTime?: number | null
  createdAt?: number
}

export type NextUpList = ListKindLike & { _id?: string; id?: string }

/** Ranking tiers, first match wins. */
export type NextUpTier = 'startsSoon' | 'late' | 'today' | 'open'

export type NextUp<T extends NextUpTask> = {
  task: T
  tier: NextUpTier
  /** One muted reason in start/Late language: "starts 15:00", "Late 2d", "today"; empty when none. */
  reason: string
}

export type PickNextUpInput<T extends NextUpTask> = {
  tasks: readonly T[]
  lists: readonly NextUpList[]
  userId: string | null | undefined
  nowMs: number
  timezone: string
}

export const NEXT_UP_STARTS_SOON_MS = 2 * 60 * 60 * 1000

const TIER_ORDER: readonly NextUpTier[] = ['startsSoon', 'late', 'today', 'open']

const listIdOf = (list: NextUpList): string | undefined => list._id ?? list.id

const formatClock = (ms: number, timezone: string): string =>
  DateTime.fromMillis(ms, { zone: timezone }).toFormat('HH:mm')

type Ranked<T extends NextUpTask> = NextUp<T> & { startKey: number }

/** Tier and reason for one candidate, or null when its start is on a later day (not started yet). */
const rankTask = <T extends NextUpTask>(
  task: T,
  ctx: ReturnType<typeof computeDateContext>,
  nowMs: number,
): Ranked<T> | null => {
  const dueTime = typeof task.dueTime === 'number' && Number.isFinite(task.dueTime) ? task.dueTime : null
  if (dueTime === null) return { task, tier: 'open', reason: '', startKey: 0 }

  const dayLevel = isDayLevelDue(dueTime, ctx.timezone)
  if (!dayLevel && dueTime >= nowMs && dueTime < nowMs + NEXT_UP_STARTS_SOON_MS) {
    return { task, tier: 'startsSoon', reason: `starts ${formatClock(dueTime, ctx.timezone)}`, startKey: dueTime }
  }
  if (dueTime < ctx.todayStartMs) {
    return { task, tier: 'late', reason: formatLateLabel(dueTime, nowMs, ctx.timezone), startKey: 0 }
  }
  if (dueTime < ctx.tomorrowStartMs) {
    if (dayLevel) return { task, tier: 'today', reason: 'today', startKey: Number.MAX_SAFE_INTEGER }
    const verb = dueTime < nowMs ? 'started' : 'starts'
    return { task, tier: 'today', reason: `${verb} ${formatClock(dueTime, ctx.timezone)}`, startKey: dueTime }
  }
  return null
}

/**
 * Candidates: open Tasks the user owns, not on a Collection List. Ranking, first
 * match wins: time-specific start within 2 hours (soonest first); Late; starting
 * today (time-specific, by time, before day-level); then the rest. Ties in every
 * tier break on priority (High → Low), then the oldest Task. A Task whose start
 * is on a later day has not started and is left out.
 */
export const pickNextUp = <T extends NextUpTask>(input: PickNextUpInput<T>): NextUp<T> | null => {
  const { tasks, lists, userId, nowMs, timezone } = input
  if (!userId) return null

  const ctx = computeDateContext({ nowMs, timezone })
  const listById = (teamId: string) => find(lists, (list) => listIdOf(list) === teamId)

  const candidates = filter(
    tasks,
    (task) => task.status === TaskStatus.active && task.ownerId === userId && !isCollectionList(listById(task.teamId)),
  )

  const ranked: Ranked<T>[] = []
  for (const task of candidates) {
    const entry = rankTask(task, ctx, nowMs)
    if (entry) ranked.push(entry)
  }

  const [first] = sortBy(ranked, [
    (entry) => TIER_ORDER.indexOf(entry.tier),
    (entry) => entry.startKey,
    (entry) => priorityRank(entry.task.priority as Priority),
    (entry) => get(entry.task, 'createdAt') ?? Number.MAX_SAFE_INTEGER,
    (entry) => entry.task._id ?? entry.task.id ?? '',
  ])
  if (!first) return null
  return { task: first.task, tier: first.tier, reason: first.reason }
}
