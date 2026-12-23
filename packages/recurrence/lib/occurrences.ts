import { isSameLocalDay } from '@karine/datetime'
import { TaskStatus, type Task } from '@karine/types'
import {
  buildVirtualOccurrenceId,
  hasExceptionOccurrence,
  isSubDailySlotRecurrence,
  normalizeExceptionOccurrences,
  slotTimeline,
  type RecurrenceConfig,
  type SlotOutcomeCandidate,
} from '@karine/types/series'
import { assign, concat, filter, forEach, get, last, map, omit, sortBy, uniq } from 'lodash'
import { DateTime } from 'luxon'
import { RRule, RRuleSet, rrulestr } from 'rrule'
import { normalizeExceptions } from './exceptionDates'
import { parseRule, type ParsedRule } from './parseRule'

/** Live Recurrence persistence is Recurrence Config (Exception Occurrences only). */
export type RecurrencePersistence = RecurrenceConfig

type LeftoverRecurrencePersistence = RecurrenceConfig & { exceptionDates?: number[] }

const toRRuleString = (rule: string): string => (rule.startsWith('RRULE:') ? rule : `RRULE:${rule}`)

export function isOccurrenceSlotSuppressed(occMs: number, exceptionOccurrences: number[]): boolean {
  return hasExceptionOccurrence(exceptionOccurrences, occMs)
}

export function normalizeRecurrence(config: RecurrenceConfig): RecurrenceConfig {
  const timezone = config.timezone || 'UTC'
  return assign({}, omit(config, ['exceptionDates']), {
    timezone,
    exceptionOccurrences: normalizeExceptionOccurrences(get(config, 'exceptionOccurrences') ?? []),
  }) as RecurrenceConfig
}

// rrule.js expands in UTC, so BYDAY and BYMONTHDAY would read the UTC day and daily times would drift across DST.
// Expand on the Series' wall clock as floating UTC instead, then map each result back into its timezone.
const toFloating = (ms: number, timezone: string): Date => {
  const wall = DateTime.fromMillis(ms, { zone: timezone })
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second, wall.millisecond))
}

const fromFloating = (date: Date, timezone: string): number =>
  DateTime.fromObject(
    {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      millisecond: date.getUTCMilliseconds(),
    },
    { zone: timezone },
  ).toMillis()

type RuleExpansion = {
  after: (ms: number) => number | null
  between: (startMs: number, endMs: number) => number[]
}

const buildRuleSet = (recurrenceRule: string, baseDueTime: number, timezone: string): RuleExpansion | null => {
  try {
    const dtstart = toFloating(baseDueTime, timezone)
    const parsed = rrulestr(toRRuleString(recurrenceRule), { dtstart })
    const floatingRule = (rule: RRule) => {
      const until = rule.origOptions.until
      return new RRule(
        assign({}, rule.origOptions, {
          dtstart,
          tzid: null,
          until: until ? toFloating(until.getTime(), timezone) : until,
        }),
      )
    }

    const ruleSet = new RRuleSet()
    if (parsed instanceof RRuleSet) {
      forEach(parsed.rrules(), (rule) => ruleSet.rrule(floatingRule(rule)))
      forEach(parsed.exdates(), (exceptionDate) => ruleSet.exdate(toFloating(exceptionDate.getTime(), timezone)))
    } else {
      ruleSet.rrule(floatingRule(parsed as RRule))
    }

    return {
      after: (ms) => {
        const next = ruleSet.after(toFloating(ms, timezone), false)
        return next ? fromFloating(next, timezone) : null
      },
      between: (startMs, endMs) =>
        map(ruleSet.between(toFloating(startMs, timezone), toFloating(endMs, timezone), true), (d: Date) =>
          fromFloating(d, timezone),
        ),
    }
  } catch {
    return null
  }
}

export function getNextOccurrenceDueTime(params: {
  templateDueTime: number
  recurrence: RecurrenceConfig
  afterTime: number
  completedDueTimes: Set<number>
  exceptionOccurrences: number[]
}): number | undefined {
  const { templateDueTime, recurrence, afterTime, completedDueTimes, exceptionOccurrences } = params
  if (typeof templateDueTime !== 'number' || !Number.isFinite(templateDueTime) || !recurrence.rrule) {
    return undefined
  }

  const ruleSet = buildRuleSet(recurrence.rrule, templateDueTime, recurrence.timezone || 'UTC')
  if (!ruleSet) return undefined

  const exceptionOccSet = new Set(normalizeExceptionOccurrences(exceptionOccurrences))
  let cursor = afterTime
  for (let index = 0; index < 366; index++) {
    const nextDueTime = ruleSet.after(cursor)
    if (nextDueTime == null || !Number.isFinite(nextDueTime)) return undefined
    if (typeof recurrence.endAt === 'number' && nextDueTime > recurrence.endAt) {
      return undefined
    }
    if (nextDueTime !== templateDueTime && !exceptionOccSet.has(nextDueTime) && !completedDueTimes.has(nextDueTime)) {
      return nextDueTime
    }
    cursor = nextDueTime
  }

  return undefined
}

export function occurrencesInWindow(
  rruleInput: string,
  dueTime: number,
  windowStart: number,
  windowEnd: number,
  endAt?: number,
  timezone = 'UTC',
): number[] {
  try {
    const ruleSet = buildRuleSet(rruleInput, dueTime, timezone)
    if (!ruleSet) return []

    const filtered = filter(ruleSet.between(windowStart, windowEnd), (occMs: number) => {
      if (occMs === dueTime) return false
      if (typeof endAt === 'number' && occMs > endAt) return false
      if (occMs < windowStart || occMs >= windowEnd) return false
      return true
    })
    return sortBy(uniq(filtered), (t) => t)
  } catch {
    return []
  }
}

const FORTY_EIGHT_H_MS = 48 * 60 * 60 * 1000

const SPARSE_FREQS: ReadonlySet<ParsedRule['freq']> = new Set(['weekly', 'monthly', 'yearly'])

export interface ListVirtualOccurrenceTimesParams {
  recurrence: RecurrenceConfig
  templateDueTime: number
  windowStart: number
  windowEnd: number
  nowMs: number
  ignoreExceptionOccurrences?: boolean
  maxOccurrences?: number
}

const collectByAfter = (opts: {
  ruleSet: RuleExpansion
  windowStart: number
  windowEnd: number
  passesRecurrenceSlot: (occMs: number) => boolean
  maxOccurrences: number
  maxIterations: number
}): number[] => {
  const { ruleSet, windowStart, windowEnd, passesRecurrenceSlot, maxOccurrences, maxIterations } = opts
  const collected: number[] = []
  let cursor = windowStart - 1
  for (let i = 0; i < maxIterations && collected.length < maxOccurrences; i++) {
    const occMs = ruleSet.after(cursor)
    if (occMs == null || !Number.isFinite(occMs)) break
    if (occMs >= windowEnd) break
    if (occMs < windowStart) {
      cursor = occMs
      continue
    }
    if (!passesRecurrenceSlot(occMs)) {
      cursor = occMs
      continue
    }
    collected.push(occMs)
    cursor = occMs
  }
  return collected
}

const resolveMaxOccurrences = (
  freq: ParsedRule['freq'] | undefined,
  maxOccurrencesOverride: number | undefined,
): number => {
  if (typeof maxOccurrencesOverride === 'number' && Number.isFinite(maxOccurrencesOverride)) {
    return maxOccurrencesOverride
  }
  if (freq === 'daily') return 7
  return 1
}

export function listVirtualOccurrenceTimesForWindow(params: ListVirtualOccurrenceTimesParams): number[] {
  const {
    recurrence: recurrenceInput,
    templateDueTime,
    windowStart,
    windowEnd,
    nowMs,
    ignoreExceptionOccurrences = false,
    maxOccurrences: maxOccurrencesOverride,
  } = params

  if (
    !recurrenceInput?.rrule ||
    typeof templateDueTime !== 'number' ||
    !Number.isFinite(templateDueTime) ||
    windowEnd <= windowStart
  ) {
    return []
  }

  const normalized = normalizeRecurrence(recurrenceInput)
  const ruleSet = buildRuleSet(normalized.rrule, templateDueTime, normalized.timezone)
  if (!ruleSet) return []

  const exceptionOccurrenceSet = new Set(normalizeExceptionOccurrences(get(normalized, 'exceptionOccurrences') ?? []))

  const passesRecurrenceSlot = (occMs: number): boolean => {
    if (occMs === templateDueTime) return false
    if (typeof normalized.endAt === 'number' && occMs > normalized.endAt) {
      return false
    }
    if (!ignoreExceptionOccurrences && exceptionOccurrenceSet.has(occMs)) return false
    return true
  }

  const inListWindow = (occMs: number): boolean => occMs >= windowStart && occMs < windowEnd

  const parsed = parseRule(normalized.rrule)
  const freq = parsed?.freq

  if (isSubDailySlotRecurrence(normalized)) {
    const horizonEnd = nowMs + FORTY_EIGHT_H_MS
    const effectiveEnd = Math.min(windowEnd, horizonEnd)
    if (effectiveEnd <= windowStart) return []

    try {
      const filtered = filter(
        ruleSet.between(windowStart, effectiveEnd),
        (occMs: number) => passesRecurrenceSlot(occMs) && inListWindow(occMs) && occMs < horizonEnd,
      )
      return sortBy(uniq(filtered), (t) => t)
    } catch {
      return []
    }
  }

  const maxOccurrences = resolveMaxOccurrences(freq, maxOccurrencesOverride)

  if (freq === 'daily' || (freq && SPARSE_FREQS.has(freq))) {
    return collectByAfter({
      ruleSet,
      windowStart,
      windowEnd,
      passesRecurrenceSlot,
      maxOccurrences,
      maxIterations: 4000,
    })
  }

  return collectByAfter({
    ruleSet,
    windowStart,
    windowEnd,
    passesRecurrenceSlot,
    maxOccurrences,
    maxIterations: 4000,
  })
}

export const TRAILING_NEXT_WINDOW_MS = 8 * 86_400_000

export const resolveTrailingNextSlotMs = (params: {
  lastScheduledMs: number | undefined
  recurrence: RecurrenceConfig
  templateDueTime: number
}): number | undefined => {
  const lastScheduledMs = get(params, 'lastScheduledMs')
  if (typeof lastScheduledMs !== 'number') return undefined
  const recurrence = get(params, 'recurrence')
  if (!isSubDailySlotRecurrence(recurrence)) return undefined
  const nextSlots = listVirtualOccurrenceTimesForWindow({
    recurrence,
    templateDueTime: get(params, 'templateDueTime'),
    windowStart: lastScheduledMs + 1,
    windowEnd: lastScheduledMs + TRAILING_NEXT_WINDOW_MS,
    nowMs: lastScheduledMs,
  })
  return get(nextSlots, 0)
}

export interface SlotTimelineForWindowParams {
  recurrence: RecurrenceConfig
  templateDueTime: number
  windowStart: number
  windowEnd: number
  nowMs: number
  head?: Pick<Task, 'recurrence' | 'externalSource' | 'tracking'>
  extraSlotTimes?: number[]
  maxOccurrences?: number
  materialized?: SlotOutcomeCandidate[]
}

export function slotTimelineForWindow(params: SlotTimelineForWindowParams) {
  const recurrence = get(params, 'recurrence')
  const templateDueTime = get(params, 'templateDueTime')
  const windowStart = get(params, 'windowStart')
  const windowEnd = get(params, 'windowEnd')
  const nowMs = get(params, 'nowMs')
  const generated = listVirtualOccurrenceTimesForWindow({
    recurrence,
    templateDueTime,
    windowStart,
    windowEnd,
    nowMs,
    maxOccurrences: get(params, 'maxOccurrences'),
  })
  const scheduledTimes = sortBy(uniq(concat(get(params, 'extraSlotTimes') ?? [], generated)))
  const head = assign({ recurrence }, get(params, 'head'))
  return slotTimeline({
    scheduledTimes,
    head,
    nowMs,
    windowStart,
    windowEnd,
    trailingNextSlotMs: resolveTrailingNextSlotMs({
      lastScheduledMs: last(scheduledTimes),
      recurrence,
      templateDueTime,
    }),
    materialized: get(params, 'materialized'),
  })
}

export function toVirtual(template: Task, occurrenceTime: number): Task {
  const recurrence = template.recurrence
  const rootTaskId = recurrence?.rootTaskId ?? template.id
  const duration =
    template.endTime !== undefined &&
    template.dueTime !== undefined &&
    Number.isFinite(template.endTime) &&
    Number.isFinite(template.dueTime)
      ? template.endTime - template.dueTime
      : undefined
  const occurrenceEndTime = duration !== undefined ? occurrenceTime + duration : template.endTime

  const baseRecurrence = recurrence ? normalizeRecurrence(recurrence) : undefined

  return {
    ...omit(template, ['completedAt']),
    id: buildVirtualOccurrenceId({ kind: 'virtual', seriesRootId: rootTaskId, slot: occurrenceTime }),
    dueTime: occurrenceTime,
    endTime: occurrenceEndTime,
    status: TaskStatus.active,
    completedAt: undefined,
    originalOccurrenceDueTime: occurrenceTime,
    recurrence: baseRecurrence
      ? {
          ...baseRecurrence,
          rootTaskId,
          isActive: true,
        }
      : undefined,
  }
}

export function migrateLegacyExceptionDatesToOccurrences(
  config: LeftoverRecurrencePersistence,
  templateDueTime: number,
): LeftoverRecurrencePersistence {
  const timezone = config.timezone || 'UTC'
  const leftoverDays = normalizeExceptions(get(config, 'exceptionDates') ?? [], timezone)
  const live = normalizeRecurrence(omit(config, ['exceptionDates']) as RecurrenceConfig)
  const ruleSet = buildRuleSet(live.rrule, templateDueTime, timezone)

  if (!ruleSet || leftoverDays.length === 0) {
    return leftoverDays.length === 0 ? live : assign({}, live, { exceptionDates: leftoverDays })
  }

  const migratedSlots: number[] = concat(get(live, 'exceptionOccurrences') ?? [])
  const unresolvedLeftoverDays: number[] = []

  for (const dayMs of leftoverDays) {
    const dayEnd = DateTime.fromMillis(dayMs, { zone: timezone }).endOf('day').toMillis()
    let between: number[]
    try {
      between = ruleSet.between(dayMs, dayEnd)
    } catch {
      unresolvedLeftoverDays.push(dayMs)
      continue
    }
    const slotTimes = uniq(filter(between, (t) => Number.isFinite(t)))
    const slotsOnDay = filter(slotTimes, (t) => isSameLocalDay(t, dayMs, timezone))
    if (slotsOnDay.length > 0) {
      forEach(slotsOnDay, (t) => migratedSlots.push(t))
    } else {
      unresolvedLeftoverDays.push(dayMs)
    }
  }

  const next = assign({}, live, {
    exceptionOccurrences: normalizeExceptionOccurrences(migratedSlots),
  })
  if (unresolvedLeftoverDays.length === 0) return next
  return assign({}, next, { exceptionDates: unresolvedLeftoverDays })
}

export function validate(rruleInput: string): { ok: true } | { ok: false; reason: string } {
  try {
    rrulestr(toRRuleString(rruleInput), { dtstart: new Date(0) })
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}
