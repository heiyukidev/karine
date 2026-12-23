import {
  getNextOccurrenceDueTime,
  hasException,
  isOccurrenceSlotSuppressed,
  migrateLegacyExceptionDatesToOccurrences as migrateLegacyExceptionDatesToOccurrencesCore,
  normalizeRecurrence as normalizeRecurrenceCore,
} from '@karine/recurrence'
import { get, omit, uniq } from 'lodash'
import type { ConvexRecurrenceDoc } from './taskDoc'

/** Pre-cutover stored recurrence: may still carry leftover `skipBefore` / `frequency` keys. */
export type LeftoverRecurrenceDoc = ConvexRecurrenceDoc & { skipBefore?: number; frequency?: string }

export const normalizeRecurrence = (recurrence?: LeftoverRecurrenceDoc): ConvexRecurrenceDoc | undefined => {
  if (!recurrence?.rrule) return recurrence
  return normalizeRecurrenceCore(recurrence) as ConvexRecurrenceDoc
}

export const assertActiveRecurrenceHasDueTime = (
  recurrence: ConvexRecurrenceDoc | undefined | null,
  effectiveDueTime: number | undefined,
): void => {
  const normalized = normalizeRecurrence(recurrence ?? undefined)
  if (normalized?.rrule && normalized.isActive !== false && typeof effectiveDueTime !== 'number') {
    throw new Error('recurrence requires a dueTime')
  }
}

export const shouldAssertActiveRecurrenceHasDueTimeOnUpdate = (args: {
  recurrence?: unknown
  dueTime?: unknown
}): boolean => args.recurrence !== undefined || args.dueTime !== undefined

/**
 * LEFTOVER GATE (ADR-0016): kept for `migrations/leftoverFieldCutover` and the write-side
 * promotion below. Delete after the prod migration has run and the tasks schema narrows.
 */
export const migrateLegacyExceptionDatesForConfig = (
  recurrence: ConvexRecurrenceDoc,
  templateDueTime: number,
): ConvexRecurrenceDoc =>
  migrateLegacyExceptionDatesToOccurrencesCore(recurrence, templateDueTime) as ConvexRecurrenceDoc

/**
 * LEFTOVER GATE (ADR-0016): converts one stored Recurrence value to the domain shape — strips
 * leftover `skipBefore` / `frequency`, promotes leftover Exception Dates onto Exception
 * Occurrences, and reports unresolved days (they stay on the value and block the schema narrow).
 * Shared by `migrations/leftoverFieldCutover` and `toDomainRecurrenceWrite`.
 */
export const promoteLeftoverRecurrence = (
  recurrence: LeftoverRecurrenceDoc | undefined,
  templateDueTime?: number,
): { recurrence?: ConvexRecurrenceDoc; unresolvedExceptionDates: number[] } => {
  if (!recurrence) return { unresolvedExceptionDates: [] }

  const base = omit(recurrence, ['skipBefore', 'frequency']) as ConvexRecurrenceDoc
  const leftoverDates = get(base, 'exceptionDates') ?? []
  if (leftoverDates.length === 0) {
    return { recurrence: omit(base, ['exceptionDates']) as ConvexRecurrenceDoc, unresolvedExceptionDates: [] }
  }

  if (typeof templateDueTime !== 'number') {
    return { recurrence: base, unresolvedExceptionDates: leftoverDates }
  }

  const promoted = migrateLegacyExceptionDatesForConfig(base, templateDueTime)
  const unresolvedExceptionDates = get(promoted, 'exceptionDates') ?? []
  return {
    recurrence:
      unresolvedExceptionDates.length > 0 ? promoted : (omit(promoted, ['exceptionDates']) as ConvexRecurrenceDoc),
    unresolvedExceptionDates,
  }
}

/**
 * The one write shape for a Convex `recurrence` value: normalize, then drop leftover keys.
 * `normalizeRecurrence` stamps `exceptionDates` onto its output, so every insert/patch value must
 * go through this instead of hand-rolled `omit` dances.
 * LEFTOVER GATE (ADR-0016): after `migrations/leftoverFieldCutover` runs on prod and the schema
 * narrows, this reduces to `normalizeRecurrence` without the promotion.
 */
export const toDomainRecurrenceWrite = (
  recurrence: LeftoverRecurrenceDoc,
  templateDueTime?: number,
): ConvexRecurrenceDoc => promoteLeftoverRecurrence(normalizeRecurrence(recurrence), templateDueTime).recurrence!

/**
 * LEFTOVER TOLERANCE (ADR-0016): a Recurrence rewrite replaces the whole stored value, so it must
 * not silently drop the row's leftover Exception Dates; carry them onto the next value so
 * `toDomainRecurrenceWrite` promotes them. Delete after the prod migration runs.
 */
export const carryLeftoverExceptionDates = (
  next: ConvexRecurrenceDoc,
  existing?: LeftoverRecurrenceDoc | null,
): ConvexRecurrenceDoc => {
  const leftoverDates = get(existing, 'exceptionDates') ?? []
  if (leftoverDates.length === 0) return next
  return { ...next, exceptionDates: uniq([...(get(next, 'exceptionDates') ?? []), ...leftoverDates]) }
}

/** Fresh-slate Recurrence for a split-off Series: drops all suppression (Exception Occurrences and leftover Exception Dates). */
export const withoutSuppression = (recurrence: LeftoverRecurrenceDoc): ConvexRecurrenceDoc =>
  omit(recurrence, ['exceptionOccurrences', 'exceptionDates']) as ConvexRecurrenceDoc

/**
 * LEFTOVER-TOLERANT READ (ADR-0016): pre-migration rows may still suppress Slots via leftover
 * Exception Dates; include them until `migrations/leftoverFieldCutover` runs on prod, then this
 * reduces to Exception Occurrences only.
 */
export const isSlotSuppressedForRecurrence = (recurrence: LeftoverRecurrenceDoc | undefined, slotMs: number): boolean =>
  isOccurrenceSlotSuppressed(slotMs, get(recurrence, 'exceptionOccurrences') ?? []) ||
  hasException(get(recurrence, 'exceptionDates') ?? [], slotMs, get(recurrence, 'timezone') || 'UTC')

export const getNextOccurrenceTime = (params: {
  dueTime: number
  recurrence: ConvexRecurrenceDoc
  afterTime: number
  completedDueTimes: Set<number>
}): number | undefined => {
  const { dueTime, recurrence, afterTime, completedDueTimes } = params
  if (typeof dueTime !== 'number' || !Number.isFinite(dueTime) || !recurrence?.rrule) return undefined
  // LEFTOVER-TOLERANT READ (ADR-0016): leftover Exception Dates still suppress until the prod migration runs.
  const leftoverExceptionDates = get(recurrence, 'exceptionDates') ?? []
  const timezone = recurrence.timezone || 'UTC'
  let cursor = afterTime
  for (let index = 0; index < 366; index++) {
    const next = getNextOccurrenceDueTime({
      templateDueTime: dueTime,
      recurrence,
      afterTime: cursor,
      completedDueTimes,
      exceptionOccurrences: get(recurrence, 'exceptionOccurrences') ?? [],
    })
    if (next === undefined || !hasException(leftoverExceptionDates, next, timezone)) return next
    cursor = next
  }
  return undefined
}
