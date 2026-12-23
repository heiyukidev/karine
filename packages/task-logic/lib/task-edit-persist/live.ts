// Implementation of Task edit persist live session; adapters/tests must not import.
import { assign, filter, forEach, get, isEmpty, isEqual, keys, omit, pick, pickBy, some } from 'lodash'
import type { Task } from '@karine/types'
import {
  seriesState,
  type SeriesState,
  type RecurrenceConfig,
  occurrenceRef,
  occurrenceWriteArgs,
  sameOccurrenceIdentity,
} from '@karine/types/series'
import { recurrenceFromPersistence } from '../fromConvexTask'
import type { ShareStateQueryStatus, TaskEditShareRole } from '../taskEditChrome'
import { deriveTagsFromTitle, parseHashTokenSpans, type TagTitleEntry } from '../titleTags'
import {
  applyEditSaveResponse,
  attemptTaskEditLeave,
  buildEditPendingSubmit,
  classifyEditDirtyFields,
  createTaskEditLeaveController,
  getEmptyFormValues,
  handleTaskEditLeaveBeforeRemove,
  mapTaskToFormValues,
  notifyTaskEditLeaveQueuedFlushSettled,
  planEditSave,
  resolveEditSaveDecision,
  resolveFlushPendingSavePlan,
  resolveFlushPendingSaveResult,
  runTaskEditRecurrenceDiscard,
  shouldNotifyQueuedFlushSettled,
  shouldScheduleDebouncedAutosave as shouldScheduleBlockedOwnerAutosave,
  startTaskEditLeaveTimeoutWatch,
  type EditFormSnapshot,
  type EditLeaveFlushResult,
  type EditPendingSubmit,
  type EditSaveApplied,
  type EditSaveDecision,
  type EditSaveMode,
  type EditSaveMutationArgs,
  type EditSaveResponse,
  type EditSaveSnapshot,
  type EditSubmitOutcome,
  type RecurrenceDiscardConfirm,
  type RecurrenceScopeDecision,
  type TaskEditLeaveBeforeRemoveEvent,
  type TaskEditLeaveHost,
  type TaskEditMappingSource,
  type TaskEditRecurrenceDiscardResult,
  type TaskFormValues,
} from './impl'

export {
  EDIT_LEAVE_PENDING_TIMEOUT_MS,
  type RecurrenceDiscardConfirm,
  type RecurrenceDiscardConfirmButton,
  type TaskEditLeaveBeforeRemoveEvent,
  type TaskEditRecurrenceDiscardResult,
} from './impl'
export type {
  EditFormSnapshot,
  EditLeaveFlushResult,
  EditSaveMode,
  EditSaveMutationArgs,
  EditSubmitOutcome,
  RecurrenceScopeDecision,
  TaskFormValues,
} from './impl'

const resolveTaskEditSaveMode = (args: {
  shareRole: TaskEditShareRole
  cachedDelegateEdit?: boolean
  status: ShareStateQueryStatus
}): EditSaveMode => {
  const shareRole = args.shareRole
  if (get(shareRole, 'isShareStatePending') === true) {
    return { blockOwnerPayloadAutosave: true, isDelegateEdit: false }
  }

  if (get(shareRole, 'isDelegate') === true) {
    return { blockOwnerPayloadAutosave: false, isDelegateEdit: true }
  }

  if (get(shareRole, 'isOwner') === true) {
    return { blockOwnerPayloadAutosave: false, isDelegateEdit: false }
  }

  if (args.status === 'error') {
    if (args.cachedDelegateEdit === true) {
      return { blockOwnerPayloadAutosave: false, isDelegateEdit: true }
    }
    return { blockOwnerPayloadAutosave: true, isDelegateEdit: false }
  }

  return { blockOwnerPayloadAutosave: false, isDelegateEdit: false }
}

const shouldDeferTaskEditSaveFlush = (shareRole: TaskEditShareRole): boolean =>
  get(shareRole, 'isShareStatePending') === true

const shouldExecuteQueuedTaskEditFlush = (args: {
  hadQueuedFlush: boolean
  wasShareStatePending: boolean
  isShareStatePending: boolean
}): boolean => args.hadQueuedFlush && args.wasShareStatePending && !args.isShareStatePending

type TaskEditPersistSession = {
  cachedDelegateEdit: boolean
  queuedFlush: boolean
  wasShareStatePending: boolean
  openedTaskId: string
  baseTaskId?: string
  isVirtualOccurrence: boolean
  occurrenceDueTime?: number
  existingRecurrence?: RecurrenceConfig
  openedSeriesState: SeriesState
}

const emptyOpenedSeriesState = (): SeriesState => seriesState({ recurrence: undefined }, Date.now())

const sessionRecurrenceIsActive = (session: TaskEditPersistSession): boolean =>
  get(session, ['openedSeriesState', 'recurrenceOn']) === true

const sessionWithoutRecurrence = (session: TaskEditPersistSession): TaskEditPersistSession =>
  assign({}, session, {
    existingRecurrence: undefined,
    openedSeriesState: emptyOpenedSeriesState(),
  })

const forgetOpenedRecurrence = (applied: TaskEditPersistLiveApply): TaskEditPersistLiveApply => {
  if (applied.outcome !== 'saved' && applied.outcome !== 'partial_saved') return applied
  return assign({}, applied, {
    live: assign({}, applied.live, {
      session: sessionWithoutRecurrence(applied.live.session),
    }),
  })
}

const createTaskEditPersistSession = (shareRole?: TaskEditShareRole): TaskEditPersistSession => ({
  cachedDelegateEdit: false,
  queuedFlush: false,
  wasShareStatePending: get(shareRole, 'isShareStatePending') === true,
  openedTaskId: '',
  isVirtualOccurrence: false,
  openedSeriesState: emptyOpenedSeriesState(),
})

const syncTaskEditPersistOpened = (
  session: TaskEditPersistSession,
  parsed: TaskEditPersistOpenedParsed,
  existingRecurrence?: RecurrenceConfig,
  externalSource?: Task['externalSource'],
): TaskEditPersistSession =>
  assign({}, session, {
    openedTaskId: parsed.openedTaskId,
    baseTaskId: parsed.baseTaskId,
    isVirtualOccurrence: parsed.isVirtualOccurrence,
    occurrenceDueTime: parsed.occurrenceDueTime,
    existingRecurrence,
    openedSeriesState: seriesState({ recurrence: existingRecurrence, externalSource }, Date.now()),
  })

const syncTaskEditPersistShare = (
  session: TaskEditPersistSession,
  args: {
    shareRole: TaskEditShareRole
    status: ShareStateQueryStatus
    canDelegateEdit?: boolean
  },
): { session: TaskEditPersistSession; saveMode: EditSaveMode } => {
  const cachedDelegateEdit =
    session.cachedDelegateEdit || get(args.shareRole, 'isDelegate') === true || args.canDelegateEdit === true
  const next = assign({}, session, { cachedDelegateEdit })
  return {
    session: next,
    saveMode: resolveTaskEditSaveMode({
      shareRole: args.shareRole,
      cachedDelegateEdit,
      status: args.status,
    }),
  }
}

const markTaskEditQueuedFlush = (session: TaskEditPersistSession): TaskEditPersistSession =>
  assign({}, session, { queuedFlush: true })

const tickTaskEditQueuedFlush = (
  session: TaskEditPersistSession,
  shareRole: TaskEditShareRole,
): { session: TaskEditPersistSession; shouldExecute: boolean } => {
  const isShareStatePending = get(shareRole, 'isShareStatePending') === true
  const shouldExecute = shouldExecuteQueuedTaskEditFlush({
    hadQueuedFlush: session.queuedFlush,
    wasShareStatePending: session.wasShareStatePending,
    isShareStatePending,
  })
  return {
    session: assign({}, session, {
      queuedFlush: shouldExecute ? false : session.queuedFlush,
      wasShareStatePending: isShareStatePending,
    }),
    shouldExecute,
  }
}

type TaskEditPersistLive = {
  session: TaskEditPersistSession
  snapshot: EditSaveSnapshot | null
  pendingSubmit: EditPendingSubmit | null
  scopeDecision: RecurrenceScopeDecision | null
  needsScopeDecision: boolean
  absorbNextFormChange: boolean
}

const createTaskEditPersistLive = (shareRole?: TaskEditShareRole): TaskEditPersistLive => ({
  session: createTaskEditPersistSession(shareRole),
  snapshot: null,
  pendingSubmit: null,
  scopeDecision: null,
  needsScopeDecision: false,
  absorbNextFormChange: false,
})

const syncTaskEditPersistLiveShare = (
  live: TaskEditPersistLive,
  args: {
    shareRole: TaskEditShareRole
    status: ShareStateQueryStatus
    canDelegateEdit?: boolean
  },
): { live: TaskEditPersistLive; saveMode: EditSaveMode } => {
  const synced = syncTaskEditPersistShare(live.session, args)
  return { live: assign({}, live, { session: synced.session }), saveMode: synced.saveMode }
}

const absorbTaskEditPersistLiveOpened = (
  live: TaskEditPersistLive,
  args: {
    parsed: TaskEditPersistOpenedParsed
    existingRecurrence?: RecurrenceConfig
    externalSource?: Task['externalSource']
  },
): TaskEditPersistLive =>
  assign({}, live, {
    session: syncTaskEditPersistOpened(live.session, args.parsed, args.existingRecurrence, args.externalSource),
  })

const resetTaskEditPersistLiveOpened = (
  live: TaskEditPersistLive,
  args: {
    mapped: TaskFormValues
    hasDueDate: boolean
    parsed: TaskEditPersistOpenedParsed
    existingRecurrence?: RecurrenceConfig
    externalSource?: Task['externalSource']
  },
): TaskEditPersistLive =>
  assign({}, live, {
    session: syncTaskEditPersistOpened(live.session, args.parsed, args.existingRecurrence, args.externalSource),
    snapshot: { formValues: args.mapped, hasDueDate: args.hasDueDate },
    pendingSubmit: null,
    scopeDecision: null,
    needsScopeDecision: false,
    absorbNextFormChange: true,
  })

const applyTaskEditSaveResultToLive = (
  live: TaskEditPersistLive,
  result: TaskEditSaveResult,
): { live: TaskEditPersistLive; patches?: EditSaveApplied['patches'] } => {
  if (result.outcome === 'scope_needed') {
    return {
      live: assign({}, live, {
        pendingSubmit: result.pendingSubmit,
        needsScopeDecision: true,
      }),
    }
  }

  if (result.outcome === 'saved' || result.outcome === 'partial_saved') {
    return {
      live: assign({}, live, {
        snapshot: result.applied.snapshot,
        pendingSubmit: null,
        scopeDecision: null,
        needsScopeDecision: false,
      }),
      patches: result.applied.patches,
    }
  }

  return { live }
}

const applyTaskEditLeaveFlushToLive = (
  live: TaskEditPersistLive,
  flushed: TaskEditLeaveFlushRun,
): TaskEditPersistLive => {
  let next = live
  if (flushed.queuedFlush) {
    next = assign({}, next, { session: markTaskEditQueuedFlush(next.session) })
  }
  if (flushed.pendingSubmit) {
    next = assign({}, next, {
      pendingSubmit: flushed.pendingSubmit,
      needsScopeDecision: true,
    })
  }
  return next
}

const discardTaskEditRecurrenceLive = (
  live: TaskEditPersistLive,
): {
  live: TaskEditPersistLive
  restore: Pick<EditSaveSnapshot, 'formValues' | 'hasDueDate'> | null
} => {
  const restore = discardTaskEditRecurrence(live.snapshot)
  if (!restore) return { live, restore: null }
  return {
    live: assign({}, live, {
      pendingSubmit: null,
      scopeDecision: null,
      needsScopeDecision: false,
    }),
    restore,
  }
}

const takeTaskEditPendingScope = (
  live: TaskEditPersistLive,
  scope: RecurrenceScopeDecision,
): { live: TaskEditPersistLive; pending: EditPendingSubmit | null } => ({
  live: assign({}, live, {
    scopeDecision: scope,
    pendingSubmit: null,
    needsScopeDecision: false,
  }),
  pending: live.pendingSubmit,
})

const dismissTaskEditPersistScope = (live: TaskEditPersistLive): TaskEditPersistLive =>
  assign({}, live, { pendingSubmit: null, needsScopeDecision: false })

type TaskEditPersistOpenedParsed = {
  openedTaskId: string
  baseTaskId?: string
  isVirtualOccurrence: boolean
  occurrenceDueTime?: number
}

const shouldAbsorbOpened = (live: TaskEditPersistLive, parsed: TaskEditPersistOpenedParsed): boolean => {
  if (!live.snapshot) return false
  return sameOccurrenceIdentity(get(live.session, 'openedTaskId') ?? '', get(parsed, 'openedTaskId') ?? '')
}

export type TaskEditPersistOpenedTask = TaskEditMappingSource & {
  id?: string
  _id?: string
}

const mapTaskEditPersistOpened = (
  task?: TaskEditPersistOpenedTask | null,
): {
  parsed: TaskEditPersistOpenedParsed
  mapped: TaskFormValues
  hasDueDate: boolean
  existingRecurrence?: RecurrenceConfig
  externalSource?: Task['externalSource']
} => {
  if (!task) {
    return {
      parsed: { openedTaskId: '', isVirtualOccurrence: false },
      mapped: getEmptyFormValues(),
      hasDueDate: false,
    }
  }

  const taskId = get(task, 'id') ?? get(task, '_id') ?? ''
  const ref = occurrenceRef(taskId)
  const writeArgs = occurrenceWriteArgs(ref ?? taskId)
  return {
    parsed: {
      openedTaskId: taskId,
      baseTaskId: get(writeArgs, 'baseTaskId') || undefined,
      isVirtualOccurrence: get(ref, 'kind') === 'virtual',
      occurrenceDueTime: get(writeArgs, 'slot'),
    },
    mapped: mapTaskToFormValues(task, new Date()),
    hasDueDate: Boolean(get(task, 'dueTime')),
    existingRecurrence: recurrenceFromPersistence(get(task, 'recurrence')),
    externalSource: get(task, 'externalSource'),
  }
}

type TaskEditPersistLiveEffect = 'schedule' | 'cancel'

type TaskEditPersistLiveApply = {
  live: TaskEditPersistLive
  patches?: Partial<TaskFormValues>
  effects?: TaskEditPersistLiveEffect[]
  saveMode?: EditSaveMode
  outcome?: EditSubmitOutcome
  flushResult?: EditLeaveFlushResult
  settled?: EditSubmitOutcome
  restore?: Pick<EditSaveSnapshot, 'formValues' | 'hasDueDate'> | null
  formValues?: TaskFormValues
  error?: unknown
}

type TaskEditPersistLiveSyncEvent =
  | {
      type: 'opened'
      task?: TaskEditPersistOpenedTask | null
    }
  | {
      type: 'form_changed'
      current: EditFormSnapshot
      saveMode: EditSaveMode
    }
  | {
      type: 'share'
      shareRole: TaskEditShareRole
      status: ShareStateQueryStatus
      canDelegateEdit?: boolean
    }
  | { type: 'discard' }
  | { type: 'scope'; scope: null }

type TaskEditPersistLiveAsyncEvent =
  | {
      type: 'debounce_due'
      values: TaskFormValues
      hasDueDate: boolean
      saveMode: EditSaveMode
      forceDelegateSafeOnly?: boolean
    }
  | {
      type: 'leave_flush'
      current: EditFormSnapshot
      saveMode: EditSaveMode
    }
  | {
      type: 'scope'
      scope: RecurrenceScopeDecision
      saveMode: EditSaveMode
      hasDueDate: boolean
      values: TaskFormValues
    }
  | {
      type: 'queued_flush'
      shareRole: TaskEditShareRole
      values: TaskFormValues
      hasDueDate: boolean
      saveMode: EditSaveMode
    }

type TaskEditPersistLiveAdapters = {
  mutate: (args: EditSaveMutationArgs) => Promise<EditSaveResponse | null>
  cancelDebouncedSave: () => void
}

const applySaveResultToLive = (live: TaskEditPersistLive, result: TaskEditSaveResult): TaskEditPersistLiveApply => {
  const applied = applyTaskEditSaveResultToLive(live, result)
  if (result.outcome === 'error') {
    return { live: applied.live, patches: applied.patches, outcome: 'error', error: result.error }
  }
  return { live: applied.live, patches: applied.patches, outcome: result.outcome }
}

const applyTaskEditPersistLive = (
  live: TaskEditPersistLive,
  event: TaskEditPersistLiveSyncEvent,
): TaskEditPersistLiveApply => {
  if (event.type === 'opened') {
    const opened = mapTaskEditPersistOpened(event.task)
    if (shouldAbsorbOpened(live, opened.parsed)) {
      return {
        live: absorbTaskEditPersistLiveOpened(live, {
          parsed: opened.parsed,
          existingRecurrence: opened.existingRecurrence,
          externalSource: opened.externalSource,
        }),
      }
    }
    return {
      live: resetTaskEditPersistLiveOpened(live, {
        mapped: opened.mapped,
        hasDueDate: opened.hasDueDate,
        parsed: opened.parsed,
        existingRecurrence: opened.existingRecurrence,
        externalSource: opened.externalSource,
      }),
      formValues: opened.mapped,
    }
  }

  if (event.type === 'form_changed') {
    if (!live.snapshot) {
      return { live, effects: ['cancel'] }
    }
    if (live.absorbNextFormChange) {
      return {
        live: assign({}, live, { absorbNextFormChange: false }),
        effects: ['cancel'],
      }
    }
    const shouldSchedule = shouldScheduleDebouncedAutosave({
      saveMode: event.saveMode,
      current: event.current,
      snapshot: live.snapshot,
      session: live.session,
    })
    return { live, effects: [shouldSchedule ? 'schedule' : 'cancel'] }
  }

  if (event.type === 'share') {
    const synced = syncTaskEditPersistLiveShare(live, {
      shareRole: event.shareRole,
      status: event.status,
      canDelegateEdit: event.canDelegateEdit,
    })
    return { live: synced.live, saveMode: synced.saveMode }
  }

  if (event.type === 'discard') {
    const discarded = discardTaskEditRecurrenceLive(live)
    return { live: discarded.live, restore: discarded.restore }
  }

  return { live: dismissTaskEditPersistScope(live) }
}

const runDebounceDue = async (
  live: TaskEditPersistLive,
  event: Extract<TaskEditPersistLiveAsyncEvent, { type: 'debounce_due' }>,
  adapters: TaskEditPersistLiveAdapters,
): Promise<TaskEditPersistLiveApply> => {
  const result = await autosaveTaskEdit(
    live.session,
    {
      values: event.values,
      hasDueDate: event.hasDueDate,
      snapshot: live.snapshot,
      saveMode: event.saveMode,
      forceDelegateSafeOnly: get(event, 'forceDelegateSafeOnly') === true,
      hasScopeDecision: live.scopeDecision !== null,
      scopeDecision: live.scopeDecision ?? 'thisOccurrence',
    },
    { mutate: adapters.mutate },
  )
  return applySaveResultToLive(live, result)
}

const runTaskEditPersistLive = async (
  live: TaskEditPersistLive,
  event: TaskEditPersistLiveAsyncEvent,
  adapters: TaskEditPersistLiveAdapters,
): Promise<TaskEditPersistLiveApply> => {
  if (event.type === 'debounce_due') {
    return runDebounceDue(live, event, adapters)
  }

  if (event.type === 'scope') {
    const taken = takeTaskEditPendingScope(live, event.scope)
    if (taken.pending && taken.live.session.baseTaskId) {
      const result = await confirmTaskEditScope(
        taken.live.session,
        {
          pending: taken.pending,
          scope: event.scope,
          snapshot: taken.live.snapshot,
          saveMode: event.saveMode,
          hasDueDate: event.hasDueDate,
        },
        { mutate: adapters.mutate },
      )
      return applySaveResultToLive(taken.live, result)
    }
    return runDebounceDue(
      taken.live,
      {
        type: 'debounce_due',
        values: event.values,
        hasDueDate: event.hasDueDate,
        saveMode: event.saveMode,
      },
      adapters,
    )
  }

  if (event.type === 'leave_flush') {
    let next = live
    let patches: TaskEditPersistLiveApply['patches']
    const flushed = await runTaskEditLeaveFlush(
      live.session,
      {
        current: event.current,
        snapshot: live.snapshot,
        saveMode: event.saveMode,
        hasScopeDecision: live.scopeDecision !== null,
      },
      {
        save: async (values, options) => {
          const saved = await runDebounceDue(
            next,
            {
              type: 'debounce_due',
              values,
              hasDueDate: event.current.hasDueDate,
              saveMode: event.saveMode,
              forceDelegateSafeOnly: get(options, 'delegateSafeOnly') === true,
            },
            adapters,
          )
          next = saved.live
          patches = saved.patches
          return saved.outcome ?? 'error'
        },
        cancelDebouncedSave: adapters.cancelDebouncedSave,
      },
    )
    return {
      live: applyTaskEditLeaveFlushToLive(next, flushed),
      patches,
      flushResult: flushed.flushResult,
      outcome: flushed.flushResult === 'scope_needed' ? 'scope_needed' : undefined,
    }
  }

  let savedLive = live
  let patches: TaskEditPersistLiveApply['patches']
  const queued = await runQueuedTaskEditFlushIfDue(live, event.shareRole, {
    save: async () => {
      const saved = await runDebounceDue(
        savedLive,
        {
          type: 'debounce_due',
          values: event.values,
          hasDueDate: event.hasDueDate,
          saveMode: event.saveMode,
        },
        adapters,
      )
      savedLive = saved.live
      patches = saved.patches
      return saved.outcome ?? 'error'
    },
    cancelDebouncedSave: adapters.cancelDebouncedSave,
  })
  return {
    live: assign({}, savedLive, { session: queued.live.session }),
    patches,
    settled: queued.settled,
  }
}

const runQueuedTaskEditFlushIfDue = async (
  live: TaskEditPersistLive,
  shareRole: TaskEditShareRole,
  adapters: { save: () => Promise<EditSubmitOutcome>; cancelDebouncedSave: () => void },
): Promise<{ live: TaskEditPersistLive; settled?: EditSubmitOutcome }> => {
  const tick = tickTaskEditQueuedFlush(live.session, shareRole)
  const next = assign({}, live, { session: tick.session })
  if (!tick.shouldExecute) return { live: next }
  adapters.cancelDebouncedSave()
  const outcome = await adapters.save()
  if (shouldNotifyQueuedFlushSettled(outcome)) {
    return { live: next, settled: outcome }
  }
  return { live: next }
}

const isTaskEditDirty = (current: EditFormSnapshot, snapshot: EditFormSnapshot | null): boolean => {
  if (!snapshot) return false
  const classification = classifyEditDirtyFields(current, snapshot)
  return some([
    get(classification, 'hasDelegateSafeChanges') === true,
    get(classification, 'hasOwnerOnlyChanges') === true,
  ])
}

const shouldUseRecurrenceEditSave = (): boolean => false

const isRecurrenceEditSaveMode = (_session: TaskEditPersistSession, _saveMode: EditSaveMode): boolean =>
  shouldUseRecurrenceEditSave()

const isRecurrenceEditDirty = (
  session: TaskEditPersistSession,
  saveMode: EditSaveMode,
  current: EditFormSnapshot,
  snapshot: EditFormSnapshot | null,
): boolean => isRecurrenceEditSaveMode(session, saveMode) && isTaskEditDirty(current, snapshot)

const shouldScheduleDebouncedAutosave = (args: {
  saveMode: EditSaveMode
  current: EditFormSnapshot
  snapshot: EditFormSnapshot | null
  session?: TaskEditPersistSession
}): boolean => {
  if (args.session && isRecurrenceEditSaveMode(args.session, args.saveMode)) return false
  return shouldScheduleBlockedOwnerAutosave({
    blockOwnerPayloadAutosave: get(args.saveMode, 'blockOwnerPayloadAutosave') === true,
    current: args.current,
    snapshot: args.snapshot,
  })
}

const discardTaskEditRecurrence = (
  snapshot: EditSaveSnapshot | null,
): Pick<EditSaveSnapshot, 'formValues' | 'hasDueDate'> | null => {
  if (!snapshot) return null
  return pick(snapshot, ['formValues', 'hasDueDate'])
}

type TaskEditClearDueDatePlan = 'queue' | 'block' | 'submit'

const resolveTaskEditClearDueDatePlan = (args: {
  shareRole: TaskEditShareRole
  saveMode: EditSaveMode
}): TaskEditClearDueDatePlan => {
  if (shouldDeferTaskEditSaveFlush(args.shareRole)) return 'queue'
  if (get(args.saveMode, 'blockOwnerPayloadAutosave') === true) return 'block'
  return 'submit'
}

type TaskEditSaveAdapters = {
  mutate: (args: EditSaveMutationArgs) => Promise<EditSaveResponse | null>
}

type TaskEditSaveInput = {
  values: TaskFormValues
  hasDueDate: boolean
  snapshot: EditSaveSnapshot | null
  canSave: boolean
  forceDelegateSafeOnly?: boolean
  saveMode: EditSaveMode
  recurrenceIsActive: boolean
  isVirtualOccurrence: boolean
  hasScopeDecision: boolean
  baseTaskId: string | undefined
  occurrenceDueTime: number | undefined
  scopeDecision: RecurrenceScopeDecision
  existingRecurrence?: RecurrenceConfig
  confirmedScope?: RecurrenceScopeDecision
  pendingSubmit?: EditPendingSubmit
}

type TaskEditSaveResult =
  | { outcome: 'noop' | 'blocked' | 'error'; error?: unknown }
  | { outcome: 'scope_needed'; pendingSubmit: EditPendingSubmit }
  | { outcome: 'saved' | 'partial_saved'; applied: EditSaveApplied }

const resolveSaveDecision = (input: TaskEditSaveInput, values: TaskFormValues): EditSaveDecision =>
  resolveEditSaveDecision({
    canSave: input.canSave,
    current: { formValues: values, hasDueDate: input.hasDueDate },
    snapshot: input.snapshot,
    forceDelegateSafeOnly: get(input, 'forceDelegateSafeOnly') === true,
    blockOwnerPayloadAutosave: get(input.saveMode, 'blockOwnerPayloadAutosave') === true,
    isDelegateEdit: get(input.saveMode, 'isDelegateEdit') === true,
    recurrenceIsActive: input.recurrenceIsActive,
    existingRecurrence: input.existingRecurrence,
  })

const runTaskEditSave = async (
  input: TaskEditSaveInput,
  adapters: TaskEditSaveAdapters,
): Promise<TaskEditSaveResult> => {
  const confirmedScope = get(input, 'confirmedScope')
  const pendingSubmit = get(input, 'pendingSubmit')
  const values = pendingSubmit && confirmedScope ? pendingSubmit.values : input.values
  const isDelegateEdit = get(input.saveMode, 'isDelegateEdit') === true
  const decision = resolveSaveDecision(input, values)

  const plan = planEditSave({
    decision,
    values,
    hasDueDate: input.hasDueDate,
    baseTaskId: input.baseTaskId,
    isVirtualOccurrence: input.isVirtualOccurrence,
    snapshot: input.snapshot,
    isDelegateEdit,
    existingRecurrence: input.existingRecurrence,
  })

  if (plan.kind === 'skip') {
    return { outcome: plan.outcome }
  }

  try {
    const updated = await adapters.mutate(plan.args)
    const applied = applyEditSaveResponse({
      mode: decision.kind === 'delegate_safe' ? 'delegate_safe' : 'owner',
      submitted: values,
      hasDueDate: input.hasDueDate,
      previousSnapshot: input.snapshot,
      updated,
      hasOwnerOnlyChanges: decision.kind === 'delegate_safe' ? decision.hasOwnerOnlyChanges : false,
    })
    return { outcome: applied.outcome, applied }
  } catch (error) {
    return { outcome: 'error', error }
  }
}

type TaskEditAutosaveInput = {
  values: TaskFormValues
  hasDueDate: boolean
  snapshot: EditSaveSnapshot | null
  saveMode: EditSaveMode
  forceDelegateSafeOnly?: boolean
  hasScopeDecision: boolean
  scopeDecision?: RecurrenceScopeDecision
}

const autosaveTaskEdit = async (
  session: TaskEditPersistSession,
  input: TaskEditAutosaveInput,
  adapters: TaskEditSaveAdapters,
): Promise<TaskEditSaveResult> =>
  runTaskEditSave(
    {
      values: input.values,
      hasDueDate: input.hasDueDate,
      snapshot: input.snapshot,
      canSave: Boolean(session.baseTaskId),
      forceDelegateSafeOnly: get(input, 'forceDelegateSafeOnly') === true,
      saveMode: input.saveMode,
      recurrenceIsActive: sessionRecurrenceIsActive(session),
      isVirtualOccurrence: session.isVirtualOccurrence,
      hasScopeDecision: input.hasScopeDecision,
      baseTaskId: session.baseTaskId,
      occurrenceDueTime: session.occurrenceDueTime,
      scopeDecision: input.scopeDecision ?? 'thisOccurrence',
      existingRecurrence: session.existingRecurrence,
    },
    adapters,
  )

type TaskEditConfirmScopeInput = {
  pending: EditPendingSubmit
  scope: RecurrenceScopeDecision
  snapshot: EditSaveSnapshot | null
  saveMode: EditSaveMode
  hasDueDate: boolean
}

const confirmTaskEditScope = async (
  session: TaskEditPersistSession,
  input: TaskEditConfirmScopeInput,
  adapters: TaskEditSaveAdapters,
): Promise<TaskEditSaveResult> =>
  runTaskEditSave(
    {
      values: input.pending.values,
      hasDueDate: input.hasDueDate,
      snapshot: input.snapshot,
      canSave: Boolean(session.baseTaskId),
      saveMode: input.saveMode,
      recurrenceIsActive: sessionRecurrenceIsActive(session),
      isVirtualOccurrence: session.isVirtualOccurrence,
      hasScopeDecision: true,
      baseTaskId: session.baseTaskId,
      occurrenceDueTime: session.occurrenceDueTime,
      scopeDecision: input.scope,
      existingRecurrence: session.existingRecurrence,
      confirmedScope: input.scope,
      pendingSubmit: input.pending,
    },
    adapters,
  )

type TaskEditLeaveFlushLive = {
  current: EditFormSnapshot
  snapshot: EditFormSnapshot | null
  hasUnsavedChanges?: boolean
  saveMode: EditSaveMode
  hasScopeDecision: boolean
}

type TaskEditLeaveFlushAdapters = {
  save: (values: TaskFormValues, options?: { delegateSafeOnly?: boolean }) => Promise<EditSubmitOutcome>
  cancelDebouncedSave: () => void
}

type TaskEditLeaveFlushRun = {
  flushResult: EditLeaveFlushResult
  queuedFlush: boolean
  pendingSubmit?: EditPendingSubmit
}

const runTaskEditLeaveFlush = async (
  session: TaskEditPersistSession,
  input: TaskEditLeaveFlushLive,
  adapters: TaskEditLeaveFlushAdapters,
): Promise<TaskEditLeaveFlushRun> => {
  const dirtyClassification = input.snapshot ? classifyEditDirtyFields(input.current, input.snapshot) : null
  const hasUnsavedChanges =
    typeof input.hasUnsavedChanges === 'boolean'
      ? input.hasUnsavedChanges
      : isTaskEditDirty(input.current, input.snapshot)
  const plan = resolveFlushPendingSavePlan({
    shareStateStatus: 'success',
    hasUnsavedChanges,
    blockOwnerPayloadAutosave: get(input.saveMode, 'blockOwnerPayloadAutosave') === true,
    dirtyClassification,
    isDelegateEdit: get(input.saveMode, 'isDelegateEdit') === true,
    recurrenceIsActive: sessionRecurrenceIsActive(session),
    isVirtualOccurrence: session.isVirtualOccurrence,
    hasScopeDecision: input.hasScopeDecision,
  })

  if (plan.action === 'return') {
    return {
      flushResult: plan.result,
      queuedFlush: plan.result === 'deferred',
    }
  }

  if (plan.action === 'scope_needed') {
    return {
      flushResult: 'scope_needed',
      queuedFlush: false,
      pendingSubmit: buildEditPendingSubmit(
        input.current.formValues as TaskFormValues,
        input.current.hasDueDate,
        session.existingRecurrence,
      ),
    }
  }

  adapters.cancelDebouncedSave()
  const outcome = await adapters.save(
    input.current.formValues as TaskFormValues,
    plan.delegateSafeOnly ? { delegateSafeOnly: true } : undefined,
  )
  return {
    flushResult: resolveFlushPendingSaveResult(plan.flushAction, outcome, plan.delegateSafeOnly),
    queuedFlush: false,
  }
}

export type TaskEditPersistView = {
  hasDueDate: boolean
  needsScopeDecision: boolean
  isDirty: boolean
  isRecurrenceDirty: boolean
  saveMode: EditSaveMode
}

export type TaskEditPersistFormSync =
  | { kind: 'reset'; values: TaskFormValues }
  | { kind: 'patch'; values: Partial<TaskFormValues> }

export type TaskEditPersistApply = {
  view: TaskEditPersistView
  formValues?: TaskFormValues
  patches?: TaskEditPersistLiveApply['patches']
  restore?: TaskEditPersistLiveApply['restore']
  formSync?: TaskEditPersistFormSync
  outcome?: EditSubmitOutcome
  flushResult?: EditLeaveFlushResult
  error?: unknown
  settled?: EditSubmitOutcome
}

const presentTagIdsSyncFromTitle = (input: {
  previousTitle: string
  nextTitle: string
  catalog: TagTitleEntry[]
  previousTagIds: string[]
}): string[] => {
  const previousHadHash = !isEmpty(parseHashTokenSpans(input.previousTitle))
  const nextHasHash = !isEmpty(parseHashTokenSpans(input.nextTitle))
  if (!previousHadHash && !nextHasHash) return input.previousTagIds
  return deriveTagsFromTitle(input.nextTitle, input.catalog).tagIds
}

const syncNotedTitleTagIds = (
  previous: EditFormSnapshot | null,
  current: EditFormSnapshot,
  catalog?: TagTitleEntry[],
): TaskFormValues => {
  const nextValues = current.formValues as TaskFormValues
  if (!catalog || !previous) return nextValues
  const previousTitle = get(previous.formValues, 'title') ?? ''
  const nextTitle = get(nextValues, 'title') ?? ''
  if (previousTitle === nextTitle) return nextValues
  return assign({}, nextValues, {
    tagIds: presentTagIdsSyncFromTitle({
      previousTitle,
      nextTitle,
      catalog,
      previousTagIds: get(previous.formValues, 'tagIds') ?? [],
    }),
  })
}

const resolveFormSync = (applied: {
  formValues?: TaskFormValues
  patches?: TaskEditPersistLiveApply['patches']
  restore?: TaskEditPersistLiveApply['restore']
}): TaskEditPersistFormSync | undefined => {
  if (applied.restore) {
    return { kind: 'reset', values: applied.restore.formValues }
  }
  if (applied.formValues) {
    return { kind: 'reset', values: applied.formValues }
  }
  if (applied.patches && some(applied.patches, (value) => value !== undefined)) {
    return { kind: 'patch', values: applied.patches }
  }
  return undefined
}

export type TaskEditPersistSchedule = {
  trigger: () => void
  cancel: () => void
}

export type TaskEditPersistPorts = {
  mutate: (args: EditSaveMutationArgs) => Promise<EditSaveResponse | null>
  createSchedule: (run: () => void) => TaskEditPersistSchedule
}

export type TaskEditPersistBindLeaveOptions = {
  intervalMs?: number
  now?: () => number
}

export type TaskEditLeaveAlertButton = {
  text: string
  style?: 'cancel' | 'default' | 'destructive'
  onPress?: () => void
}

export type TaskEditLeavePresentAlert = (title: string, message?: string, buttons?: TaskEditLeaveAlertButton[]) => void

export type TaskEditPersistBindLeave = {
  navigateAway: () => void
  presentAlert: TaskEditLeavePresentAlert
  presentConfirm: (confirm: RecurrenceDiscardConfirm) => Promise<boolean>
  subscribeBeforeRemove?: (handler: (event: TaskEditLeaveBeforeRemoveEvent) => void) => () => void
  apply?: (applied: TaskEditPersistApply) => void
  now?: number
}

export type TaskEditPersistForm = {
  /** Same-identity live reopen patches fields that still match the snapshot; identity change full-resets. */
  opened: (task?: TaskEditPersistOpenedTask | null) => TaskEditPersistApply
  share: (args: {
    shareRole: TaskEditShareRole
    status: ShareStateQueryStatus
    canDelegateEdit?: boolean
  }) => Promise<TaskEditPersistApply>
  note: (current: EditFormSnapshot, catalog?: TagTitleEntry[]) => TaskEditPersistApply
  save: (values: TaskFormValues) => Promise<TaskEditPersistApply>
  scope: (scope: RecurrenceScopeDecision | null, values?: TaskFormValues) => Promise<TaskEditPersistApply>
  discard: () => TaskEditPersistApply
  discardRecurrence: () => Promise<TaskEditRecurrenceDiscardResult>
  clearDue: (values: TaskFormValues, shareRole: TaskEditShareRole) => Promise<TaskEditPersistApply>
  setHasDueDate: (
    hasDueDate: boolean,
    values: TaskFormValues,
    shareRole: TaskEditShareRole,
  ) => Promise<TaskEditPersistApply>
  flush: (current: EditFormSnapshot) => Promise<TaskEditPersistApply>
  view: (current?: EditFormSnapshot) => TaskEditPersistView
  bindLeave: (ports: TaskEditPersistBindLeave, options?: TaskEditPersistBindLeaveOptions) => () => void
  attemptLeave: () => Promise<boolean>
  beforeRemove: (event: TaskEditLeaveBeforeRemoveEvent) => void
}

const LIVE_SYNC_FIELDS = [
  'title',
  'description',
  'tagIds',
  'priority',
  'dueDate',
  'dueTime',
  'recurrenceRrule',
  'teamId',
] as const

const isDueSyncField = (field: (typeof LIVE_SYNC_FIELDS)[number]): boolean => field === 'dueDate' || field === 'dueTime'

/** Remote values replace snapshot fields the open form still matches. Dirty fields stay. */
const mergeCleanLiveFields = (
  live: TaskEditPersistLive,
  current: EditFormSnapshot,
  opened: ReturnType<typeof mapTaskEditPersistOpened>,
): {
  live: TaskEditPersistLive
  current: EditFormSnapshot
  patches?: Partial<TaskFormValues>
} => {
  const snapshot = live.snapshot
  if (!snapshot) return { live, current }

  const dueDirty =
    current.hasDueDate !== snapshot.hasDueDate ||
    !isEqual(get(current.formValues, 'dueDate'), get(snapshot.formValues, 'dueDate')) ||
    !isEqual(get(current.formValues, 'dueTime'), get(snapshot.formValues, 'dueTime'))
  const dueRelevant = snapshot.hasDueDate || opened.hasDueDate

  const patches: Partial<TaskFormValues> = {}
  let nextSnapshotValues = assign({}, snapshot.formValues)
  let nextCurrentValues = assign({}, current.formValues)

  forEach(LIVE_SYNC_FIELDS, (field) => {
    if (isDueSyncField(field) && !dueRelevant) return
    const dirty = isDueSyncField(field)
      ? dueDirty
      : !isEqual(get(current.formValues, field), get(snapshot.formValues, field))
    if (dirty) return
    const incoming = get(opened.mapped, field)
    if (isEqual(incoming, get(snapshot.formValues, field))) return
    assign(patches, { [field]: incoming })
    nextSnapshotValues = assign({}, nextSnapshotValues, { [field]: incoming })
    nextCurrentValues = assign({}, nextCurrentValues, { [field]: incoming })
  })

  const nextHasDueDate = dueDirty ? snapshot.hasDueDate : opened.hasDueDate
  if (isEmpty(patches) && nextHasDueDate === snapshot.hasDueDate) {
    return { live, current }
  }

  return {
    live: assign({}, live, {
      snapshot: { formValues: nextSnapshotValues, hasDueDate: nextHasDueDate },
    }),
    current: { formValues: nextCurrentValues, hasDueDate: dueDirty ? current.hasDueDate : nextHasDueDate },
    patches: isEmpty(patches) ? undefined : patches,
  }
}

const presentTaskEditOwnerLoss = (presentAlert: TaskEditLeavePresentAlert, onLeave: () => void): void => {
  presentAlert("Couldn't verify share access", 'Stay to keep editing or leave and lose unsaved owner fields', [
    { text: 'Stay', style: 'cancel' },
    { text: 'Leave', style: 'destructive', onPress: onLeave },
  ])
}

export const createTaskEditPersist = (
  shareRole: TaskEditShareRole | undefined,
  ports: TaskEditPersistPorts,
): TaskEditPersistForm => {
  let live = createTaskEditPersistLive(shareRole)
  let saveMode: EditSaveMode = { blockOwnerPayloadAutosave: false, isDelegateEdit: false }
  let lastCurrent: EditFormSnapshot | null = null
  // One record per save in flight: what live updates merged into the open form since it started.
  type MergedDuringSave = { formValues: Partial<TaskFormValues>; hasDueDate?: boolean }
  const inflightSaves = new Set<MergedDuringSave>()
  let savesStarted = 0
  // Counts full resets in `opened`, so a reply can tell the open Task changed under it.
  let openedTasks = 0
  let latestReplied = 0
  const leaveController = createTaskEditLeaveController()
  let leaveHost: TaskEditLeaveHost | null = null
  let leavePresentConfirm: TaskEditPersistBindLeave['presentConfirm'] | null = null
  let leaveApply: TaskEditPersistBindLeave['apply'] | null = null
  let stopLeaveTimeoutWatch: (() => void) | null = null
  let stopBeforeRemove: (() => void) | null = null
  const adapters: TaskEditPersistLiveAdapters = {
    mutate: (args) => ports.mutate(args),
    cancelDebouncedSave: () => schedule.cancel(),
  }

  const computeView = (current?: EditFormSnapshot | null): TaskEditPersistView => {
    const snapshotCurrent = current ?? lastCurrent
    const hasDueDate = get(snapshotCurrent, 'hasDueDate') ?? get(live.snapshot, 'hasDueDate') === true
    const forDirty = snapshotCurrent ?? live.snapshot
    return {
      hasDueDate: hasDueDate === true,
      needsScopeDecision: live.needsScopeDecision,
      isDirty: forDirty ? isTaskEditDirty(forDirty, live.snapshot) : false,
      isRecurrenceDirty: forDirty ? isRecurrenceEditDirty(live.session, saveMode, forDirty, live.snapshot) : false,
      saveMode,
    }
  }

  const fromApply = (applied: TaskEditPersistLiveApply, current?: EditFormSnapshot | null): TaskEditPersistApply => {
    live = applied.live
    if (applied.saveMode) {
      saveMode = applied.saveMode
    }
    if (applied.restore) {
      lastCurrent = { formValues: applied.restore.formValues, hasDueDate: applied.restore.hasDueDate }
    }
    return {
      view: computeView(current ?? lastCurrent),
      formValues: applied.formValues,
      patches: applied.patches,
      restore: applied.restore,
      formSync: resolveFormSync(applied),
      outcome: applied.outcome,
      flushResult: applied.flushResult,
      error: applied.error,
      settled: applied.settled,
    }
  }

  // The save response carries the values it sent. For a field a collaborator changed while it was
  // in flight, and that you have not edited since, keep their value on screen and as the baseline,
  // so the field stays clean and keeps taking live updates. Convex then pushes whichever write
  // landed last. A field you edited since stays dirty, so your value is saved.
  const keepFieldsMergedDuringSave = (
    applied: TaskEditPersistLiveApply,
    merged: MergedDuringSave,
  ): TaskEditPersistLiveApply => {
    const current = lastCurrent
    const snapshot = applied.live.snapshot
    if (!current || !snapshot) return applied
    const kept = pickBy(merged.formValues, (value, field) => isEqual(get(current.formValues, field), value))
    const keepHasDueDate = merged.hasDueDate !== undefined && merged.hasDueDate === current.hasDueDate
    if (isEmpty(merged.formValues) && !keepHasDueDate) return applied
    const live = assign({}, applied.live, {
      snapshot: {
        formValues: assign({}, snapshot.formValues, kept),
        hasDueDate: keepHasDueDate ? current.hasDueDate : snapshot.hasDueDate,
      },
    })
    // Any field merged during the save is newer than the reply's patch for it, kept or since retyped.
    const patches = applied.patches ? omit(applied.patches, keys(merged.formValues)) : undefined
    return assign({}, applied, {
      live,
      patches: some(patches, (value) => value !== undefined) ? patches : undefined,
    })
  }

  // Drop a reply's patch for a field you changed after the save sent it, so your typing stays.
  const dropPatchesYouChangedSince = (
    applied: TaskEditPersistLiveApply,
    sent: TaskFormValues,
  ): TaskEditPersistLiveApply => {
    const current = lastCurrent
    if (!applied.patches || !current) return applied
    const changed = filter(keys(applied.patches), (field) => !isEqual(get(current.formValues, field), get(sent, field)))
    if (isEmpty(changed)) return applied
    const patches = omit(applied.patches, changed)
    return assign({}, applied, { patches: isEmpty(patches) ? undefined : patches })
  }

  const runInflight = async (
    sent: TaskFormValues,
    run: () => Promise<TaskEditPersistLiveApply>,
  ): Promise<TaskEditPersistLiveApply> => {
    const merged: MergedDuringSave = { formValues: {} }
    savesStarted += 1
    const order = savesStarted
    const taskAtStart = openedTasks
    const snapshotAtStart = live.snapshot
    inflightSaves.add(merged)
    try {
      const applied = await run()
      // Another Task opened while this save was out. Its reply belongs to the previous Task, so only
      // its outcome is passed on.
      if (taskAtStart !== openedTasks) {
        return assign({}, applied, { live, patches: undefined, formValues: undefined, restore: undefined })
      }
      // Only a call that wrote something brings a new baseline. A call that saved nothing keeps it.
      const saved = applied.live.snapshot !== snapshotAtStart
      if (!saved) return assign({}, applied, { live: assign({}, applied.live, { snapshot: live.snapshot }) })
      // A newer save already replied, so this reply's values are older than the baseline.
      if (order < latestReplied) {
        return assign({}, applied, { live: assign({}, applied.live, { snapshot: live.snapshot }), patches: undefined })
      }
      latestReplied = order
      return dropPatchesYouChangedSince(keepFieldsMergedDuringSave(applied, merged), sent)
    } finally {
      inflightSaves.delete(merged)
    }
  }

  let runAutosave = () => {
    return
  }
  const schedule = ports.createSchedule(() => {
    runAutosave()
  })
  runAutosave = () => {
    if (!lastCurrent) {
      return
    }
    const current = lastCurrent
    void runInflight(current.formValues, () =>
      runTaskEditPersistLive(
        live,
        {
          type: 'debounce_due',
          values: current.formValues,
          hasDueDate: current.hasDueDate,
          saveMode,
        },
        adapters,
      ),
    ).then((applied) => {
      live = applied.live
    })
  }

  const persist: TaskEditPersistForm = {
    opened: (task) => {
      const applied = applyTaskEditPersistLive(live, { type: 'opened', task })
      if (applied.formValues) {
        openedTasks += 1
        lastCurrent = {
          formValues: applied.formValues,
          hasDueDate: get(applied.live.snapshot, 'hasDueDate') === true,
        }
        return fromApply(applied, lastCurrent)
      }
      if (!lastCurrent) {
        return fromApply(applied, lastCurrent)
      }
      const merged = mergeCleanLiveFields(applied.live, lastCurrent, mapTaskEditPersistOpened(task))
      const hasDueDateChanged = merged.current.hasDueDate !== lastCurrent.hasDueDate
      inflightSaves.forEach((record) => {
        if (merged.patches) assign(record.formValues, merged.patches)
        if (hasDueDateChanged) record.hasDueDate = merged.current.hasDueDate
      })
      lastCurrent = merged.current
      return fromApply(
        assign({}, applied, { live: merged.live }, merged.patches ? { patches: merged.patches } : {}),
        lastCurrent,
      )
    },
    share: async (args) => {
      const applied = applyTaskEditPersistLive(live, {
        type: 'share',
        shareRole: args.shareRole,
        status: args.status,
        canDelegateEdit: args.canDelegateEdit,
      })
      live = applied.live
      if (applied.saveMode) {
        saveMode = applied.saveMode
      }
      if (!lastCurrent) {
        return { view: computeView(null) }
      }
      const current = lastCurrent
      const queued = await runInflight(current.formValues, () =>
        runTaskEditPersistLive(
          live,
          {
            type: 'queued_flush',
            shareRole: args.shareRole,
            values: current.formValues,
            hasDueDate: current.hasDueDate,
            saveMode,
          },
          adapters,
        ),
      )
      const flushed = fromApply(queued, lastCurrent)
      if (flushed.settled && leaveHost) {
        notifyTaskEditLeaveQueuedFlushSettled(leaveController, flushed.settled, leaveHost)
      }
      return flushed
    },
    note: (current, catalog) => {
      const formValues = syncNotedTitleTagIds(lastCurrent, current, catalog)
      const next = { formValues, hasDueDate: current.hasDueDate }
      lastCurrent = next
      const applied = applyTaskEditPersistLive(live, { type: 'form_changed', current: next, saveMode })
      live = applied.live
      forEach(applied.effects, (effect) => {
        if (effect === 'schedule') {
          schedule.trigger()
          return
        }
        schedule.cancel()
      })
      return assign(
        { view: computeView(next) },
        isEqual(get(current.formValues, 'tagIds'), get(formValues, 'tagIds'))
          ? {}
          : { formSync: { kind: 'patch' as const, values: { tagIds: formValues.tagIds } } },
      )
    },
    save: async (values) => {
      leaveController.saveRecurrenceExplicit(() => undefined)
      if (!lastCurrent) {
        lastCurrent = { formValues: values, hasDueDate: get(live.snapshot, 'hasDueDate') === true }
      } else {
        lastCurrent = { formValues: values, hasDueDate: lastCurrent.hasDueDate }
      }
      const hasDueDate = lastCurrent.hasDueDate
      const applied = await runInflight(values, () =>
        runTaskEditPersistLive(
          live,
          {
            type: 'debounce_due',
            values,
            hasDueDate,
            saveMode,
          },
          adapters,
        ),
      )
      return fromApply(applied, lastCurrent)
    },
    scope: async (scope, values) => {
      if (scope === null) {
        leaveController.dismissScope(() => undefined)
        return fromApply(applyTaskEditPersistLive(live, { type: 'scope', scope: null }), lastCurrent)
      }
      const formValues = values ?? get(lastCurrent, 'formValues')
      if (!formValues) {
        return { view: computeView(lastCurrent) }
      }
      const applied = await runInflight(formValues, () =>
        runTaskEditPersistLive(
          live,
          {
            type: 'scope',
            scope,
            saveMode,
            hasDueDate: get(lastCurrent, 'hasDueDate') === true,
            values: formValues,
          },
          adapters,
        ),
      )
      const confirmed = fromApply(applied, lastCurrent)
      if (leaveHost) {
        await leaveController.completeLeaveAfterScope(confirmed.outcome, leaveHost)
      }
      return confirmed
    },
    discard: () => fromApply(applyTaskEditPersistLive(live, { type: 'discard' }), lastCurrent),
    discardRecurrence: async () => {
      if (!leaveHost || !leavePresentConfirm) {
        return { skipped: true }
      }
      const presentConfirm = leavePresentConfirm
      const apply = leaveApply
      const navigateAway = get(leaveHost, 'navigateAway')
      return runTaskEditRecurrenceDiscard(leaveController, {
        presentConfirm,
        discard: () => {
          const applied = persist.discard()
          if (apply) apply(applied)
        },
        navigateAway,
      })
    },
    clearDue: async (values, shareRole) => {
      const ownerCanClearSchedule =
        get(saveMode, 'isDelegateEdit') !== true && get(saveMode, 'blockOwnerPayloadAutosave') !== true
      if (sessionRecurrenceIsActive(live.session) && !ownerCanClearSchedule) {
        return { view: computeView(lastCurrent ?? { formValues: values, hasDueDate: true }) }
      }
      const nextValues = assign({}, values, { recurrenceRrule: null })
      const clearedCurrent = { formValues: nextValues, hasDueDate: false }
      lastCurrent = clearedCurrent
      // Reset from the form as it is now, so fields a collaborator changed during the clear stay, plus
      // the reply's cleaned title and tags.
      const withClearedDueForm = (applied: TaskEditPersistApply): TaskEditPersistApply => {
        const formValues = assign({}, get(lastCurrent, 'formValues', nextValues), applied.patches, {
          recurrenceRrule: null,
        })
        return assign({}, applied, {
          formValues,
          formSync: { kind: 'reset' as const, values: formValues },
        })
      }
      const taskAtClear = openedTasks
      // runInflight numbers the clear's save next, before its first await.
      const clearOrder = savesStarted + 1
      const clearedApply = (applied: TaskEditPersistLiveApply): TaskEditPersistApply => {
        if (taskAtClear !== openedTasks) return fromApply(applied, lastCurrent)
        // A newer save already replied, so only the repeat is cleared. The rest of the form is newer.
        if (latestReplied > clearOrder) {
          const kept = ownerCanClearSchedule ? forgetOpenedRecurrence(applied) : applied
          return assign({}, fromApply(kept, lastCurrent), {
            formSync: { kind: 'patch' as const, values: { recurrenceRrule: null } },
          })
        }
        return withClearedDueForm(
          fromApply(ownerCanClearSchedule ? forgetOpenedRecurrence(applied) : applied, lastCurrent),
        )
      }
      const plan = resolveTaskEditClearDueDatePlan({ shareRole, saveMode })
      if (plan === 'queue') {
        const applied = await runInflight(clearedCurrent.formValues, () =>
          runTaskEditPersistLive(
            live,
            {
              type: 'leave_flush',
              current: clearedCurrent,
              saveMode,
            },
            adapters,
          ),
        )
        return clearedApply(applied)
      }
      if (plan === 'block') {
        return withClearedDueForm({ view: computeView(lastCurrent) })
      }
      schedule.cancel()
      const applied = await runInflight(nextValues, () =>
        runTaskEditPersistLive(
          live,
          {
            type: 'debounce_due',
            values: nextValues,
            hasDueDate: false,
            saveMode,
          },
          adapters,
        ),
      )
      return clearedApply(applied)
    },
    setHasDueDate: (hasDueDate, values, shareRole) => {
      if (hasDueDate) {
        return Promise.resolve(persist.note({ formValues: values, hasDueDate: true }))
      }
      return persist.clearDue(values, shareRole)
    },
    flush: async (current) => {
      lastCurrent = current
      const applied = await runInflight(current.formValues, () =>
        runTaskEditPersistLive(
          live,
          {
            type: 'leave_flush',
            current,
            saveMode,
          },
          adapters,
        ),
      )
      return fromApply(applied, current)
    },
    view: (current) => computeView(current ?? lastCurrent),
    bindLeave: (ports, options) => {
      stopLeaveTimeoutWatch?.()
      stopBeforeRemove?.()
      const host = assign(
        {},
        {
          flush: async () => {
            if (!lastCurrent) return 'noop'
            const applied = await persist.flush(lastCurrent)
            const apply = get(ports, 'apply')
            if (apply) apply(applied)
            return applied.flushResult ?? 'noop'
          },
          navigateAway: get(ports, 'navigateAway'),
          presentOwnerLoss: (onLeave: () => void) => {
            presentTaskEditOwnerLoss(get(ports, 'presentAlert'), onLeave)
          },
        },
        get(ports, 'now') === undefined ? {} : { now: get(ports, 'now') },
      )
      leaveHost = host
      leavePresentConfirm = get(ports, 'presentConfirm')
      leaveApply = get(ports, 'apply')
      stopLeaveTimeoutWatch = startTaskEditLeaveTimeoutWatch(leaveController, host, options)
      const subscribeBeforeRemove = get(ports, 'subscribeBeforeRemove')
      stopBeforeRemove = subscribeBeforeRemove ? subscribeBeforeRemove((event) => persist.beforeRemove(event)) : null
      return () => {
        stopLeaveTimeoutWatch?.()
        stopLeaveTimeoutWatch = null
        stopBeforeRemove?.()
        stopBeforeRemove = null
        if (leaveHost === host) {
          leaveHost = null
          leavePresentConfirm = null
          leaveApply = null
        }
      }
    },
    attemptLeave: async () => {
      if (!leaveHost) {
        return false
      }
      return attemptTaskEditLeave(leaveController, leaveHost)
    },
    beforeRemove: (event) => {
      if (!leaveHost) {
        return
      }
      handleTaskEditLeaveBeforeRemove(leaveController, event, leaveHost)
    },
  }
  return persist
}
