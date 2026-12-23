// Internal seam of Task edit persist; adapters/tests must not import.
import { assign, forEach, get, includes, isEqual, pick, trim } from 'lodash'
import { atLocalTime, getUserTimezone, startOfLocalDay } from '@karine/datetime'
import { parsePriority, Priority, type Task } from '@karine/types'
import { seriesState, type RecurrenceConfig as Recurrence } from '@karine/types/series'
import { recurrenceFromPersistence } from '../fromConvexTask'
import type { ShareStateQueryStatus } from '../taskEditChrome'

export type TaskFormValues = {
  title: string
  description: string
  tagIds: string[]
  priority: Priority
  dueDate: Date
  dueTime: Date
  recurrenceRrule: string | null
  teamId: string
}

export type TaskEditMappingSource = {
  title?: string | null
  description?: string | null
  tagIds?: string[] | null
  priority?: string | null
  dueTime?: number | null
  teamId?: string
  recurrence?: Recurrence | null
  externalSource?: Task['externalSource']
}

export const getEmptyFormValues = (): TaskFormValues => {
  const midnightToday = new Date(startOfLocalDay(Date.now(), getUserTimezone()))
  return {
    title: '',
    description: '',
    tagIds: [],
    priority: Priority.Neutral,
    dueDate: midnightToday,
    dueTime: midnightToday,
    recurrenceRrule: null,
    teamId: '',
  }
}

const resolveEditRecurrenceIsActive = (recurrenceRrule: string, existingRecurrence?: Recurrence): boolean => {
  if (!get(existingRecurrence, 'rrule')) return true
  return get(seriesState({ recurrence: existingRecurrence }), 'recurrenceOn')
}

const buildEditRecurrence = (
  recurrenceRrule: string | null,
  existingRecurrence?: Recurrence,
  timezone: string = getUserTimezone(),
): Recurrence | undefined => {
  if (recurrenceRrule) {
    return assign({}, recurrenceFromPersistence(existingRecurrence), {
      rrule: recurrenceRrule,
      timezone: get(existingRecurrence, 'timezone') || timezone,
      isActive: resolveEditRecurrenceIsActive(recurrenceRrule, existingRecurrence),
    })
  }
  return undefined
}

export const mapTaskToFormValues = (task: TaskEditMappingSource, now: Date): TaskFormValues => {
  const midnight = new Date(startOfLocalDay(now.getTime(), getUserTimezone()))
  const dueTime = get(task, 'dueTime')
  const due = dueTime ? new Date(dueTime) : null
  return {
    title: get(task, 'title') ?? '',
    description: get(task, 'description') ?? '',
    tagIds: get(task, 'tagIds') ?? [],
    priority: parsePriority(get(task, 'priority')),
    dueDate: due ?? midnight,
    dueTime: due ?? midnight,
    recurrenceRrule: get(task, ['recurrence', 'rrule']) ?? null,
    teamId: get(task, 'teamId') ?? '',
  }
}

const computeEditDueTimeMs = (
  value: Pick<TaskFormValues, 'dueDate' | 'dueTime'>,
  hasDueDate: boolean,
  timezone: string,
): number | null => {
  if (!hasDueDate) return null
  const dayStartMs = startOfLocalDay(value.dueDate.getTime(), timezone)
  const wallClock = {
    hour: value.dueTime.getHours(),
    minute: value.dueTime.getMinutes(),
  }
  if (isEqual(pick(wallClock, ['hour', 'minute']), { hour: 0, minute: 0 })) {
    return dayStartMs
  }
  return atLocalTime(dayStartMs, timezone, wallClock)
}

export type EditPendingSubmit = {
  values: TaskFormValues
  dueTimeMs: number | null
  recurrence: Recurrence | null | undefined
}

export const buildEditPendingSubmit = (
  value: TaskFormValues,
  hasDueDate: boolean,
  existingRecurrence?: Recurrence,
  timezone?: string,
): EditPendingSubmit => {
  const dueTimeMs = computeEditDueTimeMs(value, hasDueDate, timezone ?? getUserTimezone())
  const recurrence = hasDueDate ? buildEditRecurrence(value.recurrenceRrule, existingRecurrence, timezone) : null
  return { values: value, dueTimeMs, recurrence }
}

export type EditFormSnapshot = {
  formValues: {
    title: string
    description: string
    tagIds: string[]
    priority: Priority
    dueDate: Date
    dueTime: Date
    recurrenceRrule: string | null
    teamId: string
  }
  hasDueDate: boolean
}

type DirtyFieldClassification = {
  hasDelegateSafeChanges: boolean
  hasOwnerOnlyChanges: boolean
}

export const classifyEditDirtyFields = (
  current: EditFormSnapshot,
  snapshot: EditFormSnapshot,
): DirtyFieldClassification => {
  const hasDelegateSafeChanges =
    current.formValues.title !== snapshot.formValues.title ||
    current.formValues.description !== snapshot.formValues.description ||
    !isEqual(current.formValues.tagIds, snapshot.formValues.tagIds) ||
    current.hasDueDate !== snapshot.hasDueDate ||
    !isEqual(current.formValues.dueDate, snapshot.formValues.dueDate) ||
    !isEqual(current.formValues.dueTime, snapshot.formValues.dueTime)

  const hasOwnerOnlyChanges =
    current.formValues.priority !== snapshot.formValues.priority ||
    current.formValues.teamId !== snapshot.formValues.teamId ||
    current.formValues.recurrenceRrule !== snapshot.formValues.recurrenceRrule

  return {
    hasDelegateSafeChanges,
    hasOwnerOnlyChanges,
  }
}

export type EditSaveMode = {
  blockOwnerPayloadAutosave: boolean
  isDelegateEdit: boolean
}

export type RecurrenceScopeDecision = 'thisOccurrence' | 'thisAndAllNext'

export type EditSaveDecision =
  | { kind: 'noop' }
  | { kind: 'blocked' }
  | { kind: 'delegate_safe'; hasOwnerOnlyChanges: boolean }
  | { kind: 'owner' }

export const resolveEditSaveDecision = (args: {
  canSave: boolean
  current: EditFormSnapshot
  snapshot: EditFormSnapshot | null
  forceDelegateSafeOnly?: boolean
  blockOwnerPayloadAutosave: boolean
  isDelegateEdit: boolean
  recurrenceIsActive: boolean
  existingRecurrence?: Recurrence
}): EditSaveDecision => {
  if (!args.canSave) return { kind: 'blocked' }

  if (
    args.current.hasDueDate &&
    get(args.existingRecurrence, 'rrule') &&
    !get(args.current.formValues, 'recurrenceRrule')
  ) {
    return { kind: 'blocked' }
  }

  if (
    !args.current.hasDueDate &&
    args.recurrenceIsActive &&
    trim(get(args.current.formValues, 'recurrenceRrule') ?? '') !== ''
  ) {
    return { kind: 'blocked' }
  }

  const snapshot = args.snapshot
  if (
    snapshot &&
    isEqual(args.current.formValues, snapshot.formValues) &&
    args.current.hasDueDate === snapshot.hasDueDate
  ) {
    return { kind: 'noop' }
  }

  const classification = snapshot
    ? classifyEditDirtyFields(args.current, snapshot)
    : { hasDelegateSafeChanges: true, hasOwnerOnlyChanges: true }

  const delegateSafeOnly = get(args, 'forceDelegateSafeOnly') === true || args.blockOwnerPayloadAutosave

  if (delegateSafeOnly) {
    if (!classification.hasDelegateSafeChanges) {
      return classification.hasOwnerOnlyChanges ? { kind: 'blocked' } : { kind: 'noop' }
    }
    return { kind: 'delegate_safe', hasOwnerOnlyChanges: classification.hasOwnerOnlyChanges }
  }

  return { kind: 'owner' }
}

type EditSaveDelegateArgs = {
  taskId: string
  title: string
  description: string
  tagIds: string[]
  dueTime?: number | null
}

type EditSaveOwnerArgs = EditSaveDelegateArgs & {
  priority: TaskFormValues['priority']
  recurrence: Recurrence | null | undefined
  teamId: string
}

export type EditSaveMutationArgs = EditSaveDelegateArgs | EditSaveOwnerArgs

type EditSavePlan =
  | { kind: 'skip'; outcome: 'noop' | 'blocked' }
  | { kind: 'mutate'; args: EditSaveMutationArgs; outcomeIfSaved: 'saved' | 'partial_saved' }

export type EditSaveSnapshot = {
  formValues: TaskFormValues
  hasDueDate: boolean
}

export type EditSaveResponse = {
  title?: string | null
  tagIds?: string[] | null
}

export type EditSaveApplied = {
  snapshot: EditSaveSnapshot
  patches: Partial<Pick<TaskFormValues, 'title' | 'tagIds'>>
  outcome: 'saved' | 'partial_saved'
}

const isVirtualDueUnchanged = (args: {
  isVirtualOccurrence: boolean
  values: TaskFormValues
  hasDueDate: boolean
  snapshot: EditSaveSnapshot | null
}): boolean => {
  if (!args.isVirtualOccurrence) return false
  const snapshot = args.snapshot
  if (!snapshot) return false
  return (
    args.hasDueDate === snapshot.hasDueDate &&
    isEqual(args.values.dueDate, snapshot.formValues.dueDate) &&
    isEqual(args.values.dueTime, snapshot.formValues.dueTime)
  )
}

const buildDelegateArgs = (
  taskId: string,
  values: TaskFormValues,
  dueTimeMs: number | null,
  omitDueTime: boolean,
): EditSaveDelegateArgs =>
  assign({ taskId }, pick(values, ['title', 'description', 'tagIds']), omitDueTime ? {} : { dueTime: dueTimeMs })

export const planEditSave = (args: {
  decision: EditSaveDecision
  values: TaskFormValues
  hasDueDate: boolean
  baseTaskId: string | undefined
  isVirtualOccurrence: boolean
  snapshot: EditSaveSnapshot | null
  isDelegateEdit: boolean
  existingRecurrence?: Recurrence
}): EditSavePlan => {
  if (args.decision.kind === 'noop' || args.decision.kind === 'blocked') {
    return { kind: 'skip', outcome: args.decision.kind }
  }

  if (!args.baseTaskId) {
    return { kind: 'skip', outcome: 'blocked' }
  }

  const pending = buildEditPendingSubmit(args.values, args.hasDueDate, args.existingRecurrence)
  const omitDueTime = isVirtualDueUnchanged(args)
  const sendDelegate = args.decision.kind === 'delegate_safe' || (args.decision.kind === 'owner' && args.isDelegateEdit)

  if (sendDelegate) {
    return {
      kind: 'mutate',
      args: buildDelegateArgs(args.baseTaskId, args.values, pending.dueTimeMs, omitDueTime),
      outcomeIfSaved:
        args.decision.kind === 'delegate_safe' && args.decision.hasOwnerOnlyChanges ? 'partial_saved' : 'saved',
    }
  }

  return {
    kind: 'mutate',
    args: assign(buildDelegateArgs(args.baseTaskId, args.values, pending.dueTimeMs, omitDueTime), {
      priority: args.values.priority,
      recurrence: pending.recurrence,
      teamId: args.values.teamId,
    }),
    outcomeIfSaved: 'saved',
  }
}

export const applyEditSaveResponse = (args: {
  mode: 'delegate_safe' | 'owner'
  submitted: TaskFormValues
  hasDueDate: boolean
  previousSnapshot: EditSaveSnapshot | null
  updated: EditSaveResponse | null
  hasOwnerOnlyChanges: boolean
}): EditSaveApplied => {
  const nextTitle = typeof args.updated?.title === 'string' ? args.updated.title : args.submitted.title
  const nextTagIds = args.updated?.tagIds !== undefined ? (args.updated.tagIds ?? []) : args.submitted.tagIds

  const patches: Partial<Pick<TaskFormValues, 'title' | 'tagIds'>> = {}
  if (typeof args.updated?.title === 'string') {
    patches.title = args.updated.title
  }
  if (args.updated?.tagIds !== undefined) {
    patches.tagIds = args.updated.tagIds ?? []
  }

  const mergedValues: TaskFormValues = assign({}, args.submitted, {
    title: nextTitle,
    tagIds: nextTagIds,
  })

  const snapshot: EditSaveSnapshot =
    args.mode === 'delegate_safe' && args.previousSnapshot
      ? {
          formValues: assign({}, args.previousSnapshot.formValues, {
            title: nextTitle,
            description: args.submitted.description,
            tagIds: nextTagIds,
            dueDate: args.submitted.dueDate,
            dueTime: args.submitted.dueTime,
          }),
          hasDueDate: args.hasDueDate,
        }
      : { formValues: mergedValues, hasDueDate: args.hasDueDate }

  return {
    snapshot,
    patches,
    outcome: args.mode === 'delegate_safe' && args.hasOwnerOnlyChanges ? 'partial_saved' : 'saved',
  }
}

export type EditLeaveFlushResult =
  | 'deferred'
  | 'flushed'
  | 'noop'
  | 'partial_flushed_needs_confirm'
  | 'save_error'
  | 'scope_needed'

export type EditSubmitOutcome = 'saved' | 'noop' | 'blocked' | 'scope_needed' | 'partial_saved' | 'error'

const resolveDelegateSafeFlushResult = (
  flushAction: EditLeaveFlushResult,
  outcome: EditSubmitOutcome,
): EditLeaveFlushResult => {
  if (flushAction === 'partial_flushed_needs_confirm') {
    if (outcome === 'partial_saved' || outcome === 'error') {
      return 'partial_flushed_needs_confirm'
    }
    if (outcome === 'saved' || outcome === 'noop') return 'flushed'
    return flushAction
  }

  if (outcome === 'error') return 'partial_flushed_needs_confirm'
  return flushAction
}

const resolveOwnerFlushResult = (
  flushAction: EditLeaveFlushResult,
  outcome: EditSubmitOutcome,
): EditLeaveFlushResult => {
  if (outcome === 'scope_needed') return 'scope_needed'
  if (outcome === 'error') return 'save_error'
  if (outcome === 'noop') return 'noop'
  return flushAction
}

const resolveEditFlushAction = (args: {
  mode: 'create' | 'edit'
  shareStateStatus: ShareStateQueryStatus
  hasUnsavedChanges: boolean
  blockOwnerPayloadAutosave: boolean
  dirtyClassification: DirtyFieldClassification | null
}): EditLeaveFlushResult => {
  if (args.mode !== 'edit') return 'noop'
  if (!args.hasUnsavedChanges) return 'noop'

  if (!args.blockOwnerPayloadAutosave) return 'flushed'

  const classification = args.dirtyClassification
  if (!classification) return 'deferred'

  if (classification.hasDelegateSafeChanges) {
    if (classification.hasOwnerOnlyChanges) return 'partial_flushed_needs_confirm'
    return 'flushed'
  }

  if (classification.hasOwnerOnlyChanges) return 'deferred'
  return 'noop'
}

export const EDIT_LEAVE_PENDING_TIMEOUT_MS = 8000

type EditLeaveAttemptOutcome =
  | 'allow_leave'
  | 'stay_for_scope'
  | 'stay_for_failed_save'
  | 'block_for_pending_share_flush'
  | 'confirm_partial_flush'

const resolveEditLeaveAttemptOutcome = (flushResult: EditLeaveFlushResult): EditLeaveAttemptOutcome => {
  if (flushResult === 'partial_flushed_needs_confirm') return 'confirm_partial_flush'
  if (flushResult === 'scope_needed') return 'stay_for_scope'
  if (flushResult === 'save_error') return 'stay_for_failed_save'
  if (flushResult === 'deferred') return 'block_for_pending_share_flush'
  return 'allow_leave'
}

type FlushPendingSavePlan =
  | { action: 'return'; result: EditLeaveFlushResult }
  | { action: 'scope_needed' }
  | { action: 'flush'; delegateSafeOnly: boolean; flushAction: EditLeaveFlushResult }

export const resolveFlushPendingSavePlan = (args: {
  shareStateStatus: ShareStateQueryStatus
  hasUnsavedChanges: boolean
  blockOwnerPayloadAutosave: boolean
  dirtyClassification: DirtyFieldClassification | null
  isDelegateEdit: boolean
  recurrenceIsActive: boolean
  isVirtualOccurrence: boolean
  hasScopeDecision: boolean
}): FlushPendingSavePlan => {
  const flushAction = resolveEditFlushAction({
    mode: 'edit',
    shareStateStatus: args.shareStateStatus,
    hasUnsavedChanges: args.hasUnsavedChanges,
    blockOwnerPayloadAutosave: args.blockOwnerPayloadAutosave,
    dirtyClassification: args.dirtyClassification,
  })

  if (flushAction === 'deferred') {
    return { action: 'return', result: 'deferred' }
  }

  if (flushAction === 'noop') {
    return { action: 'return', result: 'noop' }
  }

  return {
    action: 'flush',
    delegateSafeOnly: args.blockOwnerPayloadAutosave,
    flushAction,
  }
}

export const resolveFlushPendingSaveResult = (
  flushAction: EditLeaveFlushResult,
  outcome: EditSubmitOutcome,
  delegateSafeOnly: boolean,
): EditLeaveFlushResult => {
  if (delegateSafeOnly) {
    return resolveDelegateSafeFlushResult(flushAction, outcome)
  }
  return resolveOwnerFlushResult(flushAction, outcome)
}

export const shouldScheduleDebouncedAutosave = (args: {
  blockOwnerPayloadAutosave: boolean
  current: EditFormSnapshot
  snapshot: EditFormSnapshot | null
}): boolean => {
  if (!args.blockOwnerPayloadAutosave) return true
  if (!args.snapshot) return false
  return classifyEditDirtyFields(args.current, args.snapshot).hasDelegateSafeChanges
}

const isPendingLeaveTimeoutDue = (args: {
  blockedLeaveSince: number | null
  now: number
  timeoutMs?: number
}): boolean => {
  const timeoutMs = args.timeoutMs ?? EDIT_LEAVE_PENDING_TIMEOUT_MS
  if (args.blockedLeaveSince === null) return false
  return args.now - args.blockedLeaveSince >= timeoutMs
}

const shouldResumeBlockedLeaveAfterQueuedFlush = (outcome: EditSubmitOutcome): boolean =>
  outcome === 'saved' || outcome === 'noop'

const shouldClearBlockedLeaveAfterQueuedFlush = (outcome: EditSubmitOutcome): boolean =>
  includes(['scope_needed', 'error', 'blocked', 'partial_saved'], outcome)

export const shouldNotifyQueuedFlushSettled = (outcome: EditSubmitOutcome): boolean =>
  shouldResumeBlockedLeaveAfterQueuedFlush(outcome) || shouldClearBlockedLeaveAfterQueuedFlush(outcome)

const shouldIgnoreConcurrentLeaveAttempt = (args: { isLeaving: boolean; isFlushing: boolean }): boolean =>
  args.isLeaving || args.isFlushing

const shouldPreventRemoveDuringFlush = (args: { isLeaving: boolean; isFlushing: boolean }): boolean =>
  args.isFlushing && !args.isLeaving

type LeaveSession = {
  isLeaving: boolean
  isFlushing: boolean
  blockedLeave: boolean
  blockedLeaveSince: number | null
  pendingLeaveAlertShown: boolean
  leaveAfterScope: boolean
}

type LeaveEffect =
  | { type: 'start_flush' }
  | { type: 'show_owner_fields_loss_alert' }
  | { type: 'navigate_away' }
  | { type: 'prevent_remove' }
  | { type: 'arm_timeout' }

type LeaveEvent =
  | { type: 'leave_attempt_start' }
  | { type: 'leave_attempt_flush_done'; flushResult: EditLeaveFlushResult; now?: number }
  | { type: 'before_remove' }
  | { type: 'timeout_tick'; now: number }
  | { type: 'queued_flush_settled'; outcome: EditSubmitOutcome }
  | { type: 'owner_loss_alert_leave' }
  | { type: 'clear_leave_after_scope' }
  | { type: 'navigation_started' }

type ApplyLeaveEventResult = {
  session: LeaveSession
  effects: LeaveEffect[]
  meta?: {
    leaveAllowed?: boolean
    shouldAttemptLeave?: boolean
    allowNavigation?: boolean
  }
}

const createLeaveSession = (): LeaveSession => ({
  isLeaving: false,
  isFlushing: false,
  blockedLeave: false,
  blockedLeaveSince: null,
  pendingLeaveAlertShown: false,
  leaveAfterScope: false,
})

const clearBlockedLeaveSession = (session: LeaveSession): LeaveSession =>
  assign({}, session, {
    blockedLeave: false,
    blockedLeaveSince: null,
    pendingLeaveAlertShown: false,
    leaveAfterScope: false,
  })

const applyLeaveEvent = (session: LeaveSession, event: LeaveEvent): ApplyLeaveEventResult => {
  switch (event.type) {
    case 'leave_attempt_start': {
      if (shouldIgnoreConcurrentLeaveAttempt({ isLeaving: session.isLeaving, isFlushing: session.isFlushing })) {
        return { session, effects: [] }
      }

      return {
        session: assign({}, session, { isFlushing: true }),
        effects: [{ type: 'start_flush' }],
      }
    }

    case 'leave_attempt_flush_done': {
      const leaveOutcome = resolveEditLeaveAttemptOutcome(event.flushResult)
      const now = event.now ?? Date.now()
      let nextSession: LeaveSession = assign({}, session, { isFlushing: false })
      const effects: LeaveEffect[] = []

      if (leaveOutcome === 'confirm_partial_flush') {
        return {
          session: nextSession,
          effects: [{ type: 'show_owner_fields_loss_alert' }],
          meta: { leaveAllowed: false },
        }
      }

      if (leaveOutcome === 'stay_for_scope') {
        return {
          session: assign({}, nextSession, { leaveAfterScope: true }),
          effects: [],
          meta: { leaveAllowed: false },
        }
      }

      if (leaveOutcome === 'stay_for_failed_save') {
        return { session: nextSession, effects: [], meta: { leaveAllowed: false } }
      }

      if (leaveOutcome === 'block_for_pending_share_flush') {
        nextSession = assign({}, nextSession, {
          blockedLeave: true,
          blockedLeaveSince: nextSession.blockedLeaveSince ?? now,
        })
        effects.push({ type: 'arm_timeout' })
        return { session: nextSession, effects, meta: { leaveAllowed: false } }
      }

      nextSession = clearBlockedLeaveSession(nextSession)
      return { session: nextSession, effects, meta: { leaveAllowed: true } }
    }

    case 'before_remove': {
      if (session.isLeaving) {
        return { session, effects: [], meta: { allowNavigation: true } }
      }

      if (shouldPreventRemoveDuringFlush({ isLeaving: session.isLeaving, isFlushing: session.isFlushing })) {
        return { session, effects: [{ type: 'prevent_remove' }] }
      }

      return {
        session,
        effects: [{ type: 'prevent_remove' }],
        meta: { shouldAttemptLeave: true },
      }
    }

    case 'timeout_tick': {
      if (!session.blockedLeave || session.pendingLeaveAlertShown) {
        return { session, effects: [] }
      }

      if (
        !isPendingLeaveTimeoutDue({
          blockedLeaveSince: session.blockedLeaveSince,
          now: event.now,
        })
      ) {
        return { session, effects: [] }
      }

      return {
        session: assign({}, session, { pendingLeaveAlertShown: true }),
        effects: [{ type: 'show_owner_fields_loss_alert' }],
      }
    }

    case 'queued_flush_settled': {
      if (!session.blockedLeave) {
        return { session, effects: [] }
      }

      if (shouldClearBlockedLeaveAfterQueuedFlush(event.outcome)) {
        return { session: clearBlockedLeaveSession(session), effects: [] }
      }

      if (!shouldResumeBlockedLeaveAfterQueuedFlush(event.outcome)) {
        return { session, effects: [] }
      }

      return {
        session,
        effects: [],
        meta: { shouldAttemptLeave: true },
      }
    }

    case 'owner_loss_alert_leave': {
      return {
        session: clearBlockedLeaveSession(session),
        effects: [{ type: 'navigate_away' }],
      }
    }

    case 'clear_leave_after_scope': {
      return { session: assign({}, session, { leaveAfterScope: false }), effects: [] }
    }

    case 'navigation_started': {
      return { session: assign({}, session, { isLeaving: true }), effects: [] }
    }

    default:
      return { session, effects: [] }
  }
}

export type TaskEditLeaveHost = {
  flush: () => Promise<EditLeaveFlushResult>
  navigateAway: () => void
  presentOwnerLoss: (onLeave: () => void) => void
  now?: number
}

export type TaskEditLeaveController = {
  saveRecurrenceExplicit: (save: () => void) => void
  leaveAfterRecurrenceDiscard: (args: { discard: () => void; navigateAway: () => void }) => void
  completeLeaveAfterScope: (outcome: EditSubmitOutcome | undefined, host: TaskEditLeaveHost) => Promise<void>
  dismissScope: (dismiss: () => void) => void
}

const leaveSessions = new WeakMap<TaskEditLeaveController, LeaveSession>()

const getLeaveSession = (controller: TaskEditLeaveController): LeaveSession =>
  leaveSessions.get(controller) ?? createLeaveSession()

const setLeaveSession = (controller: TaskEditLeaveController, session: LeaveSession): void => {
  leaveSessions.set(controller, session)
}

const commitLeaveNavigation = (controller: TaskEditLeaveController): void => {
  setLeaveSession(controller, applyLeaveEvent(getLeaveSession(controller), { type: 'navigation_started' }).session)
}

const presentLeaveEffects = (
  effects: LeaveEffect[],
  controller: TaskEditLeaveController,
  host: TaskEditLeaveHost,
): void => {
  forEach(effects, (effect) => {
    if (effect.type === 'show_owner_fields_loss_alert') {
      host.presentOwnerLoss(() => {
        const confirmed = applyLeaveEvent(getLeaveSession(controller), { type: 'owner_loss_alert_leave' })
        setLeaveSession(controller, confirmed.session)
        commitLeaveNavigation(controller)
        host.navigateAway()
      })
      return
    }
    if (effect.type === 'navigate_away') {
      commitLeaveNavigation(controller)
      host.navigateAway()
    }
  })
}

export const attemptTaskEditLeave = async (
  controller: TaskEditLeaveController,
  host: TaskEditLeaveHost,
): Promise<boolean> => {
  const start = applyLeaveEvent(getLeaveSession(controller), { type: 'leave_attempt_start' })
  setLeaveSession(controller, start.session)
  if (start.effects.length === 0) {
    return false
  }

  try {
    const flushResult = await host.flush()
    const done = applyLeaveEvent(start.session, {
      type: 'leave_attempt_flush_done',
      flushResult,
      now: host.now,
    })
    setLeaveSession(controller, done.session)
    presentLeaveEffects(done.effects, controller, host)
    if (get(done, ['meta', 'leaveAllowed']) !== true) return false
    commitLeaveNavigation(controller)
    host.navigateAway()
    return true
  } catch {
    const nextSession =
      get(start.session, 'isFlushing') === true ? assign({}, start.session, { isFlushing: false }) : start.session
    setLeaveSession(controller, nextSession)
    return false
  }
}

export type TaskEditLeaveBeforeRemoveEvent = {
  actionType: unknown
  preventDefault: () => void
  resume: () => void
}

export const handleTaskEditLeaveBeforeRemove = (
  controller: TaskEditLeaveController,
  event: TaskEditLeaveBeforeRemoveEvent,
  host: TaskEditLeaveHost,
): void => {
  if (event.actionType === 'REPLACE') {
    commitLeaveNavigation(controller)
    return
  }

  const beforeRemove = applyLeaveEvent(getLeaveSession(controller), { type: 'before_remove' })
  if (get(beforeRemove, ['meta', 'allowNavigation']) === true) {
    return
  }

  forEach(beforeRemove.effects, (effect) => {
    if (effect.type === 'prevent_remove') {
      event.preventDefault()
    }
  })

  if (get(beforeRemove, ['meta', 'shouldAttemptLeave']) !== true) {
    return
  }

  void attemptTaskEditLeave(controller, assign({}, host, { navigateAway: event.resume }))
}

export const notifyTaskEditLeaveQueuedFlushSettled = (
  controller: TaskEditLeaveController,
  outcome: EditSubmitOutcome,
  host: TaskEditLeaveHost,
): void => {
  const settled = applyLeaveEvent(getLeaveSession(controller), { type: 'queued_flush_settled', outcome })
  setLeaveSession(controller, settled.session)
  if (get(settled, ['meta', 'shouldAttemptLeave']) === true) {
    void attemptTaskEditLeave(controller, host)
    return
  }
  presentLeaveEffects(settled.effects, controller, host)
}

export const startTaskEditLeaveTimeoutWatch = (
  controller: TaskEditLeaveController,
  host: TaskEditLeaveHost,
  options?: { intervalMs?: number; now?: () => number },
): (() => void) => {
  const now = options?.now ?? Date.now
  const intervalMs = options?.intervalMs ?? 500
  const timer = setInterval(() => {
    const ticked = applyLeaveEvent(getLeaveSession(controller), { type: 'timeout_tick', now: now() })
    setLeaveSession(controller, ticked.session)
    presentLeaveEffects(ticked.effects, controller, host)
  }, intervalMs)
  return () => clearInterval(timer)
}

const cancelTaskEditLeaveAfterScope = (controller: TaskEditLeaveController): void => {
  setLeaveSession(controller, applyLeaveEvent(getLeaveSession(controller), { type: 'clear_leave_after_scope' }).session)
}

const completeTaskEditLeaveAfterScope = async (
  controller: TaskEditLeaveController,
  outcome: EditSubmitOutcome | undefined,
  host: TaskEditLeaveHost,
): Promise<void> => {
  if (!includes(['saved', 'partial_saved', 'noop'], outcome)) return
  if (get(getLeaveSession(controller), 'leaveAfterScope') !== true) return
  await attemptTaskEditLeave(controller, host)
}

const saveTaskEditRecurrenceExplicit = (controller: TaskEditLeaveController, save: () => void): void => {
  cancelTaskEditLeaveAfterScope(controller)
  save()
}

const dismissTaskEditLeaveScope = (controller: TaskEditLeaveController, dismiss: () => void): void => {
  cancelTaskEditLeaveAfterScope(controller)
  dismiss()
}

const leaveAfterTaskEditRecurrenceDiscard = (
  controller: TaskEditLeaveController,
  host: { discard: () => void; navigateAway: () => void },
): void => {
  host.discard()
  commitLeaveNavigation(controller)
  host.navigateAway()
}

export const createTaskEditLeaveController = (): TaskEditLeaveController => {
  const controller: TaskEditLeaveController = {
    saveRecurrenceExplicit: (save) => {
      saveTaskEditRecurrenceExplicit(controller, save)
    },
    leaveAfterRecurrenceDiscard: (args) => {
      leaveAfterTaskEditRecurrenceDiscard(controller, args)
    },
    completeLeaveAfterScope: (outcome, host) => completeTaskEditLeaveAfterScope(controller, outcome, host),
    dismissScope: (dismiss) => {
      dismissTaskEditLeaveScope(controller, dismiss)
    },
  }
  leaveSessions.set(controller, createLeaveSession())
  return controller
}

export type RecurrenceDiscardConfirmButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  role: 'cancel' | 'confirm'
}

export type RecurrenceDiscardConfirm = {
  title: string
  body: string
  buttons: RecurrenceDiscardConfirmButton[]
}

type TaskEditRecurrenceDiscardAdapters = {
  presentConfirm: (confirm: RecurrenceDiscardConfirm) => Promise<boolean>
  discard: () => void
  navigateAway: () => void
}

export type TaskEditRecurrenceDiscardResult = { skipped: true } | { discarded: true }

const RECURRENCE_DISCARD_CONFIRM: RecurrenceDiscardConfirm = {
  title: 'Discard changes?',
  body: 'This occurrence will not be updated.',
  buttons: [
    { text: 'Cancel', style: 'cancel', role: 'cancel' },
    { text: 'Discard', style: 'destructive', role: 'confirm' },
  ],
}

export const runTaskEditRecurrenceDiscard = async (
  controller: TaskEditLeaveController,
  adapters: TaskEditRecurrenceDiscardAdapters,
): Promise<TaskEditRecurrenceDiscardResult> => {
  const confirmed = await adapters.presentConfirm(RECURRENCE_DISCARD_CONFIRM)
  if (!confirmed) {
    return { skipped: true }
  }

  controller.leaveAfterRecurrenceDiscard({
    discard: adapters.discard,
    navigateAway: adapters.navigateAway,
  })
  return { discarded: true }
}
