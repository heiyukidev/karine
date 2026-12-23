import { filter, find, isEqual, map, reject, sortBy } from 'lodash'
import { addLocalDays, startOfLocalDay } from '@karine/datetime'
import { CATCH_UP_DECISION, type CatchUpDecision, type ReviewDecision } from '@karine/types/catch-up'
import { formatDisplayTime, isDayLevelDue } from './dueScheduling'

export type CatchUpStackTask = {
  _id: string
}

export type CatchUpCardActionKey = 'today' | 'delay' | 'done' | 'archive'

export type CatchUpCardActionDefinition = {
  key: CatchUpCardActionKey
  label: string
  decision: CatchUpDecision
}

export const CATCH_UP_CARD_ACTIONS: readonly CatchUpCardActionDefinition[] = [
  { key: 'today', label: 'Today', decision: CATCH_UP_DECISION.do },
  { key: 'delay', label: 'Delay', decision: CATCH_UP_DECISION.delay },
  { key: 'done', label: 'Done', decision: CATCH_UP_DECISION.done },
  { key: 'archive', label: 'Archive', decision: CATCH_UP_DECISION.archive },
] as const

export const catchUpCardActionByLabel = (label: string): CatchUpCardActionDefinition | undefined =>
  find(CATCH_UP_CARD_ACTIONS, (action) => action.label === label)

/** A stack decision: Catch Up's vocabulary or any Review Decision (ADR-0032). */
export type CatchUpStackDecision = CatchUpDecision | ReviewDecision

/** `D` is the decision vocabulary: any stack decision by default, narrowed by a caller such as web Review. */
export type ApplyCatchUpDecisionArgs<D extends string = CatchUpStackDecision> = {
  orgId: string
  decision: D
  taskId: string
  timezone: string
}

export const buildCatchUpActionAccessibilityProps = (label: string, disabled: boolean) => ({
  accessible: true as const,
  accessibilityRole: 'button' as const,
  accessibilityLabel: label,
  accessibilityState: { disabled },
})

export const CATCH_UP_STACK_ORG_UNAVAILABLE_ERROR = 'Organization unavailable. Pull to refresh, then try again.'

export const CATCH_UP_STACK_WRITE_ERROR = "Couldn't update task. Try again."

/** The Weekly review also writes Lists, Habits and Series, so its error names no Task. */
export const WEEKLY_REVIEW_WRITE_ERROR = "Couldn't save that. Try again."

export const CATCH_UP_STACK_WRITE_ALERT_TITLE = 'Error'

export type CatchUpStackErrorOutcome = {
  inlineError: string | null
  alert: { title: string; message: string } | null
}

export type CatchUpStackSessionSnapshot = {
  handledIds: ReadonlySet<string>
  /** Every card this session has shown, decided or not: the progress total, so it never shrinks. */
  admittedIds: ReadonlySet<string>
  inFlight: boolean
  inlineError: string | null
}

export type HideCatchUpStackInput<D extends string = CatchUpStackDecision> = {
  orgId: string | undefined
  taskId: string | undefined
  decision: D
  timezone: string
}

export type HideCatchUpStackSkipReason = 'no-task' | 'no-org'

export type HideCatchUpStackResult<D extends string = CatchUpStackDecision> =
  | { status: 'blocked'; error: CatchUpStackErrorOutcome }
  | { status: 'skipped'; reason: HideCatchUpStackSkipReason; error: CatchUpStackErrorOutcome }
  | { status: 'hidden'; applyArgs: ApplyCatchUpDecisionArgs<D>; error: CatchUpStackErrorOutcome }

export type SettleCatchUpStackResult = {
  ok: boolean
  error: CatchUpStackErrorOutcome
}

export type ExhaustCatchUpStackResult = {
  shouldCallOnExhausted: boolean
}

export type CatchUpStackView<T extends CatchUpStackTask = CatchUpStackTask> = {
  visible: T[]
  current: T | undefined
  total: number
  index: number
  inFlight: boolean
  inlineError: string | null
  actionsDisabled: boolean
  orgUnavailable: boolean
}

export type CreateCatchUpStackSessionOptions = {
  onSnapshotChange?: (snapshot: CatchUpStackSessionSnapshot) => void
}

export type CatchUpStackSession<D extends string = CatchUpStackDecision> = {
  hide: (input: HideCatchUpStackInput<D>) => HideCatchUpStackResult<D>
  settle: (input: { ok: boolean }) => SettleCatchUpStackResult
  exhaust: (tasks: CatchUpStackTask[]) => ExhaustCatchUpStackResult
  getSnapshot: () => CatchUpStackSessionSnapshot
}

const NO_ERROR: CatchUpStackErrorOutcome = { inlineError: null, alert: null }

const writeErrorOutcome = (): CatchUpStackErrorOutcome => ({
  inlineError: CATCH_UP_STACK_WRITE_ERROR,
  alert: { title: CATCH_UP_STACK_WRITE_ALERT_TITLE, message: CATCH_UP_STACK_WRITE_ERROR },
})

const orgUnavailableErrorOutcome = (): CatchUpStackErrorOutcome => ({
  inlineError: CATCH_UP_STACK_ORG_UNAVAILABLE_ERROR,
  alert: null,
})

const handledIdList = (handledIds: ReadonlySet<string>): string[] => sortBy([...handledIds])

function catchUpStackExhaustedLatchStep(input: {
  totalTaskCount: number
  visibleTaskCount: number
  inFlight: boolean
  latchAlreadySent: boolean
}): { resetLatch: boolean; shouldCallOnExhausted: boolean } {
  const { totalTaskCount, visibleTaskCount, inFlight, latchAlreadySent } = input
  const resetLatch = visibleTaskCount > 0
  const shouldCallOnExhausted =
    totalTaskCount > 0 && visibleTaskCount === 0 && inFlight === false && latchAlreadySent === false
  return { resetLatch, shouldCallOnExhausted }
}

export function filterCatchUpTasksByHandledIds<T extends CatchUpStackTask>(
  tasks: T[],
  handledIds: ReadonlySet<string>,
): T[] {
  return reject(tasks, (t) => handledIds.has(String(t._id)))
}

function pruneCatchUpHandledIdsToCurrentTasks(handledIds: ReadonlySet<string>, tasks: CatchUpStackTask[]): Set<string> {
  const present = new Set(map(tasks, (t) => String(t._id)))
  return new Set(filter([...handledIds], (id) => present.has(id)))
}

export function catchUpStackView<T extends CatchUpStackTask>(
  tasks: T[],
  orgId: string | undefined,
  snapshot: CatchUpStackSessionSnapshot,
): CatchUpStackView<T> {
  const visible = filterCatchUpTasksByHandledIds(tasks, snapshot.handledIds)
  const total = new Set([...snapshot.admittedIds, ...map(tasks, (t) => String(t._id))]).size
  return {
    visible,
    current: visible[0],
    total,
    index: total > 0 && visible.length > 0 ? total - visible.length + 1 : 0,
    inFlight: snapshot.inFlight,
    inlineError: snapshot.inlineError,
    actionsDisabled: !orgId || snapshot.inFlight,
    orgUnavailable: !orgId,
  }
}

export function createCatchUpStackSession<D extends string = CatchUpStackDecision>(
  options: CreateCatchUpStackSessionOptions = {},
): CatchUpStackSession<D> {
  let handledIds = new Set<string>()
  let admittedIds = new Set<string>()
  let inFlight = false
  let inlineError: string | null = null
  let exhaustedSent = false
  let pendingTaskId: string | null = null
  let errorTaskId: string | undefined
  let snapshot: CatchUpStackSessionSnapshot = { handledIds, admittedIds, inFlight, inlineError }

  const publish = () => {
    snapshot = { handledIds, admittedIds, inFlight, inlineError }
    options.onSnapshotChange?.(snapshot)
  }

  const setInlineError = (next: string | null, taskId?: string) => {
    inlineError = next
    errorTaskId = next === null ? undefined : taskId
  }

  return {
    hide: (input) => {
      if (inFlight) {
        return { status: 'blocked', error: NO_ERROR }
      }

      setInlineError(null)

      if (!input.taskId) {
        publish()
        return { status: 'skipped', reason: 'no-task', error: NO_ERROR }
      }
      if (!input.orgId) {
        const error = orgUnavailableErrorOutcome()
        setInlineError(error.inlineError, String(input.taskId))
        publish()
        return { status: 'skipped', reason: 'no-org', error }
      }

      const handledId = String(input.taskId)
      handledIds = new Set(handledIds)
      handledIds.add(handledId)
      admittedIds = new Set(admittedIds).add(handledId)
      inFlight = true
      pendingTaskId = handledId
      publish()

      return {
        status: 'hidden',
        applyArgs: {
          orgId: input.orgId,
          decision: input.decision,
          taskId: handledId,
          timezone: input.timezone,
        },
        error: NO_ERROR,
      }
    },
    settle: ({ ok }) => {
      if (!inFlight || pendingTaskId === null) {
        return { ok: false, error: NO_ERROR }
      }

      const settledTaskId = pendingTaskId
      pendingTaskId = null
      inFlight = false

      if (ok) {
        setInlineError(null)
        publish()
        return { ok: true, error: NO_ERROR }
      }

      handledIds = new Set(handledIds)
      handledIds.delete(settledTaskId)
      const error = writeErrorOutcome()
      setInlineError(error.inlineError, settledTaskId)
      publish()
      return { ok: false, error }
    },
    exhaust: (tasks) => {
      const fresh = reject(
        map(tasks, (t) => String(t._id)),
        (id) => admittedIds.has(id),
      )
      if (fresh.length > 0) {
        admittedIds = new Set([...admittedIds, ...fresh])
      }
      const pruned = pruneCatchUpHandledIdsToCurrentTasks(handledIds, tasks)
      const handledChanged = !isEqual(handledIdList(pruned), handledIdList(handledIds))
      if (handledChanged) {
        handledIds = pruned
      }

      const visible = filterCatchUpTasksByHandledIds(tasks, handledIds)
      const currentId = visible[0] !== undefined ? String(visible[0]._id) : undefined
      const errorStale = inlineError !== null && currentId !== errorTaskId
      if (errorStale) {
        setInlineError(null)
      }

      if (handledChanged || errorStale || fresh.length > 0) {
        publish()
      }

      const step = catchUpStackExhaustedLatchStep({
        totalTaskCount: tasks.length,
        visibleTaskCount: visible.length,
        inFlight,
        latchAlreadySent: exhaustedSent,
      })
      if (step.resetLatch) {
        exhaustedSent = false
      }
      if (step.shouldCallOnExhausted) {
        exhaustedSent = true
        return { shouldCallOnExhausted: true }
      }
      return { shouldCallOnExhausted: false }
    },
    getSnapshot: () => snapshot,
  }
}

export type CatchUpStackVariant = 'overdue' | 'dueToday'

export type CatchUpDueStatusLabels = {
  statusLabel: string
  sectionTitle: string
  progressLabel: string
}

const EMPTY_DUE_STATUS_LABELS: CatchUpDueStatusLabels = {
  statusLabel: '',
  sectionTitle: '',
  progressLabel: '',
}

const hasValidDueTime = (dueTime: number | null | undefined): dueTime is number =>
  typeof dueTime === 'number' && Number.isFinite(dueTime)

const getDaysOverdue = (dueTime: number, nowMs: number, timezone: string): number => {
  const dueDay = startOfLocalDay(dueTime, timezone)
  const today = startOfLocalDay(nowMs, timezone)
  let days = 0
  for (let cursor = dueDay; cursor < today; cursor = addLocalDays(cursor, 1, timezone)) {
    days += 1
  }
  return days
}

/** The shared **Late** label: "Late 2d" counts local days since the start; "Late" without a start. */
export const formatLateLabel = (dueTime: number | null | undefined, nowMs: number, timezone: string): string => {
  if (!hasValidDueTime(dueTime)) {
    return 'Late'
  }

  const daysOverdue = getDaysOverdue(dueTime, nowMs, timezone)
  return `Late ${daysOverdue}d`
}

const buildCatchUpStatusLabel = (
  dueTime: number | null | undefined,
  variant: CatchUpStackVariant,
  nowMs: number,
  timezone: string,
): string => {
  if (variant === 'dueToday') {
    if (!hasValidDueTime(dueTime) || isDayLevelDue(dueTime, timezone)) return 'Starts today'
    return `Starts today ${formatDisplayTime(dueTime, timezone)}`
  }

  return formatLateLabel(dueTime, nowMs, timezone)
}

const buildCatchUpSectionTitle = (variant: CatchUpStackVariant): string =>
  variant === 'dueToday' ? 'Starts today' : 'Late'

const buildCatchUpProgressLabel = (variant: CatchUpStackVariant, index: number, total: number): string =>
  variant === 'dueToday' ? `${index} of ${total} starting today` : `${index} of ${total} late tasks`

export const buildCatchUpDueStatusLabels = (
  input: {
    dueTime: number | null | undefined
    variant: CatchUpStackVariant
    index: number
    total: number
    nowMs: number
    timezone: string
  } | null,
): CatchUpDueStatusLabels => {
  if (!input) {
    return EMPTY_DUE_STATUS_LABELS
  }

  const { dueTime, variant, index, total, nowMs, timezone } = input

  return {
    statusLabel: buildCatchUpStatusLabel(dueTime, variant, nowMs, timezone),
    sectionTitle: buildCatchUpSectionTitle(variant),
    progressLabel: buildCatchUpProgressLabel(variant, index, total),
  }
}
