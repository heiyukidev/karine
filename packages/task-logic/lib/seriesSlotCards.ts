import {
  listVirtualOccurrenceTimesForWindow,
  normalizeRecurrence,
  slotTimelineForWindow,
  toVirtual,
} from '@karine/recurrence'
import {
  SERIES_KIND,
  hasExceptionOccurrence,
  hasTracking,
  isSubDailySlotRecurrence,
  materializedOccurrence,
  seriesState,
  slotWindowEndMs,
  type RecurrenceConfig,
} from '@karine/types/series'
import { assign, compact, filter, flatMap, get, map, omit, sortBy, uniq } from 'lodash'
import { DateTime } from 'luxon'
import { addLocalDays, startOfLocalDay } from '@karine/datetime'
import type { Task } from '@karine/types'
import { fromConvexTask } from './fromConvexTask'

const DAY_MS = 86_400_000
const LOOKBACK_DAYS = 120
const FORWARD_DAYS = 31

const maxOccurrencesForWindow = (windowStart: number, windowEnd: number): number =>
  Math.ceil((windowEnd - windowStart) / DAY_MS) + 7

const rootIdOf = (row: unknown): string => String(get(row, ['recurrence', 'rootTaskId']) ?? get(row, '_id') ?? '')

const headSlotTimes = (
  slot: number,
  recurrence: RecurrenceConfig,
  window: { windowStart: number; windowEnd: number },
): number[] => {
  const isOpen =
    slot >= window.windowStart &&
    slot < window.windowEnd &&
    !hasExceptionOccurrence(get(recurrence, 'exceptionOccurrences') ?? [], slot)
  return isOpen ? [slot] : []
}

const currentOpenSlot = (args: {
  head: Task
  templateDueTime: number
  members: readonly unknown[]
  recurrence: RecurrenceConfig
  nowMs: number
}): number | null => {
  const { head, templateDueTime, members, recurrence, nowMs } = args
  const lookbackEnd = isSubDailySlotRecurrence(recurrence) ? nowMs + 1 : slotWindowEndMs(nowMs, recurrence) + 1
  const windowEnd = Math.max(nowMs + 1, lookbackEnd)
  const windowStart = DateTime.fromMillis(nowMs, { zone: recurrence.timezone })
    .minus({ days: LOOKBACK_DAYS })
    .startOf('day')
    .toMillis()
  const settled = filter(members, (member) => get(member, 'status') === 'completed')
  const timeline = slotTimelineForWindow({
    recurrence,
    templateDueTime,
    windowStart,
    windowEnd,
    nowMs,
    head: hasTracking(head.tracking)
      ? head
      : assign({}, head, { tracking: { trackingIntervals: [{ startAt: nowMs }] } }),
    extraSlotTimes: headSlotTimes(templateDueTime, recurrence, { windowStart, windowEnd }),
    maxOccurrences: maxOccurrencesForWindow(windowStart, windowEnd),
    materialized: compact(map(settled, (member) => materializedOccurrence(fromConvexTask(member)))),
  })
  return get(timeline, ['currentOpenSlot', 'slot']) ?? null
}

const cardsForHead = (row: unknown, members: readonly unknown[], nowMs: number): unknown[] => {
  const task = fromConvexTask(row)
  if (get(row, 'status') !== 'active') return []
  if (get(seriesState(task), 'kind') !== SERIES_KIND.karineActive) return []
  const templateDueTime = task.dueTime
  if (typeof templateDueTime !== 'number' || !task.recurrence?.rrule) return []

  const recurrence = normalizeRecurrence(task.recurrence)
  const windowStart = startOfLocalDay(nowMs, 'UTC')
  const windowEnd = addLocalDays(nowMs, FORWARD_DAYS, 'UTC')
  const current = currentOpenSlot({ head: task, templateDueTime, members, recurrence, nowMs })
  const forward = filter(
    [
      ...headSlotTimes(templateDueTime, recurrence, { windowStart, windowEnd }),
      ...listVirtualOccurrenceTimesForWindow({
        recurrence,
        templateDueTime,
        windowStart,
        windowEnd,
        nowMs,
      }),
    ],
    (slot) => slot >= (current === null ? windowStart : current + 1),
  )
  const slots = uniq(compact([current !== null && current < windowEnd ? current : null, ...sortBy(uniq(forward))]))

  return map(slots, (slot) => {
    const virtual = toVirtual(task, slot)
    return assign({}, omit(row as object, ['_creationTime']), {
      _id: virtual.id,
      id: virtual.id,
      dueTime: virtual.dueTime,
      endTime: virtual.endTime,
      status: virtual.status,
      completedAt: virtual.completedAt,
      originalOccurrenceDueTime: virtual.originalOccurrenceDueTime,
      recurrence: virtual.recurrence,
    })
  })
}

/**
 * Virtual occurrence cards for a client that holds Series heads but no server list.
 * Same rows the planning list builds on the server, from the same Recurrence engine;
 * a card is dropped when a persisted Series member already holds that Slot.
 */
export const expandSeriesSlotCards = (args: {
  heads: readonly unknown[]
  members: readonly unknown[]
  nowMs: number
}): unknown[] => {
  const held = new Set(
    flatMap(args.members, (member) => {
      const rootId = get(member, ['recurrence', 'rootTaskId'])
      if (!rootId || rootId === get(member, '_id')) return []
      return [`${rootId}:${get(member, 'originalOccurrenceDueTime') ?? get(member, 'dueTime')}`]
    }),
  )
  return filter(
    flatMap(args.heads, (head) =>
      cardsForHead(
        head,
        filter(args.members, (member) => rootIdOf(member) === rootIdOf(head)),
        args.nowMs,
      ),
    ),
    (card) => !held.has(`${rootIdOf(card)}:${get(card, 'dueTime')}`),
  )
}
